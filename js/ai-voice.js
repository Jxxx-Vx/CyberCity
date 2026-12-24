// ai-voice.js — The assistant's brain and voice: Groq, commands, speech in and out.
//
// Two ways in, kept apart on purpose:
//   sendTyped()        chat window. Never opens the mic, and never treats words
//                      like "stop" or "thanks" as voice controls.
//   handleUtterance()  microphone. Has the spoken controls and narrate mode.
// Both save to chat-store.js, which is also what the model remembers.
// The chat window itself lives in va-chat.js and listens through connectChat().

import { getSetting } from './settings.js';
import { findCustomPersonality, personaName } from './personalities.js';
import { getCurrentWeather } from './weather.js';
import { getSceneName } from './city.js';
import { getTimerState, cancelTimer } from './commands.js';
import { isVisualizerActive } from './audio.js';
import { addTab, switchTab, getTabList } from './notes.js';
import { showCommandResult } from './search.js';
import { setTTSAnalyser, clearTTSAnalyser, setTTSPrediction, clearTTSPrediction } from './ai-visual.js';
import { markdownToSpeech } from './markdown.js';
import {
  loadMessages, addMessage, updateMessage, removeMessage, currentConversation, buildContext,
} from './chat-store.js';

let recognition = null;
let runCommandFn = null;
let setVisualStateFn = null;
let micLabel = 'Default';

// Voice conversation state
let conversationActive = false;
let voiceSession = 0;      // changes whenever a voice conversation starts or ends
let voiceStarting = false; // greeting is being written or spoken; mic not open yet
let orbVisible = false;
let narrateMode = false;
let isSpeaking = false;    // true while VA is talking — ignore mic input
let lastNarrated = '';     // last text written in narrate mode (for undo)

// ─── Link to the chat window ─────────────────────────────────────────────────

let chat = { onChange() {}, onActivity() {}, onInterim() {}, onVoiceProblem() {}, isOpen: () => false, readAloud: () => false };

export function connectChat(handlers) {
  chat = { ...chat, ...handlers };
  emitActivity();
}

// ready | starting | listening | thinking | waiting | speaking
function emitActivity() {
  const state = request ? (request.waiting ? 'waiting' : 'thinking')
    : isSpeaking ? 'speaking'
    : voiceStarting ? 'starting'
    : conversationActive ? 'listening'
    : 'ready';
  chat.onActivity({ state, mic: conversationActive });
}

// The orb belongs to voice conversations; typed messages never bring it up
function visual(state) {
  if (state === 'SPAWN') orbVisible = true;
  if (!orbVisible) return;
  if (state === 'DESPAWN') orbVisible = false;
  setVisualStateFn(state);
}

// ─── LLM Chat (Groq) ────────────────────────────────────────────────────────

const LLM_MODEL = 'openai/gpt-oss-20b'; // llama-3.1-8b-instant was retired by Groq on 2026-08-16
const LLM_SYSTEM = `You are a voice assistant named Neo embedded in "NeoTab" — a cyberpunk-themed Chrome new-tab extension. Be casual, direct, and slightly witty. Your name is Neo; NeoTab is the dashboard you live in, so never introduce yourself as NeoTab.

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

// Appended to every personality — lets the LLM tell commands apart from questions
// and trigger dashboard actions itself
const COMMAND_NOTE = `

DASHBOARD COMMANDS — you can control the dashboard. Decide what the user wants:
1. A dashboard ACTION (change weather, add a todo, start a timer, etc.) → reply with a short confirmation, then on its own final line write exactly: CMD: <command>
2. A QUESTION or conversation (sports, news, facts, opinions, jokes, anything about the real world) → just answer. Never run a command for a question.
Words like "night", "rain", "focus" or "notes" inside a question are NOT commands. "Did the Warriors win last night?" is a question about basketball, not a request to set the weather to night. "Is it going to rain tomorrow?" is a question about real weather, not the dashboard.

Available commands (use these exact forms, one CMD line per action, at most 3):
/weather <heavy rain | rain | snow | clear | day | night | sunrise | apocalypse | apocalypse anarchy> — change the 3D scene's weather/time (sunrise works in every scene except the city)
/scene <city | earth | forest | tokyo | random> — switch the 3D background: the cyberpunk city, the whole Earth seen from space, a forest river, or a Tokyo alley
/scene <particle_lantern | particle_earth | particle_city | particle_wave | particle_koi | particle_torii> — a background that is one shape made of glowing particles (only rain, heavy rain, snow and clear work there)
/particle <on | off> — particles around the cursor, in whichever scene is showing
/todo <task> — add a todo item
/timer <minutes> — countdown timer
/canceltimer — cancel the running timer or focus session
/pomodoro <minutes> — focus session
/pause — pause the dashboard animation
/resume — resume it
/notes — toggle the notes scratchpad
/switchtab <number or name> — switch to another notes tab
/coinflip — flip a coin
/visualizer — toggle the audio visualizer

