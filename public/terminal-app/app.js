/* Ledger Terminal — front end. Pages: Home (search), Company (Overview · Financials · Compare · Chart · News · Filings), Macro, Excel API. */
'use strict';

/* ================================================================== state */
const S = { layout: null, items: {}, macro: [], co: {}, charts: [], lw: [] };
const F = {   // financial statements view
  st: 'income', freq: 'annual', pres: { income: 'multi', balance: 'report', cashflow: 'indirect', ratios: 'all' },
  view: 'values', units: 'auto', dec: 'auto', neg: 'paren', order: 'asc', from: '', to: '', level: 3, ov: {}, sel: [],
};
const C = {   // compare view
  st: 'income', freq: 'annual', mode: 'latest', years: 3, view: 'values', units: 'auto', dec: 'auto', neg: 'paren', level: 2, ov: {}, sel: 'Revenue',
};
const PX = { range: '1Y', type: 'candle', interval: 'D', ma: true, log: false };
const M = { range: '5Y', tf: 'level' };
const ORIGIN = location.origin;

/* ================================================================== helpers */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const palette = () => [1, 2, 3, 4, 5, 6, 7, 8].map(i => css('--s' + i));
const isNum = v => typeof v === 'number' && isFinite(v);
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const svgUse = (id, cls = '') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); if (cls) s.setAttribute('class', cls); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#' + id); s.append(u); return s; };
const searchIcon = () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'; return s; };
const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.innerHTML = d; return s; };
const IC = {
  download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14"/>', csv: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>', ext: '<path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12 5 5 9-10"/>', arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
};
/* Online (atrail.online) edition: no server. Data files are rebuilt daily from SEC EDGAR and FRED
   by terminal/build_data.py, so api() reads those files instead of calling /api/. */
const DATA = 'data/';
const EMBED = window.parent !== window;
let COMPANIES = null;
async function getJSON(p) {
  const r = await fetch(DATA + p, { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status === 404 ? 'not found' : r.statusText);
  return r.json();
}
// Company files are gzip-compressed to fit thousands of companies on the site; the browser unpacks them.
async function loadCo(t) {
  const r = await fetch(DATA + 'co/' + t + '.json.gz', { cache: 'no-cache' });
  if (r.ok && typeof DecompressionStream !== 'undefined') {
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf[0] === 0x1f && buf[1] === 0x8b) return JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
    return JSON.parse(new TextDecoder().decode(buf));   // already unpacked by the server
  }
  return getJSON('co/' + t + '.json');
}
async function companies() { if (!COMPANIES) COMPANIES = await getJSON('companies.json'); return COMPANIES; }
async function findCo(t) { t = t.toUpperCase().replace('.', '-'); const L = await companies(); return L.find(c => c.ticker === t || (c.aliases || []).includes(t)); }
async function searchLocal(q, n = 12) {
  q = q.trim().toUpperCase(); if (!q) return [];
  const L = await companies(), out = [], seen = new Set();
  const add = c => { if (!seen.has(c.ticker) && out.length < n) { seen.add(c.ticker); out.push(c); } };
  L.filter(c => c.ticker === q || (c.aliases || []).includes(q)).forEach(add);
  L.filter(c => c.ticker.startsWith(q)).forEach(add);
  L.filter(c => c.name.toUpperCase().includes(q)).forEach(add);
  return out;
}
async function api(path) {
  const [p, q = ''] = path.split('?'), qs = new URLSearchParams(q), parts = p.split('/');
  switch (parts[0]) {
    case 'layout': return getJSON('layout.json');
    case 'search': return searchLocal(qs.get('q') || '');
    case 'popular': return (await companies()).slice(0, +(qs.get('n') || 24));
    case 'status': return getJSON('status.json');
    case 'news': {   // refreshed every 3 hours by terminal/build_news.py
      const r = await fetch('news/' + parts[1].toUpperCase() + '.json', { cache: 'no-cache' });
      return r.ok ? (await r.json()).items || [] : [];
    }
    case 'macro': return parts[1] ? getJSON('macro/' + parts[1].toUpperCase() + '.json') : getJSON('macro.json');
    case 'company': {
      const c = await findCo(parts[1]);
      if (!c) throw new Error(`${parts[1].toUpperCase()} isn't covered. The terminal has ${(await companies()).length.toLocaleString()} companies that publish financial statements with the SEC.`);
      return loadCo(c.ticker);
    }
    case 'peers': {
      const L = await companies(), me = await findCo(parts[1]);
      return me && me.sic ? L.filter(c => c.sic === me.sic && c.ticker !== me.ticker).slice(0, 16) : [];
    }
  }
  throw new Error('not available online');
}
function toast(msg) {
  const t = $('#toast'); t.innerHTML = ''; t.append(icon(IC.check), msg); t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2400);
}
function destroyCharts() { S.charts.forEach(c => c.destroy()); S.charts = []; S.lw.forEach(c => { try { c.remove(); } catch (e) {} }); S.lw = []; }
// Amounts are in each company's reporting currency (USD for most; EUR, TWD, CNY... for foreign filers).
let CUR = 'USD';
const CUR_SYM = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', CNY: 'CN¥', INR: '₹', CAD: 'C$', AUD: 'A$', BRL: 'R$', KRW: '₩', TWD: 'NT$', HKD: 'HK$', CHF: 'CHF ', ILS: '₪' };
const curSym = c => CUR_SYM[c || 'USD'] ?? (c + ' ');
function money(v, d = 1, cur = CUR) {
  if (!isNum(v)) return '—';
  const a = Math.abs(v), s = v < 0 ? '−' : '', $ = curSym(cur);
  if (a >= 1e12) return `${s}${$}${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${s}${$}${(a / 1e9).toFixed(d)}B`;
  if (a >= 1e6) return `${s}${$}${(a / 1e6).toFixed(d)}M`;
  if (a >= 1e3) return `${s}${$}${(a / 1e3).toFixed(d)}K`;
  return `${s}${$}${a.toFixed(2)}`;
}
const pct = (v, d = 1) => isNum(v) ? (v * 100).toFixed(d) + '%' : '—';
const mult = (v, d = 1) => isNum(v) ? v.toFixed(d) + 'x' : '—';
const nfmt = (v, d = 2) => isNum(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
function chg(v) {
  if (!isNum(v)) return el('span', { class: 'muted' }, '—');
  return el('span', { class: 'chg ' + (v >= 0 ? 'up' : 'down') }, `${v >= 0 ? '▲' : '▼'} ${Math.abs(v * 100).toFixed(2)}%`);
}
function timeAgo(iso) {
  const t = new Date(iso).getTime(); if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
}
const periodLabel = p => p.replace(/^FY(\d{4})Q(\d)$/, (_, y, q) => `Q${q} FY${y.slice(2)}`);
const initials = (t) => t.replace(/[^A-Z]/g, '').slice(0, 4) || t.slice(0, 3);
// Company logo (saved daily into data/logos by build_data.py); falls back to the ticker if there is none.
const avatar = (t, lg) => {
  const box = el('div', { class: `avatar logo${lg ? ' lg' : ''}` });
  const img = el('img', { src: `${DATA}logos/${t}.png`, alt: '', loading: 'lazy' });
  img.onerror = () => { box.className = `avatar${lg ? ' lg' : ''}${initials(t).length > 3 ? ' s4' : ''}`; box.textContent = initials(t); };
  box.append(img);
  return box;
};
async function getCo(t, force) { t = t.toUpperCase(); if (!force && S.co[t]) return S.co[t]; S.co[t] = await api('company/' + t); return S.co[t]; }
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
function fyeText(f) { if (!f) return '—'; return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+f.slice(0, 2) - 1] + ' ' + (+f.slice(2)); }
// SEC names carry filing suffixes ("Costco Wholesale Corp /New", "ABC Inc /DE/"): drop them, and title-case ALL-CAPS names
const titleCase = s => {
  if (!s) return s;
  s = s.replace(/\s*\/[A-Za-z]{1,4}\/?\s*$/, '').trim();
  const words = s.split(/\s+/), caps = words.filter(w => /[A-Z]{2,}/.test(w) && w === w.toUpperCase()).length;
  return caps * 2 >= words.length ? s.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase()) : s;
};
// "Eli Lilly & Co" -> "Eli Lilly", "Tesla, Inc." -> "Tesla", "Meta Platforms, Inc." -> "Meta"
const shortName = s => {
  const w = titleCase(s).replace(/[,.]/g, '').split(/\s+/).filter(x => !/^(inc|corp|corporation|co|company|holdings?|ltd|plc|&|the|group|platforms|com|class|[a-c])$/i.test(x));
  return w.slice(0, w[0] && w[0].length <= 4 ? 2 : 1).join(' ');
};

/* ================================================================== TradingView (free embeddable widgets: live price chart + news) */
const TV_EX = { Nasdaq: 'NASDAQ', NYSE: 'NYSE', 'NYSE American': 'AMEX', 'NYSE Arca': 'AMEX', CBOE: 'CBOE' };
function tvSymbol(m) { const t = m.ticker.replace('-', '.'); const ex = TV_EX[(m.exchanges || []).find(x => TV_EX[x])]; return ex ? `${ex}:${t}` : t; }
function tvWidget(kind, cfg, h) {
  const box = el('div', { class: 'tradingview-widget-container tv-box', style: `height:${h}px` }, el('div', { class: 'tradingview-widget-container__widget', style: 'height:100%' }));
  const s = document.createElement('script');
  s.src = `https://s3.tradingview.com/external-embedding/embed-widget-${kind}.js`; s.async = true; s.textContent = JSON.stringify(cfg);
  box.append(s); return box;
}
const tvTheme = () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');
const tvChart = (m, h, range) => tvWidget('advanced-chart', { autosize: false, width: '100%', height: h, symbol: tvSymbol(m), interval: 'D', ...(range ? { range } : {}), timezone: 'America/New_York', theme: tvTheme(), style: '1', locale: 'en',
  allow_symbol_change: false, hide_volume: false, support_host: 'https://www.tradingview.com' }, h);
const tvNews = (m, h) => tvWidget('timeline', { feedMode: 'symbol', symbol: tvSymbol(m), isTransparent: true, displayMode: 'regular', width: '100%', height: h, colorTheme: tvTheme(), locale: 'en' }, h);

