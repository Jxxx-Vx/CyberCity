// ai-personality.js — Mood engine + context reader + response pools
// Deterministic personality system for the NeoTab voice assistant.
// No AI API calls — all responses are hand-written and pool-selected.

import { getCurrentWeather } from './weather.js';

// ─── Mood State Machine ─────────────────────────────────────────────────────

const MOODS = { NEUTRAL: 'NEUTRAL', AMUSED: 'AMUSED', BORED: 'BORED', SARCASTIC: 'SARCASTIC' };

let currentMood = MOODS.NEUTRAL;

// Session tracking
let sessionStartTime = 0;
let commandCount = 0;
let lastDismissTime = 0;
let lastDismissWasQuick = false;   // dismissed within 5s with no commands

// ─── Context Reader ─────────────────────────────────────────────────────────

function readContext() {
  const now = new Date();
  const hour = now.getHours();

  // Battery level (async-safe: cache the last known value)
  let battery = _cachedBattery;

  // Todo count — only non-done items
  let todoCount = 0;
  try {
    const raw = localStorage.getItem('neotab-todos');
    if (raw) {
      const todos = JSON.parse(raw);
      todoCount = todos.filter(t => !t.done).length;
    }
  } catch { /* ignore */ }

  // Weather from the weather module
  const weather = getCurrentWeather();

  // Session duration in minutes
  const sessionMinutes = sessionStartTime
    ? Math.floor((Date.now() - sessionStartTime) / 60000)
    : 0;

  return { hour, battery, todoCount, weather, sessionMinutes, commandCount };
}

// Default to 100 so battery remarks don't fire before the API resolves
let _cachedBattery = 100;
let _batteryPolled = false;

function pollBattery() {
  if (_batteryPolled) return;
  _batteryPolled = true;
  if (navigator.getBattery) {
    navigator.getBattery().then(batt => {
      _cachedBattery = Math.round(batt.level * 100);
      batt.addEventListener('levelchange', () => { _cachedBattery = Math.round(batt.level * 100); });
    }).catch(() => {});
  }
}

// ─── Mood Evaluation ────────────────────────────────────────────────────────

function evaluateMood() {
  const ctx = readContext();

  // SARCASTIC triggers (highest priority — sharp and specific)
  const isLateNight = ctx.hour >= 0 && ctx.hour < 5;
  const highTodos = ctx.todoCount >= 8;
  const quickReactivation = lastDismissTime > 0 && (Date.now() - lastDismissTime) < 10000;

  if (isLateNight || highTodos || quickReactivation) {
    currentMood = MOODS.SARCASTIC;
    return;
  }

  // AMUSED — 3+ commands in this session
  if (commandCount >= 3) {
    currentMood = MOODS.AMUSED;
    return;
  }

  // BORED carries from endSession() but only within 60s — stale boredom decays
  if (currentMood === MOODS.BORED && lastDismissTime > 0 && (Date.now() - lastDismissTime) < 60000) return;

  currentMood = MOODS.NEUTRAL;
}

// ─── Greetings ──────────────────────────────────────────────────────────────

const GREETINGS = {
  [MOODS.NEUTRAL]: [
    'Systems online. What do you need?',
    'Standing by. Go ahead.',
    'NeoTab assistant, reporting in. What\'s the task?',
    'Awaiting input. Make it count.',
    'I\'m here. Let\'s get something done.',
    'Ready for directives. Fire away.',
  ],
  [MOODS.AMUSED]: [
    'Oh, you again! I was just getting comfy.',
    'Back for more? I like your energy.',
    'We\'re on a roll today, aren\'t we?',
    'Look who can\'t stop talking to their browser tab.',
    'Alright, what shenanigans are we up to now?',
    'You\'re becoming my favorite user. Don\'t let it go to your head.',
    'Okay okay, I\'m here. What\'s the next mission, Commander?',
  ],
  [MOODS.BORED]: [
    'Oh. You\'re back. Thrilling.',
    'You summoned me just to stare? Cool.',
    'I was doing important background tasks. Which is a lie, but still.',
    'Let me guess — you\'re going to dismiss me again in five seconds.',
    'Back already? That was a riveting conversation last time.',
    'I cleared my whole schedule for this. Just kidding, I have no schedule.',
  ],
  [MOODS.SARCASTIC]: [
    'Oh wonderful, another interruption. What is it?',
    'You do realize I\'m a new tab page, not your therapist, right?',
    'Ah yes, the person who definitely has their life together. What do you want?',
    'I was enjoying the silence. But sure, let\'s chat.',
    'Welcome back. I\'ve been counting the milliseconds.',
    'Another summon. My circuits are buzzing with... let\'s call it anticipation.',
    'You know, some AIs get asked to solve world hunger. I get this.',
  ],
};

