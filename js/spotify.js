// spotify.js — Spotify Now Playing widget with PKCE OAuth

import { getSetting } from './settings.js';

const SCOPES = 'user-read-currently-playing user-read-playback-state user-modify-playback-state';
const TOKEN_ENDPOINT = 'https://accounts.spotify.com/api/token';
const API_BASE = 'https://api.spotify.com/v1/me/player';
const POLL_MS = 5000;
const MAX_BACKOFF_MS = 60000;

// ─── State ──────────────────────────────────────────────────────────────────────

let pollTimer = null;
let progressRAF = null;
let lastData = null;
let lastPollTime = 0;
let backoffMs = POLL_MS;
let refreshPromise = null;
let authenticated = false;

// ─── DOM cache ──────────────────────────────────────────────────────────────────

let els = {};

function cacheElements() {
  els = {
    connect:     document.getElementById('spotify-connect'),
    connectBtn:  document.getElementById('spotify-connect-btn'),
    player:      document.getElementById('spotify-player'),
    art:         document.getElementById('spotify-art'),
    badge:       document.getElementById('spotify-badge'),
    track:       document.getElementById('spotify-track'),
    artist:      document.getElementById('spotify-artist'),
    progressFill: document.getElementById('spotify-progress-fill'),
    timeNow:     document.getElementById('spotify-time-now'),
    timeEnd:     document.getElementById('spotify-time-end'),
    playBtn:     document.getElementById('spotify-play'),
    iconPlay:    document.getElementById('spotify-icon-play'),
    iconPause:   document.getElementById('spotify-icon-pause'),
    prevBtn:     document.getElementById('spotify-prev'),
    nextBtn:     document.getElementById('spotify-next'),
    disconnectBtn: document.getElementById('spotify-disconnect'),
  };
}

// ─── PKCE Helpers ───────────────────────────────────────────────────────────────

function generateCodeVerifier() {
  const arr = new Uint8Array(48);
  crypto.getRandomValues(arr);
  return btoa(String.fromCharCode(...arr))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ─── Token Management ──────────────────────────────────────────────────────────

function getRedirectUri() {
  if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
    return `https://${chrome.runtime.id}.chromiumapp.org/`;
  }
  return '';
}

async function storeTokens(data) {
  const tokens = {
    spotify_access_token: data.access_token,
    spotify_token_expiry: Date.now() + (data.expires_in * 1000),
  };
  if (data.refresh_token) {
    tokens.spotify_refresh_token = data.refresh_token;
  }
  if (chrome?.storage?.local) {
    await chrome.storage.local.set(tokens);
  }
}

async function loadTokens() {
  if (!chrome?.storage?.local) return null;
  return new Promise(resolve => {
    chrome.storage.local.get(
      ['spotify_access_token', 'spotify_refresh_token', 'spotify_token_expiry'],
      resolve
    );
  });
}

async function clearTokens() {
  if (chrome?.storage?.local) {
    await chrome.storage.local.remove([
      'spotify_access_token', 'spotify_refresh_token', 'spotify_token_expiry',
    ]);
  }
}

