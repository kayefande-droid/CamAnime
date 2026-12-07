/**
 * Mobile app API, served entirely by this worker.
 *
 * The Flutter build calls /api/v1/* and /api/episode-sources/*; those routes
 * exist on the Flask/Render deployment. Serving them here means an app pointed
 * at this worker never needs the Render origin at all.
 *
 * Everything below is AniList GraphQL + this deployment's own D1/R2. There is
 * no fetch to camanime.onrender.com anywhere in this file, and no fallback to
 * it if a lookup fails.
 */
import { json } from "./util.js";
import { getComments } from "./api.js";
import { alQuery } from "./anilist.js";
import { backupCatalogRails, backupSearchMedia, backupDetails, seededDetails, browseAnime } from "./metadata-backup.js";
import {
  episodeBundle,
  anikotoEpisodes,
  anikotoFindBestSlug,
  providerEpisodeIndex,
} from "./providers.js";
import { route as mediaRoute } from "./media.js";
import {
  APK_SHA256,
  LATEST_BUILD,
  LATEST_VERSION,
  MIN_SUPPORTED_BUILD,
  MIN_SUPPORTED_VERSION,
  RELEASE_NOTES,
  buildIsBlocked,
  downloadUrls,
  releasePolicy,
} from "./release.js";

const CARD_FIELDS = `
  id
  title { romaji english native }
  coverImage { extraLarge large medium color }
  bannerImage
  format
  status
  season
  seasonYear
  episodes
  genres
  averageScore
  popularity
  rankings { rank type allTime }
  description
  trailer { id site }
`;

/** Query result only; coalescing, 429 retries and caching live in anilist.js. */
const al = async (query, variables = {}) =>
  (await alQuery(query, variables, { ttl: 900 })).data;

function stripHtml(value) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

/** One AniList media object -> the card shape the app renders. */
export function card(m) {
  const t = m?.title || {};
  const trailer =
    String(m?.trailer?.site || "").toLowerCase() === "youtube" &&
    /^[A-Za-z0-9_-]{11}$/.test(String(m?.trailer?.id || ""))
      ? String(m.trailer.id)
      : "";
  return {
    id: String(m?.id ?? ""),
    title: t.english || t.romaji || t.native || "Untitled",
    romaji: t.romaji || "",
    native: t.native || "",
    image: m?.coverImage?.extraLarge || m?.coverImage?.large || m?.coverImage?.medium || "",
    banner: m?.bannerImage || "",
    format: m?.format || "",
    status: m?.status || "",
    season: m?.season || "",
    year: m?.seasonYear ?? null,
    episodes: m?.episodes ?? null,
    genres: m?.genres || [],
    score: m?.averageScore ?? null,
    popularity: m?.popularity ?? null,
    // Source-published ranks only: rated / popular / trending. Missing entries
    // stay null so the app can omit the badge instead of inventing a position.
    ranks: {
      rated: (m?.rankings || []).find((r) => r?.type === "RATED")?.rank ?? null,
      popular: (m?.rankings || []).find((r) => r?.type === "POPULAR")?.rank ?? null,
      trending: (m?.rankings || []).find((r) => r?.type === "TRENDING")?.rank ?? null,
      source: "AniList",
    },
    synopsis: stripHtml(m?.description),
    trailer_id: trailer,
  };
}

/**
 * All six home rails in ONE request. Six parallel queries per launch was the
 * main source of AniList 429s from the app; one aliased document is one hit
 * on the rate limit and one cache entry.
 */
async function catalogHomeLive() {
  const data = await al(`query{
    trending: Page(perPage:24){media(type:ANIME,sort:TRENDING_DESC,isAdult:false){${CARD_FIELDS}}}
    popular: Page(perPage:18){media(type:ANIME,sort:POPULARITY_DESC,isAdult:false){${CARD_FIELDS}}}
    topRated: Page(perPage:18){media(type:ANIME,sort:SCORE_DESC,isAdult:false){${CARD_FIELDS}}}
    fresh: Page(perPage:18){media(type:ANIME,sort:ID_DESC,isAdult:false){${CARD_FIELDS}}}
    movies: Page(perPage:12){media(type:ANIME,sort:POPULARITY_DESC,format:MOVIE,isAdult:false){${CARD_FIELDS}}}
    series: Page(perPage:12){media(type:ANIME,sort:POPULARITY_DESC,format:TV,isAdult:false){${CARD_FIELDS}}}
  }`);
  const pick = (rows) => (rows?.media || []).map(card);
  const trendingRows = pick(data?.trending);
  return {
    trending: trendingRows,
    popular: pick(data?.popular),
    top_rated: pick(data?.topRated),
    recently_added: pick(data?.fresh),
    movies: pick(data?.movies),
    series: pick(data?.series),
    featured: trendingRows[0] || null,
  };
}

