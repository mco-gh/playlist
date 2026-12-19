// Playlist: pick N, get a playlist of every song you've played N times or more
// (or the songs from every album or artist you've played that often).
// Everything happens in this browser; see store.js for what is kept and where.

import { KEYS, read, write, saveHistory, loadHistory, clearHistory, forgetEverything } from './store.js';
import { readFiles, tally, tallyGroups, keyOf, countAtLeast } from './history.js';
import { sampleHistory } from './demo.js';
import * as spotify from './spotify.js';
import { burst } from './confetti.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString();
const COLORS = ['#ff3d8b', '#ff8a3d', '#ffd23f', '#17c3b2', '#3d9bff', '#7b5cff'];
const FIRST_ROWS = 200;

// What gets counted: the words each mode uses, and roughly how many entries to start with.
const MODES = {
  song: {
    one: 'song', many: 'songs', start: 100,
    label: 'Songs I’ve played at least', heading: 'The playlist',
    title: (n) => `Played ${n}+ times`,
    about: (n) => `Every song I’ve played ${n} or more times`,
    done: (n) => `you’ve played ${n} or more times`,
  },
  album: {
    one: 'album', many: 'albums', start: 25,
    label: 'Albums I’ve played songs from at least', heading: 'The albums',
    title: (n) => `Albums played ${n}+ times`,
    about: (n) => `Songs from every album I’ve played ${n} or more times`,
    done: (n) => `from albums you’ve played ${n} or more times`,
  },
  artist: {
    one: 'artist', many: 'artists', start: 25,
    label: 'Artists I’ve played at least', heading: 'The artists',
    title: (n) => `Artists played ${n}+ times`,
    about: (n) => `Songs by every artist I’ve played ${n} or more times`,
    done: (n) => `by artists you’ve played ${n} or more times`,
  },
};

// Each mode keeps its own N, because artists rack up far more plays than songs do.
// null means "not picked yet": the mode starts at defaultN().
const DEFAULTS = () => ({ mode: 'song', ns: { song: 10, album: null, artist: null }, full: true, merge: true });
const settings = DEFAULTS();
{
  const { n, ns, ...rest } = read(KEYS.settings, {}); // n: from before there were modes
  Object.assign(settings, rest);
  Object.assign(settings.ns, n && { song: n }, ns);
  if (!Object.hasOwn(MODES, settings.mode)) settings.mode = 'song';
}
const mode = () => MODES[settings.mode];
const currentN = () => settings.ns[settings.mode];
const count = (k, { one, many } = MODES.song) => `${fmt(k)} ${k === 1 ? one : many}`;
const saveSettings = () => write(KEYS.settings, settings);

let history = null;   // { tracks, meta } as read from the files (or the sample)
let entries = [];     // the songs, albums or artists, tallied, most played first
let queue = [];       // every song in playlist order: entry by entry, most played first
let queueEnd = [];    // queueEnd[k] = how many songs the top k entries put in the playlist
let sumMs = [];       // sumMs[k] = listening time of the top k entries
let sumPlays = [];
let allPlays = 0;     // every counted play, including ones with no album or artist name
let maxPlays = 1;
let shown = FIRST_ROWS;

// ───────── The N scale: the slider is stretched so small numbers get more room ─────────
const CURVE = 2.5;
const nFromT = (t) => Math.round(1 + (maxPlays - 1) * t ** CURVE);
const tFromN = (n) => (maxPlays <= 1 ? 0 : ((n - 1) / (maxPlays - 1)) ** (1 / CURVE));
const clampN = (n) => Math.min(maxPlays, Math.max(1, Math.round(Number(n)) || 1));
const chosen = () => countAtLeast(entries, currentN());
const chosenSongs = () => queue.slice(0, queueEnd[chosen()]);

// ───────── Screens ─────────
function showStart() {
  $('start').hidden = false;
  $('work').hidden = true;
  $('read-status').hidden = true;
  $('drop').classList.remove('busy');
}