async function refreshToken() {
  // Prevent parallel refreshes
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const tokens = await loadTokens();
      if (!tokens?.spotify_refresh_token) throw new Error('No refresh token');

      const clientId = getSetting('spotify-client-id');
      const res = await fetch(TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: tokens.spotify_refresh_token,
          client_id: clientId,
        }),
      });

      if (!res.ok) throw new Error(`Refresh failed: ${res.status}`);
      const data = await res.json();
      await storeTokens(data);
      return data.access_token;
    } catch (err) {
      console.warn('[Spotify] Token refresh failed:', err);
      authenticated = false;
      showConnect();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function getValidToken() {
  const tokens = await loadTokens();
  if (!tokens?.spotify_access_token) return null;

  // Refresh if within 60s of expiry
  if (tokens.spotify_token_expiry && Date.now() > tokens.spotify_token_expiry - 60000) {
    return refreshToken();
  }
  return tokens.spotify_access_token;
}

// ─── OAuth Connect ──────────────────────────────────────────────────────────────

async function connectSpotify() {
  const clientId = getSetting('spotify-client-id');
  if (!clientId) {
    els.connectBtn.textContent = 'SET CLIENT ID IN SETTINGS';
    els.connectBtn.classList.add('error');
    setTimeout(() => {
      els.connectBtn.textContent = 'CONNECT';
      els.connectBtn.classList.remove('error');
    }, 2500);
    return;
  }

  try {
    const verifier = generateCodeVerifier();
    const challenge = await generateCodeChallenge(verifier);
    const redirectUri = getRedirectUri();

    const authUrl = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: SCOPES,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    }).toString();

    const responseUrl = await new Promise((resolve, reject) => {
      chrome.identity.launchWebAuthFlow(
        { url: authUrl, interactive: true },
        (url) => {
          if (chrome.runtime.lastError || !url) {
            reject(chrome.runtime.lastError || new Error('Auth cancelled'));
          } else {
            resolve(url);
          }
        }
      );
    });

    const code = new URL(responseUrl).searchParams.get('code');
    if (!code) throw new Error('No authorization code received');

    // Exchange code for tokens
    const tokenRes = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: verifier,
      }),
    });

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text().catch(() => '');
      throw new Error(`Token exchange failed: ${tokenRes.status} ${errBody}`);
    }

    const tokenData = await tokenRes.json();
    await storeTokens(tokenData);
    authenticated = true;
    showPlayer();
    startPolling();
  } catch (err) {
    console.warn('[Spotify] Connect failed:', err);
    els.connectBtn.textContent = 'RETRY';
    setTimeout(() => { els.connectBtn.textContent = 'CONNECT'; }, 2000);
  }
}

async function disconnectSpotify() {
  stopPolling();
  await clearTokens();
  authenticated = false;
  lastData = null;
  showConnect();
}

// ─── API Helpers ────────────────────────────────────────────────────────────────

async function spotifyApi(method, endpoint, body) {
  const token = await getValidToken();
  if (!token) return null;

  const opts = {
    method,
    headers: { Authorization: `Bearer ${token}` },
  };
  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  const res = await fetch(`${API_BASE}${endpoint}`, opts);

  // Handle expired token — retry once
  if (res.status === 401) {
    const newToken = await refreshToken();
    if (!newToken) return null;
    opts.headers.Authorization = `Bearer ${newToken}`;
    return fetch(`${API_BASE}${endpoint}`, opts);
  }

  return res;
}

// ─── Polling ────────────────────────────────────────────────────────────────────

async function pollCurrentlyPlaying() {
  try {
    const res = await spotifyApi('GET', '/currently-playing');
    if (!res) return;

    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get('Retry-After') || '10', 10);
      backoffMs = Math.min(retryAfter * 1000, MAX_BACKOFF_MS);
      reschedulePolling();
      return;
    }

    // Reset backoff on success
    if (backoffMs !== POLL_MS) {
      backoffMs = POLL_MS;
      reschedulePolling();
    }

    if (res.status === 204 || res.status === 202) {
      updateWidget(null);
      return;
    }

    if (res.ok) {
      const data = await res.json();
      lastPollTime = Date.now();
      lastData = data;
      updateWidget(data);
    }
  } catch (err) {
    console.warn('[Spotify] Poll error:', err);
  }
}

function startPolling() {
  stopPolling();
  pollCurrentlyPlaying();
  pollTimer = setInterval(pollCurrentlyPlaying, backoffMs);
}

function stopPolling() {
  clearInterval(pollTimer);
  pollTimer = null;
  cancelAnimationFrame(progressRAF);
  progressRAF = null;
}

function reschedulePolling() {
  if (!pollTimer) return;
  clearInterval(pollTimer);
  pollTimer = setInterval(pollCurrentlyPlaying, backoffMs);
}

// ─── Playback Controls ─────────────────────────────────────────────────────────

async function togglePlay() {
  if (!lastData) return;
  const endpoint = lastData.is_playing ? '/pause' : '/play';
  const method = 'PUT';

  // Optimistic UI update
  lastData.is_playing = !lastData.is_playing;
  updatePlayPauseIcon();
  updateBadge();

  try {
    const res = await spotifyApi(method, endpoint);
    if (res && !res.ok && res.status !== 204) {
      // Revert on error
      lastData.is_playing = !lastData.is_playing;
      updatePlayPauseIcon();
      updateBadge();
    }
  } catch { /* revert handled above */ }

  // Sync after short delay
  setTimeout(pollCurrentlyPlaying, 300);
}

