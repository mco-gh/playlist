// Playlist: pick N, get a playlist of every song you've played N times or more
// (or the songs from every album or artist you've played that often).
// Everything happens in this browser; see store.js for what is kept and where.

import { KEYS, read, write, saveHistory, loadHistory, clearHistory, forgetEverything } from './store.js';
import { readFiles, tally, tallyGroups, keyOf, countAtLeast, UNKNOWN_ARTIST, UNKNOWN_SONG } from './history.js';
import { sampleHistory } from './demo.js';
import * as spotify from './spotify.js';
import { burst } from './confetti.js';
import { languagePicker, num, startLanguage, t, tn } from './i18n.js';

startLanguage('playlist:lang');

const $ = (id) => document.getElementById(id);
const fmt = (n) => num(Math.round(n));
const COLORS = ['#ff3d8b', '#ff8a3d', '#ffd23f', '#17c3b2', '#3d9bff', '#7b5cff'];
const FIRST_ROWS = 200;

// What gets counted, and roughly how many entries to start with. The words each one uses are
// in languages/, as mode.song.label and so on.
const MODES = { song: { start: 100 }, album: { start: 25 }, artist: { start: 25 } };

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
const modeText = (part, vars) => t(`mode.${settings.mode}.${part}`, vars);
const modeCount = (part, n, vars) => tn(`mode.${settings.mode}.${part}`, n, vars);
// Songs Spotify didn't name are stored under their English stand-ins.
const shownName = (name) => (name === UNKNOWN_SONG ? t('unknown.song') : name === UNKNOWN_ARTIST ? t('unknown.artist') : name);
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
  for (const input of document.querySelectorAll('input[name="mode"]')) input.checked = input.value === settings.mode;
  $('st-songs').textContent = fmt(entries.length);
  $('st-songs-label').textContent = modeText('different');
  $('picker-label').textContent = modeText('label');
  $('list-h').textContent = modeText('heading');
  $('empty').textContent = modeText('empty');
  $('max-label').textContent = t('scale.max', { n: fmt(maxPlays) });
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
  const at = tFromN(n);
  if (!fromSlider) $('slider').value = Math.round(at * 1000);
  $('chosen-rect').setAttribute('x', (at * 600).toFixed(1));

  const k = chosen();
  $('res-count').textContent = fmt(k);
  $('res-word').textContent = modeCount('word', k);
  const hours = sumMs[k] / 3_600_000;
  const share = allPlays ? Math.round((sumPlays[k] / allPlays) * 100) : 0;
  const adds = settings.mode === 'song' ? '' : `${tn('result.adds', queueEnd[k])} · `;
  $('res-sub').textContent = k
    ? adds + t('result.sub', { hours: hours >= 10 ? fmt(hours) : num(hours, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), share })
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
  $('list-note').textContent = k ? t('list.note') : '';
  const more = $('more');
  more.hidden = k <= upTo;
  more.textContent = modeText('showAll', { n: fmt(k) });
}

function detail(entry) {
  if (settings.mode === 'album') return `${entry.artist} · ${tn('songs', entry.songs.length)}`;
  if (settings.mode === 'artist') return `${tn('songs', entry.songs.length)} · ${t('topSong', { name: shownName(entry.songs[0].name) })}`;
  return entry.album ? `${shownName(entry.artist)} · ${entry.album}` : shownName(entry.artist);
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
  name.textContent = shownName(entry.name);
  const sub = document.createElement('span');
  sub.className = 'song-artist';
  sub.textContent = detail(entry);
  text.append(name, sub);
  const plays = document.createElement('span');
  plays.className = 'plays';
  plays.innerHTML = `${fmt(entry.plays)} <small>${tn('row.plays', entry.plays)}</small>`;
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
  status.textContent = t('opening');
  $('drop').classList.add('busy');
  try {
    const h = await readFiles(files, (name) => { status.textContent = t('counting', { name }); });
    await saveHistory(h);
    useHistory(h, { fresh: true });
    const rect = $('n').getBoundingClientRect();
    burst(rect.left + rect.width / 2, rect.top + rect.height / 2, COLORS);
  } catch (err) {
    error.textContent = err.message || t('read.failed');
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
  else if (files.length && confirm(t('replace.ask'))) { showStart(); load(files); }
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
    toast(tn('copied', songs.length));
  } catch {
    toast(t('copy.failed'));
  }
});

