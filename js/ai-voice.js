// ai-voice.js — Conversational voice assistant with continuous listening

import { getSetting } from './settings.js';

let recognition = null;
let isListening = false;
let runCommandFn = null;
let setVisualStateFn = null;
let micLabel = 'Default';

// Conversation state
let pendingIntents = [];   // queued commands to execute on dismiss
let conversationActive = false;
let lastMissTime = 0;      // throttle "didn't catch that" replies

// ─── Randomized Greetings / Farewells ────────────────────────────────────────

const GREETINGS = [
  'Hey, what do you need?',
  'Go ahead, I\'m listening.',
  'At your service.',
  'What can I do for you?',
  'Talk to me.',
  'I\'m here. What\'s up?',
  'Ready when you are.',
  'Alright, what\'s the plan?',
  'Hey. Make it quick, I was napping.',
  'You rang?',
  'Reporting for duty.',
  'What\'s on your mind?',
  'Hit me.',
  'Standing by. What do you need?',
  'I\'m all ears. Well, technically no ears, but go ahead.',
];

const FAREWELLS = [
  'See ya.',
  'Later.',
  'Peace out.',
  'Catch you later.',
  'Going dark.',
  'Signing off.',
  'Until next time.',
  'Alright, I\'m out.',
  'Don\'t miss me too much.',
  'Back to sleep. Wake me if you need me.',
  'Disappearing in 3, 2, 1.',
  'Roger that. Going quiet.',
  'Cool. I\'ll be around.',
  'Adios.',
  'I was getting bored anyway.',
];

function randomLine(lines) {
  return lines[Math.floor(Math.random() * lines.length)];
}

// ─── TTS ─────────────────────────────────────────────────────────────────────

// Fallback voice for built-in speechSynthesis
const FALLBACK_VOICE = 'Google US English';
let cachedVoice = null;

// Pre-load voices (Chrome loads them async)
function loadVoices() {
  const synth = window.speechSynthesis;
  if (!synth) return;
  const voices = synth.getVoices();
  cachedVoice = voices.find(v => v.name === FALLBACK_VOICE)
    || voices.find(v => v.name.includes('Google') && v.lang.startsWith('en'));
}
if (window.speechSynthesis) {
  loadVoices();
  window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
}

async function speak(text) {
  showTranscript(text);

  // Try ElevenLabs first (if enabled)
  const elEnabled = getSetting('elevenlabs-enabled');
  const apiKey = elEnabled ? getSetting('elevenlabs-key') : '';
  const voiceId = getSetting('elevenlabs-voice') || 'EXAVITQu4vr4xnSDxMaL';

  if (apiKey) {
    try {
      await speakElevenLabs(text, apiKey, voiceId);
      return;
    } catch (err) {
      console.warn('[NeoTab VA] ElevenLabs failed, falling back to browser TTS:', err.message);
    }
  }

  // Fallback to built-in speechSynthesis
  await speakBrowser(text);
}

function speakElevenLabs(text, apiKey, voiceId) {
  return new Promise(async (resolve, reject) => {
    try {
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_turbo_v2',
          voice_settings: {
            stability: 0.8,
            similarity_boost: 0.5,
            speed: 0.80,
          },
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        console.error('[NeoTab VA] ElevenLabs error body:', errBody);
        reject(new Error(`ElevenLabs ${res.status}: ${res.statusText}`));
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => { URL.revokeObjectURL(url); resolve(); };
      audio.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Audio playback failed')); };
      audio.play();
    } catch (err) {
      reject(err);
    }
  });
}

function speakBrowser(text) {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    if (!synth) { resolve(); return; }
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    // Use voice from settings, fall back to cached default
    const preferred = getSetting('fallback-voice');
    const voices = synth.getVoices();
    const voice = (preferred && voices.find(v => v.name === preferred)) || cachedVoice;
    if (voice) utter.voice = voice;
    utter.rate = getSetting('voice-rate');
    utter.pitch = getSetting('voice-pitch');
    utter.volume = getSetting('voice-volume');
    utter.onend = resolve;
    utter.onerror = resolve;
    synth.speak(utter);
  });
}

