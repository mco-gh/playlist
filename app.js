// Playlist: pick N, get a playlist of every song you've played N times or more.
// Everything happens in this browser; see store.js for what is kept and where.

import { KEYS, read, write, saveHistory, loadHistory, clearHistory, forgetEverything } from './store.js';
import { readFiles, tally, countAtLeast } from './history.js';
import { sampleHistory } from './demo.js';
import * as spotify from './spotify.js';
import { burst } from './confetti.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString();
const COLORS = ['#ff3d8b', '#ff8a3d', '#ffd23f', '#17c3b2', '#3d9bff', '#7b5cff'];
const FIRST_ROWS = 200;

const settings = { n: 10, full: true, merge: true, ...read(KEYS.settings, {}) };
const saveSettings = () => write(KEYS.settings, settings);

let history = null;   // { tracks, meta } as read from the files (or the sample)
let songs = [];       // tallied, most played first
let sumMs = [];       // sumMs[k] = listening time of the top k songs
let sumPlays = [];
let maxPlays = 1;
let shown = FIRST_ROWS;

// ───────── The N scale: the slider is stretched so small numbers get more room ─────────
const CURVE = 2.5;
const nFromT = (t) => Math.round(1 + (maxPlays - 1) * t ** CURVE);
const tFromN = (n) => (maxPlays <= 1 ? 0 : ((n - 1) / (maxPlays - 1)) ** (1 / CURVE));
const clampN = (n) => Math.min(maxPlays, Math.max(1, Math.round(Number(n)) || 1));
const chosen = () => countAtLeast(songs, settings.n);

// ───────── Screens ─────────
function showStart() {
  $('start').hidden = false;
  $('work').hidden = true;
  $('read-status').hidden = true;
  $('drop').classList.remove('busy');
}

function useHistory(h, { fresh = false } = {}) {
  history = h;
  retally();
  if (fresh) settings.n = defaultN();
  settings.n = clampN(settings.n);
  saveSettings();
  $('start').hidden = true;
  $('work').hidden = false;
  $('demo-banner').hidden = !h.meta.demo;
  $('copy').hidden = $('copy-help').hidden = Boolean(h.meta.demo);
  $('st-plays').textContent = fmt(h.meta.plays);
  $('st-hours').textContent = fmt(h.meta.ms / 3_600_000);
  $('st-since').textContent = h.meta.from ? h.meta.from.slice(0, 4) : '–';
  renderAll();
}

function retally() {
  songs = tally(history.tracks, settings);
  maxPlays = songs[0]?.plays ?? 1;
  sumMs = [0];
  sumPlays = [0];
  for (const s of songs) {
    sumMs.push(sumMs.at(-1) + s.ms);
    sumPlays.push(sumPlays.at(-1) + s.plays);
  }
}

// A friendly starting point: the largest N that still gives about 100 songs.
function defaultN() {
  if (songs.length <= 100) return Math.min(2, maxPlays);
  return Math.max(2, songs[99].plays);
}

// ───────── Rendering ─────────
function renderAll() {
  $('st-songs').textContent = fmt(songs.length);
  $('max-label').textContent = `${fmt(maxPlays)} plays`;
  $('n').max = maxPlays;
  drawChart();
  renderN({ fromSlider: false });
}

function drawChart() {
  const W = 600, H = 120, STEPS = 150;
  const top = Math.log1p(songs.length) || 1;
  let d = `M0 ${H}`;
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const y = H - (H - 6) * (Math.log1p(countAtLeast(songs, nFromT(t))) / top);
    d += ` L${(t * W).toFixed(1)} ${y.toFixed(1)}`;
  }
  d += ` L${W} ${H} Z`;
  $('area-all').setAttribute('d', d);
  $('area-on').setAttribute('d', d);
}

function renderN({ fromSlider = false, pop = false } = {}) {
  const n = settings.n;
  const input = $('n');
  if (document.activeElement !== input || fromSlider) input.value = n;
  if (pop) { input.classList.remove('pop'); void input.offsetWidth; input.classList.add('pop'); }
  const t = tFromN(n);
  if (!fromSlider) $('slider').value = Math.round(t * 1000);
  $('chosen-rect').setAttribute('x', (t * 600).toFixed(1));

  const k = chosen();
  $('res-count').textContent = fmt(k);
  $('res-word').textContent = k === 1 ? 'song' : 'songs';
  const hours = sumMs[k] / 3_600_000;
  const share = sumPlays.at(-1) ? Math.round((sumPlays[k] / sumPlays.at(-1)) * 100) : 0;
  $('res-sub').textContent = k
    ? `${hours >= 10 ? fmt(hours) : hours.toFixed(1)} hours of your listening · ${share}% of all your plays`
    : '';
  $('make').disabled = k === 0;
  $('copy').disabled = k === 0;
  shown = FIRST_ROWS;
  renderList();
}

