"""Generate the NYSE primary-listing screener independently of quote coverage."""
import csv
import io
import json
import math
import re
import subprocess
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from urllib.parse import urlencode

from refresh_research import CUTOFF, NOW, ROOT, fetch, technicals

DIRECTORY = "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt"
EXCHANGES = {"N": "NYSE", "A": "NYSE American", "P": "NYSE Arca", "M": "NYSE Texas", "C": "NYSE National"}
DEBT = re.compile(r"\b(?:ETNs?|exchange[- ]traded notes?|debentures?|(?:senior|subordinated|unsecured|convertible|perpetual|rate|obligation) notes?|notes? (?:initially )?due|bonds? due|bifurcated option note units?|index plus trust certificates?)\b", re.I)
OTHER = re.compile(r"\b(?:warrants?|rights to (?:purchase|acquire)|contingent value rights?|purchase contracts?|equity units|corporate units|units?,? (?:each )?(?:consisting|comprised))\b", re.I)

def classify(row):
    symbol, name = row["ACT Symbol"], row["Security Name"].strip()
    if row["Exchange"] not in EXCHANGES or row["Test Issue"] != "N":
        return None
    if DEBT.search(name) and not re.search(r"\bETF\b", name, re.I):
        return None
    if row["ETF"] == "Y" or re.search(r"\bETF\b", name):
        return "ETF"
    if symbol.endswith((".W", ".R", ".U")) or OTHER.search(name):
        return None
    return "Stock"

def read_directory():
    raw = fetch(DIRECTORY).decode("utf-8-sig")
    lines = raw.strip().splitlines()
    footer = re.match(r"File Creation Time:\s*(\d{8})\d{2}:\d{2}\|", lines[-1])
    if not footer:
        raise ValueError("Incomplete symbol directory")
    as_of = datetime.strptime(footer[1], "%m%d%Y").date()
    if not -1 <= (NOW.date() - as_of).days <= 5:
        raise ValueError(f"Unexpected directory date {as_of}")
    rows = {}
    for item in csv.DictReader(io.StringIO("\n".join(lines[:-1])), delimiter="|"):
        kind = classify(item)
        if not kind:
            continue
        symbol = item["ACT Symbol"]
        if symbol in rows:
            raise ValueError(f"Duplicate directory entry: {symbol}")
        rows[symbol] = {"symbol":symbol, "name":item["Security Name"].strip(), "exchange":EXCHANGES[item["Exchange"]],
                        "kind":kind, "provider_symbol":symbol.replace("$","-P").replace(".","-")}
    for venue in ("NYSE", "NYSE Arca", "NYSE American"):
        if not any(r["exchange"] == venue for r in rows.values()):
            raise ValueError(f"Missing listing venue {venue}")
    return rows, as_of.isoformat()

def identify_funds(rows):
    # Cross-check the exchange's product directory for funds without a Nasdaq ETF flag.
    body = {"instrumentType":"EXCHANGE_TRADED_FUND","pageNumber":1,"sortColumn":"NORMALIZED_TICKER",
            "sortOrder":"ASC","maxResultsPerPage":50000,"filterToken":""}
    req = urllib.request.Request("https://www.nyse.com/api/quotes/filter",data=json.dumps(body).encode(),
                                 headers={"Content-Type":"application/json","User-Agent":"Mozilla/5.0 (Investment Compass)"})
    with urllib.request.urlopen(req,timeout=35) as response:
        products = json.load(response)
    if not products or len(products) != products[0]["total"]:
        raise ValueError("Incomplete NYSE ETF directory")
    for product in products:
        row = rows.get(product["normalizedTicker"])
        if row:
            row["kind"] = "ETF"

def session_prints():
    """Share validated end prints with the listing feed for overlapping symbols."""
    prints = {}
    for name, field in (("macro", "sectors"), ("research", "tickers")):
        path = ROOT / "data" / (name + ".json")
        if path.exists():
            for row in json.loads(path.read_text(encoding="utf-8"))[field]:
                if row.get("close_source") == "regularMarketPrice":
                    prints[(row["symbol"], row["as_of"])] = row["price"]
    return prints