Example: user says "make it snow and remind me to call mom" → reply:
Snow's coming down, and I added that reminder.
CMD: /weather snow
CMD: /todo Call mom`;

// Commands the LLM may trigger via "CMD:" lines
const LLM_COMMANDS = ['/weather', '/scene', '/particle', '/todo', '/timer', '/canceltimer', '/pomodoro', '/pause', '/resume', '/notes', '/switchtab', '/coinflip', '/visualizer'];

// Split an LLM reply into the text to show and validated commands
function parseLLMReply(reply) {
  const commands = [];
  let inCode = false;
  const text = reply.replace(/【[^】]*】/g, '').replace(/[\u00a0\u2009\u202f]/g, ' ').split('\n').filter(line => {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    if (inCode) return true;
    if (/^\s*Result:/i.test(line)) return false; // history-only annotation
    const m = line.match(/^\s*(?:[-*]\s+)?[*`]*CMD:[*`]*\s*(\/\S.*?)[*`\s]*$/i);
    if (!m) return true;
    const name = m[1].split(/\s+/)[0].toLowerCase();
    if (LLM_COMMANDS.includes(name) && commands.length < 3) commands.push(m[1]);
    return false;
  }).join('\n').trim(); // keep the line breaks: Markdown depends on them
  return { text, commands };
}

const SEARCH_NOTE = `\n\nYou can search the web for current information (news, scores, prices, weather in real places, recent events). Only search when the question needs up-to-date facts. Never write citation markers such as 【1】.`;

// Appended to every personality — keeps the VA focused on the ongoing conversation
const CONVERSATION_NOTE = `

CONVERSATION: This is an ongoing conversation, and the messages above are its history — including dashboard actions already taken (shown as CMD lines with their results). Use it:
- Resolve follow-ups and references from earlier turns ("what about the Lakers?", "how many points did he score?", "do that again", "make it longer") — don't ask what they mean if the history makes it clear.
- Stay on the current topic unless the user changes it, and don't repeat information you already gave.
- Remember what the user told you earlier in the conversation (names, preferences, plans) and use it naturally.
- Never give the same answer twice. If the user asks something you already answered in this conversation, notice it and react like a person would ("you already asked me that" / "round two?"), then go deeper, take a different angle, or ask what specifically they want to know. Also vary your openers and phrasing — don't start replies the same way.
- When it fits, end with a short follow-up question to keep the conversation going — but not every time, and never when the user just gave a command.`;

// How to write depends on whether the reply is read or heard
const TYPED_NOTE = `

FORMAT: The user is typing in a chat window that renders Markdown. Answer simple things in a sentence or two of plain prose. When an answer has steps, options or several items, use Markdown lists with each item on its own line, and leave a blank line between blocks. Use a short heading only for longer answers, a table only for real comparisons, and fenced code blocks with a language for code. Never use LaTeX or HTML. Link with [descriptive text](https://…) only to URLs you actually found or are certain exist. Keep your personality in the wording.`;

const VOICE_NOTE = `

FORMAT: The user is talking to you and your reply is read aloud. Answer in one to three short, natural sentences with no lists, headings, tables, links or code. If they ask for something long, give the gist and offer to go on.`;

const HISTORY_LIMIT = 30;         // messages sent with each request
const HISTORY_CHARS = 7000;       // Groq's free tier allows about 8K tokens a minute in total
const MAX_REPLY_TOKENS = 1500;    // includes the model's short reasoning
const REPLY_TIMEOUT_MS = 60000;   // web searches can be slow
const MAX_AUTO_WAIT_S = 20;       // longer rate-limit waits are left to the user

function getDashboardState() {
  const weather = getCurrentWeather();
  const timer = getTimerState();
  const paused = document.body.classList.contains('paused');
  const notesOpen = document.getElementById('notes-overlay')?.classList.contains('open');
  const visualizer = isVisualizerActive();
  let todos = [];
  try { todos = JSON.parse(localStorage.getItem('neotab-todos') || '[]'); } catch { /* ignore */ }
  const pending = todos.filter(t => !t.done).map(t => t.text);

  const lines = [];
  const now = new Date();
  lines.push(`Time: ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })} | Date: ${now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`);
  const mode = weather.precipitation
    ? `${weather.precipitation}, ${weather.timeOfDay}`
    : weather.timeOfDay;
  lines.push(`Scene: ${getSceneName()}`);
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

export function llmReady() {
  return !!(getSetting('groq-enabled') && getSetting('groq-key'));
}

// Each character starts with a clean memory, so it doesn't pick up the previous
// one's voice from the history. The old messages stay visible above a divider.
function syncPersonality() {
  const persona = currentPersonality();
  const last = currentConversation().findLast(m => m.persona);
  if (last && last.persona !== persona) {
    addMessage({ role: 'divider', text: `Now talking to ${personaName(persona)}` });
  }
  return persona;
}

function buildSystemPrompt(persona, { voice, webSearch }) {
  return personalityPrompt(persona) + COMMAND_NOTE + CONVERSATION_NOTE
    + (webSearch ? SEARCH_NOTE : '')
    + (voice ? VOICE_NOTE : TYPED_NOTE)
    + '\n\nCurrent dashboard state: ' + getDashboardState();
}

// One Groq chat-completions call. Never throws.
// Returns { content, cut } or { error, detail, wait }, where error is one of
// setup | auth | rate | toolong | rejected | server | network | timeout | empty | stopped
async function groqChat(messages, { webSearch = false, temperature = 0.8, timeoutMs = REPLY_TIMEOUT_MS, signal, maxTokens = MAX_REPLY_TOKENS } = {}) {
  const key = String(getSetting('groq-key') || '').trim();
  if (!key) return { error: 'setup' };

  const controller = new AbortController();
  const onStop = () => controller.abort();
  if (signal?.aborted) return { error: 'stopped' };
  signal?.addEventListener('abort', onStop);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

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
        max_completion_tokens: maxTokens,
        reasoning_effort: 'low',
        include_reasoning: false,
        temperature, // higher = more varied wording; 0.5 made repeat questions get near-identical answers
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.warn(`[NeoTab VA] Groq ${res.status}: ${res.statusText}`, body);
      let detail = '';
      try { detail = JSON.parse(body).error?.message || ''; } catch { /* not JSON */ }
      if (res.status === 401 || res.status === 403) return { error: 'auth', detail };
      if (res.status === 413) return { error: 'toolong', detail };
      if (res.status === 429) return { error: 'rate', detail, wait: retryDelay(res, detail) };
      if (res.status >= 500) return { error: 'server', detail };
      return { error: 'rejected', detail };
    }

    const choice = (await res.json()).choices?.[0];
    const content = choice?.message?.content?.trim();
    if (!content) return { error: 'empty' };
    return { content, cut: choice.finish_reason === 'length' };
  } catch (err) {
    if (signal?.aborted) return { error: 'stopped' };
    if (err.name === 'AbortError') return { error: 'timeout' };
    console.warn('[NeoTab VA] Groq error:', err.message);
    return { error: 'network' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onStop);
  }
}

