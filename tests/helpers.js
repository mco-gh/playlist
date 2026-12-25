const { expect } = require('@playwright/test');
const zlib = require('zlib');

// A small listening history, in the format Spotify exports. "Blue Door" was heard on
// the album and as a single; "Slow Train" was also skipped once, after 5 seconds.
const play = (id, name, artist, album, times, ms = 180000) => Array.from({ length: times }, (_, i) => ({
  ts: `2021-0${1 + (i % 9)}-15T10:00:00Z`, ms_played: ms, spotify_track_uri: `spotify:track:${id}`,
  master_metadata_track_name: name, master_metadata_album_artist_name: artist, master_metadata_album_album_name: album,
}));
const HISTORY = {
  'Spotify Extended Streaming History/Streaming_History_Audio_2021_0.json': [
    ...play('blueAlbum', 'Blue Door', 'Ana Lima', 'Harbor', 5),
    ...play('blueSingle', 'Blue Door', 'Ana Lima', 'Blue Door (Single)', 2),
    ...play('slow', 'Slow Train', 'Ana Lima', 'Harbor', 4),
    ...play('slow', 'Slow Train', 'Ana Lima', 'Harbor', 1, 5000),
  ],
  'Spotify Extended Streaming History/Streaming_History_Audio_2021_1.json': [
    ...play('night', 'Night Bus', 'The Kites', 'Roofs', 6),
    ...play('paper', 'Paper Moon', 'The Kites', 'Roofs', 1),
    { ts: '2021-05-01T10:00:00Z', ms_played: 900000, spotify_track_uri: null, spotify_episode_uri: 'spotify:episode:x' },
  ],
  'Spotify Extended Streaming History/ReadMeFirst.pdf': 'not music',
};

/** A real ZIP file, as Spotify would email it. */
function zip(files, name = 'my_spotify_data.zip') {
  const parts = [], index = [];
  let at = 0;
  for (const [path, content] of Object.entries(files)) {
    const raw = Buffer.from(typeof content === 'string' ? content : JSON.stringify(content));
    const packed = zlib.deflateRawSync(raw), title = Buffer.from(path);
    const local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); entry.writeUInt32LE(0x02014b50, 0);
    for (const [head, o] of [[local, 4], [entry, 6]]) {
      head.writeUInt16LE(20, o); head.writeUInt16LE(8, o + 4);
      head.writeUInt32LE(zlib.crc32(raw), o + 10); head.writeUInt32LE(packed.length, o + 14);
      head.writeUInt32LE(raw.length, o + 18); head.writeUInt16LE(title.length, o + 22);
    }
    entry.writeUInt32LE(at, 42);
    parts.push(local, title, packed); index.push(entry, title);
    at += 30 + title.length + packed.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22), count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return { name, mimeType: 'application/zip', buffer: Buffer.concat([...parts, dir, end]) };
}
const json = (name, content) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) });

const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Choose files with the box on the start page. */
const chooseFiles = (page, ...files) => page.locator('input[type="file"]').setInputFiles(files);

async function openWithHistory(page) {
  await page.goto('/');
  await chooseFiles(page, zip(HISTORY));
  await expect(page.getByRole('heading', { name: 'The playlist' })).toBeVisible();
}

/** The list, one string a row: "1 Blue Door / Ana Lima · Harbor / 7 plays". */
const rows = (page) => page.getByRole('heading', { name: /^The (playlist|albums|artists)$/ }).locator('xpath=ancestor::section[1]').getByRole('listitem');
const names = async (page) => (await rows(page).allInnerTexts()).map((row) => row.split('\n')[1]);

const howMany = (page) => page.getByRole('spinbutton');

/** Stands in for Spotify's sign-in page and API; no test reaches the real one. */
async function fakeSpotify(page, { fail } = {}) {
  const spotify = { playlists: [], added: [] };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route('https://accounts.spotify.com/authorize?*', (route) => {
    const ask = new URL(route.request().url()).searchParams;
    spotify.asked = Object.fromEntries(ask);
    const back = (extra) => `${ask.get('redirect_uri')}?${new URLSearchParams({ ...extra, state: ask.get('state') })}`;
    return route.fulfill({ contentType: 'text/html', body: `<a href="${back({ code: 'abc' }).replace(/&/g, '&amp;')}">Agree</a> <a href="${back({ error: 'access_denied' }).replace(/&/g, '&amp;')}">Cancel</a>` });
  });
  await page.route('https://accounts.spotify.com/api/token', (route) => {
    const { code, code_verifier: proof } = Object.fromEntries(new URLSearchParams(route.request().postData()));
    return route.fulfill(code === 'abc' && proof ? { headers: cors, json: { access_token: 'token', refresh_token: 'more', expires_in: 3600 } }
      : { status: 400, headers: cors, json: { error: 'invalid_grant' } });
  });
  await page.route('https://api.spotify.com/v1/**', (route) => {
    const request = route.request(), path = new URL(request.url()).pathname.replace('/v1', '');
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (request.headers().authorization !== 'Bearer token') return route.fulfill({ status: 401, headers: cors, json: {} });
    if (path === '/me') return route.fulfill({ headers: cors, json: { display_name: 'Sam' } });
    if (fail) return route.fulfill({ status: 403, headers: cors, json: { error: { message: 'Not registered' } } });
    if (path === '/me/playlists') {
      spotify.playlists.push(request.postDataJSON());
      return route.fulfill({ status: 201, headers: cors, json: { id: 'p1', external_urls: { spotify: 'https://open.spotify.com/playlist/p1' } } });
    }
    spotify.added.push(...request.postDataJSON().uris);
    return route.fulfill({ status: 201, headers: cors, json: {} });
  });
  return spotify;
}

module.exports = { HISTORY, zip, json, play, button, chooseFiles, openWithHistory, rows, names, howMany, fakeSpotify };