def listing_print(symbol, chart):
    """Validate the separate regular-session quote for an empty final daily bar."""
    meta = chart.get("meta") or {}
    session = (meta.get("currentTradingPeriod") or {}).get("regular") or {}
    start, end = session.get("start"), session.get("end")
    trade, price = meta.get("regularMarketTime"), meta.get("regularMarketPrice")
    volume = meta.get("regularMarketVolume")
    low, high = meta.get("regularMarketDayLow"), meta.get("regularMarketDayHigh")
    timestamps = chart.get("timestamp") or []
    if (meta.get("symbol") != symbol or meta.get("currency") != "USD" or not timestamps
            or not all(isinstance(v, int) for v in (start, end, trade, timestamps[-1]))
            or not start <= timestamps[-1] <= end or end >= NOW.timestamp()
            or not all(isinstance(v, (int, float)) and math.isfinite(v) and v > 0
                       for v in (volume, low, price, high)) or not low <= price <= high):
        return None
    # A thinly traded stock can finish early, and some closing prints are
    # reported seconds late. Never use fulldayPrice or a post-market field.
    if not start <= trade <= end + 120:
        return None
    day = datetime.fromtimestamp(end, timezone.utc).date().isoformat()
    if day >= CUTOFF or datetime.fromtimestamp(timestamps[-1], timezone.utc).date().isoformat() != day:
        return None
    return price


def price_batch(symbols):
    params = {"symbols": ",".join(symbols), "range":"1y", "interval":"1d", "indicators":"close"}
    url = "https://query1.finance.yahoo.com/v7/finance/spark?" + urlencode({
        **params, "includeTimestamps":"true", "includePrePost":"false"})
    try:
        items = json.loads(fetch(url))["spark"]["result"]
        batch = {}
        for item in items or []:
            symbol = item["symbol"]
            if not item.get("response") or symbol not in symbols:
                continue
            chart = item["response"][0]
            if chart["meta"]["symbol"] != symbol:
                continue
            stamps = chart.get("timestamp") or []
            closes = chart["indicators"]["quote"][0].get("close") or []
            if not stamps or len(stamps) != len(closes):
                continue
            fallback = listing_print(symbol, chart) if closes[-1] is None else None
            batch[symbol] = {"symbol":symbol, "timestamp":stamps, "close":closes, "fallback":fallback}
        if batch:
            return batch
    except (KeyError, IndexError, TypeError, ValueError, OSError) as exc:
        print(f"Regular-session quotes unavailable: {exc}", file=sys.stderr)
    # Preserve the existing daily-close path during a detailed-feed outage.
    return json.loads(fetch("https://query1.finance.yahoo.com/v8/finance/spark?" + urlencode(params)))


def prices(symbols, prints=None):
    try:
        body = price_batch(symbols)
    except (ValueError, OSError) as exc:
        print(f"Quote batch unavailable: {exc}", file=sys.stderr)
        return {}
    out = {}
    for symbol in symbols:
        entry = body.get(symbol) or {}
        if entry.get("symbol") != symbol:
            continue
        pairs = zip(entry.get("timestamp") or [], entry.get("close") or [])
        observations = {}
        fallback_day = None
        for ts, value in pairs:
            day = datetime.fromtimestamp(ts, timezone.utc).date().isoformat()
            if value is None and ts == entry["timestamp"][-1]:
                value = (prints or {}).get((symbol, day), entry.get("fallback"))
                if value is not None:
                    fallback_day = day
            if value is None or not math.isfinite(value) or value <= 0:
                continue
            if day < CUTOFF:
                observations[day] = value
        if not observations:
            continue
        history = [{"date":d, "close":p} for d,p in sorted(observations.items())]
        end = history[-1]
        fields = {"price":end["close"], "as_of":end["date"], "technicals":technicals(history)}
        if fallback_day == end["date"]:
            fields["close_source"] = "regularMarketPrice"
        if len(history)>1:
            fields["change_pct"] = round(100*(end["close"]/history[-2]["close"]-1),4)
        out[symbol] = fields
    return out

def enrich_companies(rows):
    url = "https://api.nasdaq.com/api/screener/stocks?download=true&limit=20000"
    entries = (json.loads(fetch(url, accept="application/json")).get("data") or {}).get("rows")
    if not entries:
        raise ValueError("Empty company classifications")
    for item in entries:
        symbol = item["symbol"].strip().replace("/",".").replace("^","$")
        row = rows.get(symbol)
        if row is None or row["kind"] != "Stock":
            continue
        sector = (item.get("sector") or "").strip()
        if sector and sector.lower() != "n/a":
            row["sector"] = sector
        try:
            cap = float(item.get("marketCap"))
        except (ValueError,TypeError):
            continue
        if math.isfinite(cap) and cap > 0:
            row["fundamentals"] = {"market_cap":round(cap), "cap_retrieved":NOW.date().isoformat()}

