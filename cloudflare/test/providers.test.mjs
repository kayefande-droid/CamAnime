import test from "node:test";
import assert from "node:assert/strict";

import {
  scoreTitle,
  generateTitleVariants,
  parseHeavenSearch,
  parseHeavenEpisodes,
  parseGateSources,
  parseAnikotoSearch,
  parseAnikotoServers,
  parseMegaplayScript,
  decryptMegaplayEnc,
  parseAnimeSugeSearch,
  parseAnimeSugeEpisodes,
  parseAnimeSugeServers,
  EXPECTED_PROVIDERS,
  missingProviders,
} from "../src/providers.js";

test("title scoring keeps the Python thresholds", () => {
  assert.equal(scoreTitle("One Piece", "One Piece"), 100);
  assert.equal(scoreTitle("One Piece", "one piece, op"), 100, "comma aliases are scored");
  assert.ok(scoreTitle("Jujutsu Kaisen", "Jujutsu Kaisen 2nd Season") < 85, "a spinoff must not score as a match");
  assert.ok(scoreTitle("Naruto", "Bleach") < 40);
});

test("title variants strip possessives, punctuation and long tails", () => {
  const variants = generateTitleVariants(["Kaguya-sama: Love is War"]);
  assert.ok(variants.includes("Kaguya-sama: Love is War"));
  assert.ok(variants.includes("Kaguya"), "the Python split also cuts on the hyphen");
  assert.ok(generateTitleVariants(["Naruto's Journey"]).includes("Naruto Journey"));
});

test("AnimeHeaven search markup is parsed", () => {
  const html = `
    <a href="anime.php?abc123"><img src="/covers/op.jpg" alt="ONE PIECE">
      <span class="fastname">ONE PIECE</span></a>
    <a href="anime.php?def456"><span class="fastname">BLEACH</span></a>`;
  const rows = parseHeavenSearch(html);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, "abc123");
  assert.equal(rows[0].title, "ONE PIECE");
  assert.equal(rows[0].image, "https://animeheaven.me/covers/op.jpg");
});

test("episode keys are read from gate calls and numbered", () => {
  const html = `
    <a href="anime.php?x" onmouseover="gateh('KEY-A')"><span class="watch2">1</span></a>
    <a onmouseover="gateh('KEY-B')"><span class="watch2">2</span></a>`;
  const eps = parseHeavenEpisodes(html);
  assert.deepEqual(eps.map((e) => e.num), [1, 2]);
  assert.deepEqual(eps.map((e) => e.key), ["KEY-A", "KEY-B"]);
});

test("gate.php MP4 mirrors are extracted, placeholders are not invented", () => {
  const html = `<video><source src="https://rt.animeheaven.me/v/op1.mp4" type="video/mp4"></video>`;
  assert.deepEqual(parseGateSources(html), ["https://rt.animeheaven.me/v/op1.mp4"]);
  assert.deepEqual(parseGateSources("<p>watch episode on animeheaven.me</p>"), []);
});

test("Anikoto search and server groups parse into sub/dub entries", () => {
  const search = `<a href="/watch/one-piece-123"><div class="name">One Piece</div></a>`;
  const rows = parseAnikotoSearch(search);
  assert.equal(rows[0].slug, "one-piece-123");
  assert.equal(rows[0].title, "One Piece");

  const servers = `
    <div class="type">SUB</div>
    <ul><li data-link-id="L1" data-sv-id="S1">HD-1</li></ul>
    <div class="type">DUB</div>
    <ul><li data-link-id="L2" data-sv-id="S2">HD-1</li></ul>`;
  const parsed = parseAnikotoServers(servers);
  assert.deepEqual(parsed.map((s) => [s.link_id, s.type, s.sv_id]), [
    ["L1", "sub", "S1"],
    ["L2", "dub", "S2"],
  ]);
});

test("MegaPlay keys/ivs are harvested from the player script", () => {
  const script = `const k="0123456789abcdef";const iv="abcdefghijklmnop";/* getSources AES-CBC */`;
  const { keys, ivs } = parseMegaplayScript(script);
  assert.ok(keys.some((k) => new TextDecoder().decode(k) === "0123456789abcdef"));
  assert.ok(ivs.some((v) => new TextDecoder().decode(v) === "abcdefghijklmnop"));
});

