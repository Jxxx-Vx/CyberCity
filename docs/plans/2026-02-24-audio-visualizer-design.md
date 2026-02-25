# Audio Visualizer Design — Scene-Reactive Tab Audio

## Overview

Add a music visualizer that captures audio from a Chrome tab (Spotify, YouTube, etc.) and makes the 3D city scene react to the music in real time. Activated via `/visualizer` command or a HUD toggle button.

## Audio Source

**Chrome `tabCapture` API** — Service worker finds the tab producing audio, captures its stream, and passes the stream ID to the new tab page. The new tab page creates an `AudioContext` + `AnalyserNode` from that stream and extracts frequency data every frame.

### Capture Flow

```
User clicks AUDIO button or types /visualizer
  -> newtab page sends message to service worker
  -> service worker: chrome.tabs.query({ audible: true })
  -> service worker: chrome.tabCapture.getMediaStreamId({ targetTabId, consumerTabId })
  -> stream ID sent back to newtab page via chrome.runtime messaging
  -> newtab page: getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId } } })
  -> AudioContext -> AnalyserNode -> getByteFrequencyData() in animation loop
```

## Scene Effects Mapping

All modulations are additive on top of base values from settings. Smoothed with lerp (factor ~0.1) to avoid jitter. When visualizer is off, values return to settings defaults.

| Frequency Band | Range      | Scene Effect                                      |
|---------------|------------|---------------------------------------------------|
| Sub-bass      | 20-60Hz    | Bloom strength pulses (base -> up to +5)          |
| Bass          | 60-250Hz   | Building emissive intensity throbs (base -> +0.8) |
| Low-mids      | 250-500Hz  | Point light brightness fluctuates                 |
| Mids          | 500-2kHz   | Spotlight sweep speed increases                   |
| Highs         | 2k-8kHz    | Fog distance contracts slightly                   |
| Beat detect   | Energy spike| Brief flash — all lights spike + bloom burst      |

## Activation UX

1. **HUD button**: Waveform icon next to settings gear. Click to start, click again to stop. Glows neon-pink when active.
2. **Slash command**: `/visualizer` toggles on/off, `/visualizer off` explicitly stops.
3. **Error state**: If no audible tab found, show "NO AUDIO SOURCE DETECTED" via command result overlay.

## New Files

- `js/audio.js` — Audio capture lifecycle, Web Audio API setup, frequency band extraction, scene modulation logic
- `background.js` — Service worker: handles tabCapture bridge, messaging between new tab page and Chrome APIs
- `css/audio.css` — Audio toggle button styling, active state glow

## Modified Files

- `manifest.json` — Add `tabCapture` permission, register `background.js` as service worker
- `newtab.html` — Add audio toggle button HTML, link audio.css
- `main.js` — Import and init audio module
- `commands.js` — Add `/visualizer` command entry
- `city.js` — Export point lights array and any additional scene refs needed for audio modulation

## Permissions Impact

Adds `tabCapture` to manifest permissions. Chrome shows this in the permission prompt on install/update.