/**
 * Home rails with a Render-independent backup.
 *
 * AniList is the source of truth; when it refuses this egress and no stored
 * copy exists, Kitsu answers with the same AniList ids, so cards keep their
 * links and the app still launches with a full catalogue.
 */
export async function catalogHome() {
  try {
    return await catalogHomeLive();
  } catch (err) {
    const rails = await backupCatalogRails();
    if (!rails) throw err;
    const pick = (rows) => (rows || []).map(card);
    const trending = pick(rails.trending);
    return {
      trending,
      popular: pick(rails.popular),
      top_rated: pick(rails.top_rated),
      recently_added: pick(rails.recently_added),
      movies: pick(rails.movies),
      series: pick(rails.series),
      featured: trending[0] || null,
    };
  }
}

/** Provider dub flags live for six hours, same TTL as the Flask cache. */
const DUB_TTL_SECONDS = 6 * 60 * 60;
const DUB_MEMO = new Map();

const dubCacheUrl = (id) => `https://dub-cache.camanime.internal/v1/${id}`;

/**
 * Dub episodes exactly as the provider's episode index lists them.
 *
 * Anikoto stamps every row with data-sub / data-dub, so a title is dubbed only
 * when at least one episode really has a dub track; the numbers are kept so
 * episode rows can badge only the episodes that exist in that audio.
 */
export function dubFlags(episodes) {
  const rows = Array.isArray(episodes) ? episodes : [];
  if (!rows.length) return { dub: null, sub: null, dub_episodes: [], source: "anikoto" };
  const dub_episodes = rows
    .filter((ep) => ep?.has_dub && /^\d+(\.\d+)?$/.test(String(ep?.num ?? "")))
    .map((ep) => Math.trunc(Number(ep.num)))
    .sort((a, b) => a - b);
  return {
    dub: dub_episodes.length > 0,
    sub: rows.some((ep) => Boolean(ep?.has_sub)),
    dub_episodes,
    source: "anikoto",
  };
}

async function readDubCache(id) {
  const memo = DUB_MEMO.get(id);
  if (memo && Date.now() - memo.at < DUB_TTL_SECONDS * 1000) return memo.flags;
  if (typeof caches === "undefined") return null;
  try {
    const hit = await caches.default.match(dubCacheUrl(id));
    if (!hit) return null;
    const flags = await hit.json();
    DUB_MEMO.set(id, { at: Date.now(), flags });
    return flags;
  } catch {
    return null;
  }
}

async function writeDubCache(id, flags) {
  DUB_MEMO.set(id, { at: Date.now(), flags });
  if (typeof caches === "undefined") return;
  try {
    await caches.default.put(
      dubCacheUrl(id),
      new Response(JSON.stringify(flags), {
        headers: {
          "content-type": "application/json",
          "cache-control": `max-age=${DUB_TTL_SECONDS}`,
        },
      }),
    );
  } catch {
    // Caching is best effort; the answer is still correct without it.
  }
}

/**
 * Episode bundles are the thing a visitor waits on before a server chip
 * appears, so they are cached at the edge and coalesced inside an isolate.
 * A repeat open, and the prefetch fired while the watch page loads, both land
 * on this copy instead of re-scraping three providers.
 */
const SOURCE_TTL_SECONDS = 15 * 60;
const SOURCE_MEMO = new Map();
const SOURCE_INFLIGHT = new Map();

// v4: bundles now carry `playable`/`unverified`, so the app can tell a real
// source from a backup embed. The version segment retires cached bundles that
// still present a dead two-server chooser as if it were playable.
function sourceCacheUrl(id, ep, audio) {
  return new Request(`https://ca-cache.internal/v4/episode-sources/${id}/${ep}?audio=${audio}`);
}

async function readSourceCache(id, ep, audio) {
  const memoKey = `${id}:${ep}:${audio}`;
  const memo = SOURCE_MEMO.get(memoKey);
  if (memo && Date.now() - memo.at < SOURCE_TTL_SECONDS * 1000) return memo.body;
  if (typeof caches === "undefined" || !caches.default) return null;
  try {
    const hit = await caches.default.match(sourceCacheUrl(id, ep, audio));
    if (!hit) return null;
    const body = await hit.text();
    SOURCE_MEMO.set(memoKey, { at: Date.now(), body });
    return body;
  } catch {
    return null;
  }
}

