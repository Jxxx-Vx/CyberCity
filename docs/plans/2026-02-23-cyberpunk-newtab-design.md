# Cyberpunk New Tab Chrome Extension — "NeoTab"

## Overview

A Chrome extension that replaces the default New Tab page with an immersive, cinematic cyberpunk experience. The page feels less like a webpage and more like a futuristic operating system — reactive, layered, and alive.

**Tech:** HTML/CSS/JS, Canvas API, GSAP, Chrome Manifest V3
**Style:** Cyberpunk — neon glows, CRT effects, holographic UI, rain-soaked cityscape
**No audio.**

## Boot Sequence

On tab open, a 2-3 second cinematic boot plays:
- Terminal text rapidly scrolls ("INITIALIZING SYSTEM...", "LOADING NEURAL INTERFACE...")
- Screen flickers
- Full scene reveals with a bloom burst
- UI elements fade in staggered with motion blur

## Scene Layers (back to front)

| # | Layer | Details |
|---|-------|---------|
| 1 | Night sky | Dark gradient (#0a0a1a → #1a0a2e) with drifting volumetric fog (animated radial gradients) |
| 2 | City skyline | Parallax neon cityscape. Multiple depth layers. Flickering windows. Holographic billboards. Mouse-reactive parallax. |
| 3 | Wet pavement | Reflective ground below city. Lightning triggers reflection brightening. Neon signs cast colored reflections. |
| 4 | Rain | Canvas particles at ~15° angle. Soft, translucent. Occasional lightning flashes illuminate scene. |
| 5 | Holographic data streams | Faint scrolling character/number streams in mid-ground. "Living system" ambiance. |
| 6 | Grain overlay | Animated noise texture, very subtle |
| 7 | Scanlines | Horizontal CRT lines at 5% opacity |
| 8 | HUD / UI | System Status panel, search console, interactive elements |
| 9 | Custom cursor | Neon crosshair with faint trailing glow |

## UI Components

### System Status HUD (top-left)
- Monospace digital font with flicker animation
- Time (HH:MM:SS), date
- Decorative "system metrics" (CPU/MEM/NET bars, animated randomly)
- Thin neon border with pulsing corner accents

### Holographic Search Console (center)
- Command terminal style: `> SEARCH_QUERY_`
- Glitchy caret (blinks with occasional horizontal shift)
- Character-by-character typing with data-corruption flickers
- Enter dispatches to search engine (configurable)

## Effects & Interactions

- **Bloom/glow:** CSS filter + blend modes on neon elements
- **Mouse parallax:** City layers shift on mouse move
- **Hover:** RGB-split chromatic aberration on UI elements
- **Click:** Pulse ripple from cursor position
- **Time-of-day tones:** Cooler blues at night, warmer magentas at dawn/dusk
- **Idle mode:** After ~60s no input — rain intensifies, UI dims to 30%, data streams accelerate. Mouse movement restores.
- **Motion blur transitions:** blur→sharp on appear, sharp→blur on dismiss

## Tech Stack

| Tool | Purpose |
|------|---------|
| Canvas API | Rain, data streams, city elements, reflections |
| GSAP | Boot sequence, staggered animations, idle transitions |
| CSS filters + blend modes | Bloom, glow, grain, scanlines, motion blur |
| Chrome Manifest V3 | New Tab override |

## File Structure

```
portfolio/
├── manifest.json
├── newtab.html
├── css/
│   ├── styles.css        (base layout, typography, CSS variables)
│   ├── boot.css          (boot sequence styles)
│   ├── hud.css           (System Status HUD)
│   ├── search.css        (holographic search console)
│   ├── cursor.css        (custom cursor + trail)
│   └── effects.css       (grain, scanlines, bloom, glow, RGB-split)
├── js/
│   ├── main.js           (entry point, boot → init → idle loop)
│   ├── boot.js           (boot sequence animation)
│   ├── city.js           (cityscape rendering + parallax + reflections)
│   ├── rain.js           (rain particles + lightning)
│   ├── datastreams.js    (holographic background data streams)
│   ├── hud.js            (clock/date + system metrics + flicker)
│   ├── search.js         (search console + glitch typing)
│   ├── cursor.js         (custom cursor + trail + click ripple)
│   ├── effects.js        (grain animation, time-of-day color shifts)
│   └── idle.js           (idle detection + mode transitions)
├── assets/
│   ├── fonts/
│   └── textures/
└── docs/
    └── plans/
```
