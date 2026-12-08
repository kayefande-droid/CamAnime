/**
 * Release policy — the one place these numbers live.
 *
 * Both the page/entry router (index.js) and the Android API (mobile.js) read
 * from here, so the update gate and the version endpoint can never disagree
 * again (they previously drifted: 2.9.0 vs 2.10.0 vs 2.11.0 in three files).
 *
 * Keep LATEST_* in step with `mobile/camanime_app/pubspec.yaml` and
 * `lib/core/version_gate.dart`.
 */
// Stays on the published build until the next APK is actually uploaded to R2:
// advertising 37 while /get/android still serves build 36 makes every install
// offer an update that can never complete.
export const LATEST_VERSION = "2.19.10";
export const LATEST_BUILD = 48;

/** Builds below this cannot stream or download. */
export const MIN_SUPPORTED_VERSION = "2.9.0";
export const MIN_SUPPORTED_BUILD = 19;

/** Builds at or below this are retired outright. */
export const DISCONTINUED_VERSION = "2.7.0";
export const DISCONTINUED_BUILD = 17;

/** SHA-256 of the APK published at /get/android (static/downloads/CamAnime.apk). */
export const APK_SHA256 = "f236714474d6d0ebe78d4933fef06ae69c81e50b3dc3b55b94f2324844025010";

/** Download filename shown to users, so saved APKs are never ambiguous. */
export const APK_FILENAME = `CamAnime-${LATEST_VERSION}-build${LATEST_BUILD}.apk`;

export const RELEASE_NOTES =
  "Build 48: playback now continues where you left off, episode by episode, " +
  "and the speed you pick is remembered for that episode instead of leaking " +
  "into every other one — a 1.25x talky episode no longer sets the rate for " +
  "the whole show. Speed changes apply instantly, survive leaving the player, " +
  "and reset to the device default on an episode you have not adjusted. A " +
  "bug that lost your place when switching between SUB and DUB is fixed. " +
  "Build 47: the player header now carries the title, subtitles toggle and the Next episode button above the picture in portrait and landscape, so Next is reachable without scrolling and never crowds the transport buttons. The overlay is down to playback and the timeline, with every secondary option in one menu that can no longer overlap on a narrow or very wide episode. The next episode starts resolving while the current one is connecting, a dead server reconnects automatically, and a home slide is now a real poster at true 2:3 beside the title instead of art stretched across a strip. English subtitles are attached to every playable server of an episode, survive a server switch, and are saved alongside downloads for offline viewing. " +
  "Build 46: a new mirror source (AnimeSuge) is now part of every episode " +
  "bundle, so shows that aired this season — including titles that used to " +
  "open with no episode list at all — now list their episodes and play with " +
  "SUB and DUB servers and English subtitles. Posters and episode stills are " +
  "fitted to their real 2:3 / 16:9 shapes instead of being cropped to a strip, " +
  "posters decode at screen size so grids load faster, subtitles sit in the " +
  "lower band of the picture instead of across the middle, and the player " +
  "folds secondary buttons into one menu on narrow screens. Home blocks ease " +
  "in as the page opens, the tutorial shows Skip and cross-fades between " +
  "steps, and saved episodes now stitch the 720p rendition by default so a " +
  "full episode is complete without arriving twice as large as it needs to be. " +
  "Build 45: English subtitles are now drawn in the player itself. Every " +
  "episode with a published English track shows soft subtitles over the video " +
  "(VTT and SRT both parse), and the CC button in the player turns them off " +
  "and back on, remembering the choice. The DUB switch and the episode rows " +
  "now agree too — a title the source says has no dub no longer badges " +
  "episodes as dubbed while the switch reads DUB · SOON. " +
  "Build 44.1: the download is signed with CamAnime's own release key instead of the Android debug certificate, which is what made the APK refuse to install. Existing installs must be removed once because the key changed. Build 45: the DUB switch and the episode rows now agree — a title the source says has no dub no longer badges episodes as dubbed while the switch reads DUB · SOON. Downloads no longer offer a resolver page as a saveable file. Build 44: downloads actually finish. A full episode is hundreds of HLS " +
  "segments, and the server spent its whole request budget measuring them " +
  "before streaming, so every saved episode arrived empty; long episodes are " +
  "now estimated and streamed in one pass instead. The player also stops " +
  "dead-ending: when every direct server refuses to initialise it moves on to " +
  "the provider's own player automatically, and episode rows print the " +
  "provider title once instead of the episode number twice. " +
  "Build 43: the original CamAnime mark is back, redrawn as vector art with the " +
  "cyan-to-violet gradient from the first logo and a matching gradient wordmark " +
  "in the header and launch intro. The home hero is now an editorial lead story " +
  "with the brand rule, format/year/episode pills and Watch now / Details " +
  "actions, and the detail banner carries the same rule and larger title. " +
  "Downloads no longer stop at 'stream-only': every server the player can open " +
  "also offers a file, built from the exact URL that server plays, so an " +
  "episode you can watch is an episode you can save. " +
  "Build 42: real episodes only. Airing shows no longer advertise their whole " +
  "planned season — the app lists an episode after the source confirms it, and " +
  "episode titles are never invented. Weekly releases are taken from the " +
  "provider's own episode index, so a 2026 show streams its newest episode " +
  "even before any database lists it. New rails no longer show unreleased " +
  "shows, and a title whose servers cannot confirm an episode says so instead " +
  "of offering a dead two-server player. Also new: the CamAnime mark, page " +
  "transitions, animated navigation, and redesigned Explore, Library and " +
  "Settings headers.";

export const WORKER_ORIGIN = "https://camanjme.camanime.workers.dev";

/**
 * Download links for the deployment answering this request.
 *
 * Every URL points at this worker (R2, then the static asset bundle). Render
 * is retired, so there is no second host to offer.
 */
export function downloadUrls(origin) {
  let base = String(origin || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+$/i.test(base)) base = WORKER_ORIGIN;
  return {
    cloudflare: `${base}/get/android`,
    primary: `${base}/get/android`,
  };
}

/**
 * The policy object the Android version gate parses
 * (`lib/core/version_gate.dart` → VersionPolicy.fromJson).
 */
export function releasePolicy(origin, build = null) {
  const urls = downloadUrls(origin);
  const known = Number.isFinite(build);
  const retired = known && build <= DISCONTINUED_BUILD;
  const unsupported = known && build < MIN_SUPPORTED_BUILD;
  return {
    status: "update_required",
    code: "APP_UPDATE_REQUIRED",
    reason: retired ? "discontinued" : unsupported ? "unsupported" : "ok",
    force_update: retired || unsupported,
    latest_version: LATEST_VERSION,
    latest_version_code: LATEST_BUILD,
    minimum_supported_version: MIN_SUPPORTED_VERSION,
    minimum_supported_version_code: MIN_SUPPORTED_BUILD,
    discontinued_at_or_below_version: DISCONTINUED_VERSION,
    discontinued_at_or_below_version_code: DISCONTINUED_BUILD,
    discontinued: retired,
    download_url: urls.primary,
    download_urls: urls,
    sha256: APK_SHA256,
    release_notes: RELEASE_NOTES,
    message: retired
      ? "CamAnime 2.7.0 and older are discontinued and can no longer stream "
        + "or download anime. Install the current CamAnime from the official "
        + "website to continue."
      : "Your CamAnime version is no longer supported. Please update from the "
        + "official website to continue.",
  };
}

/** True when a reported build must be refused. */
export function buildIsBlocked(build) {
  return Number.isFinite(build) && build < MIN_SUPPORTED_BUILD;
}
