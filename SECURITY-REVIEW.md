# Security review — CamAnime (Cloudflare Worker + Flutter app)

Date: 2026-12-07
Scope: `cloudflare/` (Worker, D1, R2, pages, provider relay) and `mobile/camanime_app/` (Android build).
Host reviewed: `https://camanjme.camanime.workers.dev`.

## Verdict

No critical or high findings open. The Worker keeps secrets out of source, hashes every
credential it stores, gates admin routes, allowlists proxy targets, throttles unauthenticated
traffic, and ships a strict CSP. Two low findings and two accepted risks are recorded below.

## What was checked, and the result

| Area | Check | Result |
| --- | --- | --- |
| Secrets in source | Pattern scan for Stripe/GitHub/Google/AWS keys, private keys, `SECRET=`/`PASSWORD=` literals across `src/`, `lib/`, `android/` | Clean. Only hit is the Firebase project key in `google-services.json` (see F1). |
| Secrets in git | `git ls-files` for `.env`, `.env.*`, `.cf-deploy.env` | None tracked; deploy credentials stay local. |
| Dependencies | `npm audit --omit=dev` in `cloudflare/` | 0 vulnerabilities. Worker ships no runtime npm deps. |
| Password storage | `hashPassword` / `verifyPassword` in `src/util.js` | PBKDF2-HMAC, 100k iterations, 16-byte random salt per user, versioned `pbkdf2$iters$salt$hash` format. |
| Session handling | `src/auth.js`, `src/util.js` | Server-side token sessions in D1 with 30-day expiry; cookie is `HttpOnly; Secure; SameSite=Lax`; logout deletes the row. |
| API keys | `src/developer.js` | Stored as SHA-256 hashes with a 14-char display prefix; plaintext shown once; revocable; daily quota enforced. |
| Authorization | `requireAdmin` usage across `src/api.js`, `src/appapi.js` | Every `/api/admin/*` and admin page route checks role `admin` before acting. |
| SQL injection | All D1 calls | Every user value goes through `.bind(...)`; the only interpolated SQL is a generated `?,?,?` placeholder list (count-based, safe). |
| SSRF on media proxy | `proxyTarget` / `hostAllowed` in `src/api.js` | HTTPS-only, rejects embedded credentials, and restricts hosts to an explicit allowlist (AniList, R2, and the streaming CDNs). |
| Abuse / brute force | `src/firewall.js` | Per-IP sliding windows: 300/min general, 12/min auth, 1200/min media; oversized auth bodies rejected; repeat offenders get a 15-minute ban. |
| XSS | `esc()` on every interpolated user value in `src/pages.js`, `src/catalog.js`; strict CSP | Values escaped; CSP blocks inline event handlers from third-party origins and forbids `object-src`. |
| Response headers | Live `HEAD /` plus `test/security-headers.test.mjs` | HSTS (1y, includeSubDomains), CSP with `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'self'`, nosniff, COOP, CORP, Permissions-Policy, referrer policy. |
| CORS | `access-control-allow-origin: *` on public stream/media/developer APIs | Intentional and safe: no route sets `access-control-allow-credentials`, so a wildcard origin cannot carry a session cookie. |
| Android transport | `AndroidManifest.xml`, `network_security_config.xml` | `usesCleartextTraffic="false"`, system trust anchors only, `allowBackup="false"`, only the launcher activity exported. |
| Regression tests | `node --test test/*.test.mjs` | 109 pass / 0 fail, including the security-header suite. |

## Findings

### F1 — Firebase API key is in the APK bundle (low, user action)

`android/app/google-services.json` contains `AIzaSy…`. Firebase Android keys are public by
design and ship inside every app that uses FCM; they are not secrets. The protection must come
from the key's restrictions in Google Cloud Console.

Action: in Google Cloud Console → APIs & Services → Credentials, restrict that key to the
Android apps with the CamAnime package name and signing SHA-1, and limit it to the
Firebase Installations / FCM APIs. No code change needed.

### F2 — Session tokens are stored in plaintext in D1 (low, accepted)

`tokens.token` holds the raw session value. A full D1 dump would let an attacker replay live
sessions. Accepted because D1 is not publicly reachable, the cookie is HttpOnly/Secure, and
sessions expire in 30 days. Hashing session tokens is a small follow-up if the threat model
changes.

### A1 — Public media proxy can be used as a bandwidth relay (accepted)

`/api/proxy/*` is unauthenticated so the web player and the app work without a key. It is
host-allowlisted and throttled at 1200 req/min per IP, so it cannot be pointed at arbitrary
hosts. Residual cost risk is absorbed by Cloudflare's edge; leaving it public is required for
playback.

### A2 — Password hash comparison is not constant-time (accepted)

`verifyPassword` compares hex digests with `===`. The timing difference is drowned out by
network jitter and the 100k-iteration PBKDF2 work factor, so it is not a practical oracle.

## Scanners not run

`gitleaks`, `semgrep` and `osv-scanner` are not installed on this machine, and the network
refused package downloads during this pass (the same outage that blocks the Gradle build).
Their coverage was replaced with the targeted checks in the table above: pattern-based secret
scanning, `npm audit`, manual review of every auth/SQL/proxy path, live header inspection, and
the 109-test suite. Installing the three scanners and re-running them is the recommended
follow-up when the network allows.

## Build 42 pass (7 Dec 2026)

Re-run after the episode/streaming fix and the app redesign:

| Area | Check | Result |
| --- | --- | --- |
| Regression tests | `node --test test/*.test.mjs` | 114 pass / 0 fail (security-header suite included) |
| App checks | `flutter analyze`, `flutter test` | No issues; 49/49 tests pass |
| Secrets | `git ls-files` for env/secret/keystore files | None tracked; `cloudflare/.cf-deploy.env` is ignored |
| Dependencies | `npm audit --omit=dev` | 0 vulnerabilities |
| SSRF live probe | `/api/proxy/video` and `/api/proxy/hls.m3u8` with `127.0.0.1`, `169.254.169.254`, `10.0.0.5`, `evil-anilist.co` | Private, loopback and metadata targets return 400; the lookalike host is refused |
| New response fields | `playable` / `availability` / `unverified` on episode bundles | Read-only flags with no user input; no new attack surface |

Still open from this pass: `ALERT_WEBHOOK` is unset, so uptime alerts are recorded but not
delivered. Set the secret to enable delivery.
