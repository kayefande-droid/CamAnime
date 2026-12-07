// Stamps a DUB badge on the cards whose provider listings include English
// audio. The answer comes from /api/v1/dub-availability in cached-only mode:
// it never triggers a provider probe, so a gallery page cannot be slowed down
// (or rate-limited) just to draw a badge. Titles the server has not checked yet
// simply stay unbadged rather than claiming "no dub".
(function () {
  var cards = Array.prototype.slice.call(document.querySelectorAll("[data-anime-id]"));
  if (!cards.length) return;

  var ids = [];
  var seen = {};
  cards.forEach(function (card) {
    var id = card.getAttribute("data-anime-id");
    if (!id || seen[id]) return;
    seen[id] = true;
    ids.push(id);
  });
  if (!ids.length) return;

  function badge(id) {
    cards.forEach(function (card) {
      if (card.getAttribute("data-anime-id") !== id) return;
      var el = card.querySelector("[data-dub-badge]");
      if (el) el.hidden = false;
    });
  }

  chunks(ids, 24).forEach(function (batch, index) {
    // Each batch is independent; a failed one just leaves its cards unbadged.
    setTimeout(function () {
      fetch("/api/v1/dub-availability?cached=1&ids=" + batch.join(","), {
        headers: { accept: "application/json" },
        credentials: "omit",
      })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (body) {
          var flags = (body && body.availability) || {};
          Object.keys(flags).forEach(function (id) {
            if (flags[id] && flags[id].dub === true) badge(id);
          });
        })
        .catch(function () {});
    }, index * 250);
  });

  function chunks(list, size) {
    var out = [];
    for (var i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
  }
})();