async function writeSourceCache(id, ep, audio, body) {
  SOURCE_MEMO.set(`${id}:${ep}:${audio}`, { at: Date.now(), body });
  if (typeof caches === "undefined" || !caches.default) return;
  try {
    await caches.default.put(
      sourceCacheUrl(id, ep, audio),
      new Response(body, {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": `public, max-age=${SOURCE_TTL_SECONDS}`,
        },
      }),
    );
  } catch {
    // Caching is an optimisation; the answer is still correct without it.
  }
}

/** JSON body for /api/episode-sources, answered from the edge when possible. */
export async function cachedEpisodeSources(env, id, ep, audio = "sub") {
  const n = Math.max(1, ep | 0);
  const cached = await readSourceCache(id, n, audio);
  if (cached) return cached;

  const key = `v4:${id}:${n}:${audio}`;

  // D1 keeps a resolved bundle for a day, so an edge eviction or a suspended
  // Render does not send the next visitor back through the scrapers.
  const stored = await readD1Mirror(env, `src:${key}`);
  if (stored) {
    const body = JSON.stringify(stored);
    await writeSourceCache(id, n, audio, body);
    return body;
  }

  const pending = SOURCE_INFLIGHT.get(key);
  if (pending) return pending;

  const task = (async () => {
    const bundle = await episodeSources(id, n, audio);
    if (!bundle) return null;
    const body = JSON.stringify(bundle);
    await writeSourceCache(id, n, audio, body);
    await writeD1Mirror(env, `src:${key}`, body);
    return body;
  })();
  SOURCE_INFLIGHT.set(key, task);
  try {
    return await task;
  } finally {
    SOURCE_INFLIGHT.delete(key);
  }
}

/** Warm the cache for the episode a watch page is about to request. */
export async function warmEpisode(env, id, ep, audio = "sub") {
  try {
    await cachedEpisodeSources(env, id, ep, audio);
  } catch {
    // Prefetching is best effort; the player's own request still works.
  }
}

/**
 * `/api/v1/dub-availability` for up to 24 ids, matching the Flask payload.
 * Unknown answers are omitted instead of reported as "no dub" so the app
 * never hides a dub it has not checked.
 */
export async function dubAvailability(ids, opts = {}) {
  const availability = {};
  const missing = [];
  for (const id of ids) {
    const cached = await readDubCache(id);
    if (cached) availability[String(id)] = cached;
    else missing.push(id);
  }
  // Cards only stamp what the server already knows, so a home page never waits
  // on 24 provider probes just to draw a badge.
  if (opts.cachedOnly) {
    // Same envelope as the full answer, so one client parser handles both.
    return {
      status: "success",
      availability,
      note: "cached flags only; unchecked titles are omitted, not reported as undubbed.",
    };
  }

  if (missing.length) {
    // AniList is blocked from this egress, so the bulk title query used to come
    // back empty and every id was reported as "unknown" — which the app renders
    // as DUB · SOON even for a title the provider dubs heavily. Titles are now
    // resolved through the same catalogue chain the pages use.
    const titlesById = new Map();
    try {
      const data = await al(
        `query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){id title{romaji english native} synonyms}}}`,
        { ids: missing },
      );
      for (const media of data?.Page?.media || []) {
        const titles = [media?.title?.english, media?.title?.romaji, media?.title?.native, ...(media?.synonyms || [])]
          .filter((t) => typeof t === "string" && t.trim());
        titlesById.set(Number(media?.id), titles);
      }
    } catch {
      // Fall through to the catalogue lookup per id.
    }

    const resolve = async (id) => {
      try {
        let titles = titlesById.get(id) || [];
        if (!titles.length) {
          const anime = await animeDetails(id);
          titles = [anime?.title, anime?.romaji, anime?.native, anime?.title_romaji, ...(anime?.synonyms || [])]
            .filter((t) => typeof t === "string" && t.trim());
        }
        if (!titles.length) return [id, null];
        const slug = await anikotoFindBestSlug(titles);
        if (slug) {
          const flags = dubFlags(await anikotoEpisodes(slug));
          if (flags.dub) return [id, flags];
        }
      } catch {
        // Fall through to the episode bundle below.
      }
      // Last resort: the exact bundle the player streams. If the provider
      // serves an English track for episode 1 the title is dubbed, whatever
      // its episode index says.
      try {
        const bundle = await episodeSources(id, 1, "dub");
        const servers = (bundle?.servers || []).filter(
          (s) => String(s?.audio || "").toLowerCase() === "dub",
        );
        if (servers.length) {
          return [id, { dub: true, sub: true, dub_episodes: [1], source: "episode-sources" }];
        }
      } catch {
        // Unknown stays unknown.
      }
      return [id, null];
    };

    // Four at a time keeps provider pressure equal to the Render worker pool.
    for (let i = 0; i < missing.length; i += 4) {
      const batch = await Promise.all(missing.slice(i, i + 4).map(resolve));
      for (const [id, flags] of batch) {
        if (!flags || flags.dub === null) continue;
        await writeDubCache(id, flags);
        availability[String(id)] = flags;
      }
    }
  }

  return {
    status: "success",
    availability,
    note: "dub/dub_episodes come from the streaming provider's own episode index; a title missing here is unknown, not confirmed undubbed.",
  };
}