function renderList() {
  const k = chosen();
  const list = $('songs');
  const rows = [];
  const upTo = Math.min(k, shown);
  for (let i = 0; i < upTo; i++) rows.push(row(songs[i], i));
  list.replaceChildren(...rows);
  $('empty').hidden = k > 0;
  $('list-note').textContent = k ? 'most played first' : '';
  const more = $('more');
  more.hidden = k <= upTo;
  more.textContent = `Show all ${fmt(k)} songs`;
}

function row(song, i) {
  const li = document.createElement('li');
  li.className = 'song';
  li.style.setProperty('--hue', (330 + i * 11) % 360);
  li.style.setProperty('--w', `${Math.max(3, (song.plays / maxPlays) * 100)}%`);
  const rank = document.createElement('span');
  rank.className = 'rank';
  rank.textContent = i + 1;
  const text = document.createElement('span');
  text.className = 'song-text';
  const name = document.createElement('span');
  name.className = 'song-name';
  name.textContent = song.name;
  const artist = document.createElement('span');
  artist.className = 'song-artist';
  artist.textContent = song.album ? `${song.artist} · ${song.album}` : song.artist;
  text.append(name, artist);
  const plays = document.createElement('span');
  plays.className = 'plays';
  plays.innerHTML = `${fmt(song.plays)} <small>×</small>`;
  li.append(rank, text, plays);
  return li;
}

function setN(n, opts) {
  const next = clampN(n);
  const changed = next !== settings.n;
  settings.n = next;
  saveSettings();
  renderN({ ...opts, pop: changed && opts?.pop });
}

$('slider').addEventListener('input', (e) => setN(nFromT(e.target.value / 1000), { fromSlider: true }));
$('n').addEventListener('input', (e) => { if (e.target.value !== '') setN(e.target.value); });
$('n').addEventListener('blur', (e) => { e.target.value = settings.n; });
$('n').addEventListener('focus', (e) => e.target.select());
$('n-down').addEventListener('click', () => setN(settings.n - 1, { pop: true }));
$('n-up').addEventListener('click', () => setN(settings.n + 1, { pop: true }));
$('more').addEventListener('click', () => { shown = Infinity; renderList(); });

// ───────── Loading history files ─────────
async function load(files) {
  if (!files.length) return;
  const status = $('read-status');
  const error = $('read-error');
  error.hidden = true;
  status.hidden = false;
  status.textContent = 'Opening…';
  $('drop').classList.add('busy');
  try {
    const h = await readFiles(files, (name) => { status.textContent = `Counting plays in ${name}…`; });
    await saveHistory(h);
    useHistory(h, { fresh: true });
    const rect = $('n').getBoundingClientRect();
    burst(rect.left + rect.width / 2, rect.top + rect.height / 2, COLORS);
  } catch (err) {
    error.textContent = err.message || 'Something went wrong reading those files.';
    error.hidden = false;
  } finally {
    status.hidden = true;
    $('drop').classList.remove('busy');
    $('file-input').value = '';
  }
}

// Folders can be dropped too: walk them for their files.
async function filesFromDrop(dt) {
  const entries = [...(dt.items ?? [])].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((e) => e.isDirectory)) return [...dt.files];
  const out = [];
  async function walk(entry) {
    if (entry.isFile) {
      out.push(await new Promise((res, rej) => entry.file(res, rej)));
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const child of batch) await walk(child);
      }
    }
  }
  for (const entry of entries) await walk(entry);
  return out;
}

$('file-input').addEventListener('change', (e) => load([...e.target.files]));
addEventListener('dragover', (e) => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', async (e) => {
  e.preventDefault();
  $('drop').classList.remove('over');
  const files = await filesFromDrop(e.dataTransfer);
  if (!$('start').hidden) load(files);
  else if (files.length && confirm('Replace the history you have loaded with these files?')) { showStart(); load(files); }
});