// ─── Init ────────────────────────────────────────────────────────────────────

export function initVoiceAssistant(runCommand, setVisualState) {
  if (!('webkitSpeechRecognition' in window)) {
    console.warn('[NeoTab] webkitSpeechRecognition not available');
    return;
  }

  runCommandFn = runCommand;
  setVisualStateFn = setVisualState;

  recognition = new webkitSpeechRecognition();
  recognition.lang = 'en-US';
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onresult = (e) => {
    // Process only the latest result
    const idx = e.resultIndex;
    const result = e.results[idx];
    const transcript = result[0].transcript;
    if (result.isFinal) {
      console.log('[NeoTab VA] Heard:', transcript);
      handleUtterance(transcript);
    } else {
      showTranscript(transcript + '...');
    }
  };

  recognition.onerror = (e) => {
    console.warn('[NeoTab VA] Recognition error:', e.error);
    // "no-speech" is normal — just restart if still in conversation
    if (e.error === 'no-speech' && conversationActive) return;
    endConversation();
  };

  recognition.onend = () => {
    // Chrome stops continuous recognition sometimes — restart if still active
    if (conversationActive) {
      try { recognition.start(); } catch { /* already running */ }
    }
  };

  // Detect active mic name
  navigator.mediaDevices.enumerateDevices().then(devices => {
    const mic = devices.find(d => d.kind === 'audioinput' && d.deviceId === 'default')
      || devices.find(d => d.kind === 'audioinput');
    if (mic && mic.label) {
      micLabel = mic.label.replace(/\s*\(.*\)$/, ''); // strip trailing IDs
    }
    console.log('[NeoTab VA] Mic:', micLabel);
  });

  // Click mic indicator to toggle
  const micBtn = document.getElementById('va-indicator');
  if (micBtn) {
    micBtn.addEventListener('click', toggleConversation);
  }
}

// ─── Conversation Control ────────────────────────────────────────────────────

function toggleConversation() {
  if (conversationActive) {
    dismissConversation();
  } else {
    startConversation();
  }
}

async function startConversation() {
  if (conversationActive) return;
  conversationActive = true;
  isListening = true;
  pendingIntents = [];

  // Blur search input if focused
  if (document.activeElement?.id === 'search-input') {
    document.activeElement.blur();
  }

  setVisualStateFn('SPAWN');
  showTranscript(`MIC: ${micLabel}`);

  // Greet then start listening
  await speak(randomLine(GREETINGS));
  setVisualStateFn('LISTENING');
  try {
    recognition.start();
  } catch { /* already started */ }
}

function endConversation() {
  conversationActive = false;
  isListening = false;
  try { recognition.stop(); } catch { /* already stopped */ }
  pendingIntents = [];
  setVisualStateFn('DESPAWN');
}

// ─── Utterance Handler ───────────────────────────────────────────────────────

async function handleUtterance(text) {
  const t = text.toLowerCase().trim();

  // Check for dismiss phrases — process queued commands and close
  if (isDismiss(t)) {
    await dismissConversation();
    return;
  }

  // Try to parse as a command
  const intent = parseIntent(text);
  if (intent) {
    const response = buildResponse(intent);
    setVisualStateFn('RESPONDING');
    await Promise.all([
      speak(`Got it. ${response}`),
      runCommandFn(intent.command),
    ]);
    // Stay in LISTENING for more commands
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
  } else {
    // Didn't understand — throttle so it doesn't spam
    const now = Date.now();
    if (now - lastMissTime > 4000) {
      lastMissTime = now;
      setVisualStateFn('RESPONDING');
      await speak("I didn't catch that, try again");
    }
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
  }
}

