#!/usr/bin/env python3
"""Render Jan–Dec contribution bars from docs/contributions.json."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "docs" / "contributions.json"
OUT = ROOT / "assets" / "monthly-contributions.svg"

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
WIDTH = 880
HEIGHT = 168
PAD_X = 28
PAD_TOP = 28
PAD_BOTTOM = 36
BAR_GAP = 14
BG = "#0d1117"
BAR = "#238636"
BAR_PEAK = "#3fb950"
LABEL = "#8b949e"
VALUE = "#e6edf3"


def monthly_totals(payload: dict) -> list[int]:
    totals = [0] * 12
    year = payload["to"][:4]
    for day in payload["days"]:
        if day["date"].startswith(year):
            totals[int(day["date"][5:7]) - 1] += day["count"]
    return totals


def render(totals: list[int], year: str) -> str:
    peak = max(totals) or 1
    chart_w = WIDTH - PAD_X * 2
    chart_h = HEIGHT - PAD_TOP - PAD_BOTTOM
    bar_w = (chart_w - BAR_GAP * 11) / 12
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}" role="img" '
        f'aria-label="Monthly public contributions in {year}">',
        f'<rect width="{WIDTH}" height="{HEIGHT}" rx="12" fill="{BG}"/>',
    ]
    for i, (label, count) in enumerate(zip(MONTHS, totals)):
        x = PAD_X + i * (bar_w + BAR_GAP)
        h = 4 if count == 0 else max(6, round(chart_h * count / peak))
        y = PAD_TOP + chart_h - h
        fill = BAR_PEAK if count == peak else BAR
        parts.append(
            f'<rect x="{x:.1f}" y="{y:.1f}" width="{bar_w:.1f}" height="{h:.1f}" rx="3" fill="{fill}"/>'
        )
        parts.append(
            f'<text x="{x + bar_w / 2:.1f}" y="{y - 8:.1f}" text-anchor="middle" '
            f'fill="{VALUE}" font-family="Segoe UI, Helvetica, Arial, sans-serif" '
            f'font-size="11">{count}</text>'
        )
        parts.append(
            f'<text x="{x + bar_w / 2:.1f}" y="{HEIGHT - 14}" text-anchor="middle" '
            f'fill="{LABEL}" font-family="Segoe UI, Helvetica, Arial, sans-serif" '
            f'font-size="12">{label}</text>'
        )
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def main() -> None:
    payload = json.loads(SOURCE.read_text(encoding="utf-8"))
    totals = monthly_totals(payload)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(render(totals, payload["to"][:4]), encoding="utf-8")
    print(f"Wrote {OUT} ({', '.join(f'{m} {n}' for m, n in zip(MONTHS, totals))})")


if __name__ == "__main__":
    main()
