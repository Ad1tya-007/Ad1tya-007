#!/usr/bin/env python3
"""Fetch the public GitHub contribution calendar for Ad1tya-007.

Writes docs/contributions.json from the live profile calendar. Counts come
from GitHub tooltip text; nothing in this file is invented.
"""

from __future__ import annotations

import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

USERNAME = "Ad1tya-007"
SOURCE = f"https://github.com/users/{USERNAME}/contributions"
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "contributions.json"

DAY_RE = re.compile(
    r'data-date="([^"]+)"[^>]*data-level="(\d+)"[^>]*>\s*</td>\s*'
    r"<tool-tip[^>]*>([^<]+)</tool-tip>",
    re.S,
)


def fetch_html() -> str:
    req = urllib.request.Request(
        SOURCE,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; Ad1tya-007-profile/1.0)",
            "Accept": "text/html",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode("utf-8")


def parse_days(html: str) -> list[dict]:
    days = []
    for date, level, tip in DAY_RE.findall(html):
        if tip.startswith("No contribution"):
            count = 0
        else:
            match = re.match(r"(\d+) contribution", tip)
            if not match:
                raise SystemExit(f"Unparsed tooltip for {date}: {tip}")
            count = int(match.group(1))
        weekday = datetime.fromisoformat(date).weekday()
        # GitHub calendar weeks start on Sunday. Python Monday=0 ... Sunday=6.
        github_weekday = (weekday + 1) % 7
        days.append(
            {
                "date": date,
                "count": count,
                "level": int(level),
                "weekday": github_weekday,
            }
        )
    days.sort(key=lambda d: d["date"])
    if len(days) < 360:
        raise SystemExit(f"Expected a full year of days, got {len(days)}")
    return days


def main() -> None:
    html = fetch_html()
    heading = re.search(
        r"([\d,]+)\s+contributions\s+in the last year",
        html,
    )
    days = parse_days(html)
    total = sum(d["count"] for d in days)
    if heading:
        reported = int(heading.group(1).replace(",", ""))
        if reported != total:
            raise SystemExit(
                f"Parsed total {total} does not match GitHub heading {reported}"
            )
    payload = {
        "username": USERNAME,
        "source": SOURCE,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "from": days[0]["date"],
        "to": days[-1]["date"],
        "total": total,
        "days": days,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT} ({total} contributions, {len(days)} days)")
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from render_monthly_bars import main as render_monthly_bars

    render_monthly_bars()


if __name__ == "__main__":
    main()
