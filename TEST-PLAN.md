# CamAnime test plan

Scope: the Cloudflare Worker (`cloudflare/`) that serves the website and the mobile
API, and the Flutter app (`mobile/camanime_app/`). Render is retired, so every
path here must work with Cloudflare plus D1/R2 alone.

## 1. Automated checks

| Check | Command | Gate |
| --- | --- | --- |
| Worker unit/integration tests | `cd cloudflare && node --test test/*.test.mjs` | 0 failures |
| Flutter widget tests | `cd mobile/camanime_app && flutter test` | 0 failures |
| Flutter static analysis | `cd mobile/camanime_app && flutter analyze --no-pub` | no issues |
| Dependency audit | `cd cloudflare && npm audit --omit=dev` | 0 vulnerabilities |

## 2. Live route matrix

Every route below is requested against `https://camanjme.camanime.workers.dev`
and must answer `200`:

- pages: `/`, `/browse`, `/search?q=titan`, `/watch/<id>/1`, `/download`, `/developers`
- API: `/api/version`, `/api/v1/anime`, `/api/v1/anime/<id>`, `/api/v1/search?q=<term>`,
  `/api/episode-sources/<id>/1?audio=sub`
- discovery: `/sitemap.xml`, `/robots.txt`, `/get/android`

Catalogue correctness checks on top of the status codes:

- search and browse return cards carrying real AniList ids (links resolve);
- a watch page lists an episode guide for a finished title **and** for a
  new/ongoing title;
- the first server of `/api/episode-sources` resolves through `/api/proxy/hls`
  to a valid `#EXTM3U` playlist with proxied segment URLs.

## 3. Metadata resilience

AniList refuses this Worker's egress with `403`. The fallback chain must still
produce a usable page: AniList → edge cache → D1 cache → Kitsu → D1 seed.

- search for a term never seen before returns results (Kitsu backup);
- an ongoing title shows the episodes that have aired;
- no page returns `503` while a backup source is healthy.

## 4. Performance budget

Measured with `curl -w '%{time_total}'` on a cold query string:

- HTML pages: under 2 s
- JSON APIs: under 1 s

## 5. Out of scope

- Physical-device and emulator runs of the APK (no device attached here).
- Paid scanners (gitleaks, semgrep, osv-scanner) — not installed on this machine;
  see `SECURITY-REVIEW.md` for the manual substitute.
