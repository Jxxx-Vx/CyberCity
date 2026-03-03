# NeoTab — Cyberpunk New Tab

An immersive cyberpunk-themed Chrome new tab page featuring a 3D procedurally-generated synthcity skyline, a real-time command center HUD, dynamic weather systems, and extensive interactive features.

![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-blue?logo=googlechrome&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-green)
![Three.js](https://img.shields.io/badge/Three.js-r170-black?logo=three.js)

---

## Features

### 3D City Scene
- **Procedurally generated cityscape** — 400+ buildings arranged on a 13x11 block grid with random textures, rotation, and scaling
- **Neon bloom post-processing** — UnrealBloomPass with configurable strength, radius, and threshold
- **Ambient life** — Rotating spotlight beams, 14 flying drones with patrol paths, and pulsing city lights
- **Day/night cycle** — Smooth 3-second transitions between golden-hour daylight and neon-lit night
- **PBR materials** — 10 unique building textures with diffuse, emissive, roughness, and environment maps

### Weather System
| Mode | Description |
|------|-------------|
| `heavy rain` | 8000 rain particles, procedural 3D lightning bolts, storm fog, screen shake |
| `rain` / `light rain` | 2500 particles, light drizzle mist |
| `snow` | 3-layer snowflake system with sine-wave drift and ground fog |
| `day` | Golden-hour sunlight, dimmed neon, reduced bloom |
| `night` | Default cyberpunk night with full neon and bloom |
| `apocalypse` | Auto-spawning meteor strikes with building destruction and debris physics |
| `apocalypse anarchy` | Click-to-spawn meteors for manual destruction |
| `clear` | Remove all weather effects |

**Lightning details:**
- Procedural bolt geometry using `TubeGeometry` along `CatmullRomCurve3` paths with random branching
- Afterimage effect — bolts hold at full brightness then slowly fade
- Localized point lights illuminate nearby buildings on each strike
- Click anywhere during heavy rain to trigger a lightning strike at that position

### HUD Elements
- **Clock** — Large HH:MM:SS display with cyan glow
- **Date & Greeting** — "GOOD [TIME], OPERATOR" with date display
- **Search Console** — Omnibox-style input with autocomplete from history, bookmarks, and Google Suggest
- **Bookmarks** — Top 8 Chrome bookmarks displayed as a row
- **Status Panel** — Weather (wttr.in), battery level, network status, FPS counter, animated CPU/MEM/NET bars
- **Stock Tickers** — SPY, Gold, and BTC with live prices, percentage change, and 1-month sparkline charts (Yahoo Finance)
- **Mission Log** — Persistent todo list with drag-to-reorder, check-off, and tooltips
- **Settings Gear** — Adjustable sliders for bloom, grain, exposure, fog distance, emissive intensity, FPS cap, plus Groq/ElevenLabs API keys and voice configuration

### Interactive Commands
Type `/` in the search bar to access commands:

| Command | Args | Description |
|---------|------|-------------|
| `/coinflip` | — | Flip a cyber-coin |
| `/color` | `<hex>` | Preview a color with RGB breakdown |
| `/hover` | — | Toggle building glow on mouse hover (dims city bloom, highlights hovered building at 6x emissive) |
| `/notes` | — | Open/close the tabbed scratchpad |
| `/pan` | — | Toggle free camera controls (orbit/zoom/pan) |
| `/pause` | — | Freeze all animations and rendering |
| `/pomodoro` | `[min]` | Start a focus session (default 25m) |
| `/qr` | `<text>` | Generate a QR code |
| `/random` | `[max]` | Random number 1–max (default 100) |
| `/resume` | — | Resume all animations |
| `/shorten` | `<url>` | Shorten a URL via is.gd |
| `/timer` | `<min>` | Start a countdown timer |
| `/todo` | `<text>` | Add a task to your mission log |
| `/visualizer` | — | Toggle audio visualizer |
| `/weather` | `<mode>` | Set weather mode |

### Voice Assistant
- **Activation** — Click the mic indicator or use a keyboard shortcut to start a conversation
- **Voice commands** — Weather, timer, pomodoro, todo, notes, coinflip, visualizer, pause/resume
- **LLM conversational fallback** — Unrecognized speech is routed to Groq (Llama 3.1) for natural responses
- **Dashboard state awareness** — The LLM knows the current weather, active timers, todo list, and more
- **Narrate mode** — Say "narrate" to enter dictation mode:
  - "search for [query]" — types and submits in the search bar
  - Speak freely — text is written to the active notes tab
  - "new tab" / "switch to tab [name/number]" — manage notes tabs by voice
  - "new line" / "clear note" — formatting controls
  - "delete that" / "undo" — remove the last dictated text
  - "stop narrating" — return to normal VA mode
- **TTS** — ElevenLabs (primary, if configured) with browser speechSynthesis fallback
- **Configurable voice** — Fallback voice selection, speed, pitch, and volume via settings
- **Randomized greetings & farewells** — 15+ variations each for personality

### Audio Visualizer
- Captures system audio via Chrome's tab picker
- 1024-point FFT analysis across 6 frequency bands
- Beat detection drives bloom pulses, fog breathing, and building color shifts
- Bass frequencies glow magenta, mids glow cyan, highs glow purple

### Notes Scratchpad
- Tabbed interface — create, rename (double-click), and close tabs
- Auto-saves to localStorage with 400ms debounce
- Automatically migrates from single-note format to tabs

### Boot Sequence
- Cinematic terminal-style boot with staggered text lines
- Shader pre-compilation happens behind the boot screen for seamless transition
- Fades into the city scene after "WELCOME, OPERATOR_"

### Additional Features
- **Idle mode** — UI dims after 60s of inactivity, rain and data streams intensify
- **Custom cursor** — Rotating cyan crosshair with click ripples and smooth follow
- **Time-of-day color shifts** — HUD accent colors shift between cyan, magenta, and gold based on real time
- **Google OAuth** — Sign in to display your profile picture, name, and email in the Chrome bar
- **Chrome bar** — Quick access to Google services (Gmail, Maps, YouTube, Drive, etc.)

---

## Tech Stack

- **[Three.js](https://threejs.org/)** — 3D rendering, post-processing (UnrealBloomPass), OrbitControls, OBJ model loading
- **[GSAP 3](https://greensock.com/gsap/)** — Animations, transitions, and tweens
- **Chrome Extensions API** — topSites, history, bookmarks, identity (OAuth2), storage
- **Web Audio API** — Frequency analysis for the audio visualizer
- **Web Speech API** — `webkitSpeechRecognition` for voice input, `SpeechSynthesis` for TTS fallback
- **[Groq API](https://groq.com/)** — LLM conversational fallback (Llama 3.1, free tier)
- **[ElevenLabs API](https://elevenlabs.io/)** — High-quality text-to-speech (optional)
- **Custom SDF Shaders** — Signed distance field rain droplet rendering

All libraries are bundled locally — no external CDN dependencies at runtime.

---

## Project Structure

```
neotab/
├── newtab.html              # Main entry point
├── manifest.json            # Chrome extension manifest v3
├── background.js            # Service worker
├── js/
│   ├── main.js              # Orchestrator: boot → city init → UI
│   ├── city.js              # 3D scene, buildings, drones, spotlights, hover mode
│   ├── boot.js              # Cinematic boot sequence
│   ├── weather.js           # Rain, snow, lightning, day/night, fog
│   ├── apocalypse.js        # Meteor strikes and building destruction
│   ├── commands.js          # Slash command router and handlers
│   ├── search.js            # Search console with autocomplete
│   ├── hud.js               # Clock, date, greeting, weather, metrics
│   ├── audio.js             # Audio visualizer with scene reactivity
│   ├── stocks.js            # Real-time stock tickers
│   ├── todos.js             # Mission log with drag-reorder
│   ├── notes.js             # Tabbed scratchpad overlay
│   ├── cursor.js            # Custom crosshair cursor
│   ├── effects.js           # Grain, time-of-day color shifts
│   ├── settings.js          # Visual settings panel
│   ├── ai-voice.js          # Voice assistant: speech recognition, LLM, narrate mode
│   ├── ai-visual.js         # VA orb visual states (spawn, listen, respond, despawn)
│   └── utils.js             # Shared helpers
├── css/
│   ├── styles.css           # Root variables, color palette, layers
│   ├── boot.css             # Boot terminal styling
│   ├── hud.css              # HUD panels, clock, greeting
│   ├── search.css           # Search console, autocomplete
│   ├── chrome-bar.css       # Top-left Chrome shortcuts
│   ├── cursor.css           # Custom cursor animations
│   ├── effects.css          # Grain overlay, lightning flash
│   ├── stocks.css           # Stock tickers, sparklines
│   ├── todos.css            # Mission log, drag-drop
│   ├── notes.css            # Notes overlay, tabs
│   ├── settings.css         # Settings panel
│   └── audio.css            # Audio visualizer
├── lib/
│   ├── gsap.min.js          # GSAP 3 (bundled)
│   └── three/               # Three.js r170 + addons (bundled)
└── assets/
    ├── fonts/               # Share Tech Mono
    ├── models/              # 20+ OBJ building models
    └── textures/            # PBR textures, skyboxes, sprites
```

---

## Installation

1. Clone this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked** and select the project folder
5. Open a new tab — NeoTab will load automatically

---

## Permissions

| Permission | Purpose |
|------------|---------|
| `topSites` | Display top bookmarks on the new tab page |
| `history` | Search autocomplete suggestions |
| `bookmarks` | Search autocomplete suggestions |
| `identity` | Google OAuth sign-in for profile display |
| `storage` | Persist account data via Chrome storage |

**Host permissions** are scoped to specific APIs: Google Suggest, wttr.in (weather), Yahoo Finance (stocks), QR Server, is.gd (URL shortener), and Google APIs (OAuth profile).

---

## Data Storage

All data is stored locally — nothing is sent to external servers beyond the listed API calls.

| Key | Storage | Purpose |
|-----|---------|---------|
| `neotab-todos` | localStorage | Mission log tasks |
| `neotab-notes` | localStorage | Scratchpad tabs and content |
| `neotab-settings` | localStorage | Visual settings, API keys, voice preferences |
| `searchHistory` | chrome.storage | Search history |
| `avatarUrl/Name/Email` | chrome.storage.local | Google profile cache |

---

## Color Palette

```
#0a0a1a  — Background (deep black-blue)
#00f0ff  — Neon Cyan (primary accent)
#ff00aa  — Neon Magenta
#ff2d7b  — Neon Pink
#0066ff  — Electric Blue
#9b30ff  — Neon Purple
#39ff14  — Neon Green
#ffe600  — Neon Yellow
#e0e0ff  — Text Primary (light lavender)
#6a6a8a  — Text Dim (muted purple)
```

---

## License

All rights reserved.