async function searchLive(q, limit = 36) {
  const data = await al(
    `query($s:String){Page(perPage:${Math.max(1, Math.min(50, limit | 0 || 36))}){media(type:ANIME,search:$s,isAdult:false,sort:SEARCH_MATCH){${CARD_FIELDS}}}}`,
    { s: q }
  );
  return (data?.Page?.media || []).map(card);
}

async function animeDetailsLive(id) {
  const data = await al(
    `query($id:Int){Media(id:$id,type:ANIME){idMal ${CARD_FIELDS} synonyms
      streamingEpisodes { title thumbnail url site }
      nextAiringEpisode { episode airingAt }
      relations { edges { relationType node { id type title{romaji english} coverImage{large} format episodes } } }
    }}`,
    { id: Number(id) || 0 }
  );
  const m = data?.Media;
  if (!m) return null;
  const base = card(m);
  const seasons = (m.relations?.edges || [])
    .filter((e) => e?.node?.type === "ANIME")
    .map((e) => ({
      id: String(e.node.id),
      title: e.node.title?.english || e.node.title?.romaji || "Untitled",
      image: e.node.coverImage?.large || "",
      relation: e.relationType || "",
      episodes: e.node.episodes ?? null,
      format: e.node.format || "",
    }));
  // `m.episodes` is the planned length. While a show airs, the next episode
  // number is the only evidence of how many are actually out.
  const aired = (m.streamingEpisodes || []).length;
  const nextEpisode = Number(m.nextAiringEpisode?.episode);
  const releasing = String(m.status || "") === "RELEASING";
  const released = releasing
    ? (nextEpisode > 1 ? nextEpisode - 1 : aired)
    : (String(m.status || "") === "NOT_YET_RELEASED" ? 0 : (Number(m.episodes) || aired || null));
  return {
    ...base,
    mal_id: m.idMal ?? null,
    title_romaji: base.romaji,
    // Alternate names the providers publish their copy under; the episode
    // sources lookup matches Anikoto by any of them.
    synonyms: (m.synonyms || []).filter(Boolean),
    seasons,
    next_airing: m.nextAiringEpisode || null,
    last_aired: null,
    episode_count: released || null,
    latest_ep: released || null,
    streaming_metadata: (m.streamingEpisodes || []).map((se, i) => ({
      episode: i + 1,
      // AniList publishes real titles; a missing one stays missing rather than
      // being replaced by the episode number, which read as a fake title.
      title: se.title || "",
      image: se.thumbnail || "",
      site: se.site || "",
      url: se.url || "",
    })),
  };
}

/** Search that survives an AniList block via the Kitsu backup. */
export async function search(q, limit = 36) {
  try {
    return await searchLive(q, limit);
  } catch (err) {
    const media = await backupSearchMedia(q, limit);
    if (media.length) return media.map(card);
    throw err;
  }
}

/** The app payload for one Kitsu card, including its episode index. */
function detailsFromBackup(media) {
    const base = card(media);
    return {
      ...base,
      mal_id: null,
      title_romaji: base.romaji,
      synonyms: [],
      seasons: [],
      next_airing: media.nextAiringEpisode || null,
      // Kitsu often has no airdate for a brand-new show; the published episode
      // count is still real, so the app can say "EP 22 is out".
      last_aired: media.lastAiredEpisode ||
        ((media.streamingEpisodes || []).length
          ? { episode: (media.streamingEpisodes || []).length, airingAt: null }
          : null),
      // backupDetails fills this from Kitsu's episode index; an empty list here
      // used to drop the whole episode guide for every block-served title.
      // `episodeTotal` is the last confirmed episode number, so a long-running
      // show reports its real length instead of the metadata window (40).
      episode_count:
        Number(media.episodeTotal) || Number(base.episodes) || (media.streamingEpisodes || []).length || null,
      latest_ep:
        Number(media.lastAiredEpisode?.episode) || Number(media.episodeTotal) ||
        (media.streamingEpisodes || []).length || null,
      streaming_metadata: (media.streamingEpisodes || []).map((se, i) => ({
        episode: i + 1,
        title: se.title || "",
        image: se.thumbnail || "",
        site: se.site || "",
        url: se.url || "",
      })),
      metadata_source: "kitsu",
    };
}