// Seconds until Groq accepts requests again, or null if it didn't say
function retryDelay(res, detail) {
  const header = parseFloat(res.headers.get('retry-after'));
  if (header >= 0) return Math.ceil(header);
  const m = detail.match(/try again in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i);
  if (!m || !m[0].match(/\d/)) return null;
  const seconds = m[4] === 'ms' ? 1 : parseFloat(m[3] || 0);
  return Math.ceil((m[1] || 0) * 3600 + (m[2] || 0) * 60 + seconds);
}

let request = null; // the one Groq reply in progress: { controller, voice, waiting }

// Ask for the next reply to the saved conversation
async function askLLM(persona, voice) {
  const current = { controller: new AbortController(), voice, waiting: false };
  const { signal } = current.controller;
  request = current;
  emitActivity();
  try {
    const webSearch = !!getSetting('groq-search');
    const ask = () => groqChat([
      { role: 'system', content: buildSystemPrompt(persona, { voice, webSearch }) },
      ...buildContext(HISTORY_LIMIT, HISTORY_CHARS),
    ], { webSearch, signal });

    let result = await ask();
    // The free tier's per-minute limit clears within seconds: wait it out once
    if (result.error === 'rate' && result.wait !== null && result.wait <= MAX_AUTO_WAIT_S) {
      current.waiting = true;
      emitActivity();
      await new Promise(resolve => {
        const timer = setTimeout(resolve, result.wait * 1000 + 250);
        signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); });
      });
      current.waiting = false;
      emitActivity();
      result = await ask();
    }
    return result;
  } finally {
    request = null;
    emitActivity();
  }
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
  const persona = syncPersonality();
  const reply = await groqChat([
    { role: 'system', content: personalityPrompt(persona) + VOICE_NOTE + '\n\nCurrent dashboard state: ' + getDashboardState() },
    ...buildContext(8, 2000), // lets the goodbye reference what you talked about
    { role: 'user', content: LINE_PROMPTS[kind] },
  ], { temperature: 0.95, timeoutMs: LINE_TIMEOUT_MS, maxTokens: 400 });
  return (reply.content && parseLLMReply(reply.content).text) || randomLine(fallbackLines);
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
let setTtsVolume = null; // changes the volume of the ElevenLabs reply being spoken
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
  emitActivity();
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

// Resolves when the text has been spoken, or as soon as it is interrupted
async function speak(text) {
  stopSpeaking(); // one voice at a time
  const speechText = markdownToSpeech(text);
  if (!speechText) return;
  const requestId = ++ttsRequestId;
  showTranscript(speechText);
  isSpeaking = true;
  emitActivity();

  try {
    // Try ElevenLabs first (if enabled)
    const elEnabled = getSetting('elevenlabs-enabled');
    const apiKey = elEnabled ? getSetting('elevenlabs-key') : '';
    const voiceId = getSetting('elevenlabs-voice') || 'EXAVITQu4vr4xnSDxMaL';

    if (apiKey) {
      try {
        await speakElevenLabs(speechText, apiKey, voiceId, requestId);
        if (requestId === ttsRequestId) chat.onVoiceProblem(null); // it works (again)
        return;
      } catch (err) {
        console.warn('[NeoTab VA] ElevenLabs failed, falling back to browser TTS:', err.message);
        chat.onVoiceProblem(err);
      }
    }

    // Fallback to built-in speechSynthesis
    if (requestId === ttsRequestId) await speakBrowser(speechText, requestId);
  } finally {
    if (requestId === ttsRequestId) {
      isSpeaking = false;
      emitActivity();
    }
  }
}

// The volume slider also works while a reply is being spoken
document.addEventListener('input', (e) => {
  if (e.target.dataset?.settingId === 'elevenlabs-volume') setTtsVolume?.(parseFloat(e.target.value));
});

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

