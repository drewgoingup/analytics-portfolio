# Investment Compass

**Independent investment research project by Drew Jackson.** This standalone edition contains the ticker screener from the private Investment Compass dashboard. It reads the public daily market feeds in this repository.

## Run locally

With Node.js 24 or newer installed, run this command from the repository root.

```sh
node projects/investment-compass/server.mjs
```

Open [the local screener](http://127.0.0.1:8287). It needs an internet connection to load current data and ticker histories. Previously loaded daily snapshots are cached in the browser.

## Explore the data

Search for a ticker such as BRK.B, choose an exchange or instrument type, and open its price chart. Toggle Compare SPY to see cumulative price returns from the first shared close. The detail panel includes moving averages, RSI, realized volatility and available company fundamentals.

The [listing refresh](../../scripts/refresh_nyse.py) builds the NYSE universe and daily signals. The [research refresh](../../scripts/refresh_research.py) supplies benchmark history, macro indicators and the original research tickers. The [scheduled GitHub workflow](../../.github/workflows/refresh-research.yml) publishes [the JSON snapshots](../../data/). Quote dates and available history vary by security.
