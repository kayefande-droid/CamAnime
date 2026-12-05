# CamAnime: Cloudflare-only brief

**What it is:** An anime streaming site (Flask heritage) plus a Flutter Android app, both moving to a single Cloudflare host so nothing depends on the suspended Render service.
**For:** Viewers on the website and the Android app who pick a title, choose SUB or English DUB, and watch or download an episode.
**Success:** Every anime in the catalogue plays from `camanjme.camanime.workers.dev` with no request to `camanime.onrender.com`; the app ships as a new release that streams and downloads through Cloudflare, and the player no longer glitches on tap or rotation.

## Scope (v1)
- Website served entirely by the Worker: pages, assets, API, media proxy, APK, archive builds.
- All streaming providers (AnimeHeaven, Anikoto, Kiwi and any others) resolved inside the Worker; no Render fallback, no removed providers or servers.
- Poster and click behaviour fixed; card → watch transition must feel immediate and never show a broken/blank poster.
- Media player fixed: no glitch on tap, correct fullscreen and rotation, no black video surface.
- English DUB selection fixed: choosing dub must play dub audio and must not silently fall back to sub.
- Flutter app: new version **2.18.0 (build 37)**, redesigned as a brand-new release, pointing only at Cloudflare.
- Code review of app and website, reporting findings and fixing everything that can break streaming or downloads.
- Not in v1: iOS build, new providers, accounts/features beyond what exists, Render re-enablement.

## Design
- Existing CamAnime brand, reworked: new layout, colour theme and structure chosen during the Design stage, not an AI-default look. Dark-first, readable type, posters as the primary visual anchor.

## Stack
- **Site + API:** Cloudflare Worker (existing `cloudflare/` project) with static assets, D1 and R2 — already deployed, so this is a migration, not a rewrite.
- **App:** Flutter 3 with `video_player` + `chewie` (already in `mobile/camanime_app`), Android first.
- **Hosting:** `camanjme.camanime.workers.dev` only. Render is retired for now.

## Content and integrations
- Providers supply HLS sources and subtitles; English subtitles must remain on every title, SUB and DUB.
- APK distribution: Worker serves the current build from R2 and keeps older builds downloadable.

## Constraints and risks
- Render is suspended: every hardcoded `camanime.onrender.com` call is a live failure and must be removed or repointed.
- Provider extraction depends on third-party sites; a provider can break without notice, so failures must be visible and per-provider, not a blank player.
- Worker CPU/time limits apply to extraction; heavy work must stay cached (D1/KV) or streamed.
- Older installed apps (build 19+) must keep working against the Cloudflare host.

## Assumptions (please check)
- The existing catalogue, watch pages and downloads stay at their current paths; only the host changes.
- Cloudflare keeps the same custom domain/subdomain; no new domain purchase.
- DUB means the provider's English dub track where it exists; where it does not, the app must say so rather than play sub silently.
- The 2.17.5 build 36 APK stays downloadable, and 2.18.0 build 37 becomes the default.
