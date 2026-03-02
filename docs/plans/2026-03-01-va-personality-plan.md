# VA Personality Engine — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a mood system and context-aware reactive commentary to the Voice Assistant so it feels like a snarky character, not a command parser.

**Architecture:** New `js/ai-personality.js` module owns all personality logic — mood state machine, context reading (time/battery/todos/weather/session), and response pools indexed by `[commandType][mood]`. `ai-voice.js` imports personality functions and delegates all response generation. No AI APIs — pure deterministic string selection.

**Tech Stack:** Vanilla ES modules, Battery API, localStorage reads, existing weather.js getter.

---

### Task 1: Export weather state from weather.js

**Files:**
- Modify: `js/weather.js:10`

**Step 1: Add a getter for current precipitation state**

At line 10, `let precipitation = null;` already exists. Add an export function after `setWeather()` (after line 898):

```js
export function getCurrentWeather() {
  return precipitation || 'clear';
}
```

**Step 2: Commit**

```bash
git add js/weather.js
git commit -m "feat(weather): export getCurrentWeather getter for personality module"
```

---

### Task 2: Create ai-personality.js — mood engine + context reader

**Files:**
- Create: `js/ai-personality.js`

**Step 1: Write the personality module skeleton**

Create `js/ai-personality.js` with mood state machine, context reader, and session tracking:

