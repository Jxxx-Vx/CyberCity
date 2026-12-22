# NeoTab — Cyberpunk New Tab

A Chrome new tab page that drops you into a living 3D cyberpunk city. It also works as a command center, with a clock, search, live weather and markets, a to-do list, Spotify controls, a notes scratchpad, an audio visualizer and a voice assistant you can talk to.

![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-blue?logo=googlechrome&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-green)
![Three.js](https://img.shields.io/badge/Three.js-r170-black?logo=three.js)

![NeoTab dashboard](docs/screenshots/hero.jpg)

<table>
  <tr>
    <td><img src="docs/screenshots/weather-snow.jpg" alt="Snow"></td>
    <td><img src="docs/screenshots/weather-day.jpg" alt="Day mode"></td>
    <td><img src="docs/screenshots/weather-apocalypse.jpg" alt="Apocalypse mode"></td>
  </tr>
  <tr>
    <td align="center"><code>/weather snow</code></td>
    <td align="center"><code>/weather day</code></td>
    <td align="center"><code>/weather apocalypse</code></td>
  </tr>
</table>

---

## Contents

- [Quick start (2 minutes)](#quick-start-2-minutes)
- [Optional setup](#optional-setup): [voice assistant AI](#1-voice-assistant-brain-groq-free) · [ElevenLabs voices](#2-realistic-voices-elevenlabs-optional) · [Spotify](#3-spotify-now-playing) · [system audio visualizer](#4-system-audio-visualizer-windows) · [Google sign-in](#5-google-profile-sign-in)
- [Features](#features)
- [Troubleshooting](#troubleshooting)
- [Privacy and data](#privacy-and-data)
- [Project structure](#project-structure)
- [Credits](#credits)

---

## Quick start (2 minutes)

You need **Google Chrome** (or another Chromium browser such as Edge or Brave). You don't need a build step, Node or any API keys to get started.

1. **Download the code.** Either run
   ```bash
   git clone https://github.com/Jxxx-Vx/CyberCity.git
   ```
   or click **Code → Download ZIP** on GitHub and unzip it somewhere permanent. Chrome loads the extension straight from this folder, so don't delete or move it afterwards.
2. Open **`chrome://extensions`** in Chrome.
3. Turn on **Developer mode** (the toggle in the top-right corner).
4. Click **Load unpacked** and select the project folder (the one that contains `manifest.json`).
5. Open a new tab. After a short boot sequence the city loads.

> When Chrome asks *"Change back to Google?"* about the new tab page, choose **Keep it**.

These all work straight away with no setup: the city, weather modes, clock, search, top sites, weather and market panels, mission log, notes, slash commands, and the voice assistant's built-in commands.

To get updates later, run `git pull` (or download the ZIP again), then click the **↻ reload** icon on the NeoTab card in `chrome://extensions`.

---

## Optional setup

Everything below is optional. Most of it is configured in **Settings**, which opens from the ⚙ gear icon in the top right. Settings save automatically and stay on your computer.

### 1. Voice assistant brain: Groq (free)

Without an AI key, the voice assistant only understands its built-in commands ("make it snow", "set a timer for 10 minutes"). Add a free Groq key and it can also hold conversations, answer questions and search the web.

1. Create a free account at **[console.groq.com](https://console.groq.com)** and go to **API Keys → Create API Key**.
2. In NeoTab, open **Settings → AI / Chat**:
   - turn on **Groq Chat**
   - paste the key into **Groq Key**
   - leave **VA Web Search** on if you want answers about live topics (sports scores, news, prices).

The free tier is generous for personal use. NeoTab uses the `openai/gpt-oss-20b` model.

### 2. Realistic voices: ElevenLabs (optional)

By default the assistant speaks with your browser's built-in voice. For natural-sounding speech:

1. Sign up at **[elevenlabs.io](https://elevenlabs.io)** (there's a free tier) and copy your API key from your profile settings.
2. Open **Settings → Voice**:
   - paste the key into **ElevenLabs Key** and keep **ElevenLabs TTS** on
   - under **EL Voice**, save as many voices as you like (a name plus an ElevenLabs voice ID) and switch between them from the dropdown
   - pick a model (**Eleven v4**, **Eleven v4 Turbo**, **Turbo v2**, …) and tune stability, similarity, style and speed.

If ElevenLabs fails or runs out of credits, NeoTab falls back to the browser voice. You can set that voice under **Fallback Voice**.

### 3. Spotify now playing

The Spotify panel shows the current track and lets you play, pause and skip. Playback control normally needs **Spotify Premium**.

1. Find your extension ID: on `chrome://extensions`, it's the long ID shown on the NeoTab card.
2. Go to the **[Spotify Developer Dashboard](https://developer.spotify.com/dashboard)** → **Create app**:
   - **Redirect URI:** `https://<your-extension-id>.chromiumapp.org/` (with the trailing slash)
   - **APIs used:** Web API
3. Copy the app's **Client ID** into **Settings → Spotify → Client ID**.
4. Click **CONNECT** on the Spotify panel and approve access.

No client secret or backend is needed, because NeoTab uses Spotify's PKCE sign-in flow.

### 4. System audio visualizer (Windows)

The visualizer (the 🔊 button, or `/visualizer`) draws a live spectrum of whatever your computer is playing, and the city pulses to the beat. It needs one of two ways to hear your computer's audio:

- **Zero-setup mode:** in **Settings → Visualizer**, set **Audio Source** to **Screen Share (Fallback)**. Chrome will ask which tab or screen to capture. Tick **"Share audio"**.
- **Native mode (Windows only, no prompts):** this uses a small Python helper that captures system audio directly.
  1. Install **[Python 3](https://www.python.org/downloads/)** and tick "Add Python to PATH" during setup.
  2. Double-click **`native-host/install.bat`**. It installs the Python packages (`PyAudioWPatch`, `numpy`) and registers the helper with Chrome.
  3. Open **`native-host/com.neotab.audio.json`** and replace the extension ID in `allowed_origins` with **your** ID:
     ```json
     "allowed_origins": ["chrome-extension://YOUR_EXTENSION_ID/"]
     ```
  4. Reload NeoTab in `chrome://extensions`, then fully restart Chrome.

You can change the visualizer's style, colors, sensitivity, smoothing and height under **Settings → Visualizer** (see [Audio visualizer](#audio-visualizer)).

### 5. Google profile sign-in

The avatar button in the top-left shows your Google profile. Its OAuth client is tied to the original extension ID, so **on your own install, sign-in won't work out of the box**. Everything else works without it. To enable it, create an OAuth client of type *Chrome Extension* in the [Google Cloud Console](https://console.cloud.google.com/apis/credentials) using your extension ID, and put its client ID in `manifest.json` under `oauth2.client_id`.

---

## Features

### The city

- A procedurally generated city of 400+ buildings with neon bloom, PBR textures, sweeping spotlights and patrolling drones. The building models and textures come from Jeff Beene's [SynthCity](https://github.com/jeffbeene/synthcity) (see [Credits](#credits)).
- **Weather modes** are switched with `/weather <mode>` or by voice:

| Mode | What happens |
|------|--------------|
| `night` | The default neon night |
| `day` | Golden-hour sunlight with dimmed neon |
| `rain` | Light drizzle and mist |
| `heavy rain` | A storm with 3D lightning, fog and screen shake. Click anywhere to strike lightning there |
| `snow` | Layered drifting snow with ground fog |
| `apocalypse` | Meteors rain down and destroy buildings |
| `apocalypse anarchy` | Click to drop meteors yourself |
| `clear` | Remove all weather effects |

- `/hover` makes buildings glow under your cursor. `/pan` frees the camera so you can orbit and zoom, or spin the globe by hand in the Earth scene. `/pause` and `/resume` freeze and restart rendering.
- `/scene forest` swaps the city for a second scene: a forest river below a waterfall, with sun shafts, clear reflective water, mist and trees that sway in the wind. It opens at night, with moonlight and fireflies. `/weather day`, `night`, `sunrise`, rain, snow and apocalypse mode all work there too. Your choice is remembered, and `/scene city` brings the default city back.

  ![Forest river scene at night](docs/screenshots/forest.jpg)

  ![The same scene at sunrise](docs/screenshots/forest-sunrise.jpg)

- `/scene tokyo` puts you in a narrow Tokyo alley at night: neon signs, paper lanterns, an izakaya and a ramen counter, all mirrored in the wet street. Trains pass at the end of the road, people walk by with umbrellas and holographic koi swim overhead. All the weather commands work here too, including `sunrise`, and `/hover` lights up single signs.

  ![Tokyo alley at night](docs/screenshots/tokyo.jpg)

  ![The same alley at sunrise](docs/screenshots/tokyo-sunrise.jpg)

- `/scene earth` shows the whole Earth from space, slowly turning, with nothing else in the way. At night a thin sunlit crescent frames the city lights, with auroras near the poles and the Moon and Milky Way behind. Type `/pan` and drag to spin the globe any way you like, and scroll to zoom. `/weather day` lights the full globe and `/weather sunrise` brings the Sun up over the edge. Rain becomes storms and shooting stars, snow becomes drifting ice crystals, and in apocalypse mode impacts spread across the planet. Each visit starts over a different part of the world.

  ![The Earth at night](docs/screenshots/earth.jpg)

  ![The Sun coming up over the edge of the Earth](docs/screenshots/earth-sunrise.jpg)

- Changing scenes breaks the picture into particles, which land as the new scene. If your system asks for reduced motion, it's a short fade instead.
- `/scene particle_koi` shows one shape made of 22,000 glowing particles, over a neon floor. There are six: `particle_lantern`, `particle_earth`, `particle_city`, `particle_wave`, `particle_koi` and `particle_torii`. Going from one to another, the particles scatter and settle into the new shape. They step aside for your cursor and dim behind the clock and panels. Rain, heavy rain, snow and `clear` work there; the other weather modes don't.
- `/particle` works in every scene. What your cursor touches comes apart into particles and closes again behind it, with small glowing rings, sparks and soft ripples around the cursor. Each scene has its own: neon sparks in the city, fireflies in the forest, petals in Tokyo, stars around the Earth. Click for a burst, or press and hold to pull the sparks in. Type it again to turn it off; your choice is remembered. While it is on, the default frame rate limit goes from 30 to 60.
- `/scene random` picks a scene other than the one you are in. You can also ask the assistant: "take me to Tokyo", "go to space and make it snow".

### Command center HUD

- **Clock and greeting** that change with the time of day.
- **Search console:** type anything and press Enter to search Google. Suggestions come from your history, bookmarks and Google Suggest. Your most visited sites appear underneath.
- **Status panel:** local weather, battery, network and FPS.
- **Market tickers:** live SPY, gold and BTC prices with sparklines.
- **Mission log:** a to-do list. Drag items to reorder them and click to check them off. Add tasks with `/todo <text>`.
- **Spotify panel:** see [setup](#3-spotify-now-playing).
- The **‹** button collapses the right-hand column when you just want to look at the city.

### Slash commands

![Slash command menu](docs/screenshots/commands.jpg)

Type `/` in the search bar to see every command:

| Command | What it does |
|---------|--------------|
| `/weather <mode>` | Change the weather ([modes above](#the-city)) |
| `/todo <text>` | Add a task to the mission log |
| `/timer <min>` | Start a countdown |
| `/pomodoro [min]` | Start a focus session (25 minutes by default) |
| `/notes` | Open or close the notes scratchpad |
| `/visualizer` | Toggle the audio visualizer |
| `/qr <text>` | Generate a QR code |
| `/shorten <url>` | Shorten a link (via is.gd) |
| `/color <hex>` | Preview a color |
| `/random [max]` | Random number (1–100 by default) |
| `/coinflip` | Flip a coin |
| `/hover` · `/pan` · `/pause` · `/resume` | City and camera controls |
| `/scene <city \| earth \| forest \| tokyo \| random>` | Switch the background scene. The city is the default |
| `/scene <particle_lantern \| particle_earth \| particle_city \| particle_wave \| particle_koi \| particle_torii>` | A shape made of particles |
| `/particle` | Turn particles around your cursor on or off, in any scene |

### Voice assistant

![Voice assistant orb](docs/screenshots/voice-assistant.jpg)

Click the **🎤 mic** in the bottom-left corner to start talking. Chrome will ask for microphone permission the first time. Say "stop" to interrupt a reply, and "bye", "that's all" or "thanks" (or click the mic again) to end the conversation.

- **Built-in commands work without any setup.** For example: "make it rain", "set a timer for 5 minutes", "add buy milk to my list", "start a pomodoro", "open my notes", "flip a coin".
- **With Groq turned on,** you can have a real conversation:
  - It remembers up to the last 30 messages of the current conversation, so follow-up questions work.
  - It searches the web for live questions, such as *"Did the Warriors win last night?"*.
  - It can tell questions apart from commands. Asking about "last night" answers the question; it doesn't switch the city to night.
  - It can run dashboard actions for you mid-conversation (weather, timers, todos, notes, visualizer).
  - It knows the current dashboard state: weather, timers and your to-do list.
- **Narrate mode:** say "narrate" to dictate into the active notes tab. While narrating you can say:
  - "search for …"
  - "new tab" / "switch to tab …"
  - "new line"
  - "delete that"
  - "stop narrating"

### Chat window

![Chat window beside the dashboard](docs/screenshots/chat.jpg)

Click the **chat layout** button in the top-right toolbar to open a chat beside the dashboard. It needs a [Groq key](#1-voice-assistant-brain-groq-free) for conversation; commands work without one.

- **Typing never turns on the mic.** Press Enter to send, Shift+Enter for a new line, and Esc to stop a reply.
- **Replies are formatted:** headings, lists, tables, links, and code blocks with a copy button.
- **Run commands** by asking ("make it snow") or typing them (`/weather snow`). Each one shows its result in the chat.
- **Talk instead** with the **Talk** button in the message box. Spoken and typed messages share one conversation.
- **Switch personality** by clicking a colored tile at the top, or create one with **+**.
- **Change the voice** without leaving the chat: the voice button opens a drawer with ElevenLabs or browser voices, the model, speed and other sliders, and a sample button.
- **Search** lets the assistant look things up on the web. **Read aloud** speaks replies to typed messages too; it is off by default.
- **Your conversation is kept** when you open a new tab. **New chat** clears it, with an Undo.
- Switching personality starts a fresh memory, marked by a line in the chat.

### Personalities

![Personality editor in settings](docs/screenshots/settings.jpg)

Under **Settings → Personality** you can choose who you're talking to:

| Personality | Vibe |
|-------------|------|
| **Default (Neo)** | Jarvis-style: quick, witty, teases you playfully |
| **Angry Boomer (Earl)** | Grumpy and mad at everything, especially your tech |
| **Butler (Jeeves)** | Impeccably polite, dry British wit |
| **Hype Coach** | Treats every request like a championship moment |

**Make your own:** click **+**, give it a name and describe its personality in plain words (up to 3000 characters), then click **SAVE**. You can edit (✎) or delete (✕) your personalities at any time. When Groq is on, greetings and goodbyes are written in character too.

<details>
<summary><b>Advanced: keep personal personalities in a file</b></summary>

Create `personalities.local.json` in the project folder:

```json
[
  { "name": "Captain Byte", "description": "A swaggering space pirate who calls the user 'matey'..." }
]
```

NeoTab imports each entry once into **Settings → Personality** (under "Yours"). The file is listed in `.gitignore`, so your personal characters never end up in the repo.
</details>

### Notes scratchpad

![Notes scratchpad](docs/screenshots/notes.jpg)

Open it with `/notes`. Features:

- **Tabs:** add one with **+**, double-click to rename, and **drag to reorder**.
- **Rich text:** fonts, sizes, **bold** / *italic* / underline, H1–H3, bullet and numbered lists, and checkboxes. Ctrl+B, Ctrl+I and Ctrl+U work too.
- **Autosave:** everything saves as you type.

### Audio visualizer

![Audio visualizer with 3D beams](docs/screenshots/visualizer.jpg)

Turn it on with the 🔊 button in the top right, or type `/visualizer`. While music plays, a live spectrum runs along the bottom of the screen and the city reacts: bass, mids and highs tint the buildings, beats pulse the bloom, and neon **3D beams** rise from the rooftops.

- **Works at any volume:** the visualizer adjusts to how loud your music is, so it looks lively whether Spotify is at 30% or 100%.
- **Nine styles:** dense, medium and wide bars, line, LED, radial, FFT, outline and lumi.
- **Ten color schemes:** Classic, Neon City, Synthwave, Vaporwave, Matrix and more.
- **Tunable** under **Settings → Visualizer**:

| Setting | Default | What it does |
|---------|---------|--------------|
| Style | Bars (Dense) | How the spectrum is drawn |
| 3D Beams | On | Neon pillars in the city that pulse with the music |
| Sensitivity | 0.5 | Raise it if the bars stay low; lower it if they keep hitting the top |
| Smoothing | 0.05 | 0 = sharp and punchy, 1 = slow, flowing waves |
| Height | 14 | Height of the tallest bar, as a % of the screen |
| Color | Classic | Color scheme |

Every style works with either audio source. See [setup](#4-system-audio-visualizer-windows) for how to capture your computer's audio.

### Settings

The ⚙ gear opens these sections:

| Section | What you can change |
|---------|---------------------|
| **Visual** | Bloom, grain, exposure, fog distance, building glow, FPS cap (lower it to save battery) |
| **AI / Chat** | Groq on/off, API key, web search |
| **Personality** | Pick, create, edit and delete assistant personalities |
| **Voice** | ElevenLabs key, saved voices, model and tuning; fallback browser voice, speed, pitch and volume |
| **Spotify** | Your Spotify app Client ID |
| **Visualizer** | Audio source, style, color, 3D beams, sensitivity, smoothing, height |

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Normal Chrome new tab still shows | Make sure NeoTab is enabled in `chrome://extensions`, and choose **Keep it** if Chrome asks about the new tab page. Other new-tab extensions can override it, so disable them. |
| Choppy or slow city | Lower **FPS Cap** and **Bloom** in **Settings → Visual**. Make sure hardware acceleration is on in `chrome://settings/system`. |
| The assistant doesn't answer | The chat window shows the reason under your message, with a **Try again** button. Usually the Groq key is wrong, **Groq Chat** is off, or you've reached the free limit. |
| Voice assistant doesn't hear you | Allow microphone access for the page (click the icon in the address bar). Speech recognition needs an internet connection. |
| Robotic voice | Your ElevenLabs key is missing, wrong or out of credits, so NeoTab is using the browser voice. |
| Spotify won't connect | The Redirect URI must exactly match `https://<your-extension-id>.chromiumapp.org/`, including the trailing slash. |
| Visualizer bars too low or always maxed out | The visualizer adjusts to your volume automatically. If it still looks off, change **Sensitivity** in **Settings → Visualizer**. |
| Native visualizer doesn't start | Re-check `allowed_origins` in `native-host/com.neotab.audio.json`, then restart Chrome. Use **Screen Share (Fallback)** in the meantime. |
| Changes to the code don't show up | Click **↻ reload** on the NeoTab card in `chrome://extensions`, then open a new tab. |

---

## Privacy and data

NeoTab has no server and no analytics. Everything is stored in your browser on your own computer:

| Key | Where | Contents |
|-----|-------|----------|
| `neotab-settings` | localStorage | All settings, including your API keys |
| `neotab-todos` | localStorage | Mission log |
| `neotab-notes` | localStorage | Notes tabs |
| `neotab-personalities` | localStorage | Your custom personalities |
| `neotab-el-voices` | localStorage | Your saved ElevenLabs voices |
| `neotab-va-chat` | localStorage | Your conversation with the assistant (last 200 messages) |
| `neotab-chat-*` | localStorage | Chat window open or closed, read aloud on or off |
| `spotify_*` | chrome.storage.local | Spotify sign-in tokens |

Network calls only go to the services each feature needs: Google Suggest (search suggestions), wttr.in (weather), Yahoo Finance (tickers), QR Server and is.gd (commands), Groq and ElevenLabs (only when you add keys), and Spotify (only when you connect). Your API keys are sent only to their own service.

**Permissions requested:**

| Permission | Why |
|------------|-----|
| `topSites` | Most-visited sites under the search bar |
| `history`, `bookmarks` | Search suggestions |
| `identity` | Spotify and Google sign-in |
| `storage` | Spotify and profile data |
| `nativeMessaging` | The optional Windows audio helper |

---

## Project structure

```
├── manifest.json            # Chrome extension manifest (MV3)
├── newtab.html              # The new tab page
├── js/
│   ├── main.js              # Startup: boot → city → UI
│   ├── boot.js              # Boot sequence
│   ├── city.js              # 3D city, drones, spotlights, hover mode
│   ├── stage.js             # Renderer shared by the scenes below: mirror, shadows, bloom, depth of field
│   ├── stage-shaders.js     # Its shaders
│   ├── stage-assets.js      # Loading of packed meshes and textures
│   ├── earth.js             # The Earth from space (/scene earth)
│   ├── earth-space.js       # Its stars, aurora, meteors and ice
│   ├── earth-shaders.js     # Its shaders: ground, clouds, air, city lights, Moon and Sun
│   ├── forest.js            # Forest river scene: loading, rendering, light (/scene forest)
│   ├── forest-world.js      # Its layout: river, terrain, where things grow
│   ├── forest-shaders.js    # Its shaders: water, foliage, sky, light shafts
│   ├── tokyo.js             # Tokyo alley scene (/scene tokyo)
│   ├── tokyo-life.js        # Its people, koi, train, steam and rain
│   ├── tokyo-shaders.js     # Its shaders: wet ground, signs, windows, neon haze
│   ├── particle-view.js     # The cursor's particle effect over any scene (/particle)
│   ├── particle-transition.js # Turns one scene into the next (/scene)
│   ├── particles.js         # Particle shape scenes (/scene particle_koi and others)
│   ├── particle-shapes.js   # Their shapes: lantern, earth, city, wave, koi, torii
│   ├── particle-light.js    # Shared by them: glow, ripples, cursor tracking
│   ├── weather.js           # Rain, snow, lightning, day/night, fog
│   ├── apocalypse.js        # Meteors and building destruction
│   ├── hud.js               # Clock, greeting, status panel
│   ├── search.js            # Search console and suggestions
│   ├── commands.js          # Slash commands
│   ├── stocks.js            # Market tickers
│   ├── todos.js             # Mission log
│   ├── notes.js             # Notes scratchpad
│   ├── spotify.js           # Spotify sign-in and playback
│   ├── audio.js             # Audio visualizer: audio sources and scene reactivity
│   ├── viz-renderer.js      # Draws the visualizer styles (canvas, no dependencies)
│   ├── ai-voice.js          # Voice assistant: speech, Groq, commands, TTS
│   ├── ai-visual.js         # Voice assistant orb
│   ├── va-chat.js           # Chat window
│   ├── chat-controls.js     # Personality tiles and voice drawer in the chat window
│   ├── chat-store.js        # Saved conversation and what the assistant remembers
│   ├── markdown.js          # Formats assistant replies safely
│   ├── personalities.js     # Custom personality storage and import
│   ├── settings.js          # Settings panel
│   ├── cursor.js            # Custom cursor
│   ├── effects.js           # Film grain and time-of-day colors
│   └── utils.js
├── css/                     # One stylesheet per feature
├── lib/                     # Bundled Three.js r170 and GSAP 3
├── assets/                  # Fonts, building models and textures (from SynthCity)
├── native-host/             # Optional Windows system-audio helper (Python)
└── docs/screenshots/        # Images used in this README
```

**Built with:** [Three.js](https://threejs.org/), [GSAP](https://gsap.com/), the Web Speech and Web Audio APIs, [Groq](https://groq.com/), [ElevenLabs](https://elevenlabs.io/) and the [Spotify Web API](https://developer.spotify.com/). All libraries are bundled locally, so the page loads nothing from CDNs.

To work on the code, edit the files, reload the extension in `chrome://extensions` and open a new tab. There is no build step.

---

## Credits

- **[SynthCity](https://github.com/jeffbeene/synthcity)** by **Jeff Beene**: an infinite procedural cyberpunk city built with Three.js. NeoTab's city is built on its building models (`assets/models/`) and textures (`assets/textures/`), and on its approach to OBJ buildings with emissive textures and bloom. SynthCity is released under the MIT License, Copyright (c) 2024 Jeff Beene. See [assets/LICENSE-synthcity.txt](assets/LICENSE-synthcity.txt).
- **[Poly Haven](https://polyhaven.com/)**: the scanned trees, plants, rocks and ground materials behind the forest scene (`assets/forest/`), released under CC0. They were reduced, baked and repacked for NeoTab. See [assets/forest/README.md](assets/forest/README.md).
- **Tokyo scene**: surfaces and props also from Poly Haven (CC0), sign lettering drawn with open Japanese fonts from [Google Fonts](https://fonts.google.com/) (SIL OFL). See [assets/tokyo/README.md](assets/tokyo/README.md).
- **Earth scene**: Earth, city lights, clouds, Moon and Milky Way from **[NASA](https://www.nasa.gov/)** imagery (Blue Marble, Black Marble, GIBS and the Scientific Visualization Studio), and terrain heights from **[NOAA](https://www.ncei.noaa.gov/)**. Neither endorses NeoTab. See [assets/earth/README.md](assets/earth/README.md).
- **[Three.js](https://threejs.org/)** r170 (MIT License, Copyright © 2010-2024 three.js authors), bundled in `lib/three/`. See [lib/three/LICENSE](lib/three/LICENSE).
- **[GSAP](https://gsap.com/)** by GreenSock, bundled in `lib/gsap.min.js` under GSAP's standard no-charge license.
- **[Share Tech Mono](https://fonts.google.com/specimen/Share+Tech+Mono)** by Carrois Type Design (SIL Open Font License 1.1), in `assets/fonts/`. See [assets/fonts/OFL.txt](assets/fonts/OFL.txt).

---

## License

NeoTab's own code is all rights reserved.

The third-party parts are not covered by that and keep their own licenses:

| Part | License | Full text |
|------|---------|-----------|
| SynthCity building models and textures (`assets/models/`, `assets/textures/`) | MIT, Copyright (c) 2024 Jeff Beene | [assets/LICENSE-synthcity.txt](assets/LICENSE-synthcity.txt) |
| Earth scene assets (`assets/earth/`) | NASA imagery and NOAA terrain data, generally free of copyright; the rest made for NeoTab | [assets/earth/README.md](assets/earth/README.md) |
| Forest scene assets (`assets/forest/`) | CC0 1.0 (public domain), from Poly Haven | [assets/forest/README.md](assets/forest/README.md) |
| Tokyo scene assets (`assets/tokyo/`) | CC0 1.0 sources from Poly Haven; the rest made for NeoTab | [assets/tokyo/README.md](assets/tokyo/README.md) |
| Three.js (`lib/three/`) | MIT, Copyright © 2010-2024 three.js authors | [lib/three/LICENSE](lib/three/LICENSE) |
| GSAP (`lib/gsap.min.js`) | GSAP standard no-charge license | Header of the file, and [gsap.com/community/standard-license](https://gsap.com/community/standard-license/) |
| Share Tech Mono font (`assets/fonts/`) | SIL Open Font License 1.1 | [assets/fonts/OFL.txt](assets/fonts/OFL.txt) |
