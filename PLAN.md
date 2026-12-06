# PLAN — CamAnime on Cloudflare only

Goal: the website and the Flutter app run entirely on Cloudflare (Worker + D1 + R2), every
anime streams because the Worker proxies the provider playlists, and the app streams and
downloads against that same host. Render is retired.

Stack (already in place, not a rebuild):

- App: Flutter (`mobile/camanime_app`), Dart 3, Material 3, `video_player`, `dio`, `workmanager`.
- Backend: Cloudflare Worker (`cloudflare/src/*.js`), D1 metadata cache, R2 for APK and media.
- Host: `https://camanjme.camanime.workers.dev` (single base URL, no fallback host).
- Tests: `node --test cloudflare/test/*.test.mjs` (109 tests), `flutter analyze`.

## Milestones

### M1 — Host and streaming (done)

- [x] Worker serves site, catalogue, episode sources and the HLS/segment proxy. Verify: `/`, `/browse`, `/watch/:id/:ep`, `/api/episode-sources/...` return 200 and the proxied master playlist returns `#EXTM3U` with segment children.
- [x] D1 holds the seeded `ameta:<id>` cache. Verify: `/api/v1/anime/16498` returns metadata; unknown ids 404 by design.
- [x] Provider fallbacks kept: streamer, iframe and direct sources all remain in the bundle. Verify: episode source list still contains every server id.

### M2 — App pointed at Cloudflare (done)

- [x] `Api.baseUrl` defaults to the Worker; settings, version gate, notifications and the Kotlin advert worker use the same host. Verify: `grep -r "workers.dev" mobile/camanime_app/lib` and no `onrender.com`.
- [x] Fullscreen/orientation letterbox fixed, dub selection honours provider audio. Verify: `didChangeMetrics` path sets immersive on landscape.

### M3 — Design pass (done)

- [x] `cam_ui.dart` owns every colour, radius and text style (cinema print: warm graphite, vermilion accent).
- [x] Home, nav, Explore and Profile restyled; screens re-tint through tokens. Verify: `flutter analyze --no-pub` reports no issues.

### M4 — Release build (blocked on network)

- [ ] `flutter build apk --release` for 2.18.0+37. Verify: `build/app/outputs/flutter-apk/app-release.apk` exists and `aapt` shows versionName 2.18.0 / versionCode 37.
- [ ] Upload the APK to R2, then set `LATEST_VERSION`, `LATEST_BUILD`, `APK_SHA256` in `cloudflare/src/release.js`. Verify: `/get/android` returns the new Content-Length and the sha matches the uploaded file.
- Blocker: Gradle cannot reliably reach `storage.googleapis.com` / `repo.maven.apache.org`; retry loop logs to `.tmp/apk-retry.log`.

## Convio stage checkpoints

- [ ] Security review — call `next_stage` after M3; work the brief against the Worker and app.
- [ ] Test thoroughly — call `next_stage` after security findings are fixed.
- [ ] Ship — call `next_stage` once the APK is published and `/api/version` advertises 2.18.0.
