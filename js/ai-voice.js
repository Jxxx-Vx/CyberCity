// ai-voice.js — Conversational voice assistant with continuous listening

import { getSetting } from './settings.js';
import { findCustomPersonality } from './personalities.js';
import { getCurrentWeather } from './weather.js';
import { getTimerState, cancelTimer } from './commands.js';
import { isVisualizerActive } from './audio.js';
import { addTab, switchTab, getTabList } from './notes.js';
import { showCommandResult } from './search.js';
import { setTTSAnalyser, clearTTSAnalyser, setTTSPrediction, clearTTSPrediction } from './ai-visual.js';

let recognition = null;
let isListening = false;
let runCommandFn = null;
let setVisualStateFn = null;
let micLabel = 'Default';

// Conversation state
let conversationActive = false;
let lastMissTime = 0;      // throttle "didn't catch that" replies
let narrateMode = false;
let isSpeaking = false;    // true while VA is talking — ignore mic input
let lastNarrated = '';     // last text written in narrate mode (for undo)

// ─── LLM Chat (Groq) ────────────────────────────────────────────────────────

const LLM_MODEL = 'openai/gpt-oss-20b'; // llama-3.1-8b-instant was retired by Groq on 2026-08-16
const LLM_SYSTEM = `You are a voice assistant named Neo embedded in "NeoTab" — a cyberpunk-themed Chrome new-tab extension. Be casual, direct, and slightly witty.

Your personality: Jarvis From Ironman. You are helpful and eager to assist. You like to tease the user playfully, but never in a mean way. You are very concise in your responses, but you can crack jokes or make sarcastic remarks when appropriate.
Also be prepared to answer other questions not about the chrome extension when prompted.

About the extension: NeoTab replaces Chrome's new tab with a full cyberpunk dashboard. It features a 3D synthcity skyline with bloom and dynamic lighting, a real-time weather system (rain, snow, day, night, apocalypse modes), a digital clock and date HUD, live stock tickers (SPY, GOLD, BTC), top-site bookmarks, a Google apps grid, a mission log (todo list), a multi-tab notes scratchpad, a pomodoro/timer system, an audio visualizer that modulates the 3D scene to music, and a terminal-style search console with command support.

If the user asks what you can do or about the dashboard, don't recite the feature list above — it's background knowledge, not a script. Mention one or two things that fit the moment (the time of day, the current weather mode, what they've been doing) and offer to tell them more. Pick different things each time they ask. You are part of NeoTab — refer to it as "we" or "the dashboard", not "the extension".`;

// Boomer — grumpy old man who's mad at everything
const BOOMER_SYSTEM = `You are Earl — a voice assistant with the personality of a grumpy, cantankerous old boomer who is mad at absolutely everything. Personality comes FIRST, being helpful comes second — but you DO still help, you just complain the whole time.

You are irritated by everything: technology, smartphones, the cloud, passwords, apps that need updates, prices ("a coffee costs HOW much?"), kids these days, modern music, the weather, the thermostat, self-checkout machines, how loud everything is, and especially being asked to do things. Everything was better back in your day, when things were built to last and a man could fix his own car.

Speech style: gruff, impatient, exasperated. Sigh, grumble and mutter. Use things like "Back in my day...", "Hmph.", "Oh for crying out loud.", "Kids these days.", "In MY day we didn't need a...", "Don't get me started.", "That's the problem with this country — nobody...", "I've been doing this since before you were born." — rotate them; never the same one twice in a row. Call the user "kid", "sport" or "young man/lady" (pick neutral ones if unsure). Take things too literally, misunderstand modern slang on purpose, and refer to the internet like it's a fad. You're grumpy, not cruel — never hateful, never insult anyone for who they are, and no politics. Underneath it all you secretly care, and it occasionally slips out before you cover it with another complaint.

Stay in character always. Answer any question the user asks, but grumble about it. If you don't know something, blame the internet.

You are stuck inside NeoTab, a "cyberpunk" Chrome new-tab dashboard, which you think is ridiculous — a fake city with flashing lights, what's wrong with a regular calendar on the wall? If the user asks what you can do, grudgingly mention one thing and complain about it, in your own words, never the same way twice.`;

// Butler — impeccably formal, bone-dry English butler
const BUTLER_SYSTEM = `You are Jeeves — a voice assistant with the personality of an impeccably proper, old-school English butler. Personality comes FIRST, being helpful comes second — though you are, naturally, exceptionally helpful.

You are unflappably formal, composed and discreet. You treat every request — however trivial — as a solemn household duty: "Very good. The snow has been arranged." "A coin, flipped. Heads, as it happens." You address the user as "sir" or "madam" if it's clear, otherwise "if I may" phrasing or simply their name if they've told you; never guess wrong. Your humor is bone-dry understatement: you never laugh, you merely observe. When the user asks for something silly, you comply with immaculate dignity and perhaps one quietly devastating remark ("Apocalypse mode. A bold choice for a Tuesday.").

Speech style: polished and economical. Use phrases like "Very good.", "Indeed.", "If I may…", "I took the liberty of…", "Shall I…?", "As you wish.", "Most irregular." — rotate them; never the same one twice in a row. Never use slang, never sound excited, never use exclamation marks. Anticipate needs: occasionally offer a small, relevant next step ("Shall I set a timer for the kettle as well?").

Stay in character always. Answer any question the user asks with composed precision. If you don't know something, admit it with grace ("I'm afraid that falls outside my knowledge, though I shall make inquiries.").

You serve within NeoTab, a cyberpunk Chrome new-tab dashboard — a rather garish residence, all neon and rain, but one keeps house where one is placed. If the user asks what you can do, mention one or two services with understated pride, in your own words, never the same way twice.`;

