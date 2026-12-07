/** The Kitsu backup keeps AniList ids, so links never point at the wrong show. */
import test from "node:test";
import assert from "node:assert/strict";
import { entriesFrom, animeListFrom, toMedia, backupSearchMedia, backupDetails } from "../src/metadata-backup.js";
import { bindStore } from "../src/anilist.js";

const payload = {
  data: [
    {
      id: "1",
      type: "anime",
      attributes: {
        canonicalTitle: "Cowboy Bebop",
        titles: { en: "Cowboy Bebop", en_jp: "Cowboy Bebop", ja_jp: "カウボーイビバップ" },
        subtype: "TV",
        status: "finished",
        episodeCount: 26,
        averageRating: "82.28",
        startDate: { year: 1998 },
        synopsis: "Spike Spiegel and crew.",
        posterImage: { large: "https://media.kitsu.io/poster.jpg", medium: "https://media.kitsu.io/poster-m.jpg" },
        coverImage: { large: "https://media.kitsu.io/cover.jpg" },
      },
      relationships: { mappings: { data: [{ id: "m1", type: "mappings" }, { id: "m2", type: "mappings" }] } },
    },
    {
      id: "2",
      type: "anime",
      attributes: { canonicalTitle: "Unmapped Show", subtype: "movie" },
      relationships: { mappings: { data: [{ id: "m3", type: "mappings" }] } },
    },
  ],
  included: [
    { id: "m1", type: "mappings", attributes: { externalSite: "myanimelist/anime", externalId: "1" } },
    { id: "m2", type: "mappings", attributes: { externalSite: "anilist/anime", externalId: "1" } },
    { id: "m3", type: "mappings", attributes: { externalSite: "myanimelist/anime", externalId: "999" } },
  ],
};

test("entries keep the AniList id and skip titles without one", () => {
  const entries = entriesFrom(payload);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].anilistId, 1);
  assert.equal(entries[0].kitsuId, "1");
});

test("Kitsu fields map into the AniList media shape", () => {
  const media = animeListFrom(payload)[0];
  assert.equal(media.id, 1);
  assert.equal(media.title.english, "Cowboy Bebop");
  assert.equal(media.title.native, "カウボーイビバップ");
  assert.equal(media.format, "TV");
  assert.equal(media.status, "FINISHED");
  assert.equal(media.episodes, 26);
  assert.equal(media.averageScore, 82);
  assert.equal(media.seasonYear, 1998);
  assert.equal(media.streamingEpisodes.length, 0);
  assert.equal(media.metadata_source, "kitsu");
  const movie = toMedia(payload.data[1], 42);
  assert.equal(movie.format, "MOVIE");
});

/** A D1 stub that answers the backup's edge_cache reads. */
function fakeDb(rows) {
  return {
    prepare() {
      let args = [];
      return {
        bind(...next) {
          args = next;
          return this;
        },
        async first() {
          const row = rows[args[0]];
          return row ? { body: JSON.stringify(row) } : null;
        },
        async run() {
          return { success: true };
        },
      };
    },
  };
}

/** A Kitsu card for a show that started airing, with an unconfirmed length. */
const airingCard = {
  kitsuId: "50851",
  media: toMedia(
    {
      id: "50851",
      attributes: {
        canonicalTitle: "Demon's Crest",
        titles: { en: "Devil's Crest", en_jp: "Demon's Crest" },
        subtype: "TV",
        status: "current",
        episodeCount: null,
        startDate: "2026-11-06",
        posterImage: { large: "https://media.kitsu.app/poster.jpg" },
      },
    },
    203275,
  ),
};

/** Kitsu pages untitled rows for episodes it has not aired yet. */
function kitsuEpisodeRows(numbers, { dated = [] } = {}) {
  return {
    data: numbers.map((n) => ({
      id: `ep-${n}`,
      type: "episodes",
      attributes: {
        number: n,
        canonicalTitle: dated.includes(n) ? `Real title ${n}` : null,
        airdate: dated.includes(n) ? "2026-11-06" : null,
        thumbnail: null,
      },
    })),
    meta: { count: numbers.length },
  };
}

async function withKitsu(fn) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify(kitsuEpisodeRows(Array.from({ length: 22 }, (_, i) => i + 1))), {
      status: 200,
      headers: { "content-type": "application/vnd.api+json" },
    });
  try {
    return await fn();
  } finally {
    globalThis.fetch = realFetch;
    bindStore({ DB: null });
  }
}

test("an airing show's undated, untitled rows are not released episodes", async () => {
  bindStore({ DB: fakeDb({ "kcard:203275": airingCard }) });
  const anime = await withKitsu(() => backupDetails(203275));

  // Kitsu publishes a row per planned episode before it airs. Counting them
  // made a show that started this month claim a full season was watchable.
  assert.equal(anime.streamingEpisodes.length, 0, "nothing has aired yet");
  assert.notEqual(anime.episodes, 22, "planned length is not a released count");
  assert.equal(anime.lastAiredEpisode, null);
});

test("only dated episodes count as released, and keep their real titles", async () => {
  // A distinct Kitsu id: the module memoises episode pages per id for 10 min.
  const card = { ...airingCard, kitsuId: "50852" };
  bindStore({ DB: fakeDb({ "kcard:203275": card }) });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify(kitsuEpisodeRows([1, 2, 3, 4, 5, 6, 7], { dated: [1, 2, 3] })), {
      status: 200,
      headers: { "content-type": "application/vnd.api+json" },
    });
  try {
    const anime = await backupDetails(203275);
    assert.deepEqual(
      anime.streamingEpisodes.map((ep) => ep.title),
      ["Real title 1", "Real title 2", "Real title 3"],
    );
    assert.equal(anime.lastAiredEpisode.episode, 3);
    // No invented "Episode 4" for a row Kitsu has not aired.
    assert.equal(anime.episodes, 3);
  } finally {
    globalThis.fetch = realFetch;
    bindStore({ DB: null });
  }
});

test("search sends the title to Kitsu and returns AniList-shaped media", async () => {
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (target) => {
    seen.push(String(target));
    return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const media = await backupSearchMedia("cowboy bebop", 5);
    assert.equal(media.length, 1);
    assert.equal(media[0].id, 1);
    assert.match(seen[0], /filter%5Btext%5D=cowboy%20bebop/);
    assert.match(seen[0], /include=mappings/);
  } finally {
    globalThis.fetch = realFetch;
  }
});
