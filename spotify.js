// Spotify: sign-in (Authorization Code with PKCE, so no secret is ever needed and each
// person uses their own Client ID) and the two Web API calls this app makes: create a
// playlist, and add songs to it. The only permission asked for is "manage playlists".

import { KEYS, read, write } from './store.js';

const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'playlist-modify-private playlist-modify-public';

/** The page's own address, which must be registered as the app's Redirect URI. */
export function redirectUri() {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.pathname = url.pathname.replace(/index\.html$/, '');
  return url.href;
}

export const isLocalhostName = () => location.hostname === 'localhost';

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function randomString(n = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function hasSession() {
  const a = read(KEYS.auth);
  return Boolean(a?.refresh || (a?.access && a.expires > Date.now()));
}

export async function signIn(clientId) {
  const verifier = randomString(64);
  const state = randomString(16);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  write(KEYS.pkce, { verifier, state, clientId, redirect: redirectUri() });
  const url = new URL(`${ACCOUNTS}/authorize`);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, scope: SCOPES,
    code_challenge_method: 'S256', code_challenge: challenge,
    redirect_uri: redirectUri(), state,
  });
  location.assign(url.href);
}

export function signOut() {
  write(KEYS.auth, null);
}

async function tokenRequest(params) {
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error_description || body.error || `Spotify sign-in failed (${res.status})`);
  return body;
}

function saveTokens(t, clientId, previous = {}) {
  const auth = {
    clientId,
    access: t.access_token,
    refresh: t.refresh_token || previous.refresh,
    expires: Date.now() + (t.expires_in ?? 3600) * 1000,
  };
  write(KEYS.auth, auth);
  return auth;
}

/**
 * Finish signing in if Spotify just sent us back here with ?code=.
 * Returns 'signed-in', 'denied', an Error, or null when there was nothing to do.
 */
export async function completeSignIn() {
  const params = new URLSearchParams(location.search);
  if (!params.has('code') && !params.has('error')) return null;
  const pending = read(KEYS.pkce);
  history.replaceState(null, '', redirectUri() + location.hash);
  write(KEYS.pkce, null);
  if (params.has('error')) return params.get('error') === 'access_denied' ? 'denied' : new Error(params.get('error'));
  if (!pending || pending.state !== params.get('state')) return new Error('That sign-in link had expired. Please connect again.');
  try {
    const t = await tokenRequest({
      grant_type: 'authorization_code', code: params.get('code'),
      redirect_uri: pending.redirect, client_id: pending.clientId, code_verifier: pending.verifier,
    });
    saveTokens(t, pending.clientId);
    return 'signed-in';
  } catch (err) {
    return err;
  }
}

export class AuthError extends Error {}
export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

let refreshing = null;
async function accessToken({ force = false } = {}) {
  const auth = read(KEYS.auth);
  if (!auth) throw new AuthError('Not connected to Spotify.');
  if (!force && auth.access && auth.expires - Date.now() > 60_000) return auth.access;
  if (!auth.refresh) { signOut(); throw new AuthError('Your Spotify session ended. Please connect again.'); }
  refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: auth.refresh, client_id: auth.clientId })
    .then((t) => saveTokens(t, auth.clientId, auth).access)
    .catch((err) => { signOut(); throw new AuthError(`Your Spotify session ended (${err.message}). Please connect again.`); })
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function api(path, { method = 'GET', body, tries = 3 } = {}) {
  const token = await accessToken();
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && tries > 1) {
    await accessToken({ force: true });
    return api(path, { method, body, tries: 1 });
  }
  if ((res.status === 429 || res.status >= 500) && tries > 1) {
    const wait = Math.min(15, Number(res.headers.get('Retry-After')) || 2);
    await new Promise((r) => setTimeout(r, wait * 1000));
    return api(path, { method, body, tries: tries - 1 });
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) {
    let msg = data?.error?.message || data?.error_description || `Spotify said ${res.status}`;
    if (res.status === 403) msg += '. Spotify only lets a developer app be used by people listed under its “User Management”, and the app’s owner needs Spotify Premium.';
    throw new ApiError(msg, res.status);
  }
  return data;
}

/** Who's signed in (just the display name, to show on screen). */
export const me = () => api('/me').then((u) => u?.display_name || u?.id || '').catch(() => '');

/** Spotify's own ceiling on the length of a playlist. */
export const MAX_PLAYLIST = 10_000;

/**
 * Create a playlist and fill it, 100 songs at a time.
 * onProgress(added, total) is called after each batch. Returns { id, url }.
 */
export async function createPlaylist({ name, description, isPublic, uris }, onProgress = () => {}) {
  const playlist = await api('/me/playlists', { method: 'POST', body: { name, description, public: isPublic } });
  const result = { id: playlist.id, url: playlist.external_urls?.spotify ?? `https://open.spotify.com/playlist/${playlist.id}` };
  for (let i = 0; i < uris.length; i += 100) {
    try {
      await api(`/playlists/${playlist.id}/items`, { method: 'POST', body: { uris: uris.slice(i, i + 100) } });
    } catch (err) {
      err.partial = { ...result, added: i };
      throw err;
    }
    onProgress(Math.min(i + 100, uris.length), uris.length);
  }
  return result;
}
