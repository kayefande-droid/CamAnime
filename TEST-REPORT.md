# CamAnime test report

Date: 2026-12-07
Target: `https://camanjme.camanime.workers.dev` (Worker version `aabe12bc-17ca-475e-8d2e-b3dd74a5cb7a`)
Plan: `TEST-PLAN.md`

## Result: pass, with two field bugs found and fixed

| Check | Result |
| --- | --- |
| Worker tests (`node --test test/*.test.mjs`) | **109 pass / 0 fail** |
| Flutter widget tests (`flutter test`) | **40 pass / 0 fail** |
| Flutter analyze (`--no-pub`) | **no issues** |
| `npm audit --omit=dev` | **0 vulnerabilities** |
| Live route matrix (12 routes) | **all 200** |

## Bugs found and fixed in this round

### B1 — search returned 503 for every query

`backupSearchMedia` asked Kitsu for `page[limit]=36`, and Kitsu answers **400**
for any limit above 20 rather than capping it. The backup therefore came back
empty, and with AniList blocked (403 from Cloudflare egress) and the Render relay
retired, the page fell through to the upstream-outage page.

Reproduced: `limit=20` → 200, `limit=21/24/30` → 400.
Fix: clamp every Kitsu page size to 20 (`PAGE_MAX` in `metadata-backup.js`,
applied to search, browse and the rails).
Verified: `/search?q=titan` → 200 with real AniList ids (e.g. `/anime/16498`),
`/api/v1/search?q=naruto` → 200.

### B2 — no episodes for new or ongoing anime

Kitsu's anime record has no per-episode data, and an airing show has no
`episodeCount`, so the fallback card carried `streamingEpisodes: []` and
`episodes: 0`. The mobile details fallback also hardcoded
`streaming_metadata: []`. Both page renderers count `streamingEpisodes` to decide
whether to draw an episode grid, so those titles rendered an empty guide.

Fix: `kitsuEpisodes()` reads `/anime/<id>/episodes`, skips episodes dated in the
future, and `withEpisodes()` feeds that index into `streamingEpisodes` (and the
episode count) for both the SSR pages and the mobile API. The duplicate Kitsu
detail round trip was dropped at the same time — the stored card already has the
anime record.

Verified after deploy:

| Title | Status | Episodes listed | Servers resolved |
| --- | --- | --- | --- |
| Steel Ball Run (220622) | NOT_YET_RELEASED, new | 12 | 8 |
| Killer Shark in Another World (220311) | new | 24 | — |
| Eikyuu Shimei Onegaishimasu! (220470) | new | 22 | — |
| Attack on Titan (16498) | FINISHED | 25 | 8 |
| One Piece (21) | RELEASING | 40 | 8 |

Streaming itself was verified end to end: `/api/episode-sources/16498/1?audio=sub`
returns 8 servers, and the first server's `/api/proxy/hls` URL returns a valid
`#EXTM3U` master playlist (`application/vnd.apple.mpegurl`) whose variant points
at `/api/proxy/segment`.

## Performance

| Route | Before | After |
| --- | --- | --- |
| `/api/v1/anime/220622` | 1.52 s | 0.55 s |
| `/watch/220622/1` | 1.57 s | 1.19 s |
| `/watch/16498/1` | 1.62 s | 1.61 s |

Dropping the redundant Kitsu detail call cut the details API by roughly two
thirds. Watch pages still spend ~1 s on upstream provider probing; that is
within the 2 s budget but is the next thing to cache if it still feels slow.

## Round 2 fixes

| Bug | Symptom | Fix | Evidence |
| --- | --- | --- | --- |
| B4 | Home was trending/this-season only | Rails are now newest airing, newest releases, highest-rated classics (AniList queries and Kitsu backup mirror) | `/` renders "Just updated", "New releases", "Timeless classics" |
| B5 | App showed `DUB · SOON` on dubbed titles | `dubAvailability` built its title map from the blocked AniList query, so every id was unknown; titles now resolve through the catalogue chain, then the episode bundle | `/api/v1/dub-availability?ids=5114,220622,16498` → all `dub:true` |
| B6 | `/api/trailer` 500 on every watch page | Trailer lookup guarded, returns `{youtube_id:"",source:"none"}` | Watch page console: "No problems found" |

## Release

Build 37 (app 2.18.0) built, uploaded to R2 and published:

- `flutter build apk --release` → 60,008,914 bytes, `sha256 5fe526d9…ae833e8e`
- `/get/android` serves that exact file (`Content-Length` and full-download hash match)
- `/api/app/ping` advertises `2.18.0`, `latest_version_code 37`, same sha and URL

## Not covered

- The APK was not installed on a device: none is attached to this machine.
- On-device playback: no device or emulator is attached to this machine.
- Paid scanners: unavailable here (see `SECURITY-REVIEW.md`).
