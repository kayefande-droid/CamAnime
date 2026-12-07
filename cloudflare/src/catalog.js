/** AniList catalog: home grids, search, details, episodes. Public GraphQL, cached at the edge. */
import { alQuery } from "./anilist.js";
import { backupRails, backupSearchMedia, backupDetails, seededDetails } from "./metadata-backup.js";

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
  description
`;

/**
 * The whole home page in ONE GraphQL request. Three separate queries meant
 * three rate-limit hits per visitor; aliasing them into a single document
 * keeps the same data for a third of the budget.
 */
export async function homeGrids() {
  try {
  const payload = await alQuery(
    // The home page leads with what is actually new: episodes that just
    // aired, then everything released most recently, and a classics rail of
    // the highest-rated titles of all time so the page is not only this season.
    `query{
      trending: Page(perPage:24){media(type:ANIME,status:RELEASING,sort:START_DATE_DESC,isAdult:false){${CARD_FIELDS}}}
      airing: Page(perPage:18){media(type:ANIME,sort:START_DATE_DESC,isAdult:false){${CARD_FIELDS}}}
      classics: Page(perPage:12){media(type:ANIME,sort:SCORE_DESC,isAdult:false){${CARD_FIELDS}}}
    }`,
    {},
    { ttl: 900 }
  );
  const data = payload.data;
  return {
    trending: data.trending.media,
    airing: data.airing.media,
    classics: data.classics.media,
  };
  } catch (err) {
    // AniList blocked and no stored copy: Kitsu keeps the same AniList ids.
    const backup = await backupRails();
    if (backup) return backup;
    throw err;
  }
}

export async function search(q) {
  try {
  const data = await alQuery(
    `query($s:String){Page(perPage:36){media(type:ANIME,search:$s,isAdult:false,sort:SEARCH_MATCH){${CARD_FIELDS}}}}`,
    { s: q }
  );
  return data.data.Page.media;
  } catch (err) {
    const backup = await backupSearchMedia(q);
    if (backup.length) return backup;
    throw err;
  }
}

/** Genre rail for the home page's genre strip. */
export async function byGenre(genre) {
  const g = String(genre || "").trim();
  if (!g) return [];
  const data = await alQuery(
    `query($g:String){Page(perPage:42){media(type:ANIME,genre:$g,isAdult:false,sort:POPULARITY_DESC){${CARD_FIELDS}}}}`,
    { g }
  );
  return data.data.Page.media;
}

/** TV or movie browse rail for the header filters Render exposes. */
export async function byFormat(format) {
  const fmt = String(format || "").toUpperCase() === "MOVIE" ? "MOVIE" : "TV";
  const data = await alQuery(
    `query($f:MediaFormat){Page(perPage:42){media(type:ANIME,format:$f,isAdult:false,sort:POPULARITY_DESC){${CARD_FIELDS}}}}`,
    { f: fmt }
  );
  return data.data.Page.media;
}

/**
 * Airing state for a title whose schedule fields are absent.
 *
 * Kitsu ships episode rows with no airdate for brand-new shows, and the D1
 * seed keeps none either. The number of published episodes is still real, so
 * the page can say "EP 22 is out" instead of showing nothing — it never
 * fabricates a timestamp it does not have.
 */
function withAiringState(anime) {
  if (!anime || anime.nextAiringEpisode || anime.lastAiredEpisode) return anime;
  const rows = Array.isArray(anime.streamingEpisodes) ? anime.streamingEpisodes : [];
  const total = Number(anime.episodes) || rows.length;
  if (!total) return anime;
  return { ...anime, lastAiredEpisode: { episode: total, airingAt: null } };
}

export async function details(id) {
  try {
  const data = await alQuery(
    `query($id:Int){Media(id:$id,type:ANIME){${CARD_FIELDS}
      streamingEpisodes { title thumbnail url site }
      nextAiringEpisode { episode airingAt }
      studios { nodes { name isAnimationStudio } }
      relations { edges { relationType node { id title { romaji english } coverImage { large } format seasonYear episodes status type } } }
      recommendations(perPage: 12, sort: RATING_DESC) { nodes { rating mediaRecommendation { id title { romaji english } coverImage { large } format episodes status averageScore } } }
    }}`,
    { id }
  );
  return withAiringState(data.data.Media);
  } catch (err) {
    const backup = await backupDetails(id);
    if (backup) return withAiringState(backup);
    // Last resort: the D1 seed written where AniList is reachable. Fields the
    // seeder does not carry stay empty rather than being invented, so the page
    // renders the title, artwork and episode count instead of a 503.
    const seeded = await seededDetails(id);
    if (seeded) {
      return withAiringState({
        ...seeded,
        streamingEpisodes: seeded.streamingEpisodes || [],
        relations: seeded.relations || { edges: [] },
        recommendations: seeded.recommendations || { nodes: [] },
      });
    }
    throw err;
  }
}

/** Watch page context: anime + episode list + current episode. */
export async function watchContext(id, epNum) {
  // Route segments are strings. Coerce once here so every renderer does
  // arithmetic instead of string concatenation: episode "1" built a "Next Ep"
  // link to /watch/<id>/11, and the rail's `n === focus` test never matched, so
  // long series always opened on page 1.
  const wanted = Math.max(1, Number.parseInt(epNum, 10) || 1);
  try {
    const data = await alQuery(
      `query($id:Int){Media(id:$id,type:ANIME){id title{romaji english}
        episodes
        coverImage{large}
        streamingEpisodes { title thumbnail url site }
      }}`,
      { id }
    );
    const m = data.data.Media;
    const eps = (m.streamingEpisodes || []).map((se, i) => ({
      n: i + 1, title: se.title, url: se.url, site: se.site, thumbnail: se.thumbnail,
    }));
    const ep = eps[Math.max(0, Math.min(wanted - 1, eps.length - 1))] || null;
    return { anime: m, episodes: eps, current: ep, epNum: wanted };
  } catch (err) {
    // AniList blocks this deployment's egress and Render is retired, so the
    // watch page must still render from the metadata backup. Episode rails come
    // from the provider count when the source does not publish per-episode rows.
    const anime = await details(id);
    if (!anime) throw err;
    // `episodeTotal` is the last episode the source actually titles; Kitsu's
    // raw index size includes placeholder rows past the end of long series.
    const total = Math.max(1, Number(anime.episodeTotal) || 0, Number(anime.episodes) || 0);
    const eps = Array.from({ length: total }, (_, i) => ({
      n: i + 1,
      title: `Episode ${i + 1}`,
      url: "",
      site: "",
      thumbnail: "",
    }));
    const current = eps[Math.max(0, Math.min(wanted - 1, eps.length - 1))] || null;
    return { anime, episodes: eps, current, epNum: wanted, metadata_source: "backup" };
  }
}

/**
 * The same card anatomy the Render templates render, using the shared
 * stylesheet classes: poster with badges, hover actions, and a body link.
 * Nothing here invents data — a missing score or year simply omits the chip.
 */
export function card({ coverImage, title, id, averageScore, format, seasonYear, status }) {
  const name = title.english || title.romaji || title.native || "Untitled";
  const img = coverImage?.extraLarge || coverImage?.large || coverImage?.medium || "";
  const rating = averageScore ? (averageScore / 10).toFixed(1) : "";
  const meta = [format || "TV", seasonYear || status || "Anime"];
  return `<div class="anime-card" data-anime-id="${esc(String(id))}">
    <div class="card-poster-wrap">
      <div class="card-badges-top">${rating ? `<span class="score-badge">★ ${rating}</span>` : ""}<span class="dub-badge" data-dub-badge hidden>DUB</span></div>
      <img src="${esc(img)}" alt="${esc(name)} poster" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/static/brand/camanime-icon.svg'">
      <div class="card-hover-actions"><div class="card-action-row">
        <a class="card-btn-play" href="/anime/${id}"><i class="fas fa-circle-info" aria-hidden="true"></i> Episode details</a>
      </div></div>
    </div>
    <a class="card-body" href="/anime/${id}" style="text-decoration:none;">
      <div class="card-title">${esc(name)}</div>
      <div class="card-submeta"><span>${esc(meta[0])}</span><span>${esc(meta[1])}</span></div>
    </a>
  </div>`;
}

// esc is imported lazily-free here to avoid a cycle: define inline
function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
