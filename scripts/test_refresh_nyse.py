"""Regression checks for classification outages, ticker reuse and expiry."""
import unittest
from datetime import timedelta
from unittest.mock import patch

from refresh_nyse import NOW, enrich_companies, recent_snapshots, retain_companies


class CompanyTests(unittest.TestCase):
    def setUp(self):
        self.stock = dict(symbol="XYZ", kind="Stock", name="Example", exchange="NYSE")
        self.date = (NOW.date() - timedelta(days=3)).isoformat()
        old = dict(self.stock, sector="Utilities", fundamentals={"market_cap":123})
        self.snapshot = dict(last_updated=self.date+"T12:00:00Z", tickers=[old])

    def test_preserve_date_and_existing_values(self):
        row = dict(self.stock)
        retain_companies({"XYZ": row}, [self.snapshot])
        self.assertEqual(row["fundamentals"], {"market_cap":123, "cap_retrieved":self.date})
        row.update(sector="Energy", fundamentals={"market_cap":456})
        retain_companies({"XYZ": row}, [self.snapshot])
        self.assertEqual(row["fundamentals"]["market_cap"], 456)
        self.assertEqual(row["sector"], "Energy")

    def test_reuse_or_changed_listing(self):
        for change in [dict(name="Different"), dict(exchange="NYSE Arca"), dict(kind="ETF")]:
            row = {**self.stock, **change}
            retain_companies({"XYZ": row}, [self.snapshot])
            self.assertNotIn("fundamentals", row)
            self.assertNotIn("sector", row)

    def test_expiry_is_based_on_first_retrieval(self):
        old = self.snapshot["tickers"][0]["fundamentals"]
        old["cap_retrieved"] = (NOW.date() - timedelta(days=15)).isoformat()
        retain_companies({"XYZ": self.stock}, [self.snapshot])
        self.assertNotIn("fundamentals", self.stock)

    @patch("refresh_nyse.fetch", return_value=b'{"data":{"rows":[{"symbol":"XYZ","marketCap":"789"}]}}')
    def test_fresh_caps_take_precedence(self, fetch):
        enrich_companies({"XYZ": self.stock})
        retain_companies({"XYZ": self.stock}, recent_snapshots(self.snapshot))
        self.assertEqual(self.stock["fundamentals"], {"market_cap":789, "cap_retrieved":NOW.date().isoformat()})


if __name__ == "__main__":
    unittest.main()
