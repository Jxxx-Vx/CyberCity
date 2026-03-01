# NeoTab Voice Assistant — Design

## Overview

Add a push-to-talk voice command layer with a holographic 3D orb visual to the existing NeoTab Chrome extension. Voice input is parsed deterministically into existing slash commands. No external AI APIs.

## Architecture

Three new files, minimal changes to two existing files:

| File | Purpose |
|------|---------|
| `js/ai-voice.js` | Push-to-talk via `webkitSpeechRecognition`, intent parsing, state callbacks |
| `js/ai-visual.js` | Three.js holographic orb with spawn/despawn animations, state machine |
| `css/ai-visual.css` | HUD mic indicator badge |
| `js/main.js` | Import + init after scene setup |
| `js/city.js` | Add `updateAssistant(delta)` in render loop |
| `newtab.html` | Link CSS, add mic indicator element |

## Orb Lifecycle

```
[No orb] → Shift+Space hold → SPAWN (fragments assemble) → LISTENING
    ↑                                                            ↓
    └── DESPAWN (disassemble + fade) ← RESPONDING ← PROCESSING ← keyup
```

1. **Spawn**: 8 small spheres converge from scattered positions into the orb center over ~0.6s, merge into core + shell.
2. **Listening**: Faster pulse, brighter cyan, slight scale-up.
3. **Processing**: Tint shifts toward magenta, gentle rotation.
4. **Responding**: Strong glow spike, brief brightness burst.
5. **Despawn**: Core dissolves back into small spheres that scatter outward and fade over ~0.5s.

## Orb 3D Structure

- **Core**: `IcosahedronGeometry(3, 1)` — low-poly, `MeshBasicMaterial` with `AdditiveBlending`, cyan
- **Shell**: `IcosahedronGeometry(4.5, 1)` — transparent, additive blended
- **Fragment spheres** (spawn/despawn only): 8x `SphereGeometry(0.4)` that fly in/out
- **Position**: Left side of camera view, ~(-120, 80, -50) in world space
- Materials created once, uniforms modified per state

## Voice Layer

- `webkitSpeechRecognition`, `lang: 'en-US'`, non-continuous
- Shift+Space keydown → start recognition + spawn orb
- Shift+Space keyup → stop recognition
- `parseIntent(text)` — deterministic keyword/regex matching
- Routes to `executeCommand()` from commands.js

## Intent Parser

| Intent | Triggers | Command |
|--------|----------|---------|
| Todo | "add", "create task", "reminder" | `/todo <text>` |
| Timer | "timer", "countdown" + number | `/timer <min>` |
| Pomodoro | "focus", "pomodoro" + number | `/pomodoro <min>` |
| Weather | "heavy rain", "rain", "snow", etc. | `/weather <mode>` |
| Pause | "pause", "freeze" | `/pause` |
| Resume | "resume", "unpause" | `/resume` |
| Notes | "notes", "scratchpad" | `/notes` |
| Unknown | — | Silent no-op |

## HUD Indicator

Small mic icon badge in bottom-left corner (CSS overlay). Glows cyan when listening, dim otherwise.

## Constraints

- No particles, no new post-processing passes
- No external libraries or AI APIs
- No FPS impact (2 meshes + 8 tiny spheres during transitions)
- Match existing code style
