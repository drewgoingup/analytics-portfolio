"""Reject mixed-session snapshots before GitHub publishes the three feeds together."""
import json
import subprocess
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def validate(macro, research, nyse, previous):
    indicators = macro["indicators"]
    benchmark = research["benchmark"]["history_5y"][-1]["date"]
    sessions = {"SPY": benchmark, "^GSPC": indicators["sp500"]["as_of"]}
    for row in macro["sectors"] + research["tickers"]:
        sessions[row["symbol"]] = row["as_of"]
    for row in research["tickers"]:
        if row["history_5y"][-1]["date"] != row["as_of"] or row["history_6m"][-1]["date"] != row["as_of"]:
            raise ValueError(f"History and close disagree for {row['symbol']}")

    # The Treasury market has its own holiday calendar. A newer VIX close
    # is a warning that equity quotes have not rolled forward yet.
    rows = nyse["tickers"]
    latest_listing = max((r.get("as_of", "") for r in rows), default="")
    target = max(*sessions.values(), indicators["vix"]["as_of"], latest_listing, previous)
    if date.fromisoformat(target) >= date.fromisoformat(research["last_updated"][:10]):
        raise ValueError(f"Unfinished or future session: {target}")
    behind = [s for s, day in sessions.items() if day != target]
    if behind:
        raise ValueError(f"Expected closes for {target}. Lagging: {', '.join(behind)}")

    # Preserve the existing 85% threshold, but measure it against the
    # reference session. Illiquid listings can legitimately have older trades.
    current = sum(r.get("as_of") == target for r in rows)
    if not rows or current < 0.85 * len(rows):
        raise ValueError(f"Only {current}/{len(rows)} listings have {target} closes")
    print(f"Validated {target}: {len(sessions)} references and {current}/{len(rows)} listings")


if __name__ == "__main__":
    prior = json.loads(subprocess.check_output(["git", "show", "HEAD:data/research.json"], cwd=ROOT))
    previous = prior["benchmark"]["history_5y"][-1]["date"]
    feeds = [json.loads((ROOT / "data" / f"{name}.json").read_text(encoding="utf-8"))
             for name in ("macro", "research", "nyse")]
    validate(*feeds, previous)