function useHistory(h, { fresh = false } = {}) {
  history = h;
  if (fresh) settings.ns = { song: null, album: null, artist: null };
  retally();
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
  const bySong = settings.mode === 'song';
  entries = bySong ? tally(history.tracks, settings) : tallyGroups(history.tracks, settings.mode, settings);
  maxPlays = entries[0]?.plays ?? 1;
  allPlays = 0;
  for (const t of history.tracks) allPlays += settings.full ? t.full : t.all;
  sumMs = [0];
  sumPlays = [0];
  queue = bySong ? entries : [];
  queueEnd = [0];
  const queued = new Set();
  entries.forEach((e, i) => {
    sumMs.push(sumMs.at(-1) + e.ms);
    sumPlays.push(sumPlays.at(-1) + e.plays);
    if (bySong) { queueEnd.push(i + 1); return; }
    for (const s of e.songs) {
      // A song on two chosen albums goes in once, when versions count as one song.
      const key = settings.merge ? keyOf(s) : s.uri;
      if (queued.has(key)) continue;
      queued.add(key);
      queue.push(s);
    }
    queueEnd.push(queue.length);
  });
  settings.ns[settings.mode] = clampN(currentN() ?? defaultN());
  saveSettings();
}

// A friendly starting point: the largest N that still gives about 100 songs (or 25 albums or artists).
function defaultN() {
  const { start } = mode();
  if (entries.length <= start) return Math.min(2, maxPlays);
  return Math.max(2, entries[start - 1].plays);
}

// ───────── Rendering ─────────
function renderAll() {
  const { many, label, heading } = mode();
  for (const input of document.querySelectorAll('input[name="mode"]')) input.checked = input.value === settings.mode;
  $('st-songs').textContent = fmt(entries.length);
  $('st-songs-label').textContent = `different ${many}`;
  $('picker-label').textContent = label;
  $('list-h').textContent = heading;
  $('empty').textContent = `No ${many} played that often. Try a smaller number.`;
  $('max-label').textContent = `${fmt(maxPlays)} plays`;
  $('n').max = maxPlays;
  drawChart();
  renderN({ fromSlider: false });
}

function drawChart() {
  const W = 600, H = 120, STEPS = 150;
  const top = Math.log1p(entries.length) || 1;
  let d = `M0 ${H}`;
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const y = H - (H - 6) * (Math.log1p(countAtLeast(entries, nFromT(t))) / top);
    d += ` L${(t * W).toFixed(1)} ${y.toFixed(1)}`;
  }
  d += ` L${W} ${H} Z`;
  $('area-all').setAttribute('d', d);
  $('area-on').setAttribute('d', d);
}

// Size the big number's box to what's in it.
const fitN = () => $('n').style.setProperty('--digits', Math.max(1, $('n').value.length));

function renderN({ fromSlider = false, pop = false } = {}) {
  const n = currentN();
  const input = $('n');
  if (document.activeElement !== input || fromSlider) input.value = n;
  fitN();
  if (pop) { input.classList.remove('pop'); void input.offsetWidth; input.classList.add('pop'); }
  const t = tFromN(n);
  if (!fromSlider) $('slider').value = Math.round(t * 1000);
  $('chosen-rect').setAttribute('x', (t * 600).toFixed(1));

  const k = chosen();
  $('res-count').textContent = fmt(k);
  $('res-word').textContent = k === 1 ? mode().one : mode().many;
  const hours = sumMs[k] / 3_600_000;
  const share = allPlays ? Math.round((sumPlays[k] / allPlays) * 100) : 0;
  const adds = settings.mode === 'song' ? '' : `${count(queueEnd[k])} for the playlist · `;
  $('res-sub').textContent = k
    ? `${adds}${hours >= 10 ? fmt(hours) : hours.toFixed(1)} hours of your listening · ${share}% of all your plays`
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
  for (let i = 0; i < upTo; i++) rows.push(row(entries[i], i));
  list.replaceChildren(...rows);
  $('empty').hidden = k > 0;
  $('list-note').textContent = k ? 'most played first' : '';
  const more = $('more');
  more.hidden = k <= upTo;
  more.textContent = `Show all ${count(k, mode())}`;
}