```js
// ai-personality.js — Mood engine + context-aware response generation

import { getCurrentWeather } from './weather.js';

// ─── Mood State Machine ─────────────────────────────────────────────────────

const MOODS = { NEUTRAL: 'NEUTRAL', AMUSED: 'AMUSED', BORED: 'BORED', SARCASTIC: 'SARCASTIC' };

let currentMood = MOODS.NEUTRAL;
let sessionStartTime = 0;
let sessionCommandCount = 0;
let lastDismissTime = 0;

export function startSession() {
  sessionStartTime = Date.now();
  sessionCommandCount = 0;
  currentMood = evaluateInitialMood();
}

export function endSession() {
  const sessionDuration = Date.now() - sessionStartTime;
  // Track quick dismissals for next activation
  if (sessionDuration < 5000 || sessionCommandCount === 0) {
    lastDismissTime = Date.now();
  }
}

export function trackCommand() {
  sessionCommandCount++;
  // Shift to AMUSED after 3+ commands
  if (sessionCommandCount >= 3 && currentMood === MOODS.NEUTRAL) {
    currentMood = MOODS.AMUSED;
  }
}

function evaluateInitialMood() {
  const hour = new Date().getHours();
  const lateNight = hour >= 0 && hour < 5;
  const todoCount = getTodoCount();
  const quickReactivation = (Date.now() - lastDismissTime) < 10000 && lastDismissTime > 0;

  // Sarcastic triggers
  if (lateNight || todoCount > 7 || quickReactivation) return MOODS.SARCASTIC;

  // Bored trigger — dismissed quickly last time
  if ((Date.now() - lastDismissTime) < 5000 && lastDismissTime > 0) return MOODS.BORED;

  return MOODS.NEUTRAL;
}

export function getMood() {
  return currentMood;
}

// ─── Context Reader ──────────────────────────────────────────────────────────

function getContext() {
  const hour = new Date().getHours();
  const todoCount = getTodoCount();
  let batteryLevel = null;

  return {
    hour,
    lateNight: hour >= 0 && hour < 5,
    morning: hour >= 6 && hour < 12,
    evening: hour >= 18 && hour < 24,
    todoCount,
    highTodos: todoCount > 7,
    weather: getCurrentWeather(),
    sessionMinutes: Math.floor((Date.now() - sessionStartTime) / 60000),
    commandCount: sessionCommandCount,
  };
}

// Battery is async — cache it
let cachedBattery = null;
if (navigator.getBattery) {
  navigator.getBattery().then(bat => {
    cachedBattery = bat;
    bat.addEventListener('levelchange', () => { cachedBattery = bat; });
  });
}

function getBatteryLevel() {
  return cachedBattery ? Math.round(cachedBattery.level * 100) : null;
}

function getTodoCount() {
  try {
    const raw = localStorage.getItem('neotab-todos');
    if (!raw) return 0;
    const todos = JSON.parse(raw);
    return todos.filter(t => !t.done).length;
  } catch { return 0; }
}

// ─── Mood-Aware Greetings & Farewells ────────────────────────────────────────

const GREETINGS = {
  NEUTRAL: [
    'Hey, what do you need?',
    'Go ahead, I\'m listening.',
    'What can I do for you?',
    'Talk to me.',
    'Ready when you are.',
    'What\'s on your mind?',
    'Standing by. What do you need?',
  ],
  AMUSED: [
    'Hey hey! What\'s up?',
    'Back for more? Let\'s go.',
    'Oh we\'re doing this again? I\'m in.',
    'You again! What\'s the mission?',
    'Alright, hit me. I\'m warmed up.',
  ],
  BORED: [
    '...hey.',
    'Yeah?',
    'I\'m here. Barely.',
    'Oh. You\'re back.',
    'Let me guess. Another todo.',
    'What is it this time?',
  ],
  SARCASTIC: [
    'Oh, you again.',
    'What now?',
    'Back so soon? Miss me already?',
    'Do you ever sleep?',
    'Ah, my favorite human. What do you want?',
    'You rang? At this hour?',
    'This better be good.',
  ],
};

const FAREWELLS = {
  NEUTRAL: [
    'See ya.',
    'Later.',
    'Catch you later.',
    'Going dark.',
    'Signing off.',
    'Until next time.',
    'Cool. I\'ll be around.',
  ],
  AMUSED: [
    'That was fun. Later!',
    'Good session. Catch you next time.',
    'Alright, peace! That was productive.',
    'We make a good team. See ya.',
    'Nice. Call me anytime.',
  ],
  BORED: [
    'Finally.',
    'Cool. Bye.',
    'That\'s it? Okay.',
    'Riveting conversation. Later.',
    'I was getting bored anyway.',
    'Wake me when it\'s interesting.',
  ],
  SARCASTIC: [
    'Don\'t miss me too much.',
    'Try to survive without me.',
    'Disappearing in 3, 2, 1.',
    'I\'ll be here. Not that you care.',
    'Back to the void. It\'s quieter there.',
    'Peace. Go get some sleep.',
  ],
};

export function getGreeting() {
  const pool = GREETINGS[currentMood] || GREETINGS.NEUTRAL;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function getFarewell() {
  const pool = FAREWELLS[currentMood] || FAREWELLS.NEUTRAL;
  return pool[Math.floor(Math.random() * pool.length)];
}

// ─── Response Pools ──────────────────────────────────────────────────────────

const RESPONSES = {
  todo: {
    NEUTRAL: [
      { text: 'Added {item} to your list.', condition: null },
      { text: '{item}. Done.', condition: null },
      { text: 'Got it. {item} added.', condition: null },
    ],
    AMUSED: [
      { text: 'Ooh, {item}. Exciting stuff. Added.', condition: null },
      { text: 'You\'re on a roll. {item}, added.', condition: null },
      { text: '{item}! Love the energy. Added.', condition: null },
    ],
    BORED: [
      { text: '{item}. Sure. Added.', condition: null },
      { text: 'Another one. {item}. There you go.', condition: null },
      { text: '{item}. Wow. Thrilling. Added.', condition: null },
    ],
    SARCASTIC: [
      { text: '{item}. That\'s number {todoCount}. You know you won\'t do them all.', condition: ctx => ctx.highTodos },
      { text: '{item} at {hour} o\'clock. Bold. Added.', condition: ctx => ctx.lateNight },
      { text: '{item}. Added to the ever-growing pile.', condition: null },
      { text: 'Sure. {item}. Because your list wasn\'t long enough.', condition: ctx => ctx.todoCount > 5 },
    ],
  },
  timer: {
    NEUTRAL: [
      { text: 'Setting a timer for {minutes} minutes.', condition: null },
      { text: 'Timer set. {minutes} minutes starting now.', condition: null },
    ],
    AMUSED: [
      { text: '{minutes} minutes on the clock! Let\'s go!', condition: null },
      { text: 'Timer\'s ticking! {minutes} minutes.', condition: null },
    ],
    BORED: [
      { text: '{minutes} minutes. Counting down. Exciting.', condition: null },
      { text: 'Timer. {minutes} minutes. There.', condition: null },
    ],
    SARCASTIC: [
      { text: 'A {minutes} minute timer at this hour? Ambitious.', condition: ctx => ctx.lateNight },
      { text: '{minutes} minutes. Try not to forget what you were doing.', condition: null },
      { text: 'Tick tock. {minutes} minutes.', condition: null },
    ],
  },
  pomodoro: {
    NEUTRAL: [
      { text: 'Starting a {minutes} minute focus session.', condition: null },
      { text: 'Focus mode. {minutes} minutes. You got this.', condition: null },
    ],
    AMUSED: [
      { text: 'Focus time! {minutes} minutes of pure productivity!', condition: null },
      { text: 'Lock in! {minutes} minutes starting now.', condition: null },
    ],
    BORED: [
      { text: '{minutes} minutes of focus. Sure you can handle it?', condition: null },
      { text: 'Focus session. {minutes} minutes. Don\'t get distracted.', condition: null },
    ],
    SARCASTIC: [
      { text: 'Focus session at this hour? That\'s optimistic. {minutes} minutes.', condition: ctx => ctx.lateNight },
      { text: '{minutes} minutes of pretending to be productive. Starting now.', condition: null },
      { text: 'A focus session. How responsible. {minutes} minutes.', condition: null },
    ],
  },
  weather: {
    NEUTRAL: [
      { text: 'Setting weather to {mode}.', condition: null },
      { text: 'Weather changed to {mode}.', condition: null },
    ],
    AMUSED: [
      { text: '{mode}! Nice pick. Setting it now.', condition: null },
      { text: 'Ooh, {mode}. I like your style.', condition: null },
    ],
    BORED: [
      { text: '{mode}. Sure. Whatever makes you happy.', condition: null },
      { text: 'Changing weather to {mode}. Yay.', condition: null },
    ],
    SARCASTIC: [
      { text: '{mode}. Because reality wasn\'t depressing enough.', condition: ctx => ctx.weather === 'heavy-rain' || ctx.weather === 'snow' },
      { text: 'Apocalypse? Someone\'s feeling dramatic.', condition: (ctx, args) => args.mode && args.mode.includes('apocalypse') },
      { text: '{mode}. Bold choice.', condition: null },
    ],
  },
  pause: {
    NEUTRAL: [{ text: 'Pausing.', condition: null }],
    AMUSED: [{ text: 'Freeze frame! Paused.', condition: null }],
    BORED: [{ text: 'Paused. Take your time.', condition: null }],
    SARCASTIC: [{ text: 'Pausing. Don\'t leave me here too long.', condition: null }],
  },
  resume: {
    NEUTRAL: [{ text: 'Resuming.', condition: null }],
    AMUSED: [{ text: 'We\'re back! Resuming.', condition: null }],
    BORED: [{ text: 'Oh, we\'re going again? Resuming.', condition: null }],
    SARCASTIC: [{ text: 'Took you long enough. Resuming.', condition: null }],
  },
  notes: {
    NEUTRAL: [{ text: 'Opening your notes.', condition: null }],
    AMUSED: [{ text: 'Notes! Time to get creative.', condition: null }],
    BORED: [{ text: 'Notes. Here you go.', condition: null }],
    SARCASTIC: [{ text: 'Opening notes. Try to write something worth reading.', condition: null }],
  },
  unknown: {
    NEUTRAL: [{ text: 'Done.', condition: null }],
    AMUSED: [{ text: 'Done! What\'s next?', condition: null }],
    BORED: [{ text: 'Done. Anything else?', condition: null }],
    SARCASTIC: [{ text: 'Done. You\'re welcome.', condition: null }],
  },
};

// ─── Response Builder ────────────────────────────────────────────────────────

const COMMENTARY_CHANCE = 0.4;

export function buildResponse(commandType, args) {
  const ctx = getContext();
  ctx.batteryLevel = getBatteryLevel();
  ctx.lowBattery = ctx.batteryLevel !== null && ctx.batteryLevel < 20;
  const mood = currentMood;

  const pool = (RESPONSES[commandType] && RESPONSES[commandType][mood])
    || (RESPONSES[commandType] && RESPONSES[commandType].NEUTRAL)
    || RESPONSES.unknown.NEUTRAL;

  // Filter eligible responses (condition must pass or be null)
  const eligible = pool.filter(r => !r.condition || r.condition(ctx, args));
  const base = eligible.length > 0 ? eligible : pool.filter(r => !r.condition);

  let text = base[Math.floor(Math.random() * base.length)].text;

  // Template substitution
  text = text.replace(/\{item\}/g, args.item || '')
    .replace(/\{minutes\}/g, args.minutes || '')
    .replace(/\{mode\}/g, args.mode || '')
    .replace(/\{todoCount\}/g, String(ctx.todoCount))
    .replace(/\{hour\}/g, String(ctx.hour))
    .replace(/\{weather\}/g, ctx.weather)
    .replace(/\{sessionMinutes\}/g, String(ctx.sessionMinutes));

  // 40% chance to prepend a contextual remark
  if (Math.random() < COMMENTARY_CHANCE) {
    const remark = getContextualRemark(ctx, commandType);
    if (remark) text = remark + ' ' + text;
  }

  return text;
}

function getContextualRemark(ctx, commandType) {
  const remarks = [];

  if (ctx.lateNight) {
    remarks.push('You know it\'s past midnight, right?');
    remarks.push('Burning the midnight oil, huh.');
    remarks.push('Sleep is a thing, you know.');
  }
  if (ctx.lowBattery) {
    remarks.push('Your battery\'s dying. Just like my patience.');
    remarks.push('Maybe charge your device before it dies on us both.');
    remarks.push('Running on fumes, I see.');
  }
  if (ctx.highTodos && commandType === 'todo') {
    remarks.push('Your list is getting out of hand.');
    remarks.push('At this point it\'s not a to-do list, it\'s a novel.');
  }
  if (ctx.sessionMinutes > 5) {
    remarks.push('We\'ve been at this a while.');
    remarks.push('Long session. I\'m not complaining. Actually, yes I am.');
  }
  if (ctx.weather === 'heavy-rain' || ctx.weather === 'snow') {
    remarks.push('Nice weather we\'re having.');
  }
  if (ctx.weather && ctx.weather.includes('apocalypse')) {
    remarks.push('Bold move doing this while the world burns.');
  }

  if (remarks.length === 0) return null;
  return remarks[Math.floor(Math.random() * remarks.length)];
}
```