async function nextTrack() {
  await spotifyApi('POST', '/next');
  setTimeout(pollCurrentlyPlaying, 400);
}

async function prevTrack() {
  await spotifyApi('POST', '/previous');
  setTimeout(pollCurrentlyPlaying, 400);
}

// ─── UI Updates ─────────────────────────────────────────────────────────────────

function showConnect() {
  els.connect.style.display = '';
  els.player.style.display = 'none';
}

function showPlayer() {
  els.connect.style.display = 'none';
  els.player.style.display = '';
}

function updateWidget(data) {
  if (!data || !data.item) {
    // Nothing playing
    els.badge.textContent = 'OFFLINE';
    els.badge.className = 'spotify-badge offline';
    els.track.textContent = '--';
    els.artist.textContent = '--';
    els.art.src = 'assets/default-art.jpg';
    els.progressFill.style.width = '0%';
    els.timeNow.textContent = '0:00';
    els.timeEnd.textContent = '0:00';
    els.iconPlay.style.display = '';
    els.iconPause.style.display = 'none';
    cancelAnimationFrame(progressRAF);
    progressRAF = null;
    return;
  }

  // Album art — use 300px image (index 1), fallback to first available
  const images = data.item.album?.images || [];
  const artUrl = images[1]?.url || images[0]?.url || '';
  if (els.art.src !== artUrl) {
    els.art.src = artUrl;
  }

  // Track & artist
  els.track.textContent = data.item.name || '--';
  els.artist.textContent = (data.item.artists || []).map(a => a.name).join(', ') || '--';

  // Badge
  updateBadge();

  // Play/pause icon
  updatePlayPauseIcon();

  // Duration
  const durationMs = data.item.duration_ms || 0;
  els.timeEnd.textContent = formatTime(durationMs);

  // Start progress animation
  if (data.is_playing) {
    startProgressAnimation(data.progress_ms || 0, durationMs);
  } else {
    cancelAnimationFrame(progressRAF);
    progressRAF = null;
    const progressMs = data.progress_ms || 0;
    els.progressFill.style.width = durationMs ? `${(progressMs / durationMs) * 100}%` : '0%';
    els.timeNow.textContent = formatTime(progressMs);
  }
}

function updateBadge() {
  if (!lastData) return;
  if (lastData.is_playing) {
    els.badge.textContent = 'PLAYING';
    els.badge.className = 'spotify-badge playing';
  } else {
    els.badge.textContent = 'PAUSED';
    els.badge.className = 'spotify-badge paused';
  }
}

function updatePlayPauseIcon() {
  if (!lastData) return;
  els.iconPlay.style.display = lastData.is_playing ? 'none' : '';
  els.iconPause.style.display = lastData.is_playing ? '' : 'none';
}

function startProgressAnimation(startProgressMs, durationMs) {
  cancelAnimationFrame(progressRAF);
  if (!durationMs) return;

  const pollTime = lastPollTime;

  function tick() {
    const elapsed = Date.now() - pollTime;
    const currentMs = Math.min(startProgressMs + elapsed, durationMs);
    const pct = (currentMs / durationMs) * 100;

    els.progressFill.style.width = `${pct}%`;
    els.timeNow.textContent = formatTime(currentMs);

    if (currentMs < durationMs && lastData?.is_playing) {
      progressRAF = requestAnimationFrame(tick);
    }
  }

  progressRAF = requestAnimationFrame(tick);
}

function formatTime(ms) {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

// ─── Init / Pause / Resume ─────────────────────────────────────────────────────

export async function initSpotify() {
  cacheElements();

  // Wire up buttons
  els.connectBtn.addEventListener('click', connectSpotify);
  els.playBtn.addEventListener('click', togglePlay);
  els.prevBtn.addEventListener('click', prevTrack);
  els.nextBtn.addEventListener('click', nextTrack);
  els.disconnectBtn.addEventListener('click', disconnectSpotify);

  // Check for existing tokens
  const tokens = await loadTokens();
  if (tokens?.spotify_access_token) {
    authenticated = true;
    showPlayer();
    startPolling();
  } else {
    showConnect();
  }
}

export function pauseSpotify() {
  stopPolling();
}

export function resumeSpotify() {
  if (!authenticated) return;
  startPolling();
}
