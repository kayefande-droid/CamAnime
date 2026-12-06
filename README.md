# CamAnime 🍥

**Anime discovery, streaming and offline watching — website + native Android app.**

[![Website](https://img.shields.io/badge/live-camanjme.camanime.workers.dev-F6820A?style=flat-square)](https://camanjme.camanime.workers.dev)
[![Android](https://img.shields.io/badge/Android-2.18.0-3DDC84?style=flat-square&logo=android&logoColor=white)](https://camanjme.camanime.workers.dev/get/android)
[![Host](https://img.shields.io/badge/host-Cloudflare%20Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/workers/)

CamAnime pairs a fast Flask catalogue with a Flutter app that feels like a first-class streaming client: one tap to play, real quality control, downloads that survive updates, and a player built for binge-watching. Metadata comes from AniList; playback and downloads use only the providers configured by the operator.

---

## ✨ What makes it different

| | |
|---|---|
| 🎚️ **Genuine quality only** | Every resolution and dub shown is published by the provider for that exact episode. CamAnime does not re-encode, relabel or invent a lower quality. |
| 📱 **Player that disappears** | Immersive fullscreen that adapts to the screen, drag-free brightness and volume, playback speed, resume position, and a mini-player that keeps the episode alive while you browse. |
| ⏭️ **Binge mode** | Episodes selectable directly under the video, a “More to watch” rail of similar anime underneath, auto-play next, and intro/outro skipping (both toggleable). |
| 📥 **Offline that stays offline** | Partial-play while downloading, resume-safe queue, recovered library after an index failure, and updates that **never touch your downloads, watchlist or history**. |
| 🔄 **Updates in-app** | The app checks the website for a newer build on launch and on resume, downloads the APK in the background, verifies its SHA-256, and hands it to Android’s installer. One confirmation, no browser hunt — the app replaces itself and restarts. |
| 🎬 **Trailers everywhere** | Official YouTube trailers on the website and in the app whenever AniList supplies one. |
| 👀 **Counters everyone shares** | Watches and downloads under a title come from the real events table (Cloudflare D1), so the website, the app and both hosts show the same number — no per-device estimate and no padding. |
| 🩺 **Diagnostics you can trust** | The app reports the OS notification permission, the last update check with its outcome, and the signed-in account role, read fresh from the device each time. |
| 🔐 **Server-side authority** | Roles (`owner` / `developer` / `support`) are enforced by the backend, never by hidden UI. Old builds are refused by both Render and the Cloudflare edge. |

## 🧱 Stack

- **Backend** — one Cloudflare Worker (`cloudflare/`) serves the HTML pages, the mobile API and the media proxy; D1 holds the cache, accounts and counters, R2 holds the APK builds
- **Website** — server-rendered pages in `cloudflare/src`, Cinema-print styling, AniList catalogue with a Kitsu fallback, HLS/mp4 player through `/api/proxy`, downloads
- **Android** — Flutter 3, Material 3, `video_player`, native bridges for downloads, PiP, brightness and the in-app updater
- **Resilience** — AniList refuses Cloudflare egress with 403, so every read falls through edge cache → D1 cache → Kitsu → D1 seed instead of failing the page
- **Quality pipeline** — provider-published MP4/HLS renditions only; HLS renditions are read from the master playlist

## 🚀 Quick start

```bash
pip install -r requirements.txt
python app.py            # http://localhost:5000  (production: gunicorn app:app)
```

```bash
cd mobile/camanime_app
flutter pub get
flutter build apk --release --dart-define=CAMANIME_API=https://your-host
```

## 🔌 API surface

- `GET /api/v1/catalog/home` · `/api/v1/anime/<id>` · `/api/v1/anime?q=` — AniList-backed catalogue with the source's current rank
- `GET /api/v1/anime/<id>/stats` · `GET /api/v1/dub-availability?ids=` — shared watch/download totals and provider dub flags
- `GET /api/public/anime/<id>?ep=<n>&audio=sub|dub` — playable bundle for the apps
- `POST /api/auth/register|login` — PBKDF2 passwords, Bearer sessions
- `GET /api/version` — release policy consumed by the update checker
- `/api/admin/*` — role-guarded operations (owner, developer, support)

## 🚢 Ship status (7 December 2026)

One host, over HTTPS: **<https://camanjme.camanime.workers.dev>** — the Cloudflare
Worker in `cloudflare/` serves the site, the mobile API and the media proxy.
Render is retired; nothing the user sees or calls depends on it.

Deploy and roll back:

```bash
cd cloudflare
set -a && . ./.cf-deploy.env && set +a   # CLOUDFLARE_API_TOKEN, account id
npx wrangler deploy
npx wrangler rollback                    # previous Worker version, no rebuild
```

Secrets live in `cloudflare/.cf-deploy.env` (git-ignored) and in the Worker's own
bindings; none are committed. D1 database id `23847663-1064-422b-a12d-e3d602a9c745`.

Verified after the last deploy: `/`, `/browse`, `/search?q=titan`,
`/watch/16498/1`, `/download`, `/developers`, `/api/version`,
`/api/episode-sources/16498/1?audio=sub`, `/sitemap.xml`, `/robots.txt` and
`/get/android` all answer 200, with HSTS, CSP, nosniff and frame headers on the
HTML. Streams resolve end to end: eight provider servers per episode, and the
first server's `/api/proxy/hls` URL returns a valid `#EXTM3U` master playlist.
`/search?q=titan` and the browse API return real AniList ids through the Kitsu
backup, and new/ongoing titles list the episodes that have aired.

Reports: [`SECURITY-REVIEW.md`](SECURITY-REVIEW.md) (verdict, findings, accepted
risks), [`TEST-PLAN.md`](TEST-PLAN.md) and [`TEST-REPORT.md`](TEST-REPORT.md)
(what passed, what was fixed, what is still open). The item-by-item launch
checklist is in [`docs/LAUNCH-CHECKLIST.md`](docs/LAUNCH-CHECKLIST.md).

Still open:

- **Rebuilding the APK needs a working Gradle network path.** Build 37
  (2.18.0) is published and verified; to ship the next one run
  `flutter build apk --release`, copy the result to
  `static/downloads/CamAnime.apk`, `wrangler r2 object put
  camanime/downloads/CamAnime.apk --file static/downloads/CamAnime.apk
  --remote`, then bump `LATEST_VERSION` / `LATEST_BUILD` / `APK_SHA256` in
  `cloudflare/src/release.js` and deploy. `/get/android` prefers the R2 copy, so
  forgetting the R2 put silently keeps serving the old build(s).
- **Alerting has no destination set.** `ALERT_WEBHOOK` is unset, so the
  `*/5 * * * *` uptime cron and 5xx alerts post nowhere. Any Slack/Discord
  webhook works.
- `node scripts/lint-css.mjs` still fails on legacy literal colours in
  `base.css` and `redesign.css`; tokenising them is its own change.
- Paid scanners (gitleaks, semgrep, osv-scanner) are not installed on this
  machine, which is why `SECURITY-REVIEW.md` records a manual review.

## 🛡️ Operations & privacy

Deployment is **Cloudflare Workers only**, from `main`. The application needs no store listing and no third-party OAuth.

Owner-only runbooks, release-signing procedures, provider notes and incident steps live in `docs/private/` and are intentionally **git-ignored**. Do not commit signing keys, `.env` files, service-account JSON, or admin credentials — `.gitignore` already blocks the usual suspects.

Environment variables the host expects: `CAMANIME_SECRET`, `CAMANIME_ADMIN_EMAIL` + `CAMANIME_ADMIN_PASSWORD` (set together to provision the first owner), `CAMANIME_PUBLIC_ORIGIN` (see *Custom domain*), `CAMANIME_ALERT_WEBHOOK` + optional `CAMANIME_ALERT_INTERVAL` (see *Alerting*), and the persistent store — `CAMANIME_D1_ACCOUNT_ID`, `CAMANIME_D1_DATABASE_ID`, `CAMANIME_D1_TOKEN`. With all three set the app keeps accounts, comments, ratings, notifications and counters in D1 and they survive a redeploy; without them it falls back to the local file from `CAMANIME_DB` (fine for a dev machine). No ffmpeg or re-encoding is used: the API reports exactly the qualities and audio tracks the sources publish.

### Custom domain

Both hosts can answer on one domain, with the apex as the only canonical host:

1. **DNS.** Add the domain to a Cloudflare zone and point it at the deployment.
   Add a route (or a Workers *Custom Domain*) in `cloudflare/wrangler.jsonc`
   once the zone exists:
   `"routes": [{ "pattern": "camanime.example/*", "zone_name": "camanime.example" }]`
   with a proxied `www` record too.
2. **Canonical origin.** Set `PUBLIC_ORIGIN` (Worker variable) to
   `https://camanime.example` and redeploy. Canonical tags, `og:url`, JSON-LD,
   the sitemap, the robots `Sitemap:` line and the visible hostname in the
   advert/promo pages all read that one value; nothing hardcodes a hostname.
3. **One hostname.** With the variable set, `www.` requests 301 to the apex,
   path and query preserved. Left unset, nothing redirects, so
   `/healthz` keeps answering on the `workers.dev` hostname.

The `workers.dev` hostname keeps working after this; it is simply no longer the
canonical origin advertised to search engines. `tests/test_canonical_urls.py` and
`cloudflare/test/canonical-host.test.mjs` pin the redirect and canonical
behaviour.

### Alerting

Two things raise an alert, both to the same destination:

- **Errors.** Any 5xx the Worker returns is posted once per kind per 5 minutes
  (`ALERT_INTERVAL_SECONDS`). The webhook is dialled through `ctx.waitUntil`, so
  a dead webhook never delays a page.
- **Uptime.** The Worker's `*/5 * * * *` cron polls the hosts in
  `UPTIME_TARGETS` (Worker variable, comma-separated; defaults to this host) and
  alerts for whichever one fails or times out. `/healthz` is exempt from the
  firewall, so a monitor is never rate-limited.

Set a destination at any time; nothing is sent while it is unset:

```bash
# encrypted secret (and redeploy so the cron picks it up)
cd cloudflare && npx wrangler secret put ALERT_WEBHOOK
```

The payload is `{"text": "[CamAnime ...] ...", "kind", "message", "detail"}`,
which Slack and Discord incoming webhooks accept directly. If a hosted monitor
is preferred instead, point it at the same `/healthz` URL and have it post to the
same webhook — the app-side alerting needs no change.

### Reaching the CLI on a restrictive mobile network

The Freebuff launcher downloads its agent binary from `codebuff.com/api/releases/*`. Some carriers (MTN Cameroon data was the reported case) cannot reach that host even though Wi-Fi works fine. The Cloudflare worker relays exactly that path, and nothing else:

```bash
NEXT_PUBLIC_CODEBUFF_APP_URL=https://camanjme.camanime.workers.dev/fb freebuff
```

The relay forwards only `GET/HEAD /fb/api/releases/…` to the fixed upstream host, so it is not an open proxy. If the carried connection blocks the agent's own API traffic as well, a DNS override (Android Private DNS `one.one.one.one`) or Cloudflare WARP is the fix — a Worker cannot carry a CONNECT tunnel.

### Pushing a live app update to installed devices

The app has no Firebase dependency. When the backend publishes an announcement whose `action` is `"update"`, every open or foregrounded app install that fetches the `/api/announcements` feed shows a heads-up notification; tapping it starts the in-app update immediately — it downloads the release APK with a progress dialog, verifies the SHA-256, opens Android's package installer, and after the user confirms restarts into the new build.

Send one with the admin API. The `action` field is what turns a plain announcement into an update notification, so include it explicitly:

```bash
curl -X POST https://camanjme.camanime.workers.dev/api/admin/announce \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "CamAnime 2.10.0",
    "body": "CamAnime 2.10.0 is live. See the website or app for what changed.",
    "action": "update"
  }'
```

Posted this way the announcement appears in `/api/announcements` and triggers the update notification on the next app feed refresh. The app version itself is controlled by `GET /api/version`, which reports `app_version`, `version_code`, `force_update`, the APK URL and SHA-256; the app checks that endpoint and obeys the policy it returns.

Note: a broadcast announcement only shows a notification while the app is open or foregrounded or launched by the user — there is no remote push until an FCM key is configured. The website banner and the app feed update regardless.

## ⚖️ License & disclaimer

© 2026 kayefande-droid. All rights reserved — see `LICENSE`.

Metadata and artwork are provided for discovery. CamAnime does not bundle or claim rights to any anime. Stream or download only media that the configured providers are authorized to distribute, and follow provider terms and local copyright law.
