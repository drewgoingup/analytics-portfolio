/* Completed daily closes power history. The movers use separate, timestamped quotes. */
window.CompassRiskCharts = (() => {
  'use strict';
  const windowSize = 20;
  const annualPercent = Math.sqrt(252) * 100;
  const dayMs = 86_400_000;
  const maxCloseGap = 7 * dayMs;
  const number = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const monthYear = new Intl.DateTimeFormat('en-US', { month: 'short', year:'2-digit', timeZone:'UTC' });
  const active = new Map();
  let themeObserver = null;

  function percent(value, signed = false) {
    if (!Number.isFinite(value)) return '—';
    const sign = value < 0 ? '−' : signed && value > 0 ? '+' : '';
    return sign + number.format(Math.abs(value)) + '%';
  }

  function history(asset) {
    const ordered = new Map();
    for (const point of asset?.history || []) {
      const date = point?.date;
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const t = Date.parse(date + 'T00:00:00Z');
      if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== date) continue;
      const close = Number.isFinite(point.close) && point.close > 0 ? point.close : null;
      ordered.set(date, { date, t, close });
    }
    return [...ordered.values()].sort((a, b) => a.t - b.t);
  }

  function sampleSD(values) {
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const ss = values.reduce((sum, v) => sum + (v - mean) ** 2, 0);
    return Math.sqrt(ss / (values.length - 1));
  }

  // A daily observation following a long feed outage is not a one-session return.
  function historicalSeries(asset) {
    const points = history(asset);
    const byDate = new Map();
    const recent = [];
    let previous;
    for (const point of points) {
      let change = null;
      if (previous?.close && point.close && point.t - previous.t <= maxCloseGap) {
        change = Math.log(point.close / previous.close);
      }
      if (change === null) recent.length = 0;
      else {
        recent.push(change);
        if (recent.length > windowSize) recent.shift();
      }
      byDate.set(point.date, {
        close: point.close, change, from: previous?.date,
        vol: recent.length === windowSize ? sampleSD(recent) * annualPercent : null
      });
      previous = point;
    }
    return byDate;
  }

  function prepare(asset, benchmark, sessions) {
    const different = benchmark && asset?.symbol !== benchmark.symbol;
    const series = [asset, ...(different ? [benchmark] : [])].filter(Boolean).map(item => ({
      name: item.label || item.symbol, data: historicalSeries(item)
    }));
    const dates = [...new Set(series.flatMap(item => [...item.data.keys()]))].sort();
    const limit = Number.isInteger(sessions) && sessions > 0 ? sessions : 60;
    return { series, dates: dates.slice(-(limit + 1)) };
  }

  function metrics(asset, benchmark, sessions = 60) {
    const { series, dates } = prepare(asset, benchmark, sessions);
    const a = series[0]?.data;
    const b = benchmark && (series[1]?.data || a);
    const aDate = a ? [...a.keys()].at(-1) : null;
    const bDate = b ? [...b.keys()].at(-1) : null;
    const pairs = [];
    for (const date of dates.slice(1)) {
      const x = a?.get(date);
      const y = b?.get(date);
      if (Number.isFinite(x?.change) && Number.isFinite(y?.change) && x.from === y.from && x.from >= dates[0]) {
        pairs.push({ date, a: x.change, b: y.change });
      }
    }
    let correlation = null;
    let beta = null;
    if (pairs.length >= windowSize) {
      const meanA = pairs.reduce((sum, p) => sum + p.a, 0) / pairs.length;
      const meanB = pairs.reduce((sum, p) => sum + p.b, 0) / pairs.length;
      let cross = 0, ssA = 0, ssB = 0;
      for (const pair of pairs) {
        const da = pair.a - meanA, db = pair.b - meanB;
        cross += da * db;
        ssA += da ** 2;
        ssB += db ** 2;
      }
      if (ssB > 1e-20) beta = cross / ssB;
      if (ssB > 1e-20 && ssA > 1e-20) correlation = Math.max(-1, Math.min(1, cross / Math.sqrt(ssA * ssB)));
    }
    const volatility = a?.get(aDate)?.vol ?? null;
    const benchmarkVolatility = b?.get(bDate)?.vol ?? null;
    return {
      volatility, benchmarkVolatility, correlation, beta, pairedReturns: pairs.length,
      volatilityDate: volatility === null ? null : aDate,
      benchmarkVolatilityDate: benchmarkVolatility === null ? null : bDate,
      pairedThrough: pairs.at(-1)?.date ?? null
    };
  }

  function plotData(asset, benchmark, sessions, type) {
    const { series, dates } = prepare(asset, benchmark, sessions);
    const observed = series.filter(item => dates.some(date => Number.isFinite(item.data.get(date)?.close)));
    let displayed = dates;
    if (type === 'performance' && observed.length) {
      const start = dates.findIndex(date => series.every(item => Number.isFinite(item.data.get(date)?.close)));
      displayed = start < 0 ? [] : dates.slice(start);
    }
    return {
      dates: displayed,
      series: observed.map(item => {
        const base = item.data.get(displayed[0])?.close;
        return { name: item.name, values: displayed.map(date => {
          const data = item.data.get(date);
          if (type === 'price') return data?.close ?? null;
          if (type === 'volatility') return data?.vol ?? null;
          return data?.close && base ? (data.close / base - 1) * 100 : null;
        }) };
      })
    };
  }

  const style = `
    .rc-plot { width:100%;min-width:0; }
    .rc-plot-canvas { display:block;width:100%;height:196px;touch-action:pan-y; }
    .rc-plot-canvas:focus-visible, .rc-mover:focus-visible { outline:2px solid var(--blue,#1257a3);outline-offset:2px; }
    .rc-readout { display:flex;align-items:center;flex-wrap:wrap;gap:4px 14px;min-height:28px;
      color:var(--muted,#56677e);font-size:.74rem;font-variant-numeric:tabular-nums; }
    .rc-readout time { font-family:ui-monospace,monospace; }
    .rc-series { display:inline-flex;align-items:center;gap:5px; }
    .rc-series i { display:inline-block;width:14px;border-top:2px solid var(--series); }
    .rc-series:nth-child(3) i {border-top-style:dashed;}
    .rc-readout b {color:var(--ink,#142641);}
    .rc-empty {margin:0;padding:16px 0;color:var(--muted,#56677e);font-size:.83rem;}
    .rc-mover-list {display:grid;gap:3px;min-width:0;}
    .rc-mover {display:grid!important;grid-template-columns:minmax(56px,auto) minmax(48px,1fr) 76px;
      align-items:center;gap:8px;padding:4px 7px!important;min-height:32px;width:100%;border:1px solid transparent!important;
      border-radius:4px!important;background:transparent!important;color:var(--ink,#142641)!important;
      text-align:left;line-height:1.35;font-weight:600;font-size:.8rem;}
    .rc-mover:hover,.rc-mover[aria-pressed=true] {background:var(--soft,#eaf0ff)!important;
      border-color:var(--line,#d6e0f0)!important;}
    .rc-mover b,.rc-mover output {font-variant-numeric:tabular-nums;}
    .rc-mover b {min-width:48px;}
    .rc-bar {position:relative;height:16px;background:color-mix(in srgb,var(--line,#d6e0f0) 42%,transparent);border-radius:2px;}
    .rc-bar::after {content:"";position:absolute;top:-2px;bottom:-2px;left:50%;border-left:1px solid var(--muted,#56677e);}
    .rc-bar i {position:absolute;top:2px;bottom:2px;background:var(--move-color);border-radius:1px;}
    .rc-mover output {text-align:right;color:var(--move-color);}
    @media (max-width:500px) {.rc-plot-canvas{height:180px;}.rc-mover{grid-template-columns:55px minmax(25px,1fr) 65px;}}
  `;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function ensureStyle() {
    if (document.getElementById('compass-risk-charts-style')) return;
    const sheet = element('style', '', style);
    sheet.id = 'compass-risk-charts-style';
    document.head.append(sheet);
  }

  function dispose(host) {
    const previous = active.get(host);
    if (previous) {
      previous.stop();
      active.delete(host);
    }
    if (!active.size && themeObserver) {
      themeObserver.disconnect();
      themeObserver = null;
    }
  }

  function disposeWithin(container) {
    for (const host of active.keys()) {
      if (container === host || container.contains(host)) dispose(host);
    }
  }

  function movers(host, {rows = [], selected, onSelect} = {}) {
    if (!host) return;
    ensureStyle();
    const previousFocus = host.contains(document.activeElement) ? document.activeElement.dataset.symbol : null;
    const members = rows.filter(row => Number.isFinite(row.changePct))
      .slice().sort((a,b) => Math.abs(b.changePct) - Math.abs(a.changePct) || a.symbol.localeCompare(b.symbol));
    if (!members.length) {
      host.replaceChildren(element('p', 'rc-empty', 'No comparable percentage moves are available.'));
      return;
    }
    const limit = Math.max(...members.map(row => Math.abs(row.changePct)), 0.01);
    const list = element('div', 'rc-mover-list');
    for (const row of members) {
      const button = element('button', 'rc-mover');
      button.type = 'button';
      button.dataset.symbol = row.symbol;
      button.setAttribute('aria-pressed', String(selected === row.symbol));
      button.setAttribute('aria-label', (row.name || row.label || row.symbol) + ', ' + percent(row.changePct, true));
      button.style.setProperty('--move-color', row.changePct > 0 ? 'var(--pos,#087456)' : row.changePct < 0 ? 'var(--neg,#b53b43)' : 'var(--muted,#56677e)');
      const track = element('span', 'rc-bar');
      track.setAttribute('aria-hidden', 'true');
      const bar = element('i');
      bar.style[row.changePct < 0 ? 'right' : 'left'] = '50%';
      bar.style.width = (Math.abs(row.changePct) / limit * 50) + '%';
      track.append(bar);
      button.append(element('b', '', row.label || row.symbol), track, element('output', '', percent(row.changePct, true)));
      button.addEventListener('click', () => onSelect?.(row.symbol));
      list.append(button);
    }
    host.replaceChildren(list);
    if (previousFocus) [...list.children].find(btn => btn.dataset.symbol === previousFocus)?.focus({preventScroll:true});
  }

  function ticks(low, high) {
    const span = (high - low) || Math.max(1, Math.abs(high) * .12);
    const raw = span / 4;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const step = ([1,2,2.5,5,10].find(x => x * magnitude >= raw) || 10) * magnitude;
    const floor = Math.floor(low / step) * step;
    const ceiling = Math.max(floor + step, Math.ceil(high / step) * step);
    const values = [];
    for (let i = 0; i <= Math.round((ceiling - floor) / step); i++) values.push(floor + i * step);
    return { floor, ceiling, values, digits: Math.min(4, Math.max(0, -Math.floor(Math.log10(step)) + (step / magnitude === 2.5 ? 1 : 0))) };
  }

  function chart(host, {asset, benchmark, sessions = 60}, type) {
    if (!host) return;
    ensureStyle();
    const hadFocus = host.contains(document.activeElement);
    const previousDate = hadFocus ? host.querySelector('time')?.dateTime : null;
    dispose(host);
    const model = plotData(asset, benchmark, sessions, type);
    const {dates} = model;
    const lines = model.series.filter(line => line.values.some(Number.isFinite));
    if (!lines.length || dates.length < 2) {
      const reason = type === 'price' ? 'At least two closing prices are needed for this chart.' : type === 'performance' ? 'At least two closes and a common starting date are needed for comparison.' : 'Volatility requires 21 completed closes for 20 daily returns.';
      host.replaceChildren(element('p', 'rc-empty', reason));
      return;
    }
    const wrap = element('div', 'rc-plot');
    const canvas = element('canvas', 'rc-plot-canvas');
    const name = type === 'price' ? 'Closing price in US dollars' : type === 'performance' ? 'Cumulative price return' : 'Annualized 20-session realized volatility';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'slider');
    canvas.setAttribute('aria-label', name + ', observation date. Use left and right arrow keys to inspect the chart.');
    canvas.setAttribute('aria-valuemin','1');
    canvas.setAttribute('aria-valuemax', String(dates.length));
    canvas.setAttribute('aria-orientation','horizontal');
    const readout = element('div', 'rc-readout');
    const time = element('time');
    readout.append(time);
    const values = lines.map((line,i) => {
      const legend = element('span', 'rc-series');
      legend.style.setProperty('--series', i === 0 ? 'var(--blue,#0033a0)' : 'var(--pos,#087456)');
      const value = element('b');
      legend.append(element('i'), document.createTextNode(line.name), value);
      readout.append(legend);
      return value;
    });
    wrap.append(canvas, readout);
    host.replaceChildren(wrap);
    const all = lines.flatMap(line => line.values.filter(Number.isFinite));
    const scale = type === 'price' ? ticks(Math.min(...all),Math.max(...all)) : ticks(Math.min(0,...all), Math.max(0,...all));
    let index = dates.includes(previousDate) ? dates.indexOf(previousDate) : dates.length - 1;
    let width = 0, height = 0;
    let left = 44, right = 0;
    const top = 12;
    const ctx = canvas.getContext('2d');

    function paint() {
      if (!host.isConnected) { dispose(host); return; }
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      if (width < 20 || height < 30 || !ctx) return;
      const dpi = Math.min(window.devicePixelRatio || 1, 3);
      const pixelsW = Math.round(width*dpi), pixelsH = Math.round(height*dpi);
      if (canvas.width !== pixelsW || canvas.height !== pixelsH) {
        canvas.width = pixelsW;
        canvas.height = pixelsH;
      }
      ctx.setTransform(dpi,0,0,dpi,0,0);
      ctx.clearRect(0,0,width,height);
      const computed = getComputedStyle(canvas);
      const color = (key,fallback) => computed.getPropertyValue(key).trim() || fallback;
      const ink = color('--muted','#56677e');
      const grid = color('--line','#d6e0f0');
      const colors = [color('--blue','#0033a0'),color('--pos','#087456')];
      ctx.font = '11px system-ui,sans-serif';
      const yLabels = scale.values.map(value => type === 'price' ? '$' + Number(value.toFixed(scale.digits)) : Number(value.toFixed(scale.digits)) + '%');
      left = Math.max(34,...yLabels.map(label => ctx.measureText(label).width + 8));
      right = width - 7;
      const bottom = height - 23;
      const x = i => left + i * (right-left)/(dates.length-1);
      const y = v => top + (scale.ceiling - v) * (bottom-top)/(scale.ceiling-scale.floor);
      ctx.setLineDash([]);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      scale.values.forEach((tick,i) => {
        ctx.fillStyle = ink;
        ctx.fillText(yLabels[i], left-5, y(tick));
        ctx.strokeStyle = grid;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(left,y(tick)); ctx.lineTo(right,y(tick)); ctx.stroke();
      });
      const labelCount = Math.min(dates.length, Math.max(2, Math.min(5, Math.floor((right-left)/75))));
      for (let i=0; i<labelCount; i++) {
        const position = Math.round(i * (dates.length-1)/(labelCount-1));
        ctx.textAlign = i === 0 ? 'left' : i === labelCount-1 ? 'right' : 'center';
        ctx.fillStyle = ink;
        const formatter = Date.parse(dates.at(-1)) - Date.parse(dates[0]) > 366 * dayMs ? monthYear : shortDate;
        ctx.fillText(formatter.format(Date.parse(dates[position])), x(position), bottom + 14);
      }
      lines.forEach((line,seriesIndex) => {
        ctx.strokeStyle = colors[seriesIndex];
        ctx.fillStyle = colors[seriesIndex];
        ctx.lineWidth = 2;
        ctx.setLineDash(seriesIndex ? [6,3] : []);
        ctx.beginPath();
        let previous = null;
        for (let i=0; i<dates.length; i++) {
          const value = line.values[i];
          if (!Number.isFinite(value)) { previous = null; continue; }
          const timestamp = Date.parse(dates[i]);
          if (previous !== null && timestamp-previous <= maxCloseGap) ctx.lineTo(x(i),y(value));
          else ctx.moveTo(x(i),y(value));
          previous = timestamp;
        }
        ctx.stroke();
        // Individual points remain visible across market holidays and sparse calendars.
        ctx.setLineDash([]);
        for (let i=0; i<dates.length; i++) {
          if (!Number.isFinite(line.values[i])) continue;
          ctx.beginPath(); ctx.arc(x(i),y(line.values[i]),1.4,0,Math.PI*2); ctx.fill();
        }
      });
      ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.setLineDash([2,4]);
      ctx.beginPath(); ctx.moveTo(x(index),top); ctx.lineTo(x(index),bottom); ctx.stroke();
      ctx.setLineDash([]);
      lines.forEach((line,i) => {
        if (!Number.isFinite(line.values[index])) return;
        ctx.fillStyle = colors[i];
        ctx.beginPath();ctx.arc(x(index),y(line.values[index]),3.2,0,Math.PI*2);ctx.fill();
      });
    }

    function inspect(next) {
      index = Math.max(0,Math.min(dates.length-1,next));
      time.textContent = dates[index]; time.dateTime = dates[index];
      const descriptions = lines.map((line,i) => {
        const value = line.values[index];
        values[i].textContent = type === 'price' && Number.isFinite(value) ? '$' + number.format(value) : percent(value, type === 'performance');
        return line.name + ' ' + (Number.isFinite(value) ? values[i].textContent : 'unavailable');
      });
      canvas.setAttribute('aria-valuenow',String(index+1));
      canvas.setAttribute('aria-valuetext', dates[index]+', '+descriptions.join(', '));
      paint();
    }
    function pointer(event) {
      if (right <= left) return;
      const offset = event.clientX - canvas.getBoundingClientRect().left;
      inspect(Math.round((offset-left)/(right-left)*(dates.length-1)));
    }
    canvas.addEventListener('pointermove', pointer);
    canvas.addEventListener('pointerdown', pointer);
    canvas.addEventListener('keydown', event => {
      const keys = { ArrowLeft:index-1, ArrowDown:index-1, ArrowRight:index+1, ArrowUp:index+1,
        PageDown:index-5, PageUp:index+5, Home:0, End:dates.length-1 };
      if (Object.hasOwn(keys,event.key)) {event.preventDefault(); inspect(keys[event.key]);}
    });
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    active.set(host, {paint, stop:() => observer.disconnect()});
    if (!themeObserver) {
      themeObserver = new MutationObserver(() => { for (const item of active.values()) item.paint(); });
      themeObserver.observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});
    }
    inspect(index);
    if (hadFocus) canvas.focus({preventScroll:true});
  }

  return {
    movers, metrics, dispose, disposeWithin,
    price: (host, options) => chart(host, options, 'price'),
    performance: (host, options) => chart(host, options, 'performance'),
    volatility: (host, options) => chart(host, options, 'volatility')
  };
})();