// ───────── Make the playlist ─────────
const dialog = $('make-dialog');
const step = (name) => {
  dialog.dataset.step = name;
  $('make-cancel').textContent = t(name === 'done' || name === 'demo' ? 'close' : 'cancel');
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
  const capped = Math.min(k, spotify.MAX_PLAYLIST);
  $('pl-name').value = modeText('title', { n });
  $('pl-desc').value = modeText('about', { n });
  $('pl-summary').textContent = k > capped
    ? modeText('capped', { max: fmt(capped), n: fmt(k) })
    : modeCount('summary', k);
  $('account').textContent = t('spotify.connected');
  spotify.me().then((name) => { if (name) $('account').textContent = t('spotify.connectedAs', { name }); });
}

$('make').addEventListener('click', openMake);
$('make-cancel').addEventListener('click', () => dialog.close());

$('copy-redirect').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText(spotify.redirectUri()); e.target.textContent = t('copiedShort'); } catch {}
  setTimeout(() => { e.target.textContent = t('copyShort'); }, 1800);
});

$('connect-go').addEventListener('click', async () => {
  const id = $('client-id').value.trim();
  const error = $('connect-error');
  if (!/^[0-9a-f]{32}$/i.test(id)) {
    error.textContent = t('clientId.bad');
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
  const name = $('pl-name').value.trim() || modeText('title', { n: currentN() });
  step('working');
  $('work-progress').value = 0;
  $('work-label').textContent = t('creating');
  try {
    const made = await spotify.createPlaylist(
      { name, description: $('pl-desc').value.trim(), isPublic: !$('pl-private').checked, uris },
      (added, total) => {
        $('work-progress').value = added / total;
        $('work-label').textContent = t('adding', { added: fmt(added), total: fmt(total) });
      },
    );
    $('done-title').textContent = t('done.title', { name });
    $('done-sub').textContent = modeCount('done', uris.length, { min: currentN() });
    $('open-playlist').href = made.url;
    step('done');
    burst(innerWidth / 2, innerHeight / 3, COLORS);
  } catch (err) {
    if (err instanceof spotify.AuthError) { openMake(); $('connect-error').textContent = err.message; $('connect-error').hidden = false; syncSpotify(); return; }
    error.textContent = err.partial
      ? t('make.partial', { why: err.message, n: fmt(err.partial.added) })
      : t('make.failed', { why: err.message });
    error.hidden = false;
    step('form');
  }
});

// ───────── Settings ─────────
function syncSpotify() {
  const on = spotify.hasSession();
  $('spotify-state').textContent = on
    ? t('spotify.on')
    : t('spotify.off');
  $('disconnect').hidden = !on;
}

function syncSettings() {
  $('opt-full').checked = settings.full;
  $('opt-merge').checked = settings.merge;
  syncSpotify();
  const real = history && !history.meta.demo;
  $('data-state').textContent = real
    ? tn('data.some', history.meta.files, { plays: fmt(history.meta.plays) })
    : t('data.none');
  $('replace-history').hidden = !history;
}

$('settings-btn').addEventListener('click', () => { syncSettings(); $('settings').showModal(); });
languagePicker($('lang'), () => { syncSettings(); syncScheme(); if (history) renderAll(); });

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
  if (!confirm(t('forget.ask'))) return;
  await forgetEverything();
  history = null;
  Object.assign(settings, DEFAULTS());
  $('settings').close();
  showStart();
  toast(t('forget.done'));
});

// ───────── Appearance ─────────
const schemeMeta = document.querySelector('meta[name="color-scheme"]');
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function syncScheme() {
  const value = ['light', 'dark'].includes(schemeMeta.content) ? schemeMeta.content : 'light dark';
  for (const input of document.querySelectorAll('input[name="scheme"]')) input.checked = input.value === value;
  $('scheme-system').textContent = t(darkQuery.matches ? 'scheme.systemDark' : 'scheme.systemLight');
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
  if (history && resume) openMake(); else toast(t('spotify.connected'));
} else if (signedIn === 'denied') {
  toast(t('spotify.denied'));
} else if (signedIn instanceof Error) {
  toast(t('spotify.signInFailed', { why: signedIn.message }), 9000);
}
