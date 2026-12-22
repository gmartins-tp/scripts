// ==RM Local Engine==========================================================
// rm-local-engine.js
// STL/YoY engine for the userscript "Historical Forecast - AI Starter (Local)".
// JavaScript port of the Python backend calendar-v7-holt. Runs in the browser;
// nothing is sent anywhere.
//
// Loaded by the userscript through @require, pinned to a git tag and checked
// with sha256. Defines one global:
//   RMLocalEngine.VERSION                  engine version, e.g. '1.4.0'
//   RMLocalEngine.runLocalJob(payload, { onProgress })  -> Promise<result>
//       runs in a Web Worker where the page allows one, otherwise in the
//       page itself in ~25 ms slices (the PROS page blocks workers).
//   RMLocalEngine.create()                 engine instance (runStlYoy, ...)
//
// 1.2.0: optional payload settings for the two yearly STL stages (daily
//   period 365 and weekly period 52):
//     seasonal_deg: 1 (default, as before) | 0 (flat seasonal across years)
//     stl_extend:   false (default, as before) | true (extend both ends with a
//                   damped-trend forecast of the seasonally adjusted series,
//                   run STL, then cut the extension off again)
//   Defaults give exactly the 1.1.x results.
//
// 1.2.1: faster STL, same results bit for bit: the low-pass and trend loess
//   coefficients are built once and reused while their weights cannot change
//   (low-pass: the whole fit; trend: both inner passes of an outer iteration).
//   About 1.5x faster on the daily path; extra memory while a yearly STL runs:
//   ~9 MB for 3 years of daily data (~15 MB with stl_extend), freed afterwards.
//
// 1.3.0: STL_JUMPS setting at the top of the engine: loess "jumps" for the
//   yearly STL stages (fit every k-th point, interpolate in between). All 1 by
//   default = exactly the 1.2.1 results. Set the same values in the Python
//   backend (statsmodels STL trend_jump / low_pass_jump) to keep parity.
//
// 1.4.0: third yearly seasonal fit, STR (Dokumentov & Hyndman), through
//   stR.js (window.stR, loaded by its own @require before this file):
//     seasonal_method: 'stl' (default, as before) | 'str'
//   'str' replaces the two yearly STL stages (period 365 / 52) with
//   stR.AutoSTRAsync(series, [period]); lambdas chosen by cross-validation.
//   stl_extend works with it too; seasonal_deg and STL_JUMPS do not apply.
//   If STR fails on a series, that series falls back to STL (noted in
//   stl_settings.yearly_fit.fallback). STR runs on the page's main thread
//   (stR.js is not inside the engine's own worker).
//   Defaults give exactly the 1.3.0 results.
//
// After changing this file: bump ENGINE_VERSION, commit, create a new tag,
// then update the @require URL (tag) and #sha256= in the userscript.
// ===========================================================================
;var RMLocalEngine = (function () {
  'use strict';

  // ═══════════════════════════════════════════════════════════════════════════
  // Local STL/YoY engine: JavaScript port of the Python backend
  // (BACKEND_VERSION "calendar-v7-holt"). Runs in the browser, no network.
  //
  //  - Decomposition, regime shift, dampener, tables: line-by-line port of the
  //    Python service (pandas / numpy semantics reproduced where they matter:
  //    pairwise sums, Kahan group sums, Welford group variance, centred rolling
  //    windows, np.interp, banker's rounding).
  //  - STL: the statsmodels-compatible STL class from the attached browser port,
  //    made faster without changing any result (cached tricube weights, fused
  //    loops, zero-weight points skipped, cached low-pass/trend loess
  //    coefficients): bit-identical to the plain port.
  //  - Main-thread mode: given opts.yieldFn, the work is cut into slices of
  //    opts.sliceMs (default 25 ms) and yieldFn() is awaited between slices.
  //  - Trend model: port of statsforecast Holt = AutoETS("AAN", damped=None):
  //    fits damped and undamped AAN by likelihood (Nelder-Mead) and keeps the
  //    lower AICc, exactly as statsforecast does.
  // ═══════════════════════════════════════════════════════════════════════════
  function rmLocalStlEngine() {
    'use strict';

    const ENGINE_VERSION = '1.4.0';
    const BACKEND_VERSION = 'calendar-v7-holt';
    const DAY = 86400000;

    // Same defaults as the Python service (its environment variables unset).
    const CFG = {
      LOG_FLOOR: 1e-3,
      REGIME_RECENT_DAYS: 56,
      REGIME_BASELINE_DAYS: 365,
      REGIME_TRANSITION_DAYS: 56,
      REGIME_MIN_ZSCORE: 2.0,
      REGIME_MIN_PERSISTENCE: 0.70,
      REGIME_MIN_RELATIVE_SHIFT: 0.025,
      REGIME_MAX_RELATIVE_SHIFT: 0.25,
      REGIME_MAX_SIGMA_SHIFT: 4.0,
      REGIME_EPSILON: 1e-9,
      DAILY_MIN_DENSITY: 0.85,
      SCHEDULE_TOL: 0.08,
      MAX_DAILY_GAP: 3,
      MAX_WEEKLY_GAP: 2,
      MIN_OBSERVED_SHARE: 0.9,
      DONOR_MIN_GAIN: 0.25,
      ZERO_POLICY: 'exclude',
      BAND_SOURCE: 'raw',
      ALPHA_STRICT: false,
      WEIGHT_EPSILON: 1e-12,
    };

    // ── STL jump settings (speed vs. exactness) ─────────────────────────────────
    // The loess smoother is fitted every <jump> points and linearly interpolated
    // in between (statsmodels STL trend_jump / low_pass_jump / seasonal_jump).
    // 1 = fit every point (statsmodels default, matches the Python backend as is).
    // Recommended for speed: daily_365 trend_jump 70, low_pass_jump 37 (~10% of
    // the 697 / 367-day windows): ~5x faster overall, forecasts move ~0.05%
    // (median). Use the SAME values in the Python backend.
    // weekly_52 is cheap already; leave it at 1 unless you have a reason.
    const STL_JUMPS = {
      daily_365: { trend_jump: 1, low_pass_jump: 1, seasonal_jump: 1 },   // daily path, yearly stage
      weekly_52: { trend_jump: 1, low_pass_jump: 1, seasonal_jump: 1 },   // weekly path (stl52)
    };
    for (const [stage, j] of Object.entries(STL_JUMPS)) {
      for (const [k, v] of Object.entries(j)) {
        if (!Number.isInteger(v) || v < 1) throw new Error(`STL_JUMPS.${stage}.${k} must be a positive integer; got ${v}`);
      }
    }
    const stlJumpsFor = (period) => (period === 365 ? STL_JUMPS.daily_365 : period === 52 ? STL_JUMPS.weekly_52 : null);

    // ── errors named like the Python exceptions (the UI shows "ValueError: …") ──
    function pyError(name, message) { const e = new Error(message); e.name = name; return e; }
    const ValueError = (m) => pyError('ValueError', m);

    // ── numpy / pandas numeric emulation ─────────────────────────────────────
    // numpy float sum = pairwise summation over all elements
    function pairwise(a, off, n) {
      if (n < 8) { let r = -0.0; for (let i = 0; i < n; i++) r += a[off + i]; return r; }
      if (n <= 128) {
        let r0 = a[off], r1 = a[off + 1], r2 = a[off + 2], r3 = a[off + 3];
        let r4 = a[off + 4], r5 = a[off + 5], r6 = a[off + 6], r7 = a[off + 7];
        let i = 8;
        const lim = n - (n % 8);
        for (; i < lim; i += 8) {
          r0 += a[off + i]; r1 += a[off + i + 1]; r2 += a[off + i + 2]; r3 += a[off + i + 3];
          r4 += a[off + i + 4]; r5 += a[off + i + 5]; r6 += a[off + i + 6]; r7 += a[off + i + 7];
        }
        let res = ((r0 + r1) + (r2 + r3)) + ((r4 + r5) + (r6 + r7));
        for (; i < n; i++) res += a[off + i];
        return res;
      }
      let n2 = Math.floor(n / 2);
      n2 -= n2 % 8;
      return pairwise(a, off, n2) + pairwise(a, off + n2, n - n2);
    }
    const npSum = (a) => pairwise(a, 0, a.length);
    const npMean = (a) => (a.length ? npSum(a) / a.length : NaN);
    function npVar(a, ddof = 0) {
      const n = a.length;
      if (n - ddof <= 0) return NaN;
      const m = npSum(a) / n;
      const sq = new Array(n);
      for (let i = 0; i < n; i++) { const d = a[i] - m; sq[i] = d * d; }
      return npSum(sq) / (n - ddof);
    }
    function npMedian(a) {
      const n = a.length;
      if (!n) return NaN;
      const s = Float64Array.from(a).sort();
      if (s.some(Number.isNaN)) return NaN;
      const h = n >> 1;
      return n % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
    }
    function finiteOnly(a) { const o = []; for (const v of a) if (Number.isFinite(v)) o.push(v); return o; }
    // pandas groupby sum/mean use Kahan-compensated sums
    function kahanSum(vals) {
      let sum = 0, comp = 0, n = 0;
      for (const v of vals) {
        if (Number.isNaN(v)) continue;
        n++;
        const y = v - comp, t = sum + y;
        comp = t - sum - y;
        if (comp !== comp) comp = 0;
        sum = t;
      }
      return { sum, n };
    }
    const groupMean = (vals) => { const k = kahanSum(vals); return k.n ? k.sum / k.n : NaN; };
    // pandas groupby var (Welford), ddof = 1
    function groupStd(vals) {
      let n = 0, mean = 0, m2 = 0;
      for (const v of vals) {
        if (Number.isNaN(v)) continue;
        n++;
        const old = mean;
        mean += (v - old) / n;
        m2 += (v - mean) * (v - old);
      }
      return n <= 1 ? NaN : Math.sqrt(m2 / (n - 1));
    }
    function nonNaN(vals) { const o = []; for (const v of vals) if (!Number.isNaN(v)) o.push(v); return o; }
    // Python round(): half to even
    function roundHalfEven(x) {
      const f = Math.floor(x), d = x - f;
      if (d > 0.5) return f + 1;
      if (d < 0.5) return f;
      return f % 2 === 0 ? f : f + 1;
    }
    const clip = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
    // np.interp (xp increasing)
    function npInterp(x, xp, fp) {
      const n = xp.length;
      if (Number.isNaN(x)) return x;
      if (x < xp[0]) return fp[0];
      if (x > xp[n - 1]) return fp[n - 1];
      if (x === xp[n - 1]) return fp[n - 1];
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xp[mid] <= x) lo = mid; else hi = mid; }
      if (xp[lo] === x) return fp[lo];
      const slope = (fp[lo + 1] - fp[lo]) / (xp[lo + 1] - xp[lo]);
      let r = slope * (x - xp[lo]) + fp[lo];
      if (Number.isNaN(r)) {
        r = slope * (x - xp[lo + 1]) + fp[lo + 1];
        if (Number.isNaN(r) && fp[lo] === fp[lo + 1]) r = fp[lo];
      }
      return r;
    }
    // pandas rolling(w, center=True, min_periods=1) window [i-left, i+right]
    function centredBounds(i, n, w) {
      const off = Math.floor((w - 1) / 2);
      const end = Math.min(n, i + 1 + off);
      const start = Math.max(0, i + 1 + off - w);
      return [start, end];
    }
    function rollingMean(a, w) {
      const n = a.length, out = new Array(n);
      for (let i = 0; i < n; i++) {
        const [s, e] = centredBounds(i, n, w);
        const k = kahanSum(a.slice(s, e));
        out[i] = k.n ? k.sum / k.n : NaN;
      }
      return out;
    }
    function rollingMedian(a, w) {
      const n = a.length, out = new Array(n);
      for (let i = 0; i < n; i++) { const [s, e] = centredBounds(i, n, w); out[i] = npMedian(nonNaN(a.slice(s, e))); }
      return out;
    }
    // linear-interpolation quantile of a sorted array (pandas / numpy "linear")
    function quantileSorted(s, q) {
      const n = s.length;
      if (!n) return NaN;
      if (n === 1) return s[0];
      const pos = q * (n - 1), idx = Math.floor(pos);
      if (pos === idx) return s[idx];
      return s[idx] + (s[idx + 1] - s[idx]) * (pos - idx);
    }
    // least squares (Householder QR); null if rank-deficient
    function lstsq(cols, y) {
      const m = y.length, p = cols.length;
      const A = cols.map(c => Float64Array.from(c));
      const b = Float64Array.from(y);
      const R = [];
      for (let k = 0; k < p; k++) {
        let norm = 0;
        for (let i = k; i < m; i++) norm += A[k][i] * A[k][i];
        norm = Math.sqrt(norm);
        let colScale = 0;
        for (let i = 0; i < m; i++) colScale = Math.max(colScale, Math.abs(cols[k][i]));
        if (!(norm > 1e-12 * Math.max(1, colScale) * Math.sqrt(m))) return null;
        const alpha = A[k][k] > 0 ? -norm : norm;
        const v = new Float64Array(m);
        v[k] = A[k][k] - alpha;
        for (let i = k + 1; i < m; i++) v[i] = A[k][i];
        let vv = 0;
        for (let i = k; i < m; i++) vv += v[i] * v[i];
        if (vv === 0) continue;
        for (let j = k; j < p; j++) {
          let d = 0;
          for (let i = k; i < m; i++) d += v[i] * A[j][i];
          const f = 2 * d / vv;
          for (let i = k; i < m; i++) A[j][i] -= f * v[i];
        }
        let d = 0;
        for (let i = k; i < m; i++) d += v[i] * b[i];
        const f = 2 * d / vv;
        for (let i = k; i < m; i++) b[i] -= f * v[i];
        R.push(k);
      }
      const beta = new Array(p).fill(0);
      for (let k = p - 1; k >= 0; k--) {
        let s = b[k];
        for (let j = k + 1; j < p; j++) s -= A[j][k] * beta[j];
        beta[k] = s / A[k][k];
      }
      return beta;
    }

    // ── dates as integer day numbers (UTC) ────────────────────────────────────
    const civilToDays = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY);
    const fmtDay = (t) => new Date(t * DAY).toISOString().slice(0, 10);
    const dowOf = (t) => (((t + 3) % 7) + 7) % 7;              // Monday = 0
    const mondayOf = (t) => t - dowOf(t);
    function isoWeekOf(t) {
      const th = t - dowOf(t) + 3;
      const y = new Date(th * DAY).getUTCFullYear();
      return Math.floor((th - civilToDays(y, 1, 1)) / 7) + 1;
    }
    const yearOf = (t) => new Date(t * DAY).getUTCFullYear();
    const monthOf = (t) => new Date(t * DAY).getUTCMonth() + 1;
    function validYmd(y, m, d) {
      if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
      const t = civilToDays(y, m, d);
      const dt = new Date(t * DAY);
      return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? t : null;
    }
    function todayLocalDay() {
      const n = new Date();
      return civilToDays(n.getFullYear(), n.getMonth() + 1, n.getDate());
    }

    // _infer_date_format
    const AMBIG_RE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/;
    function inferDayFirst(samples, defaultDayfirst = true) {
      const c = [];
      for (const v of samples) { if (typeof v !== 'string') continue; const m = v.trim().match(AMBIG_RE); if (m) c.push([+m[1], +m[2]]); }
      if (!c.length) return { dayfirst: false, reason: 'No ambiguous slash/dash dates found; using pandas default' };
      let dd = 0, mm = 0, amb = 0;
      for (const [a, b] of c) { if (a > 12) dd++; else if (b > 12) mm++; else amb++; }
      if (dd > mm) return { dayfirst: true, reason: `Detected DD/MM/YYYY (${dd} vs ${mm}, ${amb} ambiguous)` };
      if (mm > dd) return { dayfirst: false, reason: `Detected MM/DD/YYYY (${mm} vs ${dd}, ${amb} ambiguous)` };
      return { dayfirst: defaultDayfirst, reason: `Dates are fully ambiguous (${amb} entries)` };
    }
    function parseDay(v, dayfirst) {
      if (v === null || v === undefined) return null;
      if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : civilToDays(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
      const s = String(v).trim();
      if (!s) return null;
      let m = s.match(AMBIG_RE);
      if (m) { const a = +m[1], b = +m[2], y = +m[3]; return dayfirst ? validYmd(y, b, a) : validYmd(y, a, b); }
      m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
      if (m) return validYmd(+m[1], +m[2], +m[3]);
      m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
      if (m) return validYmd(+m[1], +m[2], +m[3]);
      const t = Date.parse(s);
      if (Number.isNaN(t)) return null;
      const d = new Date(t);
      return civilToDays(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    // pd.to_numeric(errors="coerce")
    function toNum(v) {
      if (v === null || v === undefined) return NaN;
      if (typeof v === 'number') return v;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (typeof v === 'string') {
        const s = v.trim();
        if (!s) return NaN;
        const l = s.toLowerCase();
        if (l === 'inf' || l === '+inf' || l === 'infinity') return Infinity;
        if (l === '-inf' || l === '-infinity') return -Infinity;
        if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return NaN;
        return Number(s);
      }
      return NaN;
    }
    // Python str(float) for the damp factor label
    const pyFloatStr = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
    const pct1 = (x) => `${(x * 100).toFixed(1)}%`;


    // ═══ STL (statsmodels-compatible; from the attached browser port, with cached tricube weights and fused loops) ═══
    class STL {
        constructor(endog, {
            period = null, seasonal = 7, trend = null, low_pass = null,
            seasonal_deg = 1, trend_deg = 1, low_pass_deg = 1, robust = false,
            seasonal_jump = 1, trend_jump = 1, low_pass_jump = 1
        } = {}) {
            this.endog = endog;
            this.nobs = endog.length;
            if (period === null) throw new Error('period must be provided for array input');
            if (!this._isPosInt(period, false) || period < 2) throw new Error('period must be a positive integer >= 2');
            this._period = period;
            if (!this._isPosInt(seasonal, true) || seasonal < 3) throw new Error('seasonal must be an odd positive integer >= 3');
            this.seasonal = seasonal;
            if (trend === null) {
                trend = Math.ceil(1.5 * this._period / (1 - 1.5 / this.seasonal));
                trend += (trend % 2 === 0) ? 1 : 0;
            }
            if (!this._isPosInt(trend, true) || trend < 3 || trend <= this._period) throw new Error('trend must be an odd positive integer >= 3 where trend > period');
            this.trend = trend;
            if (low_pass === null) {
                low_pass = this._period + 1;
                low_pass += (low_pass % 2 === 0) ? 1 : 0;
            }
            if (!this._isPosInt(low_pass, true) || low_pass < 3 || low_pass <= this._period) throw new Error('low_pass must be an odd positive integer >= 3 where low_pass > period');
            this.low_pass = low_pass;
            this.seasonal_deg = seasonal_deg;
            this.trend_deg = trend_deg;
            this.low_pass_deg = low_pass_deg;
            this.robust = robust;
            if (!this._isPosInt(low_pass_jump, false)) throw new Error('low_pass_jump must be a positive integer');
            if (!this._isPosInt(seasonal_jump, false)) throw new Error('seasonal_jump must be a positive integer');
            if (!this._isPosInt(trend_jump, false)) throw new Error('trend_jump must be a positive integer');
            this.low_pass_jump = low_pass_jump;
            this.seasonal_jump = seasonal_jump;
            this.trend_jump = trend_jump;
            this._use_rw = false;
            this._ya = new Float64Array(endog);
            this._trend = new Float64Array(this.nobs);
            this._season = new Float64Array(this.nobs);
            this._rw = new Float64Array(this.nobs).fill(1.0);
            this._work = Array.from({ length: 7 }, () => new Float64Array(this.nobs + 2 * this._period));
            // cached smoother coefficients (see _smooth); _rwVersion changes whenever _rw does
            this._rwVersion = 0;
            this._plans = { lp: null, tr: null };
        }

        _isPosInt(x, odd) {
            if (!Number.isInteger(x) || x <= 0) return false;
            if (odd && x % 2 !== 1) return false;
            return true;
        }

        get period() { return this._period; }

        fit(inner_iter = null, outer_iter = null) {
            const it = this.fitSteps(inner_iter, outer_iter);
            let r = it.next();
            while (!r.done) r = it.next();
            return r.value;
        }

        // Same computation as fit(), but pauses (yield) after every inner pass so a
        // caller on the page's main thread can hand control back to the browser.
        *fitSteps(inner_iter = null, outer_iter = null) {
            if (inner_iter === null || inner_iter === undefined) inner_iter = this.robust ? 2 : 5;
            if (outer_iter === null || outer_iter === undefined) outer_iter = this.robust ? 15 : 0;
            this._use_rw = false;
            this._season.fill(0);
            this._trend.fill(0);
            this._rw.fill(1.0);
            this._rwVersion++;
            let k = 0;
            while (true) {
                for (let j = 0; j < inner_iter; j++) { yield* this._onestpSteps(); yield; }
                k++;
                if (k > outer_iter) break;
                for (let i = 0; i < this.nobs; i++) this._work[0][i] = this._trend[i] + this._season[i];
                this._rwts();
                this._use_rw = true;
            }
            const season = Array.from(this._season);
            const trend = Array.from(this._trend);
            const weights = Array.from(this._rw);
            const resid = Array.from({ length: this.nobs }, (_, i) => this._ya[i] - season[i] - trend[i]);
            return { seasonal: season, trend, resid, weights };
        }

        _onestp(inner_iter) {
            for (let j = 0; j < inner_iter; j++) {
                const it = this._onestpSteps();
                while (!it.next().done) { /* run all phases */ }
            }
        }

        // One inner pass, split into phases (seasonal smoothing, low-pass, trend)
        // so that the main-thread runner can pause between them.
        *_onestpSteps() {
            const work = this._work, y = this._ya, trend = this._trend, n = this.nobs;
            const nl = this.low_pass, ildeg = this.low_pass_deg, nljump = this.low_pass_jump;
            const np = this._period, season = this._season, nt = this.trend;
            const itdeg = this.trend_deg, ntjump = this.trend_jump, rw = this._rw;
            for (let i = 0; i < n; i++) work[0][i] = y[i] - trend[i];
            this._ss();
            yield;
            this._fts();
            this._smooth('lp', work[2], n, nl, ildeg, nljump, false, work[3], work[0], work[4]);
            yield;
            for (let i = 0; i < n; i++) {
                season[i] = work[1][np + i] - work[0][i];
                work[0][i] = y[i] - season[i];
            }
            this._smooth('tr', work[0], n, nt, itdeg, ntjump, this._use_rw, rw, trend, work[2]);
        }

        // ── cached low-pass / trend smoother (same results as _ess, bit for bit) ──
        // With njump 1, _ess is a fixed linear map ys = C·y: the loess weights of
        // every point depend only on the geometry (n, len_, ideg) and, in robust
        // passes, on _rw, which only changes between outer iterations. So the
        // coefficients are built once with exactly the arithmetic of _est and then
        // reused: the low-pass for the whole fit (32 passes when robust), the trend
        // for the 2nd inner pass of each outer iteration. Each output keeps its sum
        // order; the apply step runs 4 outputs at once so the CPU can overlap
        // their independent add chains.
        _smooth(role, y, n, len_, ideg, njump, userw, rw, ys, res) {
            if (n < 2 || Math.min(njump, n - 1) !== 1) { this._ess(y, n, len_, ideg, njump, userw, rw, ys, res); return; }
            const ver = userw ? this._rwVersion : -1;
            const p = this._plans[role];
            if (p && p.n === n && p.len === len_ && p.ideg === ideg && p.ver === ver) STL._applyPlan(p, y, ys);
            else this._buildPlan(role, n, len_, ideg, userw, rw, ver, y, ys);
        }

        // Builds the coefficients and, in the same sweep, computes ys exactly as _est does.
        _buildPlan(role, n, len_, ideg, userw, rw, ver, y, ys) {
            let p = this._plans[role];
            if (!p || p.n !== n || p.len !== len_ || p.ideg !== ideg) {
                // windows exactly as _ess hands them to _est (njump 1)
                const lo = new Int32Array(n), cnt = new Int32Array(n), off = new Int32Array(n), hs = new Int32Array(n);
                const slide = len_ < n, nsh = Math.floor((len_ + 2) / 2);
                let nleft = 1, nright = slide ? len_ : n, total = 0;
                for (let i = 0; i < n; i++) {
                    if (slide && i + 1 > nsh && nright !== n) { nleft++; nright++; }
                    const xs = i + 1;
                    let h = Math.max(xs - nleft, nright - xs);
                    if (len_ > n) h += Math.floor((len_ - n) / 2);
                    const R = (STL._kernel(h).length - 1) >> 1;
                    const l = Math.max(nleft - 1, xs - R - 1), hi = Math.min(nright, xs + R);
                    lo[i] = l; cnt[i] = hi > l ? hi - l : 0; off[i] = total; hs[i] = h; total += cnt[i];
                }
                p = { n, len: len_, ideg, ver: NaN, lo, cnt, off, hs, bad: new Uint8Array(n), C: new Float64Array(total) };
                this._plans[role] = p;
            }
            // coefficients: passes 1-3 of _est, then the factor that multiplies y[j] in its pass 4
            const C = p.C, rng = n - 1;
            for (let i = 0; i < n; i++) {
                const xs = i + 1, h = p.hs[i], K = STL._kernel(h), R = (K.length - 1) >> 1;
                const l = p.lo[i], hi = l + p.cnt[i], kOff = R + 1 - xs, o = p.off[i] - l;   // C index of j is j + o
                let a = 0;
                if (userw) { for (let j = l; j < hi; j++) { const wj = K[j + kOff] * rw[j]; C[j + o] = wj; a += wj; } }
                else { for (let j = l; j < hi; j++) { const wj = K[j + kOff]; C[j + o] = wj; a += wj; } }
                if (a <= 0) { p.bad[i] = 1; ys[i] = y[i]; continue; }       // _est returns NaN -> y[i]
                p.bad[i] = 0;
                let s = 0;
                if (h > 0 && ideg > 0) {
                    let m = 0;
                    for (let j = l; j < hi; j++) { const wj = C[j + o] / a; C[j + o] = wj; m += wj * (j + 1); }
                    let b = xs - m;
                    let c = 0;
                    for (let j = l; j < hi; j++) { const d = j + 1 - m; c += C[j + o] * (d * d); }
                    if (Math.sqrt(c) > 0.001 * rng) {
                        b /= c;
                        for (let j = l; j < hi; j++) { const f = C[j + o] * (b * (j + 1 - m) + 1.0); C[j + o] = f; s += f * y[j]; }
                    } else {                                                 // the factor is w[j] itself
                        for (let j = l; j < hi; j++) s += C[j + o] * y[j];
                    }
                } else {
                    for (let j = l; j < hi; j++) { const f = C[j + o] / a; C[j + o] = f; s += f * y[j]; }
                }
                ys[i] = s !== s ? y[i] : s;
            }
            p.ver = ver;
        }

        static _applyPlan(p, y, ys) {
            const n = p.n, C = p.C, lo = p.lo, cnt = p.cnt, off = p.off, bad = p.bad;
            let i = 0;
            for (; i + 4 <= n; i += 4) {
                const c0 = cnt[i], c1 = cnt[i + 1], c2 = cnt[i + 2], c3 = cnt[i + 3];
                const o0 = off[i], o1 = off[i + 1], o2 = off[i + 2], o3 = off[i + 3];
                const l0 = lo[i], l1 = lo[i + 1], l2 = lo[i + 2], l3 = lo[i + 3];
                const cm = Math.min(c0, c1, c2, c3);
                let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
                for (let t = 0; t < cm; t++) {
                    s0 += C[o0 + t] * y[l0 + t];
                    s1 += C[o1 + t] * y[l1 + t];
                    s2 += C[o2 + t] * y[l2 + t];
                    s3 += C[o3 + t] * y[l3 + t];
                }
                for (let t = cm; t < c0; t++) s0 += C[o0 + t] * y[l0 + t];
                for (let t = cm; t < c1; t++) s1 += C[o1 + t] * y[l1 + t];
                for (let t = cm; t < c2; t++) s2 += C[o2 + t] * y[l2 + t];
                for (let t = cm; t < c3; t++) s3 += C[o3 + t] * y[l3 + t];
                ys[i] = bad[i] ? y[i] : (s0 !== s0 ? y[i] : s0);
                ys[i + 1] = bad[i + 1] ? y[i + 1] : (s1 !== s1 ? y[i + 1] : s1);
                ys[i + 2] = bad[i + 2] ? y[i + 2] : (s2 !== s2 ? y[i + 2] : s2);
                ys[i + 3] = bad[i + 3] ? y[i + 3] : (s3 !== s3 ? y[i + 3] : s3);
            }
            for (; i < n; i++) {
                const c0 = cnt[i], o0 = off[i], l0 = lo[i];
                let s0 = 0;
                for (let t = 0; t < c0; t++) s0 += C[o0 + t] * y[l0 + t];
                ys[i] = bad[i] ? y[i] : (s0 !== s0 ? y[i] : s0);
            }
        }

        // tricube weights K[R + d] at integer distance |d| <= R = floor(0.999h), cached by h
        static _kernel(h) {
            const cache = STL._kernels || (STL._kernels = new Map());
            let K = cache.get(h);
            if (!K) {
                const h9 = 0.999 * h, h1 = 0.001 * h, R = Math.floor(h9);
                K = new Float64Array(2 * R + 1);
                for (let r = 0; r <= R; r++) {
                    const v = r <= h1 ? 1.0 : Math.pow(1.0 - Math.pow(r / h, 3), 3);
                    K[R + r] = v; K[R - r] = v;
                }
                cache.set(h, K);
            }
            return K;
        }

        // Same arithmetic as the statsmodels loess step (every sum is taken in the
        // same order, so results are bit-identical to the plain port), but:
        //  - tricube weights come from a cache keyed by the half-width h,
        //  - points with zero weight (r > 0.999h) are skipped instead of adding
        //    exact zeros (inputs are always finite here),
        //  - the six passes are fused into four, without branches.
        _est(y, n, len_, ideg, xs, nleft, nright, w, userw, rw) {
            const rng = n - 1;
            let h = Math.max(xs - nleft, nright - xs);
            if (len_ > n) h += Math.floor((len_ - n) / 2);
            const K = STL._kernel(h);
            const R = (K.length - 1) >> 1;
            // window positions j (0-based) with |j + 1 - xs| <= R
            const lo = Math.max(nleft - 1, xs - R - 1), hi = Math.min(nright, xs + R);
            const kOff = R + 1 - xs;                     // K index of j is j + kOff
            let a = 0;
            if (userw) {
                for (let j = lo; j < hi; j++) { const wj = K[j + kOff] * rw[j]; w[j] = wj; a += wj; }
            } else {
                for (let j = lo; j < hi; j++) { const wj = K[j + kOff]; w[j] = wj; a += wj; }
            }
            if (a <= 0) return NaN;
            let ys = 0;
            if (h > 0 && ideg > 0) {
                let m = 0;
                for (let j = lo; j < hi; j++) { const wj = w[j] / a; w[j] = wj; m += wj * (j + 1); }
                let b = xs - m;
                let c = 0;
                for (let j = lo; j < hi; j++) { const d = j + 1 - m; c += w[j] * (d * d); }   // pow(x, 2) === x*x
                if (Math.sqrt(c) > 0.001 * rng) {
                    b /= c;
                    for (let j = lo; j < hi; j++) ys += (w[j] * (b * (j + 1 - m) + 1.0)) * y[j];
                } else {
                    for (let j = lo; j < hi; j++) ys += w[j] * y[j];
                }
            } else {
                for (let j = lo; j < hi; j++) ys += (w[j] / a) * y[j];
            }
            return ys;
        }

        _ess(y, n, len_, ideg, njump, userw, rw, ys, res) {
            if (n < 2) { ys[0] = y[0]; return; }
            const newnj = Math.min(njump, n - 1);
            // FIX 0.2: hoisted out of the loop bodies so the tail block can read them
            let nleft = 1, nright = n;
            if (len_ >= n) {
                nleft = 1; nright = n;
                for (let i = 0; i < n; i += newnj) {
                    ys[i] = this._est(y, n, len_, ideg, i + 1, nleft, nright, res, userw, rw);
                    if (isNaN(ys[i])) ys[i] = y[i];
                }
            } else if (newnj === 1) {
                const nsh = Math.floor((len_ + 2) / 2);
                nleft = 1; nright = len_;
                for (let i = 0; i < n; i++) {
                    if (i + 1 > nsh && nright !== n) { nleft++; nright++; }
                    ys[i] = this._est(y, n, len_, ideg, i + 1, nleft, nright, res, userw, rw);
                    if (isNaN(ys[i])) ys[i] = y[i];
                }
            } else {
                const nsh = Math.floor((len_ + 1) / 2);
                for (let i = 0; i < n; i += newnj) {
                    if (i + 1 < nsh) { nleft = 1; nright = len_; }
                    else if (i + 1 >= n - nsh + 1) { nleft = n - len_ + 1; nright = n; }
                    else { nleft = i + 1 - nsh + 1; nright = len_ + i + 1 - nsh; }
                    ys[i] = this._est(y, n, len_, ideg, i + 1, nleft, nright, res, userw, rw);
                    if (isNaN(ys[i])) ys[i] = y[i];
                }
            }
            if (newnj === 1) return;
            for (let i = 0; i < n - newnj; i += newnj) {
                const delta = (ys[i + newnj] - ys[i]) / newnj;
                for (let j = i; j < i + newnj; j++) ys[j] = ys[i] + delta * (j + 1 - (i + 1));
            }
            const k = Math.floor((n - 1) / newnj) * newnj;
            if (k !== n - 1) {
                ys[n - 1] = this._est(y, n, len_, ideg, n, nleft, nright, res, userw, rw);
                if (isNaN(ys[n - 1])) ys[n - 1] = y[n - 1];
                const delta = (ys[n - 1] - ys[k]) / (n - k - 1);
                for (let j = k + 1; j < n - 1; j++) ys[j] = ys[k] + delta * (j - k);
            }
        }

        _ma(x, n, len_, ave) {
            const newn = n - len_ + 1, flen = len_;
            let v = 0;
            for (let i = 0; i < len_; i++) v += x[i];
            ave[0] = v / flen;
            let k = len_, m = 0;
            for (let j = 1; j < newn; j++) { v += x[k] - x[m]; ave[j] = v / flen; k++; m++; }
        }

        _fts() {
            const x = this._work[1], n = this.nobs + 2 * this._period, np = this._period;
            const trend = this._work[2], work = this._work[0];
            this._ma(x, n, np, trend);
            this._ma(trend, n - np + 1, np, work);
            this._ma(work, n - 2 * np + 2, 3, trend);
        }

        _ss() {
            const y = this._work[0], n = this.nobs, np = this._period, ns = this.seasonal;
            const isdeg = this.seasonal_deg, nsjump = this.seasonal_jump, rw = this._rw;
            const season = this._work[1], work1 = this._work[2], work2 = this._work[3];
            const work3 = this._work[4], work4 = this._season, userw = this._use_rw;
            for (let j = 0; j < np; j++) {
                const k = Math.floor((n - j - 1) / np) + 1;
                for (let i = 0; i < k; i++) {
                    work1[i] = y[i * np + j];
                    if (userw) work3[i] = rw[i * np + j];
                }
                this._ess(work1, k, ns, isdeg, nsjump, userw, work3, work2.subarray(1), work4);
                const nright = Math.min(ns, k);
                work2[0] = this._est(work1, k, ns, isdeg, 0, 1, nright, work4, userw, work3);
                if (isNaN(work2[0])) work2[0] = work2[1];
                const nleft = Math.max(1, k - ns + 1);
                work2[k + 1] = this._est(work1, k, ns, isdeg, k + 1, nleft, k, work4, userw, work3);
                if (isNaN(work2[k + 1])) work2[k + 1] = work2[k];
                for (let m = 0; m < k + 2; m++) season[m * np + j] = work2[m];
            }
        }

        _rwts() {
            this._rwVersion++;
            const y = this._ya, n = this.nobs, fit = this._work[0], rw = this._rw;
            for (let i = 0; i < n; i++) rw[i] = Math.abs(y[i] - fit[i]);
            const rwCopy = Float64Array.from(rw);
            const mid = Math.floor(n / 2);
            const partition = (arr, left, right, pivotIndex) => {
                const pivotValue = arr[pivotIndex];
                [arr[pivotIndex], arr[right]] = [arr[right], arr[pivotIndex]];
                let storeIndex = left;
                for (let i = left; i < right; i++) {
                    if (arr[i] < pivotValue) { [arr[storeIndex], arr[i]] = [arr[i], arr[storeIndex]]; storeIndex++; }
                }
                [arr[right], arr[storeIndex]] = [arr[storeIndex], arr[right]];
                return storeIndex;
            };
            const quickselect = (arr, left, right, kk) => {
                while (true) {
                    if (left === right) return arr[left];
                    let pivotIndex = left + Math.floor(Math.random() * (right - left + 1));
                    pivotIndex = partition(arr, left, right, pivotIndex);
                    if (kk === pivotIndex) return arr[kk];
                    else if (kk < pivotIndex) right = pivotIndex - 1;
                    else left = pivotIndex + 1;
                }
            };
            const median = n % 2 === 1
                ? quickselect(rwCopy, 0, n - 1, mid)
                : (quickselect(rwCopy, 0, n - 1, mid - 1) + quickselect(rwCopy, 0, n - 1, mid)) / 2;
            // FIX 0.1: statsmodels uses 3.0 * (sum of the two middle order statistics) = 6 * median
            const cmad = 6.0 * median;
            if (cmad === 0) { rw.fill(1.0); return; }
            const c9 = 0.999 * cmad, c1 = 0.001 * cmad;
            for (let i = 0; i < n; i++) {
                if (rw[i] <= c1) rw[i] = 1.0;
                else if (rw[i] <= c9) rw[i] = Math.pow(1.0 - Math.pow(rw[i] / cmad, 2), 2);
                else rw[i] = 0.0;
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Holt = statsforecast AutoETS(model="AAN", damped=None, season_length=1)
    // Port of statsforecast ets.py (initparam, check_param, admissible,
    // initstate, etsmodel, ets_f) and src/ets.cpp (Update, Forecast, CalcBuf,
    // ObjectiveFunction) with its Nelder-Mead (init_step 0.05, zero_pert 1e-4,
    // tol_std 1e-4, max_iter 1000, adaptive).
    // ═════════════════════════════════════════════════════════════════════════
    const ETS_NA = -99999.0, ETS_TOL = 1e-10;

    function etsInitparam(p, trend, damped, lower, upper, m) {
      if (lower.some((l, i) => l > upper[i])) throw new Error('Inconsistent parameter boundaries');
      let { alpha, beta, phi } = p;
      if (Number.isNaN(alpha)) {
        alpha = lower[0] + 0.2 * (upper[0] - lower[0]) / m;
        if (alpha > 1 || alpha < 0) alpha = lower[0] + 2e-3;
      }
      if (trend !== 'N' && Number.isNaN(beta)) {
        upper[1] = Math.min(upper[1], alpha);            // in place, as in statsforecast
        beta = lower[1] + 0.1 * (upper[1] - lower[1]);
        if (beta < 0 || beta > alpha) beta = alpha - 1e-3;
      }
      if (damped && Number.isNaN(phi)) {
        phi = lower[3] + 0.99 * (upper[3] - lower[3]);
        if (phi < 0 || phi > 1) phi = upper[3] - 1e-3;
      }
      return { alpha, beta, gamma: NaN, phi };
    }

    function etsAdmissible(alpha, beta, phi) {
      if (Number.isNaN(phi)) phi = 1;
      if (phi < 0 || phi > 1 + 1e-8) return false;
      if (alpha < 1 - 1 / phi || alpha > 1 + 1 / phi) return false;
      if (!Number.isNaN(beta) && (beta < alpha * (phi - 1) || beta > (1 + phi) * (2 - alpha))) return false;
      return true;
    }

    function etsCheckParam(alpha, beta, phi, lower, upper) {
      if (!Number.isNaN(alpha) && (alpha < lower[0] || alpha > upper[0])) return false;
      if (!Number.isNaN(beta) && (beta < lower[1] || beta > alpha || beta > upper[1])) return false;
      if (!Number.isNaN(phi) && (phi < lower[3] || phi > upper[3])) return false;
      return etsAdmissible(alpha, beta, phi);
    }

    function etsInitstate(y, trend) {
      const maxn = Math.min(10, y.length);
      if (trend === 'N') return [npMean(y.slice(0, maxn))];
      // least squares y = l + b * t, t = 1..maxn
      let st = 0, sy = 0;
      for (let i = 0; i < maxn; i++) { st += i + 1; sy += y[i]; }
      const mt = st / maxn, my = sy / maxn;
      let sxx = 0, sxy = 0;
      for (let i = 0; i < maxn; i++) { const dt = i + 1 - mt; sxx += dt * dt; sxy += dt * (y[i] - my); }
      let b0 = sxy / sxx, l0 = my - b0 * mt;
      if (Math.abs(l0 + b0) < 1e-8) { l0 *= 1 + 1e-3; b0 *= 1 - 1e-3; }
      return [l0, b0];
    }

    // CalcBuf for additive error, no season; returns lik and the final state
    function etsCalc(y, l, b, trend, alpha, beta, phi, keepStates) {
      const n = y.length;
      let lik = 0;
      const e = keepStates ? new Float64Array(n) : null;
      for (let i = 0; i < n; i++) {
        const oldL = l, oldB = trend === 'A' ? b : 0;
        const f0 = trend === 'A' ? oldL + phi * oldB : oldL;
        if (Math.abs(f0 - ETS_NA) < ETS_TOL) return { lik: ETS_NA, l, b, e };
        const err = y[i] - f0;
        if (e) e[i] = err;
        // Update()
        if (trend === 'A') {
          const phiB = phi * oldB, q = oldL + phiB;
          l = q + alpha * (y[i] - q);
          const r = l - oldL;
          b = phiB + (beta / alpha) * (r - phiB);
        } else {
          l = oldL + alpha * (y[i] - oldL);
        }
        lik += err * err;
      }
      lik = lik > 0 ? n * Math.log(lik) : n * Math.log(lik + 1e-8);
      return { lik, l, b, e };
    }

    // statsforecast Nelder-Mead (numba nelder_mead_ets, ported to C++ in 2.x)
    // Synchronous driver for the step generators below (used by the worker and tests).
    function runSteps(gen) { let r = gen.next(); while (!r.done) r = gen.next(); return r.value; }

    function nelderMead(fn, x0, lower, upper, opts) { return runSteps(nelderMeadSteps(fn, x0, lower, upper, opts)); }

    // Pauses (yield) every 32 iterations; the arithmetic is unchanged.
    function* nelderMeadSteps(fn, x0, lower, upper, opts) {
      const initStep = 0.05, zeroPert = 1e-4, maxIter = opts.maxIter, tolStd = opts.tolStd;
      let a = 1.0, g = 2.0, rho = 0.5, sig = 0.5;
      const n = x0.length;
      if (opts.adaptive) { g = 1.0 + 2.0 / n; rho = 0.75 - 1.0 / (2.0 * n); sig = 1.0 - 1.0 / n; }
      const clampV = (x) => x.map((v, i) => (v < lower[i] ? lower[i] : v > upper[i] ? upper[i] : v));
      x0 = clampV(x0);
      const simplex = [];
      for (let j = 0; j <= n; j++) simplex.push(x0.slice());
      for (let i = 0; i < n; i++) {
        let d = simplex[i + 1][i];
        if (d === 0) d = zeroPert;
        d *= 1 + initStep;
        simplex[i + 1][i] = d;
      }
      for (let j = 0; j <= n; j++) simplex[j] = clampV(simplex[j]);
      const f = simplex.map(fn);
      const order = () => f.map((v, i) => i).sort((p, q) => (f[p] < f[q] ? -1 : f[p] > f[q] ? 1 : p - q));
      let it = 0, ord = order(), lastBest = ord[0];
      for (it = 0; it < maxIter; it++) {
        if ((it & 31) === 31) yield;
        ord = order();
        const best = ord[0], worst = ord[n], second = ord[n - 1];
        lastBest = best;
        const fm = npMean(f);
        let ss = 0;
        for (const v of f) ss += (v - fm) * (v - fm);
        if (Math.sqrt(ss / f.length) < tolStd) break;
        const xo = new Array(n).fill(0);
        for (let k = 0; k < n; k++) { const row = simplex[ord[k]]; for (let i = 0; i < n; i++) xo[i] += row[i]; }
        for (let i = 0; i < n; i++) xo[i] /= n;
        const xr = clampV(xo.map((v, i) => v + a * (v - simplex[worst][i])));
        const fr = fn(xr);
        if (f[best] <= fr && fr < f[second]) { simplex[worst] = xr; f[worst] = fr; continue; }
        if (fr < f[best]) {
          const xe = clampV(xo.map((v, i) => v + g * (xr[i] - v)));
          const fe = fn(xe);
          if (fe < fr) { simplex[worst] = xe; f[worst] = fe; } else { simplex[worst] = xr; f[worst] = fr; }
          continue;
        }
        if (f[second] <= fr && fr < f[worst]) {
          const xoc = clampV(xo.map((v, i) => v + rho * (xr[i] - v)));
          const foc = fn(xoc);
          if (foc <= fr) { simplex[worst] = xoc; f[worst] = foc; continue; }
        } else {
          const xic = clampV(xo.map((v, i) => v - rho * (xr[i] - v)));
          const fic = fn(xic);
          if (fic < f[worst]) { simplex[worst] = xic; f[worst] = fic; continue; }
        }
        for (let k = 1; k <= n; k++) {
          const j = ord[k];
          simplex[j] = clampV(simplex[j].map((v, i) => simplex[best][i] + sig * (v - simplex[best][i])));
          f[j] = fn(simplex[j]);
        }
      }
      // like statsforecast: the best index of the last ordering
      return { x: simplex[lastBest].slice(), fn: f[lastBest], nit: it + 1 };
    }

    function etsModel(y, trend, damped, fixedAlpha, lower, upper) { return runSteps(etsModelSteps(y, trend, damped, fixedAlpha, lower, upper)); }

    function* etsModelSteps(y, trend, damped, fixedAlpha, lower, upper) {
      const m = 1;
      const parNoopt = { alpha: fixedAlpha, beta: NaN, gamma: NaN, phi: NaN };
      const p0 = etsInitparam({ alpha: fixedAlpha, beta: NaN, phi: NaN }, trend, damped, lower, upper, m);
      let alpha = p0.alpha, beta = p0.beta, phi = p0.phi;
      if (!etsCheckParam(alpha, beta, phi, lower, upper)) throw new Error('Parameters out of range');
      const init = etsInitstate(y, trend);
      const nstate = init.length;
      const names = [], par = [], lo = [], hi = [];
      [['alpha', 0], ['beta', 1], ['phi', 3]].forEach(([k, i]) => {
        const v = { alpha, beta, phi }[k];
        if (!Number.isNaN(v)) { names.push(k); par.push(v); lo.push(lower[i]); hi.push(upper[i]); }
      });
      for (const s of init) { par.push(s); lo.push(-Infinity); hi.push(Infinity); }
      const np_ = par.length;
      if (np_ >= y.length - 1) return { aicc: Infinity };
      // optimize_ets_target_fn
      const optAlpha = !Number.isNaN(alpha) && Number.isNaN(parNoopt.alpha);
      const optBeta = !Number.isNaN(beta);
      const optPhi = damped && !Number.isNaN(phi);
      const fixA = alpha, fixB = trend === 'N' ? 0 : beta, fixP = damped ? phi : 1;
      const objective = (x) => {
        let j = 0, a = fixA, b = fixB, ph = fixP;
        if (optAlpha) a = x[j++];
        if (optBeta) b = x[j++];
        if (optPhi) ph = x[j++];
        if (trend !== 'N' && b > a) return Infinity;            // CheckParams (usual bounds)
        const st = x.slice(x.length - nstate);
        let lik = etsCalc(y, st[0], trend === 'A' ? st[1] : 0, trend, a, b, ph, false).lik;
        lik = Math.max(lik, -1e10);
        if (Number.isNaN(lik) || Math.abs(lik + 99999) < 1e-7) lik = -Infinity;
        return lik;
      };
      const opt = yield* nelderMeadSteps(objective, par, lo, hi, { tolStd: 1e-4, maxIter: 1000, adaptive: true });
      const fit = opt.x;
      const st = fit.slice(fit.length - nstate);
      let j = 0;
      if (!Number.isNaN(fit[j])) alpha = fit[j];
      j++;
      if (trend !== 'N') { if (!Number.isNaN(fit[j])) beta = fit[j]; j++; }
      if (damped) { if (!Number.isNaN(fit[j])) phi = fit[j]; }
      // pegelsresid_C
      const phiUse = damped ? phi : 1.0;
      const betaUse = trend === 'N' ? 0.0 : beta;
      const res = etsCalc(y, st[0], trend === 'A' ? st[1] : 0, trend, alpha, betaUse, phiUse, true);
      let lik = res.lik;
      if (!Number.isNaN(lik) && Math.abs(lik + 99999) < 1e-7) lik = NaN;
      const ny = y.length, npEff = np_ + 1;
      const aic = lik + 2 * npEff;
      const aicc = ny - npEff - 1 !== 0 ? aic + 2 * npEff * (npEff + 1) / (ny - npEff - 1) : Infinity;
      return {
        aicc, aic, lik, trend, damped,
        alpha, beta: betaUse, phi: phiUse,
        lastL: res.l, lastB: trend === 'A' ? res.b : 0,
        iterations: opt.nit,
      };
    }

    function etsForecast(model, h) {
      const out = new Array(h);
      let phistar = model.phi;
      for (let i = 0; i < h; i++) {
        out[i] = model.trend === 'A' ? model.lastL + phistar * model.lastB : model.lastL;
        if (i < h - 1) phistar += Math.abs(model.phi - 1.0) < ETS_TOL ? 1.0 : Math.pow(model.phi, i + 2);
      }
      return out;
    }

    // statsforecast Holt(season_length=1, error_type="A").fit(y).predict(h)
    function holtFitPredict(y, h) { return runSteps(holtSteps(y, h)); }

    function* holtSteps(y, h) {
      const lower = [0.0001, 0.0001, 0.0001, 0.8];
      const upper = [0.9999, 0.9999, 0.9999, 0.98];
      if (y.every(v => v === y[0])) {
        const fit = yield* etsModelSteps(y, 'N', false, 0.9999, lower, upper);
        return { mean: etsForecast(fit, h), model: fit };
      }
      if (y.length <= 8) throw pyError('NotImplementedError', 'tiny datasets');
      let best = null, bestIc = Infinity;
      for (const damped of [true, false]) {
        const fit = yield* etsModelSteps(y, 'A', damped, NaN, lower, upper);
        yield;
        if (!Number.isNaN(fit.aicc) && fit.aicc < bestIc) { best = fit; bestIc = fit.aicc; }
      }
      if (!Number.isFinite(bestIc)) throw new Error('no model able to be fitted');
      return { mean: etsForecast(best, h), model: best };
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Pipeline: port of the Python backend (calendar-v7-holt)
    // ═════════════════════════════════════════════════════════════════════════
    const pyMax0 = (x) => (x > 0 ? x : 0);                     // Python max(0.0, x), NaN -> 0
    const pyMin1 = (x) => (x < 1 ? x : 1);                     // Python min(1.0, x), NaN -> 1

    function detectMetric(valueCol, influencedCol) {
      const v = String(valueCol).toLowerCase(), i = String(influencedCol).toLowerCase();
      if (v.includes('alpha') && i.includes('alpha')) return 'alpha';
      if (v.includes('lambda') && i.includes('lambda')) return 'lambda';
      return null;
    }

    // _weighted_daily for one date
    function weightedOne(group, vk, wk) {
      const nums = [], dens = [];
      let unusableWithValue = false;
      for (const r of group) {
        const v = r[vk], w = r[wk];
        if (Number.isFinite(v) && Number.isFinite(w) && w >= 0) { nums.push(v * w); dens.push(w); }
        else if (!Number.isNaN(v)) unusableWithValue = true;
      }
      const num = kahanSum(nums), den = kahanSum(dens);
      if (!num.n) return NaN;
      let res = den.sum > CFG.WEIGHT_EPSILON ? num.sum / den.sum : NaN;
      if (CFG.ALPHA_STRICT && unusableWithValue) res = NaN;
      return res;
    }
    function sumMin1(vals) { const k = kahanSum(vals); return k.n ? k.sum : NaN; }

    // _aggregate_daily: one row per date, sorted
    function aggregateDaily(rows, metric) {
      const groups = new Map();
      for (const r of rows) { let g = groups.get(r.day); if (!g) groups.set(r.day, (g = [])); g.push(r); }
      const days = [...groups.keys()].sort((a, b) => a - b);
      return days.map(d => {
        const g = groups.get(d);
        if (metric === 'alpha') return { day: d, v: weightedOne(g, 'v', 'lam'), i: weightedOne(g, 'i', 'ilam') };
        return { day: d, v: sumMin1(g.map(r => r.v)), i: sumMin1(g.map(r => r.i)) };
      });
    }

    // clip_for_fit: winsorize on a centred 365-day window (pandas "365D", center=True)
    function clipForFit(days, y) {
      const n = days.length, out = new Array(n), sorted = [];
      const pos = (v) => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; } return lo; };
      let lo = 0, hi = 0;
      for (let i = 0; i < n; i++) {
        while (hi < n && days[hi] - days[i] < 182.5) { sorted.splice(pos(y[hi]), 0, y[hi]); hi++; }
        while (days[i] - days[lo] >= 182.5) { sorted.splice(pos(y[lo]), 1); lo++; }
        const ql = quantileSorted(sorted, 0.01), qh = quantileSorted(sorted, 0.99);
        out[i] = Math.min(Math.max(y[i], ql), qh);
      }
      return out;
    }

    function longestRun(flags) { let best = 0, cur = 0; for (const f of flags) { cur = f ? cur + 1 : 0; if (cur > best) best = cur; } return best; }

    // bounded_grid
    function boundedGrid(keys, vals, step, maxGap) {
      const min = keys[0], max = keys[keys.length - 1];
      const n = Math.round((max - min) / step) + 1;
      const gridDays = new Array(n), grid = new Array(n).fill(NaN);
      for (let k = 0; k < n; k++) gridDays[k] = min + k * step;
      keys.forEach((t, j) => { const k = Math.round((t - min) / step); if (min + k * step === t) grid[k] = vals[j]; });
      const observed = grid.map(v => !Number.isNaN(v));
      const vx = [], vy = [];
      for (let k = 0; k < n; k++) if (observed[k]) { vx.push(gridDays[k]); vy.push(grid[k]); }
      const result = grid.slice();
      let i = 0;
      while (i < n) {
        if (observed[i]) { i++; continue; }
        let j = i;
        while (j < n && !observed[j]) j++;
        if (i > 0 && j < n && j - i <= maxGap) for (let k = i; k < j; k++) result[k] = npInterp(gridDays[k], vx, vy);
        i = j;
      }
      const info = {
        grid_points: n,
        observed_points: observed.filter(Boolean).length,
        imputed_points: result.filter((v, k) => !observed[k] && !Number.isNaN(v)).length,
        longest_missing_run: longestRun(observed.map(o => !o)),
        unfilled_points: result.filter(Number.isNaN).length,
      };
      return { result, observed, gridDays, info, vx, vy };
    }

    function dailyEligible(s, stable) {
      const dates = s.map(r => r.d);
      const min = dates[0], max = dates[dates.length - 1];
      const span = max - min + 1;
      const set = new Set(dates);
      const missing = [];
      for (let t = min; t <= max; t++) missing.push(!set.has(t));
      const maxMissing = longestRun(missing);
      const density = dates.length / span;
      let localOk = true;
      const starts = [];
      for (let t = min; t <= max; t += 91) starts.push(t);
      starts.push(Math.max(min, max - 90));
      for (const st of starts) {
        const end = Math.min(st + 90, max);
        if (end - st + 1 < 91) continue;
        const c = [0, 0, 0, 0, 0, 0, 0];
        for (const d of dates) if (d >= st && d <= end) c[dowOf(d)]++;
        if (c.some(x => x < 4)) { localOk = false; break; }
      }
      const ok = !!(stable && span >= 2 * 365 + 1 && density >= CFG.DAILY_MIN_DENSITY && localOk && maxMissing <= CFG.MAX_DAILY_GAP);
      return [ok, { daily_density: density, daily_max_gap: maxMissing, local_weekday_support: localOk }];
    }

    function scheduleStable(s) {
      const q = new Map();
      for (const r of s) {
        const k = yearOf(r.d) * 4 + Math.floor((monthOf(r.d) - 1) / 3);
        let c = q.get(k);
        if (!c) q.set(k, (c = [0, 0, 0, 0, 0, 0, 0]));
        c[r.dow]++;
      }
      const rows = [...q.values()].map(c => ({ c, tot: c.reduce((a, b) => a + b, 0) })).filter(x => x.tot >= 30);
      if (rows.length < 2) return true;
      let worst = 0;
      for (let d = 0; d < 7; d++) {
        let mx = -Infinity, mn = Infinity;
        for (const { c, tot } of rows) { const sh = c[d] / tot; if (sh > mx) mx = sh; if (sh < mn) mn = sh; }
        if (mx - mn > worst) worst = mx - mn;
      }
      return worst <= CFG.SCHEDULE_TOL;
    }

    function dowComponents(s) {
      const parent = [0, 1, 2, 3, 4, 5, 6];
      const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
      const groups = new Map();
      for (const r of s) { let g = groups.get(r.week); if (!g) groups.set(r.week, (g = [])); if (!g.includes(r.dow)) g.push(r.dow); }
      for (const wk of [...groups.keys()].sort((a, b) => a - b)) {
        const d = groups.get(wk);
        for (let i = 1; i < d.length; i++) parent[find(d[i])] = find(d[0]);
      }
      return new Set([...new Set(s.map(r => r.dow))].map(find)).size;
    }

    function seasonalProfile(dates, values) {
      const g = new Map();
      dates.forEach((t, k) => { const w = isoWeekOf(t); if (!g.has(w)) g.set(w, []); g.get(w).push(values[k]); });
      const keys = [...g.keys()].sort((a, b) => a - b);
      const means = keys.map(w => groupMean(g.get(w)));
      const m = npMean(nonNaN(means));
      return new Map(keys.map((w, i) => [w, means[i] - m]));
    }

    // _to_rows: log components -> additive, original scale, on the original rows
    function toRows(days, y, gridDays, T, S, dowMap, offsetDays) {
      const xg = gridDays.map(t => t + offsetDays);
      const n = days.length;
      const trend = new Array(n), seasonal = new Array(n), seasonalYearly = new Array(n), residual = new Array(n);
      for (let k = 0; k < n; k++) {
        const To = npInterp(days[k], xg, T), So = npInterp(days[k], xg, S);
        const dv = dowMap.get(dowOf(days[k]));
        const Do = dv === undefined || Number.isNaN(dv) ? 0.0 : dv;
        const tr = Math.exp(To);
        trend[k] = tr;
        seasonalYearly[k] = Math.exp(To + So) - tr;
        seasonal[k] = Math.exp(To + So + Do) - tr;
        residual[k] = y[k] - tr - seasonal[k];
      }
      return { trend, seasonal, seasonal_yearly: seasonalYearly, residual };
    }

    // ── cooperative scheduling ─────────────────────────────────────────────────
    // tick() returns null while the current time slice lasts, or a promise that
    // resolves after control went back to the browser (main-thread mode only).
    function makeTicker(yieldFn, sliceMs) {
      if (!yieldFn) return null;
      const now = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();
      let start = now();
      return () => {
        if (now() - start < sliceMs) return null;
        return Promise.resolve(yieldFn()).then(() => { start = now(); });
      };
    }
    function pause(tick) { return tick ? tick() : null; }
    // Runs a step generator; on the main thread it pauses whenever the slice is used up.
    async function drive(gen, tick) {
      if (!tick) return runSteps(gen);
      let r = gen.next();
      while (!r.done) {
        const p = tick();
        if (p) await p;
        r = gen.next();
      }
      return r.value;
    }
    function fitStl(stl, tick) { return tick ? drive(stl.fitSteps(), tick) : stl.fit(); }

    // ── yearly STL stage settings (payload seasonal_deg / stl_extend) ─────────
    const STL_DEFAULT = Object.freeze({ seasonal_deg: 1, extend: false, method: 'stl', strWorkers: undefined });
    function stlTrendLength(P, seasonal) {
      let t = Math.ceil(1.5 * P / (1 - 1.5 / seasonal));
      return t + (t % 2 === 0 ? 1 : 0);
    }
    // ── STR (stR.js, AutoSTRAsync) as the yearly seasonal fit ────────────────
    // Seasonal knots per period. null = AutoSTR default (period + 1 knots). 365 → 53 knots (about one a week):
    // the yearly shape is a smooth curve anyway, and ~7x fewer coefficients keep each daily series to seconds.
    const STR_KNOTS = { 365: 53, 52: null };
    const STR_RELTOL = 0.001;                 // AutoSTR default; 0.005 is faster with slightly coarser lambdas
    function strLib() {
      const lib = (typeof stR !== 'undefined' && stR)
        || (typeof globalThis !== 'undefined' && globalThis.stR) || (typeof self !== 'undefined' && self.stR) || null;
      if (!lib || typeof lib.AutoSTRAsync !== 'function') {
        throw ValueError('stR.js is not loaded (window.stR.AutoSTRAsync missing). Add its @require line before rm-local-engine.js.');
      }
      return lib;
    }
    // One STR fit of x with one seasonal period → same shape as an STL fit
    async function fitStrOnce(x, P, stl) {
      const nsk = STR_KNOTS[P];
      const res = await strLib().AutoSTRAsync(Array.from(x), [P], {
        robust: false, reltol: STR_RELTOL,
        ...(nsk ? { nsKnots: [nsk] } : {}),
        ...(stl.strWorkers != null ? { workers: stl.strWorkers } : {}),
      });
      const T = res.output.predictors[0].data, S = res.output.predictors[1].data, R = res.output.random.data;
      if (![T, S, R].every(a => a.length === x.length && a.every(Number.isFinite))) throw new Error('STR returned non-finite components');
      return {
        fit: { seasonal: S, trend: T, resid: R, weights: new Array(x.length).fill(1) },
        info: { lambdas: res.input.lambdas.map(l => l.lambdas), cv_mse: res.optim_CV_MSE, seasonal_knots: nsk || P + 1 },
      };
    }

    // Yearly stage: STL (seasonal_deg 1 / 0, STL_JUMPS) or STR, optionally on the series extended at both
    // ends: a damped-trend ETS(A,Ad,N) of the seasonally adjusted values (first-pass seasonal removed) is
    // forecast forward and backcast (forecast of the reversed series) for half the STL trend window, the
    // first-pass seasonal is added back, the fit runs on the longer series and the extension is cut off.
    // The extension uses the recent observations, not the first-pass trend, so it does not repeat that
    // trend's end lag. If the extension cannot be built, the plain result is returned. If STR fails, STL is used.
    async function fitYearly(x, opts, stl, tick) {
      const jumps = stlJumpsFor(opts.period);
      if (jumps) opts = Object.assign({}, opts, jumps);
      const P = opts.period, n = x.length;
      let method = stl.method === 'str' ? 'str' : 'stl', strInfo = null, fallback = null;
      const fitOnce = async (arr) => {
        if (method === 'str') { const r = await fitStrOnce(arr, P, stl); strInfo = r.info; return r.fit; }
        return fitStl(new STL(arr, opts), tick);
      };
      let base;
      try { base = await fitOnce(x); }
      catch (e) {
        if (method !== 'str') throw e;
        fallback = `STR failed (${String((e && e.message) || e)}); STL used`;
        console.warn('[RM engine]', fallback);
        method = 'stl';
        base = await fitOnce(x);
      }
      const yearly = () => ({ method, ...(method === 'stl' ? { seasonal_deg: opts.seasonal_deg ?? 1 } : {}),
        ...(strInfo && method === 'str' ? { str: strInfo } : {}), ...(fallback ? { fallback } : {}) });
      if (!stl.extend) return { fit: base, ext: { applied: false, pad: 0 }, yearly: yearly() };
      const pad = Math.min(Math.ceil(stlTrendLength(P, opts.seasonal || 7) / 2), n);
      try {
        const S = base.seasonal, sa = x.map((v, i) => v - S[i]);
        const lo = [0.0001, 0.0001, 0.0001, 0.8], hi = [0.9999, 0.9999, 0.9999, 0.98];
        const fF = await drive(etsModelSteps(sa, 'A', true, NaN, lo, hi), tick);
        const fB = await drive(etsModelSteps(sa.slice().reverse(), 'A', true, NaN, lo, hi), tick);
        const fwd = Array.from(etsForecast(fF, pad), (v, k) => v + S[n - P + (k % P)]);
        const bwd = Array.from(etsForecast(fB, pad)).reverse().map((v, k) => v + S[(((k - pad) % P) + P) % P]);
        const ext = bwd.concat(x, fwd);
        if (!ext.every(Number.isFinite)) throw new Error('extension is not finite');
        const r = await fitOnce(ext);
        const cut = (a) => a.slice(pad, pad + n);
        return { fit: { seasonal: cut(r.seasonal), trend: cut(r.trend), resid: cut(r.resid), weights: cut(r.weights) },
                 ext: { applied: true, pad }, yearly: yearly() };
      } catch (e) {
        return { fit: base, ext: { applied: false, pad: 0, fallback: String((e && e.message) || e) }, yearly: yearly() };
      }
    }

    async function dailyPath(days, y, s, tick, stl = STL_DEFAULT) {
      const g = boundedGrid(s.map(r => r.d), s.map(r => r.ly), 1, CFG.MAX_DAILY_GAP);
      if (g.result.some(Number.isNaN)) throw ValueError(`Daily grid still has gaps longer than ${CFG.MAX_DAILY_GAP} days`);
      const weekly = await fitStl(new STL(g.result, { period: 7, robust: true }), tick);
      const yr = await fitYearly(weekly.trend.map((v, i) => v + weekly.resid[i]),
        { period: 365, robust: true, seasonal_deg: stl.seasonal_deg }, stl, tick);
      const yearly = yr.fit;
      const obs = [];
      g.observed.forEach((o, k) => { if (o) obs.push(k); });
      const byDow = new Map();
      for (const k of obs.slice(-365)) { const d = dowOf(g.gridDays[k]); if (!byDow.has(d)) byDow.set(d, []); byDow.get(d).push(weekly.seasonal[k]); }
      const dk = [...byDow.keys()].sort((a, b) => a - b);
      const dv = dk.map(d => groupMean(byDow.get(d)));
      const dm = npMean(dv);
      const dow = new Map(dk.map((d, i) => [d, dv[i] - dm]));
      const T = yearly.trend, S = yearly.seasonal;
      const comp = toRows(days, y, g.gridDays, T, S, dow, 0);
      // profile_series = resample("W-SUN").mean() (bins Mon..Sun, labelled by Sunday)
      const bins = new Map();
      g.gridDays.forEach((t, k) => { const lab = t + (6 - dowOf(t)); if (!bins.has(lab)) bins.set(lab, []); bins.get(lab).push(S[k]); });
      const labs = [...bins.keys()].sort((a, b) => a - b);
      return {
        comp, dow, method: 'daily_stl',
        info: { gap_info: g.info, long_gap: false, annual_coverage_ok: true, median_polish_converged: null, donor: null, stl_extension: yr.ext, yearly_fit: yr.yearly },
        profileDates: labs, profileValues: labs.map(l => groupMean(bins.get(l))),
      };
    }

    function annualCoverage(n, observed, minObserved = 90, minPerQuarter = 8) {
      if (n < 105 || observed.filter(Boolean).length < minObserved) return false;
      const recent = observed.slice(-104);
      for (let i = 0; i < 104; i += 13) if (recent.slice(i, i + 13).filter(Boolean).length < minPerQuarter) return false;
      return true;
    }

    function yoyOneCycle(y) {
      const n = y.length;
      const yoy = [];
      for (let i = 52; i < n; i++) yoy.push(y[i] - y[i - 52]);
      const g = npMedian(yoy.slice(-13));
      let sl = [];
      for (let k = 0; k < 52; k++) sl.push(y[n - 52 + k] - (g / 52.0) * k);
      sl = rollingMean(sl, 3);
      const m = npMean(sl);
      sl = sl.map(v => v - m);
      const S = new Array(n);
      for (let i = 0; i < n; i++) S[i] = sl[(((i - (n - 52)) % 52) + 52) % 52];
      return [rollingMedian(y.map((v, i) => v - S[i]), 9), S];
    }

    function selectDonor(cands, dcp, weekKeys, weekVals, minWeeks = 26) {
      const idx = [];
      for (let k = 0; k < weekVals.length; k++) if (!Number.isNaN(weekVals[k])) idx.push(k);
      if (idx.length < minWeeks) return null;
      const weeks = idx.map(k => isoWeekOf(weekKeys[k]));
      if (new Set(weeks).size < minWeeks) return null;
      const yv = idx.map(k => weekVals[k]);
      const ones = yv.map(() => 1), tt = yv.map((_, i) => i);
      const fit = (cols) => {
        const beta = lstsq(cols, yv);
        if (!beta) return null;
        let sse = 0;
        for (let i = 0; i < yv.length; i++) { let p = 0; for (let c = 0; c < cols.length; c++) p += cols[c][i] * beta[c]; const r = yv[i] - p; sse += r * r; }
        return { sse, beta };
      };
      const f0 = fit([ones, tt]);
      if (!f0 || !(f0.sse > 0)) return null;
      let best = null;
      for (const c of cands.get(dcp) || []) {
        if (!c.reliable) continue;
        const z = weeks.map(w => (c.profile.has(w) ? c.profile.get(w) : NaN));
        if (z.filter(Number.isNaN).length / z.length > 0.1) continue;
        const z0 = z.map(v => (Number.isNaN(v) ? 0 : v));
        const f1 = fit([ones, tt, z0]);
        if (!f1) continue;
        const gain = 1.0 - f1.sse / f0.sse, slope = f1.beta[2];
        if (gain >= CFG.DONOR_MIN_GAIN && slope >= 0.5 && slope <= 1.5 && (!best || gain > best.gain)) {
          best = { source: c.source, profile: c.profile, gain, slope, overlap_weeks: yv.length };
        }
      }
      return best;
    }

    async function weeklyPath(days, y, s, donorCandidates, dcp, tick, stl = STL_DEFAULT, nIter = 50, tol = 1e-5) {
      const weekKeys = [...new Set(s.map(r => r.week))].sort((a, b) => a - b);
      const wIdx = new Map(weekKeys.map((w, i) => [w, i]));
      const rowsByWeek = weekKeys.map(() => []);
      s.forEach((r, k) => rowsByWeek[wIdx.get(r.week)].push(k));
      const dowsPresent = [...new Set(s.map(r => r.dow))].sort((a, b) => a - b);
      const rowsByDow = new Map(dowsPresent.map(d => [d, []]));
      s.forEach((r, k) => rowsByDow.get(r.dow).push(k));

      let dow = [0, 0, 0, 0, 0, 0, 0];
      const adj = (k) => { const v = dow[s[k].dow]; return s[k].ly - (Number.isNaN(v) ? 0.0 : v); };
      let converged = false, iterations = 0;
      for (iterations = 1; iterations <= nIter; iterations++) {
        const prev = dow.slice();
        const wm = rowsByWeek.map(ks => npMedian(ks.map(adj)));
        const rem = s.map(r => r.ly - wm[wIdx.get(r.week)]);
        const upd = new Array(7).fill(NaN);
        for (const d of dowsPresent) upd[d] = npMedian(rowsByDow.get(d).map(k => rem[k]));
        const centre = npMean(s.map(r => upd[r.dow]));
        dow = upd.map(v => v - centre);
        let change = -Infinity, any = false;
        for (let d = 0; d < 7; d++) if (!Number.isNaN(prev[d]) && !Number.isNaN(dow[d])) { any = true; change = Math.max(change, Math.abs(dow[d] - prev[d])); }
        if (!any) change = Infinity;
        if (change < tol) { converged = true; break; }
      }
      iterations = Math.min(iterations, nIter);
      const week = rowsByWeek.map(ks => npMedian(ks.map(adj)));

      const g = boundedGrid(weekKeys, week, 7, CFG.MAX_WEEKLY_GAP);
      const longGap = g.result.some(Number.isNaN);
      const wk = longGap ? g.gridDays.map((t, k) => (Number.isNaN(g.result[k]) ? npInterp(t, g.vx, g.vy) : g.result[k])) : g.result;
      const n = wk.length;
      let T, S, method, donor = null, coverageOk = false, stlExt = { applied: false, pad: 0 }, yearlyFit = null;
      if (longGap) {
        T = rollingMean(wk, 13); S = new Array(n).fill(0); method = 'none';
      } else {
        coverageOk = annualCoverage(n, g.observed);
        const obsShare = g.observed.filter(Boolean).length / n;
        const yoyOk = !coverageOk && n >= 65 && n < 105 && obsShare >= CFG.MIN_OBSERVED_SHARE;
        if (coverageOk) {
          const r52 = await fitYearly(wk, { period: 52, robust: true, seasonal_deg: stl.seasonal_deg }, stl, tick);
          T = r52.fit.trend; S = r52.fit.seasonal; method = 'stl52'; stlExt = r52.ext; yearlyFit = r52.yearly;
        } else if (yoyOk) {
          [T, S] = yoyOneCycle(wk); method = 'yoy_one_cycle';
        } else {
          donor = selectDonor(donorCandidates, dcp, weekKeys, week);
          if (donor) {
            const shape = g.gridDays.map(t => { const v = donor.profile.get(isoWeekOf(t)); return v === undefined || Number.isNaN(v) ? 0.0 : v; });
            S = shape.map(v => donor.slope * v);
            T = rollingMedian(wk.map((v, i) => v - S[i]), 9);
            method = 'borrowed';
          } else {
            T = rollingMean(wk, 13); S = new Array(n).fill(0); method = 'none';
          }
        }
      }
      const dowMap = new Map();
      dow.forEach((v, d) => { if (!Number.isNaN(v)) dowMap.set(d, v); });
      const comp = toRows(days, y, g.gridDays, T, S, dowMap, 3);
      return {
        comp, dow: dowMap, method,
        info: {
          gap_info: g.info, long_gap: longGap, annual_coverage_ok: coverageOk,
          median_polish_converged: converged, median_polish_iterations: iterations, stl_extension: stlExt, yearly_fit: yearlyFit,
          donor: method === 'borrowed' && donor
            ? { source: donor.source, variance_explained: donor.gain, slope: donor.slope, overlap_weeks: donor.overlap_weeks }
            : null,
        },
        profileDates: g.gridDays, profileValues: S,
      };
    }

    async function stlComponents(days, y, donorCandidates, dcp, tick, stl = STL_DEFAULT) {
      const s = days.map((d, k) => ({ d, y: y[k], dow: dowOf(d), week: mondayOf(d), ly: Math.log(y[k]) })).filter(r => r.y > 0);
      if (!s.length) throw ValueError('No positive observations to decompose');
      const spanDays = s[s.length - 1].d - s[0].d + 1;
      const density = s.length / spanDays;
      const stable = scheduleStable(s);
      const [useDaily, dailyChecks] = dailyEligible(s, stable);
      await pause(tick);
      const r = useDaily ? await dailyPath(days, y, s, tick, stl) : await weeklyPath(days, y, s, donorCandidates, dcp, tick, stl);
      const identifiable = dowComponents(s) === 1;
      const converged = r.info.median_polish_converged;
      const donorEligible = (r.method === 'daily_stl' || r.method === 'stl52') && identifiable && converged !== false;
      const profile = donorEligible ? seasonalProfile(r.profileDates, r.profileValues) : null;
      const weekdayCounts = {};
      for (const x of s) weekdayCounts[x.dow] = (weekdayCounts[x.dow] || 0) + 1;
      const dowFactors = {};
      for (const [d, v] of r.dow) dowFactors[d] = Math.exp(v);
      return {
        comp: r.comp,
        info: Object.assign({}, r.info, {
          decomp_method: r.method,
          has_yearly_seasonality: r.method !== 'none',
          density, span_days: spanDays, schedule_stable: stable, dow_identifiable: identifiable,
          daily_checks: dailyChecks, weekday_counts: weekdayCounts, dow_factors: dowFactors,
          donor_eligible: donorEligible, seasonal_profile: profile,
        }),
      };
    }

    // ── regime shift ──────────────────────────────────────────────────────────
    function robustScale(v) {
      v = finiteOnly(v);
      if (v.length < 2) return 0.0;
      const c = npMedian(v);
      return 1.4826 * npMedian(v.map(x => Math.abs(x - c)));
    }
    function smoothstep(L) {
      if (L <= 0) return [];
      if (L === 1) return [1];
      const step = 1 / (L - 1);
      const out = new Array(L);
      for (let k = 0; k < L; k++) { const x = k === L - 1 ? 1.0 : k * step; out[k] = x * x * (3.0 - 2.0 * x); }
      return out;
    }
    function regimeWindows(density) {
      density = clip(density, 1e-3, 1.0);
      return [
        Math.max(14, roundHalfEven(CFG.REGIME_RECENT_DAYS * density)),
        Math.max(21, roundHalfEven(CFG.REGIME_BASELINE_DAYS * density)),
        Math.max(7, roundHalfEven(CFG.REGIME_TRANSITION_DAYS * density)),
      ];
    }
    function noRegime(reason) {
      return { detected: false, raw_shift: 0.0, applied_shift: 0.0, z_score: 0.0, persistence: 0.0, relative_shift: 0.0,
        confidence: 0.0, recent_observations: 0, baseline_observations: 0, reason };
    }
    function estimateRegimeShift(residIn, trendIn, recentWindow, baselineWindow) {
      const r = [], t = [];
      for (let i = 0; i < residIn.length; i++) if (Number.isFinite(residIn[i]) && Number.isFinite(trendIn[i])) { r.push(residIn[i]); t.push(trendIn[i]); }
      const res = noRegime('Insufficient evidence of a persistent regime shift');
      const minReq = Math.max(30, recentWindow + 21);
      if (r.length < minReq) { res.reason = `Insufficient observations: ${r.length} available, ${minReq} required`; return res; }
      const recentN = Math.min(recentWindow, Math.max(14, Math.floor(r.length / 5)));
      const baselineN = Math.min(baselineWindow, r.length - recentN);
      res.recent_observations = recentN;
      res.baseline_observations = baselineN;
      if (baselineN < 21) { res.reason = 'Insufficient pre-shift baseline'; return res; }
      const recent = finiteOnly(r.slice(r.length - recentN));
      const baseline = finiteOnly(r.slice(r.length - recentN - baselineN, r.length - recentN));
      if (recent.length < 14 || baseline.length < 21) { res.reason = 'Insufficient finite residual observations'; return res; }
      const rc = npMedian(recent), bc = npMedian(baseline), raw = rc - bc;
      let scale = robustScale(baseline);
      if (scale <= CFG.REGIME_EPSILON) scale = Math.sqrt(npVar(baseline, 1));
      if (!Number.isFinite(scale) || scale <= CFG.REGIME_EPSILON) { res.reason = 'Baseline residual dispersion is effectively zero'; return res; }
      const z = Math.abs(raw) / scale;
      let persistence = 0.0;
      if (raw > 0) persistence = npMean(recent.map(v => (v > bc ? 1 : 0)));
      else if (raw < 0) persistence = npMean(recent.map(v => (v < bc ? 1 : 0)));
      const tl = npMedian(t.slice(t.length - recentN).map(Math.abs));
      if (!Number.isFinite(tl) || tl <= CFG.REGIME_EPSILON) { res.reason = 'Recent trend level is unavailable or zero'; return res; }
      const rel = Math.abs(raw) / tl;
      Object.assign(res, { raw_shift: raw, z_score: z, persistence, relative_shift: rel });
      if (z < CFG.REGIME_MIN_ZSCORE) { res.reason = `Shift score ${z.toFixed(2)} is below ${CFG.REGIME_MIN_ZSCORE.toFixed(2)}`; return res; }
      if (persistence < CFG.REGIME_MIN_PERSISTENCE) { res.reason = `Persistence ${pct1(persistence)} is below ${pct1(CFG.REGIME_MIN_PERSISTENCE)}`; return res; }
      if (rel < CFG.REGIME_MIN_RELATIVE_SHIFT) { res.reason = `Relative shift ${pct1(rel)} is below ${pct1(CFG.REGIME_MIN_RELATIVE_SHIFT)}`; return res; }
      const zc = clip((z - CFG.REGIME_MIN_ZSCORE) / 2.0, 0.0, 1.0);
      const pc = clip((persistence - CFG.REGIME_MIN_PERSISTENCE) / (1.0 - CFG.REGIME_MIN_PERSISTENCE), 0.0, 1.0);
      const confidence = zc * pc;
      const cap = Math.min(CFG.REGIME_MAX_RELATIVE_SHIFT * tl, CFG.REGIME_MAX_SIGMA_SHIFT * scale);
      const applied = clip(raw * confidence, -cap, cap);
      if (Math.abs(applied) < CFG.REGIME_MIN_RELATIVE_SHIFT * tl) {
        res.confidence = confidence; res.reason = 'Confidence-weighted correction is immaterial'; return res;
      }
      Object.assign(res, { detected: true, applied_shift: applied, confidence, reason: 'Persistent recent level shift detected' });
      return res;
    }
    function applyRegimeShift(trend, applied, transition) {
      const n = trend.length, corr = new Array(n).fill(0.0);
      if (!n || !Number.isFinite(applied) || Math.abs(applied) <= CFG.REGIME_EPSILON) return [trend.slice(), corr];
      const tn = Math.min(Math.max(7, transition), n);
      const ss = smoothstep(tn);
      for (let k = 0; k < tn; k++) corr[n - tn + k] = applied * ss[k];
      return [trend.map((v, i) => v + corr[i]), corr];
    }

    function componentStrength(comp, resid) {
      const rv = npVar(resid, 1);
      const den = npVar(comp.map((v, i) => v + resid[i]), 1);
      if (!Number.isFinite(den) || den <= 0) return 0.0;
      return pyMax0(pyMin1(1.0 - rv / den));
    }

    // ── TrendDampen (smooth style) ────────────────────────────────────────────
    function npGradient(f) {
      const n = f.length;
      if (n < 2) throw ValueError('Shape of array too small to calculate a numerical gradient, at least (edge_order + 1) elements are required.');
      const g = new Array(n);
      g[0] = f[1] - f[0];
      g[n - 1] = f[n - 1] - f[n - 2];
      for (let i = 1; i < n - 1; i++) g[i] = (f[i + 1] - f[i - 1]) / 2.0;
      return g;
    }
    function tauProposal(zeroed, df) {
      const L = zeroed.length, last = zeroed[L - 1], target = df * last;
      const step = (100 - 0.01) / 999;
      let bestI = 0, bestD = Infinity, bestTau = NaN;
      for (let i = 0; i < 1000; i++) {
        const coef = i === 999 ? 100 : i * step + 0.01;
        const tau = coef * df * 2 * L;
        const d = Math.abs(last * Math.exp(-L / tau) - target);
        if (i === 0 || d < bestD) { bestD = d; bestI = i; bestTau = tau; }      // np.argmin: first minimum
      }
      return bestTau;
    }
    function dampenTrend(pred, dampFactor, y, trendC, seasC) {
      if (!pred.length) return pred;
      const origin = pred[0];
      const zeroed = pred.map(v => v - origin);
      let eff = dampFactor;
      if (eff === 'auto') {
        const resid = y.map((v, i) => v - (trendC[i] + seasC[i]));
        const deseas = y.map((v, i) => v - seasC[i]);
        const den = npVar(deseas, 0);
        const strength = den <= 0 ? 0.0 : pyMax0(1.0 - npVar(resid, 0) / den);
        eff = 1.0 - strength;
      }
      eff = clip(Number(eff), 0.0, 1.0);
      if (eff === 0.0) return pred.slice();
      if (eff === 1.0) return pred.map(() => origin);
      const tau = tauProposal(zeroed, eff);
      let d = zeroed.map((v, i) => v * Math.exp(-(i + 1) / tau));
      const sg = npGradient(d).map(Math.sign);
      let crossing = -1;
      for (let i = 0; i < sg.length - 1; i++) if (sg[i + 1] - sg[i] !== 0) { crossing = i; break; }
      if (crossing >= 0) {
        const direction = npMean(npGradient(zeroed));
        let mi = 0;
        for (let i = 1; i < d.length; i++) if (direction * d[i] > direction * d[mi]) mi = i;
        const bound = d[mi];
        for (let i = crossing; i < d.length; i++) d[i] = bound;
        const lastD = d[d.length - 1];
        if (Math.abs(lastD) > CFG.REGIME_EPSILON) { const scale = eff * zeroed[zeroed.length - 1] / lastD; d = d.map(v => v * scale); }
      }
      return d.map(v => v + origin);
    }

    // _daily_trend_frame
    function dailyTrendFrame(days, trend) {
      const min = days[0], max = days[days.length - 1], n = max - min + 1;
      const vals = new Array(n).fill(NaN);
      days.forEach((t, k) => { vals[t - min] = trend[k]; });
      const vx = [], vy = [];
      for (let k = 0; k < n; k++) if (!Number.isNaN(vals[k])) { vx.push(min + k); vy.push(vals[k]); }
      for (let k = 0; k < n; k++) if (Number.isNaN(vals[k])) vals[k] = npInterp(min + k, vx, vy);
      const floor = Math.max(CFG.LOG_FLOOR, npMedian(nonNaN(vals.map(Math.abs))) * 1e-6);
      return vals.map(v => (v < floor ? floor : v));
    }

    // ── forecast-side tables ──────────────────────────────────────────────────
    function weekStats(days, values, minCountForStd) {
      const g = new Map();
      days.forEach((t, k) => { const w = isoWeekOf(t); if (!g.has(w)) g.set(w, []); g.get(w).push(values[k]); });
      const weeks = [...g.keys()].sort((a, b) => a - b);
      return {
        weeks,
        mean: weeks.map(w => groupMean(g.get(w))),
        std: weeks.map(w => { const v = g.get(w); return minCountForStd && nonNaN(v).length < minCountForStd ? NaN : groupStd(v); }),
      };
    }
    function historicalBand(days, yRaw, yFit, trend, dowFactors) {
      const src = CFG.BAND_SOURCE === 'raw' ? yRaw : yFit;
      const abs = [], rel = [];
      days.forEach((t, k) => {
        const f = dowFactors[dowOf(t)];
        const df = f === undefined || Number.isNaN(f) ? 1.0 : f;
        const se = src[k] / df - trend[k];
        abs.push(se);
        rel.push(trend[k] === 0 ? NaN : se / trend[k]);
      });
      return [weekStats(days, abs, 3), weekStats(days, rel, 3)];
    }
    function weeklyTables(days, values, trendByDay, dowFactors) {
      const abs = [], rel = [];
      days.forEach((t, k) => {
        const f = dowFactors[dowOf(t)];
        const df = f === undefined || Number.isNaN(f) ? 1.0 : f;
        const tf = trendByDay.has(t) ? trendByDay.get(t) : NaN;
        const se = values[k] / df - tf;
        abs.push(se);
        rel.push(tf === 0 ? NaN : se / tf);
      });
      return [weekStats(days, abs, 0), weekStats(days, rel, 0)];
    }

    function residualDiagnostics(days, y, yRaw, trend, seasonal) {
      const fr = days.map((_, k) => y[k] - trend[k] - seasonal[k]);
      const rd = days.map((_, k) => yRaw[k] - trend[k] - seasonal[k]);
      const summarize = (keyOf, names) => {
        const g = new Map();
        days.forEach((t, k) => { const key = keyOf(t); const id = key.join('|'); if (!g.has(id)) g.set(id, { key, f: [], r: [] }); g.get(id).f.push(fr[k]); g.get(id).r.push(rd[k]); });
        return [...g.values()]
          .sort((a, b) => a.key[0] - b.key[0] || (a.key[1] || 0) - (b.key[1] || 0))
          .map(({ key, f, r }) => {
            const rec = {};
            names.forEach((nm, i) => { rec[nm] = key[i]; });
            const fv = nonNaN(f), rv = nonNaN(r);
            rec.fit_residual_median = npMedian(fv);
            rec.fit_residual_count = fv.length;
            rec.raw_discrepancy_median = npMedian(rv);
            rec.raw_discrepancy_count = rv.length;
            return rec;
          });
      };
      return {
        by_weekday: summarize(t => [dowOf(t)], ['dow']),
        by_year_month: summarize(t => [yearOf(t), monthOf(t)], ['year', 'month']),
        note: 'Descriptive in-sample diagnostics, not forecast validation',
      };
    }

    // ── one (departure time, DCP) series ─────────────────────────────────────
    async function runSeries(rows, ctx, dcp, key, departure) {
      const { metric, dampFactor, bypass, donorCandidates } = ctx;
      const hist = aggregateDaily(rows.filter(r => !r.isForecast), metric);
      const fc = aggregateDaily(rows.filter(r => r.isForecast), metric);
      await pause(ctx.tick);
      if (hist.length < 10) return { error: `Need at least 10 historical points for DCP ${dcp}; got ${hist.length}` };
      const maxFull = fc.length ? fc[fc.length - 1].day : hist[hist.length - 1].day;

      // prepare_observations (zero policy "exclude")
      const quality = {
        zero_policy: CFG.ZERO_POLICY, input_rows: hist.length,
        zero_count: hist.filter(r => r.v === 0).length,
        negative_count: hist.filter(r => Number.isFinite(r.v) && r.v < 0).length,
        nonfinite_count: hist.filter(r => !Number.isFinite(r.v)).length,
        invalid_date_count: 0, excluded_count: 0, used_rows: 0,
      };
      const valid = hist.filter(r => Number.isFinite(r.v) && r.v > 0);
      quality.excluded_count = hist.length - valid.length;
      quality.used_rows = valid.length;
      if (!valid.length) throw ValueError('No finite positive observations for a log decomposition');
      if (valid.length < 10) throw ValueError(`Need at least 10 valid positive observations; got ${valid.length} (excluded ${quality.excluded_count})`);
      const days = valid.map(r => r.day), yRaw = valid.map(r => r.v);
      const y = clipForFit(days, yRaw);
      await pause(ctx.tick);
      quality.clipped_count = y.filter((v, k) => Math.abs(v - yRaw[k]) > 1e-9).length;
      quality.aggregation = metric === 'alpha' ? 'lambda_weighted_mean' : 'sum';
      const lastFit = days[days.length - 1];
      const forecastNeeded = Math.max(0, maxFull - lastFit);

      const { comp, info } = await stlComponents(days, y, donorCandidates, dcp, ctx.tick, ctx.stl);
      await pause(ctx.tick);
      const dowFactors = info.dow_factors;
      if (departure !== 'ALL' && info.donor_eligible) {
        if (!donorCandidates.has(dcp)) donorCandidates.set(dcp, []);
        donorCandidates.get(dcp).push({ source: key, profile: info.seasonal_profile, reliable: true });
      }
      const stlTrend = comp.trend.slice(), stlResid = comp.residual.slice();
      const [recentN, baselineN, transitionN] = regimeWindows(info.density);
      const regime = info.dow_identifiable
        ? estimateRegimeShift(stlResid, stlTrend, recentN, baselineN)
        : noRegime('Skipped: weekday schedules do not overlap');
      const [trend, correction] = applyRegimeShift(stlTrend, regime.applied_shift, transitionN);
      await pause(ctx.tick);
      const seasonal = comp.seasonal;
      const residual = y.map((v, k) => v - trend[k] - seasonal[k]);

      const residualDiag = residualDiagnostics(days, y, yRaw, trend, seasonal);
      await pause(ctx.tick);
      const result = {
        dcp,
        n_obs: days.length,
        forecast_needed: forecastNeeded,
        trend_strength: componentStrength(trend, residual),
        seasonal_strength: componentStrength(seasonal, residual),
        damp_factor_used: String(dcp === 1 ? (dampFactor === 'auto' ? 'auto' : pyFloatStr(dampFactor)) : '0.32'),
        decomp_method: info.decomp_method,
        // yearly STL stage settings; they only act when decomp_method is daily_stl or stl52
        stl_settings: {
          seasonal_deg: ctx.stl.seasonal_deg, extend: ctx.stl.extend, method: ctx.stl.method,
          used: info.decomp_method === 'daily_stl' || info.decomp_method === 'stl52',
          yearly_fit: info.yearly_fit || null,           // { method: 'stl' | 'str', str: { lambdas, cv_mse }, fallback }
          extension: info.stl_extension || { applied: false, pad: 0 },
          jumps: info.decomp_method === 'daily_stl' ? STL_JUMPS.daily_365 : info.decomp_method === 'stl52' ? STL_JUMPS.weekly_52 : null,
        },
        has_yearly_seasonality: info.has_yearly_seasonality,
        obs_density: info.density,
        span_days: info.span_days,
        schedule_stable: info.schedule_stable,
        dow_identifiable: info.dow_identifiable,
        dow_factors: dowFactors,
        regime_shift: regime,
        data_quality: quality,
        decomposition_checks: {
          daily: info.daily_checks, gaps: info.gap_info, long_gap: info.long_gap,
          annual_coverage_ok: info.annual_coverage_ok, median_polish_converged: info.median_polish_converged,
          weekday_counts: info.weekday_counts,
        },
        seasonality_donor: info.donor,
        residual_diagnostics: residualDiag,
        historical: {
          dates: days.map(fmtDay), actual: yRaw, trend, seasonal, residual,
          stl_trend_original: stlTrend, regime_correction: correction,
        },
      };

      if (fc.length) {
        const sys = fc.filter(r => !Number.isNaN(r.v)), inf = fc.filter(r => !Number.isNaN(r.i));
        result.system_forecast = { dates: sys.map(r => fmtDay(r.day)), values: sys.map(r => r.v) };
        result.influenced_forecast = { dates: inf.map(r => fmtDay(r.day)), values: inf.map(r => r.i) };
      }

      if (forecastNeeded > 0) {
        const daily = dailyTrendFrame(days, trend);
        const logY = daily.map(v => Math.log(Math.max(v, CFG.LOG_FLOOR)));
        await pause(ctx.tick);
        const hf = await drive(holtSteps(logY, forecastNeeded), ctx.tick);
        await pause(ctx.tick);
        let pred = hf.mean.map(Math.exp);
        if (!bypass) { pred = dampenTrend(pred, dcp === 1 ? dampFactor : 0.32, y, trend, seasonal); await pause(ctx.tick); }
        const fDays = [];
        for (let k = 1; k <= forecastNeeded; k++) fDays.push(lastFit + k);
        result.trend_forecast = { dates: fDays.map(fmtDay), values: pred };
        ctx.holt[key] = { model: `ETS(A,A${hf.model.damped ? 'd' : ''},N)`, alpha: hf.model.alpha, beta: hf.model.beta, phi: hf.model.phi };

        if (fc.length) {
          const tfMap = new Map(fDays.map((t, k) => [t, pred[k]]));
          const [hAbs, hRel] = historicalBand(days, yRaw, y, trend, dowFactors);
          await pause(ctx.tick);
          const fd = fc.map(r => r.day);
          const [sAbs, sRel] = weeklyTables(fd, fc.map(r => r.v), tfMap, dowFactors);
          const [iAbs, iRel] = weeklyTables(fd, fc.map(r => r.i), tfMap, dowFactors);
          result.weekly_seasonality = { historical: hAbs, forecast_derived: sAbs, influenced_derived: iAbs };
          result.relative_weekly_seasonality = { historical: hRel, forecast_derived: sRel, influenced_derived: iRel };
        }
      }
      return result;
    }

    // Python _clean: NaN / ±Infinity -> null; Maps -> plain objects
    function clean(v) {
      if (typeof v === 'number') return Number.isFinite(v) ? v : null;
      if (Array.isArray(v)) return v.map(clean);
      if (v instanceof Map) { const o = {}; for (const [k, x] of v) o[k] = clean(x); return o; }
      if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = clean(v[k]); return o; }
      return v;
    }

    // ── entry point: same payload as submit_stl_yoy, returns the job "result" ──
    async function runStlYoy(payload, opts = {}) {
      const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
      const yieldFn = typeof opts.yieldFn === 'function' ? opts.yieldFn : null;
      const tick = makeTicker(yieldFn, Number(opts.sliceMs) > 0 ? Number(opts.sliceMs) : 25);
      const rowsIn = payload.rows;
      if (!Array.isArray(rowsIn)) throw ValueError('Input rows must be a list of dictionaries.');
      const valueCol = payload.value_col, influencedCol = payload.influenced_col;
      const dateCol = payload.date_col || 'Departure Date', dcpCol = payload.dcp_col || 'DCP';
      const maxDcp = Math.trunc(Number(payload.max_dcp ?? 16));
      const lambdaCol = String(payload.lambda_col || '').trim() || null;
      const infLambdaCol = String(payload.influenced_lambda_col || '').trim() || null;
      let dampFactor = payload.damp_factor ?? 'auto';
      if (typeof dampFactor === 'string') {
        dampFactor = dampFactor.trim().toLowerCase();
        if (dampFactor !== 'auto') { const f = toNum(dampFactor); if (Number.isNaN(f)) throw ValueError(`could not convert string to float: '${dampFactor}'`); dampFactor = f; }
      }
      if (dampFactor !== 'auto') dampFactor = clip(Number(dampFactor), 0.0, 1.0);
      const bypass = !!payload.bypass_dampener;
      const sdegIn = payload.seasonal_deg ?? 1;
      const seasonalDeg = Number(sdegIn);
      if (seasonalDeg !== 0 && seasonalDeg !== 1) throw ValueError(`seasonal_deg must be 0 or 1; got ${sdegIn}`);
      const methodIn = String(payload.seasonal_method ?? 'stl').trim().toLowerCase();
      if (methodIn !== 'stl' && methodIn !== 'str') throw ValueError(`seasonal_method must be 'stl' or 'str'; got ${payload.seasonal_method}`);
      if (methodIn === 'str') strLib();             // fail early with a clear message
      const stl = Object.freeze({ seasonal_deg: seasonalDeg, extend: payload.stl_extend === true || payload.stl_extend === 'true',
        method: methodIn, strWorkers: opts.strWorkers });
      const metric = detectMetric(valueCol, influencedCol);
      if (metric === 'alpha' && !(lambdaCol && infLambdaCol)) {
        throw ValueError("Alpha requires 'Lambda column' and 'Influenced Lambda column' (Lambda-weighted daily average).");
      }
      const required = [dateCol, valueCol, influencedCol, dcpCol, 'Departure Time', 'DyPr Start', 'DyPr End'];
      if (metric === 'alpha') required.push(lambdaCol, infLambdaCol);
      const present = new Set();
      for (const r of rowsIn) for (const k in r) present.add(k);
      const missing = required.filter(c => !present.has(c));
      if (missing.length) throw ValueError(`Missing required input columns: [${missing.map(c => `'${c}'`).join(', ')}]`);

      const sample = [];
      for (const r of rowsIn) { const v = r[dateCol]; if (v !== null && v !== undefined) sample.push(String(v)); if (sample.length >= 500) break; }
      const { dayfirst } = inferDayFirst(sample, true);
      const today = opts.today != null ? parseDay(opts.today, false) : todayLocalDay();

      const data = [];
      let parsed = 0;
      for (const r of rowsIn) {
        if (tick && (++parsed & 1023) === 0) await pause(tick);
        const day = parseDay(r[dateCol], dayfirst);
        const dcp = toNum(r[dcpCol]);
        if (day === null || Number.isNaN(dcp)) continue;
        const v = toNum(r[valueCol]), i = toNum(r[influencedCol]);
        if (Number.isNaN(v) && Number.isNaN(i)) continue;
        const dep = r['Departure Time'];
        const depKey = dep === null || dep === undefined || (typeof dep === 'number' && Number.isNaN(dep)) ? null : `${typeof dep}:${dep}`;
        const windowEnd = day - toNum(r['DyPr End']);
        data.push({
          day, dcp, v, i, dep, depKey,
          lam: metric === 'alpha' ? toNum(r[lambdaCol]) : NaN,
          ilam: metric === 'alpha' ? toNum(r[infLambdaCol]) : NaN,
          isForecast: !(today > windowEnd),
        });
      }
      if (!data.length) throw ValueError('No usable rows remain after parsing input data');
      await pause(tick);

      const depLabel = new Map(), depOrder = [], span = new Map();
      for (const r of data) {
        if (r.depKey === null) continue;
        if (!depLabel.has(r.depKey)) { depLabel.set(r.depKey, String(r.dep)); depOrder.push(r.depKey); }
        if (!r.isForecast) {
          const s = span.get(r.depKey);
          if (!s) span.set(r.depKey, { min: r.day, max: r.day });
          else { if (r.day < s.min) s.min = r.day; if (r.day > s.max) s.max = r.day; }
        }
      }
      const spanOf = (k) => (span.has(k) ? span.get(k).max - span.get(k).min : 0);
      const runs = depOrder.slice().sort((a, b) => -spanOf(a) - -spanOf(b));
      if (depOrder.length > 1 && metric !== null) runs.unshift('ALL');

      const byDcp = new Map();
      for (const r of data) { if (!byDcp.has(r.dcp)) byDcp.set(r.dcp, []); byDcp.get(r.dcp).push(r); }

      const ctx = { metric, dampFactor, bypass, stl, donorCandidates: new Map(), holt: {}, tick };
      const results = {};
      const total = runs.length * maxDcp;
      let done = 0;
      for (const dk of runs) {
        const label = dk === 'ALL' ? 'ALL' : depLabel.get(dk);
        for (let dcp = 1; dcp <= maxDcp; dcp++) {
          const key = `dcp${dcp}_${label}`;
          try {
            const all = byDcp.get(dcp) || [];
            const rows = dk === 'ALL' ? all : all.filter(r => r.depKey === dk);
            results[key] = await runSeries(rows, ctx, dcp, key, dk);
          } catch (e) {
            results[key] = { error: `${(e && e.name && e.name !== 'Error') ? e.name : 'Exception'}: ${e && e.message ? e.message : e}` };
          }
          done++;
          onProgress({ done, total, key });
          await pause(tick);
        }
      }
      return clean({
        by_dcp: results,
        metric,
        backend_version: `${BACKEND_VERSION} (local JS ${ENGINE_VERSION})`,
        engine: `local-js ${ENGINE_VERSION}`,
        trend_models: ctx.holt,
        stl_settings: { seasonal_deg: stl.seasonal_deg, extend: stl.extend, method: stl.method, jumps: STL_JUMPS },
        generated_at: new Date().toISOString().slice(0, 19) + 'Z',
      });
    }

    return {
      runStlYoy,
      ENGINE_VERSION,
      BACKEND_VERSION,
      _test: { STL, estimateRegimeShift, applyRegimeShift, regimeWindows, holtFitPredict, etsModel, nelderMead, clipForFit, boundedGrid, dampenTrend, tauProposal, npSum, isoWeekOf, civilToDays, fmtDay },
    };
  }

  // ─── Local engine runner ────────────────────────────────────────────────────
  // The PROS page's Content-Security-Policy has no blob: in script-src and no
  // worker-src, so the browser refuses a Web Worker created by a userscript.
  // The engine therefore runs on the page itself, in short slices (~25 ms)
  // with a pause after each one, so the page keeps responding while it works.
  // A worker is only used on a page that allows one. Nothing leaves the browser.
  const RM_WORKER_BLOCKED_KEY = 'rmai.localEngine.workerBlocked';
  const RM_WORKER_RECHECK_MS = 30 * 24 * 3600 * 1000;   // re-test a refusal after 30 days
  let rmEngineWorkerUrl = null;
  let rmWorkerCheck = null;

  function rmEngineWorkerSource() {
    return [
      "'use strict';",
      'const rmLocalStlEngine = ' + rmLocalStlEngine.toString() + ';',
      'const E = rmLocalStlEngine();',
      'self.onmessage = async (ev) => {',
      '  const { id, payload } = ev.data || {};',
      '  try {',
      "    const result = await E.runStlYoy(payload, { onProgress: (p) => self.postMessage({ id, type: 'progress', done: p.done, total: p.total }) });",
      "    self.postMessage({ id, type: 'result', result });",
      '  } catch (e) {',
      "    self.postMessage({ id, type: 'error', error: { name: e && e.name, message: String((e && e.message) || e) } });",
      '  }',
      '};',
      "self.postMessage({ type: 'ready' });",
    ].join('\n');
  }

  // Resolves true when this page lets a blob: worker start. Tested once per page
  // load with a one-line worker and shared by both jobs; a refusal is remembered
  // (localStorage) so the browser does not log the same CSP error on every run.
  function rmWorkersAllowed() {
    if (rmWorkerCheck) return rmWorkerCheck;
    rmWorkerCheck = new Promise((resolve) => {
      try {
        const saved = JSON.parse(localStorage.getItem(RM_WORKER_BLOCKED_KEY) || 'null');
        if (saved && Date.now() - saved.at < RM_WORKER_RECHECK_MS) { resolve(false); return; }
      } catch (_) { /* unreadable storage: just test */ }
      if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || !URL.createObjectURL) { resolve(false); return; }
      let probe = null, url = null, settled = false, timer = null;
      const done = (ok, why) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        document.removeEventListener('securitypolicyviolation', onViolation);
        if (probe) { try { probe.terminate(); } catch (_) {} }
        if (url) { try { URL.revokeObjectURL(url); } catch (_) {} }
        if (!ok) {
          // A timeout is not remembered (slow machine); a refusal is.
          if (why !== 'timeout') { try { localStorage.setItem(RM_WORKER_BLOCKED_KEY, JSON.stringify({ at: Date.now(), why })); } catch (_) {} }
          console.info(`[RM AI] Web Workers are not allowed on this page (${why}); the analysis runs in this tab in short slices.`);
        }
        resolve(ok);
      };
      const onViolation = (e) => {
        const uri = String((e && e.blockedURI) || ''), dir = String((e && (e.effectiveDirective || e.violatedDirective)) || '');
        if (uri.startsWith('blob') && (!dir || /worker|child|script/.test(dir))) done(false, 'blocked by the page security policy');
      };
      document.addEventListener('securitypolicyviolation', onViolation);
      timer = setTimeout(() => done(false, 'timeout'), 4000);
      try {
        url = URL.createObjectURL(new Blob(['postMessage(1);'], { type: 'text/javascript' }));
        probe = new Worker(url);
        probe.onmessage = () => done(true);
        probe.onerror = (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); done(false, 'blocked by the page security policy'); };
      } catch (e) {
        done(false, (e && e.name) || 'blocked');
      }
    });
    return rmWorkerCheck;
  }

  // Gives control back to the browser between slices. A MessageChannel message
  // is used instead of setTimeout: timers in a background tab are throttled to
  // one per second or less, which would stall a run while the tab is hidden.
  // The channel is created on first use, not when the file loads.
  let rmYieldChannel = null;
  const rmYieldWaiting = [];
  function rmYield() {
    if (typeof MessageChannel === 'undefined') return new Promise((r) => setTimeout(r, 0));
    if (!rmYieldChannel) {
      rmYieldChannel = new MessageChannel();
      rmYieldChannel.port1.onmessage = () => { const r = rmYieldWaiting.shift(); if (r) r(); };
    }
    return new Promise((r) => { rmYieldWaiting.push(r); rmYieldChannel.port2.postMessage(0); });
  }

  // strWorkers: Web Workers stR.js may start for its cross-validation (0 = none; undefined = its own choice)
  function rmRunOnMainThread(payload, onProgress, strWorkers = 0) {
    const engine = rmLocalStlEngine();
    return engine.runStlYoy(payload, { onProgress, yieldFn: rmYield, sliceMs: 25, strWorkers });
  }

  // Rejects with err.rmWorkerStart = true if the worker never started (caller
  // then falls back to the main thread); other errors come from the engine.
  function rmRunInWorker(payload, onProgress) {
    return new Promise((resolve, reject) => {
      let worker = null, ready = false, done = false, readyTimer = null;
      const finish = (fn, v) => {
        if (done) return;
        done = true;
        clearTimeout(readyTimer);
        if (worker) { try { worker.terminate(); } catch (_) {} }
        fn(v);
      };
      const startFailed = (why) => { const e = new Error(`Web Worker did not start (${why})`); e.rmWorkerStart = true; finish(reject, e); };
      try {
        if (!rmEngineWorkerUrl) rmEngineWorkerUrl = URL.createObjectURL(new Blob([rmEngineWorkerSource()], { type: 'text/javascript' }));
        worker = new Worker(rmEngineWorkerUrl);
      } catch (e) {
        startFailed((e && e.message) || 'blocked');
        return;
      }
      readyTimer = setTimeout(() => { if (!ready) startFailed('no response'); }, 8000);
      worker.onmessage = (ev) => {
        const m = ev.data || {};
        if (m.type === 'ready') { ready = true; clearTimeout(readyTimer); worker.postMessage({ id: 1, payload }); return; }
        if (m.type === 'progress') { if (onProgress) onProgress(m); return; }
        if (m.type === 'result') { finish(resolve, m.result); return; }
        if (m.type === 'error') {
          const err = new Error((m.error && m.error.message) || 'Local engine failed');
          err.name = (m.error && m.error.name) || 'Error';
          finish(reject, err);
        }
      };
      worker.onerror = (ev) => {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (!ready) startFailed((ev && ev.message) || 'worker error');
        else finish(reject, new Error(`Local engine crashed: ${(ev && ev.message) || 'unknown error'}`));
      };
    });
  }

  async function runLocalJob(payload, { onProgress } = {}) {
    // STR: stR.js lives on the page, not inside the engine worker → main thread; stR.js may use its own
    // workers for the CV folds where the page allows them.
    if (String(payload && payload.seasonal_method).toLowerCase() === 'str') {
      return rmRunOnMainThread(payload, onProgress, (await rmWorkersAllowed()) ? undefined : 0);
    }
    if (await rmWorkersAllowed()) {
      try {
        return await rmRunInWorker(payload, onProgress);
      } catch (e) {
        if (!(e && e.rmWorkerStart)) throw e;
        console.info(`[RM AI] ${e.message}; running the analysis in this tab instead.`);
      }
    }
    return rmRunOnMainThread(payload, onProgress);
  }

  return Object.freeze({
    VERSION: rmLocalStlEngine().ENGINE_VERSION,
    BACKEND_VERSION: rmLocalStlEngine().BACKEND_VERSION,
    create: rmLocalStlEngine,      // engine instance: { runStlYoy, ENGINE_VERSION, BACKEND_VERSION, _test }
    runLocalJob,                   // (payload, { onProgress }) -> Promise<result>
  });
})();
if (typeof module === 'object' && module && module.exports) module.exports = RMLocalEngine;
else if (typeof globalThis !== 'undefined') globalThis.RMLocalEngine = RMLocalEngine;
