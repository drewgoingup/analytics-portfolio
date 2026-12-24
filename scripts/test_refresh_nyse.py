"""Regression checks for company data and missing daily closes."""
import json
import unittest
from datetime import timedelta
from unittest.mock import patch

from refresh_research import session_end_price
from refresh_nyse import prices, NOW, enrich_companies, recent_snapshots, retain_companies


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


class SessionCloseTests(unittest.TestCase):
    def setUp(self):
        self.end = int((NOW - timedelta(days=1)).replace(hour=21, minute=0, second=0, microsecond=0).timestamp())
        self.start = self.end - 23400
        self.date = (NOW - timedelta(days=1)).date().isoformat()
        self.meta = dict(symbol="XYZ", currency="USD", regularMarketTime=self.end, regularMarketPrice=12.34,
                         currentTradingPeriod={"regular":{"start":self.start, "end":self.end}})
        self.bar = {"close":[None], "volume":[1000]}
        self.chart = dict(meta=self.meta, timestamp=[self.start], indicators={"quote":[self.bar]})

    def test_exact_close_only(self):
        self.assertEqual(session_end_price("XYZ", self.chart),
                         {"date":self.date, "close":12.34, "source":"regularMarketPrice"})
        for changes in (dict(symbol="ABC"), dict(currency="EUR"), dict(regularMarketPrice=-1),
                        dict(regularMarketTime=self.end-1), dict(regularMarketTime=self.end+1),
                        dict(currentTradingPeriod={})):
            self.assertIsNone(session_end_price("XYZ", dict(self.chart, meta={**self.meta, **changes})))

    def test_no_overwrite_or_unverified_close(self):
        self.bar["close"] = [12.33]
        self.assertIsNone(session_end_price("XYZ", self.chart))
        self.bar["close"] = [None]
        self.bar["volume"] = [0]
        self.assertIsNone(session_end_price("XYZ", self.chart))
        self.bar["volume"] = [1]
        with patch("refresh_research.CUTOFF", self.date):
            self.assertIsNone(session_end_price("XYZ", self.chart))
        self.chart["timestamp"] = [self.start-86400]
        self.assertIsNone(session_end_price("XYZ", self.chart))

    @patch("refresh_nyse.fetch")
    def test_matching_listing_only(self, fetch):
        row = dict(symbol="XYZ", timestamp=[self.start-86400, self.start], close=[10, None])
        fetch.return_value = json.dumps({"XYZ":row})
        for key in [("ABC",self.date), ("XYZ","2000-01-01")]:
            self.assertEqual(prices(["XYZ"], {key:12.34})["XYZ"]["price"], 10)
        confirmed = {("XYZ",self.date):12.34}
        result = prices(["XYZ"], confirmed)["XYZ"]
        self.assertEqual(result["close_source"], "regularMarketPrice")
        self.assertEqual(result["change_pct"], 23.4)
        row["close"][-1] = 12
        fetch.return_value = json.dumps({"XYZ":row})
        self.assertEqual(prices(["XYZ"], confirmed)["XYZ"]["price"], 12)


if __name__ == "__main__":
    unittest.main()
