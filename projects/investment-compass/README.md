# Investment Compass

**Independent investment research project by Drew Jackson.** This standalone edition contains the ticker screener from the [Investment Compass dashboard](https://investment-compass.drewjackson44.chatgpt.site/#research). It reads the public daily market feeds in this repository.

## Run locally

With Node.js 24 or newer installed, run this command from the repository root.

```sh
node projects/investment-compass/server.mjs
```

Open [the local screener](http://127.0.0.1:8287). It needs an internet connection to load current data and ticker histories. Previously loaded daily snapshots are cached in the browser.

## Explore the data

Search for a ticker such as BRK.B, choose an exchange or instrument type, and open its price chart. Toggle Compare SPY to see cumulative price returns from the first shared close. The detail panel includes moving averages, RSI, realized volatility and available company fundamentals.

## Compare closing dates

**Close date** separates prices by trading date. Latest matches the newest dated close across the loaded screener. Earlier shows older prices. Missing keeps new listings and other instruments searchable when a price or date is unavailable. The counts follow the search, watchlist and listing filters before valuation limits. Use the arrow keys to change groups.

The directory date tells you when the listing roster was compiled. Each price has its own date, and Change compares the two most recent available prices for that instrument. In the detail view, the count of later SPY closes uses observed dates and excludes weekends and exchange holidays. If either date is missing from SPY history, the screener shows dates alone.

## Test an earnings assumption

For a stock with positive trailing earnings and four or five recent consecutive quarterly P/E ratios, open **Historical P/E · Bull and bear cases**. Change the earnings per share (EPS) assumption to see how the three prices respond. The reference price stays fixed at the trailing EPS times the trailing P/E from a single FINVIZ snapshot. It can differ from the last market close.

The bull and bear cases use the 75th and 25th percentiles of the stock’s recent P/E ratios. Divide the reference price by either multiple to find the EPS needed to match it. Both scenarios can land on the same side of the reference price. The cases use available sales and EPS growth to describe what could change. This short history cannot predict returns.

## Data sources

The [listing refresh](../../scripts/refresh_nyse.py) builds the NYSE universe and daily signals. The [research refresh](../../scripts/refresh_research.py) supplies benchmark history, macro indicators and the original research tickers. The [scheduled GitHub workflow](../../.github/workflows/refresh-research.yml) publishes [the JSON snapshots](../../data/). Quote dates and available history vary by security.