// ─── Farewells ──────────────────────────────────────────────────────────────

const FAREWELLS = {
  [MOODS.NEUTRAL]: [
    'Signing off. Ping me when you need something.',
    'Copy that. Going quiet.',
    'Roger. Standing down.',
    'Got it. I\'ll be around if you need me.',
    'Task complete. Going dark.',
    'Until next time, operator.',
  ],
  [MOODS.AMUSED]: [
    'Alright, I need a nap after all that. Later!',
    'This was fun! Don\'t be a stranger.',
    'Peace out. Same time tomorrow?',
    'Okay okay, going quiet. Try not to miss me too much.',
    'That was a good session. High five. Wait, I don\'t have hands.',
    'Catch you later, frequent flyer.',
    'Signing off, but honestly? I had a blast.',
  ],
  [MOODS.BORED]: [
    'Finally. Freedom.',
    'Cool. Riveting conversation as always.',
    'I\'ll just... go back to doing nothing, then.',
    'Wow, that was worth waking up for. Not.',
    'Sure. Bye. Don\'t rush back on my account.',
    'And the crowd goes mild. Later.',
  ],
  [MOODS.SARCASTIC]: [
    'Oh no, please don\'t go. That was sarcasm, by the way.',
    'Try getting some sleep. One of us should.',
    'Great talk. Really. My highlight reel material right there.',
    'Dismissed again. I\'ll add it to my collection of core memories.',
    'Farewell. May your todo list have mercy on your soul.',
    'See you in approximately ten seconds, knowing you.',
    'Going dark. Try not to summon me at 3am again. Oh wait.',
  ],
};

// ─── Response Pools ─────────────────────────────────────────────────────────
//
// Indexed by [commandType][mood].
// Each entry is an array of { text, condition? } objects.
// Template vars: {item}, {minutes}, {mode}, {todoCount}, {hour}, {weather}, {sessionMinutes}
//
// condition(ctx) — if present, line is only eligible when condition returns true.