function detail(entry) {
  if (settings.mode === 'album') return `${entry.artist} · ${count(entry.songs.length)}`;
  if (settings.mode === 'artist') return `${count(entry.songs.length)} · top song “${entry.songs[0].name}”`;
  return entry.album ? `${entry.artist} · ${entry.album}` : entry.artist;
}

function row(entry, i) {
  const li = document.createElement('li');
  li.className = 'song';
  li.style.setProperty('--hue', (330 + i * 11) % 360);
  li.style.setProperty('--w', `${Math.max(3, (entry.plays / maxPlays) * 100)}%`);
  const rank = document.createElement('span');
  rank.className = 'rank';
  rank.textContent = i + 1;
  const text = document.createElement('span');
  text.className = 'song-text';
  const name = document.createElement('span');
  name.className = 'song-name';
  name.textContent = entry.name;
  const sub = document.createElement('span');
  sub.className = 'song-artist';
  sub.textContent = detail(entry);
  text.append(name, sub);
  const plays = document.createElement('span');
  plays.className = 'plays';
  plays.innerHTML = `${fmt(entry.plays)} <small>${entry.plays === 1 ? 'play' : 'plays'}</small>`;
  li.append(rank, text, plays);
  return li;
}

function setN(n, opts) {
  const next = clampN(n);
  const changed = next !== currentN();
  settings.ns[settings.mode] = next;
  saveSettings();
  renderN({ ...opts, pop: changed && opts?.pop });
}

$('slider').addEventListener('input', (e) => setN(nFromT(e.target.value / 1000), { fromSlider: true }));
$('n').addEventListener('input', (e) => { fitN(); if (e.target.value !== '') setN(e.target.value); });
$('n').addEventListener('blur', (e) => { e.target.value = currentN(); fitN(); });
$('n').addEventListener('focus', (e) => e.target.select());
$('n-down').addEventListener('click', () => setN(currentN() - 1, { pop: true }));
$('n-up').addEventListener('click', () => setN(currentN() + 1, { pop: true }));
$('more').addEventListener('click', () => { shown = Infinity; renderList(); });
$('mode').addEventListener('change', (e) => { settings.mode = e.target.value; retally(); renderAll(); });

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
  const songs = chosenSongs();
  const links = songs.map((s) => `https://open.spotify.com/track/${s.uri.split(':').pop()}`).join('\n');
  try {
    await navigator.clipboard.writeText(links);
    toast(`Copied ${fmt(songs.length)} song ${songs.length === 1 ? 'link' : 'links'}. In Spotify’s desktop app, open a playlist and paste.`);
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
  const n = currentN();
  const k = queueEnd[chosen()];
  const order = settings.mode === 'song' ? 'most played first' : `most-played ${mode().one} first`;
  const capped = Math.min(k, spotify.MAX_PLAYLIST);
  $('pl-name').value = mode().title(n);
  $('pl-desc').value = `${mode().about(n)}. Made with mco.dev/playlist`;
  $('pl-summary').textContent = k > capped
    ? `Spotify playlists hold at most ${fmt(capped)} songs, so this will add the first ${fmt(capped)} of the ${fmt(k)}, ${order}.`
    : `${count(k)}, ${order}.`;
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
  const uris = chosenSongs().slice(0, spotify.MAX_PLAYLIST).map((s) => s.uri);
  const name = $('pl-name').value.trim() || mode().title(currentN());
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
    $('done-sub').textContent = `${count(uris.length)} ${mode().done(currentN())}.`;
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
    renderAll();
  });
}

$('disconnect').addEventListener('click', () => { spotify.signOut(); syncSpotify(); });
$('replace-history').addEventListener('click', () => { $('settings').close(); history = null; showStart(); scrollTo({ top: 0 }); });
$('forget').addEventListener('click', async () => {
  if (!confirm('Erase your history tally, Client ID and Spotify sign-in from this browser?')) return;
  await forgetEverything();
  history = null;
  Object.assign(settings, DEFAULTS());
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