// ElevenLabs' own explanation: { detail: { code or status, message } }, a plain
// text, or a list of things wrong with the request
function errorReason(body) {
  try {
    const { detail } = JSON.parse(body);
    if (typeof detail === 'string') return { reason: detail };
    const { code, status, message, msg } = (Array.isArray(detail) ? detail[0] : detail) ?? {};
    return { code: code || status, reason: message || msg };
  } catch {
    return {};
  }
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
        reject(Object.assign(new Error(`ElevenLabs ${res.status}: ${res.statusText}`), { status: res.status, ...errorReason(errBody) }));
        return;
      }

      const blob = await res.blob();
      if (requestId !== ttsRequestId) return resolve();
      const url = URL.createObjectURL(blob);
      activeTtsUrl = url;
      const audio = new Audio(url);
      activeTtsAudio = audio;
      activeTtsResolve = resolve;
      setTtsVolume = (v) => { audio.volume = v; };

      // Pipe audio through analyser so the orb reacts to VA speech
      try {
        if (!ttsAudioCtx) ttsAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (ttsAudioCtx.state === 'suspended') await ttsAudioCtx.resume();
        const source = ttsAudioCtx.createMediaElementSource(audio);
        const node = ttsAudioCtx.createAnalyser();
        node.fftSize = 512;
        node.smoothingTimeConstant = 0.3;
        source.connect(node);
        // After the analyser, so the orb moves the same at any volume
        const gain = ttsAudioCtx.createGain();
        node.connect(gain);
        gain.connect(ttsAudioCtx.destination);
        setTtsVolume = (v) => { gain.gain.value = v; };
        setTTSAnalyser(node);
      } catch (e) {
        console.warn('[NeoTab VA] TTS analyser setup failed:', e);
      }
      setTtsVolume(getSetting('elevenlabs-volume'));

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

// Chrome cuts its online voices off after about 15 seconds, so long text is
// spoken in sentence-sized pieces
function speechChunks(text) {
  const chunks = [];
  for (const sentence of text.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+|$)/g) || [text]) {
    const last = chunks.length - 1;
    if (last >= 0 && (chunks[last] + sentence).length <= 180) chunks[last] += sentence;
    else chunks.push(sentence);
  }
  return chunks.map(c => c.trim()).filter(Boolean);
}

async function speakBrowser(text, requestId) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  // Use voice from settings, fall back to cached default
  const preferred = getSetting('fallback-voice');
  const voice = (preferred && synth.getVoices().find(v => v.name === preferred)) || cachedVoice;

  for (const chunk of speechChunks(text)) {
    if (requestId !== ttsRequestId) return;
    await new Promise((resolve) => {
      // If the browser never reports the end, don't leave the mic deaf forever
      const watchdog = setTimeout(resolve, 5000 + chunk.length * 250);
      const finish = () => { clearTimeout(watchdog); resolve(); };
      activeTtsResolve = finish; // stopSpeaking() ends the wait right away

      const utter = new SpeechSynthesisUtterance(chunk);
      if (voice) utter.voice = voice;
      utter.rate = getSetting('voice-rate');
      utter.pitch = getSetting('voice-pitch');
      utter.volume = getSetting('voice-volume');
      // Build predicted speech timeline so the orb reacts to words
      utter.onstart = () => {
        if (requestId !== ttsRequestId) return;
        const timeline = buildSpeechTimeline(chunk, utter.rate || 1);
        const startTime = performance.now();
        setTTSPrediction(() => getTimelineLevel(timeline, startTime));
      };
      utter.onend = finish;
      utter.onerror = finish;
      synth.speak(utter);
    });
    if (requestId === ttsRequestId) { clearTTSPrediction(); activeTtsResolve = null; }
  }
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

  document.getElementById('va-indicator')?.addEventListener('click', () => toggleMic());

  // A question left hanging because its tab was closed can be sent again
  const last = loadMessages().at(-1);
  if (last?.role === 'user' && !last.failed && Date.now() - last.at > REPLY_TIMEOUT_MS * 1.5) {
    updateMessage(last.id, { failed: 'interrupted' });
  }

  if (!voiceAvailable()) {
    console.warn('[NeoTab] webkitSpeechRecognition not available');
    return;
  }

  recognition = new webkitSpeechRecognition();
  recognition.lang = 'en-US';
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const result = e.results[i];
      const transcript = result[0].transcript.trim();
      if (!transcript) continue;
      // While the assistant talks, the mic hears it too. Accept only an
      // explicit "stop" and ignore the rest so it doesn't answer itself.
      if (isSpeaking) {
        if (result.isFinal && /\bstop(?: it| talking| please)?$/.test(normalize(transcript))) stopByVoice();
        continue;
      }
      if (result.isFinal) hearUtterance(transcript);
      else interim += `${transcript} `;
    }
    if (interim) showTranscript(`${interim.trim()}...`);
    chat.onInterim(narrateMode ? '' : interim.trim());
  };

  recognition.onerror = (e) => {
    console.warn('[NeoTab VA] Recognition error:', e.error);
    if (e.error === 'no-speech' || !conversationActive) return; // onend restarts it
    // Close the mic but keep the conversation: only voice has stopped working
    endVoice();
    if (e.error !== 'aborted') { // aborted = another tab took the mic
      dropNotices();
      addMessage({ role: 'notice', kind: e.error });
      chat.onChange();
    }
  };

  recognition.onend = () => {
    // Chrome stops continuous recognition sometimes — restart if still active
    if (conversationActive && !voiceStarting) {
      try { recognition.start(); } catch { /* already running */ }
    }
  };

  // Detect active mic name
  navigator.mediaDevices?.enumerateDevices().then(devices => {
    const mic = devices.find(d => d.kind === 'audioinput' && d.deviceId === 'default')
      || devices.find(d => d.kind === 'audioinput');
    if (mic && mic.label) {
      micLabel = mic.label.replace(/\s*\(.*\)$/, ''); // strip trailing IDs
    }
  }).catch(() => { /* name is only cosmetic */ });
}