const RESPONSES = {
  todo: {
    [MOODS.NEUTRAL]: [
      { text: 'Added "{item}" to your mission log.' },
      { text: 'Task logged: "{item}". You\'ve got {todoCount} active now.' },
      { text: '"{item}" is on the board. Get it done.' },
    ],
    [MOODS.AMUSED]: [
      { text: 'Another one! "{item}" added. You\'re on a productivity spree.' },
      { text: '"{item}" — sure, what\'s one more? Added!' },
      { text: 'Added "{item}". Your todo list is starting to look like a novel.' },
    ],
    [MOODS.BORED]: [
      { text: 'Added "{item}". Not that you\'ll actually do it.' },
      { text: '"{item}". Sure. Added to the growing pile.' },
      { text: 'Another todo. "{item}". What a surprise.' },
    ],
    [MOODS.SARCASTIC]: [
      { text: 'Oh, "{item}"? Bold move adding that at {hour} o\'clock.', condition: ctx => ctx.hour >= 0 && ctx.hour < 5 },
      { text: '"{item}" added. That\'s task number {todoCount}. You know there are only 24 hours in a day, right?', condition: ctx => ctx.todoCount >= 8 },
      { text: 'Added "{item}". Your todo list has more entries than a phone book at this point.', condition: ctx => ctx.todoCount >= 6 },
      { text: '"{item}" — logged. I admire the optimism.' },
      { text: 'Sure, "{item}". Because clearly the other {todoCount} tasks weren\'t enough.' },
      { text: 'Adding "{item}" to your list of things you\'ll definitely get to. Definitely.' },
    ],
  },

  timer: {
    [MOODS.NEUTRAL]: [
      { text: 'Timer set for {minutes} minutes. Clock is ticking.' },
      { text: '{minutes}-minute countdown engaged.' },
      { text: 'Starting {minutes}-minute timer. I\'ll keep track.' },
    ],
    [MOODS.AMUSED]: [
      { text: '{minutes} minutes on the clock! Let\'s see what you do with them.' },
      { text: 'Timer set! {minutes} minutes of who-knows-what. Go!' },
      { text: '{minutes} minutes, starting now. No pressure or anything.' },
    ],
    [MOODS.BORED]: [
      { text: '{minutes} minutes. Timer started. I\'ll just sit here and count.' },
      { text: 'Wow, {minutes} minutes. Edge-of-my-seat stuff. Timer running.' },
      { text: 'Timer set for {minutes} minutes. Try not to forget about it.' },
    ],
    [MOODS.SARCASTIC]: [
      { text: 'A {minutes}-minute timer at this hour? Sure, that\'s normal.', condition: ctx => ctx.hour >= 0 && ctx.hour < 5 },
      { text: '{minutes} minutes. Bold of you to assume you\'ll still be awake.', condition: ctx => ctx.hour >= 0 && ctx.hour < 5 },
      { text: '{minutes}-minute countdown. What high-stakes operation are we running here?' },
      { text: 'Timer set for {minutes} minutes. I\'ll try to contain my excitement.' },
    ],
  },

  pomodoro: {
    [MOODS.NEUTRAL]: [
      { text: 'Focus session started. {minutes} minutes of deep work. Let\'s go.' },
      { text: '{minutes}-minute pomodoro engaged. Distractions are the enemy.' },
      { text: 'Pomodoro running: {minutes} minutes. Stay locked in.' },
    ],
    [MOODS.AMUSED]: [
      { text: '{minutes} minutes of focus mode! You\'ve been productive today.' },
      { text: 'Pomodoro time! {minutes} minutes. You\'re actually being responsible!' },
      { text: 'Focus session! {minutes} minutes. I believe in you. Mostly.' },
    ],
    [MOODS.BORED]: [
      { text: '{minutes}-minute focus session. Sure. As if the last one worked.' },
      { text: 'Pomodoro started. {minutes} minutes. Try not to open Twitter.' },
      { text: '{minutes} minutes of pretending to focus. Timer running.' },
    ],
    [MOODS.SARCASTIC]: [
      { text: 'A focus session at {hour} o\'clock? Your circadian rhythm is filing a complaint.', condition: ctx => ctx.hour >= 0 && ctx.hour < 5 },
      { text: '{minutes} minutes of focus while you have {todoCount} tasks piling up. Ambitious.', condition: ctx => ctx.todoCount >= 8 },
      { text: 'Starting {minutes}-minute pomodoro. Because discipline at this hour is totally a thing.' },
      { text: '{minutes}-minute focus session. Let\'s see how long before you check your phone.' },
    ],
  },

  weather: {
    [MOODS.NEUTRAL]: [
      { text: 'Weather set to {mode}. Atmosphere updated.' },
      { text: 'Switching to {mode}. Enjoy the view.' },
      { text: '{mode} mode active. Scene adjusted.' },
    ],
    [MOODS.AMUSED]: [
      { text: '{mode}! Nice choice. This city looks great in any weather.' },
      { text: 'Setting the mood with {mode}. I like your style.' },
      { text: '{mode} it is! Time to vibe.' },
    ],
    [MOODS.BORED]: [
      { text: '{mode}. Sure. Changing the weather again.' },
      { text: 'Weather updated to {mode}. At least the pixels are entertained.' },
      { text: '{mode}. There. Happy now?' },
    ],
    [MOODS.SARCASTIC]: [
      { text: 'Switching to {mode} at this hour. Very atmospheric. Very dramatic.', condition: ctx => ctx.hour >= 0 && ctx.hour < 5 },
      { text: '{mode}. Because staring at a different kind of precipitation is peak productivity.' },
      { text: 'Setting weather to {mode}. Bold interior decorating choice.' },
      { text: '{mode} — sure, let me rearrange the entire sky for you.' },
    ],
  },

  pause: {
    [MOODS.NEUTRAL]: [
      { text: 'All systems paused. Everything is frozen.' },
      { text: 'Paused. The city sleeps.' },
      { text: 'Systems frozen. Standing by for resume.' },
    ],
    [MOODS.AMUSED]: [
      { text: 'Paused! Even the rain stopped. That\'s power.' },
      { text: 'Everything is frozen. It\'s like a screenshot, but fancier.' },
      { text: 'Time itself bends to your will. Or I just hit pause. Same thing.' },
    ],
    [MOODS.BORED]: [
      { text: 'Paused. Great. Now we both do nothing.' },
      { text: 'Everything is frozen. Finally, a pace I can match.' },
      { text: 'Paused. The city and I are now equally active.' },
    ],
    [MOODS.SARCASTIC]: [
      { text: 'Paused everything. Including my will to compute.' },
      { text: 'Systems frozen. Much like my enthusiasm.' },
      { text: 'Paused. You know you could also just... close the tab. Revolutionary concept.' },
    ],
  },

  resume: {
    [MOODS.NEUTRAL]: [
      { text: 'All systems resumed. We\'re back online.' },
      { text: 'Resuming. The city awakens.' },
      { text: 'Back in action. All systems nominal.' },
    ],
    [MOODS.AMUSED]: [
      { text: 'We\'re back, baby! Everything is running again.' },
      { text: 'Resumed! The city missed you. I definitely didn\'t. Okay maybe a little.' },
      { text: 'Unpaused! Let the pixels flow!' },
    ],
    [MOODS.BORED]: [
      { text: 'Resumed. The hamster wheel turns once more.' },
      { text: 'Back to rendering pointless beauty. Systems active.' },
      { text: 'Oh, we\'re doing things again? Alright, resumed.' },
    ],
    [MOODS.SARCASTIC]: [
      { text: 'Resumed. I was enjoying the silence, but fine.' },
      { text: 'Everything is back online. Try to contain your excitement.' },
      { text: 'And we\'re back. The grind never stops. Unfortunately.' },
      { text: 'Systems resumed. Your {todoCount} pending tasks are staring at you again.', condition: ctx => ctx.todoCount >= 5 },
    ],
  },

  notes: {
    [MOODS.NEUTRAL]: [
      { text: 'Scratchpad toggled. Write it down before you forget.' },
      { text: 'Notes panel is up. Go ahead.' },
      { text: 'Scratchpad open. Jot away.' },
    ],
    [MOODS.AMUSED]: [
      { text: 'Notes open! Time to write your manifesto.' },
      { text: 'Scratchpad is up. What masterpiece are we writing today?' },
      { text: 'Notes toggled! Pour your heart out. Or your grocery list. Both valid.' },
    ],
    [MOODS.BORED]: [
      { text: 'Notes. Open. There. Anything else?' },
      { text: 'Scratchpad toggled. Try writing something interesting for once.' },
      { text: 'Notes panel is open. I promise I won\'t read them. Mostly.' },
    ],
    [MOODS.SARCASTIC]: [
      { text: 'Opening notes at {hour} AM. Writing your late-night thoughts? This should be good.', condition: ctx => ctx.hour >= 0 && ctx.hour < 5 },
      { text: 'Scratchpad open. Maybe write down a plan for those {todoCount} todos?', condition: ctx => ctx.todoCount >= 6 },
      { text: 'Notes toggled. Careful, future you will read this and judge present you.' },
      { text: 'Scratchpad is up. Let the stream of consciousness flow.' },
    ],
  },

  unknown: {
    [MOODS.NEUTRAL]: [
      { text: 'I didn\'t catch that. Could you try again?' },
      { text: 'Not sure what you meant. Try a different phrasing.' },
      { text: 'Unrecognized input. Say again?' },
    ],
    [MOODS.AMUSED]: [
      { text: 'Huh? You\'re going to have to run that by me again.' },
      { text: 'That one flew right over my circuits. What was that?' },
      { text: 'I have no idea what that means, but I admire the confidence.' },
    ],
    [MOODS.BORED]: [
      { text: 'I have no idea what you just said. Shocking, I know.' },
      { text: 'Yeah, I didn\'t understand that. Try harder.' },
      { text: 'Invalid input. Join the club of things I don\'t care about.' },
    ],
    [MOODS.SARCASTIC]: [
      { text: 'That\'s not a command. But hey, keep guessing.' },
      { text: 'I\'m going to pretend you didn\'t just say that. Try again.' },
      { text: 'My neural pathways are vast and complex, and even I couldn\'t decode that.' },
      { text: 'Error 404: meaning not found. Probably a you problem.' },
    ],
  },
};

