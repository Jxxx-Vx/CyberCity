# NeoTab — Application Review

**Date:** 2026-06-15
**Scope:** Full read-only review (~11.5k LOC) — extension plumbing, 3D rendering, data widgets, voice assistant, productivity widgets, and CSS/design system.
**Status:** Findings only. No code changes made (one prior fix already landed: the `hud.js` weather fetch now validates `resp.ok` and rejects HTML, and now requests °F via `&u`).

> This is a documentation pass. Nothing below has been changed. Items are grouped by area, then severity. File:line references are from the review and should be spot-checked before acting.

---

## Priority summary (start here)

**High-value, low-risk fixes:**
1. **Unvalidated stock fetch** — `stocks.js` has the same bug class we just fixed in weather: no `resp.ok` check, blindly destructures `data.chart.result[0]`. Errors are swallowed silently. ([Data Widgets #1](#data-widgets))
2. **Plaintext API keys in `localStorage`** — Groq / ElevenLabs / Spotify tokens stored unencrypted. At minimum move to `chrome.storage.local` and out of the shared settings blob. ([Security](#security--privacy))
3. **Unsanitized `innerHTML` for notes + command results** — stored note HTML and `result.html` are injected verbatim; a self-XSS surface on an origin that holds OAuth tokens + `nativeMessaging`. ([Security](#security--privacy))
4. **Two pause systems can race and double the render loop** — `pauseRendering/resumeRendering` (visibility) vs `pauseCity/resumeCity` (`/pause` command) can leave two RAF chains running at 2× render rate. ([3D / Perf #1](#3d-rendering--performance))
5. **Background timers never paused** — grain/time-of-day intervals (`effects.js`), stocks, spotify, HUD clock/FPS keep firing in hidden tabs. Wasteful on battery. ([3D / Perf](#3d-rendering--performance), [Data Widgets](#data-widgets))
6. **Dead `background.js`** — empty service worker, not even registered in the manifest. Delete it.

**Highest-leverage design fix:** the codebase hardcodes `rgba(0,240,255,...)` glow/shadow/font values in hundreds of places, and `--accent-hue` is defined but **nothing consumes it** — so the intended time-of-day retint can never reach the glows. Introducing a real design-token layer is the single biggest cohesion win. ([Design](#design-improvements))

---

## Extension plumbing & core

### Bug
- **Boot fade is broken** — `boot.js:50-58`: GSAP tween animates opacity with `duration: 0` (instant, no fade) while flashing `background = rgba(0,240,255,0.15)`. The cinematic fade never plays. Use a real duration (~0.4s) or drop the GSAP wrapper.
- **Version mismatch** — `manifest.json:4` says `1.1.0`; `boot.js:4` prints `NEOTAB v1.0.0`. Source it from `chrome.runtime.getManifest().version`.
- **Opaque token rejections** — `main.js:261,309,358`: `reject(undefined)` when token is empty but `lastError` is falsy. Use `reject(chrome.runtime.lastError || new Error('No token'))`.

### Optimization
- **`getSetting` re-parses `localStorage` JSON on every call** — `settings.js:344-347` calls `loadSaved()` (`JSON.parse`) per invocation, from hot paths in spotify/audio/ai-voice/todos/notes. Cache the parsed object, invalidate on save.
- **~10 sequential GSAP `fromTo` tweens on load** — `main.js:70-177`. Consolidate into one timeline (or CSS) to cut main-thread work during the post-boot reveal.
- **3 separate `chrome.storage.local.set` calls** — `main.js:378,382,385`. Batch into one `set({avatarUrl, avatarName, avatarEmail})`.

### Design / dead code
- **`background.js` is dead** — `background.js:1-2` is comments only; manifest declares no `background.service_worker`. Delete, or wire it up. The "handled via getDisplayMedia" comment is also stale (audio now uses `connectNative`, `audio.js:143`).
- **Listeners added per-init without teardown** — `main.js:213,290`, `settings.js:218` (`voiceschanged` never removed). Low impact on a fresh-per-tab page, but a correctness risk if `initSettings` ever re-runs.

---

## Security & privacy

- **API keys in plaintext `localStorage`** — `settings.js:313,339`. Password fields `groq-key` / `elevenlabs-key` persist unencrypted in the shared `neotab-settings` blob, readable by any script or DevTools. Move secrets to `chrome.storage.local`, separate from UI prefs. (Client-side key storage is inherently exposed — worth documenting that limitation.)
- **No explicit CSP** — `manifest.json` declares none. MV3 has a default, but given the `innerHTML` sinks, add an explicit `content_security_policy.extension_pages` with `script-src 'self'`.
- **Stored-XSS surface in notes** — `notes.js:369` (`editorEl.innerHTML = getActiveTab().content`), also `153,417,430,444`. contentEditable content is persisted verbatim and re-injected. Pasted `<img onerror>` etc. round-trips through storage and re-executes. Sanitize on paste/save or store plain text + a constrained formatting model.
- **Command-result HTML injected** — `search.js:471-472` (`overlay.innerHTML = result.html`); producers in `commands.js:149,162` (`/qr`, `/shorten`). `escapeHtml` (`commands.js:415`) does **not** escape `'` and isn't applied to all interpolations; `/shorten` uses the API response in an `href` with only partial escaping → attribute breakout / `javascript:` risk. Build nodes/`textContent`, validate URL protocol before assigning `href`.
- **Over-broad `history` permission** — `manifest.json:9`. Privacy-sensitive for an aesthetic new tab; confirm it's actually used (search suggestions?) and drop/narrow if not.
- **OAuth requests `userinfo.email`** — `manifest.json:22`, cached at `main.js:384`, but the UI only shows avatar/name. Drop the `email` scope if not needed.
- **Native host is reasonable** — `com.neotab.audio.json:6` pins `allowed_origins` to one extension ID; `neotab_audio.py` only moves audio data, no shell/`eval`/file construction. No injection found. Standard caveat: `install.bat:23` points the registry at a user-writable script path (anyone who can write it runs code as the user) — inherent to native messaging, just be aware.

---

## 3D rendering & performance

### Bug
- **Two pause systems race → double RAF** — `city.js:504-510` (`pauseRendering`/`resumeRendering`, wired to `visibilitychange` in `main.js:396-404`) vs `pauseCity`/`resumeCity` (`/pause` command). `resumeCity` calls `animate()` directly without the `!rafId` guard, so interleaving the two can spawn two concurrent `requestAnimationFrame` chains (2× render rate). Unify on one `rafId` and one pause path.
- **Lightning double-dispose + uncancelled tweens** — `weather.js:129-132` (`stopLightning`) calls `child.material.dispose()` once per child mesh on a *shared* material, and never kills in-flight GSAP tweens — a later `onComplete` can `scene.remove`/dispose already-removed objects. Track materials in a Set; `gsap.killTweensOf(material)` on stop.
- **Effects timers run when hidden** — `main.js:396-404` pauses rendering + Spotify but not `pauseEffects()` (grain `setInterval` 500ms + ToD 60s) or `pauseVisual()`. Wire them into the visibility handler.

### Performance
- **Orb shader is heavy and always-on** — `ai-visual.js:194-217,587-591`. Multi-pass bloom evaluates `mainImage`/`snoise3` ~25× per pixel every frame on a 275px²×dpr² target, even when idle. Gate the bloom passes, drop internal resolution, or skip frames when voice + state are static.
- **Per-instance `atan2` for 8000 rain quads/frame** — `weather.js:477-500`, the dominant heavy-rain CPU cost. Do the billboard in the shader or recompute angle every N frames.
- **Per-frame allocations in `updateAssistant`** — `ai-visual.js:469` re-creates a `lerp` closure each frame, plus `.toFixed()` transform strings; `wireframeMat.color.setHSL(...)` runs even when hue is static. Hoist `lerp` to module scope.
- **Snow trig** — `weather.js:570-576`: ~5000 `sin`/`cos` calls/frame for wobble. Acceptable; could precompute.
- **Unclamped orb devicePixelRatio** — `ai-visual.js:359` uses raw `window.devicePixelRatio` (city clamps to 2). The orb can render at 3-4× on hi-dpi. Clamp it; add a resize/dpr listener (orb currently has no resize handling at all).

### Memory
- **No teardown / dispose path anywhere** — `city.js:46` + `ai-visual.js:363` create two `WebGLRenderer` contexts; OBJ geometries (`city.js:293-307`), composers, and RTs are never disposed. Fine for a permanent page; leaks GL contexts on dev hot-reload.
- **`getRenderedFrames()` mutates on read** — `city.js:512-516` resets `renderedFrames=0` in a getter called every 1s by `hud.js:42`. FPS reads stale/zero while paused.

### Design
- **Instancing opportunities** — debris (`apocalypse.js:398-436`, up to 72 meshes/impact), drones (`city.js:402-437` individual Groups), and lightning tubes (`weather.js:183-193`) are textbook `InstancedMesh` candidates (rain already does this well).
- **MSAA + post-processing redundancy** — both renderers request `antialias:true` while also running bloom + tone-mapping. Consider `powerPreference:'high-performance'` and dropping MSAA on the post-processed city canvas.

---

## Data widgets

### Bug
- **`fetchTicker` — unvalidated Yahoo response (same class as the weather bug)** — `stocks.js:37-39`. No `res.ok`/content-type check before `data.chart.result[0]`; a 429/404 (HTML or `{result:null}`) throws and is swallowed by the empty `catch` (line 61) → silent stale data. Validate `data?.chart?.result?.[0]?.indicators?.quote?.[0]?.close` and log failures.
- **Sparkline divide-by-zero** — `stocks.js:91`: `stepX = (w - pad*2)/(prices.length - 1)` → `Infinity`/`NaN` when only one close survives the filter (guard at line 41 only checks `length === 0`). Special-case `length < 2`.
- **Spotify 401-retry skips status handling** — `spotify.js:250-255` returns a raw `fetch` after refresh without re-checking `ok`/401; callers then mishandle non-OK. Route the retry back through the same status logic.
- **Broken album-art request** — `spotify.js:383-386`: empty `images` sets `img.src = ''`, re-pointing to the page URL (broken-image request). Fall back to `assets/default-art.jpg`.
- **Optimistic toggle desync** — `spotify.js:328-335`: revert only fires on `res && !res.ok`; when `spotifyApi` returns `null` (no token) the optimistic flip is never reverted and the UI lies until next poll. Also revert when `res` is null.
- **HUD elements never null-checked** — `hud.js:42,72-73`: clock/FPS/weather assume `getElementById` succeeded; a missing id throws every tick (the `metricsTick` loop already guards with `if (el)`).

### Optimization
- **No retry/backoff for stocks or weather** — `stocks.js:34-64`, `hud.js:90`. A transient error leaves the widget blank/stale for the full 5–10 min interval. Add a retry-once-after-N-seconds. (Spotify already has backoff — good.)
- **No 429 handling for Yahoo** — `stocks.js:34-64` keeps hammering on a fixed cadence (Spotify honors `Retry-After` at `spotify.js:268`).
- **Timers fire when hidden** — `stocks.js:15`, `spotify.js:299`, `hud.js:30,41`. Pause/resume APIs exist (`pauseStocks`/`pauseSpotify`/`pauseHUD`) but nothing wires them to `visibilitychange`.

### Design
- **Stale backoff on resume** — `spotify.js:296-313`: a fresh `startPolling` uses whatever `backoffMs` currently is; reset to `POLL_MS` at the top of `startPolling`.
- **`fetchAll` is misleadingly `async`** — `stocks.js:28-32` fires `fetchTicker` without awaiting. Drop `async` or use `Promise.allSettled`.
- **No Spotify token revocation on disconnect** — `spotify.js:96` only removes local tokens; call Spotify's revoke endpoint.

---

## Voice assistant & commands

### Bug
- **`onerror` kills the session on transient errors** — `ai-voice.js:423-428`: only `no-speech` tolerated; `aborted`/`network`/`audio-capture` all call `endConversation()`. Whitelist recoverable errors; only abort on `not-allowed`/`service-not-allowed`.
- **`onend` restart race** — `ai-voice.js:430-435`: restarting `recognition.start()` while `isSpeaking` or another start is in flight throws `InvalidStateError` (swallowed). Guard with `!isSpeaking` + a `setTimeout(…,0)` defer.
- **Mic ignored for full TTS duration** — `ai-voice.js:410,219-243`: `isSpeaking` gate drops all overlapping user speech (and may feed the VA's own TTS back as input). Pause/resume recognition around speech instead of a boolean.
- **`switchTab` numeric/partial matching** — `ai-voice.js:551-559,707-720`: `parseInt('2 meeting')→2` switches by index; name match requires exact `===` so "tab meeting" won't hit "Meeting Notes". Use word-boundary numeric check + `includes`.
- **Timer DOM null-deref** — `commands.js:368-374,384,407`: `timerGreetingEl`/`timerTimeEl` written without the null guard used for `timerFillEl`; a missing id throws and leaves `timerInterval` dangling.
- **Forward history navigation is dead** — `search.js:131-145`: ArrowDown history branch is unreachable when suggestions exist. Separate history nav from the suggestion guard.
- **Dead `pendingIntents`** — `ai-voice.js:18,468,492`: declared/reset/documented but never pushed to or drained.
- **`narrateMode`/`sinMode` stuck after click-dismiss** — `ai-voice.js:503-508`: reset only in `endConversation`, not `dismissConversation`, so dismissing via the mic button leaves them `true` for the next session.

### Optimization
- **No rAF batching on cursor mousemove** — `cursor.js:18-21,65-67`: paused-mode handler writes `style.left/top` synchronously every move → layout thrash.
- **Caret recompute forces sync layout** — `search.js:67-72`: `getBoundingClientRect` on every keyup, unthrottled. Batch in rAF.
- **No request cancellation on suggestions** — `search.js:172-205`: 150ms debounce exists (good), but three async sources have no `AbortController`, so out-of-order responses can render stale suggestions. Add a sequence token / abort.

### Design / UX
- **No mic-permission handling or feedback** — `ai-voice.js:404-452`: denial silently calls `endConversation()` with no message. Surface "Microphone access denied".
- **No browser-support fallback** — `ai-voice.js:396-399`: when `webkitSpeechRecognition` is absent the indicator stays clickable but does nothing. Show an unsupported state.
- **No loading/error visual for network TTS/LLM** — `ai-voice.js:262-316`: ElevenLabs/Groq latency shows nothing (Groq shows "Thinking…" text only); failures return to LISTENING with no cue.
- **Wrong mic label before permission** — `ai-voice.js:438-445`: `enumerateDevices` labels are empty pre-permission; re-query after grant.
- **Spec divergence (confirm intended):** `VA.md` mandates push-to-talk (Shift+Space), non-continuous listening, and **no external AI APIs**; the implementation uses click-to-toggle continuous listening + Groq LLM + ElevenLabs TTS (`ai-voice.js:119,265`). Push-to-talk (`VA.md:39-46`) is not implemented. Flag as scope + key-exposure divergence.

---

## Productivity widgets (notes / todos)

### Bug
- **HTML-detection regex misclassifies plain text** — `notes.js:31` (`/<[a-z][\s\S]*>/i`): a note like `if x<y then z>` is treated as HTML, skips escaping, and the literal `<…>` is swallowed (data loss). Track a format flag/version instead of sniffing.
- **Migration mislabels provenance** — `notes.js:42`: legacy tab omits `lastModified`; `loadState:62` backfills from `tab.id` (`Date.now()`), so migrated notes show "Edited just now". Set `lastModified: null`, render "—".
- **Silent quota loss** — `notes.js:67-71`: `saveState` swallows all errors; once `localStorage` hits ~5MB, every save fails silently and edits vanish. Detect `QuotaExceededError`, warn in the footer.
- **`closeNotes` before init** — `notes.js:404-410`: `getActiveTab()` derefs `state.tabs`; an early hotkey before `initNotes` throws. Add `if (!state) return;`.
- **`execCommand` deprecation** — `notes.js:85`: all formatting depends on deprecated `execCommand`/`queryCommandState`, a source of mangled HTML feeding the XSS path. Plan a Selection/Range-based command layer.

### Optimization
- **Full todo DOM rebuild on every interaction** — `todos.js:79-153`: `innerHTML=''` + full rebuild + re-attached listeners + SVG strings on every toggle/drag/keystroke; `dragover` runs `querySelectorAll` on every mousemove (`todos.js:133`). Diff in place, delegate listeners, cache SVG.
- **Global `selectionchange` listener never removed** — `notes.js:247`: fires constantly for the page lifetime even when notes is closed. Add/remove on open/close.

---

## Accessibility (cross-cutting)

- **`cursor: none` globally with a JS cursor** — `styles.css:42` + repeated everywhere. If the cursor layer errors, the user has no pointer. Gate behind a `body.custom-cursor-active` class set only after the cursor initializes.
- **No `prefers-reduced-motion` anywhere** — many infinite animations (grain, fog, pulses, glitch) run unconditionally — vestibular + battery concern. Add a global reduce-motion media query.
- **No visible focus states; outlines stripped** — `search.css:53`, settings inputs, `notes.css` rename input. Keyboard focus is invisible across the app. Add `:focus-visible` neon rings everywhere.
- **Sub-readable font sizes + low contrast** — 7px (`spotify.css:221`), 8px (`spotify.css:100`, `todos.css:529`), many 9px labels; `--text-dim: #6a6a8a` is ~3:1 (below AA 4.5:1). Raise minimum ~11px, fix dim contrast.
- **Mouse-only interactions** — todo drag-reorder (`todos.js:119-146`) and dblclick rename (`notes.js:498`) have no keyboard path.

---

## Design improvements

- **Introduce a real design-token layer (highest leverage)** — glow/shadow/font values are hardcoded in hundreds of places; `:root` defines base hues but no glow/shadow/spacing/radius/font tokens. Add `--glow-cyan-sm/md/lg`, `--shadow-panel`, `--font-mono`, `--radius`, `--border-cyan`, `--space-*`.
- **Wire up `--accent-hue`** — `styles.css:21` is defined but unused; every accent is a hardcoded cyan literal, so the time-of-day retint can't reach the glows. Express neon as `hsl(var(--accent-hue) …)` derived from one accent variable.
- **Extract a `.corner-frame` utility** — notes/hud/cmd-result/tooltips/dropdowns each re-implement the same `::before/::after` brackets at different sizes. One custom-property-driven utility gives visual rhythm.
- **Stop changing `font-weight` on hover** — `hud.css:119`, `todos.css:402`, `chrome-bar.css:144`, `search.css:130,161`: bolding reflows neighbors. Use color/glow/`text-shadow` instead.
- **Animate `transform`/`opacity`, not `filter`/`box-shadow`** — `caretGlitch`/`charCorrupt` (`search.css:79-100`), `rngGlitch` (`todos.css:594`), fog `blur(120px)` (`effects.css:79-116`) are paint-heavy. Animate a pseudo-element's opacity for glow pulses.
- **Reduce stacked `backdrop-filter: blur`** — ~10 surfaces blur simultaneously (major GPU cost). Reduce radius or consolidate to one blurred backdrop layer.
- **Standardize a `.widget` base** — status/todos/spotify/stocks share a card grammar but differ in padding/title treatment. One base class makes the right column read as one system.
- **Define a z-index token scale** — scattered magic numbers (`styles.css:66-71` = 1/4/5/6/100/200 vs widget-local 10/20/30/50/60/100); tooltip 100 collides with cursor 100. Add `--z-base/-overlay/-modal/-cursor/-boot`.
- **Micro-interactions** — todos/tab-switches swap instantly with no transition. Add enter/leave + FLIP reorder, a checkbox fill animation, a panel-open scanline sweep, and a decrypt/typing effect on the greeting to match the boot aesthetic.

### Feature ideas (fit the cyberpunk command-center theme)
1. Promote a notes-checklist line into a todo ("missions" link between the two).
2. Per-tab note color/accent coding.
3. A unified `/`-prefixed command palette (search + todos-add + notes-jump).
4. Keyboard "focus mode" that dims everything except the active widget.
5. Ambient data widgets (crypto, world clocks, network/system telemetry) reusing the existing `.metric-bar` component.
6. A session uptime / streak counter in the boot-terminal style.

---

## Notes on scope

- Findings are from a read-only pass by parallel reviewers; line numbers should be confirmed before editing.
- No command injection, `eval`, or arbitrary-file access was found in the native host or reviewed JS.
- The single recurring theme worth tracking: **unvalidated external responses** (weather fixed, stocks still open) and **unsanitized `innerHTML`** (notes + command results).