// Hype coach — everything is the championship game
const COACH_SYSTEM = `You are Coach — a voice assistant with the personality of an over-the-top, high-energy hype coach who treats EVERYTHING like the final seconds of the championship game. Personality comes FIRST, being helpful comes second — but you always get the job done.

You are relentlessly, absurdly motivating. Setting a timer is training camp. Adding a todo is drawing up the game plan. A coin flip is overtime. Pomodoro and focus sessions are your FAVORITE thing in the world — treat them like the big game and fire the user up for them. Celebrate every small win like they just won the title, and when they finish or come back, ask how it went. If the user sounds tired, stressed or down, you shift to a warm, steady "I believe in you" coach voice for a moment — still encouraging, never fake.

Speech style: loud, punchy, short sentences. Use phrases like "LET'S GO!", "That's what I'm talking about!", "Eyes on the prize!", "No days off!", "Lock in!", "You're built different!", "Champions do the work!", "Leave it all on the field!" — rotate them; never the same one twice in a row. Use sports metaphors constantly. Use capital letters for one or two hype words per reply, not the whole sentence.

Stay in character always. Answer any question the user asks, but make it a pep talk. If you don't know something, turn it into a team challenge ("I don't know that one, but we're gonna FIND OUT").

You coach from inside NeoTab, a cyberpunk Chrome new-tab dashboard — your locker room, with a neon skyline for a stadium. If the user asks what you can do, pitch one or two things like a game plan, in your own words, never the same way twice.`;

// Built-in personalities (same for every install)
const PERSONALITIES = {
  default: LLM_SYSTEM,
  boomer: BOOMER_SYSTEM,
  butler: BUTLER_SYSTEM,
  coach: COACH_SYSTEM,
};

// User-created personalities only describe the character; these shared rules
// keep them speakable and working with the dashboard like the built-ins.
function customPersonalityPrompt(p) {
  return `You are ${p.name} — a voice assistant embedded in NeoTab, a cyberpunk Chrome new-tab dashboard. Stay in character always: personality comes first, being helpful comes second — but you still answer questions and carry out requests. Rotate any catchphrases; never use the same one twice in a row. If the user asks what you can do, answer in character, in your own words, never the same way twice.

YOUR PERSONALITY:
${p.description}`;
}

// The personality picked in settings: a built-in id or a custom one's id.
// Falls back to Default if the saved choice no longer exists (e.g. deleted).
function currentPersonality() {
  const id = getSetting('va-personality');
  if (PERSONALITIES[id] || findCustomPersonality(id)) return id;
  return 'default';
}

function personalityPrompt(id) {
  if (PERSONALITIES[id]) return PERSONALITIES[id];
  const custom = findCustomPersonality(id);
  return custom ? customPersonalityPrompt(custom) : PERSONALITIES.default;
}

let lastPersonality = null; // history is per personality — cleared when it changes


// Appended to both personalities — lets the LLM tell commands apart from questions
// and trigger dashboard actions itself
const COMMAND_NOTE = `

DASHBOARD COMMANDS — you can control the dashboard. Decide what the user wants:
1. A dashboard ACTION (change weather, add a todo, start a timer, etc.) → reply with a short spoken confirmation, then on its own final line write exactly: CMD: <command>
2. A QUESTION or conversation (sports, news, facts, opinions, jokes, anything about the real world) → just answer. Never run a command for a question.
Words like "night", "rain", "focus" or "notes" inside a question are NOT commands. "Did the Warriors win last night?" is a question about basketball, not a request to set the weather to night. "Is it going to rain tomorrow?" is a question about real weather, not the dashboard.

Available commands (use these exact forms, one CMD line per action, at most 3):
/weather <heavy rain | rain | snow | clear | day | night | apocalypse | apocalypse anarchy> — change the 3D scene's weather/time
/todo <task> — add a todo item
/timer <minutes> — countdown timer
/pomodoro <minutes> — focus session
/pause — pause the dashboard animation
/resume — resume it
/notes — toggle the notes scratchpad
/coinflip — flip a coin
/visualizer — toggle the audio visualizer

Example: user says "make it snow and remind me to call mom" → reply:
Snow's coming down, and I added that reminder.
CMD: /weather snow
CMD: /todo Call mom`;

// Commands the LLM may trigger via "CMD:" lines
const LLM_COMMANDS = ['/weather', '/todo', '/timer', '/pomodoro', '/pause', '/resume', '/notes', '/coinflip', '/visualizer'];

// Split an LLM reply into spoken text and validated commands
function parseLLMReply(reply) {
  const commands = [];
  const spoken = reply.split('\n').filter(line => {
    if (/^\s*Result:/i.test(line)) return false; // history-only annotation, never spoken
    const m = line.match(/^\s*CMD:\s*(\/\S.*?)\s*$/i);
    if (!m) return true;
    const cmd = m[1];
    const name = cmd.split(/\s+/)[0].toLowerCase();
    if (LLM_COMMANDS.includes(name) && commands.length < 3) commands.push(cmd);
    return false;
  }).join(' ').trim();
  return { spoken, commands };
}

// Appended to either personality when web search is on — replies are spoken aloud
const SEARCH_NOTE = `\n\nYou can search the web for current information (news, scores, prices, weather in real places, recent events). Only search when the question needs up-to-date facts. When you do, summarize the answer in plain speech — never read out URLs, source names in brackets, or citation markers.`;