export const voiceAvailable = () => 'webkitSpeechRecognition' in window;

// ─── Conversation Control ────────────────────────────────────────────────────

export function toggleMic() {
  if (!recognition) return;
  if (!conversationActive) startVoice();
  // In the chat window the mic is just another way to type, so switching it
  // off is silent. Without the window, ending the conversation says goodbye.
  else if (chat.isOpen()) endVoice();
  else sayGoodbye();
}

async function startVoice() {
  const session = ++voiceSession;
  conversationActive = true;
  voiceStarting = true;
  emitActivity();
  dropNotices();
  chat.onChange();

  if (document.activeElement?.id === 'search-input') document.activeElement.blur();

  visual('SPAWN');
  showTranscript(`MIC: ${micLabel}`);

  const lastUserId = () => loadMessages().findLast(m => m.role === 'user')?.id;
  const before = lastUserId();
  const greeting = await personalityLine('greeting', GREETINGS);
  if (session !== voiceSession) return; // switched off while it was being written
  // Skip the hello if the user already typed something in the meantime
  if (lastUserId() === before) await deliver(greeting, [], true);
  if (session !== voiceSession) return;

  voiceStarting = false;
  visual('LISTENING');
  emitActivity();
  try { recognition.start(); } catch { /* already started */ }
}

// Close the mic. Never touches saved messages.
function endVoice() {
  voiceSession++;
  conversationActive = false;
  voiceStarting = false;
  narrateMode = false;
  try { recognition.stop(); } catch { /* already stopped */ }
  if (request?.voice) request.controller.abort();
  stopSpeaking();
  chat.onInterim('');
  visual('DESPAWN');
  emitActivity();
}

// End a voice conversation with a goodbye in the current personality
async function sayGoodbye() {
  const session = ++voiceSession;
  conversationActive = false;
  voiceStarting = false;
  narrateMode = false;
  try { recognition.stop(); } catch { /* already stopped */ }
  if (request?.voice) request.controller.abort();
  stopSpeaking();
  chat.onInterim('');
  visual('RESPONDING');

  const farewell = await personalityLine('farewell', FAREWELLS);
  if (session !== voiceSession) return; // mic switched back on meanwhile
  const speaking = deliver(farewell, [], true);
  // Voice-only conversations don't carry over into the next one. An open chat
  // window does: there, "New chat" is what clears the memory.
  if (!chat.isOpen()) {
    addMessage({ role: 'divider', text: 'Voice conversation ended' });
    chat.onChange();
  }
  await speaking;
  setTimeout(() => { if (session === voiceSession) visual('DESPAWN'); }, 400);
}

function dropNotices() {
  for (const m of loadMessages()) if (m.role === 'notice') removeMessage(m.id);
}

// ─── Messages In ─────────────────────────────────────────────────────────────

// Messages are answered strictly one after another, so replies can't cross
let queue = Promise.resolve();
let typedPending = false;

function enqueue(job) {
  queue = queue.then(job).catch(err => console.error('[NeoTab VA]', err));
  return queue;
}

// Send a message from the chat window. Returns false if a reply is still being
// written, so the caller can keep the draft.
export function sendTyped(text) {
  const message = text.trim();
  if (!message || typedPending || request) return false;
  typedPending = true;
  stopSpeaking();
  enqueue(() => respond(message, false)).finally(() => { typedPending = false; });
  return true;
}

// Send a message that got no answer again, as the newest one
export function retryMessage(id) {
  const message = loadMessages().find(m => m.id === id);
  if (!message || typedPending || request) return false;
  removeMessage(id);
  return sendTyped(message.text);
}

// Stop the reply being written, or the one being read aloud
export function stopCurrent() {
  request?.controller.abort();
  stopSpeaking();
}

export function speakMessage(id) {
  const message = loadMessages().find(m => m.id === id);
  if (message) speak(message.text);
}

export function previewVoice() {
  return speak(`Hi, I'm ${currentPersona().name}. This is how I sound.`);
}

export function currentPersona() {
  const id = currentPersonality();
  return { id, name: personaName(id) };
}

function hearUtterance(text) {
  showTranscript(text); // final version of what you said, held for reading
  if (!narrateMode && isStopPhrase(text)) { stopByVoice(); return; }
  const session = voiceSession;
  enqueue(() => (session === voiceSession ? handleUtterance(text) : undefined));
}