**Step 2: Commit**

```bash
git add js/ai-personality.js
git commit -m "feat: add VA personality module with mood engine and response pools"
```

---

### Task 3: Integrate personality into ai-voice.js

**Files:**
- Modify: `js/ai-voice.js`

**Step 1: Replace hardcoded responses with personality module calls**

Update `ai-voice.js` to:
1. Import personality functions
2. Remove GREETINGS, FAREWELLS arrays and `randomLine()`, and the old `buildResponse()` function
3. Call `startSession()` / `endSession()` / `trackCommand()` at the right points
4. Use `getGreeting()`, `getFarewell()`, `buildResponse()` from personality module
5. Pass structured args (commandType + args object) instead of raw command string

The key changes in `ai-voice.js`:

**Imports (line 3):**
```js
import { getSetting } from './settings.js';
import { startSession, endSession, trackCommand, getGreeting, getFarewell, buildResponse } from './ai-personality.js';
```

**Remove lines 16-56** (GREETINGS, FAREWELLS arrays, `randomLine()`).

**startConversation() — replace line 226:**
```js
// Was: await speak(randomLine(GREETINGS));
startSession();
await speak(getGreeting());
```

**handleUtterance() — replace lines 253-258:**
```js
const intent = parseIntent(text);
if (intent) {
  trackCommand();
  const response = buildResponse(intent.type, intent.args);
  setVisualStateFn('RESPONDING');
  await Promise.all([
    speak(response),
    runCommandFn(intent.command),
  ]);
```

