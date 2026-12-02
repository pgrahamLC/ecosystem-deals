#!/usr/bin/env python3
"""python3 scripts/test_build_prices.py"""
import csv
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_prices as bp  # noqa: E402


def row(price, day, postcode, ptype="T", new="N", cat="A"):
    return ["{id}", str(price), day + " 00:00", postcode, ptype, new, "F", "1", "", "ROAD", "", "TOWN", "DISTRICT", "COUNTY", cat, "A"]


class BuildPricesTests(unittest.TestCase):
    def write(self, rows):
        tmp = tempfile.NamedTemporaryFile("w", newline="", suffix=".csv", delete=False)
        csv.writer(tmp).writerows(rows)
        tmp.close()
        return tmp.name

    def test_area_and_district(self):
        self.assertEqual(bp.area_of("B8 1AA"), "B")
        self.assertEqual(bp.area_of("BS5 6XX"), "BS")
        self.assertEqual(bp.area_of("EH1 1AA"), "EH")
        self.assertEqual(bp.district_of("L4 3RT"), "L4")
        self.assertEqual(bp.district_of("L4"), "")

    def test_window_is_twelve_months_to_the_latest_sale(self):
        self.assertEqual(bp.year_before("2026-10-30"), "2025-10-31")
        self.assertEqual(bp.year_before("2024-02-29"), "2023-03-01")

    def test_filters_and_medians(self):
        rows = [row(100000 + i * 10000, "2026-06-0%d" % (i + 1), "L4 3RT") for i in range(5)]
        rows += [row(50000, "2026-06-10", "L4 3RT", ptype="F")]              # one flat: counted, flat median withheld
        rows += [row(900000, "2026-06-11", "L4 3RT", new="Y")]               # new-build: excluded
        rows += [row(900000, "2026-06-12", "L4 3RT", cat="B")]               # category B: excluded
        rows += [row(900000, "2026-06-13", "L4 3RT", ptype="O")]             # other type: excluded
        rows += [row(900000, "2026-06-14", "EH1 1AA")]                       # Scotland: not one of our areas
        rows += [row(10000, "2025-01-01", "L4 3RT")]                         # outside the 12-month window
        out = bp.build(bp.read_sales([self.write(rows)]), {})
        r = out["districts"]["L4"]
        self.assertEqual(out["window"], {"from": "2025-06-11", "to": "2026-06-10"})
        self.assertEqual((r["sales"], r["terr_n"], r["flat_n"]), (6, 5, 1))
        self.assertEqual(r["terr_med"], 120000)
        self.assertIsNone(r["flat_med"])
        self.assertEqual(r["all_med"], 115000)
        self.assertEqual(r["city"], "Liverpool")
        self.assertNotIn("EH1", out["districts"])

    def test_existing_rows_keep_their_other_fields(self):
        rows = [row(200000, "2026-05-0%d" % (i + 1), "M14 5AA") for i in range(5)]
        old = {"cities": {"Manchester": {"flat2": 1}}, "districts": {"M14": {"city": "Manchester", "house2": 227500, "all_med": 1}, "BL9": {"city": "Manchester", "all_med": 150000}}}
        out = bp.build(bp.read_sales([self.write(rows)]), old)
        self.assertEqual(out["districts"]["M14"]["house2"], 227500)
        self.assertEqual(out["districts"]["M14"]["city"], "Manchester")
        self.assertEqual(out["districts"]["M14"]["all_med"], 200000)
        self.assertEqual(out["districts"]["BL9"]["all_med"], 150000)          # no sales read: left as it was
        self.assertEqual(out["cities"], old["cities"])

    def test_no_sales_does_not_overwrite(self):
        with self.assertRaises(SystemExit):
            bp.build([], {"districts": {"M14": {}}})


if __name__ == "__main__":
    unittest.main()
