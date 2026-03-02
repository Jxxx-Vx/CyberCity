# VA Personality Engine — Design

## Overview

Add a personality layer to the Voice Assistant. The VA becomes a character with moods, contextual awareness, and reactive commentary — all deterministic, no AI API calls.

New file: `js/ai-personality.js` (keeps personality separate from voice/recognition logic).

## Mood System

4 moods that influence response tone. Evaluated at the start of each session and updated as the session progresses. Resets on dismiss (no persistence across sessions).

| Mood | Triggers | Tone |
|------|----------|------|
| NEUTRAL | Default | Straightforward, slightly witty |
| AMUSED | 3+ commands in one session | Playful, entertained, more jokes |
| BORED | Dismissed within 5s, or no commands given before dismiss | Dry, unimpressed, passive-aggressive |
| SARCASTIC | Late night (12am-5am), 8+ todos, or quick re-activation (dismissed + reactivated within 10s) | Sharp, roasting, brutally honest |

Multiple triggers stack — late night + many todos = guaranteed sarcastic.

## Context Checks

Before picking a response, the personality engine reads current state:

| Context | Source | Example trigger |
|---------|--------|----------------|
| Time of day | `new Date().getHours()` | lateNight: 0-5, morning: 6-11, afternoon: 12-17, evening: 18-23 |
| Battery level | Battery API | lowBattery: <20% |
| Todo count | localStorage `neotab-todos` | highTodos: >7 items |
| Weather state | Current weather mode from weather.js | apocalypse, rain, snow, etc. |
| Session duration | `Date.now() - sessionStartTime` | longSession: >5 min |
| Command count | Increment per command in session | Used for mood transitions |

## Response Architecture

```
User speaks → parseIntent() → command type + args
                                    ↓
                            getContext() → { lateNight, lowBattery, todoCount, weather, sessionMinutes }
                                    ↓
                            getMood() → NEUTRAL | AMUSED | BORED | SARCASTIC
                                    ↓
                            buildResponse(command, args, context, mood)
                                    ↓
                        40% chance: contextual remark + confirmation
                        60% chance: mood-tinted confirmation only
                                    ↓
                            speak(response) → execute command
```

## Response Pool Structure

```js
const RESPONSES = {
  todo: {
    NEUTRAL: [
      { text: "Got it. Added {item} to your list.", condition: null },
      { text: "{item}. Done.", condition: null },
    ],
    AMUSED: [
      { text: "Ooh, {item}. Exciting stuff. Added.", condition: null },
      { text: "You're on a roll. {item}, added.", condition: null },
    ],
    BORED: [
      { text: "{item}. Sure. Added.", condition: null },
      { text: "Another one. {item}. There you go.", condition: null },
    ],
    SARCASTIC: [
      { text: "{item}. That's number {todoCount}. You know you won't do them all.", condition: ctx => ctx.todoCount > 7 },
      { text: "Adding {item} at {hour}am. Bold strategy.", condition: ctx => ctx.lateNight },
      { text: "{item}. Added to the pile.", condition: null },
    ],
  },
  timer: { /* same structure per mood */ },
  weather: { /* same structure per mood */ },
  pomodoro: { /* same structure per mood */ },
  // ... etc for each command type
};
```

Each response can have an optional `condition` function — only eligible when condition returns true. Null condition = always eligible. Engine filters eligible responses, picks randomly.

Template variables: `{item}`, `{minutes}`, `{todoCount}`, `{hour}`, `{weather}`, `{sessionMinutes}`.

## Greetings & Farewells (Mood-Aware)

Move existing GREETINGS/FAREWELLS arrays into the personality module, split by mood:

```js
GREETINGS.NEUTRAL = ["Hey, what do you need?", "Go ahead, I'm listening.", ...]
GREETINGS.SARCASTIC = ["Oh, you again.", "What now?", "Back so soon?", ...]
GREETINGS.BORED = ["...hey.", "Yeah?", "I'm here. Barely.", ...]
GREETINGS.AMUSED = ["Hey hey! What's up?", "Back for more? Let's go.", ...]
```

Same for farewells.

## Integration Points

- `ai-voice.js` imports `buildResponse()`, `getGreeting()`, `getFarewell()`, `trackCommand()`, `startSession()`, `endSession()` from `ai-personality.js`
- `ai-personality.js` imports `getSetting()` from `settings.js` (if needed)
- `ai-personality.js` reads `localStorage` directly for todo count
- Battery API accessed via `navigator.getBattery()`
- Weather state exposed from `weather.js` via a getter

## File Changes

| File | Change |
|------|--------|
| `js/ai-personality.js` | **NEW** — mood engine, context reader, response pools, buildResponse API |
| `js/ai-voice.js` | Replace hardcoded responses with `buildResponse()` calls; move GREETINGS/FAREWELLS to personality module; add session tracking calls |
| `js/weather.js` | Export `getCurrentWeather()` getter for personality context |
