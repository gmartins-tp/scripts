// ==UserScript==
// @name         Historical Forecast - AI Starter
// @namespace    http://tampermonkey.net/
// @version      0.26.0
// @description  Validate System Forecasts (Alpha + Lambda) with the STL/YoY engine running locally in the browser (no external server)
// @author       Gil Martins
// @match        https://prod-rm.tp.proscloud.com/market/forecast/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/alasql/4.6.6/alasql.min.js
// @require      https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js
// @require      https://cdn.jsdelivr.net/npm/chartjs-adapter-date-fns@3.0.0/dist/chartjs-adapter-date-fns.bundle.min.js
// @require      https://raw.githubusercontent.com/gmartins-tp/scripts/refs/heads/main/rm-local-engine.js
// @downloadURL  https://github.com/gmartins-tp/scripts/raw/refs/heads/main/historical_forecaster.user.js
// @updateURL    https://github.com/gmartins-tp/scripts/raw/refs/heads/main/historical_forecaster.user.js
// @noframes
// @grant unsafeWindow
// @grant GM_deleteValue
// @grant GM_listValues
// ==/UserScript==

// ─── STL / YoY Visualiser ───────────────────────────────────────────────────
// 0.26.0 (Local)
//  - The STL/YoY engine moved out of this file to rm-local-engine.js, loaded with @require
//    Engine and results unchanged. This file keeps a small adapter (runLocalJob).
// 0.25.1 (Local)
//  - Engine about a third faster (STL loops), results unchanged (bit-identical to 0.25.0).
// 0.25.0 (Local)
//  - The STL/YoY analysis now runs inside the browser (Web Worker; main thread if the page blocks workers).
//    No data is sent to the Hugging Face Space or anywhere else.
//  - Engine = JavaScript port of the Python backend calendar-v7-holt: Lambda-weighted Alpha, data safeguards,
//    calendar-aware decomposition (daily STL / weekly STL52 / one-cycle YoY / borrowed / none), regime shift,
//    statsforecast Holt (AutoETS AAN, damped vs undamped by AICc), trend dampener, weekly tables. Same result format.
// 0.24.6
//  - Week of year: one forecast column per ISO week (nearest occurrence); repeated weeks no longer interleave.
// 0.24.5
//  - Week Clusters › Week of year: forecast (System / Influenced) columns ordered by ISO week 1 → 53, like history.
// 0.24.2
//  - YoY pattern now validates additive vs multiplicative seasonality on the latest two historical years. The older year's
//    seasonal effect predicts the newer year; multiplicative is used only with >=20 matched days and >=5% lower MAE.
//    Otherwise the line falls back to the average additive residual. ALL is validated per departure time before aggregation.
// 0.21.1
//  - Holidays now follow the POS of the loaded data (PT, BR, US, ES, UK/GB, FR; other POS = none). Country selector and
//    remembered choice removed; Week Clusters shows which calendar is in use.
// 0.21.0
//  - Holidays (PT, BR, US, ES, UK, FR): moving holidays re-key weeks (e.g. 'Easter −1w') and fixed/moving holidays re-match days
//    across years. Used by Deviation vs history (history cells), Where to look and the Time Series YoY pattern. Country chips in
//    Week Clusters › Week & departure time (remembered).
//  - Week Clusters › Where to look: forecast weeks flagged by history (holiday-aligned), Triage band, influence-away and group-shift
//    signals; ranked by number of signals then Lambda gap per week; click opens Time Series with the week shaded.
// 0.20.2
//  - Week Clusters: 'Influence to history' colour option removed (code back to 0.19.6; version bumped so Tampermonkey replaces 0.20.x).
// 0.19.6
//  - Fix YoY pattern: zero-actual days are no longer skipped (skipping them kept only the above-trend days and lifted the line).
// 0.19.5
//  - Fix YoY pattern: residual = actual ÷ weekday factor − trend (same scale as the trend). Raw actual − trend mixed scales
//    and, after the weekday-adjusted smoothing, lifted the line above the trend for series flying on low-factor weekdays.
// 0.19.4
//  - Time Series YoY pattern: nearest same-weekday day in every past year available; residual = actual − trend;
//    averaged per departure time and added to the trend forecast (ALL: Lambda summed, Alpha Lambda-weighted). Band = min/max year.
// 0.19.3
//  - Time Series: YoY pattern line and band use the same smoothing as the other lines (weekday-adjusted, 8d mean + 4d,
//    lambda-weighted for Alpha when Weighted average is on) instead of a 3-day mean.
// 0.19.2
//  - Time Series: 'YoY pattern' tick (on by default). Over the forecast horizon, trend forecast × (1 + actual-vs-trend deviation on
//    the same ISO week and weekday 1 and 2 years back): amber dashed line = mean of the two years, amber band = Y−1 / Y−2 range.
// 0.19.1
//  - Week Clusters: heatmap fills the full inner width of its box (week width no longer rounded down or capped at 14 px).
// 0.19.0
//  - Week Clusters: Auto now picks the number of groups with a Gaussian mixture + BIC (1 to 8; 1 = no separate groups)
//    instead of silhouette. Badge shows the BIC strength (ΔBIC) and silhouette; hover for the full tables. Slider starts at 1.
// 0.18.5
//  - Week Clusters: clicking the active drawing tool deselects it (also Esc / right-click), restoring hover and click on cells.
//    Cell tooltip floats above everything (not clipped by the heatmap box) and flips to stay inside the window.
// 0.18.4
//  - Week Clusters: drawing tools reduced to Free / Circle + Clear (Line and Undo removed); drawings in black.
//    System/Influenced info popup no longer clipped by the heatmap box; it floats on top without resizing the box.
// 0.18.3
//  - Week Clusters (calendar week): drawing tools on the heatmap (free hand, line, circle; undo / clear).
//    Each shape is repeated on every year at the same ISO weeks (dashed copies) for year-over-year comparison.
// 0.18.2
//  - Week Clusters: Week & departure time box at 60% of its previous width (30% / 70% split with Colour).
// 0.18.1
//  - Week Clusters: styling aligned with Time Series & Seasonality (boxes, titles, labels, blue toggle buttons);
//    two option boxes side by side at the top (Week & departure time | Colour); scatter always matches the heatmap height.
// 0.18.0
//  - Week Clusters: Lambda × Alpha colour removed; stats boxes removed; System/Influenced selector moved to the heatmap header;
//    Groups selector placed after Hard/Fuzzy; Calendar week is the default; Lambda vs Alpha scatter sits beside the heatmap;
//    colour-key box removed, its scales (Lambda/Alpha vs trend, fuzzy, z) now shown in the heatmap legend.
// 0.16.6
//  - Demand popup auto zoom: right margin is +20 absolute price units (was +20%).
// 0.16.5
//  - Demand popup: x axis auto-zooms to where all curves fall below 2% of max λ, +20 price units; 'Full price range' tick restores it.
// 0.16.4
//  - Demand popup: 'Show revenue curves' tick adds R(p) = p·d(p) per curve on a right-hand axis, with the revenue peak at max(α, P0).
// 0.16.3
//  - Demand d(p) = λ·min(1, e^(−(p−P0)/α)) with one P0 shared across curves (median of curves where d(α) < λ).
//  - Table shows P0 and its source; warning when P0 estimates disagree.
// 0.16.2
//  - Separates d(alpha) (Efficient Lambda) from lambda (backend Lambda).
//  - Cap = backend Lambda; influenced cap = backend influenced Lambda; backend ALL is used for ALL.
//  - Flat below the exponential/lambda intersection; revenue-max diamond is capped onto that line.
//  - Demand table shows alpha, lambda, d(alpha), and lambda source.
// 0.15.9
//  - Demand curves use a dense hidden calculation grid for a smooth line.
//  - Only observed-price cluster centroids are shown as ordinary point markers.
//  - Alpha anchors remain visible as diamond markers.
// 0.15.8
//  - Lower price boundary = min(20% below observed minimum Price, 10% below the lowest displayed alpha).
//  - Cache unchanged: this boundary is derived at popup time from cached prices and backend alpha.
// 0.15.7
//  - Strict Departure Date format detection; ambiguous/mixed dates fail safely.
//  - Curve starts 20% below minimum observed Price and uses N weighted price clusters.
//  - Cache v13.
// 0.15.4
//  - Homologous dates now use the nearest same weekday to the same calendar month/day.
//    Ties prefer the previous date. No ±7-day adjacent-week fallback is allowed.
//  - Cache v10.
// 0.15.3
//  - Demand curves: α always comes from the backend Alpha series (including backend ALL).
//  - Homologous curves are searched across the full backend Alpha date range, past and future.
//  - Influenced curve uses backend influenced α and appears when α or efficient lambda differs.
//  - Cache v9.
// 0.15.2
//  - Demand curves: one curve per homologous year found in the data (clicked day ± k·364 d),
//    past and future. Actual days → actual curve; forecast days → system + influenced.
//  - α and d(α) both read from the SQL dataset (same rows/filters), not from the backend result.
//  - Influenced: 0 / empty influenced columns fall back to the system value (= not influenced).
//  - ALL: alpha is the efficient-lambda-weighted mean (lambdas still summed).
//  - Cache v8.
// 0.15.0
//  - Time Series: click a day to open "Demand curves" – up to 4 exponential demand curves
//    d(p) = d(α)·e^(−(p−α)/α) for that date: same weekday last year (−364d) and two years
//    ago (−728d) from actuals, system forecast, and influenced forecast (only when it differs).
//    d(α) = Efficient Lambda (Final Efficient Lambda Seasonal when it is 0); influenced uses
//    Final Efficient Lambda Influenced. ALL = sum over departure times. Price axis = min→max
//    Price of the filtered POS, 10 equidistant points.
//  - Exactly one POS must be selected.
//  - Cache version v7 (results now carry the efficient-lambda / price data).
// 0.14.0
//  - Breaking changes with previous UI versions due to the way alpha is computed in the backend
//  - Reduced SMOOTH_WINDOW_DAYS centered mean to 8 days (closer to weekly agg patterns) and added a second 4 days pass for smoothness
// 0.13.0
//  - new tab "Influence Triage": fast way to look at potential influence problems across all DCP X departure times combinations.
//  - Time Series: actuals, system and influenced forecasts are drawn as dots. The 28d centred
//    mean is split by range: black over actuals, red over the system forecast, purple over the
//    influenced forecast (only where a system forecast exists). Red is drawn over purple.
//  - Time Series: shade between the system and influenced smoothed lines
//    (SHOW_INFLUENCE_SHADE) and an "Influence vs system" chip in the title (weighted average).
//  - Time Series: "Highlight weekday" selector (bigger, stronger dots for that day, others faded)
//    and "Hide outliers" (on by default; 3×IQR across actual + system + influenced, y-axis from 0).
//  - Time Series: solid "Today" line, and a grey "Active Management" band for the selected DCP
//    (today + DyPr End → today + DyPr Start); label hidden from DCP 7 onwards.
//  - Weekly Seasonality: same DCP band in ISO weeks, split at both ends when it crosses New Year.
//    The Absolute/Relative toggle moved into the chart's title row.
//  - Both charts: "Tooltips" tick box in the title row.
//  - Pop-out window: all text 2px smaller (CSS and Chart.js)
// 0.12.0
//  - Methods are ranked 1–5 (most → least trustworthy). The rank is shown as a ladder on
//    every status strip, in the Data Quality tab (sortable worst-first) and explained in a
//    new "Reliability Guide" tab, which also shows how this result splits across methods.
//  - ALL (sum) alpha is no longer flagged.
// 0.11.0
//  - Result cache moved from GM_setValue to IndexedDB (a big GM cache exceeded the
//    64 MiB message limit and stopped ALL Tampermonkey scripts on the page).
//  - Every series gets a reliability level (Reliable / Caution / Unreliable /
//    Unknown) computed from the backend quality fields, shown in every view.
//  - New "Data Quality" tab, header bar with what the result is based on,
//    trend-shift overlay, residual diagnostics, per-type error handling.

(function() {
  'use strict';

  if (typeof Chart === 'undefined') {
    console.error('[RM AI] Chart.js not loaded. Ensure @require is in the metadata block.');
    return;
  }

  // Chart.js doesn't read CSS fonts – set them explicitly so modal & pop-out match
  Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  Chart.defaults.font.size = 11;
  Chart.defaults.color = '#475569';

  const UI_VERSION = '0.26.0-local';

  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // Heuristic thresholds for the reliability level. Tune on real ODs.
  const EXCLUDED_CAUTION_SHARE = 0.02;   // share of rows excluded (zero / invalid)
  const CLIPPED_CAUTION_SHARE  = 0.05;   // the backend always clips ~2% by design
  const SMOOTH_WINDOW_DAYS     = 8;     // centred mean on the time-series chart
  const SMOOTH_PASS2_DAYS = 4; // 2nd pass over the mean; 0 = off

  const ENABLE_DEMAND_POPUP = false;   // true = click a Time Series day to open the demand curves popup
  const WCLU_MIN_DAYS = 2;                               // week clusters: min observed days in a cell (calendar week)
  const WCLU_MIN_DAYS_POOLED = 3;                        // week clusters: min observed days in a cell (week of year)
  const FUZZY_BAND_MIN = 0.15;                           // fuzzy cells: groups below this share are not drawn
  const FUZZY_AMBIG = 0.6;                               // fuzzy: top membership below this = 'ambiguous' cell
  const FUZZY_SHIFT_MIN = 0.3;                           // influence outline: a group's membership moves by ≥ 30 points
  const WCLU_MAX_K = 8;                                  // week clusters: largest number of groups tried by Auto
  const CORR_MIN_OVERLAP = 30;                          // correlation: min. common observed days
  const SHOW_INFLUENCE_SHADE = true;                    // false = no shade between system and influenced
  const INFLUENCE_SHADE_COLOR = 'rgba(100, 116, 139, 0.18)';

  // ── DCP windows ───────────────────────────────────────────────────────────
  const DCP_DATA = [
    {DCP:1,  "DyPr Start":364, "DyPr End":236, "Length (days)":129},
    {DCP:2,  "DyPr Start":235, "DyPr End":174, "Length (days)":62},
    {DCP:3,  "DyPr Start":173, "DyPr End":127, "Length (days)":47},
    {DCP:4,  "DyPr Start":126, "DyPr End":103, "Length (days)":24},
    {DCP:5,  "DyPr Start":102, "DyPr End":75,  "Length (days)":28},
    {DCP:6,  "DyPr Start":74,  "DyPr End":62,  "Length (days)":13},
    {DCP:7,  "DyPr Start":61,  "DyPr End":47,  "Length (days)":15},
    {DCP:8,  "DyPr Start":46,  "DyPr End":34,  "Length (days)":13},
    {DCP:9,  "DyPr Start":33,  "DyPr End":26,  "Length (days)":8},
    {DCP:10, "DyPr Start":25,  "DyPr End":18,  "Length (days)":8},
    {DCP:11, "DyPr Start":17,  "DyPr End":10,  "Length (days)":8},
    {DCP:12, "DyPr Start":9,   "DyPr End":8,   "Length (days)":2},
    {DCP:13, "DyPr Start":7,   "DyPr End":5,   "Length (days)":3},
    {DCP:14, "DyPr Start":4,   "DyPr End":2,   "Length (days)":3},
    {DCP:15, "DyPr Start":1,   "DyPr End":1,   "Length (days)":1},
    {DCP:16, "DyPr Start":0,   "DyPr End":0,   "Length (days)":1}
  ];


  // ═══════════════════════════════════════════════════════════════════════
  // MODULE-SCOPE HELPERS
  // ═══════════════════════════════════════════════════════════════════════

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function arrMean(a) { return a.reduce((s, v) => s + v, 0) / a.length; }

  function arrMedian(a) {
    const s = [...a].sort((x, y) => x - y);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function fmtNum(v) {
    if (v == null || !Number.isFinite(v)) return '—';
    const a = Math.abs(v);
    return a < 1 ? v.toFixed(4) : a < 100 ? v.toFixed(2) : v.toFixed(1);
  }

  function fmtPct(r) {
    if (r == null || !Number.isFinite(r)) return '—';
    return `${r >= 0 ? '+' : ''}${(r * 100).toFixed(1)}%`;
  }

  function depLabel(dep) { return dep === 'ALL' ? 'ALL (sum)' : dep; }

  // Backend series keys look like "dcp3_0800-1100"
  function friendlySource(key) {
    const m = String(key || '').match(/^dcp(\d+)_(.+)$/);
    return m ? `DCP ${m[1]} · ${depLabel(m[2])}` : String(key || 'another series');
  }

  // t in [-1, 1]; null → neutral grey. Blue = below, red = above.
  function divergingColor(t) {
    if (t == null || !Number.isFinite(t)) return '#f1f5f9';
    t = Math.max(-1, Math.min(1, t));
    if (t < 0) {
      const k = -t;
      return `rgb(${Math.round(255 - 229 * k)},${Math.round(255 - 140 * k)},${Math.round(255 - 23 * k)})`;
    }
    return `rgb(${Math.round(255 - 21 * t)},${Math.round(255 - 188 * t)},${Math.round(255 - 202 * t)})`;
  }

  // Centred mean over a CALENDAR window (points are {x: ms, y: number|null}).
  // Output only where the input has a value, like the EMA it replaces.
  function calendarMean(points, halfDays) {
    const half = halfDays * 86400000;
    const n = points.length;
    const prefSum = new Array(n + 1).fill(0);
    const prefCnt = new Array(n + 1).fill(0);
    for (let i = 0; i < n; i++) {
      const v = points[i].y;
      const ok = v != null && Number.isFinite(v);
      prefSum[i + 1] = prefSum[i] + (ok ? v : 0);
      prefCnt[i + 1] = prefCnt[i] + (ok ? 1 : 0);
    }
    let lo = 0, hi = 0;
    return points.map((p, i) => {
      if (p.y == null || !Number.isFinite(p.y)) return { x: p.x, y: null };
      while (lo < n && points[lo].x < p.x - half) lo++;
      if (hi < i) hi = i;
      while (hi < n && points[hi].x <= p.x + half) hi++;
      const cnt = prefCnt[hi] - prefCnt[lo];
      return { x: p.x, y: cnt ? (prefSum[hi] - prefSum[lo]) / cnt : null };
    });
  }

  // Centred calendar mean weighted by each observation's lambda.
  // Points are {x, y, w}; missing or non-positive weights are ignored.
  function calendarWeightedMean(points, halfDays) {
    const half = halfDays * 86400000;
    const n = points.length;
    const prefW = new Array(n + 1).fill(0);
    const prefWY = new Array(n + 1).fill(0);
    for (let i = 0; i < n; i++) {
      const y = points[i].y, w = points[i].w;
      const ok = y != null && Number.isFinite(y) && Number.isFinite(w) && w > 0;
      prefW[i + 1] = prefW[i] + (ok ? w : 0);
      prefWY[i + 1] = prefWY[i] + (ok ? w * y : 0);
    }
    let lo = 0, hi = 0;
    return points.map((p, i) => {
      if (p.y == null || !Number.isFinite(p.y)) return { x: p.x, y: null, w: p.w };
      while (lo < n && points[lo].x < p.x - half) lo++;
      if (hi < i) hi = i;
      while (hi < n && points[hi].x <= p.x + half) hi++;
      const sw = prefW[hi] - prefW[lo];
      return { x: p.x, y: sw > 0 ? (prefWY[hi] - prefWY[lo]) / sw : null, w: p.w };
    });
  }

  // ── Demand curves ────────────────────────────────────────────────────────
  const DEMAND_PRICE_POINTS = 10;          // N weighted observed-price clusters
  const DEMAND_PRICE_BELOW_MIN = 0.20;
  const DEMAND_INF_THRESHOLD = 0.01;       // influenced curve shown only if α or d(α) differs > 1%
  const DEMAND_LY_DAYS = 364;              // 52 weeks back = same weekday, closest to 1 year

  function ymd(y,m,d){y=+y;m=+m;d=+d;const x=new Date(Date.UTC(y,m-1,d));return y>=1900&&y<=2200&&x.getUTCFullYear()===y&&x.getUTCMonth()===m-1&&x.getUTCDate()===d?`${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`:null;}
  function detectDateFormat(values){
    const v=[...new Set((values||[]).filter(x=>x!=null&&String(x).trim()).map(x=>String(x).trim()))];if(!v.length)throw Error('Departure Date is empty.');
    const c=[['YMD-',/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/,m=>[m[1],m[2],m[3]]],['YMD/',/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:[T\s].*)?$/,m=>[m[1],m[2],m[3]]],['DMY/',/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T\s].*)?$/,m=>[m[3],m[2],m[1]]],['MDY/',/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T\s].*)?$/,m=>[m[3],m[1],m[2]]],['DMY-',/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[T\s].*)?$/,m=>[m[3],m[2],m[1]]],['MDY-',/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[T\s].*)?$/,m=>[m[3],m[1],m[2]]],['YMD8',/^(\d{4})(\d{2})(\d{2})$/,m=>[m[1],m[2],m[3]]]];
    const ok=c.filter(([,q,f])=>v.every(x=>{const m=x.match(q);return m&&ymd(...f(m))}));if(!ok.length)throw Error(`Mixed/invalid Departure Date format: ${v.slice(0,5).join(', ')}`);
    for(const [a,b,z] of [['DMY/','MDY/','/'],['DMY-','MDY-','-']])if(ok.some(x=>x[0]===a)&&ok.some(x=>x[0]===b)){let da=0,ma=0;for(const x of v){const q=x.split(/[T\s]/)[0].split(z).map(Number);if(q[0]>12)da++;if(q[1]>12)ma++;}if(da&&!ma)return{format:a,examples:v.slice(0,5)};if(ma&&!da)return{format:b,examples:v.slice(0,5)};throw Error(`Ambiguous Departure Date format: ${a} or ${b}`)}
    if(ok.length!==1)throw Error('Ambiguous Departure Date format.');return{format:ok[0][0],examples:v.slice(0,5)};
  }
  function parseDateUsingFormat(v,f){const p=String(v??'').trim().split(/[T\s]/)[0],q=f.endsWith('/')?'\\/':'-',m=f==='YMD8'?p.match(/^(\d{4})(\d{2})(\d{2})$/):p.match(new RegExp(`^(\\d{1,4})${q}(\\d{1,2})${q}(\\d{1,4})$`));if(!m)return null;if(f.startsWith('YMD'))return ymd(m[1],m[2],m[3]);if(f.startsWith('DMY'))return ymd(m[3],m[2],m[1]);return ymd(m[3],m[1],m[2]);}
  function normDate(v){const s=String(v??'').trim(),m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);return m?ymd(m[1],m[2],m[3]):null;}
  function shiftDate(dateStr, days) {
    const d = new Date(dateStr + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
  function homologousDate(dateStr, years) { return shiftDate(dateStr, -DEMAND_LY_DAYS * years); }
  // Same calendar month/day in another year, moved to the nearest matching weekday.
  // If two candidates are equally close, prefer the earlier date.
  function homologousCalendarDate(dateStr, yearOffset) {
    const source = new Date(dateStr + 'T00:00:00Z');
    const targetDow = source.getUTCDay();
    const targetYear = source.getUTCFullYear() + yearOffset;
    const month = source.getUTCMonth(), day = source.getUTCDate();
    // set the year/month/day atomically; JS naturally handles 29-Feb in non-leap years
    const anniversary = new Date(Date.UTC(targetYear, month, day));
    let best = null;
    for (let off = -3; off <= 3; off++) {
      const d = new Date(anniversary.getTime() + off * 86400000);
      if (d.getUTCDay() !== targetDow) continue;
      if (!best || Math.abs(off) < Math.abs(best.off) ||
          (Math.abs(off) === Math.abs(best.off) && off < best.off)) best = { d, off };
    }
    return best ? best.d.toISOString().slice(0, 10) : anniversary.toISOString().slice(0, 10);
  }
  function weekdayOf(dateStr) { return WEEKDAYS[(new Date(dateStr + 'T00:00:00Z').getUTCDay() + 6) % 7]; }

  // Model: d(p) = λ · min(1, e^(−(p − P0)/α))
  const DEMAND_CAP_TOL = 0.005;   // d(α) within 0.5% of λ → treated as capped (α ≤ P0)

  function demandAt(p, alpha, lambda, p0) {
    if (!(alpha > 0) || !(lambda > 0) || !Number.isFinite(p0)) return null;
    return lambda * Math.min(1, Math.exp(-(p - p0) / alpha));
  }

  // P0 from one curve. Only valid when d(α) < λ (i.e. α > P0).
  function impliedP0(alpha, dAlpha, lambda) {
    if (!(alpha > 0) || !(dAlpha > 0) || !(lambda > 0)) return null;
    if (dAlpha >= lambda * (1 - DEMAND_CAP_TOL)) return null;   // capped: P0 not recoverable
    return alpha * (1 - Math.log(lambda / dAlpha));
  }

  // One P0 shared by every curve of the popup = median of the recoverable ones.
  function sharedP0(curves) {
    const est = curves.map(c => impliedP0(c.alpha, c.dAlpha, c.lambda))
                      .filter(Number.isFinite).sort((a, b) => a - b);
    if (!est.length) {
      const alphas = curves.map(c => c.alpha).filter(a => a > 0);
      return { p0: null, n: 0, lowerBound: alphas.length ? Math.max(...alphas) : null };
    }
    return { p0: arrMedian(est), n: est.length, min: est[0], max: est[est.length - 1] };
  }

  function priceGrid(pMin, pMax, n) {
    n = n || DEMAND_PRICE_POINTS;
    if (n < 2 || pMax === pMin) return [pMin];
    return Array.from({ length: n }, (_, i) => pMin + (pMax - pMin) * i / (n - 1));
  }
  function clusterPrices(entries,n){const p=entries.map(([x,w])=>({x:+x,w:+w})).filter(a=>a.x>0&&a.w>0).sort((a,b)=>a.x-b.x);if(!p.length)return[];const k=Math.min(n,p.length),tw=p.reduce((s,a)=>s+a.w,0);let c=Array.from({length:k},(_,i)=>{let z=tw*(i+.5)/k,a=0;for(const q of p){a+=q.w;if(a>=z)return q.x}return p.at(-1).x});for(let it=0;it<50;it++){let w=Array(k).fill(0),wx=Array(k).fill(0);for(const q of p){let j=0;for(let z=1;z<k;z++)if(Math.abs(q.x-c[z])<Math.abs(q.x-c[j]))j=z;w[j]+=q.w;wx[j]+=q.w*q.x}const d=c.map((x,j)=>w[j]?wx[j]/w[j]:x);if(Math.max(...d.map((x,j)=>Math.abs(x-c[j])))<1e-7){c=d;break}c=d}return[...new Set(c.map(x=>+x.toFixed(8)))].sort((a,b)=>a-b)}

  // demand.rows = [[date, dep, dcp, el, eli, a, ai], …] → Map 'date|dep|dcp' → { el, eli, a, ai }
  //   el  = Efficient Lambda (Final Efficient Lambda Seasonal when 0)
  //   eli = Final Efficient Lambda Influenced
  //   a   = Final Alpha Seasonal (Alpha when 0)  ← same value the Time Series plots
  //   ai  = Final Alpha Influenced
  // 'ALL' = efficient lambdas summed over departure times; alpha = lambda-weighted mean
  // (a summed alpha is not a price and would put the curve far off the axis).
  // Also returns the date range covered, used to find every homologous year.
  function buildDemandIndex(demand) {
    const idx = new Map();
    let minDate = null, maxDate = null;
    if (!demand || !Array.isArray(demand.rows)) return { idx, minDate, maxDate };
    const all = new Map();
    for(const [date,dep,dcp,el,eli,rawDate] of demand.rows){const r={el:+el||0,eli:+eli||0,a:0,ai:0,rawDate},rk=`${date}|${dep}|${dcp}`;if(idx.has(rk))throw Error(`Duplicate demand key ${rk}`);idx.set(rk,r);
      if (!minDate || date < minDate) minDate = date;
      if (!maxDate || date > maxDate) maxDate = date;
      const k = `${date}|ALL|${dcp}`;
      const s = all.get(k) || { el: 0, eli: 0, wa: 0, wai: 0, wi: 0 };
      s.el += r.el;
      s.wa += r.el * r.a;
      // influenced: fall back to the system value of that departure time when not influenced
      const li = r.eli > 0 ? r.eli : r.el, aiv = r.ai > 0 ? r.ai : r.a;
      s.eli += li; s.wai += li * aiv;
      all.set(k, s);
    }
    for (const [k, s] of all) {
      if (idx.has(k)) continue;
      idx.set(k, { el: s.el, eli: s.eli, a: s.el ? s.wa / s.el : 0, ai: s.eli ? s.wai / s.eli : 0 });
    }
    return { idx, minDate, maxDate };
  }
  // Per-block date index. WeakMap: never writes onto the (possibly page-context) result objects
  const dateIdxCache = new WeakMap();
  // Value of one backend series block ({dates, <field>}) on a date
  function seriesValueAt(block, field, dateStr) {
    if (!block || !block.dates || !block[field]) return null;
    let m = dateIdxCache.get(block);
    if (!m) {
      m = new Map(block.dates.map((d, i) => [normDate(d), i]));
      dateIdxCache.set(block, m);
    }
    const i = m.get(dateStr);
    const v = i === undefined ? null : block[field][i];
    return v != null && Number.isFinite(v) ? v : null;
  }

  // ── Series reliability ───────────────────────────────────────────────────
  // Ranked from most to least trustworthy. `level` is the STARTING level of the method;
  // flags (regime shift, excluded rows, …) can only lower it. Texts feed the Guide tab and
  // describe the backend's default thresholds (they are configurable on the backend).
  const METHODS = {
    daily_stl: {
      rank: 1, short: 'D', label: 'daily STL', level: 'ok',
      what: 'Separates trend, weekly pattern and yearly seasonality directly on the actual daily values. Weekday factors come from real dates.',
      when: 'Nearly daily data: at least 85% of days present, no gap longer than 3 days, every weekday present in each 91-day block, stable flight days, and at least 2 years of history.',
      effect: 'Band and DCP demand profile verdicts are shown normally.'
    },
    stl52: {
      rank: 2, short: 'W52', label: 'weekly STL (52 weeks)', level: 'ok',
      what: 'Estimates a weekday factor for each flight day, removes it, then separates trend and yearly seasonality on weekly levels.',
      when: 'Sparse or changing flight days with at least 105 weeks of history: 90+ observed weeks and 8+ observed weeks in every 13-week quarter of the last two years.',
      effect: 'Band and DCP demand profile verdicts are shown normally.'
    },
    yoy_one_cycle: {
      rank: 3, short: '1Y', label: 'one-year seasonality', level: 'caution',
      what: 'Copies the seasonal shape of the last 52 weeks, with recent year-on-year growth removed. A one-off event in that year becomes "seasonality".',
      when: '65 to 104 weeks of history with at least 90% of the weeks observed.',
      effect: 'The band is rough (one year of history). DCP demand profile verdicts are marked "Indicative".'
    },
    borrowed: {
      rank: 4, short: 'B', label: 'borrowed seasonality', level: 'caution',
      what: 'Applies the seasonal shape of a longer series from the same DCP. Level and weekday effects stay the series\' own.',
      when: 'Too little history for the methods above, and a donor series explains at least 25% of the variation with a scale between 0.5 and 1.5.',
      effect: 'DCP demand profile verdicts are marked "Indicative". The donor is named in the status strip.'
    },
    none: {
      rank: 5, short: '—', label: 'no seasonality separated', level: 'bad',
      what: 'Separates nothing. The trend is a 13-week average and still follows the seasons, so the expected value is wrong in peaks and valleys.',
      when: 'A gap longer than 2 weeks, or too little history and no usable donor.',
      effect: 'The band is hidden and DCP demand profile verdicts are not shown.'
    },
    error: { rank: null, short: 'ERR', label: 'error', level: 'bad' }
  };
  const METHOD_ORDER = ['daily_stl', 'stl52', 'yoy_one_cycle', 'borrowed', 'none'];
  // Worst first, for sorting
  const LEVEL_ORDER = { bad: 0, unknown: 1, caution: 2, ok: 3 };
  const LEVEL_LABEL = { ok: 'Reliable', caution: 'Caution', bad: 'Unreliable', unknown: 'Quality unknown' };

  // Turns backend error strings into something a user can act on.
  function friendlyError(msg) {
    const m = String(msg || '');
    let r;
    if ((r = m.match(/Need at least (\d+) historical points for DCP (\d+); got (\d+)/))) {
      return `Not enough history: ${r[3]} observations (needs ${r[1]}).`;
    }
    if (/valid positive observations/i.test(m)) return 'Not enough valid observations after excluding zero/invalid values.';
    if (/ZERO_POLICY/.test(m)) return 'The series contains zero values and the backend is set to reject them.';
    if (/No positive observations|No finite positive/i.test(m)) return 'No valid positive observations.';
    if (/gaps longer than/i.test(m)) return 'The data has gaps longer than the backend can bridge.';
    return m.replace(/^\w*Error:\s*/, '');
  }

  // Returns { level: ok|caution|bad|unknown, label, method, reasons[] }.
  // Old results (no quality fields) are never "ok".
  function assessSeries(d, ctx) {
    ctx = ctx || {};
    const reasons = [];
    const add = (sev, text, pinned) => reasons.push({ sev, text, pinned: !!pinned });
    let unknown = false;
    let method = null;

    if (!d) {
      add('bad', 'No result for this series.');
    } else if (d.error) {
      method = 'error';
      add('bad', friendlyError(d.error));
    } else if (d.decomp_method === undefined) {
      unknown = true;
      add('info', 'Quality unknown: the backend did not report decomposition details (older backend version).');
    } else {
      method = d.decomp_method;
      const dc = d.decomposition_checks || {};

      if (method === 'none' || dc.long_gap || d.has_yearly_seasonality === false) {
        add('bad', 'Not enough continuous history to separate seasonality from trend. The trend follows the seasons.' +
          (dc.long_gap ? ' A gap in the data is longer than the backend can bridge.' : ''));
      } else if (method === 'yoy_one_cycle') {
        add('caution', 'Seasonality is copied from a single year. There is no year-to-year spread.');
      } else if (method === 'borrowed') {
        const dn = d.seasonality_donor;
        const share = dn && dn.variance_explained != null ? ` (explains ${(dn.variance_explained * 100).toFixed(0)}% of the variation)` : '';
        add('caution', `Seasonality borrowed from ${friendlySource(dn && dn.source)}${share}.`);
      }

      const rs = d.regime_shift;
      if (rs && rs.detected) {
        const sign = (rs.raw_shift || 0) >= 0 ? '+' : '−';
        add('caution', `Recent level shift (${sign}${((rs.relative_shift || 0) * 100).toFixed(1)}% of trend, confidence ${(rs.confidence || 0).toFixed(2)}) was added to the trend.`);
      }
      if (d.dow_identifiable === false) {
        add('caution', 'Weekday schedules never overlap, so weekday effects are not comparable across schedules.');
      }
      if (dc.median_polish_converged === false) {
        add('caution', 'The weekday adjustment did not converge.');
      }

      const dq = d.data_quality;
      if (dq && dq.excluded_count > 0) {
        const share = dq.excluded_count / Math.max(dq.input_rows || 1, 1);
        add(share >= EXCLUDED_CAUTION_SHARE ? 'caution' : 'info',
          `${dq.excluded_count} of ${dq.input_rows} observations excluded (zero or invalid values).`);
      }
      if (dq && dq.clipped_count > 0 && (dq.used_rows || 0) > 0) {
        const share = dq.clipped_count / dq.used_rows;
        if (share >= CLIPPED_CAUTION_SHARE) {
          add('caution', `${dq.clipped_count} of ${dq.used_rows} observations were clipped for fitting (charts show unclipped values).`);
        }
      }
      if (d.schedule_stable === false) {
        add('info', 'Flight days changed over time (weekday schedule is not stable).');
      }
    }

    const order = { bad: 0, caution: 1, info: 2 };
    reasons.sort((a, b) => ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || (order[a.sev] - order[b.sev]));

    let level = 'ok';
    if (reasons.some(r => r.sev === 'bad')) level = 'bad';
    else if (unknown) level = 'unknown';
    else if (reasons.some(r => r.sev === 'caution')) level = 'caution';
    return { level, label: LEVEL_LABEL[level], method, rank: METHODS[method]?.rank ?? null, reasons };
  }

  function levelCounts(assessments) {
    const c = { ok: 0, caution: 0, bad: 0, unknown: 0 };
    assessments.forEach(a => { if (a) c[a.level]++; });
    return c;
  }

  // How many series of a store use each method (plus error / unknown)
  function methodCounts(store) {
    const c = { daily_stl: 0, stl52: 0, yoy_one_cycle: 0, borrowed: 0, none: 0, error: 0, unknown: 0, total: 0 };
    Object.keys(store || {}).forEach(k => {
      const d = store[k];
      const m = !d || d.error ? 'error' : (d.decomp_method === undefined ? 'unknown' : d.decomp_method);
      c[m in c ? m : 'unknown']++;
      c.total++;
    });
    return c;
  }

  function countsText(c) {
    const parts = [`${c.ok} reliable`, `${c.caution} caution`, `${c.bad} unreliable`];
    if (c.unknown) parts.push(`${c.unknown} unknown`);
    return parts.join(' · ');
  }

  // ── Booking-curve helpers ────────────────────────────────────────────────
  function isoWeekYear(dateStr) {
    const d = new Date(String(dateStr).slice(0, 10) + 'T00:00:00Z');
    const day = (d.getUTCDay() + 6) % 7;            // Mon = 0
    d.setUTCDate(d.getUTCDate() - day + 3);          // Thursday of this ISO week
    const year = d.getUTCFullYear();
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const week = 1 + Math.round(
      ((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7
    );
    return { year, week };
  }

  // ── Holidays: PT, BR, US, ES, UK, FR ─────────────────────────────────────
  // Used to compare like with like across years: a forecast day/week near a holiday is matched with the same
  // holiday in past years (same offset from it) instead of the same ISO week / nearest weekday.
  //   d = [days before, days after] of influence (day matching) · w = [first, last] week offset vs the holiday's
  //   week (week matching; null = fixed-date holiday, its ISO week barely moves so weeks are not re-keyed).
  const HOL_COUNTRIES = ['PT', 'BR', 'US', 'ES', 'UK', 'FR'];
  const HDAY = 86400000;
  function easterUTC(y) {                                        // Gregorian computus (Meeus/Jones/Butcher)
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return Date.UTC(y, mo - 1, da);
  }
  const nthDow = (y, mon, dow, n) => {                           // dow Mon = 0 · n > 0: n-th · n = −1: last
    if (n > 0) { const f = Date.UTC(y, mon, 1); return f + (((dow - (new Date(f).getUTCDay() + 6) % 7) + 7) % 7 + 7 * (n - 1)) * HDAY; }
    const l = Date.UTC(y, mon + 1, 0); return l - ((((new Date(l).getUTCDay() + 6) % 7) - dow + 7) % 7) * HDAY;
  };
  const fixedDay = (mon, day) => y => Date.UTC(y, mon, day);
  const ALL6 = HOL_COUNTRIES;
  const HOLIDAY_DEFS = [
    // moving (week re-keying + day matching); order = priority when two overlap
    { id: 'easter',      name: 'Easter',             c: ALL6,                 at: y => easterUTC(y),            d: [9, 8], w: [-1, 1] },
    { id: 'carnival',    name: 'Carnival',           c: ['PT', 'BR'],         at: y => easterUTC(y) - 47 * HDAY, d: [4, 1], w: [0, 0] },
    { id: 'ascension',   name: 'Ascension',          c: ['FR'],               at: y => easterUTC(y) + 39 * HDAY, d: [1, 3], w: [0, 0] },
    { id: 'whit',        name: 'Whit Monday',        c: ['FR'],               at: y => easterUTC(y) + 50 * HDAY, d: [3, 1], w: [-1, 0] },
    { id: 'corpus',      name: 'Corpus Christi',     c: ['PT', 'BR'],         at: y => easterUTC(y) + 60 * HDAY, d: [1, 3], w: [0, 0] },
    { id: 'mlk',         name: 'MLK Day',            c: ['US'],               at: y => nthDow(y, 0, 0, 3),       d: [3, 0], w: [-1, 0] },
    { id: 'presidents',  name: "Presidents' Day",    c: ['US'],               at: y => nthDow(y, 1, 0, 3),       d: [3, 0], w: [-1, 0] },
    { id: 'ukEarlyMay',  name: 'Early May bank hol.', c: ['UK'],              at: y => nthDow(y, 4, 0, 1),       d: [3, 0], w: [-1, 0] },
    { id: 'lateMayMon',  name: 'Memorial / Spring bank hol.', c: ['US', 'UK'], at: y => nthDow(y, 4, 0, -1),     d: [3, 0], w: [-1, 0] },
    { id: 'ukSummer',    name: 'Summer bank hol.',   c: ['UK'],               at: y => nthDow(y, 7, 0, -1),      d: [3, 0], w: [-1, 0] },
    { id: 'labor',       name: 'Labor Day',          c: ['US'],               at: y => nthDow(y, 8, 0, 1),       d: [3, 0], w: [-1, 0] },
    { id: 'thanksgiving', name: 'Thanksgiving',      c: ['US'],               at: y => nthDow(y, 10, 3, 4),      d: [2, 4], w: [0, 0] },
    // fixed date (day matching only: the same date, whatever the weekday)
    { id: 'newYear',     name: 'New Year',           c: ALL6,                 at: fixedDay(0, 1),   d: [1, 0], w: null },
    { id: 'epiphany',    name: 'Epiphany',           c: ['ES'],               at: fixedDay(0, 6),   d: [0, 0], w: null },
    { id: 'tiradentes',  name: 'Tiradentes',         c: ['BR'],               at: fixedDay(3, 21),  d: [0, 0], w: null },
    { id: 'freedomPT',   name: 'Freedom Day',        c: ['PT'],               at: fixedDay(3, 25),  d: [0, 0], w: null },
    { id: 'mayDay',      name: 'Labour Day (1 May)', c: ['PT', 'BR', 'ES', 'FR'], at: fixedDay(4, 1), d: [0, 0], w: null },
    { id: 'veFR',        name: 'Victory Day',        c: ['FR'],               at: fixedDay(4, 8),   d: [0, 0], w: null },
    { id: 'portugalDay', name: 'Portugal Day',       c: ['PT'],               at: fixedDay(5, 10),  d: [0, 0], w: null },
    { id: 'july4',       name: 'Independence Day',   c: ['US'],               at: fixedDay(6, 4),   d: [0, 0], w: null },
    { id: 'bastille',    name: 'Bastille Day',       c: ['FR'],               at: fixedDay(6, 14),  d: [0, 0], w: null },
    { id: 'assumption',  name: 'Assumption',         c: ['PT', 'ES', 'FR'],   at: fixedDay(7, 15),  d: [0, 0], w: null },
    { id: 'brIndep',     name: 'Independence Day (BR)', c: ['BR'],            at: fixedDay(8, 7),   d: [0, 0], w: null },
    { id: 'republicPT',  name: 'Republic Day',       c: ['PT'],               at: fixedDay(9, 5),   d: [0, 0], w: null },
    { id: 'oct12',       name: 'Hispanic Day / Aparecida', c: ['ES', 'BR'],   at: fixedDay(9, 12),  d: [0, 0], w: null },
    { id: 'allSaints',   name: 'All Saints',         c: ['PT', 'ES', 'FR'],   at: fixedDay(10, 1),  d: [0, 0], w: null },
    { id: 'allSouls',    name: 'All Souls',          c: ['BR'],               at: fixedDay(10, 2),  d: [0, 0], w: null },
    { id: 'nov11',       name: 'Armistice / Veterans Day', c: ['FR', 'US'],   at: fixedDay(10, 11), d: [0, 0], w: null },
    { id: 'brRepublic',  name: 'Republic Day (BR)',  c: ['BR'],               at: fixedDay(10, 15), d: [0, 0], w: null },
    { id: 'blackConsc',  name: 'Black Consciousness', c: ['BR'],              at: fixedDay(10, 20), d: [0, 0], w: null },
    { id: 'restorPT',    name: 'Restoration of Independence', c: ['PT'],      at: fixedDay(11, 1),  d: [0, 0], w: null },
    { id: 'constES',     name: 'Constitution Day',   c: ['ES'],               at: fixedDay(11, 6),  d: [0, 0], w: null },
    { id: 'immaculate',  name: 'Immaculate Conception', c: ['PT', 'ES'],      at: fixedDay(11, 8),  d: [0, 0], w: null },
    { id: 'christmas',   name: 'Christmas',          c: ALL6,                 at: fixedDay(11, 25), d: [1, 1], w: null },
    { id: 'boxing',      name: 'Boxing Day',         c: ['UK'],               at: fixedDay(11, 26), d: [0, 0], w: null },
  ];
  // Holiday calendar = the POS of the loaded data (one POS is required). POS codes outside the six → no holidays.
  const POS_ALIAS = { GB: 'UK' };
  const posHolCountry = pos => {
    const c = String(pos ?? '').trim().toUpperCase();
    const k = POS_ALIAS[c] || c;
    return HOL_COUNTRIES.includes(k) ? k : null;
  };
  let holCountries = new Set();
  const holMemo = new Map();
  function setHolCountries(list) {
    holCountries = new Set(list);
    holMemo.clear();
  }
  const holSig = () => HOL_COUNTRIES.filter(c => holCountries.has(c)).join(',');
  function holidaysInYear(y) {
    const k = `y|${y}|${holSig()}`;
    if (holMemo.has(k)) return holMemo.get(k);
    const out = HOLIDAY_DEFS.filter(h => h.c.some(c => holCountries.has(c)))
      .map(h => ({ id: h.id, name: h.name, t: h.at(y), d: h.d, w: h.w, y, cs: h.c.filter(c => holCountries.has(c)) }));
    holMemo.set(k, out);
    return out;
  }
  // Day matching: t (UTC midnight) near a holiday → the same offset from that holiday `back` years earlier; else null
  function holAlignDay(t, back) {
    const k = `d|${t}|${back}|${holSig()}`;
    if (holMemo.has(k)) return holMemo.get(k);
    const y = new Date(t).getUTCFullYear();
    let best = null;
    [y - 1, y, y + 1].forEach(yy => holidaysInYear(yy).forEach(h => {
      const off = Math.round((t - h.t) / HDAY);
      if (off < -h.d[0] || off > h.d[1]) return;
      const score = Math.abs(off) + (h.w ? 0 : 0.5);                // nearest wins; moving beats fixed on ties
      if (!best || score < best.score) best = { h, off, score };
    }));
    let out = null;
    if (best) {
      const past = holidaysInYear(best.h.y - back).find(x => x.id === best.h.id);
      if (past) out = { t: past.t + best.off * HDAY, name: best.h.name, off: best.off };
    }
    holMemo.set(k, out);
    return out;
  }
  // Week matching: Monday of a week near a moving holiday → key like 'easter-1'; else null (use the ISO week)
  function holWeekKey(monday) {
    const k = `w|${monday}|${holSig()}`;
    if (holMemo.has(k)) return holMemo.get(k);
    const y = new Date(monday).getUTCFullYear();
    let out = null;
    for (const yy of [y, y - 1, y + 1]) {
      for (const h of holidaysInYear(yy)) {
        if (!h.w) continue;
        const hMon = h.t - ((new Date(h.t).getUTCDay() + 6) % 7) * HDAY;
        const off = Math.round((monday - hMon) / (7 * HDAY));
        if (off >= h.w[0] && off <= h.w[1]) { out = { key: `${h.id}${off >= 0 ? '+' : ''}${off}`, name: h.name, off }; break; }
      }
      if (out) break;
    }
    holMemo.set(k, out);
    return out;
  }
  const EASTER_WEEKS = { '-1': 'Week before Holy Week', '0': 'Holy Week', '1': 'Easter week' };
  const holWeekLabel = hk => !hk ? '' : hk.key.startsWith('easter') ? EASTER_WEEKS[String(hk.off)]
    : `${hk.name}${hk.off ? ` ${hk.off > 0 ? '+' : '−'}${Math.abs(hk.off)}w` : ''}`;

  // Groups every series of one (type, departure time) by DCP and ISO year-week.
  function buildCurveIndex(store, dep, dcps) {
    const byDcp = {};
    const forecastWeeks = new Map();

    for (const dcp of dcps) {
      const d = store[`dcp${dcp}_${dep}`];
      const groups = new Map();
      byDcp[dcp] = { groups };
      if (!d || d.error) continue;

      const add = (dates, values, field) => {
        if (!dates || !values) return;
        for (let i = 0; i < dates.length; i++) {
          const v = values[i];
          if (v == null || !Number.isFinite(v)) continue;
          const ds = String(dates[i]).slice(0, 10);
          const { year, week } = isoWeekYear(ds);
          const k = `${year}-${week}`;
          let g = groups.get(k);
          if (!g) { g = { year, week, act: [], sys: [], inf: [] }; groups.set(k, g); }
          g[field].push(v);

          if (field !== 'act') {
            let fw = forecastWeeks.get(k);
            if (!fw) {
              fw = { key: k, year, week, minDate: ds, maxDate: ds, influenced: false };
              forecastWeeks.set(k, fw);
            }
            if (ds < fw.minDate) fw.minDate = ds;
            if (ds > fw.maxDate) fw.maxDate = ds;
          }
        }
      };

      add(d.historical?.dates, d.historical?.actual, 'act');
      add(d.system_forecast?.dates, d.system_forecast?.values, 'sys');
      add(d.influenced_forecast?.dates, d.influenced_forecast?.values, 'inf');
    }

    for (const fw of forecastWeeks.values()) {
      fw.influenced = dcps.some(dcp => {
        const g = byDcp[dcp].groups.get(fw.key);
        if (!g || !g.sys.length || !g.inf.length) return false;
        const s = arrMean(g.sys), i = arrMean(g.inf);
        return s !== 0 && Math.abs(i - s) / Math.abs(s) > 0.01;
      });
    }

    const weeks = [...forecastWeeks.values()]
      .sort((a, b) => (a.minDate < b.minDate ? -1 : a.minDate > b.minDate ? 1 : 0));
    return { byDcp, weeks };
  }

  // One DCP row for the selected week: this year vs the same ISO week in previous years.
  function curveRow(index, dcp, fw) {
    const groups = index.byDcp[dcp]?.groups || new Map();
    const cur = groups.get(fw.key);

    const hist = [];
    for (const g of groups.values()) {
      if (g.week === fw.week && g.year < fw.year && g.act.length) {
        hist.push({ year: g.year, value: arrMean(g.act) });
      }
    }
    const vals = hist.map(h => h.value);

    return {
      dcp,
      act: cur?.act.length ? arrMean(cur.act) : null,
      sys: cur?.sys.length ? arrMean(cur.sys) : null,
      inf: cur?.inf.length ? arrMean(cur.inf) : null,
      nYears: vals.length,
      histMedian: vals.length ? arrMedian(vals) : null,
      histMin: vals.length >= 2 ? Math.min(...vals) : null,
      histMax: vals.length >= 2 ? Math.max(...vals) : null,
      lastYear: hist.find(h => h.year === fw.year - 1)?.value ?? null,
    };
  }

  // Base assessment of a DCP row, then downgraded by the quality of its series:
  //   Unreliable → not assessed, Caution/Unknown → "Indicative · …".
  function curveFlag(r) {
    const q = r.assess;
    let base;
    if (r.inf == null) {
      base = r.act != null ? { text: 'Realized', cls: 'muted' } : { text: '—', cls: 'muted' };
      return base;
    }
    if (q && q.level === 'bad') {
      return { text: 'Not assessed (unreliable series)', cls: 'muted' };
    }
    if (r.nYears < 2) {
      return { text: r.nYears ? '1 year of history' : 'No history', cls: 'muted' };
    }
    const out = v => v != null && (v > r.histMax || v < r.histMin);
    const infOut = out(r.inf), sysOut = out(r.sys);
    if (infOut && !sysOut)      base = { text: 'Influence moves outside range', cls: 'high' };
    else if (infOut && sysOut)  base = { text: 'Both outside range', cls: 'warn' };
    else if (!infOut && sysOut) base = { text: 'Influence brings back into range', cls: 'ok' };
    else                        base = { text: 'Within range', cls: 'ok' };

    if (q && (q.level === 'caution' || q.level === 'unknown')) {
      return { text: `Indicative · ${base.text}`, cls: base.cls, indicative: true };
    }
    return base;
  }

  // Shades the window where a regime-shift correction was applied to the trend.
  const regimeShadePlugin = {
    id: 'regimeShade',
    beforeDatasetsDraw(chart) {
      const w = chart.options?.plugins?.regimeShade?.window;
      if (!w || !chart.scales?.x || !chart.chartArea) return;
      const area = chart.chartArea;
      const x0 = Math.max(chart.scales.x.getPixelForValue(w.from), area.left);
      const x1 = Math.min(chart.scales.x.getPixelForValue(w.to), area.right);
      if (!(x1 > x0)) return;
      const ctx = chart.ctx;
      ctx.save();
      ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
      ctx.fillRect(x0, area.top, x1 - x0, area.bottom - area.top);
      ctx.restore();
    }
  };

 const LABEL_FONT = () => `${Chart.defaults.font.size - 1}px ${Chart.defaults.font.family}`;

// Grey band between two pixel x positions, label centred at the top
function drawBand(chart, x0, x1, label) {
  const area = chart.chartArea;
  x0 = Math.max(x0, area.left);
  x1 = Math.min(x1, area.right);
  if (!(x1 > x0)) return;
  const ctx = chart.ctx;
  ctx.save();
  ctx.fillStyle = 'rgba(100, 116, 139, 0.03)';
  ctx.fillRect(x0, area.top, x1 - x0, area.bottom - area.top);
  if (label) {
    ctx.fillStyle = '#475569';
    ctx.font = LABEL_FONT();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, (x0 + x1) / 2, area.top + 2);
  }
  ctx.restore();
}

// Time Series (time axis): one band from date to date
const dcpRangePlugin = {
  id: 'dcpRange',
  beforeDatasetsDraw(chart) {
    const w = chart.options?.plugins?.dcpRange?.window;
    const xs = chart.scales?.x;
    if (!w || !xs || !chart.chartArea) return;
    drawBand(chart, xs.getPixelForValue(w.from), xs.getPixelForValue(w.to), w.label);
  }
};

// Weekly Seasonality (category axis, index 0 = ISO week 1): one or two bands
const dcpWeeksPlugin = {
  id: 'dcpWeeks',
  beforeDatasetsDraw(chart) {
    const segs = chart.options?.plugins?.dcpWeeks?.segments;
    const xs = chart.scales?.x;
    if (!segs || !segs.length || !xs || !chart.chartArea) return;
    const half = (xs.getPixelForValue(1) - xs.getPixelForValue(0)) / 2;
    segs.forEach(s => drawBand(chart,
      xs.getPixelForValue(s.fromWeek - 1) - half,
      xs.getPixelForValue(s.toWeek - 1) + half,
      'Active Range'));
  }
};

// Solid vertical line at today, labelled "Today"
const todayLinePlugin = {
  id: 'todayLine',
  afterDatasetsDraw(chart) {
    const t = chart.options?.plugins?.todayLine?.x;
    const xs = chart.scales?.x, area = chart.chartArea;
    if (t == null || !xs || !area || t < xs.min || t > xs.max) return;
    const x = Math.round(xs.getPixelForValue(t)) + 0.5;
    const ctx = chart.ctx;
    ctx.save();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, area.top);
    ctx.lineTo(x, area.bottom);
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.font = LABEL_FONT();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('Today', x + 4, area.top + 2);
    ctx.restore();
  }
};


// Hover: mark the hovered day and its homologous days (nearest same weekday, every year in the data)
const homologHoverPlugin = {
  id: 'homologHover',
  afterEvent(chart, args) {
    const cfg = chart.options?.plugins?.homologHover;
    if (!cfg || !cfg.allDates?.length) return;
    const e = args.event, a = chart.chartArea;
    let marks = null;
    if (e.type !== 'mouseout' && a && e.x >= a.left && e.x <= a.right && e.y >= a.top && e.y <= a.bottom) {
      const t = chart.scales.x.getValueForPixel(e.x);
      if (Number.isFinite(t)) {
        let best = cfg.allDates[0];
        for (const x of cfg.allDates) if (Math.abs(x - t) < Math.abs(best - t)) best = x;
        const day = cfg.msToDay.get(best) || normDate(new Date(best).toISOString());
        if (day) {
          const y0 = +day.slice(0, 4);
          marks = [];
          for (let y = cfg.minYear; y <= cfg.maxYear; y++) {
            const h = y === y0 ? day : homologousCalendarDate(day, y - y0);
            const ms = cfg.dayToMs.get(h) ?? Date.parse(h + 'T00:00:00Z');
            marks.push({ date: h, ms, self: y === y0 });
          }
        }
      }
    }
    const key = marks ? marks.map(m => m.date).join() : '';
    if (key !== chart.$homKey) { chart.$homKey = key; chart.$homMarks = marks; args.changed = true; }
  },
  afterDatasetsDraw(chart) {
    const marks = chart.$homMarks, xs = chart.scales?.x, a = chart.chartArea;
    if (!marks || !xs || !a) return;
    // x → index per dataset, built once per chart
    if (!chart.$homIdx) chart.$homIdx = chart.data.datasets.map(d => new Map((d.data || []).map((p, j) => [p.x, j])));
    const ctx = chart.ctx;
    ctx.save();
    for (const m of marks) {
      if (!(m.ms >= xs.min && m.ms <= xs.max)) continue;
      const x = Math.round(xs.getPixelForValue(m.ms)) + 0.5;
      const col = m.self ? '51, 65, 85' : '26, 115, 232';
      // dashed guide line
      ctx.strokeStyle = `rgba(${col}, 0.45)`;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x, a.top); ctx.lineTo(x, a.bottom); ctx.stroke();
      ctx.setLineDash([]);
      // a dot on every visible series at that date
      chart.data.datasets.forEach((d, i) => {
        if (!chart.isDatasetVisible(i)) return;
        const j = chart.$homIdx[i].get(m.ms);
        if (j === undefined || d.data[j]?.y == null) return;
        const el = chart.getDatasetMeta(i).data[j];
        if (!el || !Number.isFinite(el.y) || el.y < a.top || el.y > a.bottom) return;
        const c = typeof d.borderColor === 'string' ? d.borderColor : `rgb(${col})`;
        ctx.fillStyle = c.replace(/rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)/, 'rgb($1,$2,$3)');
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(el.x, el.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      // bullet on the x axis + date label
      ctx.fillStyle = `rgb(${col})`;
      ctx.beginPath(); ctx.arc(x, a.bottom, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = LABEL_FONT();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const dt = new Date(m.date + 'T00:00:00Z');
      ctx.fillText(`${weekdayOf(m.date)} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]} ${String(dt.getUTCFullYear()).slice(2)}`, x, a.bottom - 7);
    }
    ctx.restore();
  }
};


// 0-based column index (ISO week − 1) where each month starts, for one ISO year.
// A week belongs to the month its Thursday falls in (ISO convention).
function monthStartWeeks(isoYear) {
  const out = [];
  for (let m = 0; m < 12; m++) {
    const d = new Date(Date.UTC(isoYear, m, 1));
    d.setUTCDate(1 + ((4 - d.getUTCDay() + 7) % 7));            // first Thursday of the month
    out.push(isoWeekYear(d.toISOString().slice(0, 10)).week - 1);
  }
  return out;
}

    // Month starts for the current ISO year (computed once per year, not on every redraw)
    let monthStartsCache = { year: null, starts: null };
    function currentMonthStarts() {
      const year = isoWeekYear(new Date().toISOString().slice(0, 10)).year;
      if (monthStartsCache.year !== year) monthStartsCache = { year, starts: monthStartWeeks(year) };
      return monthStartsCache.starts;
    }

    // Bottom of the Weekly Seasonality chart: ISO week numbers, then month brackets
    const MONTH_GAP  = 6;     // px left empty at each end of a month line
    const WEEK_ROW_H = 18;    // height of the week-number row
    const seasAxisPlugin = {
      id: 'seasAxis',
      afterDraw(chart) {
        const xs = chart.scales?.x;
        if (!xs) return;
        const n = chart.data.labels.length;                      // 53 columns
        const step = xs.getPixelForValue(1) - xs.getPixelForValue(0);
        const half = step / 2;
        const ctx = chart.ctx;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';

        // Row 1: week numbers (every 2nd if the chart is narrow)
        const every = step < 14 ? 2 : 1;
        ctx.fillStyle = '#94a3b8';
        ctx.font = `${Chart.defaults.font.size - 2}px ${Chart.defaults.font.family}`;
        for (let i = 0; i < n; i += every) {
          ctx.fillText(String(chart.data.labels[i]), xs.getPixelForValue(i), xs.top + 8);
        }

        // Row 2: one line per month, name centred below it
        const starts = currentMonthStarts();
        const y = xs.top + WEEK_ROW_H + 4;
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 0.5;
        ctx.fillStyle = '#64748b';
        ctx.font = `${Chart.defaults.font.size}px ${Chart.defaults.font.family}`;
        starts.forEach((start, k) => {
          const end = k < 11 ? starts[k + 1] - 1 : n - 1;        // December runs to the last column
          const x0 = xs.getPixelForValue(start) - half + MONTH_GAP;
          const x1 = xs.getPixelForValue(end) + half - MONTH_GAP;
          if (!(x1 > x0)) return;
          ctx.beginPath();
          ctx.moveTo(x0, y);
          ctx.lineTo(x1, y);
          ctx.stroke();
          ctx.fillText(MONTHS[k], (x0 + x1) / 2, y + 3);
        });
        ctx.restore();
      }
    
};

  // ═══════════════════════════════════════════════════════════════════════
  // MODAL RENDERER
  // ═══════════════════════════════════════════════════════════════════════

  window.showStlModal = function(analysisJson, opts) {
    opts = opts || {};

    // ── Support combined format {alpha, lambda, meta, errors} and legacy single format ──
    let byDcpAlpha, byDcpLambda, hasBothTypes;
    let errors = {};
    let results = [];
    if (analysisJson && (analysisJson.alpha !== undefined || analysisJson.lambda !== undefined)) {
      byDcpAlpha   = analysisJson.alpha?.by_dcp || {};
      byDcpLambda  = analysisJson.lambda?.by_dcp || {};
      hasBothTypes = true;
      errors       = analysisJson.errors || {};
      results      = [analysisJson.alpha, analysisJson.lambda].filter(Boolean);
    } else {
      byDcpLambda  = analysisJson?.by_dcp || {};
      byDcpAlpha   = {};
      hasBothTypes = false;
      results      = analysisJson ? [analysisJson] : [];
    }
    const meta = analysisJson?.meta || null;
    // Holidays follow the POS of this data set
    const holPos = String(meta?.filters?.POS ?? '').split(',').map(x => x.trim()).filter(Boolean);
    const holCountry = holPos.length === 1 ? posHolCountry(holPos[0]) : null;
    setHolCountries(holCountry ? [holCountry] : []);

    const keys = [...new Set([...Object.keys(byDcpAlpha), ...Object.keys(byDcpLambda)])];
    if (!keys.length) {
      alert('No DCP data found in analysis result.');
      return;
    }

    const parsed = keys.map(k => {
      const m = k.match(/^dcp(\d+)_(.+)$/);
      return m ? { key: k, dcp: parseInt(m[1]), dep: m[2] } : null;
    }).filter(Boolean);

    const allDcps = [...new Set(parsed.map(m => m.dcp))].sort((a, b) => a - b);
    const allDeps = [...new Set(parsed.map(m => m.dep))].sort();

    // ─── Styles ──────────────────────────────────────────────────────────────
    const styleId = 'rm-stl-modal-styles';
    if (!document.getElementById(styleId)) {
      const css = document.createElement('style');
      css.id = styleId;
      css.textContent = `
        .stl-modal-overlay {
          position: fixed; inset: 0; z-index: 99999;
          background: transparent; pointer-events: none;
          display: flex; align-items: center; justify-content: center;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        }
        .stl-modal {
          background: #fff; border-radius: 2px;
          width: 95vw; height: 96vh; max-width: 1600px;
          display: flex; flex-direction: column;
          box-shadow: 0 20px 60px rgba(0,0,0,0.35);
          overflow: hidden; position: relative; pointer-events: auto;
        }
        .stl-modal__header {
          padding: 8px 20px; border-bottom: 1px solid #e2e8f0;
          display: flex; align-items: center; justify-content: space-between;
          background: #f8fafc;
        }
        .stl-modal__title { font-size: 16px; font-weight: 600; color: #1e293b; margin: 0; }
        .stl-modal__close {
          background: #e2e8f0; border: none; border-radius: 6px;
          width: 32px; height: 32px; font-size: 18px; cursor: pointer;
          color: #475569; line-height: 1; transition: background .15s;
        }
        .stl-modal__close:hover { background: #cbd5e1; color: #0f172a; }
        .stl-modal__tabs {
          display: flex; gap: 0; border-bottom: 1px solid #e2e8f0;
          background: #fff;
        }
        .stl-tab {
          padding: 10px 20px; font-size: 13px; font-weight: 500;
          color: #64748b; cursor: pointer; border-bottom: 2px solid transparent;
          transition: all .15s; background: none; border: none;
        }
        .stl-tab:hover { color: #334155; background: #f8fafc; }
        .stl-tab.active {
          color: #1a73e8; border-bottom-color: #1a73e8; background: #fff;
        }
        .stl-modal__controls {
          padding: 12px 20px; border-bottom: 1px solid #e2e8f0;
          display: flex; gap: 16px; align-items: center; flex-wrap: wrap;
          background: #fff;
        }
        .stl-control { display: flex; flex-direction: column; gap: 4px; }
        .stl-control label, .stl-q-tools label, .stl-ts-dow label, .stl-seas-scale label, .stl-wc-drawctl__cap {
          font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.4px;
        }
        .stl-control select, .stl-control button {
          padding: 6px 10px; border-radius: 4px; border: 1px solid #cbd5e1;
          font-size: 13px; background: #fff; color: #334155; min-width: 120px;
        }
        .stl-toggle-group { display: flex; gap: 0; }
        .stl-toggle-group button {
          border-radius: 0; min-width: 80px; cursor: pointer; border-color: #cbd5e1;
          background: #f1f5f9; font-weight: 500;
        }
        .stl-toggle-group button:first-child { border-radius: 4px 0 0 4px; border-right: none; }
        .stl-toggle-group button:last-child { border-radius: 0 4px 4px 0; }
        .stl-toggle-group button.active { background: #1a73e8; color: #fff; border-color: #1a73e8; }
        .stl-modal__body {
          flex: 1; min-height: 0; overflow-y: auto; padding: 12px 20px;
          display: flex; flex-direction: column; gap: 12px;
        }
        .stl-tab-panel { display: none; }
        .stl-tab-panel.active { display: flex; flex-direction: column; gap: 20px; }
        .stl-chart-box {
          background: #fff; border: 1px solid #e2e8f0; border-radius: 4px;
          padding: 12px; position: relative;
        }
        .stl-chart-box__title {
          font-size: 13px; font-weight: 600; color: #334155;
          margin-bottom: 8px; display: flex; align-items: center; gap: 8px;
        }
        .stl-chart-box__title span { color: #94a3b8; font-weight: 400; }
        .stl-chart-wrap { position: relative; height: 340px; width: 100%; }

        /* Expand mode: one small chart per departure time / DCP, scrolled inside each box */
        .stl-tab-panel[data-panel="time-series"] .stl-chart-box.stl-expanded { min-height: 420px; }
        .stl-multi { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding-right: 4px; }
        .stl-multi__item { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; background: #fff; }
        .stl-multi__head { font-size: 12px; font-weight: 600; color: #334155; margin-bottom: 4px;
          display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .stl-multi__head > span:not(.stl-ts-inf) { color: #94a3b8; font-weight: 400; }
        .stl-tab-panel[data-panel="time-series"] .stl-multi .stl-chart-wrap { flex: none; height: 260px; }
        .stl-multi .stl-note { margin-top: 4px; }

        /* Time-series tab: the two charts share the available modal height */
        .stl-tab-panel[data-panel="time-series"].active {
          flex: 1 1 auto;
          min-height: 0;
        }
        .stl-tab-panel[data-panel="time-series"] .stl-chart-box {
          flex: 1 1 0;
          min-height: 260px;
          display: flex;
          flex-direction: column;
        }
        .stl-tab-panel[data-panel="time-series"] .stl-chart-wrap {
          flex: 1 1 auto;
          height: auto;
          min-height: 0;
        }

        .stl-empty-state {
          display: flex; align-items: center; justify-content: center;
          height: 200px; color: #94a3b8; font-size: 13px; text-align: center; padding: 0 16px;
        }
        .heatmap-grid {
          display: grid;
          gap: 2px;
          font-size: 11px;
          font-family: monospace;
        }
        .heatmap-cell {
          padding: 4px 6px;
          text-align: center;
          border-radius: 3px;
          min-width: 50px;
          cursor: default;
          transition: transform .1s;
        }
        .heatmap-cell:hover {
          transform: scale(1.15);
          z-index: 10;
          box-shadow: 0 2px 8px rgba(0,0,0,0.2);
        }
        .heatmap-row-label {
          padding: 4px 8px;
          font-weight: 600;
          color: #475569;
          text-align: right;
        }
        .heatmap-col-label {
          padding: 2px 4px;
          font-size: 10px;
          color: #64748b;
          text-align: center;
        }
        .heatmap-legend {
          display: flex; align-items: center; gap: 8px; margin-top: 12px;
          font-size: 12px; color: #64748b;
        }
        .heatmap-legend-bar {
          width: 200px; height: 12px; border-radius: 6px;
          background: linear-gradient(to right, #1a73e8, #e2e8f0, #ea4335);
        }
        .quadrant-svg { width: 100%; height: 100%; }
        .quadrant-point { cursor: pointer; transition: r .15s; }
        .quadrant-point:hover { r: 8; }
        .quadrant-label { font-size: 11px; fill: #64748b; }
        .quadrant-axis { stroke: #cbd5e1; stroke-width: 1; }
        .quadrant-median { stroke: #94a3b8; stroke-width: 1; stroke-dasharray: 4,4; }
        .quadrant-quad-label {
          font-size: 13px; font-weight: 600; fill: #e2e8f0;
          text-anchor: middle; dominant-baseline: middle;
        }
        .quadrant-tooltip {
          position: absolute; background: rgba(15,23,42,0.9); color: #fff;
          padding: 8px 12px; border-radius: 6px; font-size: 12px;
          pointer-events: none; z-index: 100; display: none;
          white-space: pre-line; line-height: 1.5;
        }

        /* booking curve */
        .curve-controls { display: flex; gap: 16px; align-items: flex-end; flex-wrap: wrap; margin-bottom: 8px; }
        .curve-controls select { min-width: 260px; }
        .curve-log { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #475569; }
        .curve-table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 12px; }
        .curve-table th, .curve-table td { padding: 5px 8px; border-bottom: 1px solid #f1f5f9; text-align: right; white-space: nowrap; }
        .curve-table th { color: #64748b; font-weight: 600; background: #f8fafc; position: sticky; top: 0; }
        .curve-table td:first-child, .curve-table th:first-child,
        .curve-table td:last-child,  .curve-table th:last-child { text-align: left; }
        .curve-flag { padding: 2px 8px; border-radius: 3px; font-weight: 600; font-size: 11px; }
        .curve-flag.muted { background: #f1f5f9; color: #64748b; }

        /* header bar, status strips, badges */
        .stl-meta {
          padding: 8px 20px; border-bottom: 1px solid #e2e8f0; background: #fff;
          display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center;
          font-size: 12px; color: #334155;
        }
        .stl-chip b {
          color: #64748b; font-weight: 600; margin-right: 5px;
          text-transform: uppercase; font-size: 10px; letter-spacing: 0.4px;
        }
        .stl-chip--warn { color: #92400e; }
        .stl-banner { width: 100%; padding: 6px 10px; border-radius: 6px; font-size: 12px; }
        .stl-status {
          display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px;
          padding: 6px 10px; border-radius: 4px; font-size: 0.8em;
          margin-bottom: 8px; border: 1px solid transparent;
        }
        .stl-status--ok      { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }
        .stl-status--caution { background: #fffbeb; border-color: #fde68a; color: #92400e; }
        .stl-status--bad     { background: #fef2f2; border-color: #fecaca; color: #b3261e; }
        .stl-status--unknown { background: #f1f5f9; border-color: #cbd5e1; color: #475569; }
        .stl-status__method { color: #64748b; }
        .stl-status__reason--info { color: #64748b; }
        .stl-status__more { text-decoration: underline dotted; cursor: help; }
        .stl-badge {
          padding: 2px 8px; border-radius: 3px; font-size: 11px; font-weight: 700; white-space: nowrap;
        }
        .stl-note, .curve-note { font-size: 11px; color: #94a3b8; margin-top: 6px; }

        /* data-quality matrix */
        .stl-q-section { margin-bottom: 18px; }
        .stl-q-title { font-size: 13px; font-weight: 600; color: #334155; margin-bottom: 4px; }
        .stl-q-counts { font-size: 12px; color: #64748b; margin-bottom: 8px; }
        .stl-q-wrap { overflow-x: auto; }
        .stl-q { border-collapse: separate; border-spacing: 3px; font-size: 12px; }
        .stl-q th { color: #64748b; font-weight: 600; padding: 2px 6px; text-align: center; }
        .stl-q td.stl-q-row { text-align: right; font-weight: 600; color: #475569; padding-right: 8px; white-space: nowrap; }
        .stl-qcell {
          min-width: 46px; border: 1px solid transparent; border-radius: 3px; padding: 4px 6px;
          font-size: 11px; font-weight: 700; cursor: pointer; font-family: inherit;
        }
        .stl-qcell:hover { box-shadow: 0 0 0 2px rgba(26,115,232,0.35); }
        .stl-qcell--none    { background: #f8fafc; color: #cbd5e1; cursor: default; }
        .stl-q-legend { font-size: 11px; color: #94a3b8; margin-top: 8px; }
        .stl-q-legend .stl-code { margin: 0 2px; }
        /* extras for the info icons inside toggle buttons (base .stl-info styles are further down) */
        .stl-toggle-group button .stl-info { vertical-align: middle; }
        .stl-info--left .stl-info__pop { right: auto; left: 0; text-align: left; }
          /* ── Week Clusters tab ── */
          .stl-tab-panel[data-panel="week-clusters"] .stl-chart-box { border: 0; padding: 0; }
          #wc-wrap { display: flex; flex-direction: column; gap: 12px; }
          .stl-wc-top { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 7fr); gap: 12px; align-items: stretch; }
          @media (max-width: 1180px) { .stl-wc-top { grid-template-columns: minmax(0, 1fr); } }
          .stl-wc-box { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; display: flex; flex-direction: column; min-width: 0; }
          .stl-wc-box__title { font-size: 13px; font-weight: 600; color: #334155; margin-bottom: 8px; display: flex; align-items: center; gap: 4px; }
          .stl-wc-box__title .stl-info__pop { max-height: 60vh; overflow: auto; width: 360px; }
          .stl-wc-controls { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 20px; }
          .stl-wc-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
          .stl-wc-field__label, .stl-wc-fam__cap { font-size: 11px; font-weight: 600; color: #64748b; text-transform: lowercase; letter-spacing: 0.4px; }
          .stl-wc-field__label { display: flex; align-items: center; }
          .stl-wc-field .stl-info__pop { max-height: 60vh; overflow: auto; width: 340px; }
          .stl-wc-toggle button:not(:last-child) { border-right: none; }
          .stl-wc-toggle button:not(:first-child):not(:last-child) { border-radius: 0; }
          .stl-wc-select { padding: 5px 6px; min-width: 120px; border: 1px solid #cbd5e1; border-radius: 3px; background: #fff; font-size: 12px; color: #334155; }
          .stl-wc-k { display: flex; align-items: center; gap: 8px; height: 24px; }
          .stl-wc-k input[type=range] { width: 100px; margin: 0; }
          .stl-wc-k output { min-width: 14px; text-align: center; font-size: 12px; font-weight: 600; color: #334155; }
          .stl-wc-auto { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: #475569; cursor: pointer; }
          .stl-wc-auto input { margin: 0; cursor: pointer; }
          .stl-wc-pill { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 3px; font-size: 11px; font-weight: 600; white-space: nowrap; }
          .stl-wc-pill:empty { display: none; }
          .stl-wc-fams { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 20px; }
          .stl-wc-fam { display: flex; flex-direction: column; gap: 4px; }
          .stl-wc-main { display: grid; grid-template-columns: minmax(0, 1fr) 380px; gap: 12px; align-items: stretch; }
          .stl-wc-col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
          .stl-wc-side > .stl-wc-card { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; }
          .stl-wc-side .stl-wc-card__body { flex: 1 1 auto; min-height: 0; }
          @media (max-width: 1180px) { .stl-wc-main { grid-template-columns: minmax(0, 1fr); } .stl-wc-scatter { min-height: 320px; } }
          .stl-wc-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
          .stl-wc-card--pop { overflow: visible; position: relative; z-index: 30; }
          .stl-wc-card--pop > .stl-wc-card__head { border-radius: 8px 8px 0 0; }
          .stl-wc-headctl .stl-info__pop { left: auto; right: 0; top: 22px; z-index: 100; width: 340px; max-height: none; overflow: visible; }
          .stl-wc-card__head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 12px 8px; }
          .stl-wc-card__title { font-size: 13px; font-weight: 600; color: #334155; }
          .stl-wc-card__sub { font-size: 13px; font-weight: 400; color: #94a3b8; }
          .stl-wc-card__body { padding: 0 12px 12px; display: flex; flex-direction: column; gap: 8px; }
          .stl-wc-card__body--flush { padding: 0 12px; gap: 0; overflow-x: auto; }
          .stl-wc-heat { position: relative; max-height: 640px; overflow: auto; background: #fff; scrollbar-gutter: stable; }
          .stl-wc-heat canvas { display: block; cursor: pointer; }
          .stl-wc-heat canvas.stl-wc-ov { position: absolute; left: 0; top: 0; z-index: 10; pointer-events: none; cursor: default; touch-action: none; }
          .stl-wc-drawctl { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; }
          .stl-wc-drawctl + .stl-wc-headctl { margin-left: 12px; }
          .stl-wc-drawbtn { padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 3px; background: #fff; font-size: 12px; color: #334155; cursor: pointer; }
          .stl-wc-drawbtn:hover { background: #f1f5f9; }
          .stl-wc-drawctl .stl-wc-toggle button { min-width: 0; }
          .stl-wc-scatter { position: relative; flex: 1 1 auto; min-height: 0; height: auto; }
          .stl-wc-scatter canvas { position: absolute; left: 0; top: 0; }
          .stl-wc-headctl { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; align-self: center; }
          .stl-wc-legend__scale { gap: 8px; }
          .stl-wc-lgscale { display: inline-flex; flex-direction: column; gap: 1px; width: 140px; flex: none; }
          .stl-wc-lgscale .stl-wc-grad { display: block; }
          .stl-wc-legend .stl-wc-ends { font-size: 10px; }
          .stl-wc-tip { position: fixed; z-index: 100000; pointer-events: none; background: rgba(15,23,42,.96); color: #f1f5f9; font-size: 11px; line-height: 1.5; padding: 7px 9px; border-radius: 4px; white-space: pre; display: none; box-shadow: 0 6px 18px rgba(0,0,0,.28); }
          .stl-wc-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; padding: 8px 12px 12px; font-size: 11px; color: #64748b; }
          .stl-wc-legend__i { display: inline-flex; align-items: center; gap: 6px; }
          .stl-wc-legend__i i { display: inline-block; flex: none; }
          .stl-wc-g-front { width: 3px; height: 12px; background: #000; }
          .stl-wc-g-year { width: 1px; height: 12px; background: #000; }
          .stl-wc-g-out { width: 11px; height: 9px; border: 1px solid #000; background: #fff; }
          .stl-wc-g-none { width: 11px; height: 9px; border: 1px dashed #cbd5e1; background: #fff; }
          .stl-wc-grad { height: 10px; border-radius: 5px; border: 1px solid #cbd5e1; background: linear-gradient(90deg, rgb(37,99,235), #fff, rgb(220,38,38)); }
          .stl-wc-ends { display: flex; justify-content: space-between; font-size: 11px; color: #475569; font-weight: 600; }
          .stl-wc-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 12px; }
          .stl-wc-table th { text-align: left; padding: 7px 10px; background: #f8fafc; color: #64748b; font-size: 11px; font-weight: 600; text-transform: none; letter-spacing: 0; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }
          .stl-wc-table td { padding: 7px 10px; border-bottom: 1px solid #f1f5f9; color: #334155; vertical-align: middle; }
          .stl-wc-grow { cursor: pointer; }
          .stl-wc-grow:hover td { background: #f8fafc; }
          .stl-wc-grow.is-active td { background: #eff6ff; }
          .stl-wc-grow td:first-child { font-weight: 700; white-space: nowrap; }
          .stl-wc-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
          .stl-wc-pos { color: #b91c1c; }
          .stl-wc-neg { color: #1d4ed8; }
          .stl-wc-share { display: flex; align-items: center; gap: 8px; min-width: 130px; }
          .stl-wc-share__bar { flex: 1; height: 6px; background: #eef2f6; border-radius: 3px; overflow: hidden; min-width: 40px; }
          .stl-wc-share__bar i { display: block; height: 100%; }
          .stl-wc-loading { display: flex; align-items: center; justify-content: center; gap: 10px; height: 220px; color: #64748b; font-size: 13px; }
          .stl-wc-spin { width: 18px; height: 18px; border-radius: 50%; border: 3px solid #cbd5e1; border-top-color: #1a73e8; animation: stl-wc-rot .8s linear infinite; }
          @keyframes stl-wc-rot { to { transform: rotate(360deg); } }
        .stl-corr td.stl-corr-cell { padding: 1px; }
        .stl-corr-cell button { min-width: 46px; width: 100%; border: 1px solid #e2e8f0; border-radius: 3px;
          padding: 4px 6px; font: 600 11px/1.2 inherit; font-family: inherit; cursor: pointer; }
        .stl-corr-cell button:hover { box-shadow: 0 0 0 2px rgba(26,115,232,0.35); }
        .stl-corr-cell button.stl-corr--self { outline: 2px solid #0f172a; cursor: default; }
        .stl-corr-cell button.stl-corr--picked { outline: 3px solid #0d9488; }
        .stl-corr-cell button:disabled { background: #f8fafc; color: #cbd5e1; cursor: default; }
        .stl-cmp { display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 10px;
          background: #ccfbf1; color: #115e59 !important; font-size: 11px; font-weight: 600 !important; }
        .stl-cmp button { border: none; background: none; color: #115e59; cursor: pointer; font-size: 12px; padding: 0 2px; }
        .stl-q-tools { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
        .stl-q-bymethod { font-size: 12px; color: #64748b; margin-bottom: 8px; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }

        /* method ladder + codes + links */
        .stl-ladder { display: inline-flex; gap: 2px; align-items: center; }
        .stl-ladder__step {
          min-width: 26px; padding: 1px 5px; border-radius: 3px; font-size: 10px; font-weight: 700;
          text-align: center; background: #f1f5f9; color: #94a3b8; border: 1px solid #e2e8f0;
        }
        .stl-code {
          display: inline-block; min-width: 26px; padding: 1px 5px; border-radius: 3px; font-size: 10px;
          font-weight: 700; text-align: center; border: 1px solid transparent;
        }
        .stl-link {
          background: none; border: none; padding: 0; margin-left: auto; font: inherit; font-size: 10px;
          color: #1a73e8; text-decoration: underline; cursor: pointer; min-width: 0;
        }
        .stl-badge--info { background: #f1f5f9; color: #64748b; }

        /* reliability guide */
        .stl-g-wrap { overflow-x: auto; }
        .stl-g { border-collapse: collapse; width: 100%; font-size: 12px; }
        .stl-g th { text-align: left; color: #64748b; font-weight: 600; background: #f8fafc; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
        .stl-g td { padding: 8px; border-bottom: 1px solid #f1f5f9; vertical-align: top; color: #334155; line-height: 1.45; }
        .stl-g td:first-child { width: 44px; }
        .stl-g-order {
          display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;
          border-radius: 50%; background: #1e293b; color: #fff; font-weight: 700; font-size: 12px;
        }
        .stl-g-p { font-size: 12px; color: #334155; line-height: 1.55; margin-bottom: 8px; }
        .stl-bar-cell { display: flex; align-items: center; gap: 8px; min-width: 160px; }
        .stl-bar { flex: 1; height: 10px; background: #f1f5f9; border-radius: 5px; overflow: hidden; }
        .stl-bar__fill { display: block; height: 100%; }
        .stl-bar__fill--unknown { background: #94a3b8; }

        .stl-ts-dow {
          display: inline-flex; align-items: center; gap: 6px;
          margin-left: auto;              /* push to the right end of the title row */
          font-size: 11px; font-weight: 400; color: #475569;
        }
        .stl-ts-dow select {
          padding: 3px 6px; border: 1px solid #cbd5e1; border-radius: 4px;
          font-size: 12px; color: #334155; background: #fff;
        }

        .stl-ts-out {
          display: inline-flex; align-items: center; gap: 4px; margin-left: 12px;
          font-size: 12px; font-weight: 400; color: #475569; cursor: pointer;
        }
        .stl-ts-out input { margin: 0; cursor: pointer; }
          .stl-info { position: relative; display: inline-flex; margin-left: 4px; }
          .stl-info__btn {
            width: 16px; height: 16px; padding: 0; border-radius: 50%;
            border: 1px solid #94a3b8; background: #fff; color: #475569;
            font: 700 10px/14px Georgia, serif; cursor: help;text-align: center;vertical-align: middle;
          }
          .stl-info__btn:hover, .stl-info--open .stl-info__btn { background: #1a73e8; border-color: #1a73e8; color: #fff; }
          .stl-info__pop {
            display: none; position: absolute; top: 22px; right: 0; z-index: 50; width: 320px;
            padding: 10px 12px; background: #1e293b; color: #f1f5f9; border-radius: 2px;
            font-size: 12px; font-weight: 400; line-height: 1.5; text-transform: none; letter-spacing: 0;
            box-shadow: 0 8px 24px rgba(0,0,0,.25); white-space: normal; cursor: default;
          }
          .stl-info__pop b { color: #fff; }
          .stl-info:hover .stl-info__pop, .stl-info--open .stl-info__pop { display: block; }


        .stl-seas-scale {
          display: inline-flex; align-items: center; gap: 6px;
          margin-left: auto;
          font-weight: 400;
        }
        .stl-wc-toggle button, .stl-seas-scale .stl-toggle-group button { min-width: 70px; border: 1px solid #cbd5e1; font-size: 12px; color: #334155; }
        .stl-wc-toggle button { padding: 6px 10px; white-space: nowrap; }
        .stl-seas-scale .stl-toggle-group button { padding: 3px 10px; }
        .stl-wc-toggle button.active, .stl-seas-scale .stl-toggle-group button.active { background: #1a73e8; color: #fff; border-color: #1a73e8; }

        .stl-ts-inf {
          margin-left: 8px; padding: 1px 8px; border-radius: 3px;
          font-size: 11px; font-weight: 600;
          background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0;
        }
        .stl-ts-inf--zero { color: #94a3b8; font-weight: 500; }

        .stl-triage tr:not(:first-child) { cursor: pointer; }
        .stl-triage tr:not(:first-child):hover td { background: #f8fafc; }
        /* demand-curve popup */
        .stl-dc-backdrop {
          position: absolute; inset: 0; z-index: 50; background: rgba(15,23,42,0.25);
          display: flex; align-items: center; justify-content: center;
        }
        .stl-dc {
          background: #fff; border-radius: 8px; box-shadow: 0 12px 40px rgba(0,0,0,0.3);
          width: min(900px, 92%); max-height: 92%; display: flex; flex-direction: column; overflow: hidden;
        }
        .stl-dc__head {
          display: flex; align-items: center; gap: 8px; padding: 8px 14px;
          border-bottom: 1px solid #e2e8f0; background: #f8fafc;
        }
        .stl-dc__title { font-size: 14px; font-weight: 600; color: #1e293b; }
        .stl-dc__sub { font-size: 12px; color: #64748b; }
        .stl-dc__head .stl-modal__close { margin-left: auto; width: 28px; height: 28px; font-size: 16px; }
        .stl-dc__body { padding: 10px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
        .stl-dc__chart { position: relative; height: 340px; }
        .stl-dc__msg { padding: 30px 10px; text-align: center; color: #94a3b8; font-size: 13px; }
        /* shared level palette: badges, quality cells, method codes, pills, flags, banners, ladder, bars */
        .stl-badge--ok, .stl-qcell--ok, .stl-code--ok, .stl-wc-pill--ok, .curve-flag.ok { background: #dcfce7; color: #166534; }
        .stl-badge--caution, .stl-qcell--caution, .stl-code--caution, .stl-wc-pill--warn, .curve-flag.warn, .stl-banner--warn { background: #fef3c7; color: #92400e; }
        .stl-badge--bad, .stl-qcell--bad, .stl-code--bad, .stl-wc-pill--bad, .curve-flag.high, .stl-banner--bad { background: #fde8e6; color: #b3261e; }
        .stl-badge--unknown, .stl-qcell--unknown, .stl-code--unknown { background: #e2e8f0; color: #475569; }
        .stl-qcell--ok, .stl-code--ok { border-color: #bbf7d0; }
        .stl-qcell--caution, .stl-code--caution { border-color: #fde68a; }
        .stl-qcell--bad, .stl-code--bad { border-color: #fecaca; }
        .stl-qcell--unknown, .stl-code--unknown { border-color: #cbd5e1; }
        .stl-ladder__step--active.stl-ladder__step--ok, .stl-bar__fill--ok { background: #16a34a; border-color: #16a34a; }
        .stl-ladder__step--active.stl-ladder__step--caution, .stl-bar__fill--caution { background: #d97706; border-color: #d97706; }
        .stl-ladder__step--active.stl-ladder__step--bad, .stl-bar__fill--bad { background: #dc2626; border-color: #dc2626; }
        .stl-ladder__step--active { color: #fff; }
        .curve-flag.indicative { border: 1px dashed currentColor; background: #fff; font-weight: 500; }
      `;
      document.head.appendChild(css);
    }

    // ─── Build DOM ───────────────────────────────────────────────────────────
    document.querySelectorAll('.stl-modal-overlay').forEach(el => el.remove());

    const overlay = document.createElement('div');
    overlay.className = 'stl-modal-overlay';
    overlay.innerHTML = `
      <div class="stl-modal">
        <div class="stl-modal__header">
          <h3 class="stl-modal__title">Seasonality YoY Analysis Viewer</h3>
          <div style="display:flex; gap:6px;">
            <button class="stl-modal__close stl-modal__popout" title="Open in separate window">⧉</button>
            <button class="stl-modal__close stl-modal__x" title="Close">×</button>
          </div>
        </div>
        <div class="stl-meta" id="stl-meta"></div>
        <div class="stl-modal__tabs">
          <button class="stl-tab active" data-tab="time-series">Time Series &amp; Seasonality</button>
          <button class="stl-tab" data-tab="booking-curve">DCP Demand Profile</button>
          <button class="stl-tab" data-tab="triage">Influence Triage</button>
          <button class="stl-tab" data-tab="correlation">Correlation</button>
          <button class="stl-tab" data-tab="week-clusters">Week Clusters</button>
          <button class="stl-tab" data-tab="quality">Data Quality</button>
          <button class="stl-tab" data-tab="guide">Reliability Guide</button>
          <button class="stl-tab" data-tab="diagnostics">Diagnostics</button>
        </div>
        <div class="stl-modal__controls">
          ${hasBothTypes ? `
          <div class="stl-control" id="stl-ctl-type">
            <label>Analysis Type</label>
            <select id="stl-select-type">
              <option value="lambda" selected>Lambda</option>
              <option value="alpha">Alpha</option>
            </select>
          </div>
          ` : ''}
          <div class="stl-control" id="stl-ctl-dcp">
            <label>DCP</label>
            <select id="stl-select-dcp">${allDcps.map(d => `<option value="${d}">DCP ${d}</option>`).join('')}</select>
          </div>
          <div class="stl-control" id="stl-ctl-dep">
            <label>Departure Time</label>
            <select id="stl-select-dep">${allDeps.map(d => `<option value="${esc(d)}">${esc(depLabel(d))}</option>`).join('')}</select>
          </div>
          <div class="stl-control" id="stl-ctl-expand">
            <label>Expand</label>
            <select id="stl-select-expand">
              <option value="">Off (single series)</option>
              <option value="deps">All departure times of this DCP</option>
              <option value="dcps">All DCPs of this departure time</option>
            </select>
          </div>
          
        </div>
        <div class="stl-modal__body">
          <!-- TAB 1: Time Series & Seasonality -->
          <div class="stl-tab-panel active" data-panel="time-series">
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">Time Series <span id="ts-subtitle"></span></div>
              <div id="ts-status"></div>
              <div class="stl-chart-wrap"><canvas id="stl-chart-ts"></canvas></div>
            </div>
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">Weekly Seasonality <span id="seas-subtitle"></span>
                <div class="stl-seas-scale">
                  <label>Scale</label>
                  <div class="stl-toggle-group" id="stl-scale-toggle">
                    <button class="active" data-mode="absolute">Absolute</button>
                    <button data-mode="relative">Relative</button>
                  </div>
                </div>
              </div>
              <div id="seas-status"></div>
              <div class="stl-chart-wrap"><canvas id="stl-chart-seas"></canvas></div>
              <div class="stl-note" id="seas-note"></div>
            </div>
          </div>
          <!-- TAB 2: Booking Curve -->
          <div class="stl-tab-panel" data-panel="booking-curve">
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">DCP Demand Profile <span id="curve-subtitle"></span></div>
              <div id="curve-status"></div>
              <div class="curve-controls">
                <div class="stl-control">
                  <label>Departure Week (★ = influenced)</label>
                  <select id="stl-curve-week"></select>
                </div>
                <div class="stl-control">
                  <label>Scale</label>
                  <div class="stl-toggle-group" id="stl-curve-scale">
                    <button class="active" data-mode="raw">Raw</button>
                    <button data-mode="index">Index vs history</button>
                  </div>
                </div>
                <label class="curve-log"><input type="checkbox" id="stl-curve-log"> Log axis</label>
              </div>
              <div class="stl-chart-wrap" style="height: 380px;"><canvas id="stl-chart-curve"></canvas></div>
              <div class="curve-note">
                History = weekly mean of past actuals for the same ISO week and DCP. Range shown with ≥ 2 previous years.
                Levels are not trend-adjusted: if the system forecast is also outside the range, it is market level, not the influence.
                Zero/invalid observations are excluded from history, so weeks that contained them can look higher than they were.
                Moving holidays (Easter, Carnival) are not aligned by ISO week.
                Assessments are marked "Indicative" for Caution series and not shown for Unreliable series.
              </div>
              <div style="overflow-x:auto;"><table class="curve-table" id="stl-curve-table"></table></div>
            </div>
          </div>
          <!-- TAB: Influence Triage -->
          <div class="stl-tab-panel" data-panel="triage">
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">Influence Triage <span>— every influenced series, most urgent first</span></div>
              <div id="triage-wrap"></div>
            </div>
          </div>
          <!-- TAB: Clusters of DCP × departure time × week -->
          <div class="stl-tab-panel" data-panel="week-clusters">
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">Week clusters: detrended Lambda and Alpha <span id="wc-subtitle"></span></div>
              <div id="wc-wrap"></div>
            </div>
          </div>
          <!-- TAB: Correlation of observed values -->
          <div class="stl-tab-panel" data-panel="correlation">
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">Correlation of observed values <span id="corr-subtitle"></span></div>
              <div id="corr-wrap"></div>
            </div>
          </div>
          <!-- TAB 3: Data Quality -->
          <div class="stl-tab-panel" data-panel="quality">
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">Series quality overview <span>— click a cell to open that series</span></div>
              <div id="quality-wrap"></div>
            </div>
          </div>
          <!-- TAB 4: Reliability Guide -->
          <div class="stl-tab-panel" data-panel="guide">
            <div id="guide-wrap" style="display:flex; flex-direction:column; gap:16px;"></div>
          </div>
          <!-- TAB 5: Diagnostics -->
          <div class="stl-tab-panel" data-panel="diagnostics">
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">System vs Trend Heatmap <span id="heat-subtitle"></span></div>
              <div class="stl-chart-wrap" id="heatmap-wrap" style="height: auto; min-height: 400px; overflow: auto;"></div>
            </div>
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">Residual diagnostics <span id="resid-subtitle"></span></div>
              <div class="stl-chart-wrap" style="height: 260px;"><canvas id="stl-chart-resid"></canvas></div>
              <div class="stl-chart-box__title" style="margin-top: 14px;">Raw discrepancy by year and month <span>— original value minus (trend + seasonality), median</span></div>
              <div id="resid-grid" style="overflow-x:auto;"></div>
              <div class="stl-note" id="resid-note"></div>
            </div>
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">Alpha-Lambda Market Quadrant <span id="quad-subtitle"></span></div>
              <div class="stl-chart-wrap" id="quadrant-wrap" style="height: 420px; position: relative;">
                <div class="quadrant-tooltip" id="quad-tooltip"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const modalEl = overlay.querySelector('.stl-modal');

    // Window that currently hosts the modal (main page or PiP/popup)
    const hostWin = () => modalEl.ownerDocument.defaultView || window;
    const doc = () => modalEl.ownerDocument;
    const mk = (tag, cls, text) => {
      const e = doc().createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };

    // ⓘ info icon: hover shows the popup, click pins it (and unpins the others). Clicks on it never reach its parent.
    // span: true → <span role="button"> instead of <button> (required when the icon sits inside another button).
    function makeInfo(html, { left = false, span = false, label = '' } = {}) {
      const w = mk('span', 'stl-info' + (left ? ' stl-info--left' : ''));
      const b = mk(span ? 'span' : 'button', 'stl-info__btn', 'i');
      if (span) b.setAttribute('role', 'button'); else b.type = 'button';
      if (label) b.setAttribute('aria-label', label);
      const pop = mk('span', 'stl-info__pop');
      pop.innerHTML = html;
      w.append(b, pop);
      const stop = e => { e.preventDefault(); e.stopPropagation(); };
      b.addEventListener('click', e => {
        stop(e);
        modalEl.querySelectorAll('.stl-info--open').forEach(o => { if (o !== w) o.classList.remove('stl-info--open'); });
        w.classList.toggle('stl-info--open');
      });
      pop.addEventListener('click', stop);
      return w;
    }
    // One click-away handler for every pinned ⓘ popup in the modal
    modalEl.addEventListener('click', e => {
      modalEl.querySelectorAll('.stl-info--open').forEach(o => { if (!o.contains(e.target)) o.classList.remove('stl-info--open'); });
    });

    let chartTs = null;
    let chartSeas = null;
    let chartResid = null;
    let scaleMode = 'absolute';
    let highlightDow = '';   // '' = none, '0'..'6' = Mon..Sun
    let hideOutliers = true;
    let tsBounds = null;   // { lo, hi, hidden } for the current Time Series chart
    let compareWith = null;   // { dcp, dep } overlaid on the Time Series chart (observed values)
    let corrMethod = 'spearman';  // 'spearman' (rank, robust to outliers) or 'pearson' (linear)
    let corrMode = 'detrended';   // 'detrended' = actual − trend, 'raw' = weekday-adjusted actual
    let corrView = 'selected';    // 'selected' = vs selected series, 'all' = full matrix for the DCP/dep
    const corrCache = new Map();
    let expandMode = '';   // '' = single series, 'deps' = all departure times, 'dcps' = all DCPs
    let tsMulti = [];      // expand mode: [{ chart, bounds }] for each Time Series chart
    let seasMulti = [];    // expand mode: Weekly Seasonality charts
    const allTsCharts   = () => [chartTs, ...tsMulti.map(m => m.chart)].filter(Boolean);
    const allSeasCharts = () => [chartSeas, ...seasMulti].filter(Boolean);
    let tsTips = false;     // Time Series tooltips
    let weightedAlpha = true; // Alpha only: lambda-weighted rolling average
    let showYoy = true;       // Time Series: trend forecast × pattern of the last 2 years
    let seasTips = true;   // Weekly Seasonality tooltips
    let analysisType = 'lambda';
    if (hasBothTypes && !Object.keys(byDcpLambda).length && Object.keys(byDcpAlpha).length) {
      analysisType = 'alpha';
    }

    let chartCurve = null;
    let chartDemand = null;
    let demandCtx = null;        // { date, dcp, dep } of the open demand popup
    let demandIdx = null;        // built on first use
    let demandKeyHandler = null;
    const demandData = analysisJson?.demand || null;
    let curveScale = 'raw';
    let curveLog = false;
    const curveCache = new Map();   // `${type}|${dep}` → index (results don't change while modal is open)
    const assessMemo = new Map();   // `${type}|dcpN_dep` → assessment

    const elDcp = modalEl.querySelector('#stl-select-dcp');
    const elDep = modalEl.querySelector('#stl-select-dep');
    const elType = hasBothTypes ? modalEl.querySelector('#stl-select-type') : null;
    if (elType) elType.value = analysisType;
    const elToggle = modalEl.querySelector('#stl-scale-toggle');

    // Canvases are looked up once and never removed. They move with modalEl into the pop-out.
    const tsCanvas     = modalEl.querySelector('#stl-chart-ts');
    const seasCanvas   = modalEl.querySelector('#stl-chart-seas');
    const curveCanvas  = modalEl.querySelector('#stl-chart-curve');
    const residCanvas  = modalEl.querySelector('#stl-chart-resid');
    const elCurveWeek  = modalEl.querySelector('#stl-curve-week');
    const elCurveScale = modalEl.querySelector('#stl-curve-scale');
    const elCurveLog   = modalEl.querySelector('#stl-curve-log');
    const elCurveTable = modalEl.querySelector('#stl-curve-table');


    // Weekday highlight: lives inside the Time Series box (specific to that chart)
    const tsTitle = tsCanvas.closest('.stl-chart-box').querySelector('.stl-chart-box__title');
    const dowBar = mk('div', 'stl-ts-dow');
    dowBar.appendChild(mk('label', null, 'Highlight weekday'));
    const elTsDow = mk('select');
    const optNone = mk('option', null, 'None');
    optNone.value = '';
    elTsDow.appendChild(optNone);
    WEEKDAYS.forEach((d, i) => {
      const o = mk('option', null, d);
      o.value = String(i);
      elTsDow.appendChild(o);
    });
    dowBar.appendChild(elTsDow);
    tsTitle.appendChild(dowBar);   // same line as "Time Series — LAMBDA · DCP 6 · …"

    elTsDow.addEventListener('change', () => {
      highlightDow = elTsDow.value;
      allTsCharts().forEach(c => c.update('none'));
    });

    //outliers switch
    const outWrap = mk('label', 'stl-ts-out');
    const elTsOut = mk('input');
    elTsOut.type = 'checkbox';
    elTsOut.checked = hideOutliers;   // tick the checkbox with the value
    const outText = mk('span', null, 'Hide outliers');
    outWrap.appendChild(elTsOut);
    outWrap.appendChild(outText);
    tsTitle.appendChild(outWrap);
    elTsOut.addEventListener('change', () => {
      hideOutliers = elTsOut.checked;
      applyTsRange();
    });  


    // Reusable tick box in a chart title row (same style as "Hide outliers")
    function addTick(titleEl, text, checked, onChange) {
      const wrap = mk('label', 'stl-ts-out');
      const box = mk('input');
      box.type = 'checkbox';
      box.checked = checked;
      wrap.appendChild(box);
      wrap.appendChild(mk('span', null, text));
      titleEl.appendChild(wrap);
      box.addEventListener('change', () => onChange(box.checked));
      return box;
    }

    const setTips = (chart, on) => {
      if (!chart) return;
      chart.options.plugins.tooltip.enabled = on;
      chart.update('none');
    };

    addTick(tsTitle, 'Tooltips', tsTips, on => { tsTips = on; allTsCharts().forEach(c => setTips(c, on)); });
    const elWeightedAlpha = addTick(tsTitle, 'Weighted average', weightedAlpha, on => {
      weightedAlpha = on;
      // This toggle only changes the Time Series smoothing. Rebuild that chart
      // immediately; `render` here would otherwise resolve to the unrelated
      // progress-button renderer declared later in the outer scope.
      renderTs();
    });

    // ⓘ after the <label>, so clicking it never ticks the box
    elWeightedAlpha.parentElement.after(makeInfo(
        '<b>Weighted average (Alpha only)</b><br>' +
        'Changes how the smoothed Alpha lines are averaged over the ±4-day window.<br><br>' +
        '<b>On:</b> each day counts by its Lambda (demand). High-demand days pull the line more.<br>' +
        '<b>Off:</b> every day counts the same.<br><br>' +
        'Weights: actuals → historical Lambda · system → system Lambda · ' +
        'influenced → influenced Lambda (system if 0/missing) · ALL → sum of departure-time Lambdas.<br><br>' +
        'Tip: turn it off to check whether a red/purple gap comes from Alpha itself. Dots are not affected.'));

    // Tick: historical pattern, with additive/multiplicative form selected by a two-year backtest
    const elYoy = addTick(tsTitle, 'Auto YoY pattern', showYoy, on => { showYoy = on; renderTs(); });
    elYoy.parentElement.after(makeInfo(
        '<b>Auto YoY pattern (forecast horizon)</b><br>' +
        'Before projecting the pattern, the latest two historical years are backtested per departure time: the older year is used ' +
        'to predict the newer year once as an <b>additive residual</b> and once as a <b>multiplicative ratio</b>.<br><br>' +
        'Multiplicative is accepted only when there are at least <b>20 matched days</b> and its mean absolute error is at least ' +
        '<b>5% lower</b> than additive. Otherwise the forecast falls back to the <b>average additive residual</b>.<br><br>' +
        'For each forecast day and every past year available, the nearest same weekday is used around the equivalent date. ' +
        'Multiplicative series average <b>(actual ÷ weekday factor) ÷ historical trend</b>; fallback series average ' +
        '<b>actual ÷ weekday factor − historical trend</b>.<br>' +
        'ALL: Lambda corrections are summed; Alpha corrections are weighted by each departure time\'s system Lambda.<br><br>' +
        '<b>Amber dashed line</b> = the automatically selected historical pattern applied to the trend forecast, smoothed like the other lines ' +
        `(weekday-adjusted, ${SMOOTH_WINDOW_DAYS}d mean + ${SMOOTH_PASS2_DAYS}d).<br>` +
        '<b>Amber band</b> = lowest to highest single year. Wide band = the years disagree.<br><br>' +
        '<b>Holidays</b> (POS country): days near a holiday are matched with the same day relative to that holiday ' +
        'in each past year (e.g. Good Friday ↔ Good Friday), not with the nearest weekday. Not meaningful after a regime shift.'));

    const seasTitle = seasCanvas.closest('.stl-chart-box').querySelector('.stl-chart-box__title');
    addTick(seasTitle, 'Tooltips', seasTips, on => { seasTips = on; allSeasCharts().forEach(c => setTips(c, on)); });


    //today line
    const elTsInf = mk('span', 'stl-ts-inf');
    tsTitle.insertBefore(elTsInf, dowBar);
    const elCmp = mk('span', 'stl-cmp');
    elCmp.style.display = 'none';
    tsTitle.insertBefore(elCmp, dowBar);
    function renderCmpChip() {
      elCmp.innerHTML = '';
      if (!compareWith) { elCmp.style.display = 'none'; return; }
      const r = corrBetween(elDcp.value, elDep.value, compareWith.dcp, compareWith.dep);
      elCmp.appendChild(doc().createTextNode(
        `vs DCP ${compareWith.dcp} · ${depLabel(compareWith.dep)}${r ? ` · r = ${r.r.toFixed(2)}` : ''}`));
      const x = mk('button', null, '✕');
      x.type = 'button';
      x.title = 'Remove the compared series';
      x.addEventListener('click', () => { compareWith = null; renderTs(); });
      elCmp.appendChild(x);
      elCmp.style.display = '';
    }   // right after the subtitle, before the controls


    function showChartMessage(canvas, text) {
      const wrap = canvas.parentElement;
      let msg = wrap.querySelector(':scope > .stl-empty-state');
      if (!msg) {
        msg = canvas.ownerDocument.createElement('div');
        msg.className = 'stl-empty-state';
        msg.style.height = '100%';
        wrap.appendChild(msg);
      }
      msg.textContent = text;
      msg.style.display = 'flex';
      canvas.style.display = 'none';
    }

    function hideChartMessage(canvas) {
      const msg = canvas.parentElement.querySelector(':scope > .stl-empty-state');
      if (msg) msg.style.display = 'none';
      canvas.style.display = '';
    }

    // ─── Selection helpers ───────────────────────────────────────────────────
    const curType  = () => (hasBothTypes ? analysisType : null);
    const storeFor = (type) => (type === 'alpha' ? byDcpAlpha : byDcpLambda);
    const getStore = () => storeFor(curType());
    const getKey   = () => `dcp${elDcp.value}_${elDep.value}`;
    const getData  = () => getStore()[getKey()] || null;

    function assessFor(type, dcp, dep) {
      const k = `${type}|dcp${dcp}_${dep}`;
      if (!assessMemo.has(k)) {
        assessMemo.set(k, assessSeries(storeFor(type)[`dcp${dcp}_${dep}`], { type, dep }));
      }
      return assessMemo.get(k);
    }

    // ─── Header bar: what this result is based on ────────────────────────────
    function renderMeta() {
      const bar = modalEl.querySelector('#stl-meta');
      bar.innerHTML = '';
      const chip = (label, value, warn) => {
        const c = mk('span', 'stl-chip' + (warn ? ' stl-chip--warn' : ''));
        c.appendChild(mk('b', null, label));
        c.appendChild(mk('span', null, value));
        bar.appendChild(c);
      };

      if (meta) {
        chip('OD', meta.od || '—');
        chip('POS', meta.filters?.POS || '—');
        chip('Path', meta.path ? `${meta.path}${meta.pathAuto ? ' (auto-selected: most common)' : ''}` : 'all paths', !!meta.pathAuto);
        chip('DOW', meta.filters?.DOW || 'all days');
        chip('Filter', `Passenger type ${meta.passengerType || '?'} · Compartment ${meta.compartment || '?'}`);
        if (meta.rows != null) chip('Rows', String(meta.rows));
      }

      const versions = [...new Set(results.map(r => r.backend_version).filter(Boolean))];
      const generated = results.map(r => r.generated_at).find(Boolean) || meta?.generatedAt;
      if (generated) {
        const t = new Date(generated);
        chip('Generated', (isNaN(t) ? String(generated) : t.toLocaleString()) + (opts.fromCache ? ' · from cache' : ' · fresh run'));
      }
      chip('Backend', versions.length ? versions.join(', ') : 'version not reported', !versions.length);
      chip('UI', UI_VERSION);

      Object.keys(errors).forEach(type => {
        const b = mk('div', 'stl-banner stl-banner--bad',
          `${type === 'alpha' ? 'Alpha' : 'Lambda'} analysis failed: ${errors[type]}. Only the other type is shown, and the result was not cached.`);
        bar.appendChild(b);
      });
      if (!versions.length) {
        bar.appendChild(mk('div', 'stl-banner stl-banner--warn',
          'This backend does not report quality fields. Series are shown as "Quality unknown" and should not be treated as reliable.'));
      }
    }

    // Ladder: where this series' method sits in the 1–5 order (1 = most trustworthy)
    function ladderEl(method) {
      const m = METHODS[method];
      if (!m || !m.rank) return null;
      const n = METHOD_ORDER.length;
      const wrap = mk('span', 'stl-ladder');
      wrap.title = `Method ${m.rank} of ${n}: ${m.label}. 1 = most trustworthy, ${n} = least.`;
      METHOD_ORDER.forEach(k => {
        const step = mk('span', 'stl-ladder__step' + (k === method ? ` stl-ladder__step--active stl-ladder__step--${METHODS[k].level}` : ''), METHODS[k].short);
        step.title = `${METHODS[k].rank}. ${METHODS[k].label}`;
        wrap.appendChild(step);
      });
      return wrap;
    }

    // Table cell: reliability badge (reasons on hover) + method code chip
    function qualityCell(assess) {
      const td = mk('td');
      const badge = mk('span', `stl-badge stl-badge--${assess.level}`, assess.label);
      badge.title = assess.reasons.map(x => x.text).join('\n') || 'No issues detected';
      td.appendChild(badge);
      if (assess.rank) {
        const m = METHODS[assess.method];
        const c = mk('span', `stl-code stl-code--${m.level}`, m.short);
        c.title = `Method ${assess.rank} of ${METHOD_ORDER.length}: ${m.label}`;
        c.style.marginLeft = '6px';
        td.appendChild(c);
      }
      return td;
    }
    function guideLink() {
      const b = mk('button', 'stl-link', 'How to read this');
      b.title = 'Open the Reliability Guide';
      b.addEventListener('click', () => selectTab('guide'));
      return b;
    }

    // Status strip: reliability badge, method ladder and the top reasons
    function renderStatus(slot, ass) {
      slot.innerHTML = '';
      const strip = mk('div', `stl-status stl-status--${ass.level}`);
      const badge = mk('span', `stl-badge stl-badge--${ass.level}`, ass.label);
      badge.title = ass.reasons.map(r => r.text).join('\n') || 'No issues detected';
      strip.appendChild(badge);
      const ladder = ladderEl(ass.method);
      if (ladder) {
        strip.appendChild(ladder);
        strip.appendChild(mk('span', 'stl-status__method', `Method ${ass.rank} of ${METHOD_ORDER.length}: ${METHODS[ass.method].label}`));
      } else if (ass.method && METHODS[ass.method]) {
        strip.appendChild(mk('span', 'stl-status__method', `Method: ${METHODS[ass.method].label}`));
      }
      ass.reasons.slice(0, 3).forEach(r => {
        strip.appendChild(mk('span', `stl-status__reason stl-status__reason--${r.sev}`, r.text));
      });
      if (ass.reasons.length > 3) {
        const more = mk('span', 'stl-status__more', `+${ass.reasons.length - 3} more`);
        more.title = ass.reasons.slice(3).map(r => r.text).join('\n');
        strip.appendChild(more);
      }
      if (!ass.reasons.length) strip.appendChild(mk('span', 'stl-status__reason', 'No issues detected.'));
      strip.appendChild(guideLink());
      slot.appendChild(strip);
    }


const DAY = 86400000;
function todayUtc() {
  const n = new Date();
  return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
}
// Selected DCP's managed dates: today + DyPr End → today + DyPr Start (inclusive)
function dcpWindow(dcp = elDcp.value) {
  const info = DCP_DATA.find(x => x.DCP === +dcp);
  if (!info) return null;
  const t = todayUtc();
  return {
    first: t + info['DyPr End'] * DAY,     // first managed day
    last:  t + info['DyPr Start'] * DAY,   // last managed day
    from:  t + info['DyPr End'] * DAY,
    to:    t + (info['DyPr Start'] + 1) * DAY,   // end of the last day (time axis)
    label: 'Active Range'
  };
}
// Same window as ISO-week segments; splits in two when it crosses New Year
function dcpWeekSegments(dcp = elDcp.value) {
  const w = dcpWindow(dcp);
  if (!w) return [];
  const iso = ms => isoWeekYear(new Date(ms).toISOString().slice(0, 10));
  const a = iso(w.first), b = iso(w.last);
  if (a.year === b.year) return [{ fromWeek: a.week, toWeek: b.week }];
  return [{ fromWeek: a.week, toWeek: 53 }, { fromWeek: 1, toWeek: b.week }];
}        

    function applyTsRange() {
      const entries = chartTs ? [{ chart: chartTs, bounds: tsBounds }] : tsMulti;
      entries.forEach(({ chart, bounds }) => {
        const y = chart.options.scales.y;
        y.min = 0;
        y.max = hideOutliers && bounds ? bounds.hi : undefined;
        chart.update('none');
      });
    }

    // ─── Time-Series Chart ───────────────────────────────────────────────────
    // ─── Week clusters: DCP × departure time × week, on detrended Lambda and Alpha ──
    // One point per (series, week): mean of (observed ÷ weekday factor − trend) ÷ trend over the week's
    // observed days, for Lambda and for Alpha, i.e. % above/below trend. Points are robust-standardised
    // (median / MAD), clipped at ±4, and grouped with k-means (k-means++ start, 3 runs, best kept).
    let chartWc = null;
    const wcState = { draw: { tool: null, shapes: [], sig: '' }, week: 'cal', autoK: true, k: 4, picked: null, fc: 'system', colorBy: 'group', dep: 'all' };   // fc: 'system' | 'influenced'; colorBy: group | fuzzy | lambda | alpha | devL | devA
    const wcCache = new Map();

    const wcKeyMemo = new Map();
    function wcWeekKey(t) {
      const mk2 = `${wcState.week}|${t}`;
      let v = wcKeyMemo.get(mk2);
      if (v !== undefined) return v;
      v = wcState.week === 'woy'
        ? isoWeekYear(new Date(t).toISOString().slice(0, 10)).week     // 1…53, pooled over years
        : t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;              // Monday of the calendar week
      wcKeyMemo.set(mk2, v);
      return v;
    }
    // Map<weekKey, {v, n}> of mean relative residual for one series
    function wcSeries(type, dcp, dep) {
      const d = storeFor(type)[`dcp${dcp}_${dep}`];
      const h = d && !d.error ? d.historical : null;
      const acc = new Map();
      if (!h?.dates) return acc;
      const dowF = d.dow_factors || null;
      h.dates.forEach((s, i) => {
        const t = Date.parse(s), a = h.actual?.[i], tr = h.trend?.[i];
        if (!Number.isFinite(t) || a == null || !Number.isFinite(a) || a === 0 || !(tr > 0)) return;
        const k = (new Date(t).getUTCDay() + 6) % 7;
        const f = dowF ? (dowF[k] ?? dowF[String(k)]) : 1;
        const rel = (a / (f > 0 ? f : 1) - tr) / tr;
        const wk = wcWeekKey(t);
        const e = acc.get(wk) || { s: 0, n: 0 };
        e.s += rel; e.n++; acc.set(wk, e);
      });
      const out = new Map(), min = wcState.week === 'woy' ? WCLU_MIN_DAYS_POOLED : WCLU_MIN_DAYS;
      acc.forEach((e, wk) => { if (e.n >= min) out.set(wk, { v: e.s / e.n, n: e.n }); });
      return out;
    }
    function wcPoints() {
      const ck = `${wcState.week}`;
      if (wcCache.has(ck)) return wcCache.get(ck);
      const useAlpha = hasBothTypes;
      const series = [], pts = [];
      allDcps.forEach(dcp => allDeps.forEach(dep => {
        if (dep === 'ALL') return;                                     // sum of departure times, not a flight
        const L = wcSeries('lambda', dcp, dep);
        if (!L.size) return;
        const A = useAlpha ? wcSeries('alpha', dcp, dep) : null;
        const si = series.length;
        let any = false;
        L.forEach((l, wk) => {
          const a = A ? A.get(wk) : null;
          if (A && !a) return;
          pts.push({ s: si, wk, L: l.v, A: a ? a.v : 0, nL: l.n, nA: a ? a.n : 0 });
          any = true;
        });
        if (any) series.push({ dcp: String(dcp), dep });
      }));
      const weeks = [...new Set(pts.map(p => p.wk))].sort((a, b) => a - b);
      // robust standardisation
      const robust = key => {
        const v = pts.map(p => p[key]).sort((a, b) => a - b);
        const med = v.length ? v[v.length >> 1] : 0;
        const dev = v.map(x => Math.abs(x - med)).sort((a, b) => a - b);
        const mad = (dev.length ? dev[dev.length >> 1] : 0) * 1.4826 || 1;
        return x => Math.max(-4, Math.min(4, (x - med) / mad));
      };
      const zL = robust('L'), zA = useAlpha ? robust('A') : () => 0;
      const X = new Float64Array(pts.length * 2);
      pts.forEach((p, i) => { X[2 * i] = zL(p.L); X[2 * i + 1] = zA(p.A); });
      const out = { series, pts, weeks, X, useAlpha, zL, zA, fits: new Map(), fcCache: new Map() };
      wcCache.set(ck, out);
      return out;
    }
    function wcKmeans(X, n, k, seed) {
      let s = seed;
      const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
      const C = new Float64Array(k * 2), d2 = new Float64Array(n).fill(Infinity);
      let i0 = Math.floor(rnd() * n);
      C[0] = X[2 * i0]; C[1] = X[2 * i0 + 1];
      for (let c = 1; c < k; c++) {                                   // k-means++
        let tot = 0;
        for (let i = 0; i < n; i++) {
          const dx = X[2 * i] - C[2 * (c - 1)], dy = X[2 * i + 1] - C[2 * (c - 1) + 1];
          d2[i] = Math.min(d2[i], dx * dx + dy * dy); tot += d2[i];
        }
        let r = rnd() * tot, pick = n - 1;
        for (let i = 0; i < n; i++) { r -= d2[i]; if (r <= 0) { pick = i; break; } }
        C[2 * c] = X[2 * pick]; C[2 * c + 1] = X[2 * pick + 1];
      }
      const lab = new Int32Array(n);
      let sse = 0;
      const tol = Math.max(1, Math.floor(n / 1000));               // stop when ≤0.1% of points move
      for (let it = 0; it < 40; it++) {
        let moved = 0; sse = 0;
        for (let i = 0; i < n; i++) {
          let b = 0, bd = Infinity;
          for (let c = 0; c < k; c++) {
            const dx = X[2 * i] - C[2 * c], dy = X[2 * i + 1] - C[2 * c + 1], dd = dx * dx + dy * dy;
            if (dd < bd) { bd = dd; b = c; }
          }
          if (lab[i] !== b) { lab[i] = b; moved++; }
          sse += bd;
        }
        const sx = new Float64Array(k), sy = new Float64Array(k), cn = new Float64Array(k);
        for (let i = 0; i < n; i++) { sx[lab[i]] += X[2 * i]; sy[lab[i]] += X[2 * i + 1]; cn[lab[i]]++; }
        for (let c = 0; c < k; c++) if (cn[c]) { C[2 * c] = sx[c] / cn[c]; C[2 * c + 1] = sy[c] / cn[c]; }
        if (it && moved <= tol) break;
      }
      return { lab, C, sse };
    }
    function wcFit(data, k) {
      if (data.fits.has(k)) return data.fits.get(k);
      const n = data.pts.length;
      let best = null;
      for (let r = 0; r < 3; r++) {
        const f = wcKmeans(data.X, n, k, 1234 + 97 * r);
        if (!best || f.sse < best.sse) best = f;
      }
      // number groups by centroid Lambda, highest first, so numbering is stable and meaningful
      const order = [...Array(k).keys()].sort((a, b) => best.C[2 * b] - best.C[2 * a]);
      const remap = new Int32Array(k); order.forEach((c, i) => { remap[c] = i; });
      const lab = best.lab.map(c => remap[c]);
      const C = new Float64Array(k * 2);
      order.forEach((c, i) => { C[2 * i] = best.C[2 * c]; C[2 * i + 1] = best.C[2 * c + 1]; });
      const out = { lab, k, C };
      data.fits.set(k, out);
      return out;
    }
    // Silhouette on a fixed sample (exact silhouette is n² on ~tens of thousands of points)
    function wcSilhouette(data, lab, k) {
      const n = data.pts.length, m = Math.min(n, 1000), X = data.X;
      const step = n / m, idx = Array.from({ length: m }, (_, i) => Math.floor(i * step));
      let tot = 0;
      idx.forEach(i => {
        const sum = new Float64Array(k), cnt = new Float64Array(k);
        idx.forEach(j => {
          if (j === i) return;
          const dx = X[2 * i] - X[2 * j], dy = X[2 * i + 1] - X[2 * j + 1];
          sum[lab[j]] += Math.sqrt(dx * dx + dy * dy); cnt[lab[j]]++;
        });
        const own = lab[i];
        if (!cnt[own]) return;
        const a = sum[own] / cnt[own];
        let b = Infinity;
        for (let c = 0; c < k; c++) if (c !== own && cnt[c]) b = Math.min(b, sum[c] / cnt[c]);
        if (Number.isFinite(b) && Math.max(a, b) > 0) tot += (b - a) / Math.max(a, b);
      });
      return tot / m;
    }

    // ── Gaussian mixture (full covariance, EM) scored by BIC: used by Auto to choose the number of groups ──
    // Fitted on a fixed sample of the standardised points; points sitting on the ±4 cap are left out (they are
    // piled-up outliers and would otherwise attract components of their own). Initialised from the k-means fit.
    // BIC = −2·log-likelihood + parameters·ln(n); lower is better. k = 1 is allowed ("no separate groups").
    function wcGmmBic(data, k) {
      const d = data.useAlpha ? 2 : 1, X = data.X, N = data.pts.length;
      const CAP = 3.999, REG = 1e-3, MAXN = 2000;
      const all = [];
      for (let i = 0; i < N; i++) if (Math.abs(X[2 * i]) < CAP && (d === 1 || Math.abs(X[2 * i + 1]) < CAP)) all.push(i);
      const step = Math.max(1, all.length / MAXN);
      const idx = [];
      for (let t = 0; t < all.length; t += step) idx.push(all[Math.floor(t)]);
      const n = idx.length;
      if (n < 10 * k) return null;
      const xs = new Float64Array(n), ys = new Float64Array(n);
      idx.forEach((i, j) => { xs[j] = X[2 * i]; ys[j] = d === 2 ? X[2 * i + 1] : 0; });
      // init: responsibilities from the k-means labels
      const lab0 = wcFit(data, k).lab;
      const R = new Float64Array(n * k);
      idx.forEach((i, j) => { R[j * k + lab0[i]] = 1; });
      const w = new Float64Array(k), mx = new Float64Array(k), my = new Float64Array(k);
      const sxx = new Float64Array(k), sxy = new Float64Array(k), syy = new Float64Array(k);
      const mstep = () => {
        for (let c = 0; c < k; c++) {
          let nc = 0, ax = 0, ay = 0;
          for (let j = 0; j < n; j++) { const r = R[j * k + c]; nc += r; ax += r * xs[j]; ay += r * ys[j]; }
          nc = Math.max(nc, 1e-9);
          mx[c] = ax / nc; my[c] = ay / nc;
          let cxx = 0, cxy = 0, cyy = 0;
          for (let j = 0; j < n; j++) {
            const r = R[j * k + c], dx = xs[j] - mx[c], dy = ys[j] - my[c];
            cxx += r * dx * dx; cxy += r * dx * dy; cyy += r * dy * dy;
          }
          sxx[c] = cxx / nc + REG; sxy[c] = d === 2 ? cxy / nc : 0; syy[c] = d === 2 ? cyy / nc + REG : 1;
          w[c] = nc / n;
        }
      };
      const LOG2PI = Math.log(2 * Math.PI);
      const estep = () => {                                         // returns the log-likelihood
        let ll = 0;
        const lp = new Float64Array(k);
        for (let j = 0; j < n; j++) {
          let mxl = -Infinity;
          for (let c = 0; c < k; c++) {
            const dx = xs[j] - mx[c];
            let q, logdet;
            if (d === 2) {
              const det = Math.max(sxx[c] * syy[c] - sxy[c] * sxy[c], 1e-12), dy = ys[j] - my[c];
              q = (syy[c] * dx * dx - 2 * sxy[c] * dx * dy + sxx[c] * dy * dy) / det; logdet = Math.log(det);
            } else { q = dx * dx / sxx[c]; logdet = Math.log(sxx[c]); }
            lp[c] = Math.log(Math.max(w[c], 1e-300)) - 0.5 * (d * LOG2PI + logdet + q);
            if (lp[c] > mxl) mxl = lp[c];
          }
          let se = 0;
          for (let c = 0; c < k; c++) se += Math.exp(lp[c] - mxl);
          const lse = mxl + Math.log(se);
          for (let c = 0; c < k; c++) R[j * k + c] = Math.exp(lp[c] - lse);
          ll += lse;
        }
        return ll;
      };
      mstep();
      let ll = -Infinity;
      for (let it = 0; it < 80; it++) {                             // EM; stops when the log-likelihood settles
        const nl = estep();
        mstep();
        if (Math.abs(nl - ll) < 1e-5 * Math.abs(nl) + 1e-9) { ll = nl; break; }
        ll = nl;
      }
      const params = k * (d + d * (d + 1) / 2) + (k - 1);
      return { bic: -2 * ll + params * Math.log(n), n };
    }

    // Fit every k once and score it (silhouette for display, GMM-BIC for Auto); cached on the data object
    function wcAllK(data) {
      if (data.sil) return data.sil;
      const n = data.pts.length, sil = [], bic = [];
      for (let kk = 2; kk <= Math.min(WCLU_MAX_K, n - 1); kk++) sil.push([kk, wcSilhouette(data, wcFit(data, kk).lab, kk)]);
      for (let kk = 1; kk <= Math.min(WCLU_MAX_K, n - 1); kk++) {
        const g = wcGmmBic(data, kk);
        if (g && Number.isFinite(g.bic)) bic.push([kk, g.bic]);
      }
      data.sil = sil;
      data.bic = bic;
      return sil;
    }
    // ── Forecast cells (not used to build the groups; classified afterwards) ──
    // Same measure as history: (forecast ÷ weekday factor − trend forecast) ÷ trend forecast, mean per
    // calendar week. src = 'system' or 'influenced' (influenced falls back to system where 0 / missing,
    // i.e. not influenced). Always calendar weeks: the forecast horizon is a single future year.
    function wcFcSeries(type, dcp, dep, src) {
      const d = storeFor(type)[`dcp${dcp}_${dep}`];
      const out = new Map();
      if (!d || d.error) return out;
      const sys = d.system_forecast, inf = d.influenced_forecast, tf = d.trend_forecast;
      if (!sys?.dates || !tf?.dates) return out;
      const trAt = new Map(tf.dates.map((x, i) => [normDate(x), tf.values?.[i]]));
      const infAt = src === 'influenced' && inf?.dates ? new Map(inf.dates.map((x, i) => [normDate(x), inf.values?.[i]])) : null;
      const dowF = d.dow_factors || null;
      const acc = new Map();
      sys.dates.forEach((x, i) => {
        const day = normDate(x);
        if (!day) return;
        let v = sys.values?.[i], isInf = false;
        if (infAt) { const iv = infAt.get(day); if (iv != null && Number.isFinite(iv) && iv > 0) { isInf = Math.abs(iv - v) > 1e-9; v = iv; } }
        const tr = trAt.get(day);
        if (v == null || !Number.isFinite(v) || v === 0 || !(tr > 0)) return;
        const t = Date.parse(day + 'T00:00:00Z');
        const k = (new Date(t).getUTCDay() + 6) % 7;
        const f = dowF ? (dowF[k] ?? dowF[String(k)]) : 1;
        const rel = (v / (f > 0 ? f : 1) - tr) / tr;
        const wk = t - k * DAY;
        const e = acc.get(wk) || { s: 0, n: 0, inf: 0 };
        e.s += rel; e.n++; if (isInf) e.inf++; acc.set(wk, e);
      });
      acc.forEach((e, wk) => { if (e.n >= WCLU_MIN_DAYS) out.set(wk, { v: e.s / e.n, n: e.n, inf: e.inf }); });
      return out;
    }
    function wcFcPoints(data, src) {
      if (data.fcCache.has(src)) return data.fcCache.get(src);
      const pts = [];
      data.series.forEach((s, si) => {
        const L = wcFcSeries('lambda', s.dcp, s.dep, src);
        const A = data.useAlpha ? wcFcSeries('alpha', s.dcp, s.dep, src) : null;
        L.forEach((l, wk) => {
          const a = A ? A.get(wk) : null;
          if (A && !a) return;
          pts.push({ s: si, wk, L: l.v, A: a ? a.v : 0, nL: l.n, nA: a ? a.n : 0, inf: l.inf + (a ? a.inf : 0) > 0 });
        });
      });
      const weeks = [...new Set(pts.map(p => p.wk))].sort((a, b) => a - b);
      const out = { pts, weeks };
      data.fcCache.set(src, out);
      return out;
    }
    // Nearest centroid in the same standardised space as the history
    function wcClassify(data, fit, pts) {
      return pts.map(p => {
        const x = data.zL(p.L), y = data.useAlpha ? data.zA(p.A) : 0;
        let b = 0, bd = Infinity;
        for (let c = 0; c < fit.k; c++) {
          const dx = x - fit.C[2 * c], dy = y - fit.C[2 * c + 1], dd = dx * dx + dy * dy;
          if (dd < bd) { bd = dd; b = c; }
        }
        return b;
      });
    }

    // ── Fuzzy memberships (fuzzifier m = 2) on the existing k-means centres ──
    // u_c = (1/d_c²) / Σ_j (1/d_j²): each cell's share of every group, adding up to 1. The groups, their numbering
    // and the hard labels are unchanged; the centres are not re-fitted, so the largest membership is always the
    // nearest centre. Same standardised space as the clustering.
    function wcMembership(data, fit, pts) {
      const k = fit.k, U = new Float32Array(pts.length * k);
      pts.forEach((p, i) => {
        const x = data.zL(p.L), y = data.useAlpha ? data.zA(p.A) : 0;
        let sum = 0, exact = -1;
        for (let c = 0; c < k; c++) {
          const dx = x - fit.C[2 * c], dy = y - fit.C[2 * c + 1], d2 = dx * dx + dy * dy;
          if (d2 < 1e-12) { exact = c; break; }
          U[i * k + c] = 1 / d2; sum += 1 / d2;
        }
        for (let c = 0; c < k; c++) U[i * k + c] = exact >= 0 ? (c === exact ? 1 : 0) : U[i * k + c] / sum;
      });
      return U;
    }
    const wcTopU = (U, k, i) => { let m = 0; for (let c = 0; c < k; c++) m = Math.max(m, U[i * k + c]); return m; };
    // "G1 62% · G2 35%" (groups under 5% left out)
    function wcMemText(U, k, i) {
      const l = [];
      for (let c = 0; c < k; c++) if (U[i * k + c] >= 0.05) l.push([c, U[i * k + c]]);
      return l.sort((a, b) => b[1] - a[1]).map(([c, u]) => `G${c + 1} ${(u * 100).toFixed(0)}%`).join(' · ');
    }

    const WC_PALETTE = ['#b91c1c', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#db2777'];
    const wcWeekLabel = wk => wcState.week === 'woy' ? `ISO week ${wk}`
      : `week of ${new Date(wk).toISOString().slice(0, 10)}`;

    function renderWeekClusters() {
      const wrap = modalEl.querySelector('#wc-wrap');
      if (chartWc) { chartWc.destroy(); chartWc = null; }
      wrap.innerHTML = '';
      const info = html => makeInfo(html, { left: true, span: true });

      // ── Controls ──
      const field = (label, control, infoHtml) => {
        const f = mk('div', 'stl-wc-field');
        const l = mk('div', 'stl-wc-field__label');
        l.appendChild(doc().createTextNode(label));
        if (infoHtml) l.appendChild(info(infoHtml));
        f.append(l, control);
        return f;
      };
      const seg = (options, cur, onPick) => {
        const g = mk('div', 'stl-toggle-group stl-wc-toggle');
        options.forEach(([v, t]) => {
          const b = mk('button', cur === v ? 'active' : '', t);
          b.type = 'button';
          b.setAttribute('aria-pressed', cur === v ? 'true' : 'false');
          b.addEventListener('click', () => onPick(v));
          g.appendChild(b);
        });
        return g;
      };
      // Two parent boxes, side by side: data selection | colour
      const topBar = mk('div', 'stl-wc-top');
      const box = title => {
        const b = mk('div', 'stl-wc-box');
        const t = mk('div', 'stl-wc-box__title', title);
        b.appendChild(t);
        topBar.appendChild(b);
        return { b, t };
      };
      const boxA = box('Week & departure time');
      const boxB = box('Colour');
      const rowA = mk('div', 'stl-wc-controls');

      rowA.appendChild(field('Week',
        seg([['cal', 'Calendar week'], ['woy', 'Week of year']], wcState.week,
          v => { wcState.week = v; wcState.picked = null; renderWeekClusters(); }),
        '<b>Week of year</b><br>ISO weeks 1–53, each pooled over all years of history. ' +
          `A cell needs ${WCLU_MIN_DAYS_POOLED}+ observed days. Shows the recurring pattern: which weeks usually run above or below trend.<br><br>` +
        '<b>Calendar week</b> (default)<br>Each actual week of history on its own. ' +
          `A cell needs ${WCLU_MIN_DAYS}+ observed days. Shows one-off episodes (events, disruptions) as well as the recurring pattern.`));

      const depSel = mk('select', 'stl-wc-select');
      [['all', 'All'], ...allDeps.filter(d => d !== 'ALL').map(d => [d, depLabel(d)])].forEach(([v, t]) => {
        const o = mk('option', null, t); o.value = v; depSel.appendChild(o);
      });
      depSel.value = wcState.dep;
      depSel.addEventListener('change', () => { wcState.dep = depSel.value; wcState.picked = null; renderWeekClusters(); });
      rowA.appendChild(field('Departure time', depSel,
        '<b>Departure time filter</b><br>Shows only the rows, scatter points and table counts of one departure time. ' +
        'The groups are still calculated on <b>all</b> departure times, so Group numbers, colours and the colour scales stay the same ' +
        'and different departure times can be compared.'));

      // Forecast selector: placed in the heatmap header (it only affects the heatmap)
      const fcCtl = mk('div', 'stl-wc-headctl');
      fcCtl.appendChild(seg([['system', 'System'], ['influenced', 'Influenced']], wcState.fc, v => { wcState.fc = v; renderWeekClusters(); }));
      fcCtl.appendChild(info(
        '<b>System forecast</b><br>Each future week of the system forecast, measured like the history ' +
          '(forecast ÷ weekday factor − trend forecast) ÷ trend forecast, and given the group of the nearest group centre (heatmap only). ' +
          'Forecasts do not change the groups.<br><br>' +
        '<b>Influenced forecast</b><br>Same, on the influenced forecast. Days with no influence (0 or missing) use the system value. ' +
          'Cells where the influence moves the membership of any group by ' +
          `${FUZZY_SHIFT_MIN * 100}+ points compared with the system forecast are outlined in black.`));

      const kWrap = mk('div', 'stl-wc-k');
      const kIn = mk('input'); kIn.type = 'range'; kIn.min = '1'; kIn.max = String(WCLU_MAX_K);
      const kOut = mk('output');
      const auto = mk('label', 'stl-wc-auto');
      const autoIn = mk('input'); autoIn.type = 'checkbox'; autoIn.checked = wcState.autoK;
      auto.append(autoIn, doc().createTextNode('Auto'));
      const silOut = mk('span', 'stl-wc-pill');
      kIn.disabled = wcState.autoK;
      kIn.addEventListener('input', () => { kOut.textContent = kIn.value; });
      kIn.addEventListener('change', () => { wcState.k = +kIn.value; wcState.picked = null; renderWeekClusters(); });
      autoIn.addEventListener('change', () => { wcState.autoK = autoIn.checked; wcState.picked = null; renderWeekClusters(); });
      kWrap.append(kIn, kOut, auto, silOut);
      const groupsInfo = info(
        '<b>Number of groups</b><br><b>Auto</b> fits a <b>Gaussian mixture</b> (oval, possibly tilted groups that can overlap) with 1 to ' +
        WCLU_MAX_K + ' groups and keeps the one with the lowest <b>BIC</b> (fit quality penalised for every extra group). ' +
        'The badge shows how clearly the chosen number beats the next best (ΔBIC): above 10 strong · 2–10 positive · below 2 weak.');
      boxA.b.appendChild(rowA);

      const rowB = mk('div', 'stl-wc-controls');
      const fams = mk('div', 'stl-wc-fams');
      const fam = (cap, opts) => {
        const f = mk('div', 'stl-wc-fam');
        f.appendChild(mk('div', 'stl-wc-fam__cap', cap));
        f.appendChild(seg(opts, wcState.colorBy, v => { wcState.colorBy = v; renderWeekClusters(); }));
        return f;
      };
      fams.appendChild(fam('Clusters', [['group', 'Hard'], ['fuzzy', 'Fuzzy']]));
      {                                                              // number of groups, right after Hard / Fuzzy
        const f = mk('div', 'stl-wc-fam');
        const cap = mk('div', 'stl-wc-fam__cap', 'Groups');
        cap.style.display = 'flex'; cap.style.alignItems = 'center';
        cap.appendChild(groupsInfo);
        f.append(cap, kWrap);
        fams.appendChild(f);
      }
      fams.appendChild(fam('Value vs trend',
        [['lambda', 'Lambda'], ...(hasBothTypes ? [['alpha', 'Alpha']] : [])]));
      fams.appendChild(fam('Deviation vs history', [['devL', 'Lambda'], ...(hasBothTypes ? [['devA', 'Alpha']] : [])]));
      rowB.appendChild(fams);
      boxB.t.appendChild(info(
        '<b>Hard</b> (default)<br>Each cell is coloured by its cluster.<br><br>' +
        '<b>Fuzzy</b><br>Same groups, but each cell shows how clearly it belongs. The cell is split top to bottom in proportion to its ' +
          'membership of each group (Group 1 at the top, then 2, 3…), in the true group colours: a clear cell is one solid colour, a week ' +
          `between two groups shows both. Groups under ${FUZZY_BAND_MIN * 100}% are not drawn. Hover shows all memberships. ` +
          'Memberships use fuzzifier m = 2 on the existing group centres, so the groups and their numbers do not change.<br><br>' +
        '<b>Lambda / Alpha</b><br>Each cell coloured by its % vs trend, blue (lowest) → white (on trend) → red (highest). Centred on 0, ' +
          'range = 2nd/98th percentile of history. Groups, table and Auto still work.<br><br>' +
        '<b>Deviation vs history</b><br>How unusual each week is for <b>that series at that time of year</b>: ' +
          'z = (value − historical mean of the same ISO week) ÷ historical σ. White = normal for that week; red = higher than history ' +
          'suggests; blue = lower. Full colour at |z| ≥ 3.<br>' +
          '<b>Forecast cells</b> use the same calculation as the Influence Triage tab (Weekly Seasonality band), so the two agree. ' +
          `Cells where the influence moves the week outside the band (|z| > ${TRIAGE_K}) while the system was inside are outlined in black.<br>` +
          '<b>History cells</b> (calendar week only) compare each week with the mean and σ of the same ISO week across all years of that series; ' +
          'grey = fewer than 3 years for that week. In Week of year, history cells are already the average, so they are grey.<br>' +
          'Unreliable series are grey; Caution series are indicative.'));
      boxB.b.appendChild(rowB);
      wrap.appendChild(topBar);

      // ── Data + fit (first time per week mode: paint a message, then compute) ──
      if (!wcCache.has(`${wcState.week}`) && !wrap.dataset.busy) {
        wrap.dataset.busy = '1';
        const ld = mk('div', 'stl-wc-loading'); ld.append(mk('span', 'stl-wc-spin'), doc().createTextNode('Computing week clusters…')); wrap.appendChild(ld);
        hostWin().setTimeout(() => { wcAllK(wcPoints()); delete wrap.dataset.busy; renderWeekClusters(); }, 30);
        return;
      }
      const data = wcPoints();
      const n = data.pts.length;
      if (n < 20) { wrap.appendChild(mk('div', 'stl-empty-state', 'Not enough observed weeks to cluster.')); return; }
      const sil = wcAllK(data);
      const bic = data.bic || [];
      let k = Math.max(1, Math.min(wcState.k, WCLU_MAX_K));
      if (wcState.autoK) {
        if (bic.length) k = bic.reduce((a, b) => (b[1] < a[1] ? b : a))[0];   // lowest BIC
        else { const best = Math.max(...sil.map(s => s[1])); k = sil.find(s => s[1] >= best - 0.01)[0]; }   // fallback
        wcState.k = k;
      }
      const fit = wcFit(data, k);
      const { lab } = fit;
      const fcSys = wcFcPoints(data, 'system');
      const fc = wcState.fc === 'influenced' ? wcFcPoints(data, 'influenced') : fcSys;
      const fcLab = wcClassify(data, fit, fc.pts);
      const Uh = fit.U || (fit.U = wcMembership(data, fit, data.pts));   // fuzzy memberships: history
      const Uf = wcMembership(data, fit, fc.pts);                         // … forecast being shown
      const sysIdx = new Map();
      const Us = wcState.fc === 'influenced' ? wcMembership(data, fit, fcSys.pts) : null;
      if (Us) fcSys.pts.forEach((p, i) => sysIdx.set(`${p.s}|${p.wk}`, i));
      const fcName = wcState.fc === 'influenced' ? 'Influenced forecast' : 'System forecast';
      kIn.value = String(k); kOut.textContent = String(k);
      const sv = (sil.find(s => s[0] === k) || [])[1];
      const bk = bic.find(b => b[0] === k);
      const bTable = bic.length
        ? 'BIC by number of groups (lower is better):\n' + bic.map(([kk, b]) => `${kk}: ${b.toFixed(0)}${kk === k ? '  ◀' : ''}`).join('\n')
        : 'BIC not available';
      const sTable = 'Silhouette by number of groups:\n' + sil.map(([kk, s]) => `${kk}: ${s.toFixed(3)}${kk === k ? '  ◀' : ''}`).join('\n');
      if (bk) {
        const others = bic.filter(b => b[0] !== k).map(b => b[1]);
        const dB = others.length ? Math.min(...others) - bk[1] : Infinity;   // > 0: this k is the BIC best by dB
        const strength = dB > 10 ? 'strong' : dB > 2 ? 'positive' : dB >= 0 ? 'weak' : 'not BIC best';
        silOut.textContent = (k === 1 ? 'BIC: no separate groups' : `BIC · ${strength}`) + (sv != null ? ` · silh. ${sv.toFixed(2)}` : '');
        silOut.className = 'stl-wc-pill stl-wc-pill--' + (dB > 10 ? 'ok' : dB > 2 ? 'warn' : 'bad');
        silOut.title = bTable + `\n\nΔBIC to the next best: ${Number.isFinite(dB) ? dB.toFixed(1) : '—'} (>10 strong · 2–10 positive · <2 weak)\n\n` + sTable;
      } else if (sv != null) {
        silOut.textContent = `Silhouette ${sv.toFixed(2)} · ${sv >= 0.5 ? 'clear' : sv >= 0.25 ? 'reasonable' : 'weak'}`;
        silOut.className = 'stl-wc-pill stl-wc-pill--' + (sv >= 0.5 ? 'ok' : sv >= 0.25 ? 'warn' : 'bad');
        silOut.title = sTable;
      }
      modalEl.querySelector('#wc-subtitle').textContent =
        `— ${data.useAlpha ? 'Lambda + Alpha' : 'Lambda only (Alpha was not run)'} · ${wcState.week === 'woy' ? 'week of year' : 'calendar week'} · ${fcName.toLowerCase()}`;

      // ── Departure-time filter: display only (groups were fitted on every series) ──
      if (wcState.dep !== 'all' && !data.series.some(x => x.dep === wcState.dep)) wcState.dep = 'all';
      const rowOf = new Array(data.series.length).fill(-1), visSeries = [];
      data.series.forEach((x, i) => { if (wcState.dep === 'all' || x.dep === wcState.dep) { rowOf[i] = visSeries.length; visSeries.push(i); } });
      const visHist = [];                                          // history point indices that are shown
      data.pts.forEach((p, i) => { if (rowOf[p.s] >= 0) visHist.push(i); });
      const nVis = visHist.length;
      let nFcVis = 0;
      fc.pts.forEach(p => { if (rowOf[p.s] >= 0) nFcVis++; });
      if (wcState.dep !== 'all') modalEl.querySelector('#wc-subtitle').textContent += ` · showing ${depLabel(wcState.dep)} only (${visSeries.length} series)`;

      // ── Group stats (raw % vs trend) ──
      const G = Array.from({ length: k }, () => ({ n: 0, L: [], A: [], dcp: new Map(), dep: new Map(), wk: new Map(), nf: 0, moved: 0, amb: 0 }));
      data.pts.forEach((p, i) => {
        if (rowOf[p.s] < 0) return;
        const gg = G[lab[i]], s = data.series[p.s];
        gg.n++; gg.L.push(p.L); gg.A.push(p.A);
        if (wcTopU(Uh, k, i) < FUZZY_AMBIG) gg.amb++;
        gg.dcp.set(s.dcp, (gg.dcp.get(s.dcp) || 0) + 1);
        gg.dep.set(s.dep, (gg.dep.get(s.dep) || 0) + 1);
        gg.wk.set(p.wk, (gg.wk.get(p.wk) || 0) + 1);
      });
      fc.pts.forEach((p, i) => {
        const vis = rowOf[p.s] >= 0;
        if (vis) G[fcLab[i]].nf++;
        p.moved = false; p.shift = 0; p.sysGroup = null; p.sysTopU = 0;
        const si = Us ? sysIdx.get(`${p.s}|${p.wk}`) : undefined;
        if (si !== undefined) {                                      // biggest change in any group's membership vs the system forecast
          let sh = 0, top = 0;
          for (let c = 0; c < k; c++) {
            sh = Math.max(sh, Math.abs(Uf[i * k + c] - Us[si * k + c]));
            if (Us[si * k + c] > Us[si * k + top]) top = c;
          }
          p.shift = sh; p.sysGroup = top; p.sysTopU = Us[si * k + top]; p.moved = sh >= FUZZY_SHIFT_MIN;
        }
        if (p.moved && vis) { G[fcLab[i]].moved++; }
      });
      const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
      const colour = c => WC_PALETTE[c % WC_PALETTE.length];
      const cal = wcState.week === 'cal';                            // calendar week (vs week of year)
      const cb = wcState.colorBy;
      const fuzzy = cb === 'fuzzy';
      // Fuzzy cell: bands top→bottom in group order, height = membership (groups under FUZZY_BAND_MIN dropped, rest renormalised)
      const drawBands = (ctx2, x, y, w, h, U, i) => {
        const use = []; let tot = 0;
        for (let c = 0; c < k; c++) { const u = U[i * k + c]; if (u >= FUZZY_BAND_MIN) { use.push([c, u]); tot += u; } }
        if (!use.length) { let b = 0; for (let c = 1; c < k; c++) if (U[i * k + c] > U[i * k + b]) b = c; use.push([b, 1]); tot = 1; }
        let cum = 0;
        use.forEach(([c, u], j) => {
          const y0 = y + h * cum / tot; cum += u;
          const y1 = y + h * cum / tot;
          ctx2.fillStyle = colour(c);
          ctx2.fillRect(x, y0, w, (y1 - y0) + (j < use.length - 1 ? 0.5 : 0));   // tiny overlap hides anti-aliasing seams
        });
      };
      const devKey = cb === 'devL' ? 'L' : cb === 'devA' && data.useAlpha ? 'A' : null;
      const gKey = devKey ? null : cb === 'alpha' && data.useAlpha ? 'A' : cb === 'lambda' ? 'L' : null;
      const spread = key => {
        const v = data.pts.map(p => p[key]).sort((a, b) => a - b);
        const q = f => v[Math.floor(f * (v.length - 1))];
        return Math.max(Math.abs(q(0.02)), Math.abs(q(0.98))) || 1;
      };
      const gMax = gKey ? spread(gKey) : 1;
      const divRgb = (x, max) => {                                  // blue → white → red
        const t = Math.max(-1, Math.min(1, x / max)), k2 = Math.abs(t);
        const [r, g, b] = t < 0 ? [37, 99, 235] : [220, 38, 38];
        return `rgb(${Math.round(255 + (r - 255) * k2)},${Math.round(255 + (g - 255) * k2)},${Math.round(255 + (b - 255) * k2)})`;
      };
      const grad = x => divRgb(x, gMax);
      // ── Deviation vs history (z per ISO week) ──
      const DEV_MAX = 3, DEV_NA = '#e2e8f0';
      const devType = devKey === 'A' ? 'alpha' : 'lambda';
      const isoOf = wk => isoWeekYear(new Date(wk).toISOString().slice(0, 10)).week;
      // Forecast: same as Influence Triage — relative weekly seasonality, derived vs historical mean ± σ
      const devFcCache = new Map();
      const devFcSeries = si => {
        if (devFcCache.has(si)) return devFcCache.get(si);
        const sr = data.series[si];
        const d = storeFor(devType)[`dcp${sr.dcp}_${sr.dep}`];
        const ass = assessFor(devType, sr.dcp, sr.dep);
        let out = null;
        if (d && !d.error && ass.level !== 'bad') {
          const root = d.relative_weekly_seasonality || d.weekly_seasonality;
          out = { mean: wkMap(root?.historical, 'mean'), sd: wkMap(root?.historical, 'std'),
                  sys: wkMap(root?.forecast_derived, 'mean'), inf: wkMap(root?.influenced_derived, 'mean'),
                  indicative: ass.level === 'caution' || ass.level === 'unknown' };
        }
        devFcCache.set(si, out);
        return out;
      };
      const devFc = p => {
        const S = devFcSeries(p.s);
        if (!S) return null;
        const w = isoOf(p.wk), m = S.mean[w], sd = S.sd[w];
        if (m == null || !(sd > 0)) return null;
        const sv = S.sys[w], iv = S.inf[w] ?? sv;
        const zs = sv == null ? null : (sv - m) / sd, zi = iv == null ? null : (iv - m) / sd;
        return { w, m, sd, zs, zi, z: wcState.fc === 'influenced' ? zi : zs, indicative: S.indicative };
      };
      // History (calendar week): each week vs the same ISO week across the series' years, own measure (% vs trend)
      const devHist = new Map();                                    // point index → { z, m, sd, n }
      if (devKey && cal) {
        const groupsH = new Map();
        data.pts.forEach((p, i) => {
          const hk = holWeekKey(p.wk);
          const key = `${p.s}|${hk ? hk.key : isoOf(p.wk)}`;
          if (!groupsH.has(key)) groupsH.set(key, []);
          groupsH.get(key).push(i);
        });
        groupsH.forEach(idx => {
          if (idx.length < 3) return;
          const v = idx.map(i => data.pts[i][devKey]);
          const m = v.reduce((a, b) => a + b, 0) / v.length;
          const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
          if (!(sd > 0)) return;
          idx.forEach(i => devHist.set(i, { z: (data.pts[i][devKey] - m) / sd, m, sd, n: v.length }));
        });
      }
      const histIndex = new Map(data.pts.map((p, i) => [p, i]));
      const devTip = (p, isFc) => {
        if (!devKey) return '';
        const nm = devKey === 'A' ? 'Alpha' : 'Lambda';
        if (isFc) {
          const r = devFc(p);
          if (!r) return `\n${nm} deviation: not assessed (unreliable series or no band for this week)`;
          return `\n${nm} vs history, ISO week ${r.w}: band ${r.m.toFixed(3)} ± ${r.sd.toFixed(3)}` +
            `\n  system z = ${r.zs == null ? '—' : r.zs.toFixed(2)} · influenced z = ${r.zi == null ? '—' : r.zi.toFixed(2)}` +
            (r.indicative ? '\n  (indicative: Caution series)' : '') +
            (holWeekKey(p.wk) ? `\n  ${holWeekLabel(holWeekKey(p.wk))} week: this band is by ISO week and is not holiday-aligned` : '');
        }
        const h = devHist.get(histIndex.get(p));
        if (!h) return `\n${nm} deviation: ${cal ? 'fewer than 3 years for this ISO week' : 'n/a in Week of year (cell is the average)'}`;
        const hk = holWeekKey(p.wk);
        return `\n${nm} vs same ${hk ? `holiday week (${holWeekLabel(hk)})` : 'ISO week'} in ${h.n} years: mean ${fmtPct(h.m)} ± ${(h.sd * 100).toFixed(1)}% · z = ${h.z.toFixed(2)}`;
      };
      const devOutside = p => {                                     // influence moves outside the band (Triage 'out')
        if (!devKey || wcState.fc !== 'influenced') return false;
        const r = devFc(p);
        return !!r && r.zi != null && r.zs != null && Math.abs(r.zi) > TRIAGE_K && Math.abs(r.zs) <= TRIAGE_K;
      };

      const cellColour = (p, grp, isFc) => {
        if (devKey) {
          if (isFc) { const r = devFc(p); return r && r.z != null ? divRgb(r.z, DEV_MAX) : DEV_NA; }
          const h = devHist.get(histIndex.get(p));
          return h ? divRgb(h.z, DEV_MAX) : DEV_NA;
        }
        if (gKey) return grad(p[gKey]);
        return colour(grp);
      };
      const valColour = p => grad(p[gKey]);

      // ── Layout: heatmap (left) | Lambda vs Alpha scatter (right) ──
      const card = (title, sub) => {
        const c = mk('div', 'stl-wc-card');
        const h = mk('div', 'stl-wc-card__head');
        h.appendChild(mk('span', 'stl-wc-card__title', title));
        if (sub) h.appendChild(mk('span', 'stl-wc-card__sub', sub));
        const b = mk('div', 'stl-wc-card__body');
        c.append(h, b);
        return { c, b, h };
      };

      // Heatmap card
      const heatCard = card('Heatmap', 'one row per DCP × departure time · one column per week');
      // Drawing tools (calendar week only): a shape drawn on one year is repeated on every other year at the same ISO weeks
      const drawCtl = mk('div', 'stl-wc-drawctl');
      const drawBtns = {};
      let syncDrawUi = () => {};
      if (cal) {
        const tg = mk('div', 'stl-toggle-group stl-wc-toggle');
        [['pen', '✎ Free'], ['ellipse', '◯ Circle']].forEach(([v, t]) => {
          const b = mk('button', '', t);
          b.type = 'button';
          b.title = 'Draw on the heatmap; the shape is repeated on every year at the same ISO weeks. Click again (or Esc / right-click) to stop drawing.';
          b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
          b.addEventListener('click', e => {
            e.preventDefault(); e.stopPropagation();
            wcState.draw.tool = wcState.draw.tool === v ? null : v;
            syncDrawUi();
            b.blur();
          });
          drawBtns[v] = b;
          tg.appendChild(b);
        });
        const clr = mk('button', 'stl-wc-drawbtn', 'Clear'); clr.type = 'button';
        clr.addEventListener('click', () => { wcState.draw.shapes = []; paintDrawings(); });
        drawCtl.append(mk('span', 'stl-wc-drawctl__cap', 'Draw'), tg, clr);
        heatCard.h.appendChild(drawCtl);
      }
      heatCard.h.appendChild(fcCtl);
      heatCard.c.classList.add('stl-wc-card--pop');
      heatCard.b.classList.add('stl-wc-card__body--flush');
      const heat = mk('div', 'stl-wc-heat');
      const cv = mk('canvas');
      modalEl.querySelectorAll('.stl-wc-tip').forEach(t => t.remove());   // stale tooltip from a previous render
      const tip = mk('div', 'stl-wc-tip');
      const ov = mk('canvas', 'stl-wc-ov');                         // drawing overlay (calendar week)
      heat.append(cv, ov);
      modalEl.appendChild(tip);
      heatCard.b.appendChild(heat);
      const lg = mk('div', 'stl-wc-legend');
      const lgItem = (cls, text) => { const it = mk('span', 'stl-wc-legend__i'); it.appendChild(mk('i', cls)); it.appendChild(doc().createTextNode(text)); lg.appendChild(it); };
      if (nFcVis) lgItem('stl-wc-g-front', cal ? 'History → forecast boundary (per row)' : 'History | forecast');
      if (cal) lgItem('stl-wc-g-year', 'New year');
      if (wcState.fc === 'influenced' && nFcVis) {
        lgItem('stl-wc-g-out', devKey ? `Influence moves the week outside the band (|z| > ${TRIAGE_K})`
                                       : `Influence shifts group membership by ${FUZZY_SHIFT_MIN * 100}+ points`);
      }
      lgItem('stl-wc-g-none', 'Blank = too few observed days');
      heatCard.c.appendChild(lg);

      // Colour scale in the heatmap legend (replaces the former colour-key box)
      const keyCanvas = (w2, h2) => {
        const c2 = mk('canvas');
        const d2 = hostWin().devicePixelRatio || 1;
        c2.width = w2 * d2; c2.height = h2 * d2; c2.style.width = w2 + 'px'; c2.style.height = h2 + 'px';
        const x2 = c2.getContext('2d'); x2.scale(d2, d2);
        return [c2, x2];
      };
      const scaleItem = (lo, mid, hi, text) => {
        const it = mk('span', 'stl-wc-legend__i stl-wc-legend__scale');
        const box = mk('span', 'stl-wc-lgscale');
        box.appendChild(mk('span', 'stl-wc-grad'));
        const ends = mk('span', 'stl-wc-ends');
        ends.append(mk('span', null, lo), mk('span', null, mid), mk('span', null, hi));
        box.appendChild(ends);
        it.append(box, doc().createTextNode(text));
        return it;
      };
      let scaleEl = null;
      if (fuzzy) {
        const kw = 14, kh = 12, ks = [[1, 0], [0.8, 0.2], [0.5, 0.5], [0.2, 0.8], [0, 1]];
        const [kc, kx] = keyCanvas(ks.length * (kw + 2), kh);
        ks.forEach(([a1, b1], j) => {
          kx.fillStyle = colour(0); kx.fillRect(j * (kw + 2), 0, kw, kh * a1 + (b1 ? 0.5 : 0));
          kx.fillStyle = colour(1); kx.fillRect(j * (kw + 2), kh * a1, kw, kh * b1);
        });
        scaleEl = mk('span', 'stl-wc-legend__i stl-wc-legend__scale');
        scaleEl.append(kc, doc().createTextNode(
          `Fuzzy: each cell is split top to bottom by its membership of every group (shown: Group 1 / Group 2); groups under ${FUZZY_BAND_MIN * 100}% are not drawn`));
      } else if (devKey) {
        scaleEl = scaleItem(`z −${DEV_MAX}`, '0', `+${DEV_MAX}`,
          `${devKey === 'A' ? 'Alpha' : 'Lambda'} vs the same ISO week in history · grey = not assessed (unreliable series, or fewer than 3 years)`);
      } else if (gKey) {
        scaleEl = scaleItem(fmtPct(-gMax), '0%', fmtPct(gMax),
          `${gKey === 'A' ? 'Alpha' : 'Lambda'} vs trend · values beyond the range are capped`);
      }
      if (scaleEl) lg.insertBefore(scaleEl, lg.firstChild);

      // Scatter card
      const scatCard = card('Lambda vs Alpha', 'history · one point per cell');
      const scat = mk('div', 'stl-wc-scatter');
      const scv = mk('canvas'); scat.appendChild(scv);
      scatCard.b.appendChild(scat);

      const main = mk('div', 'stl-wc-main');
      const colL = mk('div', 'stl-wc-col'), colR = mk('div', 'stl-wc-col stl-wc-side');
      colL.appendChild(heatCard.c);
      if (data.useAlpha) { colR.appendChild(scatCard.c); main.append(colL, colR); }
      else { main.style.gridTemplateColumns = 'minmax(0, 1fr)'; main.append(colL); }
      wrap.appendChild(main);

      const LABEL_W = 104, HEAD_H = 24, CELL_H = 10;
      const nS = visSeries.length;
      // Calendar week: history and forecast share one time axis, so each row's forecast starts right after
      // its own history. Week of year: history block, gap, forecast block.
      const axis = cal ? [...new Set([...data.weeks, ...fc.weeks])].sort((a, b) => a - b) : null;
      // Week of year: one forecast column per ISO week, 1 → 53, like the history block. When the horizon holds the
      // same ISO week twice (e.g. W49 this year and next), the nearest one is shown (both remain in Calendar week).
      const fcIsoW = w => isoWeekYear(new Date(w).toISOString().slice(0, 10)).week;
      const fcByIso = new Map();
      if (!cal) fc.weeks.forEach(w => { const iw = fcIsoW(w); if (!fcByIso.has(iw) || w < fcByIso.get(iw)) fcByIso.set(iw, w); });
      const fcCols = [...fcByIso.keys()].sort((a, b) => a - b).map(iw => fcByIso.get(iw));
      const nW = cal ? axis.length : data.weeks.length, nF = cal ? 0 : fcCols.length;
      const GAP = !cal && fc.weeks.length ? 10 : 0;                  // space for the black frontier line
      const cellW = Math.max(3, ((heat.clientWidth || 700) - LABEL_W - GAP) / Math.max(1, nW + nF));   // fill the box width exactly (scrolls only below 3 px per week)
      const X0F = cal ? Infinity : LABEL_W + nW * cellW + GAP;      // x where the forecast block starts (woy)
      const W = cal ? LABEL_W + nW * cellW : X0F + nF * cellW, H = HEAD_H + nS * CELL_H;
      const dpr = hostWin().devicePixelRatio || 1;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px';
      const ctx = cv.getContext('2d');
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      {                                                              // faint banding per DCP block: rows are easier to follow
        let blk = -1, lastD = null;
        visSeries.forEach((si0, i) => {
          const d0 = data.series[si0].dcp;
          if (d0 !== lastD) { blk++; lastD = d0; }
          if (blk % 2) { ctx.fillStyle = '#f6f8fb'; ctx.fillRect(LABEL_W, HEAD_H + i * CELL_H, W - LABEL_W, CELL_H); }
        });
        ctx.fillStyle = '#e2e8f0'; ctx.fillRect(0, HEAD_H - 1, W, 1);
      }
      const wIdx = new Map((cal ? axis : data.weeks).map((w, i) => [w, i]));
      const cell = new Map();                                       // "s|wi" → point index
      data.pts.forEach((p, i) => {
        const row = rowOf[p.s];
        if (row < 0) return;
        const wi = wIdx.get(p.wk);
        cell.set(`${row}|${wi}`, i);
        ctx.fillStyle = cellColour(p, lab[i], false);
        ctx.globalAlpha = wcState.picked == null || wcState.picked === lab[i] ? 1 : 0.12;
        if (fuzzy) drawBands(ctx, LABEL_W + wi * cellW, HEAD_H + row * CELL_H, cellW - (cellW > 4 ? 1 : 0), CELL_H - 1, Uh, i);
        else ctx.fillRect(LABEL_W + wi * cellW, HEAD_H + row * CELL_H, cellW - (cellW > 4 ? 1 : 0), CELL_H - 1);
      });
      // Forecast cells: woy = separate block right of the frontier; cal = same axis, after each row's history
      const fIdx = new Map((cal ? axis : fcCols).map((w, i) => [w, i]));
      const fcell = new Map();                                      // "s|fi" → forecast point index
      const cw = cellW - (cellW > 4 ? 1 : 0);
      const bound = new Array(nS).fill(null);                       // cal: column where each row's forecast starts
      fc.pts.forEach((p, i) => {
        const row = rowOf[p.s];
        if (row < 0) return;
        const fi = fIdx.get(p.wk);
        if (fi == null) return;                                     // woy: repeated ISO week beyond the nearest one
        if (cal) {
          if (cell.has(`${row}|${fi}`)) return;                     // week already has history (current week): history wins
          if (bound[row] == null || fi < bound[row]) bound[row] = fi;
        }
        fcell.set(`${row}|${fi}`, i);
        const x = (cal ? LABEL_W : X0F) + fi * cellW, y = HEAD_H + row * CELL_H;
        ctx.globalAlpha = wcState.picked == null || wcState.picked === fcLab[i] ? 1 : 0.12;
        ctx.fillStyle = cellColour(p, fcLab[i], true);
        if (fuzzy) drawBands(ctx, x, y, cw, CELL_H - 1, Uf, i);
        else ctx.fillRect(x, y, cw, CELL_H - 1);
        if (devKey ? devOutside(p) : p.moved) { ctx.globalAlpha = 1; ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, CELL_H - 2); }
      });
      ctx.globalAlpha = 1;
      // New-year lines (calendar week): 1 px solid black at the left edge of the first week of each (ISO) year.
      // Drawn in the 1 px gap between columns, so no cell is painted over.
      const yearAt = new Map();                                      // axis column → year starting there
      if (cal) {
        let prevY = null;
        axis.forEach((w, i) => {
          const yr = new Date(w + 3 * DAY).getUTCFullYear();         // ISO year = year of the week's Thursday
          if (prevY === null || yr !== prevY) yearAt.set(i, yr);
          prevY = yr;
        });
        ctx.fillStyle = '#000';
        yearAt.forEach((yr, i) => { if (i > 0) ctx.fillRect(LABEL_W + i * cellW - (cellW > 4 ? 1 : 0), HEAD_H - 1, 1, H - HEAD_H + 1); });
      }
      if (cal) {
        // Frontier: per row, a black line between the last history week and the first forecast week,
        // joined row to row into one stepped line
        ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.lineCap = 'square';
        ctx.beginPath();
        let prevX = null;
        bound.forEach((b, si) => {
          const y0 = HEAD_H + si * CELL_H, y1 = y0 + CELL_H;
          if (b == null) { prevX = null; return; }
          const x = LABEL_W + b * cellW - 0.5;
          if (prevX == null) ctx.moveTo(x, y0);
          else if (prevX !== x) { ctx.lineTo(prevX, y0); ctx.lineTo(x, y0); }
          ctx.lineTo(x, y1);
          prevX = x;
        });
        ctx.stroke();
      }
      if (!cal && fc.weeks.length) {                                // frontier: history | forecast
        const xf = LABEL_W + nW * cellW + GAP / 2;
        ctx.fillStyle = '#000';
        ctx.fillRect(xf - 1, 0, 2, H);
        ctx.font = 'bold 9px -apple-system, Segoe UI, sans-serif'; ctx.textBaseline = 'alphabetic';
        ctx.fillText('History', Math.max(LABEL_W, xf - 44), 9);
        ctx.fillText(wcState.fc === 'influenced' ? 'Influenced' : 'System', xf + 4, 9);
      }
      ctx.textBaseline = 'middle';
      let lastDcp = null;
      visSeries.forEach((si0, i) => {
        const s2 = data.series[si0];
        const y = HEAD_H + i * CELL_H;
        if (s2.dcp !== lastDcp && i) { ctx.fillStyle = '#94a3b8'; ctx.fillRect(0, y - 0.5, W, 1); }
        lastDcp = s2.dcp;
        const a1 = `DCP ${s2.dcp}`;
        ctx.font = 'bold 9px -apple-system, Segoe UI, sans-serif'; ctx.fillStyle = '#334155';
        ctx.fillText(a1, 4, y + CELL_H / 2);
        const w1 = ctx.measureText(a1).width;
        ctx.font = '9px -apple-system, Segoe UI, sans-serif'; ctx.fillStyle = '#64748b';
        ctx.fillText(` · ${depLabel(s2.dep)}`.slice(0, 14), 4 + w1, y + CELL_H / 2);
      });
      ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#64748b';
      let lastLbl = null;
      (cal ? axis : data.weeks).forEach((w, i) => {
        let lbl = null;
        if (wcState.week === 'woy') { if (w === 1 || w % 4 === 0) lbl = String(w); }
        else if (yearAt.has(i)) { lbl = String(yearAt.get(i)); lastLbl = 'Jan'; }
        else { const d = new Date(w); const L = MONTHS[d.getUTCMonth()];
          if (d.getUTCMonth() !== 0 && L !== lastLbl && d.getUTCDate() <= 7) { lbl = L; lastLbl = L; } }
        if (lbl) ctx.fillText(lbl, LABEL_W + i * cellW, HEAD_H - 6);
      });
      fcCols.forEach((w, i) => {
        const iw = fcIsoW(w);
        if (iw === 1 || iw % 4 === 0) ctx.fillText(String(iw), X0F + i * cellW, HEAD_H - 6);
      });
      // ── Drawing overlay: shapes are stored in "weeks since ISO week 1 of their year" × row units,
      // then painted once per year present on the axis, so the same shape lands on the homologous weeks ──
      const WK_MS = 7 * DAY;
      const drIsoW1 = y => { const j4 = Date.UTC(y, 0, 4); return j4 - ((new Date(j4).getUTCDay() + 6) % 7) * DAY; };
      const drIsoYr = t => new Date(t + 3 * DAY).getUTCFullYear();
      const axT0 = cal && axis.length ? axis[0] : 0;
      const drColOfT = t => (t - axT0) / WK_MS;                           // fractional column (axis is weekly)
      const drTOfCol = c => axT0 + c * WK_MS;
      const drYears = cal && axis.length ? [...new Set(axis.map(drIsoYr))] : [];
      if (cal && axis.length) { drYears.unshift(drYears[0] - 1); drYears.push(drYears[drYears.length - 1] + 1); }  // shapes spilling over a year edge
      const drRowSig = visSeries.map(si0 => `${data.series[si0].dcp}|${data.series[si0].dep}`).join(',');
      if (wcState.draw.sig !== drRowSig) { wcState.draw.shapes = []; wcState.draw.sig = drRowSig; }   // rows changed: old shapes no longer apply
      ov.width = Math.round(W * dpr); ov.height = Math.round(H * dpr); ov.style.width = W + 'px'; ov.style.height = H + 'px';
      const drCtx = ov.getContext('2d');
      const drToLocal = (x, y) => {                                   // canvas px → { yr, dx (weeks since ISO week 1), ry (rows) }
        const t = drTOfCol((x - LABEL_W) / cellW), yr = drIsoYr(t);
        return { yr, dx: (t - drIsoW1(yr)) / WK_MS, ry: (y - HEAD_H) / CELL_H };
      };
      const drToPx = (yr, q) => [LABEL_W + drColOfT(drIsoW1(yr) + q.dx * WK_MS) * cellW, HEAD_H + q.ry * CELL_H];
      const DR_COL = '#000';
      const drStroke = (sh, yr, primary) => {
        const P = sh.pts.map(q => drToPx(yr, q));
        drCtx.save();
        drCtx.strokeStyle = DR_COL; drCtx.lineWidth = 2; drCtx.lineCap = 'round'; drCtx.lineJoin = 'round';
        drCtx.globalAlpha = primary ? 1 : 0.85;
        if (!primary) drCtx.setLineDash([5, 3]);
        drCtx.beginPath();
        if (sh.kind === 'ellipse' && P.length >= 2) {
          const [[x1, y1], [x2, y2]] = [P[0], P[P.length - 1]];
          drCtx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max(1, Math.abs(x2 - x1) / 2), Math.max(1, Math.abs(y2 - y1) / 2), 0, 0, 2 * Math.PI);
        } else {
          P.forEach(([x, y], i) => (i ? drCtx.lineTo(x, y) : drCtx.moveTo(x, y)));
        }
        drCtx.stroke();
        drCtx.restore();
      };
      const paintDrawings = (live) => {
        drCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drCtx.clearRect(0, 0, W, H);
        drCtx.save();
        drCtx.beginPath(); drCtx.rect(LABEL_W, HEAD_H, W - LABEL_W, H - HEAD_H); drCtx.clip();
        [...wcState.draw.shapes, ...(live ? [live] : [])].forEach(sh =>
          drYears.forEach(yr => drStroke(sh, yr, yr === sh.yr)));
        drCtx.restore();
      };
      syncDrawUi = () => {
        const tool = wcState.draw.tool;
        Object.entries(drawBtns).forEach(([v, b]) => b.classList.toggle('active', v === tool));
        ov.style.pointerEvents = tool ? 'auto' : 'none';
        ov.style.cursor = tool ? 'crosshair' : 'default';
        cv.style.cursor = tool ? 'crosshair' : 'pointer';
        if (tool) tip.style.display = 'none';
      };
      if (cal) {
        let cur = null;
        const pos = e => { const r = ov.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
        ov.addEventListener('pointerdown', e => {
          if (!wcState.draw.tool) return;
          e.preventDefault();
          const [x, y] = pos(e);
          const a = drToLocal(x, y);
          cur = { kind: wcState.draw.tool, yr: a.yr, pts: [{ dx: a.dx, ry: a.ry }] };
          ov.setPointerCapture(e.pointerId);
        });
        ov.addEventListener('pointermove', e => {
          if (!cur) return;
          const [x, y] = pos(e);
          const t = drTOfCol((x - LABEL_W) / cellW);
          const q = { dx: (t - drIsoW1(cur.yr)) / WK_MS, ry: (y - HEAD_H) / CELL_H };   // keep the anchor year of the first point
          if (cur.kind === 'pen') cur.pts.push(q); else cur.pts[1] = q;
          paintDrawings(cur);
        });
        const end = () => {
          if (!cur) return;
          if (cur.pts.length >= 2) wcState.draw.shapes.push(cur);
          cur = null;
          paintDrawings();
        };
        ov.addEventListener('pointerup', end);
        ov.addEventListener('contextmenu', e => { e.preventDefault(); wcState.draw.tool = null; syncDrawUi(); });   // right-click: stop drawing
        if (!modalEl.dataset.wcDrawEsc) {
          modalEl.dataset.wcDrawEsc = '1';
          doc().addEventListener('keydown', e => { if (e.key === 'Escape' && wcState.draw.tool) { wcState.draw.tool = null; wcState.draw.sync?.(); } });
        }
        ov.addEventListener('pointercancel', end);
      } else {
        wcState.draw.tool = null;
      }
      wcState.draw.sync = syncDrawUi;
      syncDrawUi();
      paintDrawings();

      const hit = e => {
        const r = cv.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        const si = Math.floor((y - HEAD_H) / CELL_H);
        if (si < 0 || si >= nS) return null;
        if (x >= X0F) {
          const fi = Math.floor((x - X0F) / cellW);
          if (fi >= nF) return null;
          const fp = fcell.get(`${si}|${fi}`);
          return fp == null ? { si } : { si, fp, x, y };
        }
        const wi = Math.floor((x - LABEL_W) / cellW);
        if (wi < 0 || wi >= nW) return null;
        if (cal) { const fp = fcell.get(`${si}|${wi}`); if (fp != null) return { si, fp, x, y }; }
        const pi = cell.get(`${si}|${wi}`);
        return pi == null ? { si } : { si, pi, x, y };
      };
      const placeTip = e => {                                      // next to the mouse, flipped to stay inside the window
        tip.style.display = 'block';
        const vw = hostWin().innerWidth, vh = hostWin().innerHeight;
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        let x = e.clientX + 14, y = e.clientY + 14;
        if (x + tw > vw - 8) x = e.clientX - tw - 14;
        if (y + th > vh - 8) y = e.clientY - th - 14;
        tip.style.left = Math.max(8, x) + 'px';
        tip.style.top = Math.max(8, y) + 'px';
      };
      cv.addEventListener('mousemove', e => {
        if (wcState.draw.tool) { tip.style.display = 'none'; return; }
        const h = hit(e);
        if (h && h.fp != null) {
          const p = fc.pts[h.fp], s = data.series[p.s], dd = new Date(p.wk).toISOString().slice(0, 10);
          tip.textContent = `DCP ${s.dcp} · ${depLabel(s.dep)}\n${fcName} · week of ${dd} (ISO ${isoWeekYear(dd).week})\n` +
            `Group ${fcLab[h.fp] + 1} (nearest centre)` +
            (cb === 'group' || fuzzy ? `\nMembership: ${wcMemText(Uf, k, h.fp)}` : '') +
            (p.moved ? `\nInfluence shifts the membership: system Group ${p.sysGroup + 1} (${(p.sysTopU * 100).toFixed(0)}%) → Group ${fcLab[h.fp] + 1} (${(Uf[h.fp * k + fcLab[h.fp]] * 100).toFixed(0)}%), ${(p.shift * 100).toFixed(0)} points` :
              wcState.fc === 'influenced' ? (p.inf ? '\nInfluenced; the membership barely changes' : '\nNot influenced (system value)') : '') +
            `\nLambda ${fmtPct(p.L)} vs trend forecast (${p.nL} days)` + (data.useAlpha ? `\nAlpha ${fmtPct(p.A)} vs trend forecast (${p.nA} days)` : '') +
            devTip(p, true) + '\nClick to open this series';
          placeTip(e);
          return;
        }
        if (!h || h.pi == null) { tip.style.display = 'none'; return; }
        const p = data.pts[h.pi], s = data.series[p.s];
        tip.textContent = `DCP ${s.dcp} · ${depLabel(s.dep)}\n${wcWeekLabel(p.wk)}\nGroup ${lab[h.pi] + 1}` +
          (cb === 'group' || fuzzy ? `\nMembership: ${wcMemText(Uh, k, h.pi)}` : '') + '\n' +
          `Lambda ${fmtPct(p.L)} vs trend (${p.nL} days)` + (data.useAlpha ? `\nAlpha ${fmtPct(p.A)} vs trend (${p.nA} days)` : '') +
          devTip(p, false) +
          '\nClick to open this series';
        placeTip(e);
      });
      cv.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      cv.addEventListener('click', e => {
        const h = hit(e);
        if (!h) return;
        const s = data.series[visSeries[h.si]];
        goToSeries(null, s.dcp, s.dep);
      });

      // ── Scatter: Lambda % vs Alpha % ──
      if (data.useAlpha) {
        const step = Math.max(1, Math.ceil(nVis / 4000));
        const sets = Array.from({ length: k }, (_, c) => ({ label: `Group ${c + 1}`, data: [], pointRadius: 2, pointHoverRadius: 3,
          backgroundColor: colour(c) + (wcState.picked == null || wcState.picked === c ? 'b3' : '1f'), borderWidth: 0 }));
        if (gKey) {
          sets.length = 0;
          const pts2 = [], cols = [];
          for (let vi = 0; vi < nVis; vi += step) {
            const i = visHist[vi], p = data.pts[i];
            pts2.push({ x: p.L * 100, y: p.A * 100 });
            const on = wcState.picked == null || wcState.picked === lab[i];
            cols.push(valColour(p).replace('rgb(', 'rgba(').replace(')', on ? ',0.85)' : ',0.1)'));
          }
          sets.push({ label: `${gKey === 'A' ? 'Alpha' : 'Lambda'} % vs trend`, data: pts2,
            pointRadius: 2, pointHoverRadius: 3, backgroundColor: cols, borderColor: 'rgba(100,116,139,0.35)', borderWidth: 0.4 });
        } else for (let vi = 0; vi < nVis; vi += step) {
          const i = visHist[vi], p = data.pts[i];
          sets[lab[i]].data.push({ x: p.L * 100, y: p.A * 100 });
        }
        const clipQ = (key, q) => { const v = visHist.map(i => data.pts[i][key] * 100).sort((a, b) => a - b); return v[Math.floor(q * (v.length - 1))]; };
        chartWc = new Chart(scv.getContext('2d'), {
          type: 'scatter', data: { datasets: sets },
          options: { responsive: true, maintainAspectRatio: false, animation: false,
            plugins: { legend: { display: !gKey, position: 'top', labels: { usePointStyle: true, boxWidth: 8 } },
              tooltip: { enabled: false } },
            scales: { x: { min: clipQ('L', 0.01), max: clipQ('L', 0.99), title: { display: true, text: 'Lambda, % vs trend' } },
                      y: { min: clipQ('A', 0.01), max: clipQ('A', 0.99), title: { display: true, text: 'Alpha, % vs trend' } } } }
        });
      }

      // ── Group table ──
      const grpCard = card('Groups', 'click a row to highlight it in the heatmap and scatter');
      grpCard.b.classList.add('stl-wc-card__body--flush');
      const sum = mk('table', 'stl-wc-table');
      const hr = mk('tr');
      ['Group', 'Cells', `Ambiguous (<${FUZZY_AMBIG * 100}%)`, 'Lambda vs trend', ...(data.useAlpha ? ['Alpha vs trend'] : []),
       'Top DCPs', 'Top departure times', 'Top weeks', 'Forecast cells', ...(wcState.fc === 'influenced' ? ['Shifted by influence'] : [])]
        .forEach(h => hr.appendChild(mk('th', null, h)));
      sum.appendChild(hr);
      const top = (m, fmt, nTop = 3) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, nTop)
        .map(([key, c]) => `${fmt(key)} (${c})`).join(', ');
      const relCell = v => { const td = mk('td', 'stl-wc-num'); td.appendChild(mk('span', v > 0.0005 ? 'stl-wc-pos' : v < -0.0005 ? 'stl-wc-neg' : '', fmtPct(v))); return td; };
      G.forEach((gg, c) => {
        const tr = mk('tr', 'stl-wc-grow' + (wcState.picked === c ? ' is-active' : ''));
        const td0 = mk('td', null, `Group ${c + 1}`);
        td0.style.boxShadow = `inset 4px 0 0 ${colour(c)}`;
        tr.appendChild(td0);
        const share = nVis ? gg.n / nVis : 0;
        const tdS = mk('td'), sh = mk('div', 'stl-wc-share'), bar = mk('span', 'stl-wc-share__bar'), fill = mk('i');
        fill.style.width = `${(share * 100).toFixed(1)}%`; fill.style.background = colour(c);
        bar.appendChild(fill);
        sh.append(mk('span', 'stl-wc-num', `${gg.n.toLocaleString()} (${(share * 100).toFixed(0)}%)`), bar);
        tdS.appendChild(sh); tr.appendChild(tdS);
        tr.appendChild(mk('td', 'stl-wc-num', gg.n ? `${gg.amb} (${(gg.amb / gg.n * 100).toFixed(0)}%)` : '—'));
        tr.appendChild(relCell(med(gg.L)));
        if (data.useAlpha) tr.appendChild(relCell(med(gg.A)));
        tr.appendChild(mk('td', null, top(gg.dcp, x => `DCP ${x}`)));
        tr.appendChild(mk('td', null, top(gg.dep, depLabel)));
        tr.appendChild(mk('td', null, top(gg.wk, w => wcState.week === 'woy' ? `W${w}` : new Date(w).toISOString().slice(0, 10))));
        tr.appendChild(mk('td', 'stl-wc-num', nFcVis ? `${gg.nf} (${(gg.nf / nFcVis * 100).toFixed(0)}%)` : '—'));
        if (wcState.fc === 'influenced') tr.appendChild(mk('td', 'stl-wc-num', String(gg.moved)));
        tr.addEventListener('click', () => { wcState.picked = wcState.picked === c ? null : c; renderWeekClusters(); });
        sum.appendChild(tr);
      });
      grpCard.b.appendChild(sum);
      wrap.appendChild(grpCard.c);

    }
    // ─── Correlation of observed values ──────────────────────────────────────
    // Each series' observed (historical) values by date. 'raw' = actual ÷ weekday factor,
    // 'detrended' = actual − trend (what is left after trend and weekly pattern).
    function observedMap(dcp, dep) {
      const k = `${analysisType}|${corrMode}|dcp${dcp}_${dep}`;
      if (corrCache.has(k)) return corrCache.get(k);
      const d = storeFor(curType())[`dcp${dcp}_${dep}`];
      const m = new Map();
      const h = d && !d.error ? d.historical : null;
      if (h?.dates) {
        const dowF = d.dow_factors || null;
        h.dates.forEach((s, i) => {
          const a = h.actual?.[i];
          if (a == null || !Number.isFinite(a) || a === 0) return;   // zero/invalid are excluded by the model too
          const day = normDate(s);
          if (!day) return;
          const dow = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;
          const f = dowF ? (dowF[dow] ?? dowF[String(dow)]) : 1;
          const adj = a / (f > 0 ? f : 1);
          if (corrMode === 'detrended') {
            const t = h.trend?.[i];
            if (t == null || !Number.isFinite(t)) return;
            m.set(day, adj - t);            // weekday-adjusted residual
          } else {
            m.set(day, adj);
          }
        });
      }
      corrCache.set(k, m);
      return m;
    }
    // Ranks 1..n, ties get the average rank (Spearman = Pearson on these ranks)
    function rankAvg(v) {
      const idx = v.map((x, i) => i).sort((i, j) => v[i] - v[j]);
      const r = new Array(v.length);
      for (let i = 0; i < idx.length;) {
        let j = i;
        while (j + 1 < idx.length && v[idx[j + 1]] === v[idx[i]]) j++;
        const avg = (i + j) / 2 + 1;
        for (let k = i; k <= j; k++) r[idx[k]] = avg;
        i = j + 1;
      }
      return r;
    }
    // Correlation (Spearman or Pearson) on common observed dates; null when fewer than CORR_MIN_OVERLAP
    function corrBetween(dcpA, depA, dcpB, depB) {
      const a = observedMap(dcpA, depA), b = observedMap(dcpB, depB);
      if (!a.size || !b.size) return null;
      let xs = [], ys = [];
      const [small, big, flip] = a.size <= b.size ? [a, b, false] : [b, a, true];
      small.forEach((v, day) => {
        const w = big.get(day);
        if (w === undefined) return;
        xs.push(flip ? w : v); ys.push(flip ? v : w);
      });
      const n = xs.length;
      if (n < CORR_MIN_OVERLAP) return n ? { r: null, n } : null;
      if (corrMethod === 'spearman') { xs = rankAvg(xs); ys = rankAvg(ys); }
      let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (let i = 0; i < n; i++) {
        const x = xs[i], y = ys[i];
        sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y;
      }
      const cov = sab - sa * sb / n, va = saa - sa * sa / n, vb = sbb - sb * sb / n;
      if (!(va > 0) || !(vb > 0)) return { r: null, n };
      return { r: cov / Math.sqrt(va * vb), n };
    }
    // Diverging colour: blue = negative, white = 0, green = positive
    function corrColor(r) {
      if (r == null) return { bg: '#f8fafc', fg: '#cbd5e1' };
      const t = Math.max(-1, Math.min(1, r)), k = Math.abs(t);
      const bg = t >= 0
        ? `rgb(${Math.round(255 - 215 * k)},${Math.round(255 - 95 * k)},${Math.round(255 - 175 * k)})`
        : `rgb(${Math.round(255 - 215 * k)},${Math.round(255 - 150 * k)},${Math.round(255 - 30 * k)})`;
      return { bg, fg: k > 0.6 ? '#fff' : '#0f172a' };
    }

    function renderCorrelation() {
      const wrap = modalEl.querySelector('#corr-wrap');
      wrap.innerHTML = '';
      const selDcp = elDcp.value, selDep = elDep.value;
      const store = getStore();
      const has = (dcp, dep) => !!store[`dcp${dcp}_${dep}`] && !store[`dcp${dcp}_${dep}`].error;

      const methodTag = corrMethod === 'spearman' ? 'Spearman · ' : 'Pearson · ';
      modalEl.querySelector('#corr-subtitle').textContent = corrView === 'selected'
        ? `— ${typeTag()}${methodTag}every DCP × departure time vs DCP ${selDcp} · ${depLabel(selDep)}`
        : `— ${typeTag()}${methodTag}full matrix: departure times of DCP ${selDcp} and DCPs of ${depLabel(selDep)}`;

      // Tools
      const tools = mk('div', 'stl-q-tools');
      const toggle = (label, cur, opts, set) => {
        tools.appendChild(mk('label', null, label));
        const g = mk('div', 'stl-toggle-group');
        opts.forEach(([v, text, tip, info]) => {
          const b = mk('button', v === cur ? 'active' : '', text);
          b.type = 'button';
          if (tip && !info) b.title = tip;
          // ⓘ inside the button: hover shows, click pins; never switches the option
          if (info) b.appendChild(makeInfo(info, { left: true, span: true, label: `What is ${text}?` }));
          b.addEventListener('click', () => { set(v); renderCorrelation(); });
          g.appendChild(b);
        });
        tools.appendChild(g);
      };
      toggle('View', corrView, [
        ['selected', 'Vs selected series', 'One cell per DCP × departure time: correlation with the series selected in the header'],
        ['all', 'Full matrix', 'Every pair among the departure times of the selected DCP, and among the booking windows (DCPs) of the selected departure time']
      ], v => { corrView = v; });
      toggle('Method', corrMethod, [
        ['spearman', 'Spearman', '',
          '<b>Spearman (rank correlation), default</b><br>' +
          'Ranks each series\' values and correlates the ranks. Asks: when one is higher than usual, is the other too? ' +
          'Captures any consistent up/down link, not just a straight line, and is barely moved by a few extreme days ' +
          '(events, disruptions).'],
        ['pearson', 'Pearson', '',
          '<b>Pearson (linear correlation), backup</b><br>' +
          'Correlates the values themselves. Measures how close the relationship is to a straight line. ' +
          'Sensitive to outliers: one extreme day can raise or lower r on its own.<br><br>' +
          'If Pearson is much higher than Spearman for a pair, a few extreme days are probably driving it.']
      ], v => { corrMethod = v; });
      toggle('Values', corrMode, [
        ['detrended', 'Detrended', '',
          '<b>Detrended: observed ÷ weekday factor − trend</b><br>' +
          'For each departure date, the weekday pattern and the model trend are removed, so mostly the day-to-day surprise is left ' +
          '(yearly seasonality can still remain).<br><br>' +
          '<b>Across DCPs</b> (same flight, different booking windows): a high r means that when a departure books ' +
          'above normal in one window, it also tends to book above normal in the other. A sign that early windows ' +
          'can warn about later ones.<br>' +
          '<b>Across departure times</b> (same DCP): a high r means both flights react to the same day-level ' +
          'shocks (events, disruptions, market demand).<br><br>' +
          'Use this to judge relationships. It is the recommended view.'],
        ['raw', 'Raw (weekday-adjusted)', '',
          '<b>Raw: observed ÷ weekday factor</b><br>' +
          'For each departure date, the observed value with only the weekday pattern removed. ' +
          'Trend and yearly seasonality are kept.<br><br>' +
          'Booking windows of the same flight, and flights on the same route, share the same season, so most pairs ' +
          'show a high r here even when the day-to-day behaviour differs.<br><br>' +
          'Use it to see which series follow the same overall level and season, not to judge day-level links.']
      ], v => { corrMode = v; });
      wrap.appendChild(tools);

      const pickCell = (dcp, dep, res, isSelf) => {
        const td = mk('td', 'stl-corr-cell');
        const b = mk('button');
        b.type = 'button';
        const r = res?.r ?? null;
        const c = corrColor(isSelf ? 1 : r);
        b.style.background = c.bg; b.style.color = c.fg;
        b.textContent = isSelf ? '1.00' : r == null ? '—' : r.toFixed(2);
        if (isSelf) {
          b.classList.add('stl-corr--self');
          b.title = 'Selected series';
        } else if (r == null) {
          b.disabled = true;
          b.title = !has(dcp, dep) ? 'No result for this series'
            : res ? `Only ${res.n} common observed days (min ${CORR_MIN_OVERLAP}) or no variation`
            : 'No common observed days';
        } else {
          b.title = `DCP ${dcp} · ${depLabel(dep)}\n${corrMethod === 'spearman' ? 'ρ' : 'r'} = ${r.toFixed(3)} over ${res.n} common observed days\nClick to plot it against the selected series`;
          if (compareWith && compareWith.dcp === String(dcp) && compareWith.dep === dep) b.classList.add('stl-corr--picked');
          b.addEventListener('click', () => {
            compareWith = { dcp: String(dcp), dep };
            setExpand('');
            selectTab('time-series');
            updateAll();
          });
        }
        td.appendChild(b);
        return td;
      };

      const table = mk('table', 'stl-q stl-corr');
      if (corrView === 'selected') {
        // rows = departure times, columns = DCPs, cell = r with the selected series
        const thead = mk('tr');
        thead.appendChild(mk('th'));
        allDcps.forEach(dcp => thead.appendChild(mk('th', null, `DCP ${dcp}`)));
        table.appendChild(thead);
        allDeps.forEach(dep => {
          const tr = mk('tr');
          tr.appendChild(mk('td', 'stl-q-row', depLabel(dep)));
          allDcps.forEach(dcp => {
            const self = String(dcp) === selDcp && dep === selDep;
            const res = self || !has(dcp, dep) ? null : corrBetween(selDcp, selDep, dcp, dep);
            tr.appendChild(pickCell(dcp, dep, res, self));
          });
          table.appendChild(tr);
        });
        wrap.appendChild(table);
      } else {
        // Two square matrices: departure times of the DCP, DCPs of the departure time.
        // Clicking a cell makes its row the selected series and its column the compared one.
        const square = (title, items, toPair) => {
          wrap.appendChild(mk('div', 'stl-q-title', title));
          const t = mk('table', 'stl-q stl-corr');
          const hr = mk('tr');
          hr.appendChild(mk('th'));
          items.forEach(it => hr.appendChild(mk('th', null, it.label)));
          t.appendChild(hr);
          items.forEach(row => {
            const tr = mk('tr');
            tr.appendChild(mk('td', 'stl-q-row', row.label));
            items.forEach(col => {
              const a = toPair(row), b = toPair(col);
              const self = row === col;
              const res = self ? null : corrBetween(a.dcp, a.dep, b.dcp, b.dep);
              const td = pickCell(b.dcp, b.dep, res, self);
              const btn = td.firstChild;
              if (!self && res?.r != null) {
                btn.title = `${row.label} vs ${col.label}\nr = ${res.r.toFixed(3)} over ${res.n} common observed days\nClick to plot ${col.label} against ${row.label}`;
                btn.replaceWith(btn.cloneNode(true));   // drop the default handler
                td.firstChild.addEventListener('click', () => {
                  elDcp.value = String(a.dcp); elDep.value = a.dep;
                  compareWith = { dcp: String(b.dcp), dep: b.dep };
                  setExpand('');
                  selectTab('time-series');
                  updateAll();
                });
              }
              tr.appendChild(td);
            });
            t.appendChild(tr);
          });
          wrap.appendChild(t);
        };
        square(`Departure times of DCP ${selDcp}`,
          allDeps.filter(dep => has(selDcp, dep)).map(dep => ({ label: depLabel(dep), dcp: selDcp, dep })),
          x => x);
        square(`Booking windows (DCPs) of ${depLabel(selDep)}: same flight, different days before departure`,
          allDcps.filter(dcp => has(dcp, selDep)).map(dcp => ({ label: `DCP ${dcp}`, dcp: String(dcp), dep: selDep })),
          x => x);
      }

      wrap.appendChild(mk('div', 'stl-q-legend',
        `${corrMethod === 'spearman' ? 'Spearman (rank)' : 'Pearson'} correlation of observed (historical) values only, matched by departure date; forecasts are not used. ` +
        `Each DCP is a booking window of the same flight (bookings made that many days before departure), so DCP vs DCP ` +
        `compares how one departure booked in different windows; departure time vs departure time compares flights in the same window. ` +
        `Zero/invalid days are excluded. "—" = fewer than ${CORR_MIN_OVERLAP} common departure dates. ` +
        `Green = move together, blue = move opposite. Click a cell to draw that series on the Time Series chart (right axis, teal).`));
    }

    // ─── Expand mode helpers ─────────────────────────────────────────────────
    const typeTag = () => (hasBothTypes ? `${analysisType.toUpperCase()} · ` : '');
    // Series to draw in expand mode, in dropdown order, only those with a result
    function expandPairs() {
      const store = getStore();
      const pairs = expandMode === 'deps'
        ? allDeps.map(dep => ({ dcp: elDcp.value, dep }))
        : allDcps.map(dcp => ({ dcp: String(dcp), dep: elDep.value }));
      return pairs.filter(p => store[`dcp${p.dcp}_${p.dep}`]);
    }
    // Swap a chart box between the single canvas and a scrolling list of small charts
    function multiList(canvas, show) {
      const box = canvas.closest('.stl-chart-box');
      let list = box.querySelector(':scope > .stl-multi');
      box.classList.toggle('stl-expanded', show);
      canvas.parentElement.style.display = show ? 'none' : '';
      box.querySelector('[id$="-status"]').style.display = show ? 'none' : '';
      const note = box.querySelector(':scope > .stl-note');
      if (note) note.style.display = show ? 'none' : '';
      if (!show) { list?.remove(); return null; }
      if (!list) { list = mk('div', 'stl-multi'); box.appendChild(list); }
      list.innerHTML = '';
      return list;
    }
    // One item: heading, caution ribbon, chart canvas (+ optional note)
    function multiItem(list, dcp, dep, withNote) {
      const item = mk('div', 'stl-multi__item');
      const head = mk('div', 'stl-multi__head', expandMode === 'deps' ? depLabel(dep) : `DCP ${dcp}`);
      const sub = mk('span');
      head.appendChild(sub);
      const status = mk('div');
      const wrap = mk('div', 'stl-chart-wrap');
      const canvas = mk('canvas');
      wrap.appendChild(canvas);
      item.append(head, status, wrap);
      const note = withNote ? mk('div', 'stl-note') : null;
      if (note) item.appendChild(note);
      list.appendChild(item);
      renderStatus(status, assessFor(curType(), dcp, dep));
      return { head, sub, canvas, note };
    }
    function setInfLabel(el, infPct, nInf) {
      el.textContent = infPct == null ? '' : `Avg Influence vs system: ${fmtPct(infPct)}`;
      el.title = infPct == null ? '' : `Sum of influenced ÷ sum of system forecast − 1, over ${nInf} forecast dates`;
      el.style.display = infPct == null ? 'none' : '';
      el.classList.toggle('stl-ts-inf--zero', infPct != null && Math.abs(infPct) < 0.005);
    }
    function destroyTsCharts() {
      if (chartTs) { chartTs.destroy(); chartTs = null; }
      tsMulti.forEach(m => m.chart.destroy());
      tsMulti = [];
      tsBounds = null;
    }
    function destroySeasCharts() {
      if (chartSeas) { chartSeas.destroy(); chartSeas = null; }
      seasMulti.forEach(c => c.destroy());
      seasMulti = [];
    }

    // ─── Time-Series Chart(s) ────────────────────────────────────────────────
    function renderTs() {
      destroyTsCharts();
      const subEl = modalEl.querySelector('#ts-subtitle');
      let boundsList = [];

      if (!expandMode) {
        multiList(tsCanvas, false);
        const dcp = elDcp.value, dep = elDep.value;
        renderStatus(modalEl.querySelector('#ts-status'), assessFor(curType(), dcp, dep));
        const r = drawTs(tsCanvas, dcp, dep);
        const excluded = r.d?.data_quality?.excluded_count;
        subEl.textContent = r.d && !r.d.error
          ? `— ${typeTag()}DCP ${dcp} · ${depLabel(dep)}${excluded ? ` · ${excluded} zero/invalid excluded` : ''}` : '';
        chartTs = r.chart || null;
        tsBounds = r.bounds || null;
        setInfLabel(elTsInf, r.infPct ?? null, r.nInf);
        boundsList = [tsBounds];
        renderCmpChip();
      } else {
        const list = multiList(tsCanvas, true);
        const pairs = expandPairs();
        subEl.textContent = expandMode === 'deps'
          ? `— ${typeTag()}DCP ${elDcp.value} · all departure times (${pairs.length})`
          : `— ${typeTag()}${depLabel(elDep.value)} · all DCPs (${pairs.length})`;
        setInfLabel(elTsInf, null, 0);
        elCmp.style.display = 'none';   // compare overlay is single-series only
        if (!pairs.length) list.appendChild(mk('div', 'stl-empty-state', 'No series available.'));
        pairs.forEach(({ dcp, dep }) => {
          const it = multiItem(list, dcp, dep, false);
          const r = drawTs(it.canvas, dcp, dep);
          const excluded = r.d?.data_quality?.excluded_count;
          it.sub.textContent = excluded ? `· ${excluded} zero/invalid excluded` : '';
          const inf = mk('span', 'stl-ts-inf');
          it.head.appendChild(inf);
          setInfLabel(inf, r.infPct ?? null, r.nInf);
          if (r.chart) tsMulti.push({ chart: r.chart, bounds: r.bounds });
          boundsList.push(r.bounds || null);
        });
      }

      const hidden = boundsList.reduce((s, b) => s + (b?.hidden || 0), 0);
      outText.textContent = hidden ? `Hide outliers (${hidden})` : 'Hide outliers';
      elTsOut.disabled = !boundsList.some(Boolean);
      elWeightedAlpha.disabled = analysisType !== 'alpha';
    }

    // ── Auto YoY pattern (departure-time level) ──
    // Validate additive vs multiplicative seasonality on the latest two historical years before projecting it.
    // The older year's effect predicts the newer year. Multiplicative is accepted only with enough matched days
    // and a material MAE improvement; otherwise use the average additive residual. ALL is selected per leaf.
    // Returns the YoY lower / range / line datasets for one Time Series chart ([] when off or no data).
    function buildYoyDatasets({ dcp, dep, histDates, histMap, fcDates, fcValues, msToDay, factorAt, smooth, lambdaWeightAt, smoothTag }) {
      const out = [];
      if (!showYoy || !fcDates.length || !histDates.length) return out;
      const AMBER = '217, 119, 6';
      const dayKey = t => new Date(t).toISOString().slice(0, 10);
      const firstHist = Math.min(...histDates);
      const maxYears = Math.max(1, Math.ceil((fcDates[fcDates.length - 1] - firstHist) / (365.25 * DAY)));
      const homolog = (t, y) => {                                 // holiday-aligned, else nearest same weekday y years back
        const hol = holAlignDay(t, y);
        if (hol) return hol.t;
        const d0 = new Date(t);
        const same = Date.UTC(d0.getUTCFullYear() - y, d0.getUTCMonth(), Math.min(d0.getUTCDate(), 28)) +
                     (d0.getUTCDate() > 28 ? (d0.getUTCDate() - 28) * DAY : 0);
        let off = (d0.getUTCDay() - new Date(same).getUTCDay() + 7) % 7;   // 0..6 forward
        if (off > 3) off -= 7;                                    // −3..+3 → nearest
        return same + off * DAY;
      };
      // The trend is weekday-adjusted, so compare it with actual ÷ weekday factor.
      // Keep both effect forms so the backtest can decide which relationship is supported by history.
      const profileMap = ser => {                                 // day → { adj, tr, add, ratio }
        const m = new Map(), h = ser?.historical;
        if (!h?.dates) return m;
        const fF = ser.dow_factors || null;
        h.dates.forEach((ds, i) => {
          const a = h.actual?.[i], tr = h.trend?.[i];
          // Zero actuals are real observations. A non-positive trend can support additive but not multiplicative seasonality.
          if (a == null || !Number.isFinite(a) || tr == null || !Number.isFinite(tr)) return;
          const k = (new Date(ds).getUTCDay() + 6) % 7;
          const fv = fF ? (fF[k] ?? fF[String(k)]) : 1;
          const adj = a / (fv > 0 ? fv : 1);
          m.set(normDate(ds), { adj, tr, add: adj - tr, ratio: tr > 0 ? adj / tr : null });
        });
        return m;
      };
      const VALIDATE_MIN = 20;
      const MULT_GAIN = 0.05;
      const latestHist = Math.max(...histDates);
      const recentStart = latestHist - 370 * DAY;                  // newer side of the latest two-year comparison
      const validateForm = profile => {
        let n = 0, addErr = 0, multErr = 0;
        profile.forEach((cur, ds) => {
          const t = new Date(ds + 'T00:00:00Z').getTime();
          if (!Number.isFinite(t) || t < recentStart || t > latestHist || !(cur.tr > 0)) return;
          const prev = profile.get(dayKey(homolog(t, 1)));
          if (!prev || prev.ratio == null || !Number.isFinite(prev.ratio)) return;
          const addPred = cur.tr + prev.add;
          const multPred = cur.tr * prev.ratio;
          addErr += Math.abs(cur.adj - addPred);
          multErr += Math.abs(cur.adj - multPred);
          n++;
        });
        const addMae = n ? addErr / n : null;
        const multMae = n ? multErr / n : null;
        const multiplicative = n >= VALIDATE_MIN && Number.isFinite(multMae) && Number.isFinite(addMae) &&
          multMae < addMae * (1 - MULT_GAIN);
        return { mode: multiplicative ? 'multiplicative' : 'additive', n, addMae, multMae };
      };
      const leafDeps = dep === 'ALL' ? allDeps.filter(x => x !== 'ALL') : [dep];
      const store = storeFor(curType());
      const leaves = leafDeps.map(dp => {
        const ser = store[`dcp${dcp}_${dp}`];
        const profile = profileMap(ser);
        return { dp, ser, profile, validation: validateForm(profile) };
      }).filter(l => l.profile.size);
      const sysLambda = (dp, t) => {
        const v = seriesValueAt(byDcpLambda[`dcp${dcp}_${dp}`]?.system_forecast, 'values', msToDay.get(t) || dayKey(t));
        return v > 0 && Number.isFinite(v) ? v : 0;
      };
      const isAlphaAll = analysisType === 'alpha' && dep === 'ALL';
      const yLo = [], yHi = [], yMid = [];
      const yearsUsed = new Set();
      fcDates.forEach((t, i) => {
        if (histMap.has(t)) return;                               // forecast horizon only
        const tf = fcValues[i];
        if (tf == null || !Number.isFinite(tf)) return;
        const byYear = new Map();                                 // y → aggregated correction (for the band)
        let mean = 0, wSum = 0, anyLeaf = false;
        leaves.forEach(({ dp, ser, profile, validation }) => {
          const effects = [];
          const leafTf0 = seriesValueAt(ser?.trend_forecast, 'values', msToDay.get(t) || dayKey(t));
          const leafTf = Number.isFinite(leafTf0) ? leafTf0 : (leaves.length === 1 ? tf : null);
          for (let y = 1; y <= maxYears; y++) {
            const h = homolog(t, y);
            if (h < firstHist - 7 * DAY) break;
            const p = profile.get(dayKey(h));
            if (!p) continue;
            const effect = validation.mode === 'multiplicative'
              ? (Number.isFinite(leafTf) && p.ratio != null && Number.isFinite(p.ratio) ? leafTf * (p.ratio - 1) : null)
              : p.add;
            if (effect == null || !Number.isFinite(effect)) continue;
            effects.push(effect); yearsUsed.add(y);
            const w = isAlphaAll ? sysLambda(dp, t) : 1;
            const e = byYear.get(y) || { s: 0, w: 0 };
            e.s += w * effect; e.w += w; byYear.set(y, e);
          }
          if (!effects.length) return;
          const avg = effects.reduce((a2, b2) => a2 + b2, 0) / effects.length;
          const w = isAlphaAll ? sysLambda(dp, t) : 1;
          if (isAlphaAll && !(w > 0)) return;
          mean += w * avg; wSum += w; anyLeaf = true;
        });
        if (!anyLeaf) return;
        const avgRes = isAlphaAll ? mean / wSum : mean;          // correction: Lambda sum; Alpha weighted mean
        const perYear = [...byYear.values()].filter(e => !isAlphaAll || e.w > 0).map(e => isAlphaAll ? e.s / e.w : e.s);
        const fT = factorAt(t);                                   // back to the actual scale; smoothing divides it out again
        yMid.push({ x: t, y: (tf + avgRes) * fT });
        if (perYear.length) {
          yLo.push({ x: t, y: (tf + Math.min(...perYear)) * fT });
          yHi.push({ x: t, y: (tf + Math.max(...perYear)) * fT });
        }
      });
      if (yMid.length) {
        // Same smoothing as the other lines: weekday-adjusted, SMOOTH_WINDOW_DAYS mean + SMOOTH_PASS2_DAYS
        // (lambda-weighted for Alpha when "Weighted average" is on, using the system Lambda as weight)
        const sm = arr => smooth(arr.map(p => ({ x: p.x, y: p.y / factorAt(p.x),
          w: analysisType === 'alpha' ? lambdaWeightAt(p.x, 'system') : 1 })));
        const nY = yearsUsed.size;
        const nMult = leaves.filter(l => l.validation.mode === 'multiplicative').length;
        const nAdd = leaves.length - nMult;
        const one = leaves.length === 1 ? leaves[0].validation : null;
        //const mae = v => Number.isFinite(v) ? Number(v.toPrecision(3)).toString() : 'n/a';
        const modelTag = one
          ? `${one.mode}${one.mode === 'additive' ? ' fallback' : ' validated'};`
          : `auto: ${nMult} multiplicative, ${nAdd} additive fallback`;
        if (yLo.length) {
          out.push({ _yoyBand: true, label: 'YoY lower', data: sm(yLo),
            borderWidth: 0, pointRadius: 0, fill: false, order: 7 });
          out.push({ _yoyBand: true, label: 'YoY range (by year)', data: sm(yHi),
            borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: `rgba(${AMBER}, 0.15)`, order: 7 });
        }
        out.push({ label: `Auto YoY pattern(${modelTag}; ${smoothTag})`, data: sm(yMid),
          borderColor: `rgb(${AMBER})`, backgroundColor: 'transparent', borderWidth: 2, borderDash: [5, 3],
          pointRadius: 0, order: 1 });
      }
      return out;
    }

    // Draws one Time Series chart for (dcp, dep) on `canvas`
    function drawTs(canvas, dcp, dep) {
      dcp = String(dcp);
      const d = storeFor(curType())[`dcp${dcp}_${dep}`] || null;
      if (!d || d.error) {
        showChartMessage(canvas, d ? friendlyError(d.error) : 'No data available');
        return { d };
      }
      hideChartMessage(canvas);

      const RED    = '214, 52, 56';    // was 254, 85, 87
      const PURPLE = '116, 60, 220';   // was 148, 92, 249

      // ms → 'YYYY-MM-DD' as written by the backend (avoids timezone shifts when a date is clicked)
      const msToDay = new Map();
      const toMs = (arr) => (arr || []).map(s => {
        const t = new Date(s).getTime();
        if (!msToDay.has(t)) msToDay.set(t, normDate(s));
        return t;
      });
      const histDates = toMs(d.historical?.dates);
      const histActual = d.historical?.actual || [];
      const histTrend = d.historical?.trend || [];
      const fcDates = toMs(d.trend_forecast?.dates);
      const fcValues = d.trend_forecast?.values || [];
      const sysFcDates = toMs(d.system_forecast?.dates);
      const sysFcValues = d.system_forecast?.values || [];
      const infFcDates = toMs(d.influenced_forecast?.dates);
      const infFcValues = d.influenced_forecast?.values || [];

      const histMap = new Map(histDates.map((t, i) => [t, i]));
      const fcMap = new Map(fcDates.map((t, i) => [t, i]));
      const sysFcMap = new Map(sysFcDates.map((t, i) => [t, i]));
      const infFcMap = new Map(infFcDates.map((t, i) => [t, i]));

      const allDates = [...new Set([...histDates, ...fcDates, ...sysFcDates, ...infFcDates])].sort((a, b) => a - b);

      const pick = (map, values) => allDates.map(t => {
        const idx = map.get(t);
        return { x: t, y: idx !== undefined ? values[idx] : null };
      });
      const dsActual      = pick(histMap, histActual);
      const dsTrend       = pick(histMap, histTrend);
      const dsForecast    = pick(fcMap, fcValues);
      const dsSysForecast = pick(sysFcMap, sysFcValues);
      const dsInfForecast = pick(infFcMap, infFcValues);

      // Centred mean over a calendar window (the old EMA lagged ~9 days behind turning
      // points). Values are divided by the weekday factor first so a change of flight
      // days does not create a step.
      const dowF = d.dow_factors || null;
      const factorAt = (t) => {
        if (!dowF) return 1;
        const dow = (new Date(t).getUTCDay() + 6) % 7;
        const f = dowF[dow] ?? dowF[String(dow)];
        return f > 0 ? f : 1;
      };
      // Lambda weight for an Alpha observation on a given date/source.
      // For ALL, sum component departure-time lambdas for the same date before weighting Alpha.
      const lambdaWeightAt = (t, source) => {
        if (analysisType !== 'alpha') return 1;
        const date = msToDay.get(t) || normDate(new Date(t).toISOString());
        const field = source === 'actual' ? 'actual' : 'values';
        const blockName = source === 'actual' ? 'historical'
          : source === 'influenced' ? 'influenced_forecast' : 'system_forecast';
        const valueFor = dp => {
          const ser = byDcpLambda[`dcp${dcp}_${dp}`];
          return seriesValueAt(ser?.[blockName], field, date);
        };
        if (dep !== 'ALL') {
          const w = valueFor(dep);
          if (!(w > 0) && source === 'influenced') {
            const ser = byDcpLambda[`dcp${dcp}_${dep}`];
            return seriesValueAt(ser?.system_forecast, 'values', date);
          }
          return w;
        }
        let sum = 0, found = false;
        for (const d2 of allDeps) {
          if (d2 === 'ALL') continue;
          let w = valueFor(d2);
          if (!(w > 0) && source === 'influenced') {
            const ser = byDcpLambda[`dcp${dcp}_${d2}`];
            w = seriesValueAt(ser?.system_forecast, 'values', date);
          }
          if (w > 0 && Number.isFinite(w)) { sum += w; found = true; }
        }
        return found ? sum : valueFor('ALL');
      };
      const combined = (fMap, fVals, forecastSource) => allDates.map(t => {
        let v = null, source = forecastSource;
        const h = histMap.get(t);
        if (h !== undefined) { v = histActual[h]; source = 'actual'; }
        else { const f = fMap.get(t); if (f !== undefined) v = fVals[f]; }
        return {
          x: t,
          y: v == null ? null : v / factorAt(t),
          w: analysisType === 'alpha' ? lambdaWeightAt(t, source) : 1
        };
      });
      const half = SMOOTH_WINDOW_DAYS / 2;
      // 2nd light pass over the already-smoothed line: removes the small spikes
   
      const smooth = pts => {
          const first =
              analysisType === 'alpha' && weightedAlpha
                  ? calendarWeightedMean(pts, half)
                  : calendarMean(pts, half);

          return SMOOTH_PASS2_DAYS > 0
              ? calendarMean(first, SMOOTH_PASS2_DAYS / 2)
              : first;
      };
      const sysSmoothAll = smooth(combined(sysFcMap, sysFcValues, 'system'));
      const infSmoothAll = smooth(combined(infFcMap, infFcValues, 'influenced'));


      const keepIf = (arr, test) => arr.map(p => test(p.x) ? p : { x: p.x, y: null });

      // Black: actuals range only
      const dsActualSmooth = keepIf(sysSmoothAll, t => histMap.has(t));
      // Red: system forecast range only
      const dsSysSmooth    = keepIf(sysSmoothAll, t => !histMap.has(t) && sysFcMap.has(t));
      // Purple: forecast range only, and only where a system forecast exists
      const dsInfSmooth    = keepIf(infSmoothAll, t => !histMap.has(t) && sysFcMap.has(t) && infFcMap.has(t));

      const smoothTag = `${SMOOTH_WINDOW_DAYS}d mean + ${SMOOTH_PASS2_DAYS}d${analysisType === 'alpha' && weightedAlpha ? ', lambda-weighted' : ''}${dowF ? ', weekday-adjusted' : ''}`;


      // Trend before the regime-shift adjustment + the window that was adjusted
      const regimeOn = !!(d.regime_shift && d.regime_shift.detected && Array.isArray(d.historical?.stl_trend_original));
      let regimeWindow = null;
      let dsTrendOrig = null;
      if (regimeOn) {
        dsTrendOrig = pick(histMap, d.historical.stl_trend_original);
        const rc = d.historical.regime_correction || [];
        const first = rc.findIndex(v => Math.abs(v) > 1e-9);
        if (first >= 0 && histDates.length) regimeWindow = { from: histDates[first], to: histDates[histDates.length - 1] };
      }

      // Mon = 0 … Sun = 6, same convention as the weekday factors
      const dowOf = (t) => (new Date(t).getUTCDay() + 6) % 7;
      const dotRadius = (base, big) => (ctx) =>
        (highlightDow !== '' && ctx.raw && dowOf(ctx.raw.x) === +highlightDow) ? big : base;

      const OPACITY_DOTS = 0.15
      const OPACITY_HI = Math.min(1, OPACITY_DOTS * 2.4);   // 0.6 with your 0.2
      const OPACITY_LO = OPACITY_DOTS * 0.23;             // 0.05 with your 0.2

      const isHi = (ctx) => highlightDow !== '' && ctx.raw && dowOf(ctx.raw.x) === +highlightDow;
      const dotColor = (rgb) => (ctx) => {
        if (highlightDow === '') return `rgba(${rgb}, ${OPACITY_DOTS})`;   // no highlight: as now
        return `rgba(${rgb}, ${isHi(ctx) ? OPACITY_HI : OPACITY_LO})`;
      };


      // Influence vs system over the forecast dates where both exist (same idea as the Booking Curve)
      let sumSys = 0, sumInf = 0, nInf = 0;
      allDates.forEach(t => {
        const s = sysFcMap.get(t), i = infFcMap.get(t);
        if (s === undefined || i === undefined) return;
        const sv = sysFcValues[s], iv = infFcValues[i];
        if (sv == null || iv == null || !Number.isFinite(sv) || !Number.isFinite(iv)) return;
        sumSys += sv; sumInf += iv; nInf++;
      });
      const infPct = nInf && sumSys ? sumInf / sumSys - 1 : null;

      const datasets = [
       
        { label: 'Actual', data: dsActual, showLine: false,
          pointRadius: dotRadius(1.5, 3.5), pointHoverRadius: 4, pointBorderWidth: 0,
          pointBackgroundColor: dotColor('0, 0, 0'),
          borderColor: `rgba(0, 0, 0, ${OPACITY_DOTS})`,
          backgroundColor: `rgba(0, 0, 0, ${OPACITY_DOTS})`, order: 5 },
        { label: 'System Forecast', data: dsSysForecast, showLine: false,
          pointRadius: dotRadius(1.5, 3.5), pointHoverRadius: 4, pointBorderWidth: 0,
          pointBackgroundColor: dotColor(RED),
          borderColor: `rgba(${RED}, ${OPACITY_DOTS})`,
          backgroundColor: `rgba(${RED}, ${OPACITY_DOTS})`, order: 3 },
        { label: 'Influenced Forecast', data: dsInfForecast, showLine: false,
          pointRadius: dotRadius(1.5, 3.5), pointHoverRadius: 4, pointBorderWidth: 0,
          pointBackgroundColor: dotColor(PURPLE),
          borderColor: `rgba(${PURPLE}, ${OPACITY_DOTS})`,
          backgroundColor: `rgba(${PURPLE}, ${OPACITY_DOTS})`, order: 4 },
        { label: `Actual (${smoothTag})`, data: dsActualSmooth,
          borderColor: 'rgb(0, 0, 0)', backgroundColor: 'transparent',
          borderWidth: 2.5, pointRadius: 0, order: 1 },
        { _role: 'sysSmooth', label: `System Forecast (${smoothTag})`, data: dsSysSmooth,
          borderColor: `rgb(${RED})`, backgroundColor: 'transparent',
          borderWidth: 2.5, pointRadius: 0, fill: false, order: 0 },
        { _role: 'infSmooth', label: `Influenced Forecast (${smoothTag})`, data: dsInfSmooth,
          borderColor: `rgb(${PURPLE})`, backgroundColor: `rgb(${PURPLE})`,
          borderWidth: 2.5, pointRadius: 0, fill: false, order: 1 },
        { label: 'Historical Trend', data: dsTrend,
          borderColor: 'rgb(0, 128, 0)', backgroundColor: 'transparent',
          borderWidth: 2, pointRadius: 0, spanGaps: false, order: 2 },
        { label: 'Trend Forecast', data: dsForecast,
          borderColor: 'rgb(0, 0, 0)', backgroundColor: 'transparent',
          borderWidth: 2, borderDash: [6, 4], pointRadius: 0, spanGaps: false, order: 1 }
      ];
      // Compared series (Correlation tab): its observed values on a right-hand axis
      const cmp = !expandMode && compareWith && !(compareWith.dcp === dcp && compareWith.dep === dep)
        ? storeFor(curType())[`dcp${compareWith.dcp}_${compareWith.dep}`] : null;
      if (cmp && !cmp.error && cmp.historical?.dates) {
        const TEAL = '13, 148, 136';
        const cF = cmp.dow_factors || null;
        const cPts = cmp.historical.dates.map((s, i) => {
          const t = new Date(s).getTime();
          const v = cmp.historical.actual?.[i];
          const dow = (new Date(t).getUTCDay() + 6) % 7;
          const f = cF ? (cF[dow] ?? cF[String(dow)]) : 1;
          return { x: t, y: v == null || !Number.isFinite(v) || v === 0 ? null : v, adj: v == null || !Number.isFinite(v) || v === 0 ? null : v / (f > 0 ? f : 1) };
        }).sort((a, b) => a.x - b.x);
        const cName = `DCP ${compareWith.dcp} · ${depLabel(compareWith.dep)}`;
        datasets.push({ label: `${cName} (observed)`, data: cPts.map(p => ({ x: p.x, y: p.y })), yAxisID: 'y2', showLine: false,
          pointRadius: dotRadius(1.5, 3.5), pointHoverRadius: 4, pointBorderWidth: 0,
          pointBackgroundColor: dotColor(TEAL), borderColor: `rgba(${TEAL}, ${OPACITY_DOTS})`,
          backgroundColor: `rgba(${TEAL}, ${OPACITY_DOTS})`, order: 6 });
        const cSmooth = SMOOTH_PASS2_DAYS > 0
          ? calendarMean(calendarMean(cPts.map(p => ({ x: p.x, y: p.adj })), half), SMOOTH_PASS2_DAYS / 2)
          : calendarMean(cPts.map(p => ({ x: p.x, y: p.adj })), half);
        datasets.push({ label: `${cName} (observed, ${SMOOTH_WINDOW_DAYS}d mean + ${SMOOTH_PASS2_DAYS}d)`, data: cSmooth, yAxisID: 'y2',
          borderColor: `rgb(${TEAL})`, backgroundColor: 'transparent', borderWidth: 2.5, borderDash: [5, 3],
          pointRadius: 0, order: 0 });
      }
      if (dsTrendOrig) {
        datasets.push({ label: 'Trend before shift adjustment', data: dsTrendOrig,
          borderColor: 'rgba(0, 128, 0, 0.4)', backgroundColor: 'transparent',
          borderWidth: 1.5, borderDash: [3, 3], pointRadius: 0, spanGaps: false, order: 6 });
      }

      datasets.push(...buildYoyDatasets({ dcp, dep, histDates, histMap, fcDates, fcValues, msToDay, factorAt, smooth, lambdaWeightAt, smoothTag }));

      // Sparse series (one or few flight days) are separated by null dates that come from other
      // series. Connect across them instead of leaving isolated, invisible points.
      datasets.forEach(d => { d.spanGaps = true; });

      // Shade between influenced and system smoothed lines
      if (SHOW_INFLUENCE_SHADE) {
        const sysIdx = datasets.findIndex(d => d._role === 'sysSmooth');
        const inf = datasets.find(d => d._role === 'infSmooth');
        if (sysIdx >= 0 && inf) {
          inf.fill = { target: sysIdx, above: INFLUENCE_SHADE_COLOR, below: INFLUENCE_SHADE_COLOR };
        }
      }

      // outliers code
      // Robust y-range across actual + system + influenced (3×IQR fences)
      const finite = arr => (arr || []).map(p => p.y).filter(v => v != null && Number.isFinite(v));
      const quant = (s, p) => {
        const i = (s.length - 1) * p, a = Math.floor(i), b = Math.ceil(i);
        return s[a] + (s[b] - s[a]) * (i - a);
      };
      const raw = [...finite(dsActual), ...finite(dsSysForecast), ...finite(dsInfForecast)].sort((a, b) => a - b);
      const lineVals = [...finite(dsActualSmooth), ...finite(dsSysSmooth), ...finite(dsInfSmooth),
                        ...finite(dsTrend), ...finite(dsForecast)];
      let bounds = null;
      if (raw.length >= 10) {
        const q1 = quant(raw, 0.25), q3 = quant(raw, 0.75), iqr = q3 - q1, K = 3;
        let lo = Math.max(q1 - K * iqr, raw[0]);
        let hi = Math.min(q3 + K * iqr, raw[raw.length - 1]);
        if (lineVals.length) {                       // never cut the smoothed / trend lines
          lo = Math.min(lo, Math.min(...lineVals));
          hi = Math.max(hi, Math.max(...lineVals));
        }
        const pad = (hi - lo) * 0.03;
        bounds = { lo: 0, hi: hi + pad, hidden: raw.filter(v => v > hi).length };
      }
      //end outliers code


      const chart = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: { datasets },
        plugins: [regimeShadePlugin, dcpRangePlugin, todayLinePlugin, homologHoverPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          devicePixelRatio: hostWin().devicePixelRatio || 1,
          interaction: { mode: 'index', intersect: false },
          // Click a day → demand curves for that departure date
          onClick: (evt, _els, chart) => {
            if (!ENABLE_DEMAND_POPUP) return;
            const a = chart.chartArea;
            if (!a || evt.x < a.left || evt.x > a.right || evt.y < a.top || evt.y > a.bottom) return;
            const t = chart.scales.x.getValueForPixel(evt.x);
            if (!Number.isFinite(t) || !allDates.length) return;
            let best = allDates[0];
            for (const x of allDates) if (Math.abs(x - t) < Math.abs(best - t)) best = x;
            const day = msToDay.get(best) || normDate(new Date(best).toISOString());
            if (day) openDemandPopup(day, dcp, dep);
          },
          onHover: (evt, _els, chart) => {
            const a = chart.chartArea;
            const inside = ENABLE_DEMAND_POPUP && a && evt.x >= a.left && evt.x <= a.right && evt.y >= a.top && evt.y <= a.bottom;
            chart.canvas.style.cursor = inside ? 'pointer' : 'default';
          },
          plugins: {
            dcpRange: { window: (() => {
              const w = dcpWindow(dcp);
              if (w && +dcp >= 7) w.label = '';   // no label from DCP 7 onwards (Time Series only)
              return w;
            })() },
            todayLine: { x:todayUtc() },
            regimeShade: { window: regimeWindow },
            legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8,
              filter: (item, data) => data.datasets[item.datasetIndex]?.label !== 'YoY lower' } },
            tooltip: {
              enabled: tsTips,
              filter: ctx => !ctx.dataset._yoyBand,
              callbacks: {
                title: (items) => {
                  const ts = items[0]?.parsed?.x;
                  return ts ? new Date(ts).toLocaleDateString() : '';
                }
              }
            },
            homologHover: {
              allDates,
              msToDay,
              dayToMs: new Map([...msToDay].map(([ms, day]) => [day, ms])),
              minYear: allDates.length ? new Date(allDates[0]).getUTCFullYear() : 0,
              maxYear: allDates.length ? new Date(allDates[allDates.length - 1]).getUTCFullYear() : -1
            },
          },
          scales: {
            x: {
              type: 'time',
              time: { unit: 'month', stepSize: 2, displayFormats: { month: 'MMM yy' }, tooltipFormat: 'dd MMM yyyy' },
              ticks: { maxRotation: 90, minRotation: 90, autoSkip: false },
              grid: { display: false }
            },
            y: { title: { display: true, text: 'Value' }, grid: { color: '#f1f5f9' },
                  min: 0,
                  max: hideOutliers && bounds ? bounds.hi : undefined },
            ...(datasets.some(s => s.yAxisID === 'y2') ? { y2: {
              position: 'right', min: 0, grid: { drawOnChartArea: false },
              title: { display: true, text: `DCP ${compareWith.dcp} · ${depLabel(compareWith.dep)}`, color: 'rgb(13, 148, 136)' },
              ticks: { color: 'rgb(13, 148, 136)' } } } : {})
                        }
        }
      });
      return { d, chart, bounds, infPct, nInf };
    }

    // ═══════════════════════════════════════════════════════════════════════
    // DEMAND CURVES POPUP (click on a Time Series day)
    // ═══════════════════════════════════════════════════════════════════════
    function closeDemandPopup() {
      if (chartDemand) { chartDemand.destroy(); chartDemand = null; }
      modalEl.querySelector('.stl-dc-backdrop')?.remove();
      if (demandKeyHandler) {
        try { demandKeyHandler.win.removeEventListener('keydown', demandKeyHandler.fn); } catch (e) { /* window gone */ }
        demandKeyHandler = null;
      }
      demandCtx = null;
    }

    // Backend Alpha is the sole source of α (SQL demand rows supply only d(α)); the same reader gives backend Lambda.
    // Every value available on a date, classified by source.
    function backendValuesAt(ser, dateStr) {
      if (!ser || ser.error) return { actual: null, system: null, influenced: null };
      return {
        actual: seriesValueAt(ser.historical, 'actual', dateStr),
        system: seriesValueAt(ser.system_forecast, 'values', dateStr),
        influenced: seriesValueAt(ser.influenced_forecast, 'values', dateStr)
      };
    }
    function backendDateExtent(aSer) {
      const dates = [
        ...(aSer?.historical?.dates || []),
        ...(aSer?.system_forecast?.dates || []),
        ...(aSer?.influenced_forecast?.dates || [])
      ].map(normDate).filter(Boolean).sort();
      return dates.length ? { min: dates[0], max: dates[dates.length - 1] } : null;
    }

    // Resolve one homologous date: exact date only (never an adjacent week).
    function resolveHomologous(date, dep, dcp, aSer) {
      const rec = demandIdx.idx.get(`${date}|${dep}|${dcp}`);
      if (!rec) return { date, missing: true, reasons: ['no SQL demand row'] };
      const alpha = backendValuesAt(aSer, date);
      if (!(alpha.actual > 0 || alpha.system > 0 || alpha.influenced > 0)) return { date, missing: true, reasons: ['no backend alpha'] };
      return { date, off: 0, alpha, rec };
    }

    const ACT_COLORS = ['rgb(15,23,42)', 'rgb(26,115,232)', 'rgb(100,116,139)', 'rgb(16,128,96)', 'rgb(180,120,20)', 'rgb(148,163,184)'];

    function buildDemandCurves(dateStr, dep, dcp, aSer, lSer) {
      const curves = [], skipped = [];
      const extent = backendDateExtent(aSer);
      if (!extent) return { curves, skipped: ['No Alpha dates were returned by the backend.'] };
      // Cover every calendar year in the backend result. For each year, use the
      // nearest same weekday to the clicked month/day. Do not jump another week.
      const clickedYear = +dateStr.slice(0, 4);
      const kMin = +extent.min.slice(0, 4) - clickedYear;
      const kMax = +extent.max.slice(0, 4) - clickedYear;
      let actN = 0;

      for (let k = kMin; k <= kMax; k++) {
        const base = homologousCalendarDate(dateStr, k);
        const hit = resolveHomologous(base, dep, dcp, aSer);
        const tag = k === 0 ? 'clicked' : `${k > 0 ? '+' : ''}${k}Y`;
        if (hit.missing) {
          skipped.push(`${base} (${tag}): ${hit.reasons.join(', ') || 'no matching data'}`);
          continue;
        }
        const note = '';
        const { actual, system, influenced } = hit.alpha;
        const lambda = backendValuesAt(lSer, hit.date);
        const sysDAlpha = hit.rec.el;
        const infDAlpha = hit.rec.eli;

        if (actual > 0) {
          if (sysDAlpha > 0 && lambda.actual > 0) {
            curves.push({ label: `Actual ${hit.date.slice(0,4)} (${tag})`, color: ACT_COLORS[actN++ % ACT_COLORS.length],
              dash: [], width: k === 0 ? 3 : 2, date: hit.date, alpha: actual,
              dAlpha: sysDAlpha, lambda: lambda.actual, lambdaSource: 'Backend historical Lambda', note, k });
          } else {
            skipped.push(`${hit.date} (${tag}): ${sysDAlpha > 0 ? 'backend historical Lambda missing / zero' : 'Efficient Lambda is 0'}`);
          }
          continue;
        }

        if (system > 0 && sysDAlpha > 0 && lambda.system > 0) {
          curves.push({ label: `System ${hit.date.slice(0,4)} (${tag})`, color: 'rgb(214,52,56)',
            dash: k === 0 ? [] : [6,4], width: k === 0 ? 3 : 2, date: hit.date,
            alpha: system, dAlpha: sysDAlpha, lambda: lambda.system,
            lambdaSource: 'Backend system Lambda', note, k });
        } else {
          skipped.push(`${hit.date} (${tag}): ${system > 0 ? (sysDAlpha > 0 ? 'backend system Lambda missing / zero' : 'Efficient Lambda is 0') : 'no backend system alpha'}`);
        }

        // Influenced curve: d(alpha) comes from Final Efficient Lambda Influenced;
        // the cap comes independently from the backend influenced Lambda.
        if (influenced > 0) {
          const alphaDiff = system > 0 ? Math.abs(influenced / system - 1) > DEMAND_INF_THRESHOLD : true;
          const dAlphaDiff = sysDAlpha > 0 && infDAlpha > 0 ? Math.abs(infDAlpha / sysDAlpha - 1) > DEMAND_INF_THRESHOLD : true;
          const lambdaDiff = lambda.system > 0 && lambda.influenced > 0 ? Math.abs(lambda.influenced / lambda.system - 1) > DEMAND_INF_THRESHOLD : true;
          if (!(infDAlpha > 0)) {
            skipped.push(`${hit.date} (${tag}): Final Efficient Lambda Influenced is 0 / missing`);
          } else if (!(lambda.influenced > 0)) {
            skipped.push(`${hit.date} (${tag}): backend influenced Lambda is 0 / missing`);
          } else if (alphaDiff || dAlphaDiff || lambdaDiff) {
            curves.push({ label: `Influenced ${hit.date.slice(0,4)} (${tag})`, color: 'rgb(116,60,220)',
              dash: k === 0 ? [] : [3,3], width: k === 0 ? 3 : 2, date: hit.date,
              alpha: influenced, dAlpha: infDAlpha, lambda: lambda.influenced,
              lambdaSource: 'Backend influenced Lambda', note, k });
          } else {
            skipped.push(`${hit.date} (${tag}): influenced curve equals system (within ${DEMAND_INF_THRESHOLD * 100}%)`);
          }
        }
      }
      return { curves, skipped };
    }

    let demandShowRevenue = false;   // remembered between popups
    let demandFullRange = false;     // false = zoom x axis to where curves still carry demand
    const DEMAND_TAIL_EPS = 0.02;    // a curve is "near zero" below 2% of the largest λ
    const DEMAND_TAIL_MARGIN = 20;   // absolute price units added after the cut-off price
    function openDemandPopup(dateStr, dcp = elDcp.value, dep = elDep.value) {
      closeDemandPopup();
      dcp = String(dcp);
      demandCtx = { date: dateStr, dcp, dep };

      const backdrop = mk('div', 'stl-dc-backdrop');
      const box = mk('div', 'stl-dc');
      const head = mk('div', 'stl-dc__head');
      head.appendChild(mk('span', 'stl-dc__title', 'Demand curves'));
      head.appendChild(mk('span', 'stl-dc__sub',
        `${dateStr} (${weekdayOf(dateStr)}) · DCP ${dcp} · ${depLabel(dep)}`));
      const close = mk('button', 'stl-modal__close', '×');
      close.title = 'Close (Esc)';
      close.addEventListener('click', closeDemandPopup);
      head.appendChild(close);
      const body = mk('div', 'stl-dc__body');
      box.appendChild(head);
      box.appendChild(body);
      backdrop.appendChild(box);
      backdrop.addEventListener('click', e => { if (e.target === backdrop) closeDemandPopup(); });
      modalEl.appendChild(backdrop);

      const win = hostWin();
      const fn = e => { if (e.key === 'Escape') closeDemandPopup(); };
      win.addEventListener('keydown', fn);
      demandKeyHandler = { win, fn };

      const msg = text => body.appendChild(mk('div', 'stl-dc__msg', text));
      if (!demandData || !Array.isArray(demandData.rows)) {
        msg('This result has no efficient-lambda / price data (older cache). Run the analysis again to enable demand curves.');
        return;
      }
      if (!(demandData.priceMin > 0) || !(demandData.priceMax > demandData.priceMin)) {
        msg('No usable Price range in the filtered data.');
        return;
      }
      const key = `dcp${dcp}_${dep}`;
      const aSer = byDcpAlpha[key] || null;
      const lSer = byDcpLambda[key] || null;
      if (!aSer || aSer.error) {
        msg(errors.alpha ? `Alpha analysis failed: ${errors.alpha}` : 'No backend Alpha series exists for this DCP / departure time.');
        return;
      }
      if (!lSer || lSer.error) {
        msg(errors.lambda ? `Lambda analysis failed: ${errors.lambda}` : 'No backend Lambda series exists for this DCP / departure time.');
        return;
      }
      if (!demandIdx) demandIdx = buildDemandIndex(demandData);

      const {priceMin,priceMax}=demandData;
      const { curves, skipped } = buildDemandCurves(dateStr, dep, dcp, aSer, lSer);
      
      const shared = sharedP0(curves);
      curves.forEach(c => {
        const own = impliedP0(c.alpha, c.dAlpha, c.lambda);
        if (shared.p0 != null) {
          c.p0 = shared.p0;
          c.p0Source = own != null ? `own ${fmtNum(own)} → shared` : 'shared (capped curve)';
          if (own == null && c.alpha > shared.p0)
            c.note = `α > P0 but d(α) = λ: inconsistent with shared P0`;
        } else {
          c.p0 = c.alpha;   // fallback: kink at α (old behaviour)
          c.p0Source = `unknown (P0 ≥ ${fmtNum(shared.lowerBound)})`;
        }
      });
      const p0Spread = shared.n > 1 ? (shared.max - shared.min) / shared.p0 : 0;

      const observedLower = Math.max(0, priceMin * (1 - DEMAND_PRICE_BELOW_MIN));
      const lowestAlpha = curves.length ? Math.min(...curves.map(c => c.alpha).filter(a => a > 0 && Number.isFinite(a))) : null;
      const alphaLower = lowestAlpha != null ? Math.max(0, lowestAlpha * 0.90) : observedLower;
      const plotMin = Math.min(observedLower, alphaLower);
      const clusterPricesShown = [...new Set(demandData.clusteredPrices || [])]
        .filter(p => Number.isFinite(p) && p >= plotMin && p <= priceMax)
        .sort((a,b) => a-b);
      // Dense prices are calculations only. Their point markers are hidden.
      const DENSE_CURVE_POINTS = 240;
      // Auto zoom: price where every curve is below DEMAND_TAIL_EPS · max λ.
      // d(p) = λ·e^(−(p−P0)/α) = ε·Λ  →  p = P0 + α·ln(λ / (ε·Λ))
      const maxLambda = Math.max(0, ...curves.map(c => c.lambda).filter(Number.isFinite));
      const tailPrices = curves.filter(c => c.alpha > 0 && c.lambda > 0 && Number.isFinite(c.p0)).map(c => {
        const ratio = c.lambda / (DEMAND_TAIL_EPS * maxLambda);
        return Math.max(c.p0, c.alpha, ratio > 1 ? c.p0 + c.alpha * Math.log(ratio) : c.p0);
      });
      const tailCut = tailPrices.length ? Math.max(...tailPrices) : priceMax;
      const zoomMax = Math.min(priceMax, Math.max(plotMin * 1.05 + 1, tailCut + DEMAND_TAIL_MARGIN));
      const canZoom = zoomMax < priceMax * 0.98;
      const xMaxFor = () => (demandFullRange || !canZoom) ? priceMax : zoomMax;
      // Denser grid inside the zoom window, coarser beyond it
      const densePrices = canZoom
        ? [...priceGrid(plotMin, zoomMax, DENSE_CURVE_POINTS), ...priceGrid(zoomMax, priceMax, 80).slice(1)]
        : priceGrid(plotMin, priceMax, DENSE_CURVE_POINTS);

      if (!curves.length) {
        msg('No curve can be drawn for this day.');
      } else {
        // Revenue toggle: R(p) = p · d(p) on a second y axis
        const revBar = mk('label');
        revBar.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin:0 0 6px;font-size:12px;cursor:pointer;user-select:none';
        const revChk = mk('input');
        revChk.type = 'checkbox';
        revChk.checked = demandShowRevenue;
        revBar.appendChild(revChk);
        revBar.appendChild(mk('span', null, 'Show revenue curves (P × Q, right axis)'));
        body.appendChild(revBar);

        // Full-range toggle (shown only when auto zoom actually cuts the axis)
        let rangeChk = null;
        if (canZoom) {
          const rangeBar = mk('label');
          rangeBar.style.cssText = revBar.style.cssText + ';margin-left:16px';
          rangeChk = mk('input');
          rangeChk.type = 'checkbox';
          rangeChk.checked = demandFullRange;
          rangeBar.appendChild(rangeChk);
          rangeBar.appendChild(mk('span', null, `Full price range (auto zoom ends at ${fmtNum(zoomMax)})`));
          body.appendChild(rangeBar);
        }

        const wrap = mk('div', 'stl-dc__chart');
        const canvas = mk('canvas');
        wrap.appendChild(canvas);
        body.appendChild(wrap);

        const datasets = [];
        curves.forEach(c => {
          // Smooth curve: 240 calculated values, no point markers.
          datasets.push({ label: `${c.label} · ${c.date}`,
            data: densePrices.map(p => ({ x: p, y: demandAt(p, c.alpha, c.lambda, c.p0) })),
            borderColor: c.color, backgroundColor: 'transparent', borderDash: c.dash,
            borderWidth: c.width || 2, pointRadius: 0, pointHoverRadius: 0,
            tension: 0, _c: c });
          // Visible ordinary points: only the price-cluster centroids.
          datasets.push({ _clusterMarkers: true, label: `${c.label} price clusters`,
            data: clusterPricesShown.map(p => ({ x: p, y: demandAt(p, c.alpha, c.lambda, c.p0) })),
            showLine: false, pointRadius: 3.5, pointHoverRadius: 5,
            pointBackgroundColor: c.color, pointBorderColor: '#fff', pointBorderWidth: 1,
            borderColor: c.color, backgroundColor: c.color, _c: c });
          if (c.alpha >= plotMin && c.alpha <= priceMax) {   // separate α anchor
            datasets.push({ _anchor: true, label: `${c.label} anchor`, data: [{ x: c.alpha, y: demandAt(c.alpha, c.alpha, c.lambda, c.p0) }],
              showLine: false, pointStyle: 'rectRot', pointRadius: 6, borderColor: c.color,
              backgroundColor: '#fff', borderWidth: 2, _c: c });
          }
          // Revenue curve R(p) = p · d(p), right axis, hidden unless the box is ticked
          datasets.push({ _revenue: true, label: `${c.label} revenue`, yAxisID: 'y1', hidden: !demandShowRevenue,
            data: densePrices.map(p => { const d = demandAt(p, c.alpha, c.lambda, c.p0); return { x: p, y: d == null ? null : p * d }; }),
            borderColor: c.color, backgroundColor: 'transparent', borderDash: [2, 3],
            borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 0, tension: 0, _c: c });
          // Revenue peak: p* = max(α, P0), clipped to the plotted range
          const pRev = Math.min(priceMax, Math.max(plotMin, Math.max(c.alpha, c.p0)));
          const dRev = demandAt(pRev, c.alpha, c.lambda, c.p0);
          if (dRev != null) {
            datasets.push({ _revenue: true, _revPeak: true, label: `${c.label} revenue peak`, yAxisID: 'y1', hidden: !demandShowRevenue,
              data: [{ x: pRev, y: pRev * dRev }], showLine: false, pointStyle: 'triangle', pointRadius: 6,
              borderColor: c.color, backgroundColor: c.color, _c: c });
          }
        });

        chartDemand = new Chart(canvas.getContext('2d'), {
          type: 'line',
          data: { datasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            devicePixelRatio: hostWin().devicePixelRatio || 1,
            interaction: { mode: 'nearest', intersect: false },
            plugins: {
              legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8,
                filter: (item, data) => {
                  const ds = data.datasets[item.datasetIndex];
                  return !ds._anchor && !ds._clusterMarkers && !ds._revenue;
                } } },
              tooltip: {
                filter: ctx => ctx.dataset._clusterMarkers || ctx.dataset._anchor || ctx.dataset._revPeak,
                callbacks: {
                  title: items => `Price ${fmtNum(items[0]?.parsed?.x)}`,
                  label: ctx => ctx.dataset._revPeak
                    ? `${ctx.dataset._c.label}: max revenue ${fmtNum(ctx.parsed.y)} at p = ${fmtNum(ctx.parsed.x)}`
                    : ctx.dataset._anchor
                    ? `${ctx.dataset._c.label}: α = ${fmtNum(ctx.dataset._c.alpha)}, λ = ${fmtNum(ctx.dataset._c.lambda)}, d(α) = ${fmtNum(ctx.dataset._c.dAlpha)}`
                    : `${ctx.dataset._c.label}: ${fmtNum(ctx.parsed.y)}`
                }
              }
            },
            scales: {
              x: { type: 'linear', min: plotMin, max: xMaxFor(),
                   title: { display: true, text: `Price (${fmtNum(plotMin)} lower bound; ${clusterPricesShown.length} visible price clusters; smooth curve uses ${DENSE_CURVE_POINTS} hidden calculations)` },
                   grid: { color: '#f1f5f9' } },
              y: { min: 0, title: { display: true, text: 'Demand d(p)' }, grid: { color: '#f1f5f9' } },
              y1: { position: 'right', min: 0, display: demandShowRevenue,
                    title: { display: true, text: 'Revenue p · d(p)' }, grid: { drawOnChartArea: false } }
            }
          }
        });

        revChk.addEventListener('change', () => {
          demandShowRevenue = revChk.checked;
          if (!chartDemand) return;
          chartDemand.data.datasets.forEach(ds => { if (ds._revenue) ds.hidden = !demandShowRevenue; });
          chartDemand.options.scales.y1.display = demandShowRevenue;
          chartDemand.update();
        });
        if (rangeChk) rangeChk.addEventListener('change', () => {
          demandFullRange = rangeChk.checked;
          if (!chartDemand) return;
          chartDemand.options.scales.x.max = xMaxFor();
          chartDemand.update();
        });

        const table = mk('table', 'curve-table');
        const hr = mk('tr');
        ['Curve', 'Date used', 'α', 'λ', 'λ source', 'd(α)', 'P0', 'P0 source', `d(${fmtNum(plotMin)})`, `d(${fmtNum(priceMax)})`, 'Max revenue', 'at price', 'Note']
          .forEach(h => hr.appendChild(mk('th', null, h)));
        table.appendChild(hr);
        curves.forEach(c => {
          const tr = mk('tr');
          [c.label, `${c.date} (${weekdayOf(c.date)})`, fmtNum(c.alpha), fmtNum(c.lambda), c.lambdaSource,
           fmtNum(c.dAlpha), fmtNum(c.p0), c.p0Source,
           fmtNum(demandAt(plotMin, c.alpha, c.lambda, c.p0)),
           fmtNum(demandAt(priceMax, c.alpha, c.lambda, c.p0)),
           ...(() => { const pr = Math.min(priceMax, Math.max(plotMin, Math.max(c.alpha, c.p0)));
                       const d = demandAt(pr, c.alpha, c.lambda, c.p0);
                       return d == null ? ['', ''] : [fmtNum(pr * d), fmtNum(pr)]; })(),
           c.note || '']
            .forEach(v => tr.appendChild(mk('td', null, v)));
          table.appendChild(tr);
        });
        const holder = mk('div');
        holder.style.overflowX = 'auto';
        holder.appendChild(table);
        body.appendChild(holder);
      }
      if (skipped.length) body.appendChild(mk('div', 'stl-note', 'Not drawn: ' + skipped.join(' · ')));
      body.appendChild(mk('div', 'stl-note',
        'Demand is λ·min(1, e^(−(p−P0)/α)). P0 is the median of the P0s implied by curves with d(α) < λ and is applied to every curve; curves with d(α) = λ have α ≤ P0 and carry no P0 information. ' +
        'd(α) uses Efficient Lambda (seasonal fallback when 0); influenced d(α) uses Final Efficient Lambda Influenced. λ uses the matching backend Lambda series; ALL uses the backend ALL value. ' +
        `Curve lines use ${DENSE_CURVE_POINTS} hidden calculation points; ordinary visible dots are only the ${clusterPricesShown.length} observed-price clusters. Diamond markers are α anchors. ` +
        'One curve per available year: nearest same weekday to the clicked calendar month/day; the script never jumps to an adjacent week.' + (dep === 'ALL' ? ' ALL: backend ALL alpha is used; efficient lambdas are summed.' : '')));
      
      if (shared.n > 1 && p0Spread > 0.02)  body.appendChild(mk('div', 'stl-banner stl-banner--warn', `P0 estimates disagree: ${fmtNum(shared.min)} – ${fmtNum(shared.max)} across ${shared.n} curves (median used). P0 may not be shared.`));

   
    }

    // ─── Weekly Seasonality Chart ────────────────────────────────────────────
    function renderSeas() {
      destroySeasCharts();
      const subEl = modalEl.querySelector('#seas-subtitle');
      if (!expandMode) {
        multiList(seasCanvas, false);
        const dcp = elDcp.value, dep = elDep.value;
        renderStatus(modalEl.querySelector('#seas-status'), assessFor(curType(), dcp, dep));
        const r = drawSeas(seasCanvas, modalEl.querySelector('#seas-note'), dcp, dep);
        subEl.textContent = r.d && !r.d.error ? `— ${typeTag()}DCP ${dcp} · ${depLabel(dep)} · ${scaleMode}` : '';
        chartSeas = r.chart || null;
        return;
      }
      const list = multiList(seasCanvas, true);
      const pairs = expandPairs();
      subEl.textContent = expandMode === 'deps'
        ? `— ${typeTag()}DCP ${elDcp.value} · all departure times (${pairs.length}) · ${scaleMode}`
        : `— ${typeTag()}${depLabel(elDep.value)} · all DCPs (${pairs.length}) · ${scaleMode}`;
      if (!pairs.length) list.appendChild(mk('div', 'stl-empty-state', 'No series available.'));
      pairs.forEach(({ dcp, dep }) => {
        const it = multiItem(list, dcp, dep, true);
        const r = drawSeas(it.canvas, it.note, dcp, dep);
        if (r.chart) seasMulti.push(r.chart);
      });
    }

    // Draws one Weekly Seasonality chart for (dcp, dep) on `canvas`
    function drawSeas(canvas, note, dcp, dep) {
      dcp = String(dcp);
      const d = storeFor(curType())[`dcp${dcp}_${dep}`] || null;
      const ass = assessFor(curType(), dcp, dep);
      if (note) note.textContent = '';
      if (!d || d.error) {
        showChartMessage(canvas, d ? friendlyError(d.error) : 'No data available');
        return { d };
      }
      const root = scaleMode === 'relative' ? d.relative_weekly_seasonality : d.weekly_seasonality;
      if (!root) {
        showChartMessage(canvas, `No ${scaleMode} seasonality data (this series has no forecast horizon).`);
        return { d };
      }
      hideChartMessage(canvas);

      const weeks = Array.from({length: 53}, (_, i) => i + 1);

      const hist = root.historical || {};
      const fc = root.forecast_derived || {};
      const inf = root.influenced_derived || {};

      const histMean = wkMap(hist, 'mean');
      const histStd = wkMap(hist, 'std');
      const fcMean = wkMap(fc, 'mean');
      const infMean = wkMap(inf, 'mean');

      const hideBand = ass.level === 'bad';
      const histMeanArr = weeks.map(w => histMean[w] ?? null);
      const histUpperArr = weeks.map(w => (!hideBand && histMean[w] != null && histStd[w] != null) ? histMean[w] + histStd[w] : null);
      const histLowerArr = weeks.map(w => (!hideBand && histMean[w] != null && histStd[w] != null) ? histMean[w] - histStd[w] : null);
      const fcMeanArr = weeks.map(w => fcMean[w] ?? null);
      const infMeanArr = weeks.map(w => infMean[w] ?? null);

      // What the shaded band is, and when not to trust it
      const bits = ['Shaded band = historical variation band: ±1σ of the pooled daily values of that ISO week, weekday effect removed. It is not a statistical confidence interval.'];
      if (hideBand) {
        bits.push(`Band hidden: ${ass.reasons.find(r => r.sev === 'bad')?.text || 'unreliable series'}`);
      } else if (!histUpperArr.some(v => v != null)) {
        bits.push('No band: fewer than 3 observations per ISO week.');
      } else if (ass.method === 'yoy_one_cycle') {
        bits.push('History is under two years, so each ISO week has data from at most two years and the band is rough.');
      }
      if (note) note.textContent = bits.join(' ');

      const chart = new Chart(canvas.getContext('2d'), {
        type: 'line',
        plugins: [dcpWeeksPlugin, seasAxisPlugin],
        data: {
          labels: weeks,
          datasets: [
            { label: 'Hist lower', data: histLowerArr, borderWidth: 0, pointRadius: 0, fill: false, spanGaps: false },
            { label: 'Hist upper', data: histUpperArr, borderWidth: 0, pointRadius: 0, fill: '-1',
              backgroundColor: 'rgba(26, 115, 232, 0.20)', spanGaps: false },
            { label: 'Historical Mean', data: histMeanArr, borderColor: 'rgb(26, 115, 232)',
              backgroundColor: 'transparent', borderWidth: 2, pointRadius: 2, spanGaps: false, order: 3 },
            { label: 'Forecast Derived', data: fcMeanArr, borderColor: 'rgb(254, 85, 87)',
              backgroundColor: 'transparent', borderWidth: 2, pointRadius: 2, spanGaps: false, order: 2 },
            { label: 'Influenced Derived', data: infMeanArr, borderColor: 'rgb(148, 92, 249)',
              backgroundColor: 'transparent', borderWidth: 2, pointRadius: 2, spanGaps: false, order: 1 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          devicePixelRatio: hostWin().devicePixelRatio || 1,
          plugins: {
            dcpWeeks: { segments: dcpWeekSegments(dcp) },
            legend: {
              position: 'top',
              labels: {
                usePointStyle: true, boxWidth: 8,
                filter: (item) => !item.text.includes('Hist lower') && !item.text.includes('Hist upper')
              }
            },
            tooltip: {
              enabled: seasTips,
              filter: (ctx) => {
                const lbl = ctx.dataset.label;
                return !lbl.includes('Hist lower') && !lbl.includes('Hist upper');
              }
            }
          },
          scales: {
            x: {
                ticks: { display: false },                                // drawn by the plugin
                afterFit: (scale) => { scale.height = WEEK_ROW_H + 26; }, // room for both rows
                grid: { display: false },
                border: { display: true }                                 // chart baseline
              },
            y: {
              title: { display: true, text: scaleMode === 'relative' ? 'Relative Seasonal Effect' : 'Seasonal Effect' },
              grid: { color: '#f1f5f9' }
            }
          }
        }
      });
      return { d, chart };
    }

    // ═══════════════════════════════════════════════════════════════════════
    // TAB 3: DATA QUALITY — one cell per series
    // ═══════════════════════════════════════════════════════════════════════

    function goToSeries(type, dcp, dep) {
      if (type && elType) { analysisType = type; elType.value = type; }
      elDcp.value = String(dcp);
      elDep.value = dep;
      setExpand('');
      selectTab('time-series');
      updateAll();
    }

    let qSort = 'dep';   // 'dep' = by departure time, 'worst' = least reliable first

    function renderQuality() {
      const wrap = modalEl.querySelector('#quality-wrap');
      wrap.innerHTML = '';
      const types = hasBothTypes ? ['lambda', 'alpha'] : [null];

      // Tools: sort order + link to the guide
      const tools = mk('div', 'stl-q-tools');
      tools.appendChild(mk('label', null, 'Sort rows'));
      const group = mk('div', 'stl-toggle-group');
      [['dep', 'By departure time'], ['worst', 'Least reliable first']].forEach(([mode, text]) => {
        const b = mk('button', mode === qSort ? 'active' : '', text);
        b.addEventListener('click', () => { qSort = mode; renderQuality(); });
        group.appendChild(b);
      });
      tools.appendChild(group);
      tools.appendChild(guideLink());
      wrap.appendChild(tools);

      types.forEach(type => {
        const name = type === 'alpha' ? 'Alpha' : type === 'lambda' ? 'Lambda' : 'Series';
        const section = mk('div', 'stl-q-section');
        section.appendChild(mk('div', 'stl-q-title', name));

        if (type && errors[type]) {
          section.appendChild(mk('div', 'stl-banner stl-banner--bad', `${name} analysis failed: ${errors[type]}`));
          wrap.appendChild(section);
          return;
        }

        const store = storeFor(type);
        const present = [];
        allDeps.forEach(dep => allDcps.forEach(dcp => {
          if (store[`dcp${dcp}_${dep}`] !== undefined) present.push(assessFor(type, dcp, dep));
        }));
        section.appendChild(mk('div', 'stl-q-counts', `${present.length} series: ${countsText(levelCounts(present))}`));

        // Split by method, in rank order
        const mc = methodCounts(store);
        const by = mk('div', 'stl-q-bymethod');
        by.appendChild(mk('span', null, 'By method, most → least trustworthy:'));
        METHOD_ORDER.forEach(k => {
          const chip = mk('span', `stl-code stl-code--${METHODS[k].level}`, `${METHODS[k].short} ${mc[k]}`);
          chip.title = `${METHODS[k].rank}. ${METHODS[k].label}: ${mc[k]} series`;
          by.appendChild(chip);
        });
        if (mc.error) by.appendChild(mk('span', 'stl-code stl-code--bad', `ERR ${mc.error}`));
        if (mc.unknown) by.appendChild(mk('span', 'stl-code stl-code--unknown', `? ${mc.unknown}`));
        section.appendChild(by);

        // Row order
        const rowInfo = (dep) => {
          let worst = 9, bad = 0, soft = 0;
          allDcps.forEach(dcp => {
            if (store[`dcp${dcp}_${dep}`] === undefined) return;
            const a = assessFor(type, dcp, dep);
            worst = Math.min(worst, LEVEL_ORDER[a.level]);
            if (a.level === 'bad') bad++; else if (a.level === 'caution' || a.level === 'unknown') soft++;
          });
          return { worst, bad, soft };
        };
        const depOrder = qSort === 'worst'
          ? [...allDeps].sort((x, y) => {
              const a = rowInfo(x), b = rowInfo(y);
              return (a.worst - b.worst) || (b.bad - a.bad) || (b.soft - a.soft) || x.localeCompare(y);
            })
          : allDeps;

        const table = mk('table', 'stl-q');
        const head = mk('tr');
        head.appendChild(mk('th', null, ''));
        allDcps.forEach(dcp => head.appendChild(mk('th', null, `DCP ${dcp}`)));
        table.appendChild(head);

        depOrder.forEach(dep => {
          const tr = mk('tr');
          tr.appendChild(mk('td', 'stl-q-row', depLabel(dep)));
          allDcps.forEach(dcp => {
            const td = mk('td');
            const exists = store[`dcp${dcp}_${dep}`] !== undefined;
            if (!exists) {
              td.appendChild(mk('button', 'stl-qcell stl-qcell--none', '·'));
            } else {
              const a = assessFor(type, dcp, dep);
              const code = a.level === 'unknown' ? '?' : (METHODS[a.method]?.short || '—');
              const btn = mk('button', `stl-qcell stl-qcell--${a.level}`, code);
              const rankTxt = a.rank ? `Method ${a.rank} of ${METHOD_ORDER.length}: ${METHODS[a.method].label}\n` : '';
              btn.title = `${name} · DCP ${dcp} · ${depLabel(dep)}\n${a.label}\n${rankTxt}`.replace(/\n$/, '') +
                (a.reasons.length ? '\n' + a.reasons.map(r => '• ' + r.text).join('\n') : '');
              btn.addEventListener('click', () => goToSeries(type, dcp, dep));
              td.appendChild(btn);
            }
            tr.appendChild(td);
          });
          table.appendChild(tr);
        });

        const holder = mk('div', 'stl-q-wrap');
        holder.appendChild(table);
        section.appendChild(holder);
        wrap.appendChild(section);
      });

      // Ordered legend
      const legend = mk('div', 'stl-q-legend');
      legend.appendChild(mk('span', null, 'Order, best → weakest: '));
      METHOD_ORDER.forEach((k, i) => {
        if (i) legend.appendChild(mk('span', null, ' → '));
        const c = mk('span', `stl-code stl-code--${METHODS[k].level}`, METHODS[k].short);
        c.title = `${METHODS[k].rank}. ${METHODS[k].label}`;
        legend.appendChild(c);
        legend.appendChild(mk('span', null, ` ${METHODS[k].label}`));
      });
      legend.appendChild(mk('span', null,
        ' · ERR = error · ? = quality unknown. Cell colour = final level (green reliable, amber caution, red unreliable); ' +
        'flags can lower it. ALL is the sum over departure times.'));
      wrap.appendChild(legend);
    }

    // ═══════════════════════════════════════════════════════════════════════
    // TAB 4: RELIABILITY GUIDE — what the levels and the 1–5 order mean
    // ═══════════════════════════════════════════════════════════════════════

    function renderGuide() {
      const wrap = modalEl.querySelector('#guide-wrap');
      wrap.innerHTML = '';

      const box = (title, sub) => {
        const b = mk('div', 'stl-chart-box');
        const t = mk('div', 'stl-chart-box__title', title);
        if (sub) t.appendChild(mk('span', null, '— ' + sub));
        b.appendChild(t);
        wrap.appendChild(b);
        return b;
      };
      const para = (parent, text) => parent.appendChild(mk('div', 'stl-g-p', text));
      const table = (headers, rows) => {
        const t = mk('table', 'stl-g');
        const h = mk('tr');
        headers.forEach(x => h.appendChild(mk('th', null, x)));
        t.appendChild(h);
        rows.forEach(r => {
          const tr = mk('tr');
          r.forEach(c => {
            const td = mk('td');
            if (c && typeof c === 'object') td.appendChild(c); else td.textContent = c == null ? '' : String(c);
            tr.appendChild(td);
          });
          t.appendChild(tr);
        });
        const holder = mk('div', 'stl-g-wrap');
        holder.appendChild(t);
        return holder;
      };
      const badge = (lvl, text) => mk('span', `stl-badge stl-badge--${lvl}`, text ?? LEVEL_LABEL[lvl]);
      const code = (k) => mk('span', `stl-code stl-code--${METHODS[k].level}`, METHODS[k].short);

      // 1) the ladder
      const b1 = box('Method order: from most to least trustworthy', 'how seasonality was estimated');
      para(b1, 'Each series is estimated with the best method its history allows. The number is the order of trust: 1 measures seasonality most directly on the series itself, 5 does not separate it at all.');
      b1.appendChild(table(
        ['Order', 'Code', 'Method', 'What it does', 'Used when (backend defaults)', 'Starting level', 'In this viewer'],
        METHOD_ORDER.map(k => {
          const m = METHODS[k];
          const o = mk('span', 'stl-g-order', String(m.rank));
          return [o, code(k), m.label, m.what, m.when, badge(m.level), m.effect];
        })
      ));
      b1.appendChild(mk('div', 'stl-note',
        'Orders 1 and 2 are both full estimates from at least two years of the series\' own data and get the same level. 1 ranks first because it works on the actual daily values, while 2 relies on estimated weekday factors, so the order between them is a tiebreak, not a difference in trust. From 3 down, seasonality is no longer fully measured on the series itself. ' +
        'The order is my judgment of how much each method relies on assumptions, not a measured accuracy.'));

      // 2) flags
      const b2 = box('Flags that lower the level, whatever the method');
      para(b2, 'The method sets the starting level. These flags can only lower it, never raise it.');
      b2.appendChild(table(
        ['', 'Flag', 'Level', 'What it means'],
        [
          ['', 'Backend error for the series', badge('bad'), 'No chart is drawn. The message says why (for example too few valid observations).'],
          ['', 'Recent level shift added to the trend', badge('caution'), 'A persistent recent change in level was added to the trend, so the baseline is less certain. Shown as a dashed line and a shaded window on the Time Series chart.'],
          ['', 'Weekday schedules never overlap', badge('caution'), 'No flight day is shared between the old and the new schedule, so weekday effects cannot be compared. Level-shift detection is skipped.'],
          ['', 'Weekday adjustment did not converge', badge('caution'), 'The estimate of the weekday factors had not settled.'],
          ['', `${(EXCLUDED_CAUTION_SHARE * 100).toFixed(0)}% or more of the rows excluded`, badge('caution'), 'Zero or invalid values are kept out of the model. Below this share the exclusion is only listed as information.'],
          ['', `${(CLIPPED_CAUTION_SHARE * 100).toFixed(0)}% or more of the rows clipped`, badge('caution'), 'Extreme values are limited for fitting only (the backend always clips about 2%). Charts show the original values.'],
          ['', 'Flight days changed over time', badge('info', 'Info'), 'Listed for context. It does not change the level.'],
          ['', 'Quality details missing (older backend)', badge('unknown'), 'Never shown as Reliable, because nothing was checked.']
        ]
      ));

      // 3) how the final level is decided
      const b3 = box('How the final level is decided');
      para(b3, 'The worst applicable level wins: Unreliable, then Caution, then Reliable. "Quality unknown" replaces Reliable when the backend does not report details.');
      b3.appendChild(table(
        ['', 'Level', 'Seasonality band (weekly chart)', 'Booking Curve verdict'],
        [
          ['', badge('ok'), 'Drawn', 'Shown as computed'],
          ['', badge('caution'), 'Drawn (rough for one-year seasonality)', 'Prefixed "Indicative"'],
          ['', badge('unknown'), 'Drawn', 'Prefixed "Indicative"'],
          ['', badge('bad'), 'Hidden, with the reason', '"Not assessed"']
        ]
      ));
      b3.appendChild(mk('div', 'stl-note', 'These are rules of thumb on the backend\'s default thresholds. Check them on a few real ODs before relying on a verdict.'));

      // 4) this result
      const b4 = box('In this result', 'series per method');
      const types = hasBothTypes ? ['lambda', 'alpha'] : [null];
      const counts = {};
      types.forEach(t => { counts[t] = errors[t] ? null : methodCounts(storeFor(t)); });
      const keysShown = [...METHOD_ORDER];
      if (types.some(t => counts[t] && counts[t].error)) keysShown.push('error');
      if (types.some(t => counts[t] && counts[t].unknown)) keysShown.push('unknown');
      const barCell = (c, k) => {
        const holder = mk('span', 'stl-bar-cell');
        const bar = mk('span', 'stl-bar');
        const lvl = k === 'unknown' ? 'unknown' : METHODS[k].level;
        const fill = mk('span', `stl-bar__fill stl-bar__fill--${lvl}`);
        fill.style.width = `${c.total ? (c[k] / c.total) * 100 : 0}%`;
        bar.appendChild(fill);
        holder.appendChild(bar);
        holder.appendChild(mk('span', null, String(c[k])));
        return holder;
      };
      b4.appendChild(table(
        ['Order', 'Method', ...types.map(t => (t === 'alpha' ? 'Alpha' : t === 'lambda' ? 'Lambda' : 'Series'))],
        keysShown.map(k => {
          const label = k === 'unknown' ? '? quality unknown (older backend)' : `${METHODS[k].short}  ${METHODS[k].label}`;
          const order = METHODS[k] && METHODS[k].rank ? mk('span', 'stl-g-order', String(METHODS[k].rank)) : '';
          return [order, label, ...types.map(t => (counts[t] ? barCell(counts[t], k) : 'analysis failed'))];
        })
      ));
      const open = mk('button', 'stl-link', 'See every series in the Data Quality tab');
      open.style.marginLeft = '0';
      open.addEventListener('click', () => selectTab('quality'));
      b4.appendChild(open);
    }

    // ═══════════════════════════════════════════════════════════════════════
    // TAB 5: DIAGNOSTICS — Heatmap + Residuals + Quadrant
    // ═══════════════════════════════════════════════════════════════════════
    function renderHeatmap() {
      const wrap = modalEl.querySelector('#heatmap-wrap');
      const dc = doc();
      const dep = elDep.value;
      const typeLabel = hasBothTypes ? `${analysisType.toUpperCase()} · ` : '';
      modalEl.querySelector('#heat-subtitle').textContent = `— ${typeLabel}${depLabel(dep)} · % gap of the system forecast vs the trend forecast`;

      const allDates = new Set();
      const store = getStore();

      for (let dcp = 1; dcp <= 16; dcp++) {
        const d = store[`dcp${dcp}_${dep}`];
        if (!d || d.error) continue;
        d.historical?.dates?.forEach(dt => allDates.add(dt));
        d.system_forecast?.dates?.forEach(dt => allDates.add(dt));
        d.trend_forecast?.dates?.forEach(dt => allDates.add(dt));
      }

      const sortedDates = [...allDates].sort();
      if (sortedDates.length === 0) {
        wrap.innerHTML = `<div class="stl-empty-state">No data available for heatmap</div>`;
        return;
      }

      const toIdx = (arr) => new Map((arr || []).map((v, i) => [v, i]));
      const matrix = [];
      const rowLabels = [];

      for (let dcp = 1; dcp <= 16; dcp++) {
        const d = store[`dcp${dcp}_${dep}`];
        const dcpInfo = DCP_DATA.find(x => x.DCP === dcp);
        rowLabels.push(dcpInfo ? `DCP ${dcp} (${dcpInfo['DyPr Start']}-${dcpInfo['DyPr End']}d)` : `DCP ${dcp}`);

        if (!d || d.error) {
          matrix.push(sortedDates.map(() => null));
          continue;
        }

        const sysM = toIdx(d.system_forecast?.dates);
        const trM = toIdx(d.trend_forecast?.dates);
        const hiM = toIdx(d.historical?.dates);

        matrix.push(sortedDates.map(date => {
          const si = sysM.get(date), ti = trM.get(date), hi = hiM.get(date);
          const sysVal = si !== undefined ? d.system_forecast.values[si] : null;
          let trendVal = ti !== undefined ? d.trend_forecast.values[ti] : null;
          if (trendVal == null && hi !== undefined) trendVal = d.historical.trend[hi];
          if (sysVal == null || trendVal == null || trendVal === 0) return null;
          return ((sysVal - trendVal) / Math.abs(trendVal)) * 100;
        }));
      }

      const allValues = matrix.flat().filter(v => v !== null);
      const maxAbs = allValues.length ? allValues.reduce((m, v) => Math.max(m, Math.abs(v)), 0) : 0;
      const clampMax = Math.max(maxAbs, 1);
      const textColor = (pct) => pct === null ? '#94a3b8' : (Math.abs(pct / clampMax) > 0.5 ? '#fff' : '#334155');

      const grid = dc.createElement('div');
      grid.className = 'heatmap-grid';
      grid.style.gridTemplateColumns = `120px repeat(${sortedDates.length}, minmax(50px, 1fr))`;

      const corner = dc.createElement('div');
      corner.style.cssText = 'padding: 4px;';
      grid.appendChild(corner);

      sortedDates.forEach(date => {
        const col = dc.createElement('div');
        col.className = 'heatmap-col-label';
        col.textContent = date.slice(5);
        col.title = date;
        grid.appendChild(col);
      });

      matrix.forEach((row, rIdx) => {
        const rowLabel = dc.createElement('div');
        rowLabel.className = 'heatmap-row-label';
        rowLabel.textContent = rowLabels[rIdx];
        grid.appendChild(rowLabel);

        row.forEach((val, cIdx) => {
          const cell = dc.createElement('div');
          cell.className = 'heatmap-cell';
          cell.style.backgroundColor = divergingColor(val === null ? null : val / clampMax);
          cell.style.color = textColor(val);
          cell.textContent = val !== null ? `${val.toFixed(1)}%` : '—';
          cell.title = `${rowLabels[rIdx]}\n${sortedDates[cIdx]}\nSystem vs Trend: ${val !== null ? val.toFixed(2) + '%' : 'N/A'}`;
          grid.appendChild(cell);
        });
      });

      wrap.innerHTML = '';
      wrap.appendChild(grid);

      const legend = dc.createElement('div');
      legend.className = 'heatmap-legend';
      legend.innerHTML = `
        <span>System &lt; Trend</span>
        <div class="heatmap-legend-bar"></div>
        <span>System &gt; Trend</span>
        <span style="margin-left: 12px;">Max deviation: ±${clampMax.toFixed(1)}%</span>
      `;
      wrap.appendChild(legend);
    }

    // Residual diagnostics of the selected series (descriptive, in-sample)
    function renderResid() {
      const d = getData();
      const typeLabel = hasBothTypes ? `${analysisType.toUpperCase()} · ` : '';
      const grid = modalEl.querySelector('#resid-grid');
      const note = modalEl.querySelector('#resid-note');
      grid.innerHTML = '';
      note.textContent = '';
      if (chartResid) { chartResid.destroy(); chartResid = null; }
      modalEl.querySelector('#resid-subtitle').textContent = d && !d.error
        ? `— ${typeLabel}DCP ${elDcp.value} · ${depLabel(elDep.value)} · median by weekday` : '';

      if (!d || d.error) {
        showChartMessage(residCanvas, d ? friendlyError(d.error) : 'No data available');
        return;
      }
      const rd = d.residual_diagnostics;
      if (!rd) {
        showChartMessage(residCanvas, 'This backend version does not report residual diagnostics.');
        return;
      }
      hideChartMessage(residCanvas);

      const byDow = new Map((rd.by_weekday || []).map(r => [r.dow, r]));
      const fitData = WEEKDAYS.map((_, i) => byDow.get(i)?.fit_residual_median ?? null);
      const rawData = WEEKDAYS.map((_, i) => byDow.get(i)?.raw_discrepancy_median ?? null);

      chartResid = new Chart(residCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: WEEKDAYS,
          datasets: [
            { label: 'Fit residual (median)', data: fitData, backgroundColor: 'rgba(26, 115, 232, 0.6)' },
            { label: 'Raw discrepancy (median)', data: rawData, backgroundColor: 'rgba(234, 67, 53, 0.6)' }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          devicePixelRatio: hostWin().devicePixelRatio || 1,
          plugins: {
            legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8 } },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const rec = byDow.get(ctx.dataIndex);
                  const n = ctx.datasetIndex === 0 ? rec?.fit_residual_count : rec?.raw_discrepancy_count;
                  return `${ctx.dataset.label}: ${fmtNum(ctx.parsed.y)} (n=${n ?? 0})`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, title: { display: true, text: 'Weekday' } },
            y: { title: { display: true, text: 'Median, original units' }, grid: { color: '#f1f5f9' } }
          }
        }
      });

      const ym = rd.by_year_month || [];
      const years = [...new Set(ym.map(r => r.year))].sort((a, b) => a - b);
      const maxAbs = ym.reduce((m, r) => Math.max(m, Math.abs(r.raw_discrepancy_median || 0)), 0) || 1;
      const lookup = new Map(ym.map(r => [`${r.year}-${r.month}`, r]));
      const g = mk('div', 'heatmap-grid');
      g.style.gridTemplateColumns = '60px repeat(12, minmax(46px, 1fr))';
      g.appendChild(mk('div'));
      MONTHS.forEach(m => g.appendChild(mk('div', 'heatmap-col-label', m)));
      years.forEach(y => {
        g.appendChild(mk('div', 'heatmap-row-label', String(y)));
        for (let m = 1; m <= 12; m++) {
          const rec = lookup.get(`${y}-${m}`);
          const cell = mk('div', 'heatmap-cell');
          if (rec) {
            const v = rec.raw_discrepancy_median;
            cell.style.backgroundColor = divergingColor(v / maxAbs);
            cell.style.color = Math.abs(v / maxAbs) > 0.5 ? '#fff' : '#334155';
            cell.textContent = fmtNum(v);
            cell.title = `${MONTHS[m - 1]} ${y}\nraw discrepancy: ${fmtNum(v)} (n=${rec.raw_discrepancy_count})\nfit residual: ${fmtNum(rec.fit_residual_median)} (n=${rec.fit_residual_count})`;
          } else {
            cell.style.backgroundColor = '#f1f5f9';
            cell.style.color = '#94a3b8';
            cell.textContent = '—';
          }
          g.appendChild(cell);
        }
      });
      grid.appendChild(g);

      note.textContent = 'Descriptive in-sample diagnostics, not forecast validation. A weekday bar far from 0 suggests the weekday adjustment is not capturing that day. ' +
        '"Raw discrepancy" uses the original values, so it also shows what clipping for fitting hid.';
    }

    function renderQuadrant() {
      const wrap = modalEl.querySelector('#quadrant-wrap');
      const dc = doc();
      const tooltip = dc.createElement('div');
      tooltip.className = 'quadrant-tooltip';
      const dep = elDep.value;
      modalEl.querySelector('#quad-subtitle').textContent = `— ${depLabel(dep)}`;

      if (!hasBothTypes) {
        wrap.innerHTML = `<div class="stl-empty-state">Quadrant view requires both Alpha and Lambda analysis. Enable dual-mode in the backend.</div>`;
        return;
      }
      if (errors.alpha || errors.lambda) {
        wrap.innerHTML = `<div class="stl-empty-state">Quadrant view needs both Alpha and Lambda, and one analysis failed.</div>`;
        return;
      }

      const points = [];
      const dcpColors = [
        '#1a73e8','#1765cc','#1558b0','#34a853','#2d9247','#26803b',
        '#fbbc04','#e6ac04','#d49a03','#ea4335','#d63b2a','#c23320',
        '#9334e6','#7f2bc7','#6b22a8','#571a89'
      ];
      const toIdx = (arr) => new Map((arr || []).map((v, i) => [v, i]));

      for (let dcp = 1; dcp <= 16; dcp++) {
        const key = `dcp${dcp}_${dep}`;
        const a = byDcpAlpha[key];
        const l = byDcpLambda[key];
        if (!a || a.error || !l || l.error) continue;

        const aSys = toIdx(a.system_forecast?.dates), aHist = toIdx(a.historical?.dates);
        const lSys = toIdx(l.system_forecast?.dates), lHist = toIdx(l.historical?.dates);
        const dates = new Set([...aSys.keys(), ...aHist.keys(), ...lSys.keys(), ...lHist.keys()]);

        dates.forEach(date => {
          const as = aSys.get(date), ah = aHist.get(date), ls = lSys.get(date), lh = lHist.get(date);
          let alphaVal = as !== undefined ? a.system_forecast.values[as] : null;
          if (alphaVal == null && ah !== undefined) alphaVal = a.historical.actual[ah];
          let lambdaVal = ls !== undefined ? l.system_forecast.values[ls] : null;
          if (lambdaVal == null && lh !== undefined) lambdaVal = l.historical.actual[lh];

          if (alphaVal != null && lambdaVal != null && alphaVal > 0) {
            points.push({
              x: alphaVal, y: lambdaVal, dcp, date,
              isHistorical: ah !== undefined || lh !== undefined,
              alphaSource: as !== undefined ? 'system' : 'actual',
              lambdaSource: ls !== undefined ? 'system' : 'actual'
            });
          }
        });
      }

      if (points.length === 0) {
        wrap.innerHTML = `<div class="stl-empty-state">No paired Alpha-Lambda data available for ${esc(depLabel(dep))}</div>`;
        return;
      }

      const alphas = points.map(p => p.x).sort((a, b) => a - b);
      const lambdas = points.map(p => p.y).sort((a, b) => a - b);
      const medianAlpha = alphas[Math.floor(alphas.length / 2)];
      const medianLambda = lambdas[Math.floor(lambdas.length / 2)];

      const width = wrap.clientWidth || 800;
      const height = 400;
      const margin = { top: 20, right: 30, bottom: 50, left: 60 };
      const innerW = width - margin.left - margin.right;
      const innerH = height - margin.top - margin.bottom;

      const minAlpha = alphas[0] * 0.9;
      const maxAlpha = alphas[alphas.length - 1] * 1.1;
      const minLambda = lambdas[0] * 0.9;
      const maxLambda = lambdas[lambdas.length - 1] * 1.1;

      const xScale = (v) => margin.left + ((v - minAlpha) / ((maxAlpha - minAlpha) || 1)) * innerW;
      const yScale = (v) => margin.top + innerH - ((v - minLambda) / ((maxLambda - minLambda) || 1)) * innerH;

      const SVG_NS = 'http://www.w3.org/2000/svg';
      const svg = dc.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'quadrant-svg');
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

      const mx = xScale(medianAlpha), my = yScale(medianLambda);
      const quadColors = ['rgba(26,115,232,0.06)', 'rgba(52,168,83,0.06)', 'rgba(251,188,4,0.06)', 'rgba(234,67,53,0.06)'];
      const quadLabels = [
        'High λ · Low α (Big market, price-insensitive)',
        'High λ · High α (Big market, price-sensitive)',
        'Low λ · Low α (Small market, price-insensitive)',
        'Low λ · High α (Small market, price-sensitive)'
      ];

      let html = '';
      html += `<rect x="${margin.left}" y="${margin.top}" width="${mx - margin.left}" height="${my - margin.top}" fill="${quadColors[0]}"/>`;
      html += `<rect x="${mx}" y="${margin.top}" width="${margin.left + innerW - mx}" height="${my - margin.top}" fill="${quadColors[1]}"/>`;
      html += `<rect x="${margin.left}" y="${my}" width="${mx - margin.left}" height="${margin.top + innerH - my}" fill="${quadColors[2]}"/>`;
      html += `<rect x="${mx}" y="${my}" width="${margin.left + innerW - mx}" height="${margin.top + innerH - my}" fill="${quadColors[3]}"/>`;
      html += `<text class="quadrant-quad-label" x="${(margin.left + mx) / 2}" y="${(margin.top + my) / 2}">${quadLabels[0]}</text>`;
      html += `<text class="quadrant-quad-label" x="${(mx + margin.left + innerW) / 2}" y="${(margin.top + my) / 2}">${quadLabels[1]}</text>`;
      html += `<text class="quadrant-quad-label" x="${(margin.left + mx) / 2}" y="${(my + margin.top + innerH) / 2}">${quadLabels[2]}</text>`;
      html += `<text class="quadrant-quad-label" x="${(mx + margin.left + innerW) / 2}" y="${(my + margin.top + innerH) / 2}">${quadLabels[3]}</text>`;
      html += `<line class="quadrant-axis" x1="${margin.left}" y1="${margin.top + innerH}" x2="${margin.left + innerW}" y2="${margin.top + innerH}"/>`;
      html += `<line class="quadrant-axis" x1="${margin.left}" y1="${margin.top}" x2="${margin.left}" y2="${margin.top + innerH}"/>`;
      html += `<line class="quadrant-median" x1="${mx}" y1="${margin.top}" x2="${mx}" y2="${margin.top + innerH}"/>`;
      html += `<line class="quadrant-median" x1="${margin.left}" y1="${my}" x2="${margin.left + innerW}" y2="${my}"/>`;
      html += `<text class="quadrant-label" x="${margin.left + innerW / 2}" y="${height - 10}" text-anchor="middle">Alpha (inverse elasticity) → lower α = less price sensitive</text>`;
      html += `<text class="quadrant-label" x="15" y="${margin.top + innerH / 2}" text-anchor="middle" transform="rotate(-90, 15, ${margin.top + innerH / 2})">Lambda (unconstrained demand) → higher λ = bigger market</text>`;
      html += `<text class="quadrant-label" x="${mx}" y="${margin.top + innerH + 15}" text-anchor="middle" fill="#ea4335" font-weight="600">median α</text>`;
      html += `<text class="quadrant-label" x="${margin.left - 10}" y="${my}" text-anchor="end" fill="#ea4335" font-weight="600">median λ</text>`;
      DCP_DATA.forEach((d, i) => {
        const lx = margin.left + (i % 8) * 90;
        const ly = 10 + Math.floor(i / 8) * 18;
        html += `<rect x="${lx}" y="${ly}" width="10" height="10" fill="${dcpColors[i]}" rx="2"/>`;
        html += `<text class="quadrant-label" x="${lx + 14}" y="${ly + 9}" fill="#475569">DCP ${d.DCP}</text>`;
      });
      svg.innerHTML = html;

      points.forEach(p => {
        const circle = dc.createElementNS(SVG_NS, 'circle');
        circle.setAttribute('class', 'quadrant-point');
        circle.setAttribute('cx', xScale(p.x));
        circle.setAttribute('cy', yScale(p.y));
        circle.setAttribute('r', 3 + (p.dcp / 16) * 5);
        circle.setAttribute('fill', dcpColors[p.dcp - 1] || '#999');
        circle.setAttribute('fill-opacity', p.isHistorical ? 0.9 : 0.5);
        circle.setAttribute('stroke', '#fff');
        circle.setAttribute('stroke-width', '1');

        circle.addEventListener('mouseenter', (e) => {
          const r = wrap.getBoundingClientRect();
          tooltip.style.display = 'block';
          tooltip.style.left = (e.clientX - r.left + 10) + 'px';
          tooltip.style.top = (e.clientY - r.top - 10) + 'px';
          tooltip.textContent = `DCP ${p.dcp} · ${p.date}\nα = ${p.x.toFixed(4)} (${p.alphaSource})\nλ = ${p.y.toFixed(1)} (${p.lambdaSource})\nElasticity at p = −p/α (−1 at p = α)`;
        });
        circle.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });
        svg.appendChild(circle);
      });

      wrap.innerHTML = '';
      wrap.appendChild(svg);
      wrap.appendChild(tooltip);
    }

// ═══════════════════════════════════════════════════════════════════════
// INFLUENCE TRIAGE — based on the Weekly Seasonality band (trend removed)
// ═══════════════════════════════════════════════════════════════════════
const TRIAGE_MIN_INFLUENCE = 0.005;   // hide series with |influence| < 0.5%
const TRIAGE_K = 1.5;                 // |z| above this = outside the band (blue band = 1σ) Use 2 if it flags too much, or 1 to match the blue band exactly.
const VERDICT = {
  out:  { rank: 0, cls: 'high',  text: 'Influence moves outside band' },
  both: { rank: 1, cls: 'warn',  text: 'Both outside band' },
  back: { rank: 2, cls: 'ok',    text: 'Influence brings back into band' },
  in:   { rank: 3, cls: 'ok',    text: 'Within band' },
  na:   { rank: 4, cls: 'muted', text: 'Not assessed' }
};
const wkMap = (obj, field) => {
  const m = {};
  if (obj?.weeks) obj.weeks.forEach((w, i) => { m[w] = obj[field]?.[i]; });
  return m;
};

function triageRows(type) {
  const store = storeFor(type);
  const rows = [];
  allDeps.forEach(dep => allDcps.forEach(dcp => {
    const d = store[`dcp${dcp}_${dep}`];
    if (!d || d.error) return;

    // Influence % on the raw forecasts (same as the Time Series chip)
    const sysM = new Map((d.system_forecast?.dates || []).map((t, i) => [t, d.system_forecast.values[i]]));
    let sS = 0, sI = 0;
    (d.influenced_forecast?.dates || []).forEach((t, i) => {
      const s = sysM.get(t), v = d.influenced_forecast.values[i];
      if (Number.isFinite(s) && Number.isFinite(v)) { sS += s; sI += v; }
    });
    if (!sS) return;
    const infPct = sI / sS - 1;
    if (Math.abs(infPct) < TRIAGE_MIN_INFLUENCE) return;

    const assess = assessFor(type, dcp, dep);
    const root = d.relative_weekly_seasonality || d.weekly_seasonality;   // relative = comparable across series
    const mean = wkMap(root?.historical, 'mean'), sd = wkMap(root?.historical, 'std');
    const fc = wkMap(root?.forecast_derived, 'mean'), inf = wkMap(root?.influenced_derived, 'mean');

    let worst = VERDICT.na, nWorst = 0, nWeeks = 0, maxZ = null, maxShift = 0;
    if (assess.level !== 'bad') {
      Object.keys(inf).forEach(w => {
        const m = mean[w], s = sd[w], iv = inf[w], sv = fc[w];
        if (m == null || !(s > 0) || iv == null || sv == null) return;
        nWeeks++;
        const zi = (iv - m) / s, zs = (sv - m) / s;
        const oi = Math.abs(zi) > TRIAGE_K, os = Math.abs(zs) > TRIAGE_K;
        const v = oi ? (os ? VERDICT.both : VERDICT.out) : (os ? VERDICT.back : VERDICT.in);
        if (v.rank < worst.rank) { worst = v; nWorst = 0; }
        if (v === worst) nWorst++;
        if (maxZ == null || Math.abs(zi) > Math.abs(maxZ)) maxZ = zi;
        maxShift = Math.max(maxShift, Math.abs(zi - zs));
      });
    }
    rows.push({ dep, dcp, assess, infPct, nWeeks, maxZ, maxShift, worst, nWorst,
                indicative: assess.level === 'caution' || assess.level === 'unknown' });
  }));
  return rows.sort((a, b) =>
    (a.worst.rank - b.worst.rank) ||
    (b.maxShift - a.maxShift) ||
    (LEVEL_ORDER[a.assess.level] - LEVEL_ORDER[b.assess.level]) ||
    (Math.abs(b.infPct) - Math.abs(a.infPct)));
}

function renderTriage() {
  const wrap = modalEl.querySelector('#triage-wrap');
  wrap.innerHTML = '';
  const type = curType();
  const name = type === 'alpha' ? 'Alpha' : type === 'lambda' ? 'Lambda' : 'Series';
  if (type && errors[type]) {
    wrap.appendChild(mk('div', 'stl-banner stl-banner--bad', `${name} analysis failed: ${errors[type]}`));
    return;
  }
  const rows = triageRows(type);
  wrap.appendChild(mk('div', 'stl-q-counts',
    `${name}: ${rows.length} influenced series (|influence| ≥ ${(TRIAGE_MIN_INFLUENCE * 100).toFixed(1)}%). Click a row to open it.`));
  if (!rows.length) return;

  const table = mk('table', 'curve-table stl-triage');
  const head = mk('tr');
  ['#', 'Departure time', 'DCP', 'Influence vs system', 'Max |z| influenced',
   'Max shift by influence (σ)', 'Weeks', 'Series', 'Worst week verdict']
    .forEach(h => head.appendChild(mk('th', null, h)));
  table.appendChild(head);

  rows.forEach((r, i) => {
    const tr = mk('tr');
    [String(i + 1), depLabel(r.dep), `DCP ${r.dcp}`, fmtPct(r.infPct),
     r.maxZ == null ? '—' : r.maxZ.toFixed(1),
     r.nWeeks ? r.maxShift.toFixed(1) : '—',
     String(r.nWeeks)]
      .forEach(c => tr.appendChild(mk('td', null, c)));

    tr.appendChild(qualityCell(r.assess));

    const ind = r.indicative && r.worst !== VERDICT.na;
    const tf = mk('td');
    tf.appendChild(mk('span', `curve-flag ${r.worst.cls}${ind ? ' indicative' : ''}`,
      `${ind ? 'Indicative · ' : ''}${r.worst.text}${r.nWeeks && r.worst !== VERDICT.na ? ` (${r.nWorst} wk)` : ''}`));
    tr.appendChild(tf);

    tr.addEventListener('click', () => goToSeries(type, r.dcp, r.dep));
    table.appendChild(tr);
  });

  const holder = mk('div');
  holder.style.overflowX = 'auto';
  holder.appendChild(table);
  wrap.appendChild(holder);
  wrap.appendChild(mk('div', 'stl-note',
    `Uses the Weekly Seasonality band (trend and weekday effect removed). z = (derived − historical mean) ÷ historical σ per ISO week; ` +
    `"outside" = |z| > ${TRIAGE_K}. Shift = how many σ the influence moved the week vs the system forecast. ` +
    'Unreliable series are not assessed; Caution series are indicative.'));
}

    // ═══════════════════════════════════════════════════════════════════════
    // TAB 2: BOOKING CURVE
    // ═══════════════════════════════════════════════════════════════════════

    function getCurveIndex() {
      const k = `${hasBothTypes ? analysisType : 'single'}|${elDep.value}`;
      if (!curveCache.has(k)) curveCache.set(k, buildCurveIndex(getStore(), elDep.value, allDcps));
      return curveCache.get(k);
    }

    function populateCurveWeeks() {
      const idx = getCurveIndex();
      const prev = elCurveWeek.value;
      elCurveWeek.innerHTML = '';
      idx.weeks.forEach(fw => {
        const o = mk('option');
        o.value = fw.key;
        o.textContent = `${fw.influenced ? '★ ' : ''}${fw.year}-W${String(fw.week).padStart(2, '0')} · ${fw.minDate} → ${fw.maxDate}`;
        elCurveWeek.appendChild(o);
      });
      if (idx.weeks.some(w => w.key === prev)) {
        elCurveWeek.value = prev;
      } else {
        const first = idx.weeks.find(w => w.influenced) || idx.weeks[0];
        if (first) elCurveWeek.value = first.key;
      }
    }

    function renderCurveTable(rows) {
      elCurveTable.innerHTML = '';
      if (!rows.length) return;

      const head = mk('tr');
      ['DCP', 'Hist. median', 'Hist. range', 'Last year', 'This year (realized / system)',
       'Influenced', 'Influence vs system', 'Influenced vs hist. median', 'Series', 'Assessment']
        .forEach(h => head.appendChild(mk('th', null, h)));
      elCurveTable.appendChild(head);

      rows.forEach(r => {
        const tr = mk('tr');
        const cells = [
          `DCP ${r.dcp}`,
          r.histMedian != null ? `${fmtNum(r.histMedian)} (${r.nYears}y)` : '—',
          r.histMin != null ? `${fmtNum(r.histMin)} – ${fmtNum(r.histMax)}` : '—',
          fmtNum(r.lastYear),
          r.sys != null ? fmtNum(r.sys) : r.act != null ? `${fmtNum(r.act)} (realized)` : '—',
          fmtNum(r.inf),
          (r.inf != null && r.sys) ? fmtPct(r.inf / r.sys - 1) : '—',
          (r.inf != null && r.histMedian) ? fmtPct(r.inf / r.histMedian - 1) : '—',
        ];
        cells.forEach(c => tr.appendChild(mk('td', null, c)));

        tr.appendChild(qualityCell(r.assess));

        const flag = curveFlag(r);
        const td = mk('td');
        td.appendChild(mk('span', `curve-flag ${flag.cls}${flag.indicative ? ' indicative' : ''}`, flag.text));
        tr.appendChild(td);
        elCurveTable.appendChild(tr);
      });
    }

    function renderCurve() {
      if (chartCurve) { chartCurve.destroy(); chartCurve = null; }

      const idx = getCurveIndex();
      const fw = idx.weeks.find(w => w.key === elCurveWeek.value);
      const typeLabel = hasBothTypes ? `${analysisType.toUpperCase()} · ` : '';
      const statusSlot = modalEl.querySelector('#curve-status');
      statusSlot.innerHTML = '';
      modalEl.querySelector('#curve-subtitle').textContent = fw
        ? `— ${typeLabel}${depLabel(elDep.value)} · ${fw.year}-W${String(fw.week).padStart(2, '0')} · ${curveScale === 'index' ? 'index vs historical median' : 'raw'}`
        : '';
      elCurveLog.disabled = curveScale === 'index';

      if (!fw) {
        showChartMessage(curveCanvas, 'No forecast departure weeks available');
        renderCurveTable([]);
        return;
      }

      const rows = allDcps.map(dcp => {
        const row = curveRow(idx, dcp, fw);
        row.assess = assessFor(curType(), dcp, elDep.value);
        return row;
      });

      // Quality summary across the DCPs of this departure time
      const counts = levelCounts(rows.map(r => r.assess));
      const worst = counts.bad ? 'bad' : counts.unknown ? 'unknown' : counts.caution ? 'caution' : 'ok';
      const strip = mk('div', `stl-status stl-status--${worst}`);
      strip.appendChild(mk('span', `stl-badge stl-badge--${worst}`, 'Series quality'));
      strip.appendChild(mk('span', null, `${countsText(counts)} (across DCPs of ${depLabel(elDep.value)})`));
      strip.appendChild(guideLink());
      statusSlot.appendChild(strip);

      renderCurveTable(rows);

      if (!rows.some(r => r.sys != null || r.inf != null || r.act != null)) {
        showChartMessage(curveCanvas, 'No data for this week');
        return;
      }
      hideChartMessage(curveCanvas);

      const useLog = curveScale === 'raw' && curveLog;
      const tf = (v, r) => {
        if (v == null) return null;
        if (curveScale === 'index') return r.histMedian ? v / r.histMedian : null;
        if (useLog && v <= 0) return null;
        return v;
      };
      const series = key => rows.map(r => tf(r[key], r));

      const datasets = [
        { _key: 'histMin', _band: true, label: 'Hist min', data: series('histMin'),
          borderWidth: 0, pointRadius: 0, fill: false },
        { _key: 'histMax', _band: true, label: 'Hist max', data: series('histMax'),
          borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: 'rgba(26,115,232,0.15)' },
        { _key: 'histMedian', label: 'Previous years (median)', data: series('histMedian'),
          borderColor: 'rgb(26,115,232)', borderWidth: 2, pointRadius: 3 },
        { _key: 'lastYear', label: 'Last year', data: series('lastYear'),
          borderColor: 'rgba(26,115,232,0.55)', borderDash: [4, 4], borderWidth: 1.5, pointRadius: 2 },
        { _key: 'act', label: 'This year (realized)', data: series('act'),
          borderColor: 'rgb(15,23,42)', borderWidth: 2, pointRadius: 3 },
        { _key: 'sys', label: 'System Forecast', data: series('sys'),
          borderColor: 'rgb(234,67,53)', borderWidth: 2, pointRadius: 3 },
        { _key: 'inf', label: 'Influenced Forecast', data: series('inf'),
          borderColor: 'rgb(137,80,196)', borderWidth: 2.5, pointRadius: 4 },
      ];
      if (curveScale === 'index') {
        datasets.push({ _key: null, _band: true, label: 'Historical = 1.0', data: rows.map(() => 1),
          borderColor: '#94a3b8', borderDash: [2, 3], borderWidth: 1, pointRadius: 0 });
      }
      datasets.forEach(d => { d.backgroundColor ??= 'transparent'; d.spanGaps = false; });

      chartCurve = new Chart(curveCanvas.getContext('2d'), {
        type: 'line',
        data: { labels: rows.map(r => `DCP ${r.dcp}`), datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          devicePixelRatio: hostWin().devicePixelRatio || 1,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: {
              position: 'top',
              labels: {
                usePointStyle: true, boxWidth: 8,
                filter: (item, data) => !data.datasets[item.datasetIndex]._band
              }
            },
            tooltip: {
              filter: ctx => !ctx.dataset._band && ctx.parsed.y != null,
              callbacks: {
                label: ctx => {
                  const r = rows[ctx.dataIndex];
                  const raw = r[ctx.dataset._key];
                  if (ctx.dataset._key === 'histMedian') {
                    const range = r.histMin != null ? ` · range ${fmtNum(r.histMin)}–${fmtNum(r.histMax)}` : '';
                    return `${ctx.dataset.label}: ${fmtNum(raw)} (${r.nYears}y)${range}`;
                  }
                  const vs = r.histMedian ? ` · ${fmtPct(raw / r.histMedian - 1)} vs hist.` : '';
                  return `${ctx.dataset.label}: ${fmtNum(raw)}${vs}`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false } },
            y: {
              type: useLog ? 'logarithmic' : 'linear',
              title: {
                display: true,
                text: curveScale === 'index'
                  ? 'Index (1.0 = historical median for this DCP)'
                  : (hasBothTypes ? analysisType : 'value')
              },
              grid: { color: '#f1f5f9' }
            }
          }
        }
      });
    }

    elCurveWeek.addEventListener('change', renderCurve);
    elCurveLog.addEventListener('change', () => { curveLog = elCurveLog.checked; renderCurve(); });
    elCurveScale.addEventListener('click', e => {
      if (!e.target.matches('button')) return;
      elCurveScale.querySelectorAll('button').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      curveScale = e.target.dataset.mode;
      renderCurve();
    });

    // ─── Tabs ────────────────────────────────────────────────────────────────
    const tabs = modalEl.querySelectorAll('.stl-tab');
    const panels = modalEl.querySelectorAll('.stl-tab-panel');
    const isPanelActive = (name) => modalEl.querySelector(`[data-panel="${name}"]`).classList.contains('active');

    // Which controls matter for which tab
    function applyTabControls(name) {
      const show = (sel, on) => {
        const el = modalEl.querySelector(sel);
        if (el) el.style.display = on ? '' : 'none';
      };
      const noSelectors = name === 'quality' || name === 'guide' || name === 'week-clusters';
      show('#stl-ctl-type', !noSelectors);
      show('#stl-ctl-dcp', name === 'time-series' || name === 'diagnostics' || name === 'correlation');
      show('#stl-ctl-dep', !noSelectors && name !== 'triage');
      show('#stl-ctl-expand', name === 'time-series');
      // Expand only affects this tab: re-enable the selectors elsewhere
      elDcp.disabled = name === 'time-series' && expandMode === 'dcps';
      elDep.disabled = name === 'time-series' && expandMode === 'deps';
    }

    function selectTab(name) {
      tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === name));
      panels.forEach(p => p.classList.toggle('active', p.dataset.panel === name));
      applyTabControls(name);
      if (name === 'diagnostics') { renderHeatmap(); renderResid(); renderQuadrant(); }
      if (name === 'booking-curve') { populateCurveWeeks(); renderCurve(); }
      if (name === 'quality') renderQuality();
      if (name === 'guide') renderGuide();
      if (name === 'triage') renderTriage();
      if (name === 'correlation') renderCorrelation();
      if (name === 'week-clusters') renderWeekClusters();
      hostWin().requestAnimationFrame(refreshCharts);
    }
    tabs.forEach(tab => tab.addEventListener('click', () => selectTab(tab.dataset.tab)));

    // ─── Update all charts ───────────────────────────────────────────────────
    function updateAll() {
      renderTs();
      renderSeas();
      if (isPanelActive('diagnostics')) {
        renderHeatmap();
        renderResid();
        renderQuadrant();
      }
      if (isPanelActive('booking-curve')) {
        populateCurveWeeks();
        renderCurve();
      }
      if (isPanelActive('quality')) renderQuality();
      if (isPanelActive('guide')) renderGuide();
      if (isPanelActive('triage')) renderTriage();
      if (isPanelActive('correlation')) renderCorrelation();
      if (isPanelActive('week-clusters')) renderWeekClusters();
      // Demand popup: redraw for the same DCP / departure time (e.g. after pop-out), else close
      if (demandCtx) {
        const keep = expandMode || (demandCtx.dcp === elDcp.value && demandCtx.dep === elDep.value);
        if (keep) openDemandPopup(demandCtx.date, demandCtx.dcp, demandCtx.dep);
        else closeDemandPopup();
      }
    }

    elDcp.addEventListener('change', updateAll);
    elDep.addEventListener('change', updateAll);

    // Expand: all departure times of the DCP, or all DCPs of the departure time
    const elExpand = modalEl.querySelector('#stl-select-expand');
    function setExpand(mode) {
      expandMode = mode;
      elExpand.value = mode;
      elDcp.disabled = mode === 'dcps';   // the expanded dimension is not used
      elDep.disabled = mode === 'deps';
    }
    elExpand.addEventListener('change', () => {
      setExpand(elExpand.value);
      if (demandCtx) closeDemandPopup();
      renderTs();
      renderSeas();
      hostWin().requestAnimationFrame(refreshCharts);
    });
    if (elType) {
      elType.addEventListener('change', () => {
        analysisType = elType.value;
        updateAll();
      });
    }

    elToggle.addEventListener('click', (e) => {
      if (!e.target.matches('button')) return;
      elToggle.querySelectorAll('button').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      scaleMode = e.target.dataset.mode;
      renderSeas();
    });

    // ═══════════════════════════════════════════════════════════════════════
    // DRAG (in page) + POP-OUT (separate window) + AUTO-REFRESH
    // ═══════════════════════════════════════════════════════════════════════
    let popWin = null;
    let closing = false;

    const header = modalEl.querySelector('.stl-modal__header');
    header.style.cursor = 'move';
    header.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || popWin) return;
      const r = modalEl.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      Object.assign(modalEl.style, { position: 'fixed', margin: '0', left: r.left + 'px', top: r.top + 'px' });
      header.setPointerCapture(e.pointerId);
      const move = (ev) => {
        modalEl.style.left = Math.min(Math.max(ev.clientX - dx, 100 - r.width), innerWidth - 100) + 'px';
        modalEl.style.top  = Math.min(Math.max(ev.clientY - dy, 0), innerHeight - 40) + 'px';
      };
      const up = () => {
        header.removeEventListener('pointermove', move);
        header.removeEventListener('pointerup', up);
      };
      header.addEventListener('pointermove', move);
      header.addEventListener('pointerup', up);
    });

    function rerenderIn(win) {
      win.requestAnimationFrame(() => win.requestAnimationFrame(updateAll));
    }

    let sizeObserver = null;
    let sizeTimer = null;
    let lastQuadW = 0;

    function refreshCharts() {
      if (!modalEl.isConnected) { sizeObserver?.disconnect(); return; }
      const dpr = hostWin().devicePixelRatio || 1;
      [...allTsCharts(), ...allSeasCharts(), chartCurve, chartResid, chartDemand, chartWc].forEach(c => {
        if (!c) return;
        c.options.devicePixelRatio = dpr;
        c.resize();
        c.update('none');
      });
      const w = modalEl.querySelector('#quadrant-wrap')?.clientWidth || 0;
      if (isPanelActive('diagnostics') && Math.abs(w - lastQuadW) > 20) {
        lastQuadW = w;
        renderQuadrant();
      }
    }

    function watchSize() {
      sizeObserver?.disconnect();
      const RO = hostWin().ResizeObserver || ResizeObserver;
      sizeObserver = new RO(() => {
        clearTimeout(sizeTimer);
        sizeTimer = setTimeout(refreshCharts, 100);
      });
      sizeObserver.observe(modalEl.querySelector('.stl-modal__body'));
    }

    function destroyCharts() {
      destroyTsCharts();
      destroySeasCharts();
      if (chartCurve) { chartCurve.destroy(); chartCurve = null; }
      if (chartResid) { chartResid.destroy(); chartResid = null; }
      if (chartDemand) { chartDemand.destroy(); chartDemand = null; }
      if (chartWc) { chartWc.destroy(); chartWc = null; }
    }

    async function popOut() {
      if (popWin) { popWin.focus(); return; }
      const pip = window.documentPictureInPicture || unsafeWindow.documentPictureInPicture;
      try {
        if (pip) popWin = await pip.requestWindow({ width: 1400, height: 900 });
      } catch (e) {
        console.warn('[RM AI] PiP failed, falling back to popup', e);
      }
      if (!popWin) popWin = window.open('', 'rm-stl-viewer', 'popup,width=1000,height=750');
      if (!popWin) { alert('Popup blocked – allow popups for this site.'); return; }

      const pdoc = popWin.document;
      pdoc.title = 'Seasonality YoY Analysis';
      // reduce popup css font BY 2PX
      const POPUP_FONT_DELTA = 2;   // px removed from every font-size in the pop-out
      const css = document.getElementById('rm-stl-modal-styles');
      if (css) {
        const clone = css.cloneNode(true);
        clone.textContent = clone.textContent.replace(
          /font-size:\s*(\d+(?:\.\d+)?)px/g,
          (_, n) => `font-size: ${Math.max(8, parseFloat(n) - POPUP_FONT_DELTA)}px`
        );
        pdoc.head.appendChild(clone);
      }
      // Chart.js draws on canvas, so CSS doesn't reach it (legends, axes, tooltips)
      Chart.defaults.font.size = 11 - POPUP_FONT_DELTA;
      //END

      pdoc.body.style.cssText = 'margin:0; overflow:hidden; font-family:-apple-system,"Segoe UI",Roboto,helvetica,sans-serif;';
      pdoc.documentElement.style.fontSize = getComputedStyle(document.documentElement).fontSize;

      destroyCharts();

      modalEl.style.cssText = 'width:100vw; height:100vh; max-width:none; border-radius:0; box-shadow:none;';
      pdoc.body.appendChild(modalEl);
      overlay.style.display = 'none';
      modalEl.querySelector('.stl-modal__popout').style.display = 'none';
      header.style.cursor = 'default';

      watchSize();
      rerenderIn(popWin);

      popWin.addEventListener('pagehide', () => {
        popWin = null;
        Chart.defaults.font.size = 11;   
        if (closing) return;
        destroyCharts();
        modalEl.style.cssText = '';
        overlay.appendChild(modalEl);
        overlay.style.display = '';
        modalEl.querySelector('.stl-modal__popout').style.display = '';
        header.style.cursor = 'move';
        watchSize();
        rerenderIn(window);
      });
    }

    modalEl.querySelector('.stl-modal__popout').onclick = popOut;
    modalEl.querySelector('.stl-modal__x').onclick = () => {
      closing = true;
      closeDemandPopup();
      sizeObserver?.disconnect();
      destroyCharts();
      if (popWin) popWin.close();
      overlay.remove();
    };

    renderMeta();
    applyTabControls('time-series');
    watchSize();
    updateAll();
  };

  // Small pure helpers exposed for debugging / tests (no DOM, no state)
  window.__rmAiHelpers = { demandAt, impliedP0, sharedP0, priceGrid, homologousDate, homologousCalendarDate, normDate, buildDemandIndex, METHODS, METHOD_ORDER, LEVEL_ORDER, methodCounts, assessSeries, calendarMean, calendarWeightedMean, friendlyError, curveFlag, curveRow, buildCurveIndex, levelCounts };

  // ─── Button styling ─────────────────────────────────────────────────────────
  const STYLES = `
    .rm-ai-btn-container {
      display: flex; gap: 8px; align-items: center; padding: 8px 12px; flex-wrap: wrap;
    }
    .rm-ai-btn {
      display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px;
      font-size: 12px; font-family: inherit; cursor: pointer; user-select: none;
      transition: background 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease;
      border: 1px solid transparent; white-space: nowrap;
      width: 100%; height: 40px; border-radius: 4px;
      background: #eee !important; color: #111 !important; font-weight: bold;
    }
    .rm-ai-btn:hover { transform: translateY(-1px); box-shadow: 0 3px 10px rgba(0, 0, 0, 0.18); }
    .rm-ai-btn:active { transform: translateY(0); box-shadow: none; }
    .rm-ai-btn--seasonality { background: #1a73e8; color: #fff; border-color: #1558b0; }
    .rm-ai-btn--seasonality:hover { background: #1765cc; }
    .rm-ai-btn--seasonality.rm-ai-btn--loading { background: #5a9cf5; cursor: wait; pointer-events: none; }
    .rm-ai-btn__icon { font-size: 14px; line-height: 1; }
    .rm-ai-btn__spinner {
      display: none; width: 12px; height: 12px;
      border-radius: 50%;
      border: 8px solid;
      border-color: #000 #0000;
      animation: l1 1s infinite;

    }
    .rm-ai-btn--loading .rm-ai-btn__spinner { display: block; }
    .rm-ai-btn--loading .rm-ai-btn__icon { display: none; }
    .rm-ai-btn__badge {
      margin-left: auto; align-items: center; padding: 2px 8px; border-radius: 1px;
      font-size: 12px; font-weight: 600; background: #dcfce7; color: #166534; border: 1px solid #86efac;
    }
   @keyframes l1 {to{transform: rotate(.5turn)}}


    .rm-ai-notice-backdrop { position: fixed; inset: 0; z-index: 100000; display: none;
      align-items: center; justify-content: center; background: rgba(15,23,42,.35);
      font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    .rm-ai-notice { width: min(420px, 92vw); background: #fff; border-radius: 0px; overflow: hidden;
      box-shadow: 0 20px 30px rgba(0,0,0,.35); border-top: 4px solid #1a73e8; }
    .rm-ai-notice[data-kind="warn"]  { border-top-color: #d97706; }
    .rm-ai-notice[data-kind="error"] { border-top-color: #dc2626; }
    .rm-ai-notice[data-kind="ok"]    { border-top-color: #16a34a; }
    .rm-ai-notice__head { display: flex; align-items: center; padding: 10px 14px;
      background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
    .rm-ai-notice__title { font-size: 14px; font-weight: 600; color: #1e293b; }
    .rm-ai-notice__x { margin-left: auto; border: none; background: #e2e8f0; border-radius: 6px;
      width: 28px; height: 28px; font-size: 16px; cursor: pointer; color: #475569; }
    .rm-ai-notice__msg { padding: 14px; font-size: 13px; color: #334155; line-height: 1.5; white-space: pre-line; }
    .rm-ai-notice__bar { margin: 0 14px; height: 8px; background: #e2e8f0; border-radius: 0px; overflow: hidden; }
    .rm-ai-notice__bar span { display: block; height: 100%; width: 0; background: #1a73e8; transition: width .2s; }
    .rm-ai-notice__sub { padding: 6px 14px 14px; font-size: 11px; color: #64748b; }


  `;

  function injectStyles() {
    if (document.getElementById('rm-ai-btn-styles')) return;
    const style = document.createElement('style');
    style.id = 'rm-ai-btn-styles';
    style.textContent = STYLES;
    document.head.appendChild(style);
  }

  // ─── Progress on the button: phase / per-type status / elapsed time ─────────
  function createProgress(btn) {
    let timer = null;
    let t0 = Date.now();
    let noticeId = 0;
    const state = { phase: 'loading data', alpha: null, lambda: null };
    const render = () => {
      const s = Math.floor((Date.now() - t0) / 1000);
      const elapsed = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      const parts = (state.alpha || state.lambda)
        ? [`Alpha: ${state.alpha || '…'}`, `Lambda: ${state.lambda || '…'}`]
        : [state.phase];
      const text = `Processing… (${parts.join(' · ')}) ${elapsed}`;
      const label = btn.querySelector('.rm-ai-btn__label');
      if (label) label.textContent = text;                       // button, as before
      if (noticeId) rmNotice.setMessage(text, noticeId);         // central box
    };
    return {
      start() {
        t0 = Date.now();
        noticeId = rmNotice.show({ title: 'AI Seasonality Validation', closable: false });
        render();
        timer = setInterval(render, 1000);
      },
      phase(p) { state.phase = p; render(); },
      status(name, s) { state[name] = s; render(); },
      stop() {
        if (timer) clearInterval(timer);
        timer = null;
        if (noticeId) rmNotice.close(noticeId);
        noticeId = 0;
      }
    };
  }

  // Backend / polling errors → one readable line
  function describeJobError(e) {
    const raw = (e && e.message) ? e.message : String(e || 'Unknown error');
    const first = raw.split('\n')[0];
    if (/busy/i.test(first)) return 'Server busy — try again in a few minutes.';
    if (/not_found|unknown job/i.test(first)) return 'The backend lost the job (it restarted or the job expired). Try again.';
    if (/timed? ?out|maxWait|too long/i.test(first)) return 'The analysis took too long and was stopped.';
    return first.length > 300 ? first.slice(0, 300) + '…' : first;
  }

  // >>> RM LOCAL ENGINE >>>
  // The STL/YoY engine and its runner are in lib/rm-local-engine.js
  // (github.com/gmartins-tp/scripts), loaded by the @require line in the
  // header: pinned to a git tag and checked with sha256 by Tampermonkey.
  // That file defines the global RMLocalEngine.
  const RM_ENGINE_SERIES = '1.1';             // accepted engine versions: 1.1.x
  let rmEngineChecked = false;

  function rmEngine() {
    const lib = typeof RMLocalEngine !== 'undefined' ? RMLocalEngine : null;
    if (!lib || typeof lib.runLocalJob !== 'function') {
      throw new Error('The local engine (rm-local-engine.js) did not load. Check its @require line in the script header, then save the script again so Tampermonkey downloads it.');
    }
    if (!rmEngineChecked) {
      rmEngineChecked = true;
      if (!String(lib.VERSION).startsWith(RM_ENGINE_SERIES + '.')) {
        console.warn(`[RM AI] rm-local-engine.js is v${lib.VERSION}; this script expects v${RM_ENGINE_SERIES}.x`);
      }
    }
    return lib;
  }

  function runLocalJob(payload, opts) {
    try { return rmEngine().runLocalJob(payload, opts); } catch (e) { return Promise.reject(e); }
  }
  // <<< RM LOCAL ENGINE <<<

  // ─── Button logic ────────────────────────────────────────────────────────────

  async function onSeasonalityClick(btn, target) {
    setLoading(btn, true);
    const progress = createProgress(btn);

    try {
      const { activeOD, filters, cacheKey } = buildCacheKey();
      const posList = String(filters.POS ?? '').split(',').map(s => s.trim()).filter(Boolean);
      if (posList.length !== 1) {
        rmNotice.show({ kind: 'warn', title: 'Select one POS',
          message: posList.length
            ? `Select exactly one POS (now ${posList.length}: ${posList.join(', ')}).`
            : 'No POS selected. Pick exactly one POS in the filter bar and try again.' });
        return;
      }
      const [origin, destination] = (activeOD || '-').split('-');
      console.log('[RM AI] key:', cacheKey);

      const cached = await getCached(cacheKey);
      if (cached) {
        console.log('[RM AI] Serving from cache:', cacheKey);
        showStlModal(cached, { fromCache: true });
        return;
      }

      progress.start();
      console.log('[RM AI] Active OD:', activeOD);

      progress.phase('downloading data');
      rmNotice.setProgress(0, '0 / 16 DCPs');
        const csvString = await unsafeWindow.proshack.historical_downloadAllCSVs(origin, destination, {
          skipDownload: true,
          showOverlay: false,
          onProgress: (done, total) => rmNotice.setProgress(done / total * 100, `${done} / ${total} DCPs`)
        });
        rmNotice.setProgress(null, '');   // hide the bar, keep the box open

      progress.phase('preparing data');

      let sql = `
        SELECT  a.[Departure Date],
                a.[Final Alpha Influenced],
                a.[Final Lambda Influenced],
                CASE WHEN a.[Final Alpha Seasonal] = 0 THEN a.[Alpha] ELSE a.[Final Alpha Seasonal] END AS [Final Alpha Seasonal],
                CASE WHEN a.[Final Lambda Seasonal] = 0 THEN a.[Lambda] ELSE a.[Final Lambda Seasonal] END AS [Final Lambda Seasonal],
                a.[Departure Time],
                a.dcp as DCP,
                b.[DyPr Start],
                b.[DyPr End],
                b.[Length (days)]
        FROM CSV(?, {headers:true}) AS a
        JOIN ? AS b ON a.dcp = b.DCP
      `;
      // Shared WHERE: the demand-curve query uses exactly the same filters
      let where = ` WHERE a.[Passenger Type] = 'I' AND a.[Compartment] = 'Y'`;

      const markets = filters["POS"].split(",").map(s => s.trim()).filter(Boolean);
      if (markets.length > 0) {
        where += ` AND ( ${markets.map(m => `a.POS = '${m.replace(/'/g, "''")}'`).join(" OR ")} )`;
      }

      // Path actually used (recorded in the result so the user can see it)
      let pathUsed = null;
      let pathAuto = false;

      if ("PATH" in filters) {
        const paths = filters["PATH"].split(",").map(s => s.trim()).filter(Boolean);
        if (paths.length > 0) {
          where += ` AND ( ${paths.map(m => `a.[Path] = '${m.replace(/'/g, "''")}'`).join(" OR ")} )`;
          pathUsed = paths.join(', ');
        }
      } else {
        try {
          const pathRanking = await alasql.promise(
            `SELECT [Path], COUNT(*) as n FROM CSV(?, {headers:true}) GROUP BY [Path] ORDER BY n DESC LIMIT 1`,
            [csvString]
          );
          if (pathRanking && pathRanking.length > 0 && pathRanking[0]['Path']) {
            const topPath = pathRanking[0]['Path'];
            where += ` AND a.[Path] = '${topPath.replace(/'/g, "''")}'`;
            pathUsed = String(topPath);
            pathAuto = true;
            console.log('[RM AI] PATH not provided; auto-filtered to most common Path:', topPath, `(${pathRanking[0].n} obs)`);
          }
        } catch (e) {
          console.warn('[RM AI] Failed to auto-select most common Path, proceeding without PATH filter', e);
        }
      }

      if ("DOW" in filters) {
        const dayOfWeekMap = {Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6};
        const days = filters["DOW"].split(",").map(s => s.trim()).filter(Boolean)
          .map(day => dayOfWeekMap[day] !== undefined ? dayOfWeekMap[day] : null).filter(day => day !== null);
        if (days.length > 0) {
          where += ` AND ( ${days.map(d => `a.[Day of Week] = ${d}`).join(" OR ")} )`;
        }
      }

      sql += where;
      const rawRows = await alasql.promise(sql, [csvString, DCP_DATA]);
      console.log(`[RM AI] ${rawRows.length} rows loaded into alasql table`);

      if (!rawRows.length) {
        alert('No rows match the current filters (OD, POS, path, day of week, passenger type I, compartment Y).');
        return;
      }

      const detectedDate=detectDateFormat(rawRows.map(r=>r['Departure Date']));
      rawRows.forEach(r=>{const d=parseDateUsingFormat(r['Departure Date'],detectedDate.format);if(!d)throw Error(`Bad Departure Date: ${r['Departure Date']}`);r['Departure Date']=d});
      // Efficient lambda + Price for the demand curves (same filters, kept out of the backend payload)
      let demand = null;
      try {
        const dRows = await alasql.promise(`
          SELECT  a.[Departure Date] AS d,
                  a.[Departure Time] AS t,
                  a.dcp AS dcp,
                  CASE WHEN a.[Efficient Lambda] = 0 OR a.[Efficient Lambda] IS NULL
                       THEN a.[Final Efficient Lambda Seasonal] ELSE a.[Efficient Lambda] END AS el,
                  a.[Final Efficient Lambda Influenced] AS eli,
                  a.[Price] AS price
          FROM CSV(?, {headers:true}) AS a
          ${where}
        `, [csvString]);
        let priceMin = Infinity, priceMax = -Infinity;
        const priceFreq=new Map(), rows = [];
        for (const r of dRows) {
          const p = Number(r.price);
          if(Number.isFinite(p)&&p>0){if(p<priceMin)priceMin=p;if(p>priceMax)priceMax=p;priceFreq.set(p,(priceFreq.get(p)||0)+1)}
          const rawDate=String(r.d??'').trim(),date=parseDateUsingFormat(rawDate,detectedDate.format);
          if(!date)throw Error(`Bad Departure Date: ${rawDate}`);
          const pos = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
          // 0 after the construct → that day is ignored
          rows.push([date,String(r.t),Number(r.dcp),pos(r.el),pos(r.eli),rawDate]);
        }
        demand = {
          priceMin: Number.isFinite(priceMin) ? priceMin : null,
          priceMax: Number.isFinite(priceMax) ? priceMax : null,
          dateFormat:detectedDate.format,dateExamples:detectedDate.examples,
          clusteredPrices:clusterPrices([...priceFreq],DEMAND_PRICE_POINTS),rows
        };
        console.log(`[RM AI] demand data: ${rows.length} rows, price ${demand.priceMin} → ${demand.priceMax}`);
      } catch (e) {
        console.warn('[RM AI] Demand-curve data query failed; demand curves disabled', e);
      }

      const meta = {
        od: activeOD,
        filters: { POS: filters.POS ?? null, PATH: filters.PATH ?? null, DOW: filters.DOW ?? null },
        path: pathUsed,
        pathAuto,
        passengerType: 'I',
        compartment: 'Y',
        rows: rawRows.length,
        generatedAt: new Date().toISOString(),
        uiVersion: UI_VERSION
      };

      // Local engine: the analysis runs in this browser; nothing is uploaded.

      const commonPayload = {
        rows: rawRows,
        date_col: "Departure Date",
        dcp_col: "DCP",
        forecast_flag_col: "is_forecast",
        max_dcp: 13,
        damp_factor: "auto",
        bypass_dampener: false,
        lambda_col: "Final Lambda Seasonal",              
        influenced_lambda_col: "Final Lambda Influenced"  
      };

      const jobOpts = (name) => ({
        onProgress: (p) => progress.status(name, `${p.done}/${p.total} series`)
      });

      progress.status('alpha', 'starting');
      progress.status('lambda', 'starting');

      const alphaJob = runLocalJob(
        { ...commonPayload, value_col: "Final Alpha Seasonal", influenced_col: "Final Alpha Influenced" },
        jobOpts('alpha')
      );
      const lambdaJob = runLocalJob(
        { ...commonPayload, value_col: "Final Lambda Seasonal", influenced_col: "Final Lambda Influenced" },
        jobOpts('lambda')
      );

      // One type failing must not throw away the other
      const [alphaR, lambdaR] = await Promise.allSettled([alphaJob, lambdaJob]);
      const errors = {};
      const take = (r, name) => {
        if (r.status === 'fulfilled' && r.value && r.value.by_dcp) return r.value;
        errors[name] = describeJobError(r.status === 'rejected' ? r.reason : (r.value && r.value.error) || 'Empty result');
        return null;
      };
      const alpha = take(alphaR, 'alpha');
      const lambda = take(lambdaR, 'lambda');

      if (!alpha && !lambda) {
        throw new Error(`Alpha: ${errors.alpha} · Lambda: ${errors.lambda}`);
      }

      const analysis = { alpha, lambda, meta, errors, demand };
      console.log("[RM AI] STL/YoY result:", analysis);
      unsafeWindow.proshack.lastStlYoy = analysis;

      // Only complete results are cached, so a failed type is retried on the next click
      // Results without demand data are not cached either, so the next click retries the query
      if (!Object.keys(errors).length && demand && demand.rows.length) await setCached(cacheKey, analysis);
      showStlModal(analysis, { fromCache: false });

    } catch (err) {
      console.error('[RM AI] Seasonality Validation failed', err);
      alert(`Seasonality Validation failed: ${describeJobError(err)}`);
    } finally {
      progress.stop();
      setLoading(btn, false);
      updateCacheBadge(btn);
    }
  }

  // ── Persistent cache (IndexedDB), valid for the current day only ──────────
  // Large results must NOT go in GM_setValue: Tampermonkey sends all stored values
  // to the page on load, and above 64 MiB injection fails for EVERY script.
  const CACHE_DB      = 'rm-ai-stl-cache';
  const CACHE_STORE   = 'results';
  const CACHE_VERSION = 'v14-local';    // bump after backend / result-format changes
  const cachedKeys    = new Set();     // in-memory index → synchronous badge checks
  let indexDay = null;

  const todayStr = () => new Date().toLocaleDateString('en-CA');   // YYYY-MM-DD, local

  let dbPromise = null;
  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
        const req = indexedDB.open(CACHE_DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(CACHE_STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { dbPromise = null; reject(req.error); };
      });
    }
    return dbPromise;
  }

  async function withStore(mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, mode);
      const result = fn(tx.objectStore(CACHE_STORE));
      tx.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  const isValid = (rec) => !!rec && rec.day === todayStr() && rec.version === CACHE_VERSION;

  // Deletes anything not from today / not this version, and rebuilds the index.
  async function pruneExpired() {
    indexDay = todayStr();
    try {
      await withStore('readwrite', (store) => {
        cachedKeys.clear();
        store.openCursor().onsuccess = (e) => {
          const cur = e.target.result;
          if (!cur) return;
          if (isValid(cur.value)) cachedKeys.add(cur.key);
          else cur.delete();
          cur.continue();
        };
      });
    } catch (e) {
      console.warn('[RM AI] Cache prune failed', e);
    }
  }

  async function getCached(key) {
    try {
      const rec = await withStore('readonly', (store) => store.get(key));
      if (isValid(rec)) return rec.data;
      cachedKeys.delete(key);
    } catch (e) {
      console.warn('[RM AI] Cache read failed', e);
    }
    return null;
  }

  async function setCached(key, data) {
    try {
      const plain = JSON.parse(JSON.stringify(data));   // strip page-context proxies
      await withStore('readwrite', (store) =>
        store.put({ day: todayStr(), version: CACHE_VERSION, data: plain }, key));
      cachedKeys.add(key);
    } catch (e) {
      // A failed cache write must never break the analysis
      console.warn('[RM AI] Cache write failed', e);
    }
  }

  function isCached(key) {
    // A tab left open past midnight: drop yesterday's keys, then clean the DB
    if (indexDay !== null && todayStr() !== indexDay) {
      indexDay = todayStr();
      cachedKeys.clear();
      pruneExpired().then(() =>
        document.querySelectorAll('.rm-ai-btn--seasonality').forEach(updateCacheBadge));
    }
    return cachedKeys.has(key);
  }

  async function clearStlCache() {
    try {
      await withStore('readwrite', (store) => store.clear());
    } catch (e) {
      console.warn('[RM AI] Cache clear failed', e);
    }
    cachedKeys.clear();
    document.querySelectorAll('.rm-ai-btn--seasonality').forEach(updateCacheBadge);
    console.log('[RM AI] STL cache cleared');
  }

  // One-time cleanup of the old GM_setValue cache (keeps Tampermonkey storage small)
  try {
    GM_listValues().filter(k => k.startsWith('stl_')).forEach(GM_deleteValue);
  } catch (e) { /* nothing to clean */ }

  pruneExpired().then(() =>
    document.querySelectorAll('.rm-ai-btn--seasonality').forEach(updateCacheBadge));

  if (unsafeWindow.proshack) {
    unsafeWindow.proshack.clearStlCache = clearStlCache;
  }

  function buildCacheKey() {
    const activeOD = unsafeWindow.proshack.getActiveTabOD();
    const filters  = unsafeWindow.proshack.read_menu_filters();
    let subkey = '';
    if ('POS'  in filters) subkey += filters['POS']  + '_';
    if ('PATH' in filters) subkey += filters['PATH'] + '_';
    if ('DOW'  in filters) subkey += filters['DOW']  + '_';
    return { activeOD, filters, cacheKey: `${activeOD}_${subkey}` };
  }

  const BTN_LABEL = 'AI Seasonality Validation';

  function updateCacheBadge(btn) {
    if (!btn || btn.classList.contains('rm-ai-btn--loading')) return;
    const badge = btn.querySelector('.rm-ai-btn__badge');
    const label = btn.querySelector('.rm-ai-btn__label');
    let hit = false;
    try { hit = isCached(buildCacheKey().cacheKey); } catch (e) { /* proshack not ready */ }
    if (label) label.textContent = BTN_LABEL;
    if (badge) badge.style.display = hit ? 'inline-flex' : 'none';
    btn.title = hit ? 'Result cached for today – opens instantly' : 'Runs the analysis (≈ a few minutes)';
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  // ─── Central status box (replaces alert() and the top-right download box) ───
  const rmNotice = (() => {
    let root = null, els = null, timer = null, seq = 0; 
    function build() {
      root = document.createElement('div');
      root.className = 'rm-ai-notice-backdrop';
      root.innerHTML = `
        <div class="rm-ai-notice" role="dialog" aria-live="polite">
          <div class="rm-ai-notice__head">
            <span class="rm-ai-notice__title"></span>
            <button type="button" class="rm-ai-notice__x" title="Close">×</button>
          </div>
          <div class="rm-ai-notice__msg"></div>
          <div class="rm-ai-notice__bar"><span></span></div>
          <div class="rm-ai-notice__sub"></div>
        </div>`;
      const q = s => root.querySelector(s);
      els = { box: q('.rm-ai-notice'), title: q('.rm-ai-notice__title'), msg: q('.rm-ai-notice__msg'),
              bar: q('.rm-ai-notice__bar'), fill: q('.rm-ai-notice__bar span'),
              sub: q('.rm-ai-notice__sub'), x: q('.rm-ai-notice__x') };
      els.x.addEventListener('click', () => close());
      root.addEventListener('click', e => { if (e.target === root && root.dataset.closable) close(); });
      document.body.appendChild(root);
    }
    function setProgress(pct, sub) {
      if (!els) return;
      const on = pct != null && Number.isFinite(pct);
      els.bar.style.display = on ? '' : 'none';
      if (on) els.fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
      if (sub != null) els.sub.textContent = sub;
    }
    function show({ title = 'AI Seasonality Validation', message = '', kind = 'info',
                    progress = null, sub = '', closable = true, autoCloseMs = 0 } = {}) {
      injectStyles();
      if (!root || !root.isConnected) build();
      clearTimeout(timer);
      els.box.dataset.kind = kind;            // info | warn | error | ok
      els.title.textContent = title;
      els.msg.textContent = message;
      setProgress(progress, sub);
      els.x.style.display = closable ? '' : 'none';
      root.dataset.closable = closable ? '1' : '';
      root.style.display = 'flex';
      if (autoCloseMs) timer = setTimeout(close, autoCloseMs);
      return ++seq;            // id of this box
    }
    function setMessage(text, id) {
      if (!els || (id && id !== seq)) return;
      els.msg.textContent = text;
    }
    function close(id) {
      if (id && id !== seq) return;        // a newer box (e.g. an error) is showing → leave it
      clearTimeout(timer); if (root) root.style.display = 'none';
    }
    return { show, setProgress, setMessage, close };
  })();

  function setLoading(btn, isLoading) {
    btn.classList.toggle('rm-ai-btn--loading', isLoading);
    btn.style.pointerEvents = isLoading ? 'none' : '';
  }

  function makeBtn({ label, icon, modifierClass, onClick, target }) {
    const div = document.createElement('div');
    div.className = `rm-ai-btn ${modifierClass}`;
    div.setAttribute('role', 'button');
    div.setAttribute('tabindex', '0');
    div.setAttribute('aria-label', label);

    const spinner = document.createElement('span');
    spinner.className = 'rm-ai-btn__spinner';

    const iconEl = document.createElement('span');
    iconEl.className = 'rm-ai-btn__icon';
    iconEl.textContent = icon;

    const text = document.createElement('span');
    text.className = 'rm-ai-btn__label';
    text.textContent = label;

    const badge = document.createElement('span');
    badge.className = 'rm-ai-btn__badge';
    badge.textContent = 'cached';
    badge.style.display = 'none';

    div.appendChild(spinner);
    div.appendChild(iconEl);
    div.appendChild(text);
    div.appendChild(badge);

    div.addEventListener('mouseenter', () => updateCacheBadge(div));
    div.addEventListener('focus',      () => updateCacheBadge(div));

    div.addEventListener('click', () => onClick(div, target));
    div.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onClick(div, target);
      }
    });

    return div;
  }

  // ─── Inject buttons into target ──────────────────────────────────────────────

  const INJECTED_ATTR = 'data-rm-ai-injected';
  const TARGET_SELECTOR =
    '.rm-container-historical-forecast-body .rm-container-legend-section .rm-measure-view-component';

  function injectButtons(target) {
    if (target.hasAttribute(INJECTED_ATTR)) return;
    target.setAttribute(INJECTED_ATTR, 'true');

    const container = document.createElement('div');
    container.className = 'rm-ai-btn-container';

    container.appendChild(makeBtn({
      label: BTN_LABEL,
      icon: '📈',
      modifierClass: 'rm-ai-btn--seasonality',
      onClick: onSeasonalityClick,
      target,
    }));

    target.parentNode.insertBefore(container, target.nextSibling);
    updateCacheBadge(container.querySelector('.rm-ai-btn--seasonality'));
  }

  // ─── SPA route lifecycle ─────────────────────────────────────────────────────

  let historicalObserver = null;
  let pendingScanTimer = null;
  let lastUrl = '';

  function isHistoricalForecastRoute() {
    return /\/historical-forecast\/?$/.test(location.pathname);
  }

  function removeStyles() {
    document.getElementById('rm-ai-btn-styles')?.remove();
    document.getElementById('rm-stl-modal-styles')?.remove();
  }

  function removeInjectedUi() {
    document.querySelectorAll('.rm-ai-btn-container').forEach(el => el.remove());
    document.querySelectorAll('.stl-modal-overlay').forEach(el => el.remove());
    document.querySelectorAll('.rm-ai-notice-backdrop').forEach(el => el.remove());
    document.querySelectorAll(`[${INJECTED_ATTR}]`).forEach(el => el.removeAttribute(INJECTED_ATTR));
    if (pendingScanTimer !== null) {
      clearTimeout(pendingScanTimer);
      pendingScanTimer = null;
    }
  }

  function scanAndInject() {
    if (!isHistoricalForecastRoute()) return;
    injectStyles();
    document.querySelectorAll(TARGET_SELECTOR).forEach(injectButtons);
  }

  function scheduleScan() {
    if (!isHistoricalForecastRoute()) return;
    if (pendingScanTimer !== null) clearTimeout(pendingScanTimer);
    pendingScanTimer = setTimeout(() => {
      pendingScanTimer = null;
      scanAndInject();
    }, 50);
  }

  function startHistoricalObserver() {
    if (historicalObserver || !document.body) return;

    historicalObserver = new MutationObserver((mutations) => {
      if (!isHistoricalForecastRoute()) return;
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.matches(TARGET_SELECTOR) || node.querySelector(TARGET_SELECTOR)) {
            scheduleScan();
            return;
          }
        }
      }
    });

    historicalObserver.observe(document.body, { childList: true, subtree: true });
  }

  function stopHistoricalObserver() {
    if (!historicalObserver) return;
    historicalObserver.disconnect();
    historicalObserver = null;
  }

  function activateHistoricalForecast() {
    injectStyles();
    startHistoricalObserver();
    scanAndInject();
    setTimeout(scanAndInject, 250);
    setTimeout(scanAndInject, 750);
    setTimeout(scanAndInject, 1500);
  }

  function deactivateHistoricalForecast() {
    stopHistoricalObserver();
    removeInjectedUi();
    removeStyles();
  }

  function handleRouteChange(force = false) {
    const currentUrl = location.href;
    if (!force && currentUrl === lastUrl) return;
    lastUrl = currentUrl;

    if (isHistoricalForecastRoute()) {
      activateHistoricalForecast();
    } else {
      deactivateHistoricalForecast();
    }
  }

  function installHistoryListeners() {
    const pageWindow = unsafeWindow;
    const pageHistory = pageWindow.history;

    if (pageWindow.__rmAiHistoryListenerInstalled) return;
    pageWindow.__rmAiHistoryListenerInstalled = true;

    const fire = (type) => window.dispatchEvent(
      new CustomEvent('rm-ai-locationchange', { detail: { type, url: pageWindow.location.href } })
    );

    const originalPushState = pageHistory.pushState;
    const originalReplaceState = pageHistory.replaceState;

    pageHistory.pushState = function (...args) {
      const result = originalPushState.apply(this, args);
      fire('pushState');
      return result;
    };

    pageHistory.replaceState = function (...args) {
      const result = originalReplaceState.apply(this, args);
      fire('replaceState');
      return result;
    };

    pageWindow.addEventListener('popstate', () => fire('popstate'));
    pageWindow.addEventListener('hashchange', () => fire('hashchange'));

    window.addEventListener('rm-ai-locationchange', () => {
      setTimeout(() => handleRouteChange(), 0);
    });
  }

  function init() {
    installHistoryListeners();
    lastUrl = '';
    handleRouteChange(true);
    // Fallback for route changes not captured by History API interception.
    setInterval(() => handleRouteChange(), 500);
  }

  if (document.body) {
    init();
  } else {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  }

})();