// Interrupt the reply; the conversation stays open
function stopByVoice() {
  stopCurrent();
  chat.onInterim('');
  if (!conversationActive) return;
  visual('LISTENING');
  showTranscript('Listening...');
}

async function handleUtterance(text) {
  if (narrateMode) {
    // Dictated text goes to the notes, not into the conversation
    if (isDismissPhrase(text) && !/\bthank/i.test(text)) await sayGoodbye();
    else await handleNarrate(text);
    return;
  }
  if (isDismissPhrase(text)) {
    syncPersonality();
    addMessage({ role: 'user', text });
    chat.onChange();
    await sayGoodbye();
    return;
  }
  await respond(text, true);
  if (conversationActive) {
    visual('LISTENING');
    showTranscript(narrateMode ? 'NARRATE MODE' : 'Listening...');
  }
}

// Save a message, work out what it wants, and answer it
async function respond(text, voice) {
  dropNotices();
  const persona = syncPersonality();
  const user = addMessage({ role: 'user', text });
  chat.onChange();
  chat.onInterim('');

  // Typed slash commands run exactly as written
  if (!voice && /^\/[a-z]+(?:\s|$)/i.test(text)) {
    await deliver('', [text], voice);
    return;
  }

  // The keyword matcher is instant, but only safe for spoken commands or when
  // there is no LLM. Questions always skip it, so "did the Warriors win last
  // night" isn't mistaken for "/weather night".
  const useLLM = llmReady();
  const intent = (voice || !useLLM) && !looksLikeQuestion(text.toLowerCase().trim()) ? parseIntent(text) : null;
  if (intent) {
    await runIntent(intent, voice);
    return;
  }

  if (!useLLM) {
    updateMessage(user.id, { failed: 'setup' });
    chat.onChange();
    if (voice) await speakWithOrb('I can only run dashboard commands until you add a Groq key in settings.');
    return;
  }

  if (voice) {
    visual('PROCESSING');
    showTranscript(`${text} · thinking...`); // keep your question visible while waiting
  }
  const result = await askLLM(persona, voice);

  if (result.error) {
    const { error, detail = '', wait = null } = result;
    updateMessage(user.id, { failed: error, detail, wait });
    chat.onChange();
    if (voice && error !== 'stopped') await speakWithOrb(SPOKEN_ERRORS[error] || "Sorry, I couldn't get a response.");
    return;
  }
  // The chat was cleared while the reply was on its way
  if (!loadMessages().some(m => m.id === user.id)) return;

  const { text: reply, commands } = parseLLMReply(result.content);
  await deliver(reply || (commands.length ? '' : '…'), commands, voice, { cut: result.cut, persona });
}

const SPOKEN_ERRORS = {
  auth: "Groq didn't accept your API key. Check it in settings.",
  rate: "I've hit Groq's free limit. Give it a minute.",
  network: "I can't reach Groq. Check your connection.",
  timeout: 'That took too long. Try again.',
};

async function speakWithOrb(text) {
  visual('RESPONDING');
  await speak(text);
}

// Show a reply, run its commands and speak it when that's wanted
async function deliver(text, commands, voice, { cut = false, persona = currentPersonality() } = {}) {
  const name = personaName(persona); // whoever was asked, even if switched since
  const message = addMessage({
    role: 'assistant', text, persona, name,
    ...(commands.length && { actions: commands.map(cmd => ({ cmd, state: 'pending' })) }),
    ...(cut && { cut }),
  });
  chat.onChange();

  const speech = voice ? speakWithOrb(text || 'Done.')
    : text && chat.readAloud() ? void speak(text) // the next message may interrupt it
    : null;
  const results = await Promise.all(commands.map(runAction));
  if (results.length) {
    updateMessage(message.id, {
      actions: commands.map((cmd, i) => ({
        cmd,
        state: results[i]?.action === 'error' ? 'error' : 'done',
        result: results[i]?.message || '',
      })),
    });
    chat.onChange();
  }
  await speech;
}

// Dashboard commands, plus the two that only the assistant has
async function runAction(command) {
  try {
    const [name, ...rest] = command.trim().split(/\s+/);
    if (/^\/canceltimer$/i.test(name)) {
      return cancelTimer()
        ? { action: 'success', message: 'TIMER CANCELLED' }
        : { action: 'error', message: 'NO TIMER IS RUNNING' };
    }
    if (/^\/switchtab$/i.test(name)) {
      const tab = findTab(rest.join(' '));
      if (!tab) return { action: 'error', message: 'TAB NOT FOUND' };
      switchTab(tab.id);
      return { action: 'success', message: `SWITCHED TO ${tab.name}` };
    }
    const result = await runCommandFn(command);
    if (result?.html) showCommandResult(result);
    return result;
  } catch (err) {
    console.error('[NeoTab VA] Command failed:', command, err);
    return { action: 'error', message: 'COMMAND FAILED' };
  }
}

// By number (1 = first) or by name
function findTab(target) {
  const tabs = getTabList();
  const wanted = target.trim().toLowerCase();
  return (/^\d+$/.test(wanted) && tabs[wanted - 1]) || tabs.find(t => t.name.toLowerCase() === wanted);
}

