"""Rebuild Investment Compass public research snapshots. Python standard library."""
import calendar
import json
import math
import re
import statistics
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, urlencode

ROOT = Path(__file__).resolve().parents[1]
NOW = datetime.now(timezone.utc)
# Before the US open, all previous US sessions are complete. During a manual
# intraday run also exclude today's bar, which could still be forming.
CUTOFF = NOW.date().isoformat()
UNIVERSE = {
    "VTI": ("Vanguard Total Stock Market ETF", "Broad market"),
    "VOO": ("Vanguard S&P 500 ETF", "Broad market"),
    "QQQM": ("Invesco NASDAQ 100 ETF", "Large-cap growth"),
    "BBH": ("VanEck Biotech ETF", "Biotechnology"),
    "IBB": ("iShares Biotechnology ETF", "Biotechnology"),
    "NVDA": ("NVIDIA", "Technology"),
    "AMGN": ("Amgen", "Health care"),
}
MACRO = {"sp500": "^GSPC", "vix": "^VIX", "us10y": "^TNX"}
SECTORS = {"XLC": "Communication services", "XLY": "Consumer discretionary",
           "XLP": "Consumer staples", "XLE": "Energy", "XLF": "Financials",
           "XLV": "Health care", "XLI": "Industrials", "XLB": "Materials",
           "XLRE": "Real estate", "XLK": "Technology", "XLU": "Utilities"}

def fetch(url, accept="*/*"):
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Investment Compass research)", "Accept": accept})
            with urllib.request.urlopen(req, timeout=25) as response:
                return response.read()
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)

def session_end_price(symbol, chart):
    """Use only an exact regular-session end print for a missing final bar."""
    meta = chart.get("meta") or {}
    session = (meta.get("currentTradingPeriod") or {}).get("regular") or {}
    start, end = session.get("start"), session.get("end")
    stamps = chart.get("timestamp") or []
    quote_data = chart["indicators"]["quote"][0]
    values, volumes = quote_data.get("close") or [], quote_data.get("volume") or []
    price = meta.get("regularMarketPrice")
    if (meta.get("symbol") != symbol or meta.get("currency") != "USD"
            or not stamps or len(stamps) != len(values) or len(stamps) != len(volumes)
            or values[-1] is not None or not isinstance(volumes[-1], (int, float)) or volumes[-1] <= 0
            or not isinstance(price, (int, float)) or not math.isfinite(price) or price <= 0
            or not isinstance(start, int) or not isinstance(end, int)
            or not start <= stamps[-1] <= end or meta.get("regularMarketTime") != end):
        return None
    day = datetime.fromtimestamp(end, timezone.utc).date().isoformat()
    if day >= CUTOFF or datetime.fromtimestamp(stamps[-1], timezone.utc).date().isoformat() != day:
        return None
    return {"date": day, "close": round(price, 5), "source": "regularMarketPrice"}


def closes(symbol, bounded=False):
    period = "5y" if symbol in UNIVERSE or symbol == "SPY" else "1mo"
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{quote(symbol, safe='')}?range={period}&interval=1d"
    if bounded:
        # A dated window can be newer than the cached rolling range.
        end = int(datetime.combine(NOW.date(), datetime.min.time(), tzinfo=timezone.utc).timestamp())
        begin = end - (1826 if period == "5y" else 31) * 86400
        url = url.split("?")[0] + "?" + urlencode({"period1":begin, "period2":end, "interval":"1d"})
    chart = json.loads(fetch(url))["chart"]["result"][0]
    if chart["meta"].get("symbol") != symbol:
        raise ValueError(f"Wrong chart for {symbol}")
    dates = chart["timestamp"]
    values = chart["indicators"]["quote"][0]["close"]
    points = {}
    for when, value in zip(dates, values, strict=True):
        day = datetime.fromtimestamp(when, timezone.utc).date().isoformat()
        if day < CUTOFF and value is not None and math.isfinite(value) and value > 0:
            points[day] = round(value, 5)
    history = [{"date": d, "close": points[d]} for d in sorted(points)]
    fallback = session_end_price(symbol, chart)
    if fallback and history and fallback["date"] > history[-1]["date"]:
        history.append(fallback)
        print(f"{symbol}: used regular-session end price for {fallback['date']}")
    if len(history) < (1000 if period == "5y" else 2):
        raise ValueError(f"Incomplete history for {symbol}")
    if (NOW.date() - date.fromisoformat(history[-1]["date"])).days > 5:
        raise ValueError(f"Stale closing history for {symbol}: {history[-1]['date']}")
    return history

def quote_row(symbol, history):
    a, b = history[-2:]
    return {"symbol": symbol, "price": b["close"], "as_of": b["date"],
            **({"close_source": b["source"]} if b.get("source") else {}),
            "change_pct": round(100 * (b["close"] / a["close"] - 1), 4)}

def technicals(history):
    values = [p["close"] for p in history]
    changes = [b-a for a, b in zip(values, values[1:])]
    gain = sum(max(v, 0) for v in changes[:14]) / 14
    loss = sum(max(-v, 0) for v in changes[:14]) / 14
    for v in changes[14:]:
        gain = (13 * gain + max(v, 0)) / 14
        loss = (13 * loss + max(-v, 0)) / 14
    sma50, sma200 = (statistics.mean(values[-n:]) if len(values)>=n else None for n in (50, 200))
    recent = values[-31:]
    returns = [math.log(b/a) for a, b in zip(recent, recent[1:])]
    trend = None
    if sma200 is not None:
        trend = "Uptrend" if values[-1] > sma50 > sma200 else "Downtrend" if values[-1] < sma50 < sma200 else "Mixed"
    rsi = 100 * gain / (gain + loss) if gain + loss else 50
    return {"sma_50": round(sma50,4) if sma50 is not None else None,
            "sma_200": round(sma200,4) if sma200 is not None else None,
            "rsi_14": round(rsi,2) if len(changes)>=14 else None, "trend":trend,
            "vol_30d_pct": round(statistics.stdev(returns)*math.sqrt(252)*100,2) if len(returns)==30 else None}