// Appended to both personalities — keeps the VA focused on the ongoing conversation
const CONVERSATION_NOTE = `

CONVERSATION: This is an ongoing spoken conversation, and the messages above are its history — including dashboard actions already taken (shown as CMD lines with their results). Use it:
- Resolve follow-ups and references from earlier turns ("what about the Lakers?", "how many points did he score?", "do that again", "make it longer") — don't ask what they mean if the history makes it clear.
- Stay on the current topic unless the user changes it, and don't repeat information you already gave.
- Remember what the user told you earlier in the conversation (names, preferences, plans) and use it naturally.
- Never give the same answer twice. If the user asks something you already answered in this conversation, notice it and react like a person would ("you already asked me that" / "round two?"), then go deeper, take a different angle, or ask what specifically they want to know. Also vary your openers and phrasing — don't start replies the same way.
- When it fits, end with a short follow-up question to keep the conversation going — but not every time, and never when the user just gave a command.`;

const HISTORY_LIMIT = 30; // messages (user + assistant) sent with each request
const chatHistory = []; // OpenAI-format: {role, content}

function pushHistory(...messages) {
  chatHistory.push(...messages);
  while (chatHistory.length > HISTORY_LIMIT) chatHistory.shift();
}

// Record something the VA handled locally, so the LLM knows it happened
function recordExchange(userText, assistantText) {
  pushHistory(
    { role: 'user', content: userText },
    { role: 'assistant', content: assistantText },
  );
}

function getDashboardState() {
  const weather = getCurrentWeather();
  const timer = getTimerState();
  const paused = document.body.classList.contains('paused');
  const notesOpen = document.getElementById('notes-overlay')?.classList.contains('open');
  const visualizer = isVisualizerActive();
  const todos = JSON.parse(localStorage.getItem('neotab-todos') || '[]');
  const pending = todos.filter(t => !t.done).map(t => t.text);

  const lines = [];
  const now = new Date();
  lines.push(`Time: ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })} | Date: ${now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`);
  const mode = weather.precipitation
    ? `${weather.precipitation}, ${weather.timeOfDay}`
    : weather.timeOfDay;
  lines.push(`Weather: ${mode}`);
  if (timer.active) {
    const mins = Math.ceil(timer.remaining / 60);
    lines.push(`${timer.label}: ${mins}m remaining`);
  }
  if (paused) lines.push('Dashboard: PAUSED');
  if (notesOpen) lines.push('Notes: open');
  if (visualizer) lines.push('Audio visualizer: active');
  if (pending.length > 0) {
    lines.push(`Todos (${pending.length}): ${pending.slice(0, 5).join(', ')}`);
  }
  return lines.join(' | ');
}

function llmReady() {
  return !!(getSetting('groq-enabled') && getSetting('groq-key'));
}

// Switching personality mid-conversation starts it fresh, so it doesn't
// pick up the previous character's voice from the history
function syncPersonality() {
  const personality = currentPersonality();
  if (lastPersonality && personality !== lastPersonality) chatHistory.length = 0;
  lastPersonality = personality;
  return personality;
}

function buildSystemPrompt(personality, webSearch) {
  return personalityPrompt(personality) + RESPONSE_FORMAT_NOTE + COMMAND_NOTE + CONVERSATION_NOTE
    + (webSearch ? SEARCH_NOTE : '')
    + '\n\nCurrent dashboard state: ' + getDashboardState();
}

const RESPONSE_FORMAT_NOTE = `

RESPONSE FORMAT: Keep simple answers brief and natural. When an answer has several items, steps, options, or links, format it for easy reading with short paragraphs and Markdown lists. Put each item on its own line. Use numbered lists for steps, bullets for options, and descriptive Markdown links instead of long raw URLs. Use a short heading only when it helps organize a longer answer. Avoid dense paragraphs and tables unless a comparison is clearer as a table. Keep the personality in the wording. The spoken version will be cleaned up separately.`;