/* ================================================================== charts */
function cjsTheme() {
  const d = Chart.defaults;
  d.color = css('--muted'); d.borderColor = css('--grid'); d.font.family = 'Rubik, system-ui, sans-serif'; d.font.size = 12;
  const tt = d.plugins.tooltip;
  tt.backgroundColor = css('--card'); tt.titleColor = css('--ink'); tt.bodyColor = css('--ink'); tt.borderColor = css('--border'); tt.borderWidth = 1;
  tt.padding = 10; tt.cornerRadius = 10; tt.titleFont = { weight: '600' }; tt.boxPadding = 4;
  d.plugins.legend.labels.boxWidth = 10; d.plugins.legend.labels.boxHeight = 10; d.plugins.legend.labels.padding = 14;
}
function chart(canvas, { labels, sets, type = 'bar', fmt = v => money(v), yZero = true, single = false, legend }) {
  const cols = palette();
  const brand = css('--brand');
  const ds = sets.map((s, i) => {
    const c = s.color || (single ? brand : cols[i % cols.length]);
    return type === 'bar'
      ? { label: s.label, data: s.data, backgroundColor: s.colors || c, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 44, categoryPercentage: .78, barPercentage: .9 }
      : { label: s.label, data: s.data, borderColor: c, backgroundColor: c, borderWidth: 2, pointRadius: labels.length > 40 ? 0 : 3, pointHoverRadius: 5, tension: 0, spanGaps: true };
  });
  const ch = new Chart(canvas, {
    type, data: { labels, datasets: ds },
    options: {
      responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: legend ?? sets.length > 1, position: 'top', align: 'start', labels: { usePointStyle: type === 'line', pointStyle: 'line' } },
        tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmt(c.parsed.y)}` } } },
      scales: {
        x: { grid: { display: false }, border: { color: css('--axis') }, ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 14 } },
        y: { beginAtZero: yZero, grid: { color: css('--grid') }, border: { display: false }, ticks: { callback: v => fmt(v) } },
      },
    },
  });
  S.charts.push(ch); return ch;
}
function spark(canvas, pts, color) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth || 220, h = canvas.clientHeight || 38;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d'); g.scale(dpr, dpr);
  if (!pts || pts.length < 2) return;
  const ys = pts.map(p => p[1]), mn = Math.min(...ys), mx = Math.max(...ys), r = mx - mn || 1;
  const xy = (p, i) => [i / (pts.length - 1) * (w - 2) + 1, h - 3 - (p[1] - mn) / r * (h - 6)];
  const grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, color + '33'); grad.addColorStop(1, color + '00');
  g.beginPath(); pts.forEach((p, i) => { const [x, y] = xy(p, i); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.lineTo(w - 1, h); g.lineTo(1, h); g.fillStyle = grad; g.fill();
  g.beginPath(); pts.forEach((p, i) => { const [x, y] = xy(p, i); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.strokeStyle = color; g.lineWidth = 1.6; g.stroke();
}

/* ---------------------------------------------------------------- price chart */
function aggregate(rows, iv) {
  if (iv === 'D') return rows;
  const out = new Map();
  for (const r of rows) {
    const d = new Date(r[0] + 'T00:00:00Z'); let k;
    if (iv === 'W') { const m = new Date(d); m.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); k = m.toISOString().slice(0, 10); } else k = r[0].slice(0, 7) + '-01';
    const o = out.get(k);
    if (!o) out.set(k, [k, r[1], r[2], r[3], r[4], r[5]]); else { o[2] = Math.max(o[2], r[2]); o[3] = Math.min(o[3], r[3]); o[4] = r[4]; o[5] += r[5]; }
  }
  return [...out.values()];
}
function rangeStart(range) {
  const d = new Date();
  if (range === 'YTD') return `${d.getFullYear()}-01-01`;
  if (range === 'MAX') return null;
  d.setMonth(d.getMonth() - { '1M': 1, '3M': 3, '6M': 6, '1Y': 12, '2Y': 24, '5Y': 60, '10Y': 120 }[range]);
  return d.toISOString().slice(0, 10);
}
function sma(rows, n) { const out = []; let s = 0; rows.forEach((r, i) => { s += r[4]; if (i >= n) s -= rows[i - n][4]; if (i >= n - 1) out.push({ time: r[0], value: s / n }); }); return out; }
async function priceChart(box, ticker, opt) {
  box.innerHTML = ''; box.append(el('div', { class: 'empty' }, el('span', { class: 'spin' }), '  Loading prices…'));
  let data; try { data = await api('prices/' + ticker); } catch (e) { data = { rows: [] }; }
  box.innerHTML = '';
  const all = data.rows;
  if (!all.length) { box.append(el('div', { class: 'empty' }, 'No price data for ' + ticker)); return; }
  const start = rangeStart(opt.range);
  const firstIdx = start ? Math.max(0, all.findIndex(r => r[0] >= start)) : 0;
  const rowsAll = aggregate(all.slice(Math.max(0, firstIdx - 260)), opt.interval);
  const rows = start ? rowsAll.filter(r => r[0] >= start) : rowsAll;
  const legend = el('div', { class: 'px-legend' }); box.append(legend);
  const chartObj = LightweightCharts.createChart(box, {
    autoSize: true,
    layout: { background: { type: 'solid', color: css('--card') }, textColor: css('--muted'), fontFamily: 'Rubik, system-ui, sans-serif' },
    grid: { vertLines: { visible: false }, horzLines: { color: css('--grid') } },
    rightPriceScale: { borderVisible: false, mode: opt.log ? 1 : 0 }, timeScale: { borderColor: css('--axis') }, crosshair: { mode: 0 },
  });
  S.lw.push(chartObj);
  const up = css('--up-mark'), down = css('--down-mark'), brand = css('--brand');
  let main;
  if (opt.type === 'candle') {
    main = chartObj.addCandlestickSeries({ upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down });
    main.setData(rows.map(r => ({ time: r[0], open: r[1], high: r[2], low: r[3], close: r[4] })));
  } else if (opt.type === 'area') {
    main = chartObj.addAreaSeries({ lineColor: brand, topColor: brand + '44', bottomColor: brand + '05', lineWidth: 2 });
    main.setData(rows.map(r => ({ time: r[0], value: r[4] })));
  } else { main = chartObj.addLineSeries({ color: brand, lineWidth: 2 }); main.setData(rows.map(r => ({ time: r[0], value: r[4] }))); }
  const vol = chartObj.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false });
  chartObj.priceScale('vol').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
  vol.setData(rows.map(r => ({ time: r[0], value: r[5], color: (r[4] >= r[1] ? up : down) + '55' })));
  const mas = [];
  if (opt.ma) {
    const per = opt.interval === 'D' ? [50, 200] : opt.interval === 'W' ? [10, 40] : [10, 20];
    [[per[0], css('--s4')], [per[1], css('--s7')]].forEach(([n, c]) => {
      const s = chartObj.addLineSeries({ color: c, lineWidth: 1.5, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
      s.setData(sma(rowsAll, n).filter(p => !start || p.time >= start)); mas.push([n, c, s]);
    });
  }
  chartObj.timeScale().fitContent();
  const last = rows[rows.length - 1], first = rows[0];
  const show = (r, mv) => {
    legend.innerHTML = '';
    const ch = r[4] / (first[4] || r[4]) - 1;
    legend.append(el('b', {}, ticker), `  ${r[0]}  O ${nfmt(r[1])}  H ${nfmt(r[2])}  L ${nfmt(r[3])}  C `, el('b', {}, nfmt(r[4])), `  Vol ${(r[5] / 1e6).toFixed(1)}M  `,
      el('span', { class: ch >= 0 ? 'up' : 'down' }, `${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(1)}% in range`));
    (mv || []).forEach(([n, c, v]) => isNum(v) && legend.append('  ', el('span', { style: `color:${c}` }, `MA${n} ${nfmt(v)}`)));
  };
  show(last);
  const byT = new Map(rows.map(r => [r[0], r]));
  chartObj.subscribeCrosshairMove(p => {
    if (!p.time) return show(last);
    const t = typeof p.time === 'string' ? p.time : `${p.time.year}-${String(p.time.month).padStart(2, '0')}-${String(p.time.day).padStart(2, '0')}`;
    const r = byT.get(t); if (r) show(r, mas.map(([n, c, s]) => [n, c, (p.seriesData.get(s) || {}).value]));
  });
}
function seg(state, key, opts, onChange) {
  return el('div', { class: 'seg' }, opts.map(([v, l, dis]) => el('button', { class: state[key] === v ? 'on' : '', disabled: dis, onclick: () => { state[key] = v; onChange(); } }, l)));
}
function priceControls(st, redraw) {
  return el('div', { class: 'toolbar', style: 'margin-bottom:14px' },
    seg(st, 'range', ['1M', '3M', '6M', 'YTD', '1Y', '5Y', '10Y', 'MAX'].map(x => [x, x]), redraw),
    seg(st, 'type', [['candle', 'Candles'], ['line', 'Line'], ['area', 'Area']], redraw),
    seg(st, 'interval', [['D', 'Daily'], ['W', 'Weekly'], ['M', 'Monthly']], redraw),
    seg(st, 'ma', [[true, 'Moving avg'], [false, 'No MA']], redraw),
    seg(st, 'log', [[false, 'Linear'], [true, 'Log']], redraw));
}

/* ================================================================== search */
function attachSearch(input, results, onPick) {
  let items = [], idx = 0, timer;
  const render = () => {
    results.innerHTML = '';
    items.forEach((r, i) => results.append(el('div', { class: 'opt' + (i === idx ? ' active' : ''), onmousedown: e => { e.preventDefault(); pick(r.ticker); } }, (() => { const a = avatar(r.ticker); a.classList.add('xs'); return a; })(), el('b', {}, r.ticker), el('span', {}, titleCase(r.name)))));
    results.hidden = !items.length;
  };
  const pick = t => { results.hidden = true; input.value = ''; input.blur(); onPick(t.toUpperCase()); };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => { items = input.value.trim() ? await api('search?q=' + encodeURIComponent(input.value)).catch(() => []) : []; idx = 0; render(); }, 110); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { idx = Math.min(idx + 1, items.length - 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { idx = Math.max(idx - 1, 0); render(); e.preventDefault(); }
    else if (e.key === 'Enter') { if (items[idx]) pick(items[idx].ticker); else if (input.value.trim()) pick(input.value.trim()); }
    else if (e.key === 'Escape') { results.hidden = true; input.blur(); }
  });
  input.addEventListener('blur', () => setTimeout(() => (results.hidden = true), 120));
}
const openCompany = t => (location.hash = `#/c/${t}/overview`);

/* ================================================================== router */
async function route() {
  destroyCharts();
  const h = location.hash.replace(/^#\/?/, '');
  const [page, ...rest] = h.split('/');
  $$('.links a').forEach(a => a.classList.toggle('on', a.dataset.nav === (page === 'c' || !page ? 'home' : page)));
  const main = $('#main'); main.innerHTML = '';
  window.scrollTo(0, 0);
  if (EMBED) try { window.parent.postMessage({ lt: 'route', hash: location.hash }, location.origin); } catch (e) {}
  try {
    if (!page) return await pageHome(main);
    if (page === 'c' && rest[0]) return await pageCompany(main, rest[0].toUpperCase(), rest[1] || 'overview');
    if (page === 'macro') return await pageMacro(main, rest[0]);
    main.append(el('div', { class: 'wrap empty' }, 'Page not found.'));
  } catch (e) {
    console.error(e);
    main.append(el('div', { class: 'wrap page' }, el('div', { class: 'card' }, el('h2', {}, 'Something went wrong'), el('p', { class: 'muted' }, String(e.message || e)))));
  }
}

/* ================================================================== home */
async function pageHome(main) {
  const input = el('input', { type: 'search', placeholder: 'Company name or ticker, for example Nvidia or AAPL', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Search companies' });
  const results = el('div', { class: 'results', hidden: true });
  const quick = el('div', { class: 'quick' });
  main.append(el('section', { class: 'hero' }, el('div', { class: 'wrap' },
    el('h1', { class: 'display' }, 'Research any ', el('br'), 'US company'),
    el('p', { class: 'lead' }, 'Financial statements for thousands of US-listed companies, taken from their 10‑K and 10‑Q filings and updated daily. Compare them side by side and send any table to Excel.'),
    el('div', { class: 'search big' }, searchIcon(), input,
      el('button', { class: 'btn primary', onclick: () => input.value.trim() && input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })) }, 'Search'), results),
    quick)));
  attachSearch(input, results, openCompany);
  setTimeout(() => input.focus(), 50);
  const popular = await api('popular?n=14').catch(() => []);
  if (!popular.length) {
    quick.append(el('div', { class: 'card', style: 'max-width:620px;margin:8px auto 0;text-align:left' }, el('b', {}, 'Company data is being prepared'),
      el('p', { class: 'ink2 small', style: 'margin:6px 0 0' }, 'The SEC financials are downloaded once a day. They will appear here after the next update. Macro data is already available under Macro.')));
  }
  if (popular.length) quick.append(el('span', { class: 'small muted', style: 'align-self:center;margin-right:4px' }, 'Popular:'),
    ...popular.slice(0, 10).map(p => el('button', { class: 'pill', onclick: () => openCompany(p.ticker) }, el('b', {}, p.ticker), shortName(p.name))));

  // recently viewed (or the largest companies on first visit)
  const recent = store.get('lt-recent', []);
  const list = (recent.length ? recent : popular.map(p => p.ticker)).slice(0, 8);
  const grid = el('div', { class: 'grid g4' });
  main.append(el('section', { class: 'section soft' }, el('div', { class: 'wrap' },
    el('div', { class: 'row', style: 'margin-bottom:22px;align-items:flex-end' }, el('div', {},
      el('h2', { class: 'display section-title' }, recent.length ? 'Recently viewed' : 'Largest companies'),
      el('div', { class: 'muted' }, 'Revenue and net margin over the last twelve months.'))), grid)));
  for (const t of list) {
    const s = await findCo(t).catch(() => null);
    if (!s) continue;
    grid.append(el('a', { class: 'card hover co-card', href: `#/c/${s.ticker}/overview` },
      el('div', { class: 'row', style: 'flex-wrap:nowrap' }, avatar(s.ticker), el('div', { style: 'min-width:0' }, el('div', { class: 't' }, s.ticker), el('div', { class: 'n' }, titleCase(s.name)))),
      el('div', { class: 'p stack' }, el('b', { class: 'num' }, money(s.revenue, 1, s.currency)),
        el('span', { class: 'tiny muted' }, 'Revenue, last 12 months. ', el('span', { class: isNum(s.netMargin) && s.netMargin < 0 ? 'down' : 'up' }, pct(s.netMargin)), ' net margin'))));
  }

  // macro snapshot
  const macro = await api('macro').catch(() => []);
  const mg = el('div', { class: 'macro-grid' });
  main.append(el('section', { class: 'section' }, el('div', { class: 'wrap' },
    el('div', { class: 'row', style: 'margin-bottom:22px;align-items:flex-end' }, el('div', {}, el('h2', { class: 'display section-title' }, 'Macro snapshot'), el('div', { class: 'muted' }, 'Oil, rates and FX used in valuation models. Source: FRED.')),
      el('span', { class: 'spacer' }), el('a', { class: 'btn', href: '#/macro' }, 'All macro data')), mg)));
  macro.filter(m => ['BRENT', 'WTI', 'UST10Y', 'FEDFUNDS', 'UST2Y', 'EURUSD', 'DOLLAR', 'CPI'].includes(m.id)).forEach(m => mg.append(macroTile(m)));
}
function macroTile(m) {
  const last = m.last, sp = m.spark || [], first = sp[0];
  const isRate = m.unit === '%';
  const ch = last && first ? (isRate ? last[1] - first[1] : last[1] / first[1] - 1) : null;
  const cv = el('canvas');
  const big = ['index', 'thousands', '$bn', '$m'].includes(m.unit) || m.unit.startsWith('$/t');
  const t = el('div', { class: 'mtile', onclick: () => (location.hash = '#/macro/' + m.id) },
    el('div', { class: 'k' }, m.label),
    el('div', { class: 'row', style: 'justify-content:space-between;flex-wrap:nowrap' }, el('div', {}, el('span', { class: 'v' }, last ? nfmt(last[1], big ? 1 : 2) : '—'), el('span', { class: 'tiny muted' }, ' ' + m.unit)),
      ch == null ? '' : el('span', { class: 'chg ' + (ch >= 0 ? 'up' : 'down') }, (ch >= 0 ? '▲ ' : '▼ ') + (isRate ? Math.abs(ch).toFixed(2) + ' pts' : Math.abs(ch * 100).toFixed(1) + '%'))),
    cv, el('div', { class: 'tiny muted' }, last ? `1-year change to ${last[0]}` : 'loading…'));
  requestAnimationFrame(() => spark(cv, sp, css('--brand')));
  return t;
}

/* ================================================================== company */
async function pageCompany(main, t, tab) {
  if (tab === 'excel') tab = 'compare';
  const holder = el('div', { class: 'wrap' }); main.append(holder);
  holder.append(el('div', { class: 'empty' }, el('span', { class: 'spin' }), `  Loading ${t} from SEC EDGAR…`));
  let co;
  try { co = await getCo(t); } catch (e) {
    holder.innerHTML = '';
    holder.append(el('div', { class: 'page' }, el('div', { class: 'card' }, el('h2', {}, `${t}: no SEC financials found`), el('p', { class: 'ink2' }, e.message),
      el('p', { class: 'muted small' }, 'Covered: companies that file 10-K / 10-Q reports with the SEC. Foreign companies filing 20-F (e.g. TSMC, ASML) are not covered yet.'))));
    return;
  }
  t = co.meta.ticker;
  CUR = co.meta.currency || 'USD';
  const recent = store.get('lt-recent', []).filter(x => x !== t); recent.unshift(t); store.set('lt-recent', recent.slice(0, 12));
  holder.innerHTML = '';
  const m = co.meta;
  const priceBox = el('div', { class: 'co-price' }, el('div', { class: 'sub' },
    el('span', { class: 'tiny muted' }, `SEC data as of ${new Date(m.updated * 1000).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`),
    el('a', { class: 'btn xs', href: m.edgar, target: '_blank', rel: 'noopener' }, 'EDGAR', icon(IC.ext))));
  holder.append(el('div', { class: 'co-top' }, el('div', { class: 'co-head' },
    avatar(t, true),
    el('div', {}, el('h1', {}, titleCase(m.name)), el('div', { class: 'meta' },
      el('span', { class: 'badge green' }, t), ...(m.exchanges || []).filter(Boolean).map(x => el('span', { class: 'badge' }, x)),
      m.sicDescription && el('span', { class: 'badge soft' }, titleCase(m.sicDescription)), el('span', { class: 'tiny muted' }, `Fiscal year ends ${fyeText(m.fiscalYearEnd)}` + (m.currency && m.currency !== 'USD' || m.accounting === 'IFRS' ? `. Reports in ${m.currency}${m.accounting === 'IFRS' ? ' under IFRS' : ''}` : '')))),
    priceBox),
    el('div', { class: 'tabs' }, [['overview', 'Overview'], ['financials', 'Financials'], ['compare', 'Compare'], ['chart', 'Chart'], ['news', 'News'], ['filings', 'Filings']]
      .map(([k, l]) => el('a', { href: `#/c/${co.meta.ticker}/${k}`, class: k === tab ? 'on' : '' }, l)))));
  const body = el('div', { class: 'page' }); holder.append(body);
  if (tab === 'overview') return coOverview(body, co);
  if (tab === 'financials') return coFinancials(body, co);
  if (tab === 'compare') return coCompare(body, co);
  if (tab === 'chart') return body.append(el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h2', {}, `${t} share price`), el('span', { class: 'sub' }, 'Live chart by TradingView')), tvChart(m, 640)));
  if (tab === 'news') { const nc = el('div', { class: 'card' }); coNews(nc, co, 30); return body.append(el('div', { class: 'grid g-main' }, nc,
    el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h3', {}, 'Official announcements (8-K)')),
      ...co.filings.filter(f => f.form === '8-K').slice(0, 12).map(f => el('a', { class: 'news-item', href: f.url, target: '_blank', rel: 'noopener' }, el('div', { class: 't' }, itemsText(f.items)), el('div', { class: 'm' }, `Filed ${f.date}`)))))); }
  if (tab === 'filings') return coFilings(body, co);
}

async function coOverview(body, co) {
  const t = co.meta.ticker;
  // Foreign filers (20-F) report once a year: use the latest fiscal year where there are no quarters.
  const yearly = !co.periods.ttm.length;
  const T = yearly ? co.data.annual : co.data.ttm, tps = yearly ? co.periods.annual : co.periods.ttm, tp = tps.at(-1);
  const Q = co.periods.quarterly.length ? co.data.quarterly : co.data.annual, qp = (co.periods.quarterly.length ? co.periods.quarterly : co.periods.annual).at(-1);
  const g = (D, i, p) => (D[i] || {})[p];
  const kp = el('div', { class: 'kpis' });
  body.append(el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h2', {}, 'Key statistics'), el('span', { class: 'sub' },
    yearly ? `Fiscal year ${tp || '—'} (this company files full accounts once a year)` : `Last 12 months to ${tp ? periodLabel(tp) : '—'}, balance sheet at ${qp ? periodLabel(qp) : '—'}`)), kp));
  const k = (label, v, title) => el('div', { class: 'kpi', title: title || '' }, el('div', { class: 'k' }, label.replace('(TTM)', yearly ? '(FY)' : '(TTM)')), el('div', { class: 'v' }, v));
  const prevT = tps.length >= (yearly ? 2 : 5) ? tps[tps.length - (yearly ? 2 : 5)] : null;
  const rev = g(T, 'Revenue', tp), revPrev = prevT ? g(T, 'Revenue', prevT) : null;
  const div = (a, b) => isNum(a) && isNum(b) && b ? a / b : null;
  kp.append(k('Revenue (TTM)', money(rev)), k('Revenue growth', pct(isNum(revPrev) && revPrev ? rev / revPrev - 1 : null), 'TTM vs the TTM a year earlier'),
    k('Net income (TTM)', money(g(T, 'NetIncome', tp))), k('EBITDA (TTM)', money(g(T, 'EBITDA', tp))),
    k('Gross margin', pct(g(T, 'GrossMargin', tp))), k('Operating margin', pct(g(T, 'OperatingMargin', tp))), k('Net margin', pct(g(T, 'NetMargin', tp))), k('Free cash flow', money(g(T, 'FCF', tp))),
    k('Total assets', money(g(Q, 'TotalAssets', qp))), k('Cash', money(g(Q, 'Cash', qp))), k('Total debt', money(g(Q, 'TotalDebt', qp))), k('Net debt', money(g(Q, 'NetDebt', qp))),
    k('ROE (TTM)', pct(div(g(T, 'NetIncome', tp), g(Q, 'TotalEquity', qp)))), k('ROA (TTM)', pct(div(g(T, 'NetIncome', tp), g(Q, 'TotalAssets', qp)))),
    k('Current ratio', mult(g(Q, 'CurrentRatio', qp), 2)), k('EPS diluted (TTM)', isNum(g(T, 'EPSDiluted', tp)) ? curSym(CUR) + nfmt(g(T, 'EPSDiluted', tp)) : '—'));

  const grid = el('div', { class: 'grid g-main', style: 'margin-top:18px' }); body.append(grid);
  const left = el('div'), right = el('div'); grid.append(left, right);
  left.append(el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h2', {}, 'Share price'), el('span', { class: 'spacer' }), el('a', { class: 'small', href: `#/c/${t}/chart` }, 'Full chart')), tvChart(co.meta, 420, '12M')));
  const A = co.data.annual, ap = co.periods.annual.slice(-10);
  const c1 = el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h2', {}, 'Revenue, net income & free cash flow'), el('span', { class: 'sub' }, 'annual, 10-K')), el('div', { class: 'chart-box' }, el('canvas')));
  left.append(c1);
  chart($('canvas', c1), { labels: ap, sets: [{ label: 'Revenue', data: ap.map(p => g(A, 'Revenue', p) ?? null) }, { label: 'Net income', data: ap.map(p => g(A, 'NetIncome', p) ?? null) }, { label: 'Free cash flow', data: ap.map(p => g(A, 'FCF', p) ?? null) }] });
  const c2 = el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h2', {}, 'Margins'), el('span', { class: 'sub' }, 'annual')), el('div', { class: 'chart-box short' }, el('canvas')));
  left.append(c2);
  chart($('canvas', c2), { type: 'line', labels: ap, fmt: v => pct(v, 0), yZero: false, sets: [{ label: 'Gross margin', data: ap.map(p => g(A, 'GrossMargin', p) ?? null) }, { label: 'Operating margin', data: ap.map(p => g(A, 'OperatingMargin', p) ?? null) }, { label: 'Net margin', data: ap.map(p => g(A, 'NetMargin', p) ?? null) }] });
  const m = co.meta;
  right.append(el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h3', {}, 'Profile')), el('div', { class: 'kv' },
    el('div', {}, 'Industry'), el('div', {}, `${titleCase(m.sicDescription || '—')} (SIC ${m.sic || '—'})`), el('div', {}, 'Fiscal year end'), el('div', {}, fyeText(m.fiscalYearEnd)),
    el('div', {}, 'Incorporated'), el('div', {}, m.stateOfIncorporation || '—'), el('div', {}, 'Shares out'), el('div', {}, m.latestShares ? nfmt(m.latestShares / 1e6, 0) + 'M' : '—'),
    el('div', {}, 'History'), el('div', {}, `${co.periods.annual.length} years, ${co.periods.quarterly.length} quarters`), el('div', {}, 'SEC CIK'), el('div', {}, String(m.cik)))));
  const nc = el('div', { class: 'card' }); right.append(nc); coNews(nc, co, 6, true);
  const fc = el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h3', {}, 'Latest filings'), el('span', { class: 'spacer' }), el('a', { class: 'small', href: `#/c/${t}/filings` }, 'All filings')));
  co.filings.filter(f => ['10-K', '10-Q', '8-K'].includes(f.form)).slice(0, 5).forEach(f => fc.append(el('a', { class: 'news-item', href: f.url, target: '_blank', rel: 'noopener' }, el('div', { class: 't' }, `${f.form} · ${f.form === '8-K' ? itemsText(f.items) : 'period ' + (f.reportDate || '')}`), el('div', { class: 'm' }, `Filed ${f.date}`))));
  right.append(fc);
}
const ITEM_8K = { '1.01': 'Material agreement', '1.02': 'Agreement terminated', '2.01': 'Acquisition or disposal', '2.02': 'Earnings results', '2.03': 'New debt obligation', '3.02': 'Unregistered share sale', '5.02': 'Executive / director change', '5.03': 'Bylaws amended', '5.07': 'Shareholder vote', '7.01': 'Reg FD disclosure', '8.01': 'Other events' };
const itemsText = s => (s || '').split(',').filter(x => x && x !== '9.01').map(x => ITEM_8K[x] || 'Item ' + x).join(', ') || 'Current report';
async function coNews(card, co, n, compact) {
  const t = co.meta.ticker;
  const gn = `https://news.google.com/search?q=${encodeURIComponent('"' + shortName(co.meta.name) + '" ' + t)}&hl=en-US&gl=US&ceid=US:en`;
  card.append(el('div', { class: 'card-h' }, el('h3', {}, `${t} news`), el('span', { class: 'spacer' }),
    compact ? el('a', { class: 'small', href: `#/c/${t}/news` }, 'All news') : el('a', { class: 'small', href: gn, target: '_blank', rel: 'noopener' }, 'Search Google News')));
  const list = el('div', {}, el('div', { class: 'muted small' }, el('span', { class: 'spin' }), '  Loading…')); card.append(list);
  const items = await api('news/' + t).catch(() => []);
  list.innerHTML = '';
  if (!items.length) list.append(el('p', { class: 'muted small' }, `No headlines collected for ${shortName(co.meta.name)} yet. `, el('a', { href: gn, target: '_blank', rel: 'noopener' }, 'Search Google News'), '.'));
  items.slice(0, n).forEach(i => list.append(el('a', { class: 'news-item', href: i.url, target: '_blank', rel: 'noopener noreferrer' },
    el('div', { class: 't' }, i.title), el('div', { class: 'm' }, `${i.source}, ${timeAgo(i.date)}`))));
  if (!compact) card.append(el('p', { class: 'tiny muted', style: 'margin:14px 0 0' }, `Headlines that name ${shortName(co.meta.name)} or ${t}, from Google News, refreshed every few hours. Official announcements are the 8-K filings.`));
}
function coFilings(body, co) {
  let form = 'all'; const card = el('div', { class: 'card' }); body.append(card);
  const draw = () => {
    card.innerHTML = '';
    card.append(el('div', { class: 'card-h' }, el('h2', {}, 'SEC filings'), el('span', { class: 'spacer' }), el('div', { class: 'pills' }, [['all', 'All'], ['10-K', 'Annual 10-K'], ['10-Q', 'Quarterly 10-Q'], ['8-K', 'Current 8-K'], ['DEF 14A', 'Proxy'], ['4', 'Insider (Form 4)']].map(([f, l]) => el('button', { class: 'pill' + (form === f ? ' on' : ''), onclick: () => { form = f; draw(); } }, l)))));
    const tb = el('tbody');
    co.filings.filter(f => form === 'all' || f.form === form).forEach(f => tb.append(el('tr', {}, el('td', {}, el('span', { class: 'badge' }, f.form)), el('td', { class: 'num' }, f.date),
      el('td', { class: 'ink2' }, f.form === '8-K' ? itemsText(f.items) : (f.desc || (f.reportDate ? 'Period ended ' + f.reportDate : ''))),
      el('td', { class: 'r' }, el('a', { class: 'btn xs dark', href: f.url, target: '_blank', rel: 'noopener' }, 'Open', icon(IC.arrow))))));
    card.append(el('table', { class: 'list' }, el('thead', {}, el('tr', {}, el('th', {}, 'Form'), el('th', {}, 'Filed'), el('th', {}, 'Description'), el('th', {}))), tb));
  };
  draw();
}