class SnapshotTable(HTMLParser):
    """Read FINVIZ's labeled snapshot cells, ignoring unrelated page text."""
    def __init__(self):
        super().__init__()
        self.cells = []
        self.parts = None

    def handle_starttag(self, tag, attrs):
        if tag == "td" and "snapshot-td2" in dict(attrs).get("class", "").split():
            self.parts = []

    def handle_data(self, text):
        if self.parts is not None:
            self.parts.append(text)

    def handle_endtag(self, tag):
        if tag == "td" and self.parts is not None:
            self.cells.append("".join(self.parts).strip())
            self.parts = None

def number(text):
    match = re.fullmatch(r"([-+]?[\d,.]+)([BMKT%]?)", text or "")
    if match:
        scale = {"B": 1e9, "M": 1e6, "K": 1e3, "T": 1e12}.get(match[2], 1)
        return float(match[1].replace(",", "")) * scale
    return None

def fundamentals(symbol):
    fields = {"pe_trailing": "P/E", "pe_forward": "Forward P/E", "ev_ebitda": "EV/EBITDA",
              "rev_growth": "Sales Y/Y TTM", "eps_growth": "EPS Y/Y TTM", "market_cap": "Market Cap"}
    result = dict.fromkeys([*fields, "fcf"])
    if symbol not in {"NVDA", "AMGN"}:
        return result  # Company operating metrics do not apply to funds.
    table = SnapshotTable()
    table.feed(fetch(f"https://finviz.com/quote.ashx?t={symbol}").decode())
    cells = dict(zip(table.cells[::2], table.cells[1::2], strict=True))
    result.update({key: number(cells.get(label)) for key, label in fields.items()})
    if result["market_cap"] is None or all(result[k] is None for k in ("pe_trailing", "rev_growth", "eps_growth")):
        raise ValueError(f"Company snapshot unavailable for {symbol}")
    key = "trailingFreeCashFlow"
    end = int(NOW.timestamp())
    params = urlencode(dict(symbol=symbol, type=key, period1=end-2*366*86400, period2=end))
    url = f"https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{symbol}?{params}"
    series = json.loads(fetch(url))["timeseries"]["result"]
    records = [item for s in series for item in s.get(key, []) if item and item.get("asOfDate", "z") <= CUTOFF
               and item.get("currencyCode") == "USD" and item.get("reportedValue", {}).get("raw") is not None]
    if records:
        last = max(records, key=lambda item: item["asOfDate"])
        result.update(fcf=last["reportedValue"]["raw"], fcf_period_end=last["asOfDate"])
    return result

def six_month_window(history):
    end = date.fromisoformat(history[-1]["date"])
    month_index = end.year * 12 + end.month - 1 - 6
    year, month = divmod(month_index, 12)
    start = date(year, month + 1, min(end.day, calendar.monthrange(year, month + 1)[1])).isoformat()
    return [p for p in history if p["date"] >= start]

def refresh():
    symbols = [*UNIVERSE, "SPY", *MACRO.values(), *SECTORS]
    with ThreadPoolExecutor(max_workers=3) as pool:
        histories = dict(zip(symbols, pool.map(closes, symbols), strict=True))
        # Retry lagging series once with explicit dates. Do not splice histories
        # from two requests, which could use different split adjustments.
        latest = max(hist[-1]["date"] for s, hist in histories.items() if s != MACRO["us10y"])
        behind = [s for s in symbols if s != MACRO["us10y"] and histories[s][-1]["date"] < latest]
        if behind:
            print(f"Rechecking dates before publication: {behind} against {latest}")
            retries = {s: pool.submit(closes, s, bounded=True) for s in behind}
            for s, task in retries.items():
                try:
                    fresh = task.result()
                    if fresh[-1]["date"] > histories[s][-1]["date"]:
                        histories[s] = fresh
                except (OSError, KeyError, TypeError, ValueError, IndexError) as exc:
                    print(f"Date retry unavailable for {s}: {exc}")
    stamp = NOW.replace(microsecond=0).isoformat().replace("+00:00", "Z")
    macro = {"last_updated": stamp, "indicators": {k: quote_row(s, histories[s]) for k, s in MACRO.items()},
             "sectors": [dict(quote_row(s, histories[s]), name=name) for s, name in SECTORS.items()]}
    rows = []
    for s, (name, sector) in UNIVERSE.items():
        hist = histories[s]
        rows.append(dict(quote_row(s, hist), name=name, sector=sector, fundamentals=fundamentals(s),
                         technicals=technicals(hist), history_6m=six_month_window(hist), history_5y=hist))
    research = {"last_updated": stamp, "count": len(rows), "tickers": rows,
                "benchmark": {"symbol": "SPY", "history_5y": histories["SPY"]}}
    # The workflow commits the pair only after the whole generation succeeds.
    target = ROOT / "data"
    target.mkdir(exist_ok=True)
    for name, payload in (("macro", macro), ("research", research)):
        (target / f"{name}.json").write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False)+"\n", encoding="utf-8")

if __name__ == "__main__":
    refresh()