/**
 * Title details for the player. Falls back to the Kitsu card kept in D1, which
 * still carries the AniList id and the names the providers match on.
 */
export async function animeDetails(id) {
  let live = null;
  let liveError = null;
  try {
    live = await animeDetailsLive(id);
  } catch (err) {
    liveError = err;
  }
  // AniList can answer with the card but no episode index, which used to be
  // returned verbatim: the app then said "no episode list" for a title whose
  // Kitsu card carries the real list. Fill the guide instead of dropping it.
  const hasGuide = Boolean(
    live && ((live.streaming_metadata || []).length || live.episode_count),
  );
  if (live && hasGuide) return live;
  const media = (await backupDetails(id)) || (await seededDetails(id));
  if (!media) {
    if (live) return live;
    throw liveError;
  }
  let filled = detailsFromBackup(media);
  // A weekly show can have no dated episode anywhere in metadata while its
  // provider already carries the latest release. Ask the provider before
  // telling the app there is nothing to watch.
  if (!(filled.streaming_metadata || []).length &&
      String(filled.status || "") !== "FINISHED") {
    const index = await providerEpisodeIndex({
      titles: [filled.title, filled.romaji, filled.native, ...(filled.synonyms || [])],
      anilistId: Number(id) || 0,
    }).catch(() => null);
    if (index?.episodes?.length) {
      const last = index.episodes[index.episodes.length - 1].num;
      filled = {
        ...filled,
        episode_count: last,
        latest_ep: last,
        last_aired: filled.last_aired || { episode: last, airingAt: null },
        streaming_metadata: index.episodes.map((e) => ({
          episode: e.num,
          title: e.title || "",
          image: "",
          site: index.source,
          url: "",
        })),
        metadata_source: index.source,
      };
    }
  }
  if (!live) return filled;
  return {
    ...live,
    episodes: filled.episodes,
    episode_count: filled.episode_count,
    latest_ep: filled.latest_ep,
    last_aired: filled.last_aired,
    next_airing: live.next_airing || filled.next_airing,
    streaming_metadata: filled.streaming_metadata,
  };
}

/**
 * Episode sources: the ported AnimeHeaven/Anikoto/Kiwi extractors run here, in
 * this worker, and every returned mp4/HLS URL is proxied so the CDN's Referer
 * checks pass. If no extractor resolves a real file, official AniList episode
 * pages are offered instead — a URL is never invented.
 */
export async function episodeSources(id, ep, audio = "sub") {
  const n = Math.max(1, ep | 0);
  let anime = null;
  try {
    anime = await animeDetails(id);
  } catch {
    // An id the catalogue cannot resolve (or an AniList 403 with no stored
    // card) used to 500 the endpoint, which the app reports as "could not
    // reach streaming servers". An empty bundle is the honest answer.
    anime = null;
  }
  if (!anime) {
    return {
      anime_id: String(id),
      anilist_id: Number(id) || 0,
      episode: n,
      audio,
      requested_audio: audio,
      audio_fallback: false,
      servers: [],
      downloads: [],
      active_server: null,
      extraction: "unresolved",
      note: "No catalogue entry for this id, so no provider could be matched.",
    };
  }
  const titles = [
    anime.title,
    anime.romaji,
    anime.native,
    ...(anime.synonyms || []),
  ].filter(Boolean);
  const bundle = await episodeBundle({
    anilistId: Number(id) || 0,
    epNum: n,
    titles: titles.length ? titles : [`Anime ${id}`],
    malId: anime.mal_id || null,
    preferredAudio: audio,
  });

  const playable = bundle.servers.some(
    (server) => server.playback_mode === "mp4" || server.playback_mode === "hls"
  );

  if (!playable) {
    const rows = anime.streaming_metadata || [];
    const current = rows[n - 1];
    if (current && current.url) {
      bundle.servers.push({
        id: "anilist-official",
        name: current.site || "Official stream",
        provider: "anilist",
        audio,
        playback_mode: "iframe",
        stream_url: current.url,
        quality: "",
        subtitles: [],
        badge: "OFFICIAL",
      });
      bundle.active_server = bundle.active_server || bundle.servers[bundle.servers.length - 1];
    }
  }

  bundle.audio = audio;
  bundle.extraction = playable ? "scraper" : "fallback";
  return bundle;
}

