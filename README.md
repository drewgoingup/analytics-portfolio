# Analytics portfolio

A collection of my individual and team analytics projects. Each entry describes the question we investigated, how we analyzed the data, and what we found.

## Investment Compass

**Independent project by Drew Jackson.** A daily research screener for stocks and ETFs listed on NYSE, NYSE American and NYSE Arca. Search by company or share class, filter by exchange, sector and trend, and compare up to five years of price history against SPY.

[Explore the project and run the screener locally](projects/investment-compass/)

## Credit risk in Oracle’s AI buildout

**Does Oracle’s extra bond yield compensate investors for the cost of financing new data centers?** I used pandas to link credit-rating decisions with economic data and company filings, then compared Oracle’s bond pricing across two issues. Oracle’s FY2026 capital spending exceeded operating cash flow by **$23.7 billion**. Between February and November 2026, the premium on its new five-year debt rose from 115 to 275 basis points over Treasuries. I recommended keeping Oracle on a credit watchlist pending a comparison with similarly rated bonds.

Individual project by Drew Jackson. [View the credit research presentation (PowerPoint)](ai-credit-presentation.pptx)

## East Coast career markets for data and AI graduates

**Where can a graduate find both job openings and strong purchasing power?** Our team analyzed job descriptions for skill requirements, mapped hiring clusters, and adjusted advertised salaries for regional living costs. **New York led on openings (105), while Virginia offered a higher cost-adjusted median salary** ($125,025 versus $103,782 in New York). These medians cover postings that disclosed pay.

Team credit · Seth Williams, Drew Jackson, and Sienna Laird. [View the career markets presentation (PDF)](east-coast-data-and-ai-careers.pdf)

## Forecasting Meta’s stock price

**How much could a forecasting model improve on using the last observed share price?** Our team compared five approaches on 60 trading days held out for testing. A 30-lag autoregressive model had the lowest average dollar error at **$66.50 per share**, improving on the $68.59 baseline by $2.09. Both ARIMA models and the seasonal model had slightly higher errors than the baseline in that test window.

Team credit · Andrew Weeks, Wendell Jackson, and Nick Kraus. [View the forecasting presentation (PDF)](meta-stock-forecasting.pdf)

## Company ownership and East Coast data science salaries

**Did publicly traded companies advertise higher pay than privately held employers?** Our team cleaned 672 job postings, converted salary ranges to midpoints, and filtered to 186 East Coast data scientist openings. Publicly traded companies averaged $133,373 versus $125,903 at privately held companies, a **$7,470 difference in estimated annual pay**. Privately held companies accounted for 123 of the 186 openings.

Team credit · Drew Jackson, Sarah Bottom, and Richard Gracia. [View the salary analysis presentation (PDF)](east-coast-data-science-jobs.pdf)