**dismissConversation() — replace line 286:**
```js
// Was: await speak(randomLine(FAREWELLS));
endSession();
await speak(getFarewell());
```

**endConversation() — add endSession() call (line 233-238):**
```js
function endConversation() {
  conversationActive = false;
  isListening = false;
  try { recognition.stop(); } catch { /* already stopped */ }
  pendingIntents = [];
  endSession();
  setVisualStateFn('DESPAWN');
}
```

**Remove old buildResponse() function (lines 302-326).**

**Update parseIntent() to return `{ command, type, args }`:**

Each return becomes:
```js
// Weather
return { command: `/weather ${mode}`, type: 'weather', args: { mode } };

// Todo
return { command: `/todo ${item}`, type: 'todo', args: { item } };

// Timer
return { command: `/timer ${minutes}`, type: 'timer', args: { minutes } };

// Pomodoro
return { command: `/pomodoro ${minutes}`, type: 'pomodoro', args: { minutes } };

// Pause
return { command: '/pause', type: 'pause', args: {} };

// Resume
return { command: '/resume', type: 'resume', args: {} };

// Notes
return { command: '/notes', type: 'notes', args: {} };
```

**Step 2: Remove the "Got it." prefix from handleUtterance**

The personality module's `buildResponse()` returns the full response text now — no need for the "Got it." wrapper.

```js
// Was: await speak(`Got it. ${response}`),
await speak(response),
```

**Step 3: Commit**

```bash
git add js/ai-voice.js
git commit -m "feat: wire VA personality into voice module, mood-aware responses"
```

---

### Task 4: Manual testing checklist

Test each scenario in the browser:

1. **Neutral mood** — Open new tab during normal hours, activate VA. Greeting should be from NEUTRAL pool. Give a command, confirm response is neutral-toned.
2. **Sarcastic mood** — Test at late night (or temporarily hardcode `hour = 2` in getContext). Greeting should be snarky. Add a todo — response should reference the hour or todo pile.
3. **Amused mood** — Activate, give 3+ commands. After the 3rd, responses should shift to AMUSED pool.
4. **Bored mood** — Activate, immediately dismiss without giving commands. Reactivate — should get BORED greeting.
5. **Contextual remarks** — Add 8+ todos, activate VA, add another. ~40% chance of a remark about the list size.
6. **Farewells** — Dismiss in each mood, verify farewell matches mood.
7. **Fallback** — Give an unknown command, verify it still handles gracefully.

**Step 1: Test and fix any issues found**

**Step 2: Final commit if fixes needed**

```bash
git add js/ai-voice.js js/ai-personality.js
git commit -m "fix: address personality integration issues from testing"
```
