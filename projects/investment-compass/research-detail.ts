export async function sourceFetch(url:string,timeout=14000) {
 const response=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0 (compatible; InvestmentCompass/1.0)','Accept':'application/json, application/xml, text/xml;q=0.9, */*;q=0.8'},signal:AbortSignal.timeout(timeout)});
 if(!response.ok)throw new Error(`Source unavailable (HTTP ${response.status}).`);
 return response;
}


type Fundamentals = Record<string, number | string>;

async function companyMetrics(symbol: string): Promise<Fundamentals> {
  const fields: Record<string,string> = {'P/E':'pe_trailing','Forward P/E':'pe_forward','EV/EBITDA':'ev_ebitda',
    'Sales Y/Y TTM':'rev_growth','EPS Y/Y TTM':'eps_growth','Market Cap':'market_cap'};
  const values: Fundamentals = {};
  const html = await (await sourceFetch('https://finviz.com/quote.ashx?t=' + symbol, 5500)).text();
  if (!html.includes('"ticker":"' + symbol + '"')) return values;
  const cells = [...html.matchAll(/<td\b[^>]*class="[^"]*\bsnapshot-td2\b[^"]*"[^>]*>([\s\S]*?)<\/td>/gi)]
    .map(match => match[1].replace(/<[^>]+>/g,'').trim());
  const scales: Record<string,number> = {K:1e3,M:1e6,B:1e9,T:1e12};
  for (let i=0; i<cells.length-1; i+=2) {
    const key = fields[cells[i]];
    const match = /^([-+]?[\d,.]+)([KMBT%]?)$/.exec(cells[i+1]);
    if (key && match) {
      const n = Number(match[1].replaceAll(',','')) * (scales[match[2]] || 1);
      if (Number.isFinite(n)) values[key] = n;
    }
  }
  return values;
}

async function freeCashFlow(symbol: string): Promise<Fundamentals> {
  const end = Math.floor(Date.now()/1000);
  const url = 'https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/' + symbol +
    '?symbol=' + symbol + '&type=trailingFreeCashFlow&period1=' + (end-2*366*86400) + '&period2=' + end;
  const payload: any = await (await sourceFetch(url,5500)).json();
  const series = payload?.timeseries?.result?.find((r:any) => r.meta?.symbol?.includes(symbol));
  const today = new Date().toISOString().slice(0,10);
  const records = (series?.trailingFreeCashFlow || []).filter((r:any) => r?.currencyCode === 'USD' &&
    typeof r.asOfDate === 'string' && r.asOfDate <= today && Number.isFinite(r.reportedValue?.raw));
  records.sort((a:any,b:any) => a.asOfDate.localeCompare(b.asOfDate));
  const last = records.at(-1);
  return last ? {fcf:last.reportedValue.raw,fcf_period_end:last.asOfDate} : {};
}

export async function researchDetail(request: Request) {
  if (request.method !== 'GET') return new Response(null,{status:405,headers:{Allow:'GET'}});
  const symbol = new URL(request.url).searchParams.get('symbol') || '';
  if (!/^[A-Z][A-Z0-9]{0,9}(?:-[A-Z0-9]{1,5})?$/.test(symbol)) return new Response(null,{status:400});
  try {
    const endpoint = 'https://query1.finance.yahoo.com/v8/finance/chart/' + symbol + '?range=5y&interval=1d';
    const payload: any = await (await sourceFetch(endpoint,9000)).json();
    const chart = payload.chart?.result?.[0];
    if (chart?.meta?.symbol !== symbol || chart.meta.currency !== 'USD') throw new Error('Unavailable');
    const prices = chart.indicators?.quote?.[0]?.close || [];
    const history = new Map<string,number>();
    const today = new Date().toISOString().slice(0,10);
    for (const [i,ts] of (chart.timestamp || []).entries()) {
      if (!Number.isFinite(prices[i]) || prices[i]<=0 || !Number.isFinite(ts)) continue;
      const day = new Date(ts*1000).toISOString().slice(0,10);
      if (day < today) history.set(day,prices[i]);
    }
    if (!history.size) throw new Error('No completed US sessions');
    const history_5y = [...history].sort(([a],[b]) => a.localeCompare(b)).map(([date,close]) => ({date,close}));
    const fundamentals = chart.meta.instrumentType === 'EQUITY'
      ? Object.assign({}, ...await Promise.all([companyMetrics(symbol).catch(()=>({})), freeCashFlow(symbol).catch(()=>({}))]))
      : {};
    return Response.json({symbol,history_5y,fundamentals},{headers:{'Cache-Control':'private, max-age=900'}});
  } catch {
    return Response.json({error:'Price history is unavailable from the provider.'},{status:503});
  }
}
