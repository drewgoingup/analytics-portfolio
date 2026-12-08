# Analytics portfolio

Two questions from my AN 306 team projects guide this portfolio. Where might a new data scientist find better-paying opportunities? And how much does a more complex model improve a stock-price forecast?

## Where do East Coast data science jobs pay more?

Our team started with 672 job postings. We split salary ranges into numeric fields, used the midpoint of each range as the estimated salary, and standardized job titles and locations. Filtering by role, geography, and company ownership left 186 postings for comparison.

| East Coast data scientist postings | Privately held companies | Publicly traded companies |
| --- | ---: | ---: |
| Postings in the sample | 123 | 63 |
| Average estimated annual salary | $125,903 | $133,373 |

Publicly traded companies averaged **$7,470 more** in estimated annual pay, while privately held companies accounted for about two-thirds of the openings in the sample. For a graduate building a shortlist, company ownership was useful for weighing pay against the number of opportunities. These figures describe advertised estimates and can vary with the mix of roles and locations.

Team credit · Drew Jackson, Sarah Bottom, and Richard Gracia. [View the data cleaning and salary presentation (PDF)](east-coast-data-science-jobs.pdf)

## How much did a forecasting model improve on the last known META price?

Our team used daily META prices from Yahoo Finance to compare five forecasting approaches on a 60-trading-day holdout. We tested whether the price series was stationary, examined correlations between daily changes, and used the last observed price as a simple benchmark.

| Forecasting approach | Average dollar error on the holdout |
| --- | ---: |
| Last observed price (benchmark) | $68.59 |
| 30-lag autoregressive model, AR(30) | $66.50 |
| ARIMA(2,1,2) | $68.69 |

The AR(30) model reduced average error by **$2.09 per share** relative to the benchmark. The two ARIMA models and the seasonal model all had slightly higher errors than the benchmark. One test window gives limited evidence that the AR(30) advantage would persist.

Team credit · Andrew Weeks, Wendell Jackson, and Nick Kraus. [View the time-series and forecasting presentation (PDF)](meta-stock-forecasting.pdf)

## Where should data and AI graduates start their careers on the East Coast?

Our team compared early-career job postings by location, skills, and salary adjusted for local living costs. New York had the most postings in the sample (105), while Virginia offered a higher cost-adjusted median salary ($125,025 versus $103,782 in New York). Salary disclosure varied by state, so these medians describe only postings that reported pay.

Team credit · Seth Williams, Drew Jackson, and Sienna Laird. [View the East Coast data and AI careers presentation (PDF)](east-coast-data-and-ai-careers.pdf)