async function runIntent(intent, voice) {
  if (intent.command === '/narrate') {
    if (!voice) {
      await deliver('Dictation works by voice. Turn on the mic, open your notes and say "start narrating".', [], false);
      return;
    }
    narrateMode = true;
    await deliver("Narrate mode on. I'll type what you say.", [], true);
  } else if (intent.command === '/canceltimer') {
    await deliver(getTimerState().active ? 'Timer cancelled.' : 'No timer is running.', ['/canceltimer'], voice);
  } else if (intent.command === '/switchtab') {
    const tab = findTab(intent.tabTarget);
    await deliver(tab ? `Switched to ${tab.name}.` : "Couldn't find that tab.", [`/switchtab ${intent.tabTarget}`], voice);
  } else {
    await deliver(`Got it. ${buildResponse(intent)}.`, [intent.command, intent.also].filter(Boolean), voice);
  }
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

// ─── Spoken Controls ─────────────────────────────────────────────────────────
// These match only when the phrase is ALL that was said, so "how do I stop a
// container" and "what have I done wrong" stay ordinary questions.

function normalize(text) {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\w\s']/g, ' ').replace(/\s+/g, ' ').trim();
}

const FILLER = /\b(?:ok|okay|alright|all right|hey|well|so|no|nope|yeah|yes|cool|great|awesome|perfect|please|now|for now|just|then|a lot|very much|so much|man|buddy|neo|earl|jeeves|coach)\b/g;
const stripFiller = (t) => t.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();

function isStopPhrase(text) {
  return /^(?:stop(?: (?:it|that|talking|speaking))?|be quiet|quiet|hush|shut up)$/.test(stripFiller(normalize(text)));
}

function isDismissPhrase(text) {
  if (text.includes('?')) return false;
  const t = normalize(text);
  const DISMISS = /\b(?:that's all|thats all|that is all|that'll be all|that will be all|i'm done|im done|we're done|all done|done|good ?bye|bye bye|bye|good night|go away|thanks|thank you|dismiss(?:ed)?|never ?mind|shut down|see you(?: later)?|see ya(?: later)?)\b/g;
  return DISMISS.test(t) && stripFiller(t.replace(DISMISS, ' ')) === '';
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
  const el = document.getElementById('va-status');
  if (!el || !orbVisible) return; // the HUD line belongs to voice conversations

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

const SCENE_REPLIES = {
  city: 'Heading back to the city', earth: 'Here is the Earth', forest: 'Off to the forest',
  tokyo: 'Taking you to Tokyo', random: 'Taking you somewhere else',
  particle_lantern: 'Lighting the lantern', particle_earth: 'Here is the Earth, in particles', particle_city: 'Building a city of particles',
  particle_wave: 'Making waves', particle_koi: 'Here comes the koi', particle_torii: 'Raising the torii gate',
};

function buildResponse(intent) {
  const cmd = intent.command;

  if (cmd.startsWith('/weather ')) {
    const mode = cmd.replace('/weather ', '');
    return `Setting weather to ${mode}`;
  }
  if (cmd.startsWith('/scene ')) return SCENE_REPLIES[cmd.slice(7)];
  if (cmd.startsWith('/particle')) return cmd.endsWith('off') ? 'Particles off' : 'Particles on';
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
  const t = normalize(text);

  // Exit narrate mode
  if (isStopPhrase(t) || /^(?:stop|exit|end|quit) (?:narrat\w*|dictat\w*)(?: mode)?$/.test(t)) {
    narrateMode = false;
    visual('RESPONDING');
    await speak('Narrate mode off.');
    visual('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // Search bar
  const searchMatch = t.match(/^search\s+(?:for\s+)?(.+)/);
  if (searchMatch) {
    const query = searchMatch[1];
    narrateSearch(query);
    visual('RESPONDING');
    await speak(`Searching for ${query}`);
    visual('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // Open/close notes
  if (/^(open notes|close notes)$/.test(t)) {
    await runCommandFn('/notes');
    visual('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // New tab
  if (/^(new tab|add tab|create tab)$/.test(t)) {
    addTab();
    visual('RESPONDING');
    await speak('New tab created.');
    visual('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // Switch tab by name or number
  const tabMatch = t.match(/^(?:switch|go)\s+(?:to\s+)?tab\s+(.+)/);
  if (tabMatch) {
    const target = tabMatch[1].trim();
    const tab = findTab(target);
    if (tab) {
      switchTab(tab.id);
      visual('RESPONDING');
      await speak(`Switched to ${tab.name}.`);
    } else {
      visual('RESPONDING');
      await speak(`Couldn't find that tab.`);
    }
    visual('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // New line
  if (/^(new line|next line|line break)$/.test(t)) {
    narrateToNotes('\n');
    showTranscript('New line');
    visual('LISTENING');
    return;
  }

  // Delete last dictated text
  if (/^(delete that|erase that|undo that|undo|remove that)$/.test(t)) {
    undoNarration();
    showTranscript('Deleted');
    visual('LISTENING');
    return;
  }

  // Clear note
  if (/^(clear note|clear this|erase)$/.test(t)) {
    const editor = openNotesEditor();
    if (editor) {
      editor.replaceChildren();
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      lastNarrated = '';
    }
    visual('RESPONDING');
    await speak('Note cleared.');
    visual('LISTENING');
    showTranscript('Listening...');
    return;
  }

  // Default — dictate text to notes
  if (narrateToNotes(text)) {
    showTranscript(text);
  } else {
    visual('RESPONDING');
    await speak('Open notes first so I can write there.');
    visual('LISTENING');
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

// The notes editor, only while the notes window is open, with the caret at its end
function openNotesEditor() {
  const editor = document.getElementById('notes-editor');
  if (!editor || !document.getElementById('notes-overlay')?.classList.contains('open')) return null;
  editor.focus();
  const selection = window.getSelection();
  selection.selectAllChildren(editor);
  selection.collapseToEnd();
  return editor;
}

function narrateToNotes(text) {
  const editor = openNotesEditor();
  if (!editor) return false;
  if (text === '\n') {
    document.execCommand('insertParagraph');
    lastNarrated = '';
  } else {
    const needsSpace = lastNarrated || /\S$/.test(editor.innerText);
    lastNarrated = (needsSpace ? ' ' : '') + text;
    document.execCommand('insertText', false, lastNarrated);
  }
  return true;
}

// Remove the last dictated piece, if it is still at the end of the note
function undoNarration() {
  const editor = lastNarrated && openNotesEditor();
  if (!editor) return;
  const selection = window.getSelection();
  for (let i = 0; i < lastNarrated.length; i++) selection.modify('extend', 'backward', 'character');
  const same = (s) => s.replace(/\u00a0/g, ' ');
  if (same(selection.toString()) === same(lastNarrated)) document.execCommand('delete');
  selection.collapseToEnd();
  lastNarrated = '';
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatTodoItem(raw) {
  let s = raw.trim();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  s = s.replace(/\s+(like|so|um|uh)$/i, '');
  return s;
}

// ─── Intent Parser ───────────────────────────────────────────────────────────

// "take me to Tokyo", "fly to outer space", "forest scene", "surprise me with a new scene".
// The place has to end the sentence, so "go to Tokyo prices" or "show me forest fires" don't count.
const SCENE_NAMES = {
  tokyo: 'tokyo', earth: '(?:planet )?earth|planet|(?:outer )?space|orbit', forest: 'forest|woods',
  city: '(?:cyber ?|cyberpunk |synth ?|main |default )?city',
  // Earth and city are places too, so those need the word "particle"
  particle_lantern: '(?:particles? )?lantern', particle_earth: 'particles? (?:earth|planet)', particle_city: 'particles? city',
  particle_wave: '(?:particles? )?waves?', particle_koi: '(?:particles? )?koi(?: fish)?', particle_torii: '(?:particles? )?torii(?: gate)?',
};
const SCENE_GO = '(?:take (?:me|us)|bring (?:me|us)|go|let\'?s go|switch|change|move|turn|morph|fly|travel|head|show me|put (?:me|us)|set)';
const SCENE_FILL = '(?: (?:back|over|up|out|to|into|in|on|the|a|an|scene|background|it))*';

function parseScene(text) {
  const t = text.replace(/[.,!?]/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:hey|ok|okay|please|now|can you|could you|would you|will you|i want to|i wanna|i'd like to) )+/, '')
    .replace(/(?: (?:please|now|again|for me|instead))+$/, '');
  if (new RegExp(`^(?:${SCENE_GO}${SCENE_FILL} )?(?:a |the )?(?:random|different|another|new) (?:scene|background)$`).test(t)
    || /^(?:change|switch) (?:the )?(?:scene|background)$/.test(t) || /^surprise me with (?:a|another) (?:new |random |different )?(?:scene|background)$/.test(t)) return 'random';
  for (const [scene, names] of Object.entries(SCENE_NAMES)) {
    if (new RegExp(`^(?:${SCENE_GO}${SCENE_FILL} (?:${names})(?: scene| background)?|(?:the )?(?:${names}) (?:scene|background))$`).test(t)) return scene;
  }
  return null;
}

function parseIntent(text) {
  const t = text.toLowerCase().trim();

  const scene = parseScene(t);
  if (scene) return { command: `/scene ${scene}` };
  const particles = t.replace(/[.,!?]/g, '').match(/^(?:(?:please|can you|could you) )?(?:(?:turn|switch) (on|off) (?:the )?particles?(?: effects?| mode)?|(?:turn|switch) (?:the )?particles?(?: effects?| mode)? (on|off)|(?:show(?: me)?|start|enable|(stop|disable|hide)) (?:the )?particles?(?: effects?| mode)?)(?: please)?$/);
  if (particles) return { command: `/particle ${particles[3] || particles[1] === 'off' || particles[2] === 'off' ? 'off' : 'on'}` };
  const both = t.match(/^(.+?),? (?:and then|and|then) (.+)$/); // "take me to Tokyo and make it rain"
  const first = both && parseScene(both[1]), second = first && parseIntent(both[2]);
  if (second?.command.startsWith('/weather ')) return { command: `/scene ${first}`, also: second.command };

  // Weather — check multi-word modes first
  // Only fire when it sounds like a weather request: a short phrase ("night",
  // "heavy rain please") or a cue word ("make it night", "switch to snow").
  // Stops sentences like "I watched the game last night" from changing the scene.
  const weatherModes = ['heavy rain', 'light rain', 'apocalypse anarchy', 'apocalypse', 'rain', 'snow', 'clear', 'sunrise', 'night', 'day'];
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
