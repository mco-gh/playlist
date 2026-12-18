// Reads Spotify's "Extended streaming history" export (a ZIP of JSON files, or the
// JSON files themselves) entirely in the browser, and tallies plays per song, album or artist.

// ───────── ZIP (just enough: stored and deflated entries, no ZIP64) ─────────
const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);

async function zipEntries(file) {
  const tailSize = Math.min(file.size, 65_557);
  const tail = new DataView(await file.slice(file.size - tailSize).arrayBuffer());
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error(`${file.name} doesn't look like a ZIP file.`);
  const count = u16(tail, end + 10);
  const size = u32(tail, end + 12);
  const offset = u32(tail, end + 16);
  const dir = new DataView(await file.slice(offset, offset + size).arrayBuffer());
  const decoder = new TextDecoder();
  const entries = [];
  let p = 0;
  for (let i = 0; i < count && p + 46 <= dir.byteLength; i++) {
    if (u32(dir, p) !== 0x02014b50) break;
    const method = u16(dir, p + 10);
    const packed = u32(dir, p + 20);
    const nameLen = u16(dir, p + 28);
    const extraLen = u16(dir, p + 30);
    const commentLen = u16(dir, p + 32);
    const local = u32(dir, p + 42);
    const name = decoder.decode(new Uint8Array(dir.buffer, p + 46, nameLen));
    entries.push({
      name,
      async text() {
        const head = new DataView(await file.slice(local, local + 30).arrayBuffer());
        const start = local + 30 + u16(head, 26) + u16(head, 28);
        const blob = file.slice(start, start + packed);
        if (method === 0) return blob.text();
        if (method !== 8) throw new Error(`Can't unpack ${name}.`);
        return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      },
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// ───────── Reading ─────────
const UNKNOWN_ARTIST = 'Unknown artist';
const baseName = (path) => path.split('/').pop();
const isJson = (name) => /\.json$/i.test(name) && !baseName(name).startsWith('.');

/**
 * Read dropped/chosen files into a tallied history.
 * onProgress(label) is called as each file is read.
 * Returns { tracks, meta } or throws an Error with a message meant for the person.
 */
export async function readFiles(files, onProgress = () => {}) {
  const sources = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      for (const entry of await zipEntries(file)) if (isJson(entry.name)) sources.push(entry);
    } else if (isJson(file.name)) {
      sources.push({ name: file.name, text: () => file.text() });
    }
  }
  if (!sources.length) throw new Error('No history files in there. Drop the ZIP Spotify emailed you, or the JSON files inside it.');

  // The same file dropped twice (say, the ZIP and its unpacked folder) counts once.
  const seen = new Set();
  const byUri = new Map();
  const meta = { files: 0, plays: 0, ms: 0, from: null, to: null, skippedPodcasts: 0 };
  let sawShort = false;

  for (const source of sources) {
    const name = baseName(source.name);
    onProgress(name);
    let rows;
    try { rows = JSON.parse(await source.text()); } catch { continue; }
    if (!Array.isArray(rows) || !rows.length || typeof rows[0] !== 'object') continue;
    const first = rows[0];
    if ('trackName' in first && 'msPlayed' in first) { sawShort = true; continue; }
    if (!('ms_played' in first) || !('ts' in first)) continue;
    const mark = `${name}|${rows.length}|${first.ts}|${rows.at(-1).ts}`;
    if (seen.has(mark)) continue;
    seen.add(mark);
    meta.files++;

    for (const row of rows) {
      const uri = row.spotify_track_uri;
      if (typeof uri !== 'string' || !uri.startsWith('spotify:track:')) {
        if (row.spotify_episode_uri) meta.skippedPodcasts++;
        continue;
      }
      const ms = Number(row.ms_played) || 0;
      const ts = typeof row.ts === 'string' ? row.ts : '';
      let t = byUri.get(uri);
      if (!t) {
        t = {
          uri,
          name: row.master_metadata_track_name || 'Unknown song',
          artist: row.master_metadata_album_artist_name || UNKNOWN_ARTIST,
          album: row.master_metadata_album_album_name || '',
          full: 0, all: 0, ms: 0, first: ts, last: ts,
        };
        byUri.set(uri, t);
      }
      t.all++;
      if (ms >= 30_000) t.full++;
      t.ms += ms;
      if (ts && (!t.first || ts < t.first)) t.first = ts;
      if (ts > t.last) t.last = ts;
      meta.plays++;
      meta.ms += ms;
      if (ts && (!meta.from || ts < meta.from)) meta.from = ts;
      if (ts && (!meta.to || ts > meta.to)) meta.to = ts;
    }
    // Let the page breathe between big files.
    await new Promise((r) => setTimeout(r));
  }

  if (!byUri.size) {
    if (sawShort) {
      throw new Error('That’s Spotify’s “Account data” export, which only covers the last year and leaves out the song IDs. Request “Extended streaming history” instead (steps below).');
    }
    throw new Error('Couldn’t find any plays in those files. They should be named like Streaming_History_Audio_2019-2021_0.json.');
  }
  meta.savedAt = Date.now();
  return { tracks: [...byUri.values()], meta };
}

// ───────── Tallying ─────────
/** Two versions of a song share this key. */
export const keyOf = (t) => `${t.name}\u0000${t.artist}`.toLowerCase();

/**
 * Turn the stored per-track counts into the list the page shows, most played first.
 *  full:  count a play only when at least 30 seconds were heard (how Spotify counts a stream)
 *  merge: treat the same song on different albums (single, album, deluxe…) as one song
 */
export function tally(tracks, { full = true, merge = true } = {}) {
  const count = (t) => (full ? t.full : t.all);
  let songs;
  if (merge) {
    const groups = new Map();
    for (const t of tracks) {
      const plays = count(t);
      if (!plays) continue;
      const key = keyOf(t);
      const g = groups.get(key);
      if (!g) {
        groups.set(key, { uri: t.uri, name: t.name, artist: t.artist, album: t.album, plays, ms: t.ms, last: t.last, top: plays });
      } else {
        g.plays += plays;
        g.ms += t.ms;
        if (t.last > g.last) g.last = t.last;
        // Add the version you actually played most.
        if (plays > g.top) { g.top = plays; g.uri = t.uri; g.album = t.album; }
      }
    }
    songs = [...groups.values()];
  } else {
    songs = tracks.filter((t) => count(t) > 0)
      .map((t) => ({ uri: t.uri, name: t.name, artist: t.artist, album: t.album, plays: count(t), ms: t.ms, last: t.last }));
  }
  songs.sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
  return songs;
}

/**
 * The same, but per album or per artist. Each entry also carries `songs`: the songs you've
 * played from it, tallied as above. Plays Spotify didn't name an album or artist for are left out.
 * (The export only names the album's artist, so a guest's songs count for the main artist.)
 */
export function tallyGroups(tracks, by, options = {}) {
  const groups = new Map();
  for (const t of tracks) {
    if (t.artist === UNKNOWN_ARTIST || (by === 'album' && !t.album)) continue;
    const key = (by === 'album' ? `${t.album}\u0000${t.artist}` : t.artist).toLowerCase();
    const g = groups.get(key);
    if (g) g.tracks.push(t);
    else groups.set(key, { name: by === 'album' ? t.album : t.artist, artist: t.artist, tracks: [t] });
  }
  const entries = [];
  for (const { name, artist, tracks: own } of groups.values()) {
    const songs = tally(own, options);
    if (!songs.length) continue;
    let plays = 0;
    let ms = 0;
    for (const s of songs) { plays += s.plays; ms += s.ms; }
    entries.push({ name, artist, plays, ms, songs });
  }
  return entries.sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
}

/** How many entries (sorted most-played first) have at least n plays. */
export function countAtLeast(entries, n) {
  let lo = 0;
  let hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].plays >= n) lo = mid + 1; else hi = mid;
  }
  return lo;
}
