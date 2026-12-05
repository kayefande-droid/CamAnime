#!/usr/bin/env python
"""Seed the Worker's D1 with AniList metadata.

AniList refuses Cloudflare's egress with 403, and Kitsu cannot map an AniList id
back to its own record, so a title the edge has never cached renders as a 503.
This script runs where AniList *is* reachable, fetches the catalogue the pages
link to, and writes it to D1 under `ameta:<id>`, which the Worker reads as its
last-resort metadata source (see `metadata-backup.js#seededDetails`).

Usage (from the repo root):
    python cloudflare/tools/seed-metadata.py --pages 8 --extra 21,16498
    cd cloudflare && npx wrangler d1 execute camanime --remote --file ../.tmp/seed.sql
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import requests

ENDPOINT = "https://graphql.anilist.co"
UA = "CamAnime/2.18 (+https://camanjme.camanime.workers.dev)"

FIELDS = """
  id
  idMal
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
  description
  trailer { id site }
  synonyms
  nextAiringEpisode { episode airingAt }
"""

PAGE_QUERY = """
query ($page: Int) {
  Page(page: $page, perPage: 50) {
    media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) { %s }
  }
}
""" % FIELDS

ID_QUERY = """
query ($id: Int) {
  Media(id: $id, type: ANIME) { %s }
}
""" % FIELDS


def gql(query: str, variables: dict) -> dict | None:
    for attempt in range(4):
        try:
            res = requests.post(
                ENDPOINT,
                json={"query": query, "variables": variables},
                headers={"user-agent": UA, "content-type": "application/json"},
                timeout=30,
            )
        except requests.RequestException:
            time.sleep(2 + 2 * attempt)
            continue
        if res.status_code == 429 or res.status_code >= 500:
            time.sleep(2 + 2 * attempt)
            continue
        if not res.ok:
            print(f"  skip {variables}: HTTP {res.status_code}")
            return None
        return res.json().get("data")
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pages", type=int, default=6, help="50 titles per page")
    ap.add_argument("--extra", default="", help="comma-separated AniList ids")
    ap.add_argument("--out", default=".tmp/seed.sql")
    args = ap.parse_args()

    media: dict[int, dict] = {}

    for page in range(1, max(1, args.pages) + 1):
        data = gql(PAGE_QUERY, {"page": page})
        rows = ((data or {}).get("Page") or {}).get("media") or []
        for item in rows:
            if item.get("id"):
                media[int(item["id"])] = item
        print(f"page {page}: {len(rows)} titles (total {len(media)})")
        time.sleep(1.2)

    for raw in filter(None, (x.strip() for x in args.extra.split(","))):
        if not raw.isdigit():
            continue
        data = gql(ID_QUERY, {"id": int(raw)})
        item = (data or {}).get("Media")
        if item:
            media[int(item["id"])] = item
            print(f"pinned {raw}: {item.get('title', {}).get('romaji', '?')}")
        else:
            print(f"pinned {raw}: not found")
        time.sleep(1.2)

    now = int(time.time())
    lines = []
    for anilist_id, item in media.items():
        body = json.dumps({"media": item}, separators=(",", ":")).replace("'", "''")
        lines.append(
            "INSERT INTO edge_cache(key, body, t) VALUES "
            f"('ameta:{anilist_id}', '{body}', {now}) "
            "ON CONFLICT(key) DO UPDATE SET body = excluded.body, t = excluded.t;"
        )

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {len(lines)} rows -> {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