/* ================================================================== statement engine */
// Outline levels (like NetSuite / Excel outline): 1 = headline totals, 2 = subtotals, 3 = every line.
const LV = {
  Revenue: 1, CostOfRevenue: 2, GrossProfit: 1, Opex: 2, OperatingIncome: 1, NonOp: 2, PretaxIncome: 1, IncomeTax: 2, NetIncome: 1,
  EPSDiluted: 1, EPSBasic: 2, SharesDiluted: 2, EBITDA: 2,
  CurrentAssets: 2, NonCurrentAssets: 2, TotalAssets: 1, CurrentLiabilities: 2, NonCurrentLiabilities: 2, TotalLiabilities: 1, TotalEquity: 1, TotalLiabilitiesEquity: 1, NetAssets: 1, TotalDebt: 2, NetDebt: 2,
  CFO: 1, CFI: 1, CFF: 1, NetChangeCash: 1, FCF: 1, Capex: 2, Buybacks: 2, Dividends: 2, CF_NetIncome: 2,
  GrossMargin: 1, OperatingMargin: 1, NetMargin: 1, ROE: 1, CurrentRatio: 1, DebtToEquity: 1, EBITDAMargin: 2, FCFMargin: 2, ROA: 2, ROIC: 2, QuickRatio: 2, NetDebtToEBITDA: 2,
};
const VIRTUAL = {
  TotalExpenses: { id: 'TotalExpenses', label: 'Total expenses', kind: 'flow', total: true, fn: g => isNum(g('NetIncome')) && isNum(g('Revenue')) ? g('NetIncome') - g('Revenue') : null },
};
const ST_NAMES = { income: 'Income statement', balance: 'Balance sheet', cashflow: 'Cash flow statement', ratios: 'Financial ratios' };
const PRES = {
  income: [['multi', 'Multi-step'], ['single', 'Single-step']],
  balance: [['report', 'Report form (vertical)'], ['account', 'Account form (horizontal)'], ['netassets', 'Net assets format']],
  cashflow: [['indirect', 'Indirect method']],
  ratios: [['all', 'Standard']],
};
const sec = s => ({ section: s });
function entries(st, pres) {
  if (st === 'income' && pres === 'single') return ['Revenue', sec('Expenses'), ...['CostOfRevenue', 'RnD', 'SGA', 'OtherOpex', 'InterestExpense', 'OtherNonOp', 'IncomeTax'].map(id => ({ id, lvl: 2, nogroup: true, label: id === 'OtherNonOp' ? 'Other income / (expense)' : null })),
    { v: 'TotalExpenses', lvl: 1 }, 'NetIncome', sec('Per share'), 'EPSBasic', 'EPSDiluted', 'SharesBasic', 'SharesDiluted', sec('Supplemental'), 'DA', 'EBITDA', 'SBC'];
  if (st === 'income') return ['Revenue', 'CostOfRevenue', 'GrossProfit', sec('Operating expenses'), 'RnD', 'SGA', 'OtherOpex', 'Opex', 'OperatingIncome', sec('Non-operating'), 'InterestExpense', 'OtherNonOp', 'NonOp',
    'PretaxIncome', 'IncomeTax', 'NetIncome', sec('Per share'), 'EPSBasic', 'EPSDiluted', 'SharesBasic', 'SharesDiluted', sec('Supplemental'), 'DA', 'EBITDA', 'SBC'];
  if (st === 'balance') {
    const ca = ['Cash', 'ShortTermInvestments', 'Receivables', 'Inventory', 'OtherCurrentAssets', 'CurrentAssets'];
    const nca = ['PPE', 'OperatingLeaseAssets', 'Goodwill', 'Intangibles', 'LongTermInvestments', 'OtherNonCurrentAssets', 'NonCurrentAssets'];
    const cl = ['AccountsPayable', 'AccruedLiabilities', 'ShortTermDebt', 'DeferredRevenueCurrent', 'OtherCurrentLiabilities', 'CurrentLiabilities'];
    const ncl = ['LongTermDebt', 'OperatingLeaseLiabilities', 'OtherNonCurrentLiabilities', 'NonCurrentLiabilities'];
    const eq = ['CommonStockAPIC', 'RetainedEarnings', 'AOCI', 'TreasuryStock', 'OtherEquity', 'TotalEquity'];
    const memo = [sec('Supplemental'), 'TotalDebt', 'NetDebt', 'SharesOutstanding'];
    const assets = [sec('Assets'), ...ca, ...nca, 'TotalAssets'];
    if (pres === 'netassets') return [...assets, sec('Less: liabilities'), ...cl, ...ncl, 'TotalLiabilities', { id: 'NetAssets', label: 'Net assets', lvl: 1 }, sec('Financed by: equity'), ...eq, ...memo];
    const le = [sec('Liabilities'), ...cl, ...ncl, 'TotalLiabilities', sec('Equity'), ...eq, 'TotalLiabilitiesEquity'];
    if (pres === 'account') return { left: assets, right: le, memo };
    return [...assets, ...le, ...memo];
  }
  if (st === 'cashflow') return [sec('Operating activities'), 'CF_NetIncome', 'CF_DA', 'CF_SBC', 'DeferredTax', 'WorkingCapitalOther', 'CFO', sec('Investing activities'), 'Capex', 'Acquisitions', 'OtherInvesting', 'CFI',
    sec('Financing activities'), 'Buybacks', 'Dividends', 'DebtIssued', 'DebtRepaid', 'OtherFinancing', 'CFF', sec('Summary'), 'NetChangeCash', 'FCF'];
  const out = []; let g = null;
  S.layout.items.filter(i => i.st === 'ratios').forEach(i => { if (i.group !== g) { out.push(sec(i.group)); g = i.group; } out.push({ id: i.id, nogroup: true }); });
  return out;
}
function meta(e) {
  if (typeof e === 'string') e = { id: e };
  if (e.section) return e;
  const base = e.v ? VIRTUAL[e.v] : S.items[e.id];
  if (!base) return null;
  const group = e.nogroup ? null : base.group || null;
  return { ...base, id: base.id, label: e.label || base.label, lvl: e.lvl ?? LV[base.id] ?? 3, group, indent: group ? 1 : 0, parent: !!base.parent && !e.nogroup };
}
function rawVal(co, m, p, freq) {
  const D = co.data[freq];
  if (m.fn) return m.fn(i => (D[i] || {})[p]);
  const v = (D[m.id] || {})[p]; return isNum(v) ? v : null;
}
function prevOf(co, p, freq, kind) {
  const ps = co.periods[freq], i = ps.indexOf(p);
  if (freq === 'annual') { const m = p.match(/^FY(\d{4})$/); return `FY${+m[1] - 1}`; }
  if (kind === 'yoy') { if (freq === 'ttm') return i >= 4 ? ps[i - 4] : null; const m = p.match(/^FY(\d{4})Q(\d)$/); return `FY${+m[1] - 1}Q${m[2]}`; }
  const m = p.match(/^FY(\d{4})Q(\d)$/); let y = +m[1], q = +m[2] - 1; if (!q) { q = 4; y--; } return `FY${y}Q${q}`;
}
function autoUnit(cos, freq, periodsList) {
  let mx = 0;
  cos.forEach((co, k) => periodsList[k].forEach(p => { const D = co.data[freq]; mx = Math.max(mx, Math.abs((D.Revenue || {})[p] || 0), Math.abs((D.TotalAssets || {})[p] || 0)); }));
  return mx >= 5e10 ? 1e9 : mx >= 5e6 ? 1e6 : 1e3;
}
const UNIT = { full: 1, K: 1e3, M: 1e6, B: 1e9 };
const UNIT_NAME = new Proxy({ 1: '', 1e3: ' thousands', 1e6: ' millions', 1e9: ' billions' }, { get: (o, k) => (CUR === 'USD' ? 'USD' : CUR) + (o[k] || '') });
function decimalsFor(state, unit) { return state.dec !== 'auto' ? +state.dec : unit >= 1e9 ? 2 : unit === 1 ? 0 : 0; }

