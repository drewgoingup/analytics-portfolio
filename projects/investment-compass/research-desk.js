/* Public market snapshots. Change all three URLs when moving the data repository. */
window.CompassResearch = (() => {
  'use strict';
  const MACRO_URL = 'https://cdn.jsdelivr.net/gh/drewgoingup/analytics-portfolio@main/data/macro.json';
  const RESEARCH_URL = 'https://cdn.jsdelivr.net/gh/drewgoingup/analytics-portfolio@main/data/research.json';
  const LISTINGS_URL = 'https://cdn.jsdelivr.net/gh/drewgoingup/analytics-portfolio@main/data/nyse.json';
  const dates = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York'
  });
  const windows = {'1M': 1, '6M': 6, '1Y': 12, '5Y': 60};
  const indicators = {sp500: 'S&P 500', vix: 'VIX', us10y: 'US 10Y yield'};
  const decimal = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2});
  const yieldFormat = new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 3});
  const dollars = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'});
  const compact = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2});
  const metric = (n, formatter = decimal, suffix = '') => Number.isFinite(n) ? formatter.format(n) + suffix : '—';
  const label = s => typeof s === 'string' && s.trim() ? s : '—';
  const formattedTime = date => dates.format(new Date(date)) + ' ET';
  const signed = n => (n > 0 ? '+' : '') + metric(n, decimal, '%');
  const badge = n => '<span class="rd-change ' + (n>0?'rd-up':n<0?'rd-down':'') + '">' + signed(n) + '</span>';
  const skeleton = '<div class="rd-skeleton" aria-label="Loading data" role="status"><i></i><i></i><i></i></div>';
  const query = (root, selector) => root.querySelector(selector);

  function valid(data, kind) {
    if (!data || typeof data.last_updated !== 'string' || !Number.isFinite(Date.parse(data.last_updated))) return false;
    if (kind === 'macro') return data.indicators && Object.keys(indicators).some(k => data.indicators[k] && typeof data.indicators[k] === 'object');
    if (kind === 'listings' && (!/^\d{4}-\d{2}-\d{2}$/.test(data.listing_date) || !data.count)) return false;
    return Array.isArray(data.tickers) && data.count === data.tickers.length &&
      data.tickers.every(row => typeof row?.symbol === 'string' && row.symbol.trim()) &&
      new Set(data.tickers.map(row => row.symbol)).size === data.count;
  }

  async function load(kind, url) {
    const key = 'compass-research-v1:' + url;
    let cached;
    try { cached = JSON.parse(localStorage.getItem(key)); } catch {}
    try {
      const response = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(20000)});
      if (!response.ok) throw new Error('Feed unavailable');
      const data = await response.json();
      if (!valid(data, kind)) throw new Error('Invalid feed');
      if (valid(cached, kind) && Date.parse(cached.last_updated) > Date.parse(data.last_updated)) {
        return {data:cached, notice:'The feed is behind the saved copy. Showing the newer saved data.'};
      }
      try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
      return {data};
    } catch {
      if (valid(cached, kind)) return {data:cached, notice:'Refresh failed. Showing saved data.'};
      return {notice:'The feed is unavailable. There is no saved copy on this device.'};
    }
  }

  function notice(result, kind) {
    const name = {macro:'Market context',research:'Research coverage',listings:'NYSE listings'}[kind];
    const old = result.data && Date.now() - Date.parse(result.data.last_updated) > 36*3600000;
    if (!result.notice && !old) return '';
    return '<div class="rd-notice" role="status"><strong>' + name + '</strong> · ' + (result.notice || 'The feed has not refreshed in the last 36 hours.') +
      ' <button type="button" data-retry="' + kind + '">Retry</button></div>';
  }

  function macroContent(data) {
    const rows = Object.entries(indicators).map(([key, name]) => {
      const row = data.indicators[key] || {};
      return '<div><h3>' + name + '</h3><strong>' + (key==='us10y'?metric(row.price,yieldFormat,'%'):metric(row.price)) +
        '</strong> ' + badge(row.change_pct) + '<small>Close · ' + esc(label(row.as_of)) + '</small></div>';
    });
    let sectors = '';
    if (Array.isArray(data.sectors) && data.sectors.length) {
      const items = data.sectors.filter(s => s && typeof s.symbol === 'string').slice()
        .sort((a,b) => (b.change_pct ?? -Infinity) - (a.change_pct ?? -Infinity));
      sectors = '<details class="rd-sectors"><summary>Sector ETF performance</summary><ul>' +
        items.map(s => '<li><span>' + esc(label(s.name)) + ' <small>' + esc(s.symbol) + '</small></span>' + badge(s.change_pct) + '</li>').join('') + '</ul></details>';
    }
    return '<div class="rd-macro">' + rows.join('') + '</div>' + sectors;
  }

  function selectOptions(rows, get, placeholder) {
    const names = new Map();
    for (const row of rows) {
      const value = get(row);
      if (typeof value === 'string' && value.trim()) names.set(value.trim().toLowerCase(),value.trim());
    }
    const options = [...names.values()].sort();
    return '<option value="">' + placeholder + '</option>' + options.map(v => '<option>' + esc(v) + '</option>').join('');
  }
  function metrics(rows) {
    return '<dl class="rd-metrics">' + rows.map(([key,value]) => '<div><dt>' + key + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>';
  }

  function history(row, range) {
    const extended = Array.isArray(row?.history_5y) && row.history_5y.length ? row.history_5y : null;
    const source = (range === '6M' && row?.history_6m?.length ? row.history_6m : extended) || row?.history_6m;
    if (!Array.isArray(source) || (!extended && windows[range] > 6)) return [];
    const points = source.filter(p => typeof p?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) &&
      Number.isFinite(Date.parse(p.date)) && Number.isFinite(p.close) && p.close > 0).sort((a,b)=>a.date.localeCompare(b.date));
    if (!points.length) return [];
    const start = new Date(points.at(-1).date + 'T00:00:00Z');
    const day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - windows[range]);
    const endOfMonth = new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
    start.setUTCDate(Math.min(day,endOfMonth));
    const cutoff = start.toISOString().slice(0,10);
    return points.filter(p => p.date >= cutoff);
  }

  function earningsCases(data, low, high, reference) {
    const sales=data.rev_growth, earnings=data.eps_growth;
    const evidence=[];
    if (Number.isFinite(sales)) evidence.push('Revenue '+signed(sales));
    if (Number.isFinite(earnings)) evidence.push('EPS '+signed(earnings));
    let bull='If earnings grow, the stock could rise even without a higher P/E.';
    let bear='If earnings shrink, a lower P/E could deepen the decline.';
    if (Number.isFinite(sales) && Number.isFinite(earnings)) {
      if (sales>0 && earnings>0) {
        bull='If sales keep growing and margins hold, earnings per share could rise further.';
        bear=earnings>sales
          ? 'EPS outpaced sales. Rising costs or slower buybacks could narrow that gap.'
          : 'EPS grew no faster than sales. Rising costs could absorb future sales gains.';
      } else if (sales>0) {
        bull='Sales rose. Better margins could turn that growth into higher earnings per share.';
        bear='Higher sales failed to lift EPS. Continued pressure on margins could keep earnings weak.';
      } else if (earnings>0) {
        bull='EPS grew without higher sales. A recovery in demand could add to those gains.';
        bear='Sales did not grow. Gains in EPS could stall if cost savings or buybacks slow.';
      } else {
        bull='A sales recovery could lift EPS if costs grow more slowly than revenue.';
        bear='Neither sales nor EPS grew. Continued weak demand could weigh on both earnings and the P/E.';
      }
    }
    // Both multiples can be on the same side of the latest P/E. Solve for
    // earnings at the reference price instead of assuming a direction of return.
    function thesis(isBull, multiple, reasoning) {
      const threshold=reference/multiple;
      const change=100*(data.pe/multiple-1);
      const comparison=Math.abs(change)<.005 ? 'About equal to trailing EPS' :
        metric(Math.abs(change),decimal,'%')+(change>0?' above':' below')+' trailing EPS';
      const amount=threshold<.01?'less than $0.01':metric(threshold,dollars);
      return '<section class="rd-case"><h4>'+(isBull?'Bull case':'Bear case')+
        ' · '+metric(multiple,decimal,'×')+' P/E</h4><p>'+reasoning+'</p>'+
        '<strong>Break-even EPS · '+amount+'</strong><small>'+comparison+'</small></section>';
    }
    return (evidence.length?'<p class="rd-growth">Year over year · '+evidence.join(' · ')+'</p>':'')+
      '<div class="rd-cases">'+thesis(true,high,bull)+thesis(false,low,bear)+'</div>'+
      '<p>At each P/E, break-even EPS is what the company would need to earn per share to match '+metric(reference,dollars)+'.</p>';
  }

  function describeScenario(eps, prices, reference) {
    // Compare displayed cents so a rounded tie never reads as a gain or loss.
    const distinct=prices.filter(n=>dollars.format(n)!==dollars.format(reference));
    const above=distinct.filter(n=>n>reference).length;
    const below=distinct.length-above;
    const result=above===3?'all three prices are above':below===3?'all three prices are below':
      above && below?'the range spans both sides of':above?'the range starts at':
      below?'the range ends at':'all three prices match';
    return 'At '+metric(eps,dollars)+' EPS, '+result+' the '+metric(reference,dollars)+' reference.';
  }

  function multipleScenarios(data) {
    const points=data.history;
    const day=86400000;
    const stamp=Date.parse(data.retrieved);
    if (!positive(data.eps) || !positive(data.pe) || !Array.isArray(points) ||
        !Number.isFinite(stamp) || points.length<4 || points.length>5) return '';
    for (const [i,p] of points.entries()) {
      const time=Date.parse(p.date);
      if (!positive(p.pe) || !Number.isFinite(time) || time>=stamp) return '';
      const gap=i ? (time-Date.parse(points[i-1].date))/day : 90;
      if (gap<60 || gap>120) return '';
    }
    if (stamp-Date.parse(points.at(-1).date)>185*day) return '';
    const sorted=points.map(p=>p.pe).sort((a,b)=>a-b);
    const values=[.25,.5,.75].map(q=>{
      const i=(sorted.length-1)*q, lo=Math.floor(i);
      return sorted[lo]+(sorted[Math.ceil(i)]-sorted[lo])*(i-lo);
    });
    const reference=data.pe*data.eps;
    if (!positive(reference) || !values.every(n=>positive(n*data.eps*1.2) && positive(reference/n) &&
        Number.isFinite(100*(data.pe/n-1)))) return '';
    const labels=['25th percentile','Median','75th percentile'];
    const multiple=n=>metric(n,decimal,'×');
    const prices=values.map((n,i)=>'<div><dt>'+labels[i]+'</dt><dd><span data-price-pe="'+n+'">'+metric(n*data.eps,dollars)+'</span>'+
      '<small>'+multiple(n)+'</small></dd></div>').join('');
    const quarters=points.map(p=>'<li><time>'+esc(p.date)+'</time><strong>'+multiple(p.pe)+'</strong></li>').join('');
    return '<p>Trailing EPS of <strong>'+metric(data.eps,dollars)+'</strong> at <strong>'+multiple(data.pe)+
      ' P/E</strong> implies a reference price of <strong>'+metric(reference,dollars)+'</strong>. This may differ from the last close.</p>'+
      '<small>FINVIZ snapshot · '+esc(data.retrieved)+' · '+points.length+' quarters of P/E history</small>'+
      '<label class="rd-stress">Assumed change in EPS<span><select data-eps-change>'+
        '<option value="-20">−20%</option><option value="-10">−10%</option><option value="0" selected>Unchanged</option>'+
        '<option value="10">+10%</option><option value="20">+20%</option></select></span></label>'+
      '<dl class="rd-scenarios">'+prices+'</dl>'+
      '<p data-assumption>'+describeScenario(data.eps,values.map(n=>n*data.eps),reference)+'</p>'+
      earningsCases(data,values[0],values[2],reference)+
      '<details><summary>Quarter-end P/E and calculation</summary><ul>'+quarters+'</ul>'+
      '<p>Yahoo Finance supplies the '+points.length+' quarter-end ratios. FINVIZ supplies the latest P/E and trailing EPS, retrieved '+esc(data.retrieved)+
      ', plus available year-over-year changes in trailing revenue and EPS. Each scenario multiplies the assumed EPS by a percentile of the sorted ratios, interpolating between adjacent values.</p>'+
      '<p>The bull case uses the 75th percentile and the bear case uses the 25th. Dividing the reference price by each P/E gives the EPS needed to match that price. These thresholds stay fixed when you change the assumption. Calculations use unrounded inputs.</p></details>'+
      '<small>This short history cannot predict returns. Growth expectations and risk can change the P/E investors will pay.</small>';
  }

  function setupScenarios(panel,symbol) {
    const output=query(panel,'[data-scenarios]');
    let loaded=false, loading=false;
    async function loadScenarios() {
      if (loaded || loading || !panel.open) return;
      loading=true;
      output.textContent='Loading quarter-end multiples…';
      try {
        const response=await fetch('/api/research/detail?view=valuation&symbol='+encodeURIComponent(symbol),
          {signal:AbortSignal.timeout(14000)});
        if (!response.ok) throw Error();
        const data=await response.json();
        if (!panel.isConnected) return;
        if (data.symbol!==symbol) throw Error();
        const html=multipleScenarios(data);
        if (html) {
          output.innerHTML=html;
          const assumption=query(output,'[data-eps-change]');
          assumption.onchange=()=>{
            const change=Number(assumption.value);
            const eps=data.eps*(1+change/100);
            const prices=Array.from(output.querySelectorAll('[data-price-pe]'),price=>{
              const value=eps*Number(price.dataset.pricePe);
              price.textContent=metric(value,dollars);
              return value;
            });
            query(output,'[data-assumption]').textContent=describeScenario(eps,prices,data.eps*data.pe);
          };
          loaded=true;
        } else {
          output.textContent='No range available. This calculation requires positive trailing earnings and P/E plus four or five consecutive recent quarters of positive P/E.';
        }
      } catch {
        if (!panel.isConnected) return;
        output.innerHTML='<span class="rd-notice">Historical multiples unavailable. <button type="button">Retry valuation</button></span>';
        query(output,'button').onclick=loadScenarios;
      } finally {loading=false;}
    }
    panel.ontoggle=loadScenarios;
  }

  // Compare actual observations across the loaded feeds, independent of the
  // directory date, refresh timestamp and current search or watchlist.
  function closeCoverage(rows, benchmark) {
    const today=new Date().toISOString().slice(0,10);
    const validDay=d=>typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d<=today &&
      Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
    const dates=new Map();
    let latest='';
    for (const row of rows) {
      if (!positive(row.price) || !validDay(row.as_of)) continue;
      dates.set(row.symbol,row.as_of);
      if (row.as_of>latest) latest=row.as_of;
    }
    const history=Array.isArray(benchmark?.history_5y) ? benchmark.history_5y : [];
    const days=new Set(history.filter(p=>positive(p?.close) && validDay(p.date)).map(p=>p.date));
    const sessions=new Map([...days].sort().map((d,i)=>[d,i]));
    return {
      latest,
      forRow(row) {
        const date=dates.get(row.symbol);
        const group=!date?'missing':date===latest?'latest':'earlier';
        const gap=group==='earlier' && sessions.has(date) && sessions.has(latest)
          ? sessions.get(latest)-sessions.get(date) : null;
        return {date,group,gap};
      }
    };
  }

  function closeNote(row,coverage) {
    const {group,gap}=coverage.forRow(row);
    const notes=[];
    if (group==='missing') {
      notes.push(positive(row.price)?'This price has no verified close date.':'The screener has no close for this instrument yet.');
    } else if (group==='earlier') {
      notes.push(gap===null ? 'The latest close in the screener is '+coverage.latest+'.' :
        'SPY recorded '+gap+' later '+(gap===1?'close':'closes')+' through '+coverage.latest+'.');
      if (Number.isFinite(row.change_pct)) notes.push('Change uses the previous available close for this instrument.');
    }
    if (row.close_source==='regularMarketPrice') notes.push('The daily close was missing, so the feed used a verified regular-session price.');
    return notes.length?'<p class="rd-quote-note">'+notes.join(' ')+'</p>':'';
  }

  function renderTicker(host, row, benchmark, known, coverage) {
    window.CompassRiskCharts.disposeWithin(host);
    const f = row.fundamentals || {}, t = row.technicals || {};
    const multiple = n => metric(n, decimal, '×');
    const growth = n => metric(n, decimal, '%');
    host.innerHTML = '<div class="rd-detail-title"><div><h2>' + esc(row.symbol) + '</h2><div>' + esc(label(row.name)) +
      '</div><small>'+esc([row.exchange,row.kind].filter(Boolean).join(' · '))+'</small></div><div><strong>' + metric(row.price,dollars) + '</strong> ' + badge(row.change_pct) +
      '<small>' + (coverage.forRow(row).date?'Close · '+esc(row.as_of):positive(row.price)?'Date unavailable':'No close') + '</small></div></div>' +
      closeNote(row,coverage) +
      '<section class="rd-chart"><h3 data-chart-title>Closing price</h3><div class="rd-chart-controls"><div class="rd-ranges" aria-label="Chart timeframe">' +
      Object.keys(windows).map(r => '<button type="button" data-range="' + r + '" aria-pressed="' + (r==='6M') + '" ' +
        (windows[r]>6 && !row.history_5y?.length ? 'disabled':'') + '>' + r + '</button>').join('') +
      '</div><label><input type="checkbox" data-spy> Compare SPY</label></div><div data-chart-host></div></section>' +
      '<h3>Fundamentals</h3>' + metrics([
        ['Trailing P/E',multiple(f.pe_trailing)],['Forward P/E',multiple(f.pe_forward)],['EV / EBITDA',multiple(f.ev_ebitda)],
        ['Revenue growth · YoY',growth(f.rev_growth)],['EPS growth · YoY',growth(f.eps_growth)],['Market cap',metric(f.market_cap,compact)],
        ['Free cash flow · TTM',metric(f.fcf,compact)]
      ]) + (f.cap_retrieved?'<p class="meta">Market cap retrieved ' + esc(f.cap_retrieved) + '</p>':'') +
      (f.fcf_period_end?'<p class="meta">Cash flow period ended ' + esc(f.fcf_period_end) + '</p>':'') +
      (row.kind!=='ETF' && positive(f.pe_trailing) ?
        '<details class="rd-history-pe"><summary>Historical P/E · Bull and bear cases</summary><div data-scenarios aria-live="polite"></div></details>':'') +
      '<h3>Technical signals</h3>' + metrics([['SMA 50',metric(t.sma_50,dollars)],['SMA 200',metric(t.sma_200,dollars)],
        ['RSI 14',metric(t.rsi_14)],['30-day volatility',growth(t.vol_30d_pct)],['Trend','<span class="badge gray">' + esc(label(t.trend)) + '</span>']]) +
      (known.has(row.symbol)?'<a class="rd-notes" href="#asset/' + encodeURIComponent(row.symbol) + '">Read dated research notes</a>':'');
    const panel=query(host,'.rd-history-pe');
    if (panel) setupScenarios(panel,row.provider_symbol || row.symbol);
    let range = '6M';
    const overlay = query(host,'[data-spy]');
    function plot() {
      const prices = history(row,range), spy = history(benchmark,range);
      overlay.disabled = spy.length < 2 || prices.length < 2;
      if (overlay.disabled) overlay.checked = false;
      const compare = overlay.checked;
      query(host,'[data-chart-title]').textContent = compare ? 'Cumulative price return · %' : 'Closing price · USD';
      const method = compare ? 'performance' : 'price';
      window.CompassRiskCharts[method](query(host,'[data-chart-host]'), {
        asset:{symbol:row.symbol,history:prices},
        benchmark:compare?{symbol:'SPY',history:spy.filter(p=>p.date>=prices[0].date && p.date<=prices.at(-1).date)}:null,
        sessions:prices.length+spy.length
      });
    }
    overlay.onchange = plot;
    for (const b of host.querySelectorAll('[data-range]')) b.onclick = () => {
      range = b.dataset.range;
      for (const option of host.querySelectorAll('[data-range]')) option.setAttribute('aria-pressed',String(option===b));
      plot();
    };
    plot();
  }

  const watchKey='compass-watchlist-v1';
  let temporaryList;
  function readWatchlist() {
    if (temporaryList) return temporaryList;
    try {
      const items=JSON.parse(localStorage.getItem(watchKey));
      if (Array.isArray(items)) return new Set(items.filter(s=>typeof s==='string' && s.trim()));
    } catch { /* Storage may be disabled or contain an unreadable list. */ }
    return new Set();
  }

  const positive=n=>Number.isFinite(n) && n>0;
  const capBands=[
    ['All sizes',0,Infinity],['Under $2B',0,2e9],['$2B to under $10B',2e9,1e10],
    ['$10B to under $200B',1e10,2e11],['$200B and up',2e11,Infinity]
  ];

  async function fetchDetail(row,signal) {
    const response=await fetch('/api/research/detail?symbol='+encodeURIComponent(row.provider_symbol), {
      signal:AbortSignal.any([signal,AbortSignal.timeout(22000)])
    });
    if (!response.ok) throw Error('History unavailable');
    const extra=await response.json();
    if (extra.symbol!==row.provider_symbol || !Array.isArray(extra.history_5y)) throw Error('Invalid history');
    const prices=extra.history_5y.filter(p=>!row.as_of || p.date<=row.as_of);
    if (!prices.length) throw Error('No matching dates');
    return {history_5y:prices,fundamentals:extra.fundamentals || {}};
  }

  function screener(root,data,known) {
    const rows = data.tickers, pageSize = 15;
    const closes=closeCoverage(rows,data.benchmark);
    const dateGroups={all:'All',latest:'Latest',earlier:'Earlier',missing:'Missing'};
    const available=new Set(rows.map(row=>row.symbol));
    let saved=readWatchlist();
    root.innerHTML = '<div class="rd-layout"><section class="panel rd-list"><h2>Ticker screener</h2>' +
      (data.listing_date ? '<p class="meta rd-listing-date">NYSE listings as of ' + esc(data.listing_date) + '</p>' : '') +
      '<div class="rd-filters"><label>Search<input type="search" data-search placeholder="Ticker or company"></label>' +
      '<label>Listing venue<select data-exchange>'+ selectOptions(rows,r=>r.exchange,'All venues') + '</select></label>' +
      '<label>Instrument type<select data-kind>'+ selectOptions(rows,r=>r.kind,'All types') + '</select></label>' +
      '<label>Sector<select data-sector>'+ selectOptions(rows,r=>r.sector,'All sectors') + '</select></label>' +
      '<label>Trend<select data-trend>'+ selectOptions(rows,r=>r.technicals?.trend,'All trends') + '</select></label></div>' +
      '<fieldset class="rd-dates"><legend>Close date <span>'+(closes.latest?'Latest · '+closes.latest:'No dated closes')+'</span></legend>'+
        Object.entries(dateGroups).map(([key,name])=>'<label><input type="radio" name="rd-close-date" value="'+key+'"'+(key==='all'?' checked':'')+'>'+
          '<span>'+name+' <strong data-dates="'+key+'"></strong></span></label>').join('')+
      '</fieldset>'+
      '<details class="rd-value"><summary>Valuation filters <span data-active></span></summary>' +
      '<div class="rd-filters"><label>Market cap (USD)<select data-cap>'+capBands.map(([name],i)=>'<option value="'+i+'">'+name+'</option>').join('')+'</select></label>' +
      '<label>P/E basis<select data-basis><option value="pe_trailing">Trailing</option><option value="pe_forward">Forward</option></select></label>' +
      '<label>Maximum P/E<select data-limit><option value="">Any</option>'+[10,15,20,25,30,40,50].map(n=>'<option value="'+n+'">'+n+'×</option>').join('')+'</select></label></div>' +
      '<small data-coverage role="status"></small><div class="rd-value-actions"><button type="button" data-load-pe hidden></button>' +
      '<button type="button" data-clear-value>Clear valuation</button></div></details>' +
      '<div class="rd-watch"><button type="button" data-watch aria-pressed="false">Watchlist <span data-total></span></button><small role="status" data-storage></small></div>' +
      '<div class="rd-notice rd-missing" hidden><strong>Unavailable tickers</strong><small>These symbols are missing from the current feeds. They’ll stay saved unless you remove them.</small><ul></ul></div>' +
      '<p class="meta" data-count role="status" aria-atomic="true"></p><div class="table-wrap"><table>'+
        '<caption>Change is measured from the previous available close.</caption>'+
        '<thead><tr><th scope="col">Instrument</th><th scope="col">Close</th><th scope="col">Change</th></tr></thead><tbody></tbody></table></div>' +
      '<nav class="rd-pages" aria-label="Screener pages"><button type="button" data-prev>Previous</button><small data-page role="status"></small><button type="button" data-next>Next</button></nav></section>' +
      '<section class="panel rd-detail" aria-label="Ticker deep-dive" tabindex="-1"></section></div>';
    const body=query(root,'tbody'), detail=query(root,'.rd-detail'), pageNav=query(root,'.rd-pages');
    const search=query(root,'[data-search]'), sector=query(root,'[data-sector]'), trend=query(root,'[data-trend]');
    const venue=query(root,'[data-exchange]'), kind=query(root,'[data-kind]');
    const previous=query(root,'[data-prev]'), next=query(root,'[data-next]');
    const watch=query(root,'[data-watch]');
    const dateFilter=query(root,'.rd-dates');
    const onlySaved=()=>watch.getAttribute('aria-pressed')==='true';
    const missing=query(root,'.rd-missing');
    const missingList=query(missing,'ul');
    const cache = new Map();
    const multiples=new Map();
    const cap=query(root,'[data-cap]'), basis=query(root,'[data-basis]'), limit=query(root,'[data-limit]');
    const loadPE=query(root,'[data-load-pe]'), coverage=query(root,'[data-coverage]');
    const pe=r=>(multiples.get(r.symbol) || r.fundamentals)?.[basis.value];
    let batch, pending=[], peCoverage='';
    let selected, page=0, visible=[], timer, controller;

    function remember(row,result) {
      if (cache.size>=20) cache.delete(cache.keys().next().value);
      cache.set(row.symbol,result);
      const {pe_trailing,pe_forward}=result.fundamentals;
      multiples.set(row.symbol,{pe_trailing,pe_forward});
    }

    function updateWatchlist(symbol,add) {
      // Read again to preserve changes in other tabs and symbols missing from a partial feed.
      saved=readWatchlist();
      if (add) saved.add(symbol);
      else saved.delete(symbol);
      try {
        localStorage.setItem(watchKey,JSON.stringify([...saved]));
        temporaryList=undefined;
      } catch { temporaryList=saved; }
    }
    function showUnavailable() {
      // Compare with the full directory, independent of search, filters and pagination.
      const absent=onlySaved() ? [...saved].filter(symbol=>!available.has(symbol)) : [];
      missing.hidden=!absent.length;
      missingList.replaceChildren(...absent.map(symbol=>{
        const item=document.createElement('li');
        const remove=document.createElement('button');
        remove.type='button';
        remove.textContent='Remove';
        remove.setAttribute('aria-label','Remove '+symbol+' from watchlist');
        remove.dataset.remove=symbol;
        item.append(symbol,remove);
        return item;
      }));
    }

    function present(row) {
      clearTimeout(timer);
      controller?.abort();
      selected = row;
      if (!row) {
        window.CompassRiskCharts.disposeWithin(detail);
        if (onlySaved() && !saved.size) {
          detail.innerHTML='<h2>Your watchlist is empty</h2><p>Turn off Watchlist and select the star beside a ticker to save it.</p>';
        } else if (onlySaved() && missingList.childElementCount===saved.size) {
          detail.innerHTML='<h2>Saved tickers unavailable</h2><p>Turn off Watchlist to browse other instruments or try again later.</p>';
        } else if (limit.value && pending.length) {
          detail.innerHTML='<h2>No matches yet</h2><p>Check more P/E values in Valuation filters or adjust the maximum.</p>';
        } else {
          detail.innerHTML='<h2>No matching tickers</h2><p>Change the search or filters to view an instrument.</p>';
        }
        return;
      }
      const show = (extra={}) => {
        const fundamentals={...row.fundamentals,...extra.fundamentals};
        // Keep the displayed cap consistent with the size filter and its retrieval date.
        if (positive(row.fundamentals?.market_cap)) fundamentals.market_cap=row.fundamentals.market_cap;
        renderTicker(detail,{...row,...extra,fundamentals},data.benchmark,known,closes);
      };
      if (cache.has(row.symbol)) {show(cache.get(row.symbol)); return;}
      show();
      if (row.history_5y?.length || !row.provider_symbol) return;
      const chart=query(detail,'[data-chart-host]');
      chart.innerHTML = '<p class="meta" role="status">Loading price history…</p>';
      const request = new AbortController();
      controller = request;
      // Typing and paging can select another instrument before a request is needed.
      timer = setTimeout(async () => {
        if (!detail.isConnected) return;
        try {
          const result=await fetchDetail(row,request.signal);
          if (request.signal.aborted || !detail.isConnected) return;
          remember(row,result);
          show(result);
        } catch {
          if (request.signal.aborted || !detail.isConnected) return;
          chart.innerHTML='<p class="rd-notice">Price history is unavailable. <button type="button">Retry history</button></p>';
          query(chart,'button').onclick=()=>present(row);
        }
      },200);
    }
    const fmt = n=>n.toLocaleString('en-US');
    function closeCell(row) {
      const {date,group}=closes.forRow(row);
      if (!positive(row.price)) return '<td><small>No close</small></td>';
      const stamp=date?'<time datetime="'+date+'">'+date+'</time>':'No date';
      return '<td>'+metric(row.price,dollars)+'<small class="rd-date-'+group+'">'+stamp+'</small></td>';
    }
    function valuationLine(row) {
      const parts=[];
      if (cap.selectedIndex) parts.push('Cap '+metric(row.fundamentals.market_cap,compact));
      if (limit.value) parts.push((basis.value==='pe_forward'?'Fwd ':'')+'P/E '+metric(pe(row),decimal,'×'));
      return parts.length?'<small class="rd-values">'+parts.join(' · ')+'</small>':'';
    }
    function drawPage(forceFocus=false) {
      const offset=page*pageSize;
      const slice=visible.slice(offset,offset+pageSize);
      const current=slice.includes(selected)?selected:slice[0];
      const count=query(root,'[data-count]');
      const summary=fmt(visible.length)+' of '+fmt(rows.length)+' instruments'+peCoverage;
      if (count.textContent!==summary) count.textContent=summary;
      query(watch,'[data-total]').textContent='('+fmt(saved.size)+')';
      query(root,'[data-storage]').textContent=temporaryList ? 'Storage unavailable. Changes last until reload.' : 'Star tickers to save in this browser.';
      body.innerHTML = slice.map(r=>'<tr'+(r===current?' class="rd-selected"':'')+'><th scope="row">'+
        '<button type="button" data-star="'+esc(r.symbol)+'" aria-label="Watch '+esc(r.symbol)+'" aria-pressed="'+saved.has(r.symbol)+
        '" title="'+(saved.has(r.symbol)?'Remove from watchlist':'Add to watchlist')+'">'+(saved.has(r.symbol)?'★':'☆')+'</button> <button type="button" data-symbol="'+
        esc(r.symbol)+'" aria-pressed="'+(r===current)+'">'+esc(r.symbol)+'</button><small>'+esc(label(r.name))+
        '</small>'+valuationLine(r)+'</th>'+closeCell(r)+'<td>'+badge(positive(r.price)?r.change_pct:null)+'</td></tr>').join('');
      pageNav.hidden=visible.length<=pageSize;
      previous.disabled=!page;
      next.disabled=offset+pageSize>=visible.length;
      const pageLabel=query(root,'[data-page]');
      const pageText=pageNav.hidden?'':'Page '+fmt(page+1)+' of '+fmt(Math.ceil(visible.length/pageSize));
      if (pageLabel.textContent!==pageText) pageLabel.textContent=pageText;
      if (!current || selected!==current || !detail.firstChild) present(current);
      if (forceFocus) detail.focus();
    }
    function applyValuation(matches) {
      const [,lo,hi]=capBands[cap.selectedIndex];
      const withCap=matches.filter(r=>positive(r.fundamentals?.market_cap));
      const sized=cap.selectedIndex ? withCap.filter(r=>r.fundamentals.market_cap>=lo && r.fundamentals.market_cap<hi) : matches;
      const active=Number(!!cap.selectedIndex)+Number(!!limit.value);
      query(root,'[data-active]').textContent=active?'('+active+' active)':'';
      const summary=['Market cap available for '+fmt(withCap.length)+' of '+fmt(matches.length)+' instruments.'];
      if (cap.selectedIndex) {
        const dates=sized.map(r=>r.fundamentals.cap_retrieved).filter(Boolean).sort();
        if (dates.length) summary.push('Nasdaq caps retrieved '+dates[0]+(dates[0]===dates.at(-1)?'':' to '+dates.at(-1))+'.');
      }
      pending=[];
      peCoverage='';
      let results=sized;
      if (limit.value) {
        const candidates=sized.filter(r=>r.kind!=='ETF' && (r.provider_symbol || positive(pe(r))));
        const covered=candidates.filter(r=>positive(pe(r)));
        peCoverage=' · '+(basis.value==='pe_forward'?'Forward':'Trailing')+' P/E ≤ '+limit.value+'× · '+fmt(covered.length)+' of '+fmt(candidates.length)+' stocks covered';
        results=covered.filter(r=>pe(r)<=Number(limit.value));
        const missing=candidates.filter(r=>!positive(pe(r)) && r.provider_symbol);
        const unchecked=missing.filter(r=>!multiples.has(r.symbol));
        pending=(unchecked.length?unchecked:missing).slice(0,pageSize);
        summary.push('Positive P/E available for '+fmt(covered.length)+' of '+fmt(candidates.length)+' stocks. Only covered stocks can match.');
        if (pending.length) {
          loadPE.textContent=(unchecked.length?'Check':'Retry')+' P/E for '+pending.length+(pending.length===1?' stock':' stocks');
          summary.push('Checks request each ticker separately.');
        }
      } else summary.push('Choose a maximum to screen positive P/E values. Use Watchlist to check saved stocks.');
      loadPE.hidden=!pending.length;
      coverage.textContent=summary.join(' ');
      return results;
    }
    function filter(keepPage=false) {
      batch?.abort();
      batch=undefined;
      const q=search.value.trim().toUpperCase();
      const alias=q.replaceAll('/','.');
      const watched=onlySaved();
      visible=rows.filter(r=>(!watched || saved.has(r.symbol)) &&
        (!q || r.symbol.includes(alias) || r.provider_symbol?.includes(q) || label(r.name).toUpperCase().includes(q)) &&
        (!sector.value || r.sector?.trim().toLowerCase()===sector.value.toLowerCase()) && (!trend.value || r.technicals?.trend===trend.value) &&
        (!venue.value || r.exchange===venue.value) && (!kind.value || r.kind===kind.value));
      if (q) {
        const rank=r=>r.symbol===alias || r.provider_symbol===q ? 0 : r.symbol.startsWith(alias)?1:2;
        visible.sort((a,b)=>rank(a)-rank(b) || a.symbol.localeCompare(b.symbol));
      }
      const counts={all:visible.length,latest:0,earlier:0,missing:0};
      for (const r of visible) counts[closes.forRow(r).group]++;
      for (const output of dateFilter.querySelectorAll('[data-dates]')) {
        const count=fmt(counts[output.dataset.dates]);
        if (output.textContent!==count) output.textContent=count;
      }
      const selectedDate=query(dateFilter,'input:checked').value;
      if (selectedDate!=='all') visible=visible.filter(r=>closes.forRow(r).group===selectedDate);
      visible=applyValuation(visible);
      if (q && visible[0] && (visible[0].symbol===alias || visible[0].provider_symbol===q) && selected!==visible[0]) present(visible[0]);
      page=keepPage ? Math.max(0,Math.min(page,Math.ceil(visible.length/pageSize)-1)) : 0;
      drawPage();
    }
    loadPE.onclick=async()=>{
      if (batch) {filter(true);return;}
      const request=new AbortController();
      batch=request;
      const queue=pending.slice(), total=queue.length;
      let done=0;
      loadPE.textContent='Stop checking';
      coverage.textContent='Checking '+total+' stocks…';
      async function worker() {
        while (queue.length && !request.signal.aborted && root.isConnected) {
          const row=queue.shift();
          try {
            const result=await fetchDetail(row,request.signal);
            if (request.signal.aborted || !root.isConnected) return;
            remember(row,result);
          } catch {
            if (request.signal.aborted || !root.isConnected) return;
            // Failed requests remain retryable after the rest of the shortlist.
            multiples.set(row.symbol,{});
          }
          coverage.textContent='Checked '+(++done)+' of '+total+' stocks…';
        }
      }
      await Promise.all([worker(),worker()]);
      if (request.signal.aborted || !root.isConnected) return;
      const focused=document.activeElement===loadPE;
      filter();
      if (focused && loadPE.hidden) limit.focus({preventScroll:true});
    };
    query(root,'[data-clear-value]').onclick=()=>{
      cap.selectedIndex=0;
      basis.selectedIndex=0;
      limit.selectedIndex=0;
      filter();
    };
    watch.onclick=()=>{
      saved=readWatchlist();
      watch.setAttribute('aria-pressed',String(!onlySaved()));
      showUnavailable();
      filter();
    };
    missingList.onclick=e=>{
      const button=e.target.closest('[data-remove]');
      if (!button) return;
      const index=[...missingList.children].indexOf(button.parentElement);
      updateWatchlist(button.dataset.remove,false);
      showUnavailable();
      filter(true);
      const buttons=missingList.querySelectorAll('button');
      (buttons[Math.min(index,buttons.length-1)] || watch).focus({preventScroll:true});
    };
    body.onclick=e=>{
      const star=e.target.closest('[data-star]');
      if (star) {
        const index=star.closest('tr').sectionRowIndex;
        const symbol=star.dataset.star;
        updateWatchlist(symbol,star.getAttribute('aria-pressed')!=='true');
        if (onlySaved()) {
          showUnavailable();
          filter(true);
        } else drawPage();
        const stars=body.querySelectorAll('[data-star]');
        (stars[Math.min(index,stars.length-1)] || watch).focus({preventScroll:true});
        return;
      }
      const b=e.target.closest('[data-symbol]');
      if (b) {const row=visible.find(r=>r.symbol===b.dataset.symbol); if(row!==selected) present(row); drawPage(true);}
    };
    function changePage(delta) {
      const index=page+delta;
      if (index<0 || index*pageSize>=visible.length) return;
      page=index;
      drawPage();
      query(body,'[data-symbol]')?.focus();
    }
    previous.onclick=()=>changePage(-1);
    next.onclick=()=>changePage(1);
    dateFilter.onchange=()=>filter();
    search.oninput=()=>filter();
    for(const control of [sector,trend,venue,kind,cap,basis,limit]) control.onchange=()=>filter();
    filter();
  }

  function mount(root, known) {
    root.innerHTML = '<div class="rd-desk"><div class="page-heading"><div><h1>Investment research</h1><p class="meta" data-updated>Last Updated · Loading…</p></div></div>' +
      '<section class="panel rd-context" aria-label="Macro and sector context"><div class="rd-head"><h2>Market context</h2><small data-macro-time></small></div><div data-macro></div></section>' +
      '<div data-research></div><details class="rd-methods"><summary>Sources and signal methodology</summary>' +
      '<h3>Reading the dates</h3><p>The update time tells you when the files were generated. The listing date comes from Nasdaq Trader’s directory. The date beside each price is the trading date of that observation.</p>'+
      '<p><strong>Latest</strong> uses the newest dated price in the loaded screener, even when you narrow your search. <strong>Earlier</strong> includes older observations. <strong>Missing</strong> means the feed lacks a price or a valid date. Counts reflect search, watchlist and listing filters before valuation limits.</p>'+
      '<p>Change compares the last two available closes for that instrument. They can be several sessions apart. When SPY has both dates, the detail view counts its closes after the instrument’s date through the latest date. Weekends and holidays add no sessions.</p>'+
      '<h3>Prices and comparisons</h3><p>Yahoo Finance supplies US closing prices. If a daily bar is missing, the refresh can use a verified regular-session price for that date. The detail view flags this substitution. A dash marks an unavailable or inapplicable value.</p>'+
      '<p>SPY comparisons show price changes from the first shared close, excluding dividends. The Treasury figure measures the percentage change in the yield. Sector returns use SPDR sector ETFs.</p>'+
      '<h3>Listings and valuation</h3><p>NYSE coverage includes NYSE American and NYSE Arca. Share classes, preferred shares, listed fund shares and ETFs are searchable individually. Nasdaq supplies sectors and listing market caps. During outages the screener can reuse a cap for up to 14 days from retrieval.</p>'+
      '<p>FINVIZ supplies stock multiples, additional market caps and year-over-year trailing revenue and EPS growth. Yahoo Finance supplies trailing free cash flow. These snapshots can differ in time from the displayed close.</p>'+
      '<p>Trailing P/E uses reported earnings and forward P/E uses estimates. The maximum includes the boundary and excludes ETFs and missing or nonpositive ratios. Checks cover up to 15 stocks at a time and last until you leave this page.</p>'+
      '<h3>Technical signals</h3><p>Simple moving averages (SMAs) use the last 50 or 200 closes. A trend requires 200 closes. Uptrend means close &gt; SMA 50 &gt; SMA 200. Downtrend reverses that order. Other readings are mixed.</p>'+
      '<p>RSI uses Wilder’s 14-period smoothing. Volatility uses the sample standard deviation of 30 log returns between consecutive available prices, annualized by √252.</p></details></div>';
    const desk = root.firstElementChild;
    async function refreshMacro() {
      const section=query(desk,'[data-macro]');
      section.innerHTML=skeleton;
      section.setAttribute('aria-busy','true');
      const result=await load('macro',MACRO_URL);
      if (!desk.isConnected) return;
      section.setAttribute('aria-busy','false');
      section.innerHTML=notice(result,'macro')+(result.data?macroContent(result.data):'');
      const retry=query(section,'[data-retry]');
      if(retry) retry.onclick=refreshMacro;
      query(desk,'[data-macro-time]').textContent='Updated · '+(result.data?formattedTime(result.data.last_updated):'Unavailable');
    }
    async function refreshResearch() {
      const section=query(desk,'[data-research]');
      window.CompassRiskCharts.disposeWithin(section);
      section.innerHTML=skeleton;
      section.setAttribute('aria-busy','true');
      const [research,listings]=await Promise.all([load('research',RESEARCH_URL),load('listings',LISTINGS_URL)]);
      if (!desk.isConnected) return;
      section.setAttribute('aria-busy','false');
      section.innerHTML=notice(research,'research')+notice(listings,'listings');
      for (const b of section.querySelectorAll('[data-retry]')) b.onclick=refreshResearch;
      const directory=listings.data?.tickers || [];
      const lookup=new Map(directory.map(r=>[r.symbol,r]));
      const tracked=research.data?.tickers || [];
      const types=new Map((window.COMPASS?.assets || []).map(r=>[r.ticker,r.type]));
      const rows=tracked.map(r=>{
        const listing=lookup.get(r.symbol);
        lookup.delete(r.symbol);
        return {exchange:'Other research',kind:types.get(r.symbol),...listing,...r};
      });
      rows.push(...lookup.values());
      const stamp=listings.data?.last_updated || research.data?.last_updated;
      query(desk,'[data-updated]').textContent='Last Updated · '+(stamp?formattedTime(stamp):'Unavailable');
      if (!listings.data && !research.data) return;
      const container=document.createElement('div');
      section.append(container);
      screener(container,{tickers:rows,benchmark:research.data?.benchmark,listing_date:listings.data?.listing_date},known);
    }
    return Promise.all([refreshMacro(),refreshResearch()]);
  }
  return {mount};
})();