def recent_snapshots(previous):
    yield previous
    # Bootstrap from repository history if an older refresh discarded all caps.
    if any(r.get("fundamentals", {}).get("market_cap") for r in previous.get("tickers", [])):
        return
    try:
        revs = subprocess.check_output(
            ["git", "log", "-10", "--format=%H", "--", "data/nyse.json"], cwd=ROOT, text=True)
        for rev in revs.splitlines()[1:]:
            old = json.loads(subprocess.check_output(["git", "show", rev + ":data/nyse.json"], cwd=ROOT))
            if any(r.get("fundamentals", {}).get("market_cap") for r in old["tickers"]):
                yield old
                return
    except (OSError, subprocess.CalledProcessError, ValueError, KeyError) as exc:
        print(f"Historical classifications unavailable: {exc}", file=sys.stderr)


def retain_companies(rows, snapshots):
    cutoff = (NOW.date() - timedelta(days=14)).isoformat()
    for snapshot in snapshots:
        stamp = snapshot.get("last_updated", "")[:10]
        for old in snapshot.get("tickers", []):
            row = rows.get(old["symbol"])
            if not row or row["kind"] != "Stock" or old["kind"] != "Stock":
                continue
            if row["name"] != old["name"] or row["exchange"] != old["exchange"]:
                continue
            if old.get("sector"):
                row.setdefault("sector", old["sector"])
            fields = old.get("fundamentals", {})
            cap = fields.get("market_cap")
            retrieved = fields.get("cap_retrieved", stamp)
            if (isinstance(cap, (float, int)) and math.isfinite(cap) and cap > 0
                    and cutoff <= retrieved <= NOW.date().isoformat()):
                row.setdefault("fundamentals", {"market_cap":cap, "cap_retrieved":retrieved})


def refresh():
    rows, listing_date = read_directory()
    path = ROOT / "data" / "nyse.json"
    prior = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    previous = {r["symbol"]:r for r in prior.get("tickers", [])}
    if previous and len(rows) < .85*len(previous):
        raise ValueError("Directory shrank unexpectedly; retaining the published feed")
    try:
        identify_funds(rows)
    except (ValueError, KeyError, OSError) as exc:
        print(f"NYSE ETF cross-check unavailable: {exc}", file=sys.stderr)
        for symbol,row in rows.items():
            old = previous.get(symbol,{})
            if old.get("name")==row["name"] and old.get("kind")=="ETF":
                row["kind"]="ETF"
    try:
        enrich_companies(rows)
    except (ValueError, KeyError, OSError) as exc:
        print(f"Company classifications unavailable: {exc}", file=sys.stderr)
    retain_companies(rows, recent_snapshots(prior))
    caps = [r["fundamentals"]["cap_retrieved"] for r in rows.values() if r.get("fundamentals")]
    print(f"Market caps: {len(caps)} available, {caps.count(NOW.date().isoformat())} retrieved today")
    aliases = [r["provider_symbol"] for r in rows.values()]
    batches = [aliases[i:i+20] for i in range(0,len(aliases),20)]
    updates = {}
    prints = session_prints()
    with ThreadPoolExecutor(max_workers=3) as pool:
        for batch in pool.map(lambda batch: prices(batch, prints), batches):
            updates.update(batch)
    if sum(r["as_of"] >= (NOW.date()-timedelta(days=5)).isoformat() for r in updates.values()) < .85*len(rows):
        raise ValueError(f"Insufficient fresh quote coverage ({len(updates)} responses for {len(rows)} listings)")
    for symbol,row in rows.items():
        quote = updates.get(row["provider_symbol"],{})
        old = previous.get(symbol,{})
        if old.get("as_of","") > quote.get("as_of","") and old.get("name")==row["name"]:
            quote = {k:old[k] for k in ("as_of","price","change_pct","technicals","close_source") if k in old}
        row.update(quote)
    snapshot = {"last_updated":NOW.isoformat(timespec="seconds"),"listing_date":listing_date,
                "source":DIRECTORY,"count":len(rows),"tickers":list(rows.values())}
    path.write_text(json.dumps(snapshot,separators=(",",":"),allow_nan=False)+"\n",encoding="utf-8")
    print(f"Saved {len(rows)} listings from {listing_date}; received prices for {len(updates)}")

if __name__ == "__main__":
    refresh()
