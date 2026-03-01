// ai-voice.js — Push-to-talk voice commands with deterministic intent parsing

let recognition = null;
let isListening = false;
let runCommandFn = null;
let setVisualStateFn = null;

export function initVoiceAssistant(runCommand, setVisualState) {
  if (!('webkitSpeechRecognition' in window)) {
    console.warn('[NeoTab] webkitSpeechRecognition not available');
    return;
  }

  runCommandFn = runCommand;
  setVisualStateFn = setVisualState;

  recognition = new webkitSpeechRecognition();
  recognition.lang = 'en-US';
  recognition.continuous = false;
  recognition.interimResults = false;

  recognition.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    console.log('[NeoTab VA] Heard:', transcript);
    handleTranscript(transcript);
  };

  recognition.onerror = (e) => {
    console.warn('[NeoTab VA] Recognition error:', e.error);
    setVisualStateFn('DESPAWN');
  };

  recognition.onend = () => {
    isListening = false;
  };

  // Push-to-talk: Shift + Space
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
}

function onKeyDown(e) {
  if (e.key === ' ' && e.shiftKey && !e.repeat) {
    e.preventDefault();
    startListening();
  }
}

function onKeyUp(e) {
  if (e.key === ' ' && isListening) {
    stopListening();
  }
}

function startListening() {
  if (isListening) return;
  isListening = true;

  // Don't start recognition if search input is focused
  if (document.activeElement?.id === 'search-input') {
    document.activeElement.blur();
  }

  setVisualStateFn('SPAWN');
  try {
    recognition.start();
  } catch {
    // Already started
  }
}

function stopListening() {
  if (!isListening) return;
  try {
    recognition.stop();
  } catch {
    // Already stopped
  }
  setVisualStateFn('PROCESSING');
}

async function handleTranscript(text) {
  const intent = parseIntent(text);
  if (!intent) {
    // No match — despawn silently
    setVisualStateFn('DESPAWN');
    return;
  }

  setVisualStateFn('RESPONDING');
  await runCommandFn(intent.command);

  // Hold RESPONDING briefly, then despawn
  setTimeout(() => {
    setVisualStateFn('DESPAWN');
  }, 1200);
}

// ─── Intent Parser ────────────────────────────────────────────────────────────

function parseIntent(text) {
  const t = text.toLowerCase().trim();

  // Weather — check multi-word modes first
  const weatherModes = ['heavy rain', 'light rain', 'apocalypse anarchy', 'apocalypse', 'rain', 'snow', 'clear', 'night', 'day'];
  for (const mode of weatherModes) {
    if (t.includes(mode)) {
      return { command: `/weather ${mode}` };
    }
  }

  // Todo — "add ...", "create task ...", "reminder ..."
  const todoMatch = t.match(/^(?:add|create\s+task|reminder|todo)\s+(.+)/);
  if (todoMatch) {
    return { command: `/todo ${todoMatch[1]}` };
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

  return null; // No match — silent no-op
}