export async function trailerFor(animeId, title) {
  if (animeId) {
    const anime = await animeDetails(animeId);
    if (anime?.trailer_id) return { youtube_id: anime.trailer_id, source: "anilist" };
  }
  if (!title) return { youtube_id: "", source: "none" };
  // AniList is refused from this egress, so a failed lookup must read as "no
  // trailer" rather than a 500 in the console of every watch page.
  let data = null;
  try {
    data = await al(
      `query($s:String){Page(perPage:1){media(type:ANIME,search:$s,isAdult:false){trailer{id site}}}}`,
      { s: title }
    );
  } catch {
    return { youtube_id: "", source: "none" };
  }
  const t = data?.Page?.media?.[0]?.trailer;
  const id =
    t && String(t.site).toLowerCase() === "youtube" &&
    /^[A-Za-z0-9_-]{11}$/.test(String(t.id || ""))
      ? String(t.id)
      : "";
  return { youtube_id: id, source: id ? "anilist-search" : "none" };
}

// AniList's own genre names, kept as the fallback because its GraphQL 403s on
// this worker's egress. Without this the app's Browse screen showed a 500 and
// no genre chips at all.
const GENRE_FALLBACK = [
  "Action", "Adventure", "Comedy", "Drama", "Ecchi", "Fantasy", "Horror",
  "Mahou Shoujo", "Mecha", "Music", "Mystery", "Psychological", "Romance",
  "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Thriller",
];

/** Display name -> Kitsu category slug (Kitsu spells a few differently). */
const GENRE_SLUGS = {
  "mahou shoujo": "mahou-shoujo",
  "sci-fi": "science-fiction",
  "slice of life": "slice-of-life",
};

export async function genres() {
  try {
    const data = await al(`query{GenreCollection}`);
    if (Array.isArray(data?.GenreCollection) && data.GenreCollection.length) {
      return data.GenreCollection;
    }
  } catch {
    // Blocked egress: answer from the stable list below.
  }
  return GENRE_FALLBACK;
}

export async function genreAnime(slug, limit = 36) {
  try {
    const data = await al(
      `query($g:String){Page(perPage:${Math.max(1, Math.min(50, limit | 0 || 36))}){media(type:ANIME,genre:$g,isAdult:false,sort:POPULARITY_DESC){${CARD_FIELDS}}}}`,
      { g: String(slug) }
    );
    const rows = (data?.Page?.media || []).map(card);
    if (rows.length) return rows;
  } catch {
    // Fall through to the Kitsu category browse.
  }
  const key = String(slug || "").trim().toLowerCase();
  const media = await browseAnime({ genre: GENRE_SLUGS[key] || key, limit });
  return media.map(card);
}

/**
 * Router for the app's endpoints. Returns a Response, or null when the path
 * is not part of the mobile surface.
 */
/**
 * Render is retired. This was the fallback for AniList's 403 on this worker's
 * shared egress IP; with the mirror gone, metadata reads go straight to the
 * D1/Kitsu backup instead of waiting on a host that no longer exists.
 */
const MIRROR_ORIGIN = "";
const MIRROR_TTL = 600;

async function readMirrorCache(request) {
  if (typeof caches === "undefined" || !caches.default) return null;
  try {
    const hit = await caches.default.match(new Request(request.url));
    return hit || null;
  } catch {
    return null;
  }
}

/** Payloads survive a sleeping Render instance for a day in D1. */
const D1_TTL_SECONDS = 24 * 60 * 60;

/**
 * D1 is the long-lived layer behind the edge cache: the Render free instance
 * sleeps when idle, and a cold start can take longer than a visitor waits. A
 * stored payload keeps the site browsable and is replaced on the next
 * successful fetch.
 */
async function readD1Mirror(env, key) {
  if (!env?.DB) return null;
  try {
    const row = await env.DB.prepare(
      "SELECT body, t FROM edge_cache WHERE key = ?1 AND t > ?2",
    )
      .bind(key, Math.floor(Date.now() / 1000) - D1_TTL_SECONDS)
      .first();
    return row?.body ? JSON.parse(row.body) : null;
  } catch {
    return null;
  }
}

