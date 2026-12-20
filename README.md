# Playlist

Pick a number, N. Playlist reads your whole Spotify listening history and builds a
playlist of every song you've played N times or more, most-played first.

A fully static progressive web app: no server code, no build step, no
accounts. Live at https://mco.dev/playlist/ (add `?demo` to open it with made-up
sample data).

## How it works

1. **Your history.** Spotify's apps and Web API only expose your last 50 plays. The
   complete history exists only in the "Extended streaming history" download you can
   request at [spotify.com/account/privacy](https://www.spotify.com/account/privacy/).
   You drop that ZIP (or the JSON files inside it) on the page. It is unpacked and
   counted in the browser (`history.js`, using `DecompressionStream`), never uploaded.
2. **Pick N.** A slider and stepper over a chart of how many songs clear each bar.
   Settings choose whether a play needs 30 seconds (how Spotify counts a stream) and
   whether versions of a song on different albums add up.
   A Songs / Albums / Artists switch (Songs by default) counts albums or artists instead;
   each keeps its own N, and the playlist is then every song you've played from the ones
   that reach it, without repeats.
3. **Make the playlist.** Either "Copy song links" (paste into a playlist in Spotify's
   desktop app; no sign-in), or create it directly: you sign in to Spotify with
   Authorization Code + PKCE using **your own** Spotify developer Client ID (the app
   walks you through getting one). The only scopes requested are
   `playlist-modify-private` and `playlist-modify-public`.

## Privacy

- The history files are read on the device. Only a tally (song, artist, album, play
  counts, first/last played) is kept, in IndexedDB, so it needn't be loaded again.
- The Client ID and Spotify tokens are kept in localStorage and sent only to Spotify.
  No client secret is ever used.
- The only network requests beyond loading the page go to `accounts.spotify.com` and
  `api.spotify.com`, and only once you connect / press "Create playlist".
  The live site also counts visits with Plausible, which is told nothing about your music.
- Settings → "Forget everything" erases all of it.

## Files

- `index.html`, `styles.css`, `app.js`: the app.
- `history.js`: ZIP reader, history parser and the tally.
- `spotify.js`: PKCE sign-in, `POST /me/playlists`, `POST /playlists/{id}/items`.
- `store.js`: localStorage and IndexedDB. `demo.js`: the sample data.
- `confetti.js`: the celebration.
- `languages/`: all the text, in English, French, Spanish and German. `i18n.js` puts it on the page.
- `build/check-i18n.mjs`: finds missing or mismatched translations. Run it after changing any text.
- `sw.js`: offline cache. Bump `VERSION` whenever a cached file changes.
- `build/icons/render.sh`: renders the PNG icons from `icons/icon.svg` and
  `build/icons/full-bleed.svg` with headless Chrome.

## Developing

Serve the folder with any static server and open it at `http://127.0.0.1:<port>/`
(Spotify rejects `localhost` redirect URIs). Add that address as a Redirect URI on
your Spotify app.

## Where it lives

This repo is mounted in [mco-gh/mco.dev](https://github.com/mco-gh/mco.dev) (a Hugo
site) as a git submodule at `static/playlist`, so **everything in this repo is public**
at `https://mco.dev/playlist/...`.

Not affiliated with Spotify.

## License

Code by Marc Cohen is licensed under the [Apache License 2.0](LICENSE). If you
redistribute it or build on it, keep the [NOTICE](NOTICE) file with your copy, as the
license requires. I'd also appreciate a credit in your README and on any website or app
you make from it, such as: *Based on [Playlist](https://github.com/mco-gh/playlist) by Marc Cohen.*
Third-party code and data keep their own licenses, as noted above and in `vendor/`.