test("AES-CBC enc payload decrypts to the HLS url", async () => {
  const key = new TextEncoder().encode("0123456789abcdef");
  const keyBytes = new Uint8Array(32);
  keyBytes.set(key);
  const iv = new TextEncoder().encode("abcdefghijklmnop");
  const plain = new TextEncoder().encode(
    JSON.stringify({ file: "https://cdn.example/master.m3u8" })
  );
  const imported = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-CBC" }, false, [
    "encrypt",
  ]);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-CBC", iv }, imported, plain)
  );
  const b64url = Buffer.from(cipher)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const url = await decryptMegaplayEnc(b64url, [keyBytes], [iv]);
  assert.equal(url, "https://cdn.example/master.m3u8");
  assert.equal(await decryptMegaplayEnc(b64url, [keyBytes], [new Uint8Array(16)]), null);
});

/** The owner's rule: a provider is never dropped from a bundle. These fixtures
 *  mirror a real episode bundle, so deleting a provider from the builder fails
 *  here instead of quietly vanishing from the player. */
const completeBundle = () => ({
  servers: [
    { id: "heaven-mp4-1", provider: "animeheaven" },
    { id: "anikoto-sub-hd-1-1", provider: "anikoto" },
    { id: "anikoto-dub-hd-1-1", provider: "anikoto" },
    { id: "animesuge-sub-hd-1-1", provider: "animesuge" },
    { id: "embed-vidlink-sub", provider: "vidlink" },
    { id: "embed-vidsrc-sub", provider: "vidsrc" },
  ],
  downloads: [{ label: "Episode 1 Direct MP4 (AnimeHeaven High-Speed)" }],
});

test("AnimeSuge search keeps the site's suffixed slug and English title", () => {
  const html = `
    <div class="item"><a class="poster" href="https://animesuge.cz/anime/full-clearing-another-world-under-a-goddess-with-zero-believers-3ly3k/ep-9">
      <img data-src="https://cdn.anipixcdn.co/thumbnail/83fedd9f.jpg" alt="Full Clearing Another World under a Goddess with Zero Believers">
    </a></div>`;
  const rows = parseAnimeSugeSearch(html);
  assert.equal(rows.length, 1);
  assert.equal(
    rows[0].slug,
    "full-clearing-another-world-under-a-goddess-with-zero-believers-3ly3k",
    "the random suffix is part of the slug; rebuilding it 404s",
  );
  assert.equal(rows[0].title, "Full Clearing Another World under a Goddess with Zero Believers");
  assert.equal(rows[0].provider, "animesuge");
});

test("AnimeSuge episodes read data-ids and the spoken episode number", () => {
  const html = `
    <a href="#" data-id="135669" title="Episode 1" data-num="Episode 1" data-mal="63292" data-timestamp="1795963202" data-slug="1" data-sub="1" data-dub="1" data-ids="abc123">
      <span class="number">1</span></a>`;
  const rows = parseAnimeSugeEpisodes(html);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].num, 1, '"Episode 1" must parse as 1, not NaN');
  assert.equal(rows[0].data_ids, "abc123");
  assert.equal(rows[0].has_sub, true);
  assert.equal(rows[0].has_dub, true);
});

test("AnimeSuge servers inherit the sub/dub group they sit under", () => {
  const html = `
    <div class="server-type type" data-type="sub"><div class="server-list">
      <div class="server" data-ep-id="1" data-sv-id="323" data-link-id="SUB_LINK"><div><span>HD-2</span></div></div>
    </div></div>
    <div class="server-type type" data-type="dub"><div class="server-list">
      <div class="server" data-ep-id="1" data-sv-id="323" data-link-id="DUB_LINK"><div><span>HD-2</span></div></div>
    </div></div>`;
  const rows = parseAnimeSugeServers(html);
  assert.deepEqual(
    rows.map((r) => [r.name, r.type, r.link_id]),
    [
      ["HD-2", "sub", "SUB_LINK"],
      ["HD-2", "dub", "DUB_LINK"],
    ],
  );
});

test("a complete bundle lists every expected provider", () => {
  assert.deepEqual(missingProviders(completeBundle()), []);
  assert.deepEqual(EXPECTED_PROVIDERS, [
    "animeheaven",
    "anikoto",
    "animesuge",
    "vidlink",
    "vidsrc",
  ]);
});

test("losing a provider or its only mirror is a regression", () => {
  for (const provider of EXPECTED_PROVIDERS) {
    const bundle = completeBundle();
    bundle.servers = bundle.servers.filter((s) => s.provider !== provider);
    assert.deepEqual(missingProviders(bundle), [provider], `${provider} must not disappear`);
  }
  const heavenOnlyStub = completeBundle();
  heavenOnlyStub.servers = heavenOnlyStub.servers.map((s) =>
    s.provider === "animeheaven" ? { ...s, url: undefined } : s,
  );
  assert.deepEqual(missingProviders(heavenOnlyStub), [], "the provider still counts while listed");
});