// value for one cell → { v: number|null (what goes to Excel), fmt }
function cell(co, m, p, freq, view, unit, base) {
  const raw = rawVal(co, m, p, freq), kind = m.kind;
  const money = kind === 'flow' || kind === 'instant';
  if (view === 'yoy' || view === 'qoq') {
    const pp = prevOf(co, p, freq, view), prev = pp ? rawVal(co, m, pp, freq) : null;
    if (!isNum(raw) || !isNum(prev)) return { v: null, fmt: kind === 'pct' ? 'pts' : 'growth' };
    if (kind === 'pct') return { v: (raw - prev) * 100, fmt: 'pts' };
    if (kind === 'x') return { v: raw - prev, fmt: 'x' };
    return { v: prev === 0 ? null : (raw - prev) / Math.abs(prev), fmt: 'growth' };
  }
  if (view === 'common' && money) {
    const b = rawVal(co, { id: m.st === 'balance' ? 'TotalAssets' : 'Revenue' }, p, freq);
    return { v: isNum(raw) && b ? raw / b : null, fmt: 'pct' };
  }
  if (view === 'trend' && (money || kind === 'eps' || kind === 'shares')) {
    return { v: isNum(raw) && isNum(base) && base !== 0 ? raw / Math.abs(base) * 100 : null, fmt: 'index' };
  }
  if (!isNum(raw)) return { v: null, fmt: money ? 'money' : kind };
  if (money) return { v: raw / unit, fmt: 'money' };
  if (kind === 'shares') return { v: raw / (unit === 1 ? 1 : unit === 1e9 ? 1e6 : unit), fmt: 'shares' };
  return { v: raw, fmt: kind };   // eps, pct, x
}
function text(c, state, unit) {
  const { v, fmt } = c;
  if (!isNum(v)) return '–';
  const neg = (s, n) => n < 0 ? (state.neg === 'paren' ? `(${s})` : '−' + s) : s;
  const d = decimalsFor(state, unit);
  const n = (x, dd) => Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: dd, maximumFractionDigits: dd });
  if (fmt === 'money' || fmt === 'shares') { const s = n(v, fmt === 'shares' ? 0 : d); return /[1-9]/.test(s) ? neg(s, v) : s; }
  if (fmt === 'eps') return neg(n(v, 2), v);
  if (fmt === 'pct') return neg(n(v * 100, 1) + '%', v);
  if (fmt === 'growth') return (v > 0 ? '+' : v < 0 ? '−' : '') + n(v * 100, 1) + '%';
  if (fmt === 'pts') return (v > 0 ? '+' : v < 0 ? '−' : '') + n(v, 1) + ' pts';
  if (fmt === 'x') return v.toFixed(2) + 'x';
  if (fmt === 'index') return n(v, 1);
  return String(v);
}
/* Table model: one source of truth for the screen, clipboard, CSV and .xlsx */
function model(cos, entryList, cols, state, freq, opts = {}) {
  // cols: [{co, p, label, group}]
  const unit = state.units === 'auto' ? autoUnit(cos, freq, cos.map(co => cols.filter(c => c.co === co).map(c => c.p))) : UNIT[state.units];
  const rows = [];
  for (const e of entryList) {
    const m = meta(e); if (!m) continue;
    if (m.section) { rows.push({ type: 'section', label: m.section }); continue; }
    const bases = new Map();
    const cells = cols.map(c => {
      if (!bases.has(c.co)) bases.set(c.co, cols.filter(x => x.co === c.co).map(x => rawVal(c.co, m, x.p, freq)).find(isNum) ?? null);
      return cell(c.co, m, c.p, freq, state.view, unit, bases.get(c.co));
    });
    if (!cells.some(c => isNum(c.v)) && !m.total && !m.parent) continue;
    rows.push({ type: 'row', id: m.id, m, label: m.label, lvl: m.lvl, group: m.group, parent: m.parent, total: !!m.total, memo: !!m.memo, indent: m.indent, cells,
      fmt: (cells.find(c => isNum(c.v)) || cells[0] || {}).fmt });
  }
  // drop section headers that have no rows after them
  const clean = rows.filter((r, i) => r.type !== 'section' || (rows[i + 1] && rows[i + 1].type === 'row'));
  return { rows: clean, cols, unit, freq };
}
function visibleRows(mdl, state) {
  const vis = mdl.rows.filter(r => r.type === 'section' || (r.group ? (state.ov[r.group] ?? r.lvl <= state.level) : r.lvl <= state.level));
  return vis.filter((r, i) => r.type !== 'section' || (vis[i + 1] && vis[i + 1].type === 'row'));
}
function renderTable(mdl, state, { redraw, selected = [], onSelect, formula, groups, corner }) {
  const wrap = el('div', { class: 'fin-wrap' });
  const tbl = el('table', { class: 'fin' });
  const thead = el('thead');
  if (groups) thead.append(el('tr', { class: 'grp' }, el('th', { class: 'lbl' }, ''), groups.map((g, i) => el('th', { colspan: g.span, class: i ? 'first-of-group' : '' }, g.label))));
  let lastCo = null;
  thead.append(el('tr', {}, el('th', { class: 'lbl' }, corner || ''), mdl.cols.map(c => { const f = groups && lastCo && c.co !== lastCo; lastCo = c.co; return el('th', { class: f ? 'first-of-group' : '' }, c.label); })));
  tbl.append(thead);
  const tb = el('tbody');
  for (const r of visibleRows(mdl, state)) {
    if (r.type === 'section') { tb.append(el('tr', { class: 'section' }, el('td', { class: 'lbl' }, r.label), el('td', { colspan: mdl.cols.length }))); continue; }
    const open = state.ov[r.id] ?? state.level >= 3;
    const sel = selected.includes(r.id);
    const cls = [r.total ? 'total' : '', r.total && r.lvl === 1 ? 'l1' : '', r.parent && !r.total ? 'sub' : '', r.group ? 'child' : '', r.memo ? 'memo' : '', sel ? 'sel' : ''].join(' ');
    const caret = r.parent ? el('span', { class: 'caret', title: open ? 'Collapse' : 'Expand', onclick: () => { state.ov[r.id] = !open; redraw(); } }, open ? '▼' : '▶') : null;
    lastCo = null;
    tb.append(el('tr', { class: cls },
      el('td', { class: 'lbl', title: `Item code: ${r.id}` }, caret, el('span', { class: 'name', onclick: () => onSelect && onSelect(r.id) }, r.label)),
      r.cells.map((c, i) => {
        const col = mdl.cols[i]; const f = groups && lastCo && col.co !== lastCo; lastCo = col.co;
        const dir = (c.fmt === 'growth' || c.fmt === 'pts') && isNum(c.v) ? (c.v > 0 ? ' pos' : c.v < 0 ? ' neg' : '') : '';
        const fx = formula && isNum(c.v) ? formula(r, col) : null;
        return el('td', { class: 'v' + (isNum(c.v) ? '' : ' na') + dir + (f ? ' first-of-group' : ''), title: fx ? `Excel live formula (click to copy):\n${fx}` : '', onclick: () => fx && copyText(fx, 'Live Excel formula copied') }, text(c, state, mdl.unit));
      })));
  }
  tbl.append(tb); wrap.append(tbl); return wrap;
}
function levelButtons(state, redraw) {
  return el('div', { class: 'levels', title: 'Outline levels — 1: totals only · 2: subtotals · 3: every line' }, 'Levels',
    [1, 2, 3].map(n => el('button', { class: state.level === n ? 'on' : '', onclick: () => { state.level = n; state.ov = {}; redraw(); } }, n)));
}