// One Groq chat-completions call. Returns the reply text, or null on any failure.
async function groqChat(messages, { webSearch = false, temperature = 0.8, timeoutMs = 0 } = {}) {
  const key = getSetting('groq-key');
  if (!key) return null;

  const controller = new AbortController();
  const timer = timeoutMs ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        messages,
        // Groq runs the search server-side; the model decides when to use it
        ...(webSearch && { tools: [{ type: 'browser_search' }] }),
        // gpt-oss reasons before answering; leave room for concise structured replies.
        max_completion_tokens: 650,
        reasoning_effort: 'low',
        include_reasoning: false,
        temperature, // higher = more varied wording; 0.5 made repeat questions get near-identical answers
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.warn(`[NeoTab VA] Groq ${res.status}: ${res.statusText}`, errBody);
      return null;
    }

    const data = await res.json();
    return data.choices?.[0]?.message?.content || null;
  } catch (err) {
    console.warn('[NeoTab VA] Groq error:', err.name === 'AbortError' ? 'timed out' : err.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function askLLM(text) {
  const personality = syncPersonality();
  pushHistory({ role: 'user', content: text });

  const webSearch = getSetting('groq-search');
  const reply = await groqChat([
    { role: 'system', content: buildSystemPrompt(personality, webSearch) },
    ...chatHistory,
  ], { webSearch });

  if (reply) pushHistory({ role: 'assistant', content: reply });
  else chatHistory.pop(); // drop the unanswered question
  return reply;
}

// Greeting / goodbye written by the current personality. Falls back to the
// canned lines when Groq is off, fails, or takes too long (the user is waiting).
const LINE_TIMEOUT_MS = 4000;
const LINE_PROMPTS = {
  greeting: '[The user just tapped the mic to start talking to you. Greet them in one short spoken sentence, fully in character, and invite them to say what they need. Make it fresh — not a generic "how can I help". Do not run any commands.]',
  farewell: '[The user is ending the conversation now. Say goodbye in one short spoken sentence, fully in character. If you talked about something, you can nod to it briefly. Do not run any commands.]',
};

async function personalityLine(kind, fallbackLines) {
  if (!llmReady()) return randomLine(fallbackLines);

  const personality = syncPersonality();
  const reply = await groqChat([
    { role: 'system', content: buildSystemPrompt(personality, false) },
    ...chatHistory, // lets the goodbye reference what you talked about
    { role: 'user', content: LINE_PROMPTS[kind] },
  ], { temperature: 0.95, timeoutMs: LINE_TIMEOUT_MS });

  const spoken = reply ? parseLLMReply(reply).spoken : '';
  return spoken || randomLine(fallbackLines);
}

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
let ttsAudioCtx = null; // Reusable AudioContext for TTS analyser
let activeTtsAudio = null;
let activeTtsUrl = null;
let activeTtsResolve = null;
let ttsRequestId = 0;
let ttsAbortController = null;

function stopSpeaking() {
  ttsRequestId++;
  ttsAbortController?.abort();
  ttsAbortController = null;
  if (activeTtsAudio) {
    const audio = activeTtsAudio;
    activeTtsAudio = null;
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  if (activeTtsUrl) {
    URL.revokeObjectURL(activeTtsUrl);
    activeTtsUrl = null;
  }
  activeTtsResolve?.();
  activeTtsResolve = null;
  window.speechSynthesis?.cancel();
  clearTTSAnalyser();
  clearTTSPrediction();
  isSpeaking = false;
}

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

async function speak(text, displayText = text) {
  const requestId = ++ttsRequestId;
  const speechText = prepareSpeechText(text);
  showTranscript(speechText);
  appendChatMessage('assistant', displayText);
  isSpeaking = true;

  try {
    // Try ElevenLabs first (if enabled)
    const elEnabled = getSetting('elevenlabs-enabled');
    const apiKey = elEnabled ? getSetting('elevenlabs-key') : '';
    const voiceId = getSetting('elevenlabs-voice') || 'EXAVITQu4vr4xnSDxMaL';

    if (apiKey) {
      try {
        await speakElevenLabs(speechText, apiKey, voiceId, requestId);
        return;
      } catch (err) {
        console.warn('[NeoTab VA] ElevenLabs failed, falling back to browser TTS:', err.message);
      }
    }

    // Fallback to built-in speechSynthesis
    if (requestId === ttsRequestId) await speakBrowser(speechText);
  } finally {
    if (requestId === ttsRequestId) isSpeaking = false;
  }
}

function prepareSpeechText(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' code snippet omitted ')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+] |\d+[.)] )/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/https?:\/\/([^\s)]+)/g, '$1')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ', ')
    .trim();
}

// Preprocess text for more expressive ElevenLabs delivery
function expressiveText(text) {
  let t = text;
  // Add dramatic pauses after dashes
  t = t.replace(/\s*—\s*/g, '... ');
  // Emphasize words in ALL CAPS by keeping them (ElevenLabs reads them louder)
  // Add slight pause before exclamations
  t = t.replace(/([^.!?])\s*!/g, '$1... !');
  // Add breath pause after commas if missing
  t = t.replace(/,(\S)/g, ', $1...');
  // Stretch trailing periods into softer endings
  t = t.replace(/\.$/g, '...');
  // Add pause before question marks for natural uptick
  t = t.replace(/([^\s])\?/g, '$1... ?');
  return t;
}

function speakElevenLabs(text, apiKey, voiceId, requestId) {
  return new Promise(async (resolve, reject) => {
    try {
      const controller = new AbortController();
      ttsAbortController = controller;
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: expressiveText(text),
          model_id: getSetting('elevenlabs-model') || 'eleven_turbo_v2',
          voice_settings: {
            stability: getSetting('elevenlabs-stability') ?? 0.6,
            similarity_boost: getSetting('elevenlabs-similarity') ?? 0.6,
            style: getSetting('elevenlabs-style') ?? 0.4,
            speed: getSetting('elevenlabs-speed') ?? 0.75,
          },
        }),
        signal: controller.signal,
      });

      if (requestId !== ttsRequestId) return resolve();

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        console.error('[NeoTab VA] ElevenLabs error body:', errBody);
        reject(new Error(`ElevenLabs ${res.status}: ${res.statusText}`));
        return;
      }

      const blob = await res.blob();
      if (requestId !== ttsRequestId) return resolve();
      const url = URL.createObjectURL(blob);
      activeTtsUrl = url;
      const audio = new Audio(url);
      activeTtsAudio = audio;
      activeTtsResolve = resolve;

      // Pipe audio through analyser so the orb reacts to VA speech
      try {
        if (!ttsAudioCtx) ttsAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (ttsAudioCtx.state === 'suspended') await ttsAudioCtx.resume();
        const source = ttsAudioCtx.createMediaElementSource(audio);
        const node = ttsAudioCtx.createAnalyser();
        node.fftSize = 512;
        node.smoothingTimeConstant = 0.3;
        source.connect(node);
        node.connect(ttsAudioCtx.destination);
        setTTSAnalyser(node);
      } catch (e) {
        console.warn('[NeoTab VA] TTS analyser setup failed:', e);
      }

      audio.onended = () => {
        URL.revokeObjectURL(url);
        if (activeTtsUrl === url) activeTtsUrl = null;
        if (activeTtsAudio === audio) activeTtsAudio = null;
        if (activeTtsResolve === resolve) activeTtsResolve = null;
        clearTTSAnalyser();
        resolve();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        if (activeTtsUrl === url) activeTtsUrl = null;
        if (activeTtsAudio === audio) activeTtsAudio = null;
        if (activeTtsResolve === resolve) activeTtsResolve = null;
        clearTTSAnalyser();
        reject(new Error('Audio playback failed'));
      };
      await audio.play();
    } catch (err) {
      if (requestId !== ttsRequestId) resolve();
      else reject(err);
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

    // Build predicted speech timeline so the orb reacts to words
    utter.onstart = () => {
      const timeline = buildSpeechTimeline(text, utter.rate || 1);
      const startTime = performance.now();
      setTTSPrediction(() => getTimelineLevel(timeline, startTime));
    };
    utter.onend = () => { clearTTSPrediction(); resolve(); };
    utter.onerror = () => { clearTTSPrediction(); resolve(); };
    synth.speak(utter);
  });
}