async function writeD1Mirror(env, key, payload) {
  if (!env?.DB) return;
  try {
    await env.DB.prepare(
      "INSERT INTO edge_cache(key, body, t) VALUES (?1, ?2, ?3) " +
        "ON CONFLICT(key) DO UPDATE SET body = excluded.body, t = excluded.t",
    )
      .bind(key, payload, Math.floor(Date.now() / 1000))
      .run();
    // Opportunistic pruning keeps the table small without a cron job.
    if (Math.random() < 0.02) {
      await env.DB.prepare("DELETE FROM edge_cache WHERE t < ?1")
        .bind(Math.floor(Date.now() / 1000) - 7 * 24 * 60 * 60)
        .run();
    }
  } catch {
    // A cache write must never fail the request.
  }
}

async function mirrorFromRender(env, request, url) {
  if (!MIRROR_ORIGIN) return null;
  const key = url.pathname + url.search;
  const cached = await readMirrorCache(request);
  if (cached) return cached;

  const target = new URL(key, MIRROR_ORIGIN);
  let upstream;
  try {
    upstream = await fetch(target, {
      headers: { accept: "application/json", "user-agent": "CamAnime-Mirror/2.17.0" },
      signal: AbortSignal.timeout(9000),
    });
  } catch {
    upstream = null;
  }

  if (!upstream || !upstream.ok) {
    // Render is asleep or failing: serve the last good payload from D1.
    const stored = await readD1Mirror(env, key);
    if (!stored) return null;
    return new Response(JSON.stringify(stored), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=120, stale-while-revalidate=3600",
        "x-camanime-mirror": "d1-stale",
      },
    });
  }

  const body = await upstream.text();
  const response = new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${MIRROR_TTL}, stale-while-revalidate=3600`,
      "x-camanime-mirror": "render",
    },
  });
  if (typeof caches !== "undefined" && caches.default) {
    try {
      await caches.default.put(new Request(request.url), response.clone());
    } catch {
      // Cache is an optimisation only.
    }
  }
  try {
    JSON.parse(body);
    await writeD1Mirror(env, key, body);
  } catch {
    // Never store a non-JSON body (an HTML error page) as catalogue data.
  }
  return response;
}

async function routeLocal(env, request, url, parts) {
  const [p0, p1, p2, p3] = parts;
  if (p0 !== "api" || request.method !== "GET") return null;

  if (p1 === "proxy" || p1 === "download") {
    const media = await mediaRoute(request, url, parts);
    if (media) return media;
  }

  if (p1 === "version") {
    // Shape read by lib/core/app_updater.dart: app_version, apk_url, sha256,
    // whats_new. apk_url must live on this worker's own host — the updater
    // rejects a URL whose host differs from the configured API host.
    const app = downloadUrls(url.origin);
    return json({
      app_version: LATEST_VERSION,
      version_code: LATEST_BUILD,
      latest_version: LATEST_VERSION,
      latest_version_code: LATEST_BUILD,
      minimum_supported_version: MIN_SUPPORTED_VERSION,
      minimum_supported_version_code: MIN_SUPPORTED_BUILD,
      apk_url: app.cloudflare,
      sha256: APK_SHA256,
      whats_new: RELEASE_NOTES,
      platform: "cloudflare-workers",
      download_url: "/get/android",
      architecture: "workers+d1+r2",
    }, 200, { "cache-control": "public, max-age=60" });
  }

  // Version gate polled at launch and on resume by lib/core/version_gate.dart.
  // 200 { required, policy } when the build is allowed; 426 { ...policy }
  // when it must be refused. No binding is touched, so this answers even when
  // D1 or R2 is degraded.
  if (p1 === "app" && p2 === "ping") {
    const build = parseInt(request.headers.get("X-CamAnime-Build") || "", 10);
    const policy = releasePolicy(url.origin, build);
    const blocked = buildIsBlocked(build);
    return json(
      blocked ? policy : { required: false, policy },
      blocked ? 426 : 200,
      { "cache-control": "no-store" },
    );
  }

  if (p1 === "v1" && p2 === "dub-availability") {
    const raw = (url.searchParams.get("ids") || "").replace(/\s/g, "");
    const ids = [];
    for (const chunk of raw.split(",")) {
      if (!chunk) continue;
      if (!/^\d+$/.test(chunk)) {
        return json({ error: "ids must be a comma-separated list of anime ids." }, 400);
      }
      ids.push(Number(chunk));
    }
    if (!ids.length) return json({ error: "Provide at least one anime id." }, 400);
    if (ids.some((id) => id <= 0)) return json({ error: "Anime ids must be positive." }, 400);
    if (ids.length > 24) return json({ error: "Ask for at most 24 anime ids per call." }, 400);
    return json(await dubAvailability([...new Set(ids)], { cachedOnly: url.searchParams.get("cached") === "1" }), 200, {
      "cache-control": "public, max-age=900, stale-while-revalidate=3600",
    });
  }

  if (p1 === "v1" && p2 === "catalog" && p3 === "home") {
    return json({ catalog: await catalogHome(), offline: false });
  }

  if (p1 === "v1" && p2 === "search") {
    const q = (url.searchParams.get("q") || "").trim();
    const limit = parseInt(url.searchParams.get("limit") || "36", 10);
    if (!q) return json({ results: [] });
    return json({ results: await search(q, limit), query: q });
  }

  if (p1 === "v1" && p2 === "genres" && p3) {
    const limit = parseInt(url.searchParams.get("limit") || "36", 10);
    return json({ results: await genreAnime(decodeURIComponent(p3), limit) });
  }

  if (p1 === "v1" && p2 === "genres") {
    return json({ genres: await genres() });
  }

  if (p1 === "anime" && p2 && !p3) {
    const anime = await animeDetails(p2);
    if (!anime) return json({ error: "Anime not found" }, 404);
    return json({ anime });
  }

  // `/api/v1/anime/<id>` — read by lib/main.dart's animeInfo(). Implemented
  // here so the app never falls back to a host this deployment no longer has.
  if (p1 === "v1" && p2 === "anime" && p3) {
    // An id the edge has never cached cannot be resolved while AniList refuses
    // this egress, so answer "not found" rather than a 500 the app shows as a
    // crash. Every title reachable from browse/search is cached on first view.
    let anime = null;
    try {
      anime = await animeDetails(p3);
    } catch {
      anime = null;
    }
    if (!anime) return json({ error: "Anime not found" }, 404);
    return json({ anime });
  }

  // `/api/v1/anime` — Explore's endless browse (sort, page, genre, format,
  // year_before). Backed by the Kitsu catalogue, which this egress can reach.
  if (p1 === "v1" && p2 === "anime" && !p3) {
    const results = await browseAnime({
      sort: url.searchParams.get("sort") || "popular",
      page: parseInt(url.searchParams.get("page") || "1", 10),
      limit: parseInt(url.searchParams.get("limit") || "24", 10),
      genre: (url.searchParams.get("genre") || "").trim(),
      format: (url.searchParams.get("format") || "").trim(),
      yearBefore: parseInt(url.searchParams.get("year_before") || "", 10),
    });
    return json({ results });
  }

  if (p1 === "episode-sources" && p2) {
    const audio = (url.searchParams.get("audio") || "sub").toLowerCase() === "dub" ? "dub" : "sub";
    const ep = parseInt(p3 || "1", 10);
    const body = await cachedEpisodeSources(env, p2, ep, audio);
    if (!body) return json({ error: "Anime not found" }, 404);
    // Server lists change slowly, so a repeat open is answered from the edge
    // instead of re-scraping every provider while the player waits.
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": `public, max-age=${SOURCE_TTL_SECONDS}, stale-while-revalidate=3600`,
      },
    });
  }

  if (p1 === "trailer") {
    return json(
      await trailerFor(
        (url.searchParams.get("anime_id") || "").trim(),
        (url.searchParams.get("title") || "").trim()
      )
    );
  }

  if (p1 === "community" && p2 === "comments") {
    const animeId = (url.searchParams.get("anime_id") || "").trim();
    return getComments(env, request, animeId, url.searchParams.get("ep") || "");
  }

  return null;
}

/** True for the read-only app endpoints the mirror can reproduce. */
function mirrorable(parts) {
  const [p0, p1, p2] = parts;
  if (p0 !== "api") return false;
  if (p1 === "anime" || p1 === "episode-sources" || p1 === "trailer") return true;
  return p1 === "v1" && Boolean(p2) && p2 !== "app";
}

/**
 * Router entry point: answer from this worker when it can, and from Render
 * only when an upstream lookup (AniList) is refused. A local answer is never
 * replaced by a remote one.
 */
export async function route(env, request, url, parts) {
  let local = null;
  try {
    local = await routeLocal(env, request, url, parts);
  } catch (err) {
    if (!mirrorable(parts)) throw err;
    const mirrored = await mirrorFromRender(env, request, url);
    if (mirrored) return mirrored;
    throw err;
  }
  if (local || !mirrorable(parts)) return local;
  // Endpoints this worker does not implement itself (`/api/v1/anime/<id>`,
  // `/api/v1/anime` list) are served by Render so the app sees one surface.
  return (await mirrorFromRender(env, request, url)) || local;
}
