#!/usr/bin/env python
"""Load .tmp/seed.sql into the remote D1 database over Cloudflare's REST API.

The wrangler CLI uses the OAuth session for `d1 execute`, which is expired on
this machine, while the API token in `cloudflare/.cf-deploy.env` works. This
script posts the seed in small batches so one bad statement cannot drop the
whole load.

Usage (from the repo root):
    set -a && . cloudflare/.cf-deploy.env && set +a
    python cloudflare/tools/seed-d1-rest.py
"""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

import requests

ACCOUNT = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
DATABASE = "23847663-1064-422b-a12d-e3d602a9c745"
BATCH = 5
ATTEMPTS = 6


def main() -> int:
    if not ACCOUNT or not TOKEN:
        print("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN must be set", file=sys.stderr)
        return 2

    path = Path(".tmp/seed.sql")
    if not path.exists():
        print(f"{path} missing — run cloudflare/tools/seed-metadata.py first", file=sys.stderr)
        return 2

    statements = [line for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    url = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/d1/database/{DATABASE}/query"
    headers = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}

    ok = 0
    for start in range(0, len(statements), BATCH):
        chunk = statements[start:start + BATCH]
        sql = "\n".join(chunk)
        for attempt in range(1, ATTEMPTS + 1):
            try:
                res = requests.post(url, headers=headers, json={"sql": sql}, timeout=120)
                body = res.json()
            except (requests.RequestException, ValueError) as exc:
                # The local link resets long uploads; every statement is an
                # upsert, so retrying the same batch is safe.
                print(f"batch {start}: retry {attempt} ({type(exc).__name__})", flush=True)
                time.sleep(2 * attempt)
                continue
            if not res.ok or not body.get("success"):
                print(
                    f"batch {start}: HTTP {res.status_code} "
                    f"{str(body.get('errors'))[:300]}",
                    file=sys.stderr,
                )
                return 1
            break
        else:
            print(f"batch {start}: gave up after {ATTEMPTS} attempts", file=sys.stderr)
            return 1
        ok += len(chunk)
        print(f"batch {start}: {len(chunk)} ok (total {ok})", flush=True)
        time.sleep(0.3)

    print(f"seeded {ok} statements")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
