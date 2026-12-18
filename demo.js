// A made-up listening history, so you can try the app before your real one arrives.
// The songs and artists are invented; nothing here can be sent to Spotify.

const ADJ = ['Neon', 'Velvet', 'Paper', 'Golden', 'Electric', 'Midnight', 'Sugar', 'Plastic', 'Lunar', 'Crimson', 'Lazy', 'Wild', 'Silver', 'Tangerine', 'Paisley', 'Hollow', 'Gentle', 'Static', 'Honey', 'Cobalt'];
const NOUN = ['Hearts', 'Tigers', 'Avenue', 'Parade', 'Satellites', 'Rivers', 'Motel', 'Arcade', 'Lanterns', 'Weather', 'Echoes', 'Carousel', 'Postcards', 'Engines', 'Orchard', 'Signals', 'Comets', 'Daydream', 'Skyline', 'Radio'];
const SONG_A = ['Dancing', 'Waiting', 'Running', 'Falling', 'Driving', 'Dreaming', 'Lost', 'Home', 'Alone', 'Shining', 'Burning', 'Singing', 'Hiding', 'Laughing', 'Sleeping'];
const SONG_B = ['in the Rain', 'on Sunday', 'at Midnight', 'with You', 'in Slow Motion', 'by the Sea', 'on the Roof', 'Again', 'All Summer', 'for Now', 'in Technicolor', 'Tonight', 'in the Kitchen', 'Without a Map', 'Like It’s 1999'];

// A small seeded generator, so the sample looks the same every time.
function rng(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sampleHistory() {
  const rand = rng(1979);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const artists = Array.from({ length: 90 }, () => (rand() < 0.5 ? `The ${pick(ADJ)} ${pick(NOUN)}` : `${pick(ADJ)} ${pick(NOUN)}`));
  const albums = artists.map(() => Array.from({ length: 2 + Math.floor(rand() * 5) }, () => `${pick(ADJ)} ${pick(NOUN)}`));
  const tracks = [];
  const names = new Set();
  const meta = { files: 0, plays: 0, ms: 0, from: '2014-03-02T10:00:00Z', to: '2026-11-30T21:00:00Z', skippedPodcasts: 0, demo: true };
  for (let i = 0; i < 2400; i++) {
    const who = Math.floor(rand() ** 1.8 * artists.length);
    const artist = artists[who];
    const name = `${pick(SONG_A)} ${pick(SONG_B)}`;
    if (names.has(name + artist)) continue;
    names.add(name + artist);
    // A long tail: a handful of obsessions, lots of songs heard once or twice.
    const full = Math.max(1, Math.round(420 / (1 + tracks.length * 0.09) ** 1.15 * (0.5 + rand())));
    const all = full + Math.floor(rand() * full * 0.3);
    const ms = full * (150_000 + rand() * 120_000);
    const year = 2014 + Math.floor(rand() * 13);
    tracks.push({
      uri: `demo:${i}`, name, artist, album: pick(albums[who]),
      full, all, ms, first: `${year}-01-01T00:00:00Z`, last: `${Math.min(2026, year + Math.floor(rand() * 6))}-06-01T00:00:00Z`,
    });
    meta.plays += all;
    meta.ms += ms;
  }
  return { tracks, meta };
}
