/**
 * Render-independent metadata backup (Kitsu).
 *
 * AniList's GraphQL endpoint refuses Cloudflare egress (403) often enough that
 * the catalogue must not depend on a single host — and it must not depend on
 * the Render deployment either. Kitsu publishes the same anime with an explicit
 * `anilist/anime` mapping, so every backed-up entry keeps its AniList id and
 * therefore the same `/anime/<id>` and `/watch/<id>/<ep>` links. The mapping is
 * requested inline (`include=mappings`), so one call returns a whole rail.
 *
 * Only fields Kitsu actually publishes are filled. Genres and streaming
 * episodes stay empty rather than invented, and titles without an AniList
 * mapping are skipped so links never point at the wrong show.
 */
import { boundDb } from "./anilist.js";

const BASE = "https://kitsu.io/api/edge";
const UA = "CamAnime/2.18 (+https://camanjme.camanime.workers.dev)";
const MEMO = new Map();
const MEMO_TTL = 10 * 60 * 1000;
const KEEP_SECONDS = 30 * 24 * 60 * 60;
/** Kitsu rejects page[limit] above 20 with a 400 rather than capping it. */
const PAGE_MAX = 20;

async function kitsu(path) {
  const memo = MEMO.get(path);
  if (memo && Date.now() - memo.at < MEMO_TTL) return memo.data;
  try {
    const res = await fetch(BASE + path, {
      headers: { accept: "application/vnd.api+json", "user-agent": UA },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    MEMO.set(path, { at: Date.now(), data });
    return data;
  } catch {
    return null;
  }
}

async function dbGet(key) {
  const d1 = boundDb();
  if (!d1) return null;
  try {
    const row = await d1
      .prepare("SELECT body FROM edge_cache WHERE key = ?1 AND t > ?2")
      .bind(key, Math.floor(Date.now() / 1000) - KEEP_SECONDS)
      .first();
    return row?.body ? JSON.parse(row.body) : null;
  } catch {
    return null;
  }
}

async function dbPut(key, value) {
  const d1 = boundDb();
  if (!d1) return;
  try {
    await d1
      .prepare(
        "INSERT INTO edge_cache(key, body, t) VALUES (?1, ?2, ?3) " +
          "ON CONFLICT(key) DO UPDATE SET body = excluded.body, t = excluded.t",
      )
      .bind(key, JSON.stringify(value), Math.floor(Date.now() / 1000))
      .run();
  } catch {
    // A cache write must never fail the fallback.
  }
}

/** The AniList id attached to a Kitsu entry, or null when it has none. */
function anilistIdOf(item, included) {
  const relations = item?.relationships?.mappings?.data || [];
  const wanted = new Set(relations.map((rel) => String(rel.id)));
  for (const entry of included || []) {
    if (entry?.type !== "mappings" || !wanted.has(String(entry.id))) continue;
    const attrs = entry.attributes || {};
    if (!String(attrs.externalSite || "").toLowerCase().startsWith("anilist")) continue;
    const id = Number(attrs.externalId);
    if (Number.isFinite(id) && id > 0) return id;
  }
  return null;
}

const FORMATS = { TV: "TV", MOVIE: "MOVIE", OVA: "OVA", ONA: "ONA", SPECIAL: "SPECIAL", MUSIC: "MUSIC" };
const STATUSES = {
  current: "RELEASING",
  finished: "FINISHED",
  tba: "NOT_YET_RELEASED",
  unreleased: "NOT_YET_RELEASED",
  upcoming: "NOT_YET_RELEASED",
};

/** One Kitsu anime record in the AniList shape the pages and app already read. */
/**
 * Kitsu signs original uploads with a 15-minute Backblaze URL. Those expire
 * while the HTML that embeds them is still cached, and the originals are
 * multi-megabyte — one of them was the 1.36 MB hero image behind a 3 s LCP.
 * The CDN variants (media.kitsu.app) are small and stable, so prefer them.
 */
function stableImage(...urls) {
  const list = urls.filter((u) => typeof u === "string" && /^https?:\/\//.test(u));
  return list.find((u) => !/X-Amz-Signature/i.test(u)) || list[0] || "";
}

export function toMedia(item, anilistId) {
  const attrs = item?.attributes || {};
  const titles = attrs.titles || {};
  const poster = attrs.posterImage || {};
  const cover = attrs.coverImage || {};
  // Kitsu returns startDate as an ISO string ("2009-04-05"), not an object, so
  // reading .year silently dropped the year from every card.
  const start = attrs.startDate;
  const year = typeof start === "string"
    ? (Number(start.slice(0, 4)) || null)
    : (start?.year ?? null);
  const subtype = String(attrs.subtype || "").toUpperCase();
  const score = Number(attrs.averageRating);
  return {
    id: anilistId,
    idMal: null,
    title: {
      english: titles.en || attrs.canonicalTitle || "",
      romaji: titles.en_jp || attrs.canonicalTitle || "",
      native: titles.ja_jp || "",
    },
    coverImage: {
      extraLarge: stableImage(poster.large, poster.original, cover.large),
      large: stableImage(poster.large, poster.original, cover.large),
      medium: stableImage(poster.medium, poster.small, poster.large),
      color: null,
    },
    // Banner art is decorative and gets preloaded on the home hero, so it must
    // be a small stable URL: the poster CDN variant, not a signed original.
    bannerImage: stableImage(cover.large, cover.original, poster.large) || null,
    format: FORMATS[subtype] || "TV",
    status: STATUSES[String(attrs.status || "").toLowerCase()] || "FINISHED",
    season: null,
    seasonYear: year,
    episodes: Number.isFinite(Number(attrs.episodeCount)) ? Number(attrs.episodeCount) : null,
    genres: [],
    averageScore: Number.isFinite(score) ? Math.round(score) : null,
    description: attrs.synopsis || "",
    trailer: null,
    synonyms: [],
    streamingEpisodes: [],
    nextAiringEpisode: null,
    metadata_source: "kitsu",
  };
}

/** Usable entries from one Kitsu list payload, paired with their AniList id. */
export function entriesFrom(payload) {
  const included = payload?.included || [];
  const out = [];
  for (const item of payload?.data || []) {
    const anilistId = anilistIdOf(item, included);
    if (!anilistId) continue;
    out.push({
      anilistId,
      kitsuId: String(item?.id || ""),
      media: toMedia(item, anilistId),
    });
  }
  return out;
}

export function animeListFrom(payload) {
  return entriesFrom(payload).map((entry) => entry.media);
}

const BROWSE_SORTS = {
  popular: "-userCount",
  trending: "-userCount",
  top_rated: "-averageRating",
  rating: "-averageRating",
  newest: "-createdAt",
  recent: "-createdAt",
  airing: "-startDate",
  oldest: "startDate",
};

const BROWSE_SUBTYPES = {
  TV: "TV",
  MOVIE: "movie",
  OVA: "OVA",
  ONA: "ONA",
  SPECIAL: "special",
  MUSIC: "music",
};

/**
 * One page of the live catalogue for Explore's endless browse.
 *
 * AniList's Page query is refused from this egress, so browse is served by
 * Kitsu with the same parameters the app already sends: sort, page, genre,
 * format and a "before this year" cutoff for older titles.
 */
export async function browseAnime({
  sort = "popular",
  page = 1,
  limit = 24,
  genre = "",
  format = "",
  yearBefore = 0,
} = {}) {
  const size = Math.max(1, Math.min(PAGE_MAX, limit | 0 || 24));
  const pageNum = Math.max(1, page | 0 || 1);
  const params = [
    `page%5Boffset%5D=${(pageNum - 1) * size}`,
    `page%5Blimit%5D=${size}`,
    `sort=${BROWSE_SORTS[String(sort || "").toLowerCase()] || "-userCount"}`,
  ];
  if (genre) {
    // Kitsu categories are slugs and case-sensitive, so "Action" -> "action".
    params.push(`filter%5Bcategories%5D=${encodeURIComponent(String(genre).toLowerCase())}`);
  }
  const subtype = BROWSE_SUBTYPES[String(format || "").toUpperCase()];
  if (subtype) params.push(`filter%5Bsubtype%5D=${subtype}`);
  const year = Number(yearBefore);
  if (Number.isFinite(year) && year > 1900) {
    // Kitsu rejects range operators on seasonYear and ignores extra values in
    // a comma list (both fall back to the first year), so ask for the single
    // season below the cutoff. Still real "older titles", just a narrower slice.
    params.push(`filter%5BseasonYear%5D=${year - 1}`);
  }
  const payload = await kitsu(`/anime?${params.join("&")}&include=mappings`);
  const entries = entriesFrom(payload);
  if (entries.length) await remember(entries);
  return entries.map((entry) => entry.media);
}

async function remember(entries) {
  await Promise.all(
    entries.map(async (entry) => {
      await dbPut(`kmap:${entry.anilistId}`, entry.kitsuId);
      await dbPut(`kcard:${entry.anilistId}`, { kitsuId: entry.kitsuId, media: entry.media });
    }),
  );
}

async function loadRail(params, limit) {
  const size = Math.max(1, Math.min(PAGE_MAX, limit | 0 || 24));
  const payload = await kitsu(`/anime?${params}&include=mappings&page%5Blimit%5D=${size}`);
  const entries = entriesFrom(payload);
  if (entries.length) await remember(entries);
  return entries.map((entry) => entry.media);
}

const RAILS = {
  // Home mirrors the AniList rails: newest airing, newest anything, classics.
  trending: ["filter%5Bstatus%5D=current&sort=-startDate", 24],
  airing: ["sort=-startDate", 18],
  classics: ["sort=-averageRating", 12],
  movies: ["filter%5Bsubtype%5D=movie&sort=-userCount", 12],
  popular: ["sort=-userCount", 18],
  top_rated: ["sort=-averageRating", 18],
  recently_added: ["sort=-createdAt", 18],
  series: ["filter%5Bsubtype%5D=TV&sort=-userCount", 12],
};

/** Home rails for the server-rendered pages: newest airing, newest, classics. */
export async function backupRails() {
  const [trending, airing, classics] = await Promise.all([
    loadRail(...RAILS.trending),
    loadRail(...RAILS.airing),
    loadRail(...RAILS.classics),
  ]);
  if (!trending.length && !airing.length && !classics.length) return null;
  return { trending, airing, classics };
}

/** The six app rails, same keys the Flutter home expects. */
export async function backupCatalogRails() {
  const [trending, popular, topRated, fresh, movies, series] = await Promise.all([
    loadRail(...RAILS.trending),
    loadRail(...RAILS.popular),
    loadRail(...RAILS.top_rated),
    loadRail(...RAILS.recently_added),
    loadRail(...RAILS.movies),
    loadRail(...RAILS.series),
  ]);
  if (!trending.length && !popular.length && !topRated.length) return null;
  return {
    trending,
    popular,
    top_rated: topRated,
    recently_added: fresh,
    movies,
    series,
  };
}

export async function backupSearchMedia(q, limit = 36) {
  const text = String(q || "").trim();
  if (!text) return [];
  // A larger request is a 400 from Kitsu, which used to empty every search.
  const size = Math.max(1, Math.min(PAGE_MAX, limit | 0 || PAGE_MAX));
  const payload = await kitsu(
    `/anime?filter%5Btext%5D=${encodeURIComponent(text)}&include=mappings&page%5Blimit%5D=${size}`,
  );
  const entries = entriesFrom(payload);
  if (entries.length) await remember(entries);
  return entries.map((entry) => entry.media);
}

/**
 * Details for an AniList id from the offline metadata seed.
 *
 * AniList answers this deployment's egress with 403 and Kitsu cannot map an
 * AniList id back to its own record, so titles are resolved from this machine
 * (where AniList is reachable) and stored in D1 by `tools/seed-metadata.py`.
 * The seed is a cache, never a source of invented data.
 */
export async function seededDetails(id) {
  const row = await dbGet(`ameta:${Number(id)}`);
  return row?.media || null;
}

/**
 * One anime's episode index from Kitsu.
 *
 * The anime record carries no per-episode data, and an airing show has no
 * episodeCount, which left new and ongoing titles with an empty episode guide.
 * Kitsu keeps the aired episodes on `/anime/<id>/episodes`, so that is where
 * the list comes from. Episodes dated in the future are skipped so a scheduled
 * release is never listed as watchable.
 */
const EPISODE_PAGES_KEPT = 5;
const EPISODE_TOTAL_TTL = 12 * 60 * 60 * 1000;

function kitsuEpisodePage(kitsuId, offset) {
  return kitsu(
    `/anime/${kitsuId}/episodes?page%5Blimit%5D=${PAGE_MAX}&page%5Boffset%5D=${offset}&sort=number`,
  );
}

/**
 * Last episode number Kitsu actually titles.
 *
 * `meta.count` overstates long-running series: One Piece's index has 1410 rows
 * but only ~1115 with a title, the rest are untitled placeholders. The old code
 * asked for 24 episodes, stopped after 40 and called that "the released list",
 * so a 1000-episode show advertised 40. The titled rows are contiguous, so a
 * binary search finds the end in ~8 requests; the answer is cached in D1 for
 * half a day so a title page does not pay for it on every visit.
 */
async function kitsuEpisodeTotal(kitsuId, count) {
  if (!count) return { total: 0, at: null };
  if (count <= PAGE_MAX * EPISODE_PAGES_KEPT) return { total: count, at: null };
  const cacheKey = `kep:${kitsuId}`;
  const cached = await dbGet(cacheKey);
  if (cached && cached.count === count && Date.now() - cached.at < EPISODE_TOTAL_TTL) {
    return { total: cached.total, at: cached.airAt || null };
  }
  const pages = Math.ceil(count / PAGE_MAX);
  let lo = 0;
  let hi = pages - 1;
  let lastTitled = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const rows = (await kitsuEpisodePage(kitsuId, mid * PAGE_MAX))?.data || [];
    const titled = rows.some(
      (row) => row?.attributes?.canonicalTitle || row?.attributes?.airdate,
    );
    if (titled) {
      lastTitled = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const rows = (await kitsuEpisodePage(kitsuId, lastTitled * PAGE_MAX))?.data || [];
  const numbered = rows.filter((row) => Number.isFinite(Number(row?.attributes?.number)));
  const total = numbered.length
    ? Math.max(...numbered.map((row) => Number(row.attributes.number)))
    : Math.max(1, lastTitled * PAGE_MAX);
  const lastRow = numbered.find((row) => Number(row.attributes.number) === total) || numbered[numbered.length - 1];
  const stamp = Date.parse(lastRow?.attributes?.airdate || "");
  const airAt = Number.isFinite(stamp) ? Math.floor(stamp / 1000) : null;
  await dbPut(cacheKey, { total, count, airAt, at: Date.now() });
  return { total, at: airAt };
}

async function kitsuEpisodes(kitsuId, want) {
  const size = PAGE_MAX;
  const pages = Math.max(1, Math.min(EPISODE_PAGES_KEPT, Math.ceil((want || 24) / size)));
  const now = Math.floor(Date.now() / 1000);
  const aired = [];
  const scheduled = [];
  let indexCount = 0;
  for (let page = 1; page <= pages; page++) {
    const payload = await kitsuEpisodePage(kitsuId, (page - 1) * size);
    const rows = payload?.data || [];
    indexCount = Math.max(indexCount, Number(payload?.meta?.count) || 0);
    for (const row of rows) {
      const attrs = row?.attributes || {};
      const airtime = Date.parse(attrs.airdate || "");
      const at = Number.isFinite(airtime) ? Math.floor(airtime / 1000) : null;
      const n = Number(attrs.number) || aired.length + 1;
      if (at && at > now) {
        // A scheduled episode is never listed as watchable, but its airtime is
        // exactly what the "next episode" countdown needs.
        scheduled.push({ n, at });
        continue;
      }
      aired.push({
        n,
        title: attrs.canonicalTitle || attrs.titles?.en || "",
        thumbnail: attrs.thumbnail?.original || attrs.thumbnail?.large || "",
        at,
      });
    }
    const count = Number(payload?.meta?.count) || 0;
    if (!rows.length || aired.length >= count) break;
  }
  scheduled.sort((a, b) => a.at - b.at);
  const { total, at } = await kitsuEpisodeTotal(kitsuId, indexCount || aired.length);
  return { aired, next: scheduled[0] || null, total, airAt: at };
}

/** Fill the episode guide from the Kitsu index when the card carries none. */
async function withEpisodes(media, kitsuId) {
  if (!kitsuId || (media.streamingEpisodes || []).length) return media;
  const { aired, next, total, airAt } = await kitsuEpisodes(kitsuId, Math.max(Number(media.episodes) || 0, 24));
  if (!aired.length && !next) return media;
  const last = aired[aired.length - 1] || null;
  const confirmed = Math.max(Number(media.episodes) || 0, Number(total) || 0, aired.length);
  return {
    ...media,
    // Every episode number the source confirms, including the ones past the
    // metadata window the grid fetches. Pages size their lists from this.
    episodeTotal: confirmed,
    // Airing schedule: clients show "next episode in …" for an ongoing show and
    // the last aired date when there is nothing scheduled.
    nextAiringEpisode: media.nextAiringEpisode || (next ? { episode: next.n, airingAt: next.at } : null),
    // The air date itself is often missing on Kitsu for a brand-new show; the
    // episode number is still real, so clients can say "EP 22 is out" instead of
    // inventing a timestamp.
    lastAiredEpisode: confirmed
      ? { episode: confirmed, airingAt: confirmed === aired.length ? (last?.at || null) : (airAt || null) }
      : null,
    // The page renders one entry per streamingEpisodes entry, so the index
    // length is what makes the episode grid appear at all.
    streamingEpisodes: aired.map((ep) => ({
      title: ep.title || `Episode ${ep.n}`,
      thumbnail: ep.thumbnail,
      url: "",
      site: "kitsu",
    })),
    episodes: confirmed,
  };
}

/** Details for an AniList id, from the stored Kitsu card and its mapping. */
export async function backupDetails(id) {
  const row = await dbGet(`kcard:${id}`);
  if (!row?.media) return null;
  // The card already carries the whole anime record — refetching it only added
  // a second round trip to every title page. The episode index is the one thing
  // the card cannot hold (it changes weekly), so that is the only extra call.
  return withEpisodes(row.media, row.kitsuId);
}
