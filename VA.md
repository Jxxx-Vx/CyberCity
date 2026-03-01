# NeoTab — Holographic Voice Assistant Extension Spec

## Overview

We are extending the existing NeoTab Chrome Extension (Manifest V3).

Do NOT rewrite or restructure the project.

We are adding:

1. A push-to-talk voice command layer  
2. A lightweight holographic AI visual module  
3. Deterministic natural language → existing slash command execution  

This must integrate cleanly into the current architecture.

No external AI APIs.  
No paid services.  
No fetch calls.  
No architectural rewrites.  

This is strictly:

Voice → Intent Parsing → Existing `runCommand()`.

---

# Part 1 — Voice Command Layer

## File

Create:

/js/ai-voice.js

## Requirements

- Use `webkitSpeechRecognition`
- Push-to-talk via `Shift + Space`
- Start listening on keydown
- Stop on keyup
- Prevent multiple recognition instances
- Language: `en-US`
- Non-continuous mode
- Clean modular architecture

## Export

```js
initVoiceAssistant(runCommand, setVisualState)
```

Internally:

- When listening starts → call `setVisualState("LISTENING")`
- When recognition ends → call `setVisualState("PROCESSING")`
- When a valid command is parsed → call `setVisualState("RESPONDING")`
- After short timeout → return to `IDLE`

---

# Intent Parsing

Implement:

```js
parseIntent(text)
```

Rules:

- Normalize text (lowercase, trim)
- Use simple keyword matching + regex
- Deterministic only (no AI inference)

---

## Supported Intents

### 1. Todo

Examples:

- "add buy milk"
- "create task call mom"
- "reminder submit report"

Behavior:

- Extract everything after the trigger word
- Call:

```
/todo <text>
```

---

### 2. Timer

Examples:

- "start 20 minute timer"
- "countdown 10"
- "set timer for 5"

Behavior:

- Extract first number found
- Default to 5 if none found
- Call:

```
/timer <minutes>
```

---

### 3. Pomodoro

Examples:

- "focus for 45 minutes"
- "start focus mode"

Behavior:

- Extract number if present
- Default to 25
- Call:

```
/pomodoro <minutes>
```

---

### 4. Weather

Match keywords:

- heavy rain
- rain
- light rain
- snow
- clear
- night
- day

Call:

```
/weather <mode>
```

---

### 5. Pause / Resume

Examples:

- "pause everything"
- "freeze the city"

Call:

```
/pause
```

Examples:

- "resume animation"

Call:

```
/resume
```

---

### 6. Notes

Examples:

- "open notes"
- "open scratchpad"

Call:

```
/notes
```

---

If no intent is matched:

- Do nothing
- Do not generate fallback AI responses

---

# Part 2 — Holographic Visual Module

## File

Create:

/js/ai-visual.js

This must integrate into the existing Three.js scene without altering architecture.

---

## Exports

```js
initAssistantVisual(scene)
setVisualState(state)
updateAssistant(delta)
```

---

# Visual Design

Create a floating holographic orb positioned above the skyline center.

Structure:

- Core sphere (low-poly, emissive neon cyan)
- Outer shell (transparent, additive blending)
- Gentle float animation (sin wave)
- Subtle pulse animation via emissive intensity + scale

Constraints:

- No particle systems
- No new post-processing passes
- No heavy geometry updates
- No FPS drop
- Do not create new materials per state
- Modify uniforms only

---

# Visual State Machine

States:

- IDLE
- LISTENING
- PROCESSING
- RESPONDING

---

## IDLE

- Slow pulse
- Soft cyan glow

## LISTENING

- Slight scale increase
- Faster pulse
- Brighter cyan

## PROCESSING

- Shift tint toward magenta
- Slight rotation animation

## RESPONDING

- Strong glow pulse
- Brief brightness spike
- Return to IDLE after short delay

---

# Integration Requirements

In `main.js`:

1. Initialize assistant visual after scene setup.
2. Pass `setVisualState` into `initVoiceAssistant`.
3. Call `updateAssistant(delta)` inside existing render loop.

Do not interfere with existing animation loop logic.

---

# Constraints

- Keep performance impact negligible
- No external libraries
- No AI APIs
- No project restructuring
- Match existing code style conventions
- Comment clearly but concisely

---

# Deliverables

Claude should return:

1. `/js/ai-voice.js`
2. `/js/ai-visual.js`
3. Exact integration snippet for `main.js`

Only implement what is requested.
Do not redesign unrelated systems.