/* ---------------------------------------------------------------- Excel / CSV export */
function copyText(s, msg) { navigator.clipboard.writeText(s).then(() => toast(msg || 'Copied'), () => prompt('Copy:', s)); }
const ESC = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function msoFormat(fmt, state, unit) {
  const d = decimalsFor(state, unit), dd = d ? '\\.' + '0'.repeat(d) : '';
  const paren = state.neg === 'paren';
  if (fmt === 'money' || fmt === 'shares') { const b = `\\#\\,\\#\\#0${fmt === 'shares' ? '' : dd}`; return paren ? `${b};\\(${b}\\)` : `${b};\\-${b}`; }
  if (fmt === 'eps') return paren ? '0\\.00;\\(0\\.00\\)' : '0\\.00;\\-0\\.00';
  if (fmt === 'pct') return paren ? '0\\.0%;\\(0\\.0%\\)' : '0\\.0%';
  if (fmt === 'growth') return '\\+0\\.0%;\\-0\\.0%;0\\.0%';
  if (fmt === 'pts') return '\\+0\\.0\\0022 pts\\0022;\\-0\\.0\\0022 pts\\0022';
  if (fmt === 'x') return '0\\.00\\0022x\\0022';
  if (fmt === 'index') return '0\\.0';
  return 'General';
}
function exportTitle(info) { return [info.title, info.subtitle].filter(Boolean); }
// Copy to Excel = plain values (tab-separated), so every number lands in its own cell as a real number.
async function copyForExcel(parts, state) {
  const rows = [];
  for (const { mdl, groups, corner } of parts) {
    if (groups) rows.push(['', ...groups.flatMap(g => [g.label, ...Array(g.span - 1).fill('')])]);
    rows.push([corner || 'Item', ...mdl.cols.map(c => c.label)]);
    for (const r of visibleRows(mdl, state)) {
      if (r.type === 'section') { rows.push([r.label.toUpperCase()]); continue; }
      rows.push([r.label, ...r.cells.map(c => (isNum(c.v) ? String(+c.v.toPrecision(15)) : ''))]);
    }
    rows.push([]);
  }
  const tsv = rows.map(r => r.join('\t')).join('\r\n');
  try { await navigator.clipboard.writeText(tsv); }
  catch (e) { const ta = el('textarea', { style: 'position:fixed;left:-9999px' }); ta.value = tsv; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  toast('Copied as data. Click a cell in Excel and press Ctrl+V');
}
// One-cell live formula: Excel downloads the statement from atrail.online and spills it into the sheet.
const XL_BASE = () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'data/xl/';
const xlUrl = (t, st, freq) => `${XL_BASE()}${t}/${st}-${freq}.csv`;
const xlFormula = url => `=LET(t,TEXTSPLIT(WEBSERVICE("${url}"),",",CHAR(10)),IFERROR(--t,t))`;
function copyFormula(url) {
  copyText(xlFormula(url), 'Formula copied. Paste it into ONE cell in Excel 365. Google Sheets: =IMPORTDATA("' + url + '")');
}
async function copyForExcelHtml(parts, state, info) {
  // parts: [{mdl, groups}] — visible rows exactly as on screen, with Excel number formats, bold totals, borders, indents
  const ncol = Math.max(...parts.map(p => p.mdl.cols.length)) + 1;
  let h = `<html><head><meta charset="utf-8"></head><body><table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11pt">`;
  const [t1, t2] = exportTitle(info);
  h += `<tr><td colspan="${ncol}" style="font-size:14pt;font-weight:700">${ESC(t1)}</td></tr>`;
  if (t2) h += `<tr><td colspan="${ncol}" style="color:#52525b">${ESC(t2)}</td></tr>`;
  h += `<tr><td colspan="${ncol}" style="color:#71717a;font-style:italic;font-size:9pt">${ESC(info.source || '')}</td></tr><tr><td></td></tr>`;
  const tsv = [t1, t2 || '', ''];
  for (const { mdl, groups, corner } of parts) {
    if (groups) {
      h += `<tr><td style="background:#087a41"></td>` + groups.map(g => `<td colspan="${g.span}" style="background:#087a41;color:#fff;font-weight:700;text-align:center">${ESC(g.label)}</td>`).join('') + '</tr>';
      tsv.push(['', ...groups.flatMap(g => [g.label, ...Array(g.span - 1).fill('')])].join('\t'));
    }
    h += `<tr><td style="background:#0a9650;color:#fff;font-weight:700">${ESC(corner || '')}</td>` + mdl.cols.map(c => `<td style="background:#0a9650;color:#fff;font-weight:700;text-align:right">${ESC(c.label)}</td>`).join('') + '</tr>';
    tsv.push([corner || '', ...mdl.cols.map(c => c.label)].join('\t'));
    for (const r of visibleRows(mdl, state)) {
      if (r.type === 'section') { h += `<tr><td colspan="${mdl.cols.length + 1}" style="background:#f1f5f2;color:#087a41;font-weight:700;font-size:9pt">${ESC(r.label.toUpperCase())}</td></tr>`; tsv.push(r.label.toUpperCase()); continue; }
      const b = r.total || r.parent ? 'font-weight:700;' : '', i = r.memo ? 'font-style:italic;' : '', top = r.total ? 'border-top:1px solid #000;' : '', fill = r.total && r.lvl === 1 ? 'background:#f2fbf6;' : '';
      h += `<tr><td style="${b}${i}${top}${fill}">${'&nbsp;'.repeat(r.indent * 4)}${ESC(r.label)}</td>` + r.cells.map(c => `<td style="${b}${i}${top}${fill}text-align:right;mso-number-format:'${msoFormat(c.fmt, state, mdl.unit)}'">${isNum(c.v) ? c.v : ''}</td>`).join('') + '</tr>';
      tsv.push(['    '.repeat(r.indent) + r.label, ...r.cells.map(c => isNum(c.v) ? c.v : '')].join('\t'));
    }
    h += '<tr><td></td></tr>'; tsv.push('');
  }
  h += '</table></body></html>';
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([h], { type: 'text/html' }), 'text/plain': new Blob([tsv.join('\n')], { type: 'text/plain' }) })]);
    toast('Copied — paste into Excel with Ctrl+V');
  } catch (e) {
    const d = el('div', { html: h, style: 'position:fixed;left:-9999px' }); document.body.append(d);
    const r = document.createRange(); r.selectNode(d); getSelection().removeAllRanges(); getSelection().addRange(r); document.execCommand('copy'); getSelection().removeAllRanges(); d.remove();
    toast('Copied — paste into Excel with Ctrl+V');
  }
}
function xlsxRows(mdl, state) {
  return mdl.rows.map(r => r.type === 'section' ? { type: 'section', label: r.label }
    : { type: 'row', label: r.label, lvl: r.group ? Math.max(r.lvl, 2) : r.lvl, values: r.cells.map(c => isNum(c.v) ? c.v : null), fmt: r.fmt, bold: r.total || r.parent, italic: r.memo, total: r.total, indent: r.indent });
}
async function downloadXlsx(parts, state, info, filename) {
  const p0 = parts[0];
  const body = { filename, sheet: info.sheet || 'Statement', title: info.title, subtitle: info.subtitle, source: info.source, neg: state.neg, decimals: decimalsFor(state, p0.mdl.unit), level: state.level,
    corner: p0.corner || '', groups: p0.groups || null, columns: p0.mdl.cols.map(c => c.label), rows: parts.flatMap((p, i) => [...(i ? [{ type: 'section', label: p.title || '' }] : []), ...xlsxRows(p.mdl, state)]) };
  const r = await fetch('/api/xlsx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) return toast('Could not build the Excel file');
  const a = el('a', { href: URL.createObjectURL(await r.blob()), download: filename + '.xlsx' }); document.body.append(a); a.click(); a.remove();
  toast('Excel file downloaded — use the 1 2 3 buttons in Excel to collapse');
}
function downloadCsv(parts, state, info, filename) {
  const q = s => `"${String(s).replace(/"/g, '""')}"`;
  const lines = [q(info.title), q(info.subtitle || ''), ''];
  for (const { mdl, groups } of parts) {
    if (groups) lines.push(['', ...groups.flatMap(g => [g.label, ...Array(g.span - 1).fill('')])].map(q).join(','));
    lines.push(['Item', ...mdl.cols.map(c => c.label)].map(q).join(','));
    visibleRows(mdl, state).forEach(r => lines.push(r.type === 'section' ? q(r.label.toUpperCase()) : [q(r.label), ...r.cells.map(c => isNum(c.v) ? +c.v.toFixed(6) : '')].join(',')));
    lines.push('');
  }
  const a = el('a', { href: URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv' })), download: filename + '.csv' }); document.body.append(a); a.click(); a.remove();
}
function exportBar(getParts, state, info, filename, redraw, extra, liveUrl) {
  // "Excel formula" opens a small panel: the formula itself, a Copy button and what it does.
  const panel = el('div', { class: 'xl-panel', hidden: true });
  const togglePanel = () => {
    if (!panel.hidden) { panel.hidden = true; return; }
    const url = liveUrl(), f = xlFormula(url);
    panel.innerHTML = '';
    panel.append(
      el('p', {}, 'Paste this formula into one empty cell in Excel. Excel downloads this table from atrail.online and fills the rows and columns below and to the right. It refreshes when you recalculate (Excel 365 or 2021+, Windows).'),
      el('code', {}, f),
      el('div', { class: 'row' },
        el('button', { class: 'xl-btn', onclick: () => copyText(f, 'Formula copied. Paste it into one cell in Excel') }, svgUse('xl'), 'Copy formula'),
        el('span', { class: 'tiny muted' }, 'Google Sheets: =IMPORTDATA("' + url + '")')));
    panel.hidden = false;
  };
  const bar = el('div', { class: 'tablebar' },
    el('button', { class: 'xl-btn', title: 'Copies the numbers as plain data, one value per Excel cell. Paste with Ctrl+V.', onclick: () => copyForExcel(getParts(), state) }, svgUse('xl'), 'Copy to Excel'),
    liveUrl && el('button', { class: 'xl-btn ghost', title: 'A formula that pulls this table into Excel and keeps it up to date', onclick: togglePanel }, svgUse('xl'), 'Excel formula'),
    el('button', { class: 'btn sm', title: 'Plain CSV of the visible rows', onclick: () => downloadCsv(getParts(), state, info(), filename()) }, icon(IC.csv), 'Download CSV'),
    el('span', { class: 'spacer' }), extra || null, levelButtons(state, redraw));
  return liveUrl ? el('div', {}, bar, panel) : bar;
}
function viewControls(state, redraw, { freqOk = true, st }) {
  const opts = (key, list) => el('select', { onchange: e => { state[key] = e.target.value; redraw(); } }, list.map(([v, l]) => el('option', { value: v, selected: String(state[key]) === String(v) }, l)));
  return [
    el('label', { class: 'field' }, el('span', {}, 'Analysis'), opts('view', [['values', 'Values'], ['yoy', 'Year-over-year %'], ...(freqOk ? [['qoq', 'Quarter-over-quarter %']] : []),
      ...(st !== 'ratios' ? [['common', st === 'balance' ? 'Vertical analysis (% of assets)' : 'Vertical analysis (% of revenue)'], ['trend', 'Horizontal analysis (index, base = 100)']] : [])])),
    el('label', { class: 'field' }, el('span', {}, 'Units'), opts('units', [['auto', 'Auto'], ['full', 'Full figures ($)'], ['K', 'Thousands'], ['M', 'Millions'], ['B', 'Billions']])),
    el('label', { class: 'field' }, el('span', {}, 'Decimals'), opts('dec', [['auto', 'Auto'], ['0', '0'], ['1', '1'], ['2', '2']])),
    el('label', { class: 'field' }, el('span', {}, 'Negatives'), opts('neg', [['paren', '(1,234)  accounting'], ['minus', '−1,234']])),
  ];
}

/* ---------------------------------------------------------------- Financials tab */
function coFinancials(body, co) {
  const t = co.meta.ticker;
  const card = el('div', { class: 'card' }); const chartCard = el('div', { class: 'card' });
  body.append(card, chartCard);
  const draw = () => {
    destroyCharts(); card.innerHTML = '';
    if (F.view === 'qoq' && F.freq !== 'quarterly') F.view = 'values';
    if (!PRES[F.st].some(([k]) => k === F.pres[F.st])) F.pres[F.st] = PRES[F.st][0][0];
    const all = co.periods[F.freq];
    let periods = all.filter(p => (!F.from || p >= F.from) && (!F.to || p <= F.to));
    if (!F.from && !F.to) periods = periods.slice(F.freq === 'annual' ? -10 : -12);
    if (F.order === 'desc') periods = [...periods].reverse();
    const cols = periods.map(p => ({ co, p, label: periodLabel(p) }));
    const ent = entries(F.st, F.pres[F.st]);
    const parts = Array.isArray(ent) ? [{ mdl: model([co], ent, cols, F, F.freq), corner: ST_NAMES[F.st] }]
      : [{ mdl: model([co], ent.left, cols, F, F.freq), corner: 'Assets', title: 'Assets' }, { mdl: model([co], ent.right, cols, F, F.freq), corner: 'Liabilities & equity', title: 'Liabilities & equity' }, { mdl: model([co], ent.memo, cols, F, F.freq), corner: 'Supplemental', title: 'Supplemental' }];
    const unit = parts[0].mdl.unit;
    const presName = (PRES[F.st].find(([k]) => k === F.pres[F.st]) || [])[1];
    const info = () => ({ title: `${titleCase(co.meta.name)} (${t}) — ${ST_NAMES[F.st]}`, sheet: ST_NAMES[F.st].slice(0, 31),
      subtitle: `${F.freq === 'ttm' ? 'Trailing twelve months' : F.freq === 'annual' ? 'Annual' : 'Quarterly'} · ${presName} · ${F.view === 'values' ? UNIT_NAME[unit] + ` (per-share data in ${CUR}, shares in millions)` : viewName(F.view)}`,
      source: `Source: SEC EDGAR filings (CIK ${co.meta.cik}), standardised by Ledger Terminal. Generated ${new Date().toLocaleDateString()}.` });
    const fname = () => `${t}_${F.st}_${F.freq}`;
    const opts = (key, list, after) => el('select', { onchange: e => { F[key] = e.target.value; after && after(); draw(); } }, list.map(([v, l]) => el('option', { value: v, selected: F[key] === v }, l)));
    card.append(
      el('div', { class: 'toolbar' },
        el('div', { class: 'pills' }, Object.entries(ST_NAMES).map(([k, l]) => el('button', { class: 'pill' + (F.st === k ? ' on' : ''), onclick: () => { F.st = k; F.sel = []; F.ov = {}; draw(); } }, l.replace(' statement', '')))),
        el('span', { class: 'spacer' }),
        seg(F, 'freq', [['annual', 'Annual'], ['quarterly', 'Quarterly'], ['ttm', 'TTM']], () => { F.from = F.to = ''; draw(); })),
      el('div', { class: 'toolbar', style: 'margin-top:16px' },
        el('label', { class: 'field' }, el('span', {}, 'Presentation'), el('select', { onchange: e => { F.pres[F.st] = e.target.value; F.ov = {}; draw(); } }, PRES[F.st].map(([v, l]) => el('option', { value: v, selected: F.pres[F.st] === v }, l)))),
        ...viewControls(F, draw, { freqOk: F.freq === 'quarterly', st: F.st }),
        el('label', { class: 'field' }, el('span', {}, 'From'), opts('from', [['', 'Default'], ...all.map(p => [p, periodLabel(p)])])),
        el('label', { class: 'field' }, el('span', {}, 'To'), opts('to', [['', 'Latest'], ...all.map(p => [p, periodLabel(p)])])),
        el('label', { class: 'field' }, el('span', {}, 'Order'), opts('order', [['asc', 'Oldest → newest'], ['desc', 'Newest → oldest']]))),
      exportBar(() => parts, F, info, fname, draw, null, ((COMPANIES || []).find(c => c.ticker === t) || {}).xl === false || !co.periods[F.freq].length ? null : () => xlUrl(t, F.st, F.freq)));
    const onSelect = id => { F.sel = F.sel.includes(id) ? F.sel.filter(x => x !== id) : [...F.sel, id].slice(-6); draw(); };
    const formula = null;   // live WEBSERVICE formulas need the desktop Ledger Terminal server
    if (parts.length > 1) {
      const solo = (p, title) => el('div', {}, el('div', { class: 'tablebar', style: 'margin-top:0;border-radius:14px 14px 0 0' }, el('b', { class: 'small' }, title)), renderTable(p.mdl, F, { redraw: draw, selected: F.sel, onSelect, formula, corner: '' }));
      card.lastChild.style.borderRadius = '14px'; card.lastChild.style.borderBottom = '1px solid var(--border)';
      card.append(el('div', { class: 'account-form', style: 'margin-top:14px' }, solo(parts[0], 'Assets'), solo(parts[1], 'Liabilities & equity')), el('div', { style: 'margin-top:14px' }, solo(parts[2], 'Supplemental')));
    } else card.append(renderTable(parts[0].mdl, F, { redraw: draw, selected: F.sel, onSelect, formula, corner: ST_NAMES[F.st] }));
    card.append(el('div', { class: 'table-note' }, el('span', {}, info().subtitle), el('span', {}, 'Click a line to chart it'), el('a', { href: co.meta.edgar, target: '_blank', rel: 'noopener' }, 'Source: SEC EDGAR')));
    finChart(chartCard, co, parts, periods);
  };
  draw();
}
const viewName = v => ({ yoy: 'Year-over-year change', qoq: 'Quarter-over-quarter change', common: 'Vertical analysis (common-size)', trend: 'Horizontal analysis (first period = 100)' }[v] || 'Values');
function finChart(card, co, parts, periods) {
  card.innerHTML = '';
  const allRows = parts.flatMap(p => p.mdl.rows).filter(r => r.type === 'row');
  F.sel = F.sel.filter(id => allRows.some(r => r.id === id));
  if (!F.sel.length) F.sel = [{ income: 'Revenue', balance: 'TotalAssets', cashflow: 'FCF', ratios: 'GrossMargin' }[F.st]];
  const rows = allRows.filter(r => F.sel.includes(r.id));
  card.append(el('div', { class: 'card-h' }, el('h2', {}, 'Chart'), el('div', { class: 'chips' }, rows.map((r, i) => el('span', { class: 'chip' }, el('i', { style: `background:${rows.length > 1 ? palette()[i % 8] : css('--brand')}` }), r.label,
    el('button', { title: 'Remove', onclick: () => { F.sel = F.sel.filter(x => x !== r.id); route(); } }, '×')))), el('span', { class: 'spacer' }), el('span', { class: 'sub' }, 'Click any line in the table to add it (up to 6)')));
  if (!rows.length) return;
  const groupsByFmt = {};
  rows.forEach(r => (groupsByFmt[r.fmt] = groupsByFmt[r.fmt] || []).push(r));
  Object.entries(groupsByFmt).forEach(([fmt, rs]) => {   // one chart per unit: never a dual axis
    const box = el('div', { class: 'chart-box' }, el('canvas')); card.append(box);
    const unit = parts[0].mdl.unit;
    const f = v => text({ v, fmt }, F, unit) + (fmt === 'money' ? ' ' + ({ 1: '', 1e3: 'K', 1e6: 'M', 1e9: 'B' }[unit]) : '');
    const line = ['pct', 'x', 'growth', 'pts', 'index'].includes(fmt);
    chart($('canvas', box), { type: line ? 'line' : 'bar', labels: periods.map(periodLabel), fmt: f, yZero: !line, single: rs.length === 1 && rows.length === 1,
      sets: rs.map(r => ({ label: r.label, color: rows.length > 1 ? palette()[rows.indexOf(r) % 8] : null, data: r.cells.map(c => c.v) })) });
  });
}

/* ---------------------------------------------------------------- Compare tab (inside the company) */
async function coCompare(body, co) {
  const t = co.meta.ticker;
  const key = 'lt-cmp-' + t;
  let list = store.get(key, null);
  const failed = new Set();
  const head = el('div', { class: 'card' }), tableCard = el('div', { class: 'card' }), chartCard = el('div', { class: 'card' });
  body.append(head, tableCard, chartCard);
  const peersBox = el('div', { class: 'peer-list' }, el('span', { class: 'small muted' }, el('span', { class: 'spin' }), '  Finding companies in the same industry…'));
  const input = el('input', { type: 'search', placeholder: 'Add any company…', autocomplete: 'off' }), results = el('div', { class: 'results', hidden: true });
  const chipBox = el('div', { class: 'chips' });
  head.append(el('div', { class: 'card-h' }, el('h2', {}, `Compare ${t} with peers`), el('span', { class: 'sub' }, 'Full statements side by side, on the same standard lines')),
    el('div', { class: 'cmp-add' }, chipBox, el('div', { class: 'search' }, searchIcon(), input, results)),
    el('div', { class: 'small muted', style: 'margin-top:14px' }, `Same industry — ${titleCase(co.meta.sicDescription || '')} (SIC ${co.meta.sic || '—'}), largest first:`), peersBox);
  const save = () => store.set(key, list);
  const add = tk => { tk = tk.toUpperCase(); if (tk !== t && !list.includes(tk)) { list = [...list, tk].slice(0, 5); save(); refresh(); } };
  attachSearch(input, results, add);
  const peers = await api('peers/' + t).catch(() => []);
  if (!list) {   // first visit: pre-select the two largest peers that actually have 10-K data
    list = [];
    for (const p of peers) { if (list.length >= 2) break; try { await getCo(p.ticker); list.push(p.ticker); } catch (e) { failed.add(p.ticker); } }
    save();
  }
  const drawPeers = () => {
    peersBox.innerHTML = '';
    if (!peers.length) peersBox.append(el('span', { class: 'small muted' }, 'No other listed companies share this industry code — add any company with the search box.'));
    peers.forEach(p => { const on = list.includes(p.ticker); peersBox.append(el('button', { class: 'pill' + (on ? ' on' : ''), onclick: () => { list = on ? list.filter(x => x !== p.ticker) : [...list, p.ticker].slice(0, 5); save(); refresh(); } }, on ? '✓ ' : '+ ', el('b', {}, p.ticker), el('small', {}, shortName(p.name)))); });
  };
  const drawChips = () => {
    chipBox.innerHTML = '';
    chipBox.append(el('span', { class: 'chip base' }, el('i', { style: `background:${palette()[0]}` }), t));
    let k = 0;
    list.forEach(tk => {
      const bad = failed.has(tk);
      chipBox.append(el('span', { class: 'chip', title: bad ? 'No 10-K / 10-Q financials on SEC EDGAR (foreign filers report on Form 20-F)' : '', style: bad ? 'opacity:.55;text-decoration:line-through' : '' },
        el('i', { style: `background:${bad ? 'var(--faint)' : palette()[++k % 8]}` }), el('a', { href: `#/c/${tk}/overview`, style: 'color:inherit' }, tk),
        el('button', { title: 'Remove', onclick: () => { list = list.filter(x => x !== tk); save(); refresh(); } }, '×')));
    });
    if (failed.size && [...failed].some(x => list.includes(x))) chipBox.append(el('span', { class: 'tiny muted' }, 'Crossed-out companies have no 10-K data (foreign filers).'));
  };
  let cos = [];
  const refresh = async () => {
    drawChips(); drawPeers();
    tableCard.classList.add('loading');
    const got = await Promise.all(list.map(tk => getCo(tk).catch(() => { failed.add(tk); return null; })));
    cos = [co, ...got.filter(Boolean)];
    tableCard.classList.remove('loading');
    drawChips(); draw();
  };
  const draw = () => {
    destroyCharts(); tableCard.innerHTML = '';
    if (C.view === 'qoq' && C.freq !== 'quarterly') C.view = 'values';
    const ent = entries(C.st, C.st === 'balance' ? (F.pres.balance === 'account' ? 'report' : F.pres.balance) : C.st === 'income' ? F.pres.income : null);
    // Periods per company: the latest N by default, or the From/To range picked for that company.
    C.ranges = C.ranges || {};
    if (C.rangesFreq !== C.freq) { C.ranges = {}; C.rangesFreq = C.freq; }   // period names differ by frequency
    const pick = c => {
      const all = c.periods[C.freq], r = C.ranges[c.meta.ticker];
      if (C.mode === 'latest') return all.slice(-1);
      if (r && (r.from || r.to)) return all.filter(p => (!r.from || p >= r.from) && (!r.to || p <= r.to));
      return all.slice(-(+C.years));
    };
    const cols = [], groups = [];
    cos.forEach(c => { const ps = pick(c); ps.forEach(p => cols.push({ co: c, p, label: C.mode === 'latest' ? `${c.meta.ticker}, ${periodLabel(p)}` : periodLabel(p) })); if (C.mode !== 'latest') groups.push({ label: c.meta.ticker, span: ps.length }); });
    const n = C.mode === 'latest' ? 1 : Math.max(1, ...groups.map(g => g.span));
    const rangeRow = c => {
      const t = c.meta.ticker, all = c.periods[C.freq], r = C.ranges[t] || {}, cur = pick(c);
      const sel = (key, val) => el('select', { onchange: e => { C.ranges[t] = { ...(C.ranges[t] || { from: cur[0], to: cur.at(-1) }), [key]: e.target.value }; draw(); } },
        [...all].reverse().map(p => el('option', { value: p, selected: p === val }, periodLabel(p))));
      return el('div', { class: 'range-row' }, avatar(t), el('b', {}, t),
        el('label', { class: 'field inline' }, el('span', {}, 'From'), sel('from', r.from || cur[0])),
        el('label', { class: 'field inline' }, el('span', {}, 'To'), sel('to', r.to || cur.at(-1))),
        el('span', { class: 'tiny muted' }, `Fiscal year ends ${fyeText(c.meta.fiscalYearEnd)}`));
    };
    const mdl = model(cos, ent, cols, C, C.freq);
    const parts = [{ mdl, groups: C.mode === 'latest' ? null : groups, corner: ST_NAMES[C.st] }];
    const info = () => ({ title: `${ST_NAMES[C.st]} comparison — ${cos.map(c => c.meta.ticker).join(', ')}`, sheet: 'Comparison',
      subtitle: `${C.freq === 'ttm' ? 'Trailing twelve months' : C.freq === 'annual' ? 'Annual' : 'Quarterly'} · ${C.mode === 'latest' ? 'latest period of each company' : 'chosen periods for each company'} · ${C.view === 'values' ? UNIT_NAME[mdl.unit] : viewName(C.view)}`,
      source: 'Source: SEC EDGAR filings, standardised by Ledger Terminal. Fiscal years differ by company; each column shows its own fiscal period.' });
    tableCard.append(
      el('div', { class: 'toolbar' },
        el('div', { class: 'pills' }, Object.entries(ST_NAMES).map(([k, l]) => el('button', { class: 'pill' + (C.st === k ? ' on' : ''), onclick: () => { C.st = k; C.ov = {}; C.sel = { income: 'Revenue', balance: 'TotalAssets', cashflow: 'FCF', ratios: 'GrossMargin' }[k]; draw(); } }, l.replace(' statement', '')))),
        el('span', { class: 'spacer' }),
        seg(C, 'freq', [['annual', 'Annual'], ['quarterly', 'Quarterly'], ['ttm', 'TTM']], draw)),
      el('div', { class: 'toolbar', style: 'margin-top:16px' },
        el('label', { class: 'field' }, el('span', {}, 'Columns'), el('select', { onchange: e => { C.mode = e.target.value; draw(); } }, [['latest', 'Latest period of each'], ['multi', 'Several periods each']].map(([v, l]) => el('option', { value: v, selected: C.mode === v }, l)))),
        C.mode === 'multi' && el('label', { class: 'field' }, el('span', {}, 'Default periods each'), el('select', { onchange: e => { C.years = +e.target.value; C.ranges = {}; draw(); } }, [2, 3, 4, 5, 8, 10].map(v => el('option', { value: v, selected: +C.years === v }, v)))),
        ...viewControls(C, draw, { freqOk: C.freq === 'quarterly', st: C.st })),
      C.mode === 'multi' && el('div', { class: 'ranges' },
        el('div', { class: 'small ink2' }, 'Choose the periods for each company. Each company reports on its own fiscal year, so the same label can cover different months.'),
        ...cos.map(rangeRow)),
      exportBar(() => parts, C, info, () => `compare_${cos.map(c => c.meta.ticker).join('-')}_${C.st}`, draw),
      renderTable(mdl, C, { redraw: draw, selected: [C.sel], onSelect: id => { C.sel = id; draw(); }, groups: parts[0].groups, corner: ST_NAMES[C.st] }),
      el('div', { class: 'table-note' }, el('span', {}, info().subtitle),
        el('span', {}, 'Fiscal year ends: ' + cos.map(c => `${c.meta.ticker} ${fyeText(c.meta.fiscalYearEnd)}`).join(', ')),
        new Set(cos.map(c => c.meta.currency || 'USD')).size > 1 && el('span', {}, 'Currencies differ: ' + cos.map(c => `${c.meta.ticker} ${c.meta.currency || 'USD'}`).join(', ') + '. Compare percentages, not amounts.')));
    // chart of the selected line
    chartCard.innerHTML = '';
    const row = mdl.rows.find(r => r.id === C.sel) || mdl.rows.find(r => r.type === 'row');
    if (!row) return;
    chartCard.append(el('div', { class: 'card-h' }, el('h2', {}, row.label), el('span', { class: 'sub' }, 'Click any line in the table to chart it')), el('div', { class: 'chart-box' }, el('canvas')));
    const f = v => text({ v, fmt: row.fmt }, C, mdl.unit) + (row.fmt === 'money' ? ' ' + ({ 1: '', 1e3: 'K', 1e6: 'M', 1e9: 'B' }[mdl.unit]) : '');
    const colors = palette();
    if (C.mode === 'latest') {
      chart($('canvas', chartCard), { labels: cols.map(c => c.co.meta.ticker), fmt: f, legend: false, yZero: !['growth', 'pts', 'index'].includes(row.fmt),
        sets: [{ label: row.label, data: row.cells.map(c => c.v), colors: cols.map((_, i) => colors[i % 8]) }] });
    } else {
      const labels = Array.from({ length: n }, (_, i) => i === n - 1 ? 'Latest' : `${n - 1 - i} period${n - 1 - i > 1 ? 's' : ''} earlier`);
      chart($('canvas', chartCard), { type: ['pct', 'growth', 'pts', 'x', 'index'].includes(row.fmt) ? 'line' : 'bar', labels, fmt: f, yZero: !['growth', 'pts', 'index'].includes(row.fmt),
        sets: cos.map((c, k) => { const vals = row.cells.filter((_, i) => cols[i].co === c).map(x => x.v); return { label: c.meta.ticker, color: colors[k % 8], data: [...Array(n - vals.length).fill(null), ...vals] }; }) });
    }
  };
  refresh();
}

/* ================================================================== macro */
async function pageMacro(main, id) {
  const wrap = el('div', { class: 'wrap page' }); main.append(wrap);
  const list = await api('macro');
  if (!id) {
    wrap.append(el('div', { style: 'margin:18px 0 26px' }, el('h1', { class: 'display section-title', style: 'font-size:clamp(32px,4vw,52px)' }, 'Macro, rates, ', el('span', { class: 'hl' }, 'FX & commodities')),
      el('p', { class: 'ink2', style: 'margin:6px 0 0' }, 'The drivers behind valuation models — oil, interest rates, inflation, currencies. Source: FRED (Federal Reserve Bank of St. Louis).')));
    [...new Set(list.map(m => m.cat))].forEach(c => { const g = el('div', { class: 'macro-grid' }); list.filter(m => m.cat === c).forEach(m => g.append(macroTile(m))); wrap.append(el('h3', { style: 'margin:26px 0 12px' }, c), g); });
    return;
  }
  const m = list.find(x => x.id === id.toUpperCase());
  if (!m) { wrap.append(el('div', { class: 'empty' }, 'Unknown series')); return; }
  const data = await api('macro/' + m.id);
  const card = el('div', { class: 'card' }); wrap.append(el('a', { class: 'btn sm', href: '#/macro', style: 'margin:6px 0 16px' }, '← All macro data'), card);
  const draw = () => {
    destroyCharts(); card.innerHTML = '';
    const start = rangeStart(M.range), isRate = m.unit === '%';
    let rows = data.rows.filter(r => !start || r[0] >= start);
    const monthly = new Map(); data.rows.forEach(r => monthly.set(r[0].slice(0, 7), r));
    const back = (d, k) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() - k); return monthly.get(x.toISOString().slice(0, 7)); };
    let fmt = v => nfmt(v, 2) + (isRate ? '%' : '');
    if (M.tf !== 'level') {
      const k = M.tf === 'mom' ? 1 : 12;
      const src = rows.length > 400 ? [...monthly.values()].filter(r => !start || r[0] >= start) : rows;
      rows = src.map(r => { const p = back(r[0], k); return [r[0], p ? (isRate ? r[1] - p[1] : r[1] / p[1] - 1) : null]; });
      fmt = isRate ? v => (v > 0 ? '+' : '') + v.toFixed(2) + ' pts' : v => (v > 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
    }
    if (rows.length > 1500) { const s = Math.ceil(rows.length / 1500); rows = rows.filter((_, i) => i % s === 0 || i === rows.length - 1); }
    const last = data.rows.at(-1);
    card.append(el('div', { class: 'row', style: 'align-items:flex-end' }, el('div', {}, el('div', { class: 'eyebrow' }, m.cat), el('h1', { style: 'margin:4px 0 0;font-size:28px' }, m.label)), el('span', { class: 'spacer' }),
      el('div', { style: 'text-align:right' }, el('div', { class: 'display', style: 'font-size:34px' }, last ? nfmt(last[1], 2) : '—'), el('div', { class: 'tiny muted' }, `${m.unit} · ${last ? last[0] : ''}`))),
      el('div', { class: 'toolbar', style: 'margin:18px 0' }, seg(M, 'range', ['1Y', '2Y', '5Y', '10Y', 'MAX'].map(x => [x, x]), draw), seg(M, 'tf', [['level', 'Level'], ['mom', isRate ? 'Change vs 1M' : 'MoM %'], ['yoy', isRate ? 'Change vs 1Y' : 'YoY %']], draw)),
      el('div', { class: 'chart-box tall' }, el('canvas')));
    chart($('canvas', card), { type: 'line', labels: rows.map(r => r[0]), sets: [{ label: m.label, data: rows.map(r => r[1]) }], fmt, yZero: false, single: true });
    const csv = () => { const a = el('a', { href: URL.createObjectURL(new Blob([['Date,' + m.id, ...data.rows.map(r => r.join(','))].join('\r\n')], { type: 'text/csv' })), download: m.id + '.csv' }); document.body.append(a); a.click(); a.remove(); };
    card.append(el('div', { class: 'toolbar', style: 'margin-top:16px' }, el('button', { class: 'btn sm', onclick: csv }, icon(IC.csv), 'Download full history (CSV)'), el('span', { class: 'spacer' }),
      el('div', { class: 'tiny muted' }, `Source: FRED series `, el('a', { href: `https://fred.stlouisfed.org/series/${m.fred}`, target: '_blank', rel: 'noopener' }, m.fred), '. US-government data.')));
  };
  draw();
}

/* ================================================================== Excel API page */
function pageExcel(main) {
  const wrap = el('div', { class: 'wrap page' }); main.append(wrap);
  const items = S.layout.items;
  const b = { t: 'NVDA', item: 'Revenue', period: 'FY', u: '' };
  const out = el('div');
  const build = () => {
    out.innerHTML = '';
    const url = `${ORIGIN}/x/${b.t}/${b.item}/${b.period}${b.u ? '?u=' + b.u : ''}`, f = `=--WEBSERVICE("${url}")`;
    out.append(el('div', { class: 'formula' }, el('code', {}, f), el('button', { class: 'xl-btn', onclick: () => copyText(f, 'Excel formula copied') }, svgUse('xl'), 'Copy')),
      el('div', { class: 'tiny muted' }, 'Test it: ', el('a', { href: url, target: '_blank' }, 'open the URL'), ' — you should see a plain number.'));
  };
  const sel = (k, list) => el('select', { onchange: e => { b[k] = e.target.value; build(); } }, list.map(([v, l]) => el('option', { value: v, selected: b[k] === v }, l)));
  wrap.append(el('div', { style: 'margin:18px 0 26px' }, el('div', { class: 'eyebrow' }, 'No VBA · no add-in'), el('h1', { class: 'display section-title', style: 'font-size:clamp(32px,4vw,52px)' }, 'Live data in ', el('span', { class: 'hl' }, 'Excel')),
    el('p', { class: 'ink2', style: 'margin:6px 0 0;max-width:720px' }, 'Every number has an address. Excel’s built-in WEBSERVICE() function reads it while Ledger Terminal is running. Formulas keep working when new filings arrive because period names are predictable.')));
  wrap.append(el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h2', {}, 'Formula builder')),
    el('div', { class: 'toolbar' },
      el('label', { class: 'field' }, el('span', {}, 'Ticker'), el('input', { class: 'text', value: b.t, style: 'width:110px', oninput: e => { b.t = e.target.value.toUpperCase().trim(); build(); } })),
      el('label', { class: 'field' }, el('span', {}, 'Line item'), sel('item', [...items.map(i => [i.id, `${i.label}`]), ...S.layout.valuationItems.map(v => [v, `${v} (valuation)`])])),
      el('label', { class: 'field' }, el('span', {}, 'Period'), sel('period', [['FY', 'Latest fiscal year'], ['FY-1', 'Previous fiscal year'], ['Q', 'Latest quarter'], ['Q-1', 'Previous quarter'], ['TTM', 'Trailing twelve months'], ['FY2025', 'FY2025 (fixed)'], ['FY2026Q2', 'FY2026 Q2 (fixed)'], ['LATEST', 'Latest (price / valuation)']])),
      el('label', { class: 'field' }, el('span', {}, 'Units'), sel('u', [['', 'Full figures'], ['K', 'Thousands'], ['M', 'Millions'], ['B', 'Billions']]))),
    el('div', { style: 'margin-top:16px' }, out)));
  build();
  const row = (a, b2, c) => el('tr', {}, el('td', {}, el('code', {}, a)), el('td', {}, b2), el('td', { class: 'ink2 small' }, c));
  wrap.append(el('div', { class: 'grid g2', style: 'margin-top:18px' },
    el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h2', {}, 'Period names')), el('table', { class: 'list' }, el('tbody', {},
      row('FY2026', 'Fiscal year 2026', 'Named after the calendar year it ends in'), row('FY2026Q3', 'Third fiscal quarter', 'Q4 is derived: full year − 9 months'),
      row('FY / FY-1', 'Latest year, the year before', 'Moves forward by itself on each new 10-K'), row('Q / Q-1', 'Latest quarter, the one before', ''),
      row('TTM', 'Trailing twelve months', 'Or FY2027Q2TTM for a fixed date'), row('?u=M', 'Units K, M or B', 'Per-share and ratios are never scaled')))),
    el('div', { class: 'card' }, el('div', { class: 'card-h' }, el('h2', {}, 'Endpoints')), el('table', { class: 'list' }, el('tbody', {},
      row('/x/TICKER/ITEM/PERIOD', 'One number', ''), row('/xt/TICKER/income?freq=&n=&u=', 'A whole statement (spills)', 'income · balance · cashflow · ratios'),
      row('/xs/TICKER/ITEM?freq=&n=', 'One line over time (spills)', ''), row('/x/macro/BRENT/LATEST', 'Macro value', 'Any series on the Macro page'),
      row('/xm/BRENT?from=&freq=M', 'Macro series (spills)', ''), row('/x/TICKER/MarketCap/LATEST', 'Valuation', 'Price · MarketCap · EV · PE · EVEBITDA'))))));
  const spill = `=LET(t,TEXTSPLIT(WEBSERVICE("${ORIGIN}/xt/NVDA/income?freq=annual&n=10&u=M"),",",CHAR(10)),IFERROR(--t,t))`;
  wrap.append(el('div', { class: 'card', style: 'margin-top:18px' }, el('div', { class: 'card-h' }, el('h2', {}, 'Spill a whole statement'), el('span', { class: 'sub' }, 'Microsoft 365 / Excel 2021+')),
    el('div', { class: 'formula' }, el('code', {}, spill), el('button', { class: 'xl-btn', onclick: () => copyText(spill, 'Excel formula copied') }, svgUse('xl'), 'Copy')),
    el('ul', { class: 'small ink2', style: 'margin:8px 0 0;padding-left:18px;line-height:1.8' },
      el('li', {}, 'Column A holds the item code, so XLOOKUP("Revenue", A:A, …) finds any line.'),
      el('li', {}, 'Missing values (e.g. gross profit for a bank) return #VALUE! — wrap with IFERROR.'),
      el('li', {}, 'Ctrl+Alt+F9 forces Excel to fetch fresh numbers.'),
      el('li', {}, 'WEBSERVICE exists in Excel for Windows only. Once the site is online, Google Sheets can use IMPORTDATA(url).'))),
    el('div', { class: 'card', style: 'margin-top:18px' }, el('div', { class: 'card-h' }, el('h2', {}, 'Line item codes'), el('span', { class: 'sub' }, 'Not case-sensitive · Sales, Revenues, Turnover → Revenue · COGS → CostOfRevenue · EBIT → OperatingIncome')),
      el('div', { class: 'fin-wrap solo', style: 'max-height:520px' }, el('table', { class: 'list' }, el('thead', {}, el('tr', {}, el('th', {}, 'Code'), el('th', {}, 'Line item'), el('th', {}, 'Statement'))),
        el('tbody', {}, items.map(i => el('tr', {}, el('td', {}, el('code', {}, i.id)), el('td', {}, i.label), el('td', { class: 'ink2' }, ST_NAMES[i.st]))))))));
}