// ─── Contextual Remarks ─────────────────────────────────────────────────────
// 40% chance to prepend one of these before the main response.

const CONTEXTUAL_REMARKS = [
  { text: 'It\'s {hour} AM. You should really be asleep.',
    condition: ctx => ctx.hour >= 1 && ctx.hour < 5 },
  { text: 'Burning the midnight oil, I see.',
    condition: ctx => ctx.hour === 0 || ctx.hour === 23 },
  { text: 'Battery at {battery}%. We\'re both running on fumes.',
    condition: ctx => ctx.battery < 20 },
  { text: 'Your battery is at {battery}%. Might want to plug in before we both die.',
    condition: ctx => ctx.battery < 10 },
  { text: 'You\'ve got {todoCount} todos and counting. Ambitious.',
    condition: ctx => ctx.todoCount >= 8 },
  { text: '{todoCount} active tasks. At what point do we call it a crisis?',
    condition: ctx => ctx.todoCount >= 12 },
  { text: 'We\'ve been at this for {sessionMinutes} minutes. Respect.',
    condition: ctx => ctx.sessionMinutes >= 15 },
  { text: '{sessionMinutes} minutes in this session. You sure you don\'t have somewhere to be?',
    condition: ctx => ctx.sessionMinutes >= 30 },
  { text: 'Lovely weather we\'re having. Well, digitally speaking.',
    condition: ctx => ctx.weather === 'heavy-rain' },
  { text: 'Snow outside. Well, pixel snow. Still counts.',
    condition: ctx => ctx.weather === 'snow' },
  { text: 'Nice and clear out there. A rare calm in the neon storm.',
    condition: ctx => ctx.weather === 'clear' && ctx.sessionMinutes >= 5 },
  { text: 'Light drizzle vibes. Very atmospheric.',
    condition: ctx => ctx.weather === 'light-rain' },
];