$('try-sample').addEventListener('click', () => useHistory(sampleHistory(), { fresh: true }));
$('leave-demo').addEventListener('click', async () => {
  const saved = await loadHistory();
  if (saved) useHistory(saved); else showStart();
});

// ───────── Toast ─────────
let toastTimer = 0;
function toast(message, ms = 5000) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// ───────── Copy song links (no sign-in needed) ─────────
$('copy').addEventListener('click', async () => {
  const k = chosen();
  const links = songs.slice(0, k).map((s) => `https://open.spotify.com/track/${s.uri.split(':').pop()}`).join('\n');
  try {
    await navigator.clipboard.writeText(links);
    toast(`Copied ${fmt(k)} song links. In Spotify’s desktop app, open a playlist and paste.`);
  } catch {
    toast('Couldn’t reach the clipboard. Check this page’s permissions and try again.');
  }
});

// ───────── Make the playlist ─────────
const dialog = $('make-dialog');
const step = (name) => {
  dialog.dataset.step = name;
  $('make-cancel').textContent = name === 'done' || name === 'demo' ? 'Close' : 'Cancel';
};
const RESUME = 'playlist:resume';

async function openMake() {
  $('connect-error').hidden = true;
  $('make-error').hidden = true;
  if (history.meta.demo) {
    step('demo');
  } else if (!spotify.hasSession()) {
    $('redirect-uri').textContent = spotify.redirectUri();
    $('client-id').value = read(KEYS.clientId, '');
    if (spotify.isLocalhostName()) {
      const link = $('loopback-link');
      link.href = location.href.replace('//localhost', '//127.0.0.1');
      $('localhost-note').hidden = false;
    }
    step('connect');
  } else {
    fillForm();
    step('form');
  }
  if (!dialog.open) dialog.showModal();
}

function fillForm() {
  const n = settings.n;
  const k = chosen();
  const capped = Math.min(k, spotify.MAX_PLAYLIST);
  $('pl-name').value = `Played ${n}+ times`;
  $('pl-desc').value = `Every song I’ve played ${n} or more times. Made with mco.dev/playlist`;
  $('pl-summary').textContent = k > capped
    ? `Spotify playlists hold at most ${fmt(capped)} songs, so this will add your ${fmt(capped)} most-played of the ${fmt(k)}.`
    : `${fmt(k)} ${k === 1 ? 'song' : 'songs'}, most played first.`;
  $('account').textContent = 'Connected to Spotify ✓';
  spotify.me().then((name) => { if (name) $('account').textContent = `Connected to Spotify as ${name} ✓`; });
}

$('make').addEventListener('click', openMake);
$('make-cancel').addEventListener('click', () => dialog.close());

$('copy-redirect').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText(spotify.redirectUri()); e.target.textContent = 'Copied ✓'; } catch {}
  setTimeout(() => { e.target.textContent = 'Copy'; }, 1800);
});

$('connect-go').addEventListener('click', async () => {
  const id = $('client-id').value.trim();
  const error = $('connect-error');
  if (!/^[0-9a-f]{32}$/i.test(id)) {
    error.textContent = 'A Client ID is 32 letters and numbers. Copy it from your app’s page on the Spotify dashboard (not the Client secret).';
    error.hidden = false;
    return;
  }
  write(KEYS.clientId, id);
  sessionStorage.setItem(RESUME, '1');
  await spotify.signIn(id);
});

$('make-go').addEventListener('click', async () => {
  const error = $('make-error');
  error.hidden = true;
  const uris = songs.slice(0, Math.min(chosen(), spotify.MAX_PLAYLIST)).map((s) => s.uri);
  const name = $('pl-name').value.trim() || `Played ${settings.n}+ times`;
  step('working');
  $('work-progress').value = 0;
  $('work-label').textContent = 'Creating your playlist…';
  try {
    const made = await spotify.createPlaylist(
      { name, description: $('pl-desc').value.trim(), isPublic: !$('pl-private').checked, uris },
      (added, total) => {
        $('work-progress').value = added / total;
        $('work-label').textContent = `Adding songs… ${fmt(added)} of ${fmt(total)}`;
      },
    );
    $('done-title').textContent = `“${name}” is in your Spotify!`;
    $('done-sub').textContent = `${fmt(uris.length)} ${uris.length === 1 ? 'song' : 'songs'} you’ve played ${settings.n} or more times.`;
    $('open-playlist').href = made.url;
    step('done');
    burst(innerWidth / 2, innerHeight / 3, COLORS);
  } catch (err) {
    if (err instanceof spotify.AuthError) { openMake(); $('connect-error').textContent = err.message; $('connect-error').hidden = false; syncSpotify(); return; }
    error.textContent = err.partial
      ? `Spotify stopped part-way: ${err.message}. The playlist exists with the first ${fmt(err.partial.added)} songs; delete it in Spotify before trying again.`
      : `Spotify wouldn’t create the playlist: ${err.message}`;
    error.hidden = false;
    step('form');
  }
});