/* ================================================================== boot */
async function pollStatus() {
  try {
    const s = await api('status');
    const last = s.last ? new Date(s.last.ts * 1000) : null;
    $('#status').textContent = $('#status-embed').textContent = last ? `${s.companies} companies, data updated ${last.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric' })}` : '';
  } catch (e) { $('#status').textContent = ''; }
}
// Inside atrail.online the page follows the site's light / dark theme (same origin, so the setting is shared).
function siteTheme() {
  let t = null; try { t = localStorage.getItem(EMBED ? 'atrail_theme' : 'lt-theme'); } catch (e) {}
  return t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
function applyTheme() {
  const dark = siteTheme() === 'dark';
  if (dark === document.documentElement.classList.contains('dark')) return false;
  document.documentElement.classList.toggle('dark', dark); return true;
}
async function boot() {
  if (EMBED) document.documentElement.classList.add('embed');
  applyTheme();
  try { await Promise.race([Promise.all([document.fonts.load('16px Cubano'), document.fonts.load('15px Rubik')]), new Promise(r => setTimeout(r, 1500))]); } catch (e) {}
  cjsTheme();
  const L = await api('layout');
  S.layout = L; S.macro = L.macro; L.items.forEach(i => (S.items[i.id] = i));
  $('#theme-btn').onclick = () => {
    const dark = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem(EMBED ? 'atrail_theme' : 'lt-theme', dark ? 'dark' : 'light'); } catch (e) {}
    cjsTheme(); route();
  };
  addEventListener('storage', e => { if ((e.key === 'atrail_theme' || e.key === 'lt-theme') && applyTheme()) { cjsTheme(); route(); } });
  attachSearch($('#nav-search'), $('#nav-search-wrap .results'), openCompany);
  document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('#nav-search').focus(); } });
  addEventListener('hashchange', route);
  route(); pollStatus();
}
boot();