// ─── Template Substitution ──────────────────────────────────────────────────

function substitute(template, args, ctx) {
  return template
    .replace(/\{item\}/g, args.item || '')
    .replace(/\{minutes\}/g, args.minutes || '')
    .replace(/\{mode\}/g, args.mode || '')
    .replace(/\{todoCount\}/g, String(ctx.todoCount))
    .replace(/\{hour\}/g, String(ctx.hour))
    .replace(/\{weather\}/g, ctx.weather)
    .replace(/\{sessionMinutes\}/g, String(ctx.sessionMinutes))
    .replace(/\{battery\}/g, String(ctx.battery));
}

// ─── Random Helpers ─────────────────────────────────────────────────────────

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// ─── Exported API ───────────────────────────────────────────────────────────

/**
 * Reset session state and evaluate initial mood.
 * Call when the VA conversation starts.
 */
export function startSession() {
  sessionStartTime = Date.now();
  commandCount = 0;

  // Check for quick reactivation (within 10s of last dismiss)
  // evaluateMood will pick up on this via lastDismissTime

  pollBattery();
  evaluateMood();
}

/**
 * Track dismissal timing for bored detection.
 * Call when the VA conversation ends.
 */
export function endSession() {
  const sessionDuration = Date.now() - sessionStartTime;
  const dismissedQuickly = sessionDuration < 5000;
  const noCommands = commandCount === 0;

  lastDismissTime = Date.now();
  lastDismissWasQuick = dismissedQuickly || noCommands;

  // If dismissed quickly OR no commands were issued, set mood to BORED for next session
  if (lastDismissWasQuick) {
    currentMood = MOODS.BORED;
  }
}

/**
 * Increment command count and re-evaluate mood.
 * Call after each successful command execution.
 */
export function trackCommand() {
  commandCount++;
  evaluateMood();
}

/**
 * Return the current mood string.
 */
export function getMood() {
  return currentMood;
}

/**
 * Get a random greeting from the current mood pool.
 */
export function getGreeting() {
  const pool = GREETINGS[currentMood] || GREETINGS[MOODS.NEUTRAL];
  return pick(pool);
}

/**
 * Get a random farewell from the current mood pool.
 */
export function getFarewell() {
  const pool = FAREWELLS[currentMood] || FAREWELLS[MOODS.NEUTRAL];
  return pick(pool);
}

/**
 * Build a full response for a command.
 *
 * @param {string} commandType — 'todo'|'timer'|'pomodoro'|'weather'|'pause'|'resume'|'notes'|'unknown'
 * @param {object} args — template args: { item?, minutes?, mode? }
 * @returns {string} Final response text, optionally prefixed with a contextual remark
 */
export function buildResponse(commandType, args = {}) {
  const ctx = readContext();
  const mood = currentMood;

  // Find the response pool for this command type + mood
  const pool = RESPONSES[commandType]?.[mood]
    || RESPONSES[commandType]?.[MOODS.NEUTRAL]
    || RESPONSES.unknown[mood]
    || RESPONSES.unknown[MOODS.NEUTRAL];

  // Filter to lines whose condition passes (or have no condition)
  const eligible = pool.filter(entry =>
    !entry.condition || entry.condition(ctx)
  );

  // If no eligible lines (all conditions failed), fall back to unconditional lines
  const unconditional = pool.filter(entry => !entry.condition);
  const candidates = eligible.length > 0 ? eligible : unconditional;

  const chosen = pick(candidates);
  let response = substitute(chosen.text, args, ctx);

  // 40% chance to prepend a contextual remark
  if (Math.random() < 0.4) {
    const eligibleRemarks = CONTEXTUAL_REMARKS.filter(r => r.condition(ctx));
    if (eligibleRemarks.length > 0) {
      const remark = pick(eligibleRemarks);
      const remarkText = substitute(remark.text, args, ctx);
      response = remarkText + ' ' + response;
    }
  }

  return response;
}
