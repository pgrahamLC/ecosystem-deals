#!/usr/bin/env python3
"""District sold-price medians for the model (prices.json), from HM Land Registry Price Paid.

The Acquisitions engine uses prices.json for two things: the estimated value of an owner-held lead that has
no asking price, and the "guide is far below the area median" tenure warning. This script refreshes the
district rows it reads, for every postcode area where we see properties in England:

  Greater Manchester (M, BL, OL, WN, SK), Liverpool and Cheshire (L, CH, CW, WA), Birmingham (B),
  Bristol (BS) and Gloucestershire (GL).

Rules, the same as the Comps screen: standard category A sales of existing homes (not new-build), types
detached, semi-detached, terraced and flat. The window is the 12 months ending at the latest deed date in
the data. A median is withheld below 5 sales. Scotland is not in Price Paid.

Fields it does not produce (the EPC-matched 2-bed figures) are kept from the existing file.

  python3 scripts/build_prices.py                      (reads the yearly files cached by refresh_comps.py)
  python3 scripts/build_prices.py --files a.csv b.csv   (explicit Price Paid files)
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
from collections import defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "prices.json"
CACHE = Path(os.environ.get("PPD_CACHE", "/tmp/ppd-cache"))
AREAS = {
    "M": "Greater Manchester", "BL": "Bolton", "OL": "Oldham and Rochdale", "WN": "Wigan", "SK": "Stockport and east Cheshire",
    "L": "Liverpool", "CH": "Wirral and west Cheshire", "CW": "Cheshire", "WA": "Warrington and north Cheshire",
    "B": "Birmingham", "BS": "Bristol", "GL": "Gloucestershire",
}
TYPES = ("D", "S", "T", "F")
OUTWARD_RE = re.compile(r"^([A-Z]{1,2})\d")
MIN_SALES = 5


def area_of(postcode: str) -> str:
    match = OUTWARD_RE.match((postcode or "").upper().strip())
    return match.group(1) if match else ""


def district_of(postcode: str) -> str:
    parts = (postcode or "").upper().strip().split()
    return parts[0] if len(parts) == 2 else ""


def median(values):
    s = sorted(values)
    n = len(s)
    if n < MIN_SALES:
        return None
    mid = n // 2
    return int(round(s[mid] if n % 2 else (s[mid - 1] + s[mid]) / 2))


def year_before(day: str) -> str:
    """The day after the same date a year earlier, so the window is 12 months inclusive."""
    y, m, d = int(day[:4]), int(day[5:7]), int(day[8:10])
    try:
        start = date(y - 1, m, d)
    except ValueError:      # 29 February
        start = date(y - 1, m, 28)
    return date.fromordinal(start.toordinal() + 1).isoformat()


def read_sales(paths):
    """Yield (district, type, price, day) for qualifying sales in our postcode areas."""
    for path in paths:
        with Path(path).open(newline="", encoding="utf-8", errors="replace") as fh:
            for row in csv.reader(fh):
                if len(row) < 15 or row[14] != "A" or row[5] == "Y" or row[4] not in TYPES:
                    continue
                postcode = row[3].upper().strip()
                if area_of(postcode) not in AREAS:
                    continue
                district = district_of(postcode)
                if not district:
                    continue
                try:
                    price = int(row[1])
                except ValueError:
                    continue
                if price > 0:
                    yield district, row[4], price, row[2][:10]


def build(sales, existing):
    """Return the new prices.json content. `existing` is the current file (or {})."""
    sales = list(sales)
    if not sales:
        raise SystemExit("No qualifying sales were read. prices.json was left unchanged.")
    to = max(s[3] for s in sales)
    start = year_before(to)
    by = defaultdict(lambda: defaultdict(list))
    for district, ptype, price, day in sales:
        if start <= day <= to:
            by[district]["all"].append(price)
            by[district][ptype].append(price)
    old_rows = (existing or {}).get("districts", {}) or {}
    districts = {}
    for district in sorted(set(old_rows) | set(by), key=lambda d: (area_of(d + " 1AA") or d, int(re.sub(r"\D", "", d) or 0), d)):
        row = dict(old_rows.get(district, {}))
        got = by.get(district)
        if got:
            row.setdefault("city", AREAS.get(area_of(district + " 1AA"), ""))
            row.update({
                "n": len(got["all"]), "sales": len(got["all"]),
                "flat_med": median(got["F"]), "flat_n": len(got["F"]),
                "terr_med": median(got["T"]), "terr_n": len(got["T"]),
                "all_med": median(got["all"]),
            })
        districts[district] = row
    out = dict(existing or {})
    out.update({
        "updated": date.today().isoformat(),
        "source": "HM Land Registry Price Paid Data, standard sales (category A), existing homes",
        "window": {"from": start, "to": to},
        "method": ("District medians: HM Land Registry Price Paid, standard category A sales of existing homes (not new-build), "
                   "detached, semi-detached, terraced and flat, deed dates " + start + " to " + to + ". A median is withheld below "
                   + str(MIN_SALES) + " sales. The latest months are incomplete because of registration lag. "
                   "The 2-bed figures (flat2, house2) come from an earlier match to energy certificates and are not refreshed here."),
        "licence": "Contains HM Land Registry data © Crown copyright and database right. Licensed under the Open Government Licence v3.0.",
        "districts": districts,
    })
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--files", nargs="*", help="Price Paid yearly files. Default: the last two years in the cache.")
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()
    files = args.files
    if not files:
        this = date.today().year
        files = [str(CACHE / f"pp-{y}.csv") for y in (this - 1, this) if (CACHE / f"pp-{y}.csv").exists()]
    if not files:
        raise SystemExit("No Price Paid files found. Run scripts/refresh_comps.py first, or pass --files.")
    out_path = Path(args.out)
    existing = json.loads(out_path.read_text()) if out_path.exists() else {}
    result = build(read_sales(files), existing)
    # Do not rewrite the file when only the date would change.
    same = {k: v for k, v in result.items() if k != "updated"} == {k: v for k, v in existing.items() if k != "updated"}
    if same:
        print("prices.json unchanged")
        return
    out_path.write_text(json.dumps(result, separators=(",", ":"), ensure_ascii=False) + "\n")
    with_median = sum(1 for r in result["districts"].values() if r.get("all_med"))
    print(f"prices.json: {len(result['districts'])} districts, {with_median} with a median, window {result['window']['from']} to {result['window']['to']}")


if __name__ == "__main__":
    main()