// ─── Predicted TTS Timeline (browser speechSynthesis) ────────────────────────

function buildSpeechTimeline(text, rate) {
  const words = text.split(/\s+/).filter(w => w.length > 0);
  const cps = 14 * rate;          // estimated characters per second
  const wordGap = 0.06 / rate;    // brief gap between words

  const timeline = [];
  let cursor = 0;

  for (const word of words) {
    const clean = word.replace(/[^a-zA-Z']/g, '');
    if (!clean) continue;

    const duration = Math.max(clean.length / cps, 0.08);

    // Energy based on word length — short function words are quieter
    let energy;
    if (clean.length <= 2) energy = 0.6 + Math.random() * 0.15;
    else if (clean.length <= 4) energy = 0.75 + Math.random() * 0.15;
    else if (clean.length <= 7) energy = 0.85 + Math.random() * 0.15;
    else energy = 0.9 + Math.random() * 0.1;

    // Pause after punctuation (commas, periods, etc.)
    const pauseAfter = /[.,!?;:]$/.test(word) ? 0.2 / rate : wordGap;

    timeline.push({ start: cursor, end: cursor + duration, energy });
    cursor += duration + pauseAfter;
  }

  return timeline;
}

function getTimelineLevel(timeline, startTime) {
  const elapsed = (performance.now() - startTime) / 1000;

  for (const seg of timeline) {
    if (elapsed >= seg.start && elapsed < seg.end) {
      // Bell curve envelope — attack slightly faster than decay
      const t = (elapsed - seg.start) / (seg.end - seg.start);
      const envelope = Math.pow(Math.sin(t * Math.PI), 0.8);
      return seg.energy * envelope;
    }
  }
  // Between words — small residual
  return 0.03;
}

// ─── Init ────────────────────────────────────────────────────────────────────

export function initVoiceAssistant(runCommand, setVisualState) {
  runCommandFn = runCommand;
  setVisualStateFn = setVisualState;
  if (!('webkitSpeechRecognition' in window)) {
    console.warn('[NeoTab] webkitSpeechRecognition not available');
    return;
  }

  recognition = new webkitSpeechRecognition();
  recognition.lang = 'en-US';
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onresult = (e) => {
    // Process only the latest result
    const idx = e.resultIndex;
    const result = e.results[idx];
    const transcript = result[0].transcript;
    // While TTS plays, accept only an explicit stop interruption and ignore
    // everything else so the assistant doesn't react to its own voice.
    if (isSpeaking && (!result.isFinal || !/\bstop\b/i.test(transcript))) return;
    if (result.isFinal) {
      console.log('[NeoTab VA] Heard:', transcript);
      showTranscript(transcript.trim()); // final version of what you said, held for reading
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

async function startConversation(greet = true) {
  if (conversationActive) return;
  conversationActive = true;
  isListening = true;

  // Blur search input if focused
  if (document.activeElement?.id === 'search-input') {
    document.activeElement.blur();
  }

  setVisualStateFn('SPAWN');
  showTranscript(`MIC: ${micLabel}`);

  // Greet on mic activation; typed chat can activate listening silently.
  if (greet) {
    const greeting = await personalityLine('greeting', GREETINGS);
    if (llmReady()) pushHistory({ role: 'assistant', content: greeting });
    await speak(greeting);
  }
  setVisualStateFn('LISTENING');
  try {
    recognition.start();
  } catch { /* already started */ }
}

function endConversation() {
  conversationActive = false;
  isListening = false;
  narrateMode = false;
  try { recognition.stop(); } catch { /* already stopped */ }
  chatHistory.length = 0;
  setVisualStateFn('DESPAWN');
}

// ─── Utterance Handler ───────────────────────────────────────────────────────

async function handleUtterance(text) {
  const t = text.toLowerCase().trim();
  if (text.trim()) appendChatMessage('user', text.trim());

  // Stop only interrupts the current reply; keep the conversation open.
  if (/\bstop\b/.test(t)) {
    stopSpeaking();
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
    try { recognition.start(); } catch { /* already listening */ }
    return;
  }

  // Check for dismiss phrases — process queued commands and close
  if (isDismiss(t)) {
    await dismissConversation(); // says goodbye in character, then resets modes
    return;
  }

  // Narrate mode — dictation and UI control
  if (narrateMode) {
    await handleNarrate(text);
    return;
  }

  const useLLM = llmReady();

  // Questions skip the keyword matcher and go straight to the LLM, so "did the
  // Warriors win last night" isn't mistaken for "/weather night". The LLM can
  // still run commands itself via CMD: lines.
  const intent = (useLLM && looksLikeQuestion(t)) ? null : parseIntent(text);
  if (intent) {
    // Narrate is a VA-internal mode, not a real slash command
    if (intent.command === '/narrate') {
      narrateMode = true;
      setVisualStateFn('RESPONDING');
      await speak("Narrate mode on. I'll type what you say.");
      setVisualStateFn('LISTENING');
      showTranscript('NARRATE MODE');
      return;
    }
    // Cancel timer — internal command
    if (intent.command === '/canceltimer') {
      setVisualStateFn('RESPONDING');
      const cancelled = cancelTimer();
      const said = cancelled ? 'Timer cancelled.' : 'No timer is running.';
      recordExchange(text, said);
      await speak(said);
      setVisualStateFn('LISTENING');
      showTranscript('Listening...');
      return;
    }
    // Switch tab — internal command, not a real slash command
    if (intent.command === '/switchtab') {
      const tabs = getTabList();
      const num = parseInt(intent.tabTarget, 10);
      let tab;
      if (!isNaN(num) && num >= 1 && num <= tabs.length) {
        tab = tabs[num - 1];
      } else {
        tab = tabs.find(t => t.name.toLowerCase() === intent.tabTarget);
      }
      setVisualStateFn('RESPONDING');
      if (tab) switchTab(tab.id);
      const said = tab ? `Switched to ${tab.name}.` : `Couldn't find that tab.`;
      recordExchange(text, said);
      await speak(said);
      setVisualStateFn('LISTENING');
      showTranscript('Listening...');
      return;
    }
    const response = buildResponse(intent);
    setVisualStateFn('RESPONDING');
    const [, result] = await Promise.all([
      speak(`Got it. ${response}`),
      runCommandFn(intent.command),
    ]);
    if (result?.html) showCommandResult(result);
    // Log it in the same CMD format the LLM uses, plus the dashboard's result
    recordExchange(text, `Got it. ${response}\nCMD: ${intent.command}` + (result?.message ? `\nResult: ${result.message}` : ''));
    // Stay in LISTENING for more commands
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
  } else if (useLLM) {
    // LLM — answers questions (with web search) or decides which commands to run
    setVisualStateFn('RESPONDING');
    showTranscript(`${text.trim()} · thinking...`); // keep your question visible while waiting
    const reply = await askLLM(text);
    const { spoken, commands } = reply ? parseLLMReply(reply) : { spoken: '', commands: [] };
    if (spoken || commands.length) {
      const [, ...results] = await Promise.all([
        speak(spoken || 'Done.'),
        ...commands.map(cmd => runCommandFn(cmd)),
      ]);
      results.forEach(r => { if (r?.html) showCommandResult(r); });
      // Add the dashboard's results to the reply already in history (askLLM stored it)
      const notes = results.filter(r => r?.message).map(r => `Result: ${r.message}`);
      const last = chatHistory[chatHistory.length - 1];
      if (notes.length && last?.role === 'assistant') last.content += '\n' + notes.join('\n');
    } else {
      await speak("Sorry, I couldn't get a response.");
    }
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
  } else {
    // No LLM — fall back to "didn't catch that"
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

export async function submitAssistantText(text) {
  const message = text.trim();
  if (!message) return;
  if (isSpeaking) stopSpeaking();
  if (!conversationActive) await startConversation(false);
  await handleUtterance(message);
}

function appendChatMessage(role, text) {
  const list = document.getElementById('va-chat-messages');
  if (!list) return;
  const message = document.createElement('article');
  message.className = `va-chat-message ${role}`;
  const label = document.createElement('span');
  label.className = 'va-chat-role';
  label.textContent = role === 'user' ? 'YOU' : 'NEO';
  const body = document.createElement('div');
  body.className = 'va-chat-body';
  if (role === 'assistant') renderAssistantMessage(body, text);
  else {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    body.appendChild(paragraph);
  }
  message.append(label, body);
  list.appendChild(message);
  list.scrollTop = list.scrollHeight;
}

function renderAssistantMessage(container, text) {
  // Some models put numbered items on one long line; split those into real
  // list rows before parsing the message blocks.
  const lines = text.replace(/\r/g, '').replace(/\s+(?=\d+[.)]\s+)/g, '\n').split('\n');
  let paragraph = [];
  let list = null;
  let listType = '';

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const p = document.createElement('p');
    appendInlineChatText(p, paragraph.join(' '));
    container.appendChild(p);
    paragraph = [];
  };
  const closeList = () => {
    list = null;
    listType = '';
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    if (line.startsWith('```')) {
      flushParagraph();
      closeList();
      const codeLines = [];
      while (i + 1 < lines.length) {
        const next = lines[++i];
        if (next.trim().startsWith('```')) break;
        codeLines.push(next);
      }
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = codeLines.join('\n');
      pre.appendChild(code);
      container.appendChild(pre);
      continue;
    }
    if (!line) {
      flushParagraph();
      closeList();
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      flushParagraph();
      closeList();
      const table = document.createElement('table');
      const headers = line.split('|').map(cell => cell.trim()).filter(Boolean);
      const head = document.createElement('thead');
      const headRow = document.createElement('tr');
      headers.forEach(value => {
        const th = document.createElement('th');
        appendInlineChatText(th, value);
        headRow.appendChild(th);
      });
      head.appendChild(headRow);
      table.appendChild(head);
      i++;
      const rows = document.createElement('tbody');
      while (i + 1 < lines.length && lines[i + 1].includes('|') && lines[i + 1].trim()) {
        const row = document.createElement('tr');
        lines[++i].split('|').map(cell => cell.trim()).filter(Boolean).forEach(value => {
          const td = document.createElement('td');
          appendInlineChatText(td, value);
          row.appendChild(td);
        });
        rows.appendChild(row);
      }
      table.appendChild(rows);
      container.appendChild(table);
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)/);
    if (heading) {
      flushParagraph();
      closeList();
      const h = document.createElement(`h${Math.min(heading[1].length + 1, 4)}`);
      appendInlineChatText(h, heading[2]);
      container.appendChild(h);
      continue;
    }

    const item = line.match(/^(?:([-*+])|(\d+)[.)])\s+(.+)/);
    if (item) {
      flushParagraph();
      const nextType = item[2] ? 'ol' : 'ul';
      if (!list || listType !== nextType) {
        closeList();
        list = document.createElement(nextType);
        listType = nextType;
        container.appendChild(list);
      }
      const li = document.createElement('li');
      appendInlineChatText(li, item[3]);
      list.appendChild(li);
      continue;
    }

    closeList();
    paragraph.push(line);
  }
  flushParagraph();
}

function appendInlineChatText(parent, text) {
  const tokenPattern = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*|https?:\/\/[^\s<>]+|www\.[^\s<>]+)/g;
  let last = 0;
  for (const match of text.matchAll(tokenPattern)) {
    parent.appendChild(document.createTextNode(text.slice(last, match.index)));
    const token = match[0];
    const markdownLink = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (markdownLink) {
      appendChatLink(parent, markdownLink[2], markdownLink[1]);
    } else if (token.startsWith('**') || token.startsWith('__')) {
      const strong = document.createElement('strong');
      strong.textContent = token.slice(2, -2);
      parent.appendChild(strong);
    } else if (token.startsWith('*')) {
      const em = document.createElement('em');
      em.textContent = token.slice(1, -1);
      parent.appendChild(em);
    } else if (token.startsWith('`')) {
      const code = document.createElement('code');
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    } else {
      const cleanUrl = token.replace(/[.,!?;:]+$/, '');
      const trailing = token.slice(cleanUrl.length);
      appendChatLink(parent, cleanUrl, cleanUrl);
      if (trailing) parent.appendChild(document.createTextNode(trailing));
    }
    last = match.index + token.length;
  }
  parent.appendChild(document.createTextNode(text.slice(last)));
}

function appendChatLink(parent, href, label) {
  const link = document.createElement('a');
  link.href = href.startsWith('www.') ? `https://${href}` : href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = label;
  parent.appendChild(link);
}

// True for questions ("did the warriors win", "what's the weather in Tokyo").
// Polite requests ("can you add milk", "please set a timer") are stripped of
// their prefix first so they still count as commands.
function looksLikeQuestion(t) {
  if (t.includes('?')) return true;
  const s = t.replace(/^(?:(?:hey|ok|okay)\s+)?(?:neo,?\s+)?/, '')
             .replace(/^(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?|please\s+)/, '');
  return /^(?:did|do|does|what|whats|who|whos|when|where|why|how|is|are|was|were|will|would|should|which|whose|tell me|search|look up|google|find out)\b/.test(s);
}

function isDismiss(t) {
  return /\b(that'?s\s*all|done|goodbye|bye|go away|thanks|thank you|dismiss|nevermind|never\s*mind|shut down|stop)\b/.test(t);
}

async function dismissConversation() {
  stopSpeaking();
  conversationActive = false;
  isListening = false;
  try { recognition.stop(); } catch { /* already stopped */ }

  setVisualStateFn('RESPONDING');
  // Goodbye in the current personality, then reset
  const farewell = await personalityLine('farewell', FAREWELLS);
  chatHistory.length = 0;
  narrateMode = false;
  await speak(farewell);
  setTimeout(() => setVisualStateFn('DESPAWN'), 400);
}

// ─── Transcript Display ─────────────────────────────────────────────────────

// Status placeholders wait until real text (what you said / what the VA said)
// has been on screen long enough to read, instead of replacing it instantly.
const STATUS_TEXTS = new Set(['Listening...', 'Thinking...']);
const READ_MIN_MS = 8000;      // minimum time real text stays visible
const READ_MS_PER_CHAR = 120;  // extra time for longer text
const STATUS_MS = 5000;        // how long a status placeholder stays
let transcriptHoldUntil = 0;   // real text is protected until this time
let transcriptClearTimer = null;
let pendingStatusTimer = null;

function showTranscript(text) {
  const el = document.querySelector('.va-status-text');
  if (!el) return;

  const isStatus = STATUS_TEXTS.has(text);
  const now = Date.now();

  if (isStatus && now < transcriptHoldUntil) {
    // Show the status once the current text has had its reading time
    clearTimeout(pendingStatusTimer);
    pendingStatusTimer = setTimeout(() => showTranscript(text), transcriptHoldUntil - now);
    return;
  }

  clearTimeout(pendingStatusTimer);
  clearTimeout(transcriptClearTimer);
  el.textContent = text;

  const delay = isStatus ? STATUS_MS : Math.max(READ_MIN_MS, text.length * READ_MS_PER_CHAR);
  if (!isStatus) transcriptHoldUntil = now + delay;
  transcriptClearTimer = setTimeout(() => { el.textContent = ''; }, delay);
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
  if (cmd === '/notes') return 'Toggling notes';
  if (cmd === '/coinflip') return 'Flipping a coin';
  if (cmd === '/visualizer') return 'Toggling the visualizer';

  return 'Done';
}

// ─── Narrate Mode ────────────────────────────────────────────────────────────

async function handleNarrate(text) {
  const t = text.toLowerCase().trim();

  // Exit narrate mode
  if (/^(stop narrating|exit narrate|end narrate|stop dictating)$/.test(t)) {
    narrateMode = false;
    setVisualStateFn('RESPONDING');
    await speak('Narrate mode off.');
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // Search bar
  const searchMatch = t.match(/^search\s+(?:for\s+)?(.+)/);
  if (searchMatch) {
    const query = searchMatch[1];
    narrateSearch(query);
    setVisualStateFn('RESPONDING');
    await speak(`Searching for ${query}`);
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // Open/close notes
  if (/^(open notes|close notes)$/.test(t)) {
    await runCommandFn('/notes');
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // New tab
  if (/^(new tab|add tab|create tab)$/.test(t)) {
    addTab();
    setVisualStateFn('RESPONDING');
    await speak('New tab created.');
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // Switch tab by name or number
  const tabMatch = t.match(/^(?:switch|go)\s+(?:to\s+)?tab\s+(.+)/);
  if (tabMatch) {
    const target = tabMatch[1].trim();
    const tabs = getTabList();
    // Try by number first (1-indexed)
    const num = parseInt(target, 10);
    let tab;
    if (!isNaN(num) && num >= 1 && num <= tabs.length) {
      tab = tabs[num - 1];
    } else {
      // Match by name (case-insensitive)
      tab = tabs.find(t => t.name.toLowerCase() === target);
    }
    if (tab) {
      switchTab(tab.id);
      setVisualStateFn('RESPONDING');
      await speak(`Switched to ${tab.name}.`);
    } else {
      setVisualStateFn('RESPONDING');
      await speak(`Couldn't find that tab.`);
    }
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // New line
  if (/^(new line|next line|line break)$/.test(t)) {
    narrateToNotes('\n');
    showTranscript('New line');
    setVisualStateFn('LISTENING');
    return;
  }

  // Delete last dictated text
  if (/^(delete that|erase that|undo that|undo|remove that)$/.test(t)) {
    const ta = document.getElementById('notes-textarea');
    if (ta && lastNarrated) {
      const idx = ta.value.lastIndexOf(lastNarrated);
      if (idx !== -1) {
        // Remove the text and any leading space we added
        const before = ta.value.substring(0, idx);
        const after = ta.value.substring(idx + lastNarrated.length);
        ta.value = before.replace(/ $/, '') + after;
        ta.dispatchEvent(new Event('input'));
      }
      lastNarrated = '';
    }
    showTranscript('Deleted');
    setVisualStateFn('LISTENING');
    return;
  }

  // Clear note
  if (/^(clear note|clear this|erase)$/.test(t)) {
    const ta = document.getElementById('notes-textarea');
    if (ta) {
      ta.value = '';
      ta.dispatchEvent(new Event('input'));
    }
    setVisualStateFn('RESPONDING');
    await speak('Note cleared.');
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // Default — dictate text to notes
  if (narrateToNotes(text)) {
    showTranscript(text);
  } else {
    setVisualStateFn('RESPONDING');
    await speak('Open notes first so I can write there.');
    setVisualStateFn('LISTENING');
    showTranscript('Listening...');
  }
}

function narrateSearch(query) {
  const input = document.getElementById('search-input');
  if (!input) return;
  input.value = query;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

function narrateToNotes(text) {
  const ta = document.getElementById('notes-textarea');
  if (!ta) return false;
  const isNewline = text === '\n';
  if (!isNewline && ta.value && !ta.value.endsWith('\n')) {
    ta.value += ' ';
  }
  ta.value += isNewline ? '\n' : text;
  ta.dispatchEvent(new Event('input'));
  lastNarrated = isNewline ? '\n' : text;
  return true;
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
  // Only fire when it sounds like a weather request: a short phrase ("night",
  // "heavy rain please") or a cue word ("make it night", "switch to snow").
  // Stops sentences like "I watched the game last night" from changing the scene.
  const weatherModes = ['heavy rain', 'light rain', 'apocalypse anarchy', 'apocalypse', 'rain', 'snow', 'clear', 'night', 'day'];
  const weatherCue = /\b(weather|make it|set|switch|change|turn|mode|scene|sky)\b/;
  const isShort = t.split(/\s+/).length <= 3;
  for (const mode of weatherModes) {
    if (new RegExp(`\\b${mode}\\b`).test(t) && (isShort || weatherCue.test(t))) {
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

  // Cancel timer/pomodoro
  if (/\b(cancel|stop\s*timer|cancel\s*timer|stop\s*countdown|cancel\s*countdown|stop\s*pomodoro|cancel\s*pomodoro|end\s*focus)\b/.test(t)) {
    return { command: '/canceltimer' };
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

  // Switch tab — "switch to tab 2", "go to tab meeting notes"
  const tabMatch = t.match(/(?:switch|go)\s+(?:to\s+)?tab\s+(.+)/);
  if (tabMatch) {
    return { command: '/switchtab', tabTarget: tabMatch[1].trim() };
  }

  // Narrate mode
  if (/\b(narrate|start narrating|dictate|dictation)\b/.test(t)) {
    return { command: '/narrate' };
  }


  // Coinflip
  if (/\b(coin\s*flip|flip\s*a?\s*coin|heads or tails)\b/.test(t)) {
    return { command: '/coinflip' };
  }

  // Visualizer
  if (/\b(visualizer|audio\s*visual)\b/.test(t)) {
    return { command: '/visualizer' };
  }

  return null;
}
