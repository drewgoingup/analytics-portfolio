export async function sourceFetch(url:string,timeout=14000) {
 const response=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0 (compatible; InvestmentCompass/1.0)','Accept':'application/json, application/xml, text/xml;q=0.9, */*;q=0.8'},signal:AbortSignal.timeout(timeout)});
 if(!response.ok)throw new Error(`Source unavailable (HTTP ${response.status}).`);
 return response;
}


type Fundamentals = Record<string, number | string>;

async function companyMetrics(symbol: string): Promise<Fundamentals> {
  const fields: Record<string,string> = {'P/E':'pe_trailing','Forward P/E':'pe_forward','EV/EBITDA':'ev_ebitda',
    'Sales Y/Y TTM':'rev_growth','EPS Y/Y TTM':'eps_growth','Market Cap':'market_cap','EPS (ttm)':'eps_ttm'};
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

// Keep historical requests separate from chart loads and multi-stock screening.
async function valuation(symbol: string) {
  const end = Math.floor(Date.now()/1000);
  const url = 'https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/' + symbol +
    '?symbol=' + symbol + '&type=quarterlyPeRatio&period1=' + (end-2*366*86400) + '&period2=' + end;
  const [payload, snapshot] = await Promise.all([
    sourceFetch(url,9000).then(r=>r.json()) as Promise<any>, companyMetrics(symbol)
  ]);
  const series = payload?.timeseries?.result?.find((s:any) =>
    s.meta?.symbol?.[0] === symbol && Array.isArray(s.quarterlyPeRatio));
  const retrieved = new Date().toISOString().slice(0,10);
  const quarters = new Map<string,number>();
  for (const point of series?.quarterlyPeRatio || []) {
    const date = point?.asOfDate, pe = point?.reportedValue?.raw;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= retrieved) continue;
    if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) continue;
    // A conflicting duplicate or a loss quarter must not silently raise the range.
    const valid = Number.isFinite(pe) && pe > 0 && (!quarters.has(date) || quarters.get(date)===pe);
    quarters.set(date,valid ? pe : 0);
  }
  const history = [...quarters].sort(([a],[b])=>a.localeCompare(b)).slice(-5).map(([date,pe])=>({date,pe}));
  // Keep the earnings, multiple and growth evidence on the same FINVIZ snapshot.
  return Response.json({symbol,retrieved,history,eps:snapshot.eps_ttm,pe:snapshot.pe_trailing,
    rev_growth:snapshot.rev_growth,eps_growth:snapshot.eps_growth},
    {headers:{'Cache-Control':'private, max-age=900'}});
}

export async function researchDetail(request: Request) {
  if (request.method !== 'GET') return new Response(null,{status:405,headers:{Allow:'GET'}});
  const params = new URL(request.url).searchParams;
  const symbol = params.get('symbol') || '';
  if (!/^[A-Z][A-Z0-9]{0,9}(?:-[A-Z0-9]{1,5})?$/.test(symbol)) return new Response(null,{status:400});
  if (params.get('view')==='valuation') {
    try { return await valuation(symbol); }
    catch { return Response.json({error:'Valuation data unavailable.'},{status:503}); }
  }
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