function isDismiss(t) {
  return /\b(that'?s\s*all|done|goodbye|bye|go away|thanks|thank you|dismiss|close|nevermind|never\s*mind|shut down|stop)\b/.test(t);
}

async function dismissConversation() {
  conversationActive = false;
  isListening = false;
  try { recognition.stop(); } catch { /* already stopped */ }

  setVisualStateFn('RESPONDING');
  await speak(randomLine(FAREWELLS));
  setTimeout(() => setVisualStateFn('DESPAWN'), 400);
}

// ─── Transcript Display ─────────────────────────────────────────────────────

function showTranscript(text) {
  const el = document.querySelector('.va-status-text');
  if (!el) return;
  el.textContent = text;
  clearTimeout(showTranscript._timer);
  showTranscript._timer = setTimeout(() => { el.textContent = ''; }, 5000);
}

// ─── Response Generation ─────────────────────────────────────────────────────

function buildResponse(intent) {
  const cmd = intent.command;

  if (cmd.startsWith('/weather ')) {
    const mode = cmd.replace('/weather ', '');
    return `Setting weather to ${mode}`;
  }
  if (cmd.startsWith('/todo ')) {
    const item = cmd.replace('/todo ', '');
    return `Added ${item} to your to-do list`;
  }
  if (cmd.startsWith('/timer ')) {
    const mins = cmd.replace('/timer ', '');
    return `Setting a timer for ${mins} minutes`;
  }
  if (cmd.startsWith('/pomodoro ')) {
    const mins = cmd.replace('/pomodoro ', '');
    return `Starting a ${mins} minute focus session`;
  }
  if (cmd === '/pause') return 'Pausing';
  if (cmd === '/resume') return 'Resuming';
  if (cmd === '/notes') return 'Opening your notes';

  return 'Done';
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatTodoItem(raw) {
  let s = raw.trim();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  s = s.replace(/\s+(like|so|um|uh)$/i, '');
  return s;
}

// ─── Intent Parser ───────────────────────────────────────────────────────────

function parseIntent(text) {
  const t = text.toLowerCase().trim();

  // Weather — check multi-word modes first
  const weatherModes = ['heavy rain', 'light rain', 'apocalypse anarchy', 'apocalypse', 'rain', 'snow', 'clear', 'night', 'day'];
  for (const mode of weatherModes) {
    if (t.includes(mode)) {
      return { command: `/weather ${mode}` };
    }
  }

  // Todo — conversational patterns
  // "can you add a todo item to buy groceries"
  // "add buy groceries to my todo list"
  // "add a todo item buy groceries"
  // "reminder to call mom"
  // "add buy groceries"
  const todoPatterns = [
    /(?:add|create|put)\s+(?:a\s+)?(?:todo|to-do|task|item)\s+(?:to\s+)?(.+?)(?:\s+to\s+(?:my\s+)?(?:todo|to-do|task)\s*(?:list)?)?$/,
    /(?:add|put)\s+(.+?)\s+(?:to|on|in)\s+(?:my\s+)?(?:todo|to-do|task)\s*(?:list)?/,
    /(?:reminder|remind me)\s+(?:to\s+)?(.+)/,
    /(?:add|create|todo)\s+(.+)/,
  ];
  for (const re of todoPatterns) {
    const m = t.match(re);
    if (m) {
      const item = formatTodoItem(m[1]);
      return { command: `/todo ${item}` };
    }
  }

  // Timer — "start 20 minute timer", "countdown 10", "set timer for 5"
  if (/timer|countdown/.test(t)) {
    const num = t.match(/(\d+)/);
    const minutes = num ? parseInt(num[1], 10) : 5;
    return { command: `/timer ${minutes}` };
  }

  // Pomodoro — "focus for 45 minutes", "start focus mode", "pomodoro"
  if (/focus|pomodoro/.test(t)) {
    const num = t.match(/(\d+)/);
    const minutes = num ? parseInt(num[1], 10) : 25;
    return { command: `/pomodoro ${minutes}` };
  }

  // Pause
  if (/\b(pause|freeze)\b/.test(t)) {
    return { command: '/pause' };
  }

  // Resume
  if (/\b(resume|unpause|unfreeze)\b/.test(t)) {
    return { command: '/resume' };
  }

  // Notes
  if (/\b(notes|scratchpad|notepad)\b/.test(t)) {
    return { command: '/notes' };
  }

  return null;
}