// ───────── Settings ─────────
function syncSpotify() {
  const on = spotify.hasSession();
  $('spotify-state').textContent = on
    ? 'Connected. Your Client ID and sign-in are kept in this browser only.'
    : 'Not connected. You’ll be walked through it when you make your first playlist.';
  $('disconnect').hidden = !on;
}

$('settings-btn').addEventListener('click', () => {
  $('opt-full').checked = settings.full;
  $('opt-merge').checked = settings.merge;
  syncSpotify();
  const real = history && !history.meta.demo;
  $('data-state').textContent = real
    ? `A tally of ${fmt(history.meta.plays)} plays from ${history.meta.files} ${history.meta.files === 1 ? 'file' : 'files'} is saved in this browser. The files themselves were never uploaded or kept.`
    : 'No listening history is saved in this browser.';
  $('replace-history').hidden = !history;
  $('settings').showModal();
});

for (const key of ['full', 'merge']) {
  $(`opt-${key}`).addEventListener('change', (e) => {
    settings[key] = e.target.checked;
    saveSettings();
    if (!history) return;
    retally();
    settings.n = clampN(settings.n);
    renderAll();
  });
}

$('disconnect').addEventListener('click', () => { spotify.signOut(); syncSpotify(); });
$('replace-history').addEventListener('click', () => { $('settings').close(); history = null; showStart(); scrollTo({ top: 0 }); });
$('forget').addEventListener('click', async () => {
  if (!confirm('Erase your history tally, Client ID and Spotify sign-in from this browser?')) return;
  await forgetEverything();
  history = null;
  Object.assign(settings, { n: 10, full: true, merge: true });
  $('settings').close();
  showStart();
  toast('All gone. Nothing of yours is stored in this browser now.');
});

// ───────── Appearance ─────────
const schemeMeta = document.querySelector('meta[name="color-scheme"]');
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function syncScheme() {
  const value = ['light', 'dark'].includes(schemeMeta.content) ? schemeMeta.content : 'light dark';
  for (const input of document.querySelectorAll('input[name="scheme"]')) input.checked = input.value === value;
  $('scheme-system').textContent = `System (${darkQuery.matches ? 'dark' : 'light'})`;
}
$('scheme').addEventListener('change', (e) => { schemeMeta.content = e.target.value; write(KEYS.scheme, e.target.value); syncScheme(); });
darkQuery.addEventListener('change', syncScheme);
syncScheme();

// ───────── Install ─────────
// iPhone and iPad: Safari has no install API, so show how to install by hand instead.
{
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches) {
    $('install-tip').hidden = false;
    $('install-field').hidden = false;
  }
}
let installEvent = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $('install').hidden = false; $('install-field').hidden = false; });
$('install').addEventListener('click', async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
  $('install-field').hidden = true;
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// ───────── Boot ─────────
const signedIn = await spotify.completeSignIn();
const saved = await loadHistory();
// ?demo opens straight into the sample data.
if (new URLSearchParams(location.search).has('demo')) useHistory(sampleHistory(), { fresh: true });
else if (saved?.tracks?.length) useHistory(saved);
else showStart();

const resume = sessionStorage.getItem(RESUME);
sessionStorage.removeItem(RESUME);
if (signedIn === 'signed-in') {
  if (history && resume) openMake(); else toast('Connected to Spotify ✓');
} else if (signedIn === 'denied') {
  toast('No problem, Spotify wasn’t connected.');
} else if (signedIn instanceof Error) {
  toast(`Spotify sign-in didn’t work: ${signedIn.message}`, 9000);
}
