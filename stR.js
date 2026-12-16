/*
 * stR.js - browser JavaScript port of the R package stR
 * (Seasonal-Trend decomposition using Regression).
 *
 * Original R package: Alexander Dokumentov and Rob J Hyndman,
 * https://github.com/robjhyndman/stR (GPL-3). This port is released under GPL-3.
 * Method: Dokumentov & Hyndman (2022), INFORMS Journal on Data Science 1(1), 50-62.
 *
 * Ported from the R sources (STR.R, RSTR.R, mstsWrapper.R, heuristicSTR.R, components.R,
 * seasadj.R, plot.str.R, plotBeta.R). No dependencies.
 * Browser: <script src="stR.js"></script> exposes window.stR. Node: require("./stR.js").
 *
 * API (R names; R's named arguments go in an options object):
 *   stR.STRmodel(data, predictors, {lambdas, confidence})
 *   stR.RSTRmodel(data, predictors, {lambdas, confidence, nMCIter, seed})
 *   stR.STR(data, predictors, {confidence, robust, lambdas, pattern, nFold, reltol, gapCV, nMCIter, trace})
 *   stR.AutoSTR(data, periods, {robust, gapCV, lambdas, reltol, confidence, nsKnots, trace, times, start, frequency})
 *   await stR.AutoSTRAsync(...), await stR.STRAsync(...): same results; the CV folds run in parallel in
 *     Web Workers ({workers: n}, default one per fold up to the CPU count) and the page stays responsive.
 *   stR.heuristicSTR(data, predictors, {...})
 *   stR.components(fit), stR.seasadj(fit, ["Trend", "Random"]),
 *   stR.plotSVG(fit, element, {xTime, dataPanels, predictorPanels, randomPanels, forecastPanels, ...}),
 *   stR.plotBetaSVG(fit, element, {predictorN, dim, xTime})
 *
 * A predictor is an object with the same fields as in R:
 *   { name, data, times, seasons, timeKnots,
 *     seasonalStructure: { segments: [[a,b],...], sKnots: [k1, [k2,k3], ...] },
 *     lambdas: [lambda_tt, lambda_ss, lambda_st] }
 * (seasons / timeKnots / seasonalStructure = null for a static covariate.)
 * NaN or null in data = missing; forecasting = extend the series with NaN.
 * Result fields follow R with "." replaced by "_" (optim.CV.MSE -> optim_CV_MSE).
 */
(function (root, factory) {
  const api = factory(factory);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.stR = api;
})(typeof self !== "undefined" ? self : this, function (factorySelf) {
  "use strict";
  const FACTORY_SRC = typeof factorySelf === "function" ? factorySelf.toString() : null;

  // ------------------------------------------------------------------ utils
  const isNum = (v) => v !== null && v !== undefined && !Number.isNaN(v);
  const toF64 = (a) => Float64Array.from(a, (v) => (v === null || v === undefined ? NaN : +v));
  const knotsOf = (ss) => ss.sKnots.map((k) => (Array.isArray(k) ? k.map(Number) : [Number(k)]));
  const segsOf = (ss) => ss.segments.map((s) => s.map(Number));
  const isStatic = (p) => p.timeKnots == null && p.seasons == null && p.seasonalStructure == null;
  const nSKnots = (p) => (p.seasonalStructure == null ? 1 : p.seasonalStructure.sKnots.length);
  const maxBelow = (arr, v) => { let m = -Infinity; for (const x of arr) if (x < v && x > m) m = x; return m; };
  const minAbove = (arr, v) => { let m = Infinity; for (const x of arr) if (x > v && x < m) m = x; return m; };

  // ------------------------------------------- seasonal-structure helpers
  function sTerritory(ss) {
    const sKnots = knotsOf(ss);
    const flat = sKnots.flat();
    const segs = segsOf(ss);
    const lefts = segs.map((s) => Math.min(...s));
    const rights = segs.map((s) => Math.max(...s));
    return sKnots.map((k) => {
      let l = 0, r = 0;
      for (const kk of k) {
        if (!lefts.includes(kk)) l += kk - maxBelow(flat, kk);
        if (!rights.includes(kk)) r += minAbove(flat, kk) - kk;
      }
      return (l + r) / 2;
    });
  }
  const sWeights = (ss, norm = 2) => sTerritory(ss).map((v) => Math.pow(v, 1 / norm));
  function tWeights(tk, norm = 2) {
    const n = tk.length, out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = i > 0 ? tk[i] - tk[i - 1] : 0, b = i < n - 1 ? tk[i + 1] - tk[i] : 0;
      out[i] = Math.pow((a + b) / 2, 1 / norm);
    }
    return out;
  }
  function lrKnots(ss) {
    const sKnots = knotsOf(ss), flat = sKnots.flat(), segs = segsOf(ss);
    const lefts = segs.map((s) => Math.min(...s)), rights = segs.map((s) => Math.max(...s));
    return {
      lK: sKnots.map((k) => k.map((kk) => (lefts.includes(kk) ? NaN : maxBelow(flat, kk)))),
      rK: sKnots.map((k) => k.map((kk) => (rights.includes(kk) ? NaN : minAbove(flat, kk)))),
    };
  }
  function knotToIndex(v, sKnots) {
    for (let i = 0; i < sKnots.length; i++) if (sKnots[i].includes(v)) return i;
    throw new Error("value " + v + " is not a seasonal knot");
  }

  // Interpolation of each value between neighbouring knots: returns per value [[knotIndex, weight], ...]
  function influence(values, sKnots) {
    const pairs = [];
    sKnots.forEach((k, i) => k.forEach((v) => pairs.push([v, i])));
    pairs.sort((a, b) => a[0] - b[0]);
    const fs = pairs.map((p) => p[0]), fi = pairs.map((p) => p[1]);
    return Array.from(values, (s) => {
      let lo = 0, hi = fs.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (fs[m] < s) lo = m + 1; else hi = m; }
      if (lo < fs.length && fs[lo] === s) return [[fi[lo], 1]];
      if (lo === 0 || lo === fs.length) throw new Error("value " + s + " is outside the knots");
      const sl = fs[lo - 1], sr = fs[lo], d = sr - sl;
      return [[fi[lo - 1], (sr - s) / d], [fi[lo], (s - sl) / d]];
    });
  }

  function checkPredictor(p, L) {
    const nm = '"' + (p.name || "") + '"';
    if (p.data.length !== L) throw new Error("Predictor " + nm + ": data must have the same length as the series");
    if (p.times.length !== L) throw new Error("Predictor " + nm + ": times must have the same length as the series");
    if (isStatic(p)) return;
    const flat = knotsOf(p.seasonalStructure).flat();
    if (new Set(flat).size !== flat.length) throw new Error("Predictor " + nm + ": points in sKnots should be mentioned once");
    if (!segsOf(p.seasonalStructure).flat().every((v) => flat.includes(v)))
      throw new Error("Predictor " + nm + ": points in segments should be mentioned in sKnots");
    if (p.seasons.length !== L) throw new Error("Predictor " + nm + ": seasons must have the same length as times");
    const tk = p.timeKnots, mn = (a) => { let m = Infinity; for (const v of a) if (+v < m) m = +v; return m; }, mx = (a) => { let m = -Infinity; for (const v of a) if (+v > m) m = +v; return m; };
    if (mn(p.times) < mn(tk)) throw new Error("Predictor " + nm + ": the first time knot should be before the first observation time");
    if (mx(p.times) > mx(tk)) throw new Error("Predictor " + nm + ": the last time knot should be beyond the last observation time");
  }

  // ----------------------------------------------------- row construction
  // A "row" is a sparse vector over the global (reduced) coefficient vector: {idx:Int32Array, val:Float64Array}.
  // Full seasonal coordinates (t, s) are mapped to reduced coordinates by the seasonal transformer:
  // the last seasonal knot equals minus the territory-weighted sum of the others.
  function makeMapper(p, offset) {
    if (isStatic(p)) return { ncoef: 1, add: (acc, t, s, v) => acc.set(offset, (acc.get(offset) || 0) + v) };
    const nS = nSKnots(p), nT = p.timeKnots.length;
    if (nS === 1) return { ncoef: nT, add: (acc, t, s, v) => { const c = offset + t; acc.set(c, (acc.get(c) || 0) + v); } };
    const w = sTerritory(p.seasonalStructure), last = w[nS - 1];
    const red = nS - 1;
    return {
      ncoef: nT * red,
      add: (acc, t, s, v) => {
        if (s < red) { const c = offset + t * red + s; acc.set(c, (acc.get(c) || 0) + v); }
        else for (let q = 0; q < red; q++) { const c = offset + t * red + q; acc.set(c, (acc.get(c) || 0) - (v * w[q]) / last); }
      },
    };
  }
  function accToRow(acc) {
    const keys = Array.from(acc.keys()).sort((a, b) => a - b);
    return { idx: Int32Array.from(keys), val: Float64Array.from(keys, (k) => acc.get(k)) };
  }

  // Constructor rows (one per observation) of a predictor
  function constructorRows(p, mapper, L) {
    const data = toF64(p.data);
    const rows = [];
    if (isStatic(p)) { for (let i = 0; i < L; i++) { const m = new Map(); mapper.add(m, 0, 0, data[i]); rows.push(m); } return rows; }
    const sK = knotsOf(p.seasonalStructure);
    const ms = influence(p.seasons, sK), mt = influence(p.times, Array.from(p.timeKnots, (t) => [Number(t)]));
    for (let i = 0; i < L; i++) {
      const m = new Map();
      for (const [t, wt] of mt[i]) for (const [s, ws] of ms[i]) mapper.add(m, t, s, data[i] * wt * ws);
      rows.push(m);
    }
    return rows;
  }

  function d2coefs(k0, k1, k2, w) {
    const d1 = k1 - k0, d2 = k2 - k1, d = d1 + d2;
    return [2 * w / (d1 * d), -2 * w / (d1 * d2), 2 * w / (d2 * d)];
  }
  function cycle2Derivatives(ss, norm = 2) {
    const sKnots = knotsOf(ss), { lK, rK } = lrKnots(ss);
    const nl = lK.map((k) => k.filter((v) => !Number.isNaN(v)).length);
    const nr = rK.map((k) => k.filter((v) => !Number.isNaN(v)).length);
    const rows = [];
    for (let i = 0; i < sKnots.length; i++)
      lK[i].forEach((lk, jp) => {
        if (Number.isNaN(lk)) return;
        rK[i].forEach((rk, jn) => {
          if (Number.isNaN(rk)) return;
          const d1 = Math.abs(sKnots[i][jp] - lk), d2 = Math.abs(rk - sKnots[i][jn]), d = d1 + d2;
          const w = Math.pow((d1 / nr[i] + d2 / nl[i]) / 2, 1 / norm);
          rows.push([[knotToIndex(lk, sKnots), (2 * w) / (d1 * d)], [i, (-2 * w) / (d1 * d2)], [knotToIndex(rk, sKnots), (2 * w) / (d2 * d)]]);
        });
      });
    return rows;
  }
  // Regulariser rows of one kind (0 = time-time, 1 = season-season, 2 = season-time)
  function regulariserRows(p, kind, mapper, norm = 2) {
    const tk = p.timeKnots.map(Number), nT = tk.length, ss = p.seasonalStructure, nS = nSKnots(p);
    const rows = [];
    if (kind === 0) {
      const tw = tWeights(tk, norm), sw = sWeights(ss, norm);
      for (let s = 0; s < nS; s++)
        for (let i = 1; i < nT - 1; i++) {
          const c = d2coefs(tk[i - 1], tk[i], tk[i + 1], tw[i]), m = new Map();
          for (let q = 0; q < 3; q++) mapper.add(m, i - 1 + q, s, sw[s] * c[q]);
          rows.push(m);
        }
    } else if (kind === 1) {
      const tw = tWeights(tk, norm), c2 = cycle2Derivatives(ss, norm);
      for (let t = 0; t < nT; t++)
        for (const r of c2) { const m = new Map(); for (const [s, v] of r) mapper.add(m, t, s, tw[t] * v); rows.push(m); }
    } else {
      const sKnots = knotsOf(ss), { rK } = lrKnots(ss);
      for (let s = 0; s < nS; s++)
        rK[s].forEach((rk, j) => {
          if (Number.isNaN(rk)) return;
          const rki = knotToIndex(rk, sKnots), sDist = Math.abs(rk - sKnots[s][j]);
          for (let t = 0; t < nT - 1; t++) {
            const c = Math.pow(Math.abs(tk[t + 1] - tk[t]) * sDist, 1 / norm - 1), m = new Map();
            mapper.add(m, t, s, c); mapper.add(m, t, rki, -c); mapper.add(m, t + 1, s, -c); mapper.add(m, t + 1, rki, c);
            rows.push(m);
          }
        });
    }
    return rows.map(accToRow);
  }

  // ------------------------------------- sparse symmetric pattern + solver
  function rcmOrder(n, adj) {
    const deg = adj.map((a) => a.length), visited = new Uint8Array(n), order = [];
    const bfs = (start) => {
      const level = new Int32Array(n).fill(-1), q = [start]; level[start] = 0;
      for (let h = 0; h < q.length; h++) for (const v of adj[q[h]]) if (level[v] < 0 && !visited[v]) { level[v] = level[q[h]] + 1; q.push(v); }
      return { q, level };
    };
    while (order.length < n) {
      let start = -1;
      for (let i = 0; i < n; i++) if (!visited[i] && (start < 0 || deg[i] < deg[start])) start = i;
      let ecc = -1;
      for (let it = 0; it < 8; it++) {             // pseudo-peripheral node
        const { q, level } = bfs(start), e = level[q[q.length - 1]];
        if (e <= ecc) break;
        ecc = e;
        let best = q[q.length - 1];
        for (const v of q) if (level[v] === e && deg[v] < deg[best]) best = v;
        start = best;
      }
      const q = [start]; visited[start] = 1;
      for (let h = 0; h < q.length; h++) {
        const nb = Array.from(adj[q[h]]).filter((v) => !visited[v]).sort((a, b) => deg[a] - deg[b]);
        for (const v of nb) { visited[v] = 1; q.push(v); }
      }
      for (const v of q) order.push(v);
    }
    return order.reverse();
  }

  // WebAssembly SIMD kernel for the Cholesky's inner dot products (about 5x the speed of plain JS):
  // tile(r0..r3, c0, c1, kb, ke, out) writes the 4x2 dot products sum_k L[ra+k] L[cb+k] over byte range
  // [kb, ke) (k in pairs) to out. Hand-assembled by tests/build_wasm_kernel.py (389 bytes). If the browser
  // has no WebAssembly SIMD, the plain JavaScript kernel is used.
  const TILE_WASM = "AGFzbQEAAAABDQFgCX9/f39/f39/fwACDAEDZW52A21lbQIAAQMCAQAHCAEEdGlsZQAACs8CAcwCAQ57AkADQCAGIAdODQEgACAGav0AAwAhCSABIAZq/QADACEKIAIgBmr9AAMAIQsgAyAGav0AAwAhDCAEIAZq/QADACENIAUgBmr9AAMAIQ4gDyAJIA398gH98AEhDyAQIAkgDv3yAf3wASEQIBEgCiAN/fIB/fABIREgEiAKIA798gH98AEhEiATIAsgDf3yAf3wASETIBQgCyAO/fIB/fABIRQgFSAMIA398gH98AEhFSAWIAwgDv3yAf3wASEWIAZBEGohBgwACwsgCCAP/SEAIA/9IQGgOQMAIAggEP0hACAQ/SEBoDkDCCAIIBH9IQAgEf0hAaA5AxAgCCAS/SEAIBL9IQGgOQMYIAggE/0hACAT/SEBoDkDICAIIBT9IQAgFP0hAaA5AyggCCAV/SEAIBX9IQGgOQMwIAggFv0hACAW/SEBoDkDOAs=";
  let tileModule;
  function getTileModule() {
    if (tileModule !== undefined) return tileModule;
    tileModule = null;
    try {
      if (typeof WebAssembly === "object" && typeof atob === "function") {
        const bytes = Uint8Array.from(atob(TILE_WASM), (ch) => ch.charCodeAt(0));
        if (WebAssembly.validate(bytes)) tileModule = new WebAssembly.Module(bytes);
      }
    } catch (e) { tileModule = null; }
    return tileModule;
  }

  // Normal-equation matrices share one sparsity pattern; envelope (skyline) Cholesky after RCM ordering.
  class SymSystem {
    constructor(n, rows) {
      this.n = n;
      const key = new Map(), adjSets = Array.from({ length: n }, () => new Set());
      this.rowPos = rows.map((r) => {
        const k = r.idx.length, pos = new Int32Array((k * (k + 1)) / 2);
        let c = 0;
        for (let a = 0; a < k; a++)
          for (let b = 0; b <= a; b++) {
            const i = r.idx[a], j = r.idx[b], kk = i * n + j;
            let p = key.get(kk);
            if (p === undefined) { p = key.size; key.set(kk, p); if (i !== j) { adjSets[i].add(j); adjSets[j].add(i); } }
            pos[c++] = p;
          }
        return pos;
      });
      for (let i = 0; i < n; i++) { const kk = i * n + i; if (!key.has(kk)) key.set(kk, key.size); }
      this.nnz = key.size;
      const pi = new Int32Array(this.nnz), pj = new Int32Array(this.nnz);
      for (const [kk, p] of key) { pi[p] = Math.floor(kk / n); pj[p] = kk - pi[p] * n; }
      const perm = rcmOrder(n, adjSets.map((s) => Int32Array.from(s)));  // new -> old
      const iperm = new Int32Array(n); perm.forEach((o, nw) => (iperm[o] = nw));
      const fst = Int32Array.from({ length: n }, (_, i) => i);
      for (let p = 0; p < this.nnz; p++) {
        let a = iperm[pi[p]], b = iperm[pj[p]];
        if (a < b) [a, b] = [b, a];
        if (b < fst[a]) fst[a] = b;
      }
      // Rows are factorised 4 at a time: rows of one block share a start column, rounded down to a
      // multiple of 4 (the few extra stored entries are zeros), so 4x4 tiles need no bounds checks.
      for (let i0 = 0; i0 < n; i0 += 4) {
        let m = i0;
        for (let i = i0; i < Math.min(i0 + 4, n); i++) if (fst[i] < m) m = fst[i];
        m -= m % 4;
        for (let i = i0; i < Math.min(i0 + 4, n); i++) fst[i] = m;
      }
      const rs = new Int32Array(n + 1);
      for (let i = 0; i < n; i++) rs[i + 1] = rs[i] + (i - fst[i] + 1);
      this.envPos = new Int32Array(this.nnz);
      for (let p = 0; p < this.nnz; p++) {
        let a = iperm[pi[p]], b = iperm[pj[p]];
        if (a < b) [a, b] = [b, a];
        this.envPos[p] = rs[a] + (b - fst[a]);
      }
      Object.assign(this, { pi, pj, perm, iperm, fst, rs });
      this.L = null; this.tile = null; this.rowOff = new Int32Array(4); this.dsc = new Float64Array(16);
      const mod = n >= 64 ? getTileModule() : null;              // the factor lives in WebAssembly memory
      if (mod) {
        try {
          const bytes = rs[n] * 8 + 128, mem = new WebAssembly.Memory({ initial: Math.ceil(bytes / 65536) });
          this.tile = new WebAssembly.Instance(mod, { env: { mem } }).exports.tile;
          this.L = new Float64Array(mem.buffer, 0, rs[n]);
          this.tileOutByte = rs[n] * 8;
          this.tileOut = new Float64Array(mem.buffer, this.tileOutByte, 16);
        } catch (e) { this.tile = null; this.L = null; }
      }
      if (!this.L) this.L = new Float64Array(rs[n]);
    }
    accumulate(vals, rows, rowIds, weights) {
      for (let t = 0; t < rowIds.length; t++) {
        const id = rowIds[t], r = rows[id], pos = this.rowPos[id], w = weights ? weights[t] : 1, k = r.idx.length;
        if (w === 0) continue;
        let c = 0;
        for (let a = 0; a < k; a++) { const va = r.val[a] * w; for (let b = 0; b <= a; b++) vals[pos[c++]] += va * r.val[b]; }
      }
    }
    // Envelope Cholesky, row-oriented, with 4x4 register tiles: each pass over k serves 16 dot products.
    factor(vals) {
      const { n, fst, rs, L, envPos, tile } = this;
      L.fill(0);
      for (let p = 0; p < this.nnz; p++) L[envPos[p]] += vals[p];
      for (let i0 = 0; i0 < n; i0 += 4) {
        const m = Math.min(4, n - i0), st = fst[i0];
        if (m === 4) {
          const r0 = rs[i0] - st, r1 = rs[i0 + 1] - st, r2 = rs[i0 + 2] - st, r3 = rs[i0 + 3] - st;
          for (let j0 = st; j0 < i0; j0 += 4) {
            const sj = fst[j0], ks = st > sj ? st : sj;
            const c0 = rs[j0] - sj, c1 = rs[j0 + 1] - sj, c2 = rs[j0 + 2] - sj, c3 = rs[j0 + 3] - sj;
            let s00 = 0, s01 = 0, s02 = 0, s03 = 0, s10 = 0, s11 = 0, s12 = 0, s13 = 0;
            let s20 = 0, s21 = 0, s22 = 0, s23 = 0, s30 = 0, s31 = 0, s32 = 0, s33 = 0;
            let k = ks;
            if (tile && j0 - ks >= 8) {                          // pairs of k in WebAssembly
              const ke = ks + ((j0 - ks) & ~1), ob = this.tileOutByte, o = this.tileOut;
              tile(r0 * 8, r1 * 8, r2 * 8, r3 * 8, c0 * 8, c1 * 8, ks * 8, ke * 8, ob);
              tile(r0 * 8, r1 * 8, r2 * 8, r3 * 8, c2 * 8, c3 * 8, ks * 8, ke * 8, ob + 64);
              s00 = o[0]; s01 = o[1]; s10 = o[2]; s11 = o[3]; s20 = o[4]; s21 = o[5]; s30 = o[6]; s31 = o[7];
              s02 = o[8]; s03 = o[9]; s12 = o[10]; s13 = o[11]; s22 = o[12]; s23 = o[13]; s32 = o[14]; s33 = o[15];
              k = ke;
            }
            for (; k < j0; k++) {
              const x0 = L[r0 + k], x1 = L[r1 + k], x2 = L[r2 + k], x3 = L[r3 + k];
              const y0 = L[c0 + k], y1 = L[c1 + k], y2 = L[c2 + k], y3 = L[c3 + k];
              s00 += x0 * y0; s01 += x0 * y1; s02 += x0 * y2; s03 += x0 * y3;
              s10 += x1 * y0; s11 += x1 * y1; s12 += x1 * y2; s13 += x1 * y3;
              s20 += x2 * y0; s21 += x2 * y1; s22 += x2 * y2; s23 += x2 * y3;
              s30 += x3 * y0; s31 += x3 * y1; s32 += x3 * y2; s33 += x3 * y3;
            }
            // finish the tile column by column (the k in [j0, j) terms lie inside the tile)
            const d0 = L[c0 + j0], d1 = L[c1 + j0 + 1], d2 = L[c2 + j0 + 2], d3 = L[c3 + j0 + 3];
            const e10 = L[c1 + j0], e20 = L[c2 + j0], e21 = L[c2 + j0 + 1], e30 = L[c3 + j0], e31 = L[c3 + j0 + 1], e32 = L[c3 + j0 + 2];
            {
              const l0 = (L[r0 + j0] - s00) / d0;
              const l1 = (L[r0 + j0 + 1] - s01 - l0 * e10) / d1;
              const l2 = (L[r0 + j0 + 2] - s02 - l0 * e20 - l1 * e21) / d2;
              const l3 = (L[r0 + j0 + 3] - s03 - l0 * e30 - l1 * e31 - l2 * e32) / d3;
              L[r0 + j0] = l0; L[r0 + j0 + 1] = l1; L[r0 + j0 + 2] = l2; L[r0 + j0 + 3] = l3;
            }
            {
              const l0 = (L[r1 + j0] - s10) / d0;
              const l1 = (L[r1 + j0 + 1] - s11 - l0 * e10) / d1;
              const l2 = (L[r1 + j0 + 2] - s12 - l0 * e20 - l1 * e21) / d2;
              const l3 = (L[r1 + j0 + 3] - s13 - l0 * e30 - l1 * e31 - l2 * e32) / d3;
              L[r1 + j0] = l0; L[r1 + j0 + 1] = l1; L[r1 + j0 + 2] = l2; L[r1 + j0 + 3] = l3;
            }
            {
              const l0 = (L[r2 + j0] - s20) / d0;
              const l1 = (L[r2 + j0 + 1] - s21 - l0 * e10) / d1;
              const l2 = (L[r2 + j0 + 2] - s22 - l0 * e20 - l1 * e21) / d2;
              const l3 = (L[r2 + j0 + 3] - s23 - l0 * e30 - l1 * e31 - l2 * e32) / d3;
              L[r2 + j0] = l0; L[r2 + j0 + 1] = l1; L[r2 + j0 + 2] = l2; L[r2 + j0 + 3] = l3;
            }
            {
              const l0 = (L[r3 + j0] - s30) / d0;
              const l1 = (L[r3 + j0 + 1] - s31 - l0 * e10) / d1;
              const l2 = (L[r3 + j0 + 2] - s32 - l0 * e20 - l1 * e21) / d2;
              const l3 = (L[r3 + j0 + 3] - s33 - l0 * e30 - l1 * e31 - l2 * e32) / d3;
              L[r3 + j0] = l0; L[r3 + j0 + 1] = l1; L[r3 + j0 + 2] = l2; L[r3 + j0 + 3] = l3;
            }
          }
        }
        // the diagonal 4x4 block: dot products over k < i0 as one tile, then the in-block terms
        if (m === 4) {
          const rr = this.rowOff, S = this.dsc;
          for (let a = 0; a < 4; a++) rr[a] = rs[i0 + a] - st;
          S.fill(0);
          let k = st;
          if (tile && i0 - st >= 8) {
            const ke = st + ((i0 - st) & ~1), ob = this.tileOutByte, o = this.tileOut;
            tile(rr[0] * 8, rr[1] * 8, rr[2] * 8, rr[3] * 8, rr[0] * 8, rr[1] * 8, st * 8, ke * 8, ob);
            tile(rr[0] * 8, rr[1] * 8, rr[2] * 8, rr[3] * 8, rr[2] * 8, rr[3] * 8, st * 8, ke * 8, ob + 64);
            for (let a = 0; a < 4; a++) { S[a * 4] = o[a * 2]; S[a * 4 + 1] = o[a * 2 + 1]; S[a * 4 + 2] = o[8 + a * 2]; S[a * 4 + 3] = o[8 + a * 2 + 1]; }
            k = ke;
          }
          for (; k < i0; k++) for (let a = 0; a < 4; a++) { const x = L[rr[a] + k]; for (let b = 0; b <= a; b++) S[a * 4 + b] += x * L[rr[b] + k]; }
          for (let a = 0; a < 4; a++) {
            const ra = rr[a], i = i0 + a;
            for (let b = 0; b < a; b++) {
              const rb = rr[b], j = i0 + b;
              let s = S[a * 4 + b];
              for (let q = i0; q < j; q++) s += L[ra + q] * L[rb + q];
              L[ra + j] = (L[ra + j] - s) / L[rb + j];
            }
            let s = S[a * 5];
            for (let q = i0; q < i; q++) s += L[ra + q] * L[ra + q];
            const dd = L[ra + i] - s;
            if (!(dd > 0)) throw new Error("STR: the normal equations are not positive definite");
            L[ra + i] = Math.sqrt(dd);
          }
          continue;
        }
        // a last partial block, row by row
        for (let i = i0; i < i0 + m; i++) {
          const fi = fst[i], bi = rs[i] - fi;
          for (let j = fi; j < i; j++) {
            const fj = fst[j], bj = rs[j] - fj;
            let s = 0;
            for (let k = fi > fj ? fi : fj; k < j; k++) s += L[bi + k] * L[bj + k];
            L[bi + j] = (L[bi + j] - s) / L[bj + j];
          }
          let s = 0;
          for (let k = fi; k < i; k++) s += L[bi + k] * L[bi + k];
          const dd = L[bi + i] - s;
          if (!(dd > 0)) throw new Error("STR: the normal equations are not positive definite");
          L[bi + i] = Math.sqrt(dd);
        }
      }
    }
    solve(b) {
      const { n, fst, rs, L, perm } = this, y = new Float64Array(n);
      for (let i = 0; i < n; i++) y[i] = b[perm[i]];
      for (let i = 0; i < n; i++) {
        const fi = fst[i], bi = rs[i] - fi;
        let s = y[i];
        for (let k = fi; k < i; k++) s -= L[bi + k] * y[k];
        y[i] = s / L[bi + i];
      }
      for (let i = n - 1; i >= 0; i--) {
        const fi = fst[i], bi = rs[i] - fi;
        y[i] /= L[bi + i];
        const xi = y[i];
        for (let k = fi; k < i; k++) y[k] -= L[bi + k] * xi;
      }
      const x = new Float64Array(n);
      for (let i = 0; i < n; i++) x[perm[i]] = y[i];
      return x;
    }
    // Dense inverse (row-major, original order) from the current factor. Columns are solved in
    // blocks of B at once (interleaved storage) so the factor is streamed once per block, and the
    // forward pass starts at the block's first unit vector.
    inverseDense() {
      const { n, fst, rs, L, perm } = this, inv = new Float64Array(n * n), B = 8;
      const Y = new Float64Array(n * B);
      for (let j0 = 0; j0 < n; j0 += B) {
        const nb = Math.min(B, n - j0);
        Y.fill(0);
        for (let c = 0; c < nb; c++) Y[(j0 + c) * B + c] = 1;
        for (let i = j0; i < n; i++) {
          const fi = fst[i], bi = rs[i] - fi, iB = i * B;
          let s0 = Y[iB], s1 = Y[iB + 1], s2 = Y[iB + 2], s3 = Y[iB + 3], s4 = Y[iB + 4], s5 = Y[iB + 5], s6 = Y[iB + 6], s7 = Y[iB + 7];
          for (let k = fi > j0 ? fi : j0; k < i; k++) {
            const l = L[bi + k], kB = k * B;
            s0 -= l * Y[kB]; s1 -= l * Y[kB + 1]; s2 -= l * Y[kB + 2]; s3 -= l * Y[kB + 3];
            s4 -= l * Y[kB + 4]; s5 -= l * Y[kB + 5]; s6 -= l * Y[kB + 6]; s7 -= l * Y[kB + 7];
          }
          const d = L[bi + i];
          Y[iB] = s0 / d; Y[iB + 1] = s1 / d; Y[iB + 2] = s2 / d; Y[iB + 3] = s3 / d;
          Y[iB + 4] = s4 / d; Y[iB + 5] = s5 / d; Y[iB + 6] = s6 / d; Y[iB + 7] = s7 / d;
        }
        for (let i = n - 1; i >= 0; i--) {
          const fi = fst[i], bi = rs[i] - fi, iB = i * B, d = L[bi + i];
          for (let c = 0; c < B; c++) Y[iB + c] /= d;
          const x0 = Y[iB], x1 = Y[iB + 1], x2 = Y[iB + 2], x3 = Y[iB + 3], x4 = Y[iB + 4], x5 = Y[iB + 5], x6 = Y[iB + 6], x7 = Y[iB + 7];
          for (let k = fi; k < i; k++) {
            const l = L[bi + k], kB = k * B;
            Y[kB] -= l * x0; Y[kB + 1] -= l * x1; Y[kB + 2] -= l * x2; Y[kB + 3] -= l * x3;
            Y[kB + 4] -= l * x4; Y[kB + 5] -= l * x5; Y[kB + 6] -= l * x6; Y[kB + 7] -= l * x7;
          }
        }
        for (let c = 0; c < nb; c++) {
          const row = perm[j0 + c] * n;
          for (let i = 0; i < n; i++) inv[row + perm[i]] = Y[i * B + c];
        }
      }
      return inv;
    }
    // z'Bz for symmetric B stored on the pattern (lower triangle)
    quadPattern(Bvals, z) {
      const { pi, pj } = this; let s = 0;
      for (let p = 0; p < this.nnz; p++) { const v = Bvals[p] * z[pi[p]] * z[pj[p]]; s += pi[p] === pj[p] ? v : 2 * v; }
      return s;
    }
  }

  // ---------------------------------------------- STRDesign (lambda independent)
  class Design {
    constructor(predictors, norm = 2) {
      const L = predictors[0].data.length;
      predictors.forEach((p) => checkPredictor(p, L));
      this.L = L; this.predictors = predictors; this.norm = norm;
      this.offsets = [0];
      const mappers = predictors.map((p) => { const o = this.offsets[this.offsets.length - 1], m = makeMapper(p, o); this.offsets.push(o + m.ncoef); return m; });
      this.nCoef = this.offsets[this.offsets.length - 1];
      const accs = Array.from({ length: L }, () => new Map());
      predictors.forEach((p, i) => constructorRows(p, mappers[i], L).forEach((m, r) => { for (const [k, v] of m) accs[r].set(k, (accs[r].get(k) || 0) + v); }));
      this.rows = accs.map(accToRow);                    // rows 0..L-1: observations
      this.blocks = [];                                  // regulariser blocks where the predictor's lambda != 0
      predictors.forEach((p, i) => {
        if (isStatic(p)) return;
        const lam = Array.from(p.lambdas || [0, 0, 0], Number);
        for (let k = 0; k < 3; k++) if (lam[k] !== 0) {
          const rr = regulariserRows(p, k, mappers[i], norm), ids = [];
          for (const r of rr) { ids.push(this.rows.length); this.rows.push(r); }
          this.blocks.push({ i, k, ids });
        }
      });
      this.sys = new SymSystem(this.nCoef, this.rows);
      for (const g of this.blocks) { g.vals = new Float64Array(this.sys.nnz); this.sys.accumulate(g.vals, this.rows, g.ids, null); }
    }
    obsGram(times, y) {
      const vals = new Float64Array(this.sys.nnz), b = new Float64Array(this.nCoef), ids = [];
      for (const t of times) {
        if (!isNum(y[t])) continue;
        ids.push(t);
        const r = this.rows[t];
        for (let a = 0; a < r.idx.length; a++) b[r.idx[a]] += r.val[a] * y[t];
      }
      this.sys.accumulate(vals, this.rows, ids, null);
      return { vals, b };
    }
    penaltyVals(lam) {
      const v = new Float64Array(this.sys.nnz);
      for (const g of this.blocks) { const l = lam[g.i][g.k]; if (l !== 0) { const l2 = l * l; for (let p = 0; p < v.length; p++) v[p] += l2 * g.vals[p]; } }
      return v;
    }
    rowDot(id, beta, lo = 0, hi = this.nCoef) {
      const r = this.rows[id]; let s = 0;
      for (let a = 0; a < r.idx.length; a++) { const j = r.idx[a]; if (j >= lo && j < hi) s += r.val[a] * beta[j]; }
      return s;
    }
  }

  function solveGroups(design, groups, lam) {
    const nnz = design.sys.nnz, vals = design.penaltyVals(lam), b = new Float64Array(design.nCoef);
    for (const g of groups) { for (let p = 0; p < nnz; p++) vals[p] += g.vals[p]; for (let j = 0; j < b.length; j++) b[j] += g.b[j]; }
    design.sys.factor(vals);
    return design.sys.solve(b);
  }
  const allTimes = (L) => Array.from({ length: L }, (_, t) => t);

  // Robust STR: min ||y+ - X beta||_1 (median regression on the augmented system), solved with the
  // Frisch-Newton primal-dual interior point method used by R's quantreg::rq.fit.sfn
  // (Portnoy & Koenker 1997; port of Koenker's lp_fnm). Each step solves X'QX dy = rhs on the
  // same sparsity pattern as the STR normal equations.
  function solveL1(design, y, lam, opts = {}) {
    const tau = 0.5, beta = 0.9995, maxIt = opts.maxIter || 100;
    const ids = [], c = [], sc = [];
    for (let t = 0; t < design.L; t++) if (isNum(y[t])) { ids.push(t); c.push(-y[t]); sc.push(1); }
    for (const g of design.blocks) { const l = lam[g.i][g.k]; if (l === 0) continue; for (const id of g.ids) { ids.push(id); c.push(0); sc.push(l); } }
    const m = ids.length, p = design.nCoef, sys = design.sys, rows = design.rows;
    const Xv = (v) => Float64Array.from(ids, (id, q) => sc[q] * design.rowDot(id, v));               // X v
    const Xt = (v) => { const out = new Float64Array(p); for (let q = 0; q < m; q++) { const r = rows[ids[q]], f = sc[q] * v[q]; if (f !== 0) for (let a = 0; a < r.idx.length; a++) out[r.idx[a]] += r.val[a] * f; } return out; };
    const solveW = (wts, rhs) => {                                                                   // (X' diag(wts) X)^-1 rhs
      const vals = new Float64Array(sys.nnz), ww = Float64Array.from(wts, (v, q) => v * sc[q] * sc[q]);
      sys.accumulate(vals, rows, ids, ww);
      sys.factor(vals);
      return sys.solve(rhs);
    };
    const u = new Float64Array(m).fill(1);
    let x = new Float64Array(m).fill(1 - tau), s = Float64Array.from(u, (v, q) => v - x[q]);
    const b = Xt(x);
    let yd = solveW(new Float64Array(m).fill(1), Xt(c));                                             // y = (A')\c'
    const Xy0 = Xv(yd);
    let r = Float64Array.from(c, (v, q) => v - Xy0[q]);
    // z - w = r with z, w > 0 (a common shift keeps the duals strictly interior when a residual is exactly 0)
    let rmax = 0; for (const v of r) rmax = Math.max(rmax, Math.abs(v));
    const shift = 1e-9 * (1 + rmax);
    let z = Float64Array.from(r, (v) => (v > 0 ? v : 0) + shift), w = Float64Array.from(r, (v, q) => z[q] - v);
    const dot = (a1, a2) => { let t = 0; for (let q = 0; q < a1.length; q++) t += a1[q] * a2[q]; return t; };
    let gap = dot(c, x) - dot(yd, b) + dot(w, u);
    const small = opts.small ?? 1e-8 * (1 + c.reduce((t, v) => t + Math.abs(v), 0));
    const bound = (v, dv) => { let mn = 1e20; for (let q = 0; q < v.length; q++) if (dv[q] < 0) { const t = -v[q] / dv[q]; if (t < mn) mn = t; } return mn; };
    for (let it = 0; it < maxIt && gap > small; it++) {
      const q = Float64Array.from(x, (xv, k) => 1 / (z[k] / xv + w[k] / s[k]));
      r = Float64Array.from(z, (v, k) => v - w[k]);
      let rhs = Float64Array.from(q, (v, k) => v * r[k]);
      let dy;
      try { dy = solveW(q, Xt(rhs)); } catch (e) { break; }
      let Xdy = Xv(dy);
      let dx = Float64Array.from(q, (v, k) => v * (Xdy[k] - r[k])), ds = dx.map((v) => -v);
      let dz = Float64Array.from(z, (v, k) => -v * (dx[k] / x[k] + 1)), dw = Float64Array.from(w, (v, k) => -v * (ds[k] / s[k] + 1));
      let fp = Math.min(beta * Math.min(bound(x, dx), bound(s, ds)), 1), fd = Math.min(beta * Math.min(bound(w, dw), bound(z, dz)), 1);
      if (Math.min(fp, fd) < 1) {
        let mu = dot(z, x) + dot(w, s);
        let g = 0; for (let k = 0; k < m; k++) g += (z[k] + fd * dz[k]) * (x[k] + fp * dx[k]) + (w[k] + fd * dw[k]) * (s[k] + fp * ds[k]);
        mu = (mu * Math.pow(g / mu, 3)) / (2 * m);
        const dxdz = Float64Array.from(dx, (v, k) => v * dz[k]), dsdw = Float64Array.from(ds, (v, k) => v * dw[k]);
        const xi = Float64Array.from(x, (v, k) => mu * (1 / v - 1 / s[k]));
        rhs = Float64Array.from(rhs, (v, k) => v + q[k] * (dxdz[k] - dsdw[k] - xi[k]));
        try { dy = sys.solve(Xt(rhs)); } catch (e) { break; }                                       // same factor (AQA')
        Xdy = Xv(dy);
        dx = Float64Array.from(q, (v, k) => v * (Xdy[k] + xi[k] - r[k] - dxdz[k] + dsdw[k])); ds = dx.map((v) => -v);
        dz = Float64Array.from(z, (v, k) => mu / x[k] - v - (v * dx[k]) / x[k] - dxdz[k]);
        dw = Float64Array.from(w, (v, k) => mu / s[k] - v - (v * ds[k]) / s[k] - dsdw[k]);
        fp = Math.min(beta * Math.min(bound(x, dx), bound(s, ds)), 1); fd = Math.min(beta * Math.min(bound(w, dw), bound(z, dz)), 1);
      }
      for (let k = 0; k < m; k++) { x[k] += fp * dx[k]; s[k] += fp * ds[k]; w[k] += fd * dw[k]; z[k] += fd * dz[k]; }
      for (let j = 0; j < p; j++) yd[j] += fd * dy[j];
      gap = dot(c, x) - dot(yd, b) + dot(w, u);
    }
    return yd.map((v) => -v);
  }

  // ---------------------------------------------------------- intervals
  // qnorm via Acklam's approximation + one Halley step (|rel. error| < 1e-9 after refinement)
  function erfc(x) {
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }
  function qnormStd(p) {
    const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
    const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
    const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    const pl = 0.02425;
    let x;
    if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    else if (p <= 1 - pl) { const q = p - 0.5, r = q * q; x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
    else { const q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    const e = 0.5 * erfc(-x / Math.SQRT2) - p, u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
    return x - u / (1 + (x * u) / 2);
  }
  // getLowerUpper(): R uses qnorm(conf) and qnorm(1 - conf), so confidence = 0.95 spans the 5%-95% quantiles
  function lowerUpper(center, sd, conf) {
    const lower = [], upper = [];
    for (let t = 0; t < center.length; t++) {
      const lo = [], up = [];
      for (const c of conf) { const z = qnormStd(c) * sd[t]; const q1 = center[t] + z, q2 = center[t] - z; lo.push(Math.min(q1, q2)); up.push(Math.max(q1, q2)); }
      lower.push(lo); upper.push(up);
    }
    return { lower, upper };
  }

  function extract(design, coef, resid) {
    const L = design.L, off = design.offsets;
    const predictors = design.predictors.map((_, i) => ({
      data: Array.from({ length: L }, (_, t) => design.rowDot(t, coef, off[i], off[i + 1])),
      beta: Array.from(coef.subarray(off[i], off[i + 1])),
    }));
    return { predictors, random: { data: Array.from(resid) }, forecast: { data: Array.from({ length: L }, (_, t) => design.rowDot(t, coef)), beta: Array.from(coef) } };
  }

  const checkConf = (confidence) => {
    if (confidence == null) return null;
    const conf = [].concat(confidence).map(Number);
    if (conf.some((c) => !(c > 0 && c < 1))) throw new Error("confidence must be between 0 and 1");
    return conf;
  };

  // Port of STRmodel() given a design
  function strModel(design, data, lam, confidence) {
    const conf = checkConf(confidence), L = design.L, y = toF64(data);
    const g = design.obsGram(allTimes(L), y);
    const coef = solveGroups(design, [g], lam);           // leaves the factor of X'X in design.sys
    const fit = Float64Array.from({ length: L }, (_, t) => design.rowDot(t, coef));
    const resid = Float64Array.from(y, (v, t) => v - fit[t]);
    const out = extract(design, coef, resid);
    if (!conf) return { out, extra: {} };
    // getISigma: mean squared residual of the data rows and of each regulariser block
    let ss = 0, nObs = 0; for (let t = 0; t < L; t++) if (isNum(y[t])) { ss += resid[t] * resid[t]; nObs++; }
    // Sigma = (X'X)^-1 X'DX (X'X)^-1 ;  var(c'beta) = || D^1/2 X z ||^2 with z = (X'X)^-1 c, summed over
    // the rows of X (data rows, then the lambda-weighted regulariser rows). The fit's z is the sum of
    // the components' z. (X'X)^-1 is formed once (dense) when it fits in memory, else one solve per z.
    const off = design.offsets, P = design.predictors.length, n = design.nCoef, rows = design.rows;
    const xRows = [], xW = [];                                  // rows of X and their D * scale^2
    for (let t = 0; t < L; t++) if (isNum(y[t])) { xRows.push(t); xW.push(ss / nObs); }
    for (const blk of design.blocks) {
      const l = lam[blk.i][blk.k]; if (l === 0) continue;
      let m = 0;
      for (const id of blk.ids) { const r = l * design.rowDot(id, coef); m += r * r; }
      m /= blk.ids.length;
      if (m !== 0) for (const id of blk.ids) { xRows.push(id); xW.push(m * l * l); }
    }
    const nx = xRows.length, xPtr = new Int32Array(nx + 1);
    xRows.forEach((id, q) => (xPtr[q + 1] = xPtr[q] + rows[id].idx.length));
    const xIdx = new Int32Array(xPtr[nx]), xVal = new Float64Array(xPtr[nx]), xWt = Float64Array.from(xW);
    xRows.forEach((id, q) => { const r = rows[id]; for (let a = 0; a < r.idx.length; a++) { xIdx[xPtr[q] + a] = r.idx[a]; xVal[xPtr[q] + a] = r.val[a]; } });
    // Rows t are processed 8 at a time: z vectors interleaved (Z[k*8 + c]) so each pass over X and
    // over the rows of (X'X)^-1 serves 8 right-hand sides.
    const B = 8, Z = new Float64Array(n * B), XZF = new Float64Array(nx * B), acc = new Float64Array(B);
    const maxDense = design.maxDenseInverse ?? 6000;
    const inv = n <= maxDense ? design.sys.inverseDense() : null;
    const rhs = new Float64Array(n);
    const sdF = new Float64Array(L), sdC = Array.from({ length: P }, () => new Float64Array(L)), hh = new Float64Array(L);
    for (let t0 = 0; t0 < L; t0 += B) {
      const nb = Math.min(B, L - t0);
      XZF.fill(0);
      for (let i = 0; i < P; i++) {
        const lo = off[i], hi = off[i + 1];
        Z.fill(0);
        for (let c = 0; c < nb; c++) {                           // Z[:, c] = (X'X)^-1 c_t restricted to component i
          const r = rows[t0 + c];
          if (inv) {
            for (let a = 0; a < r.idx.length; a++) {
              const j = r.idx[a]; if (j < lo || j >= hi) continue;
              const v = r.val[a], base = j * n;
              for (let k = 0; k < n; k++) Z[k * B + c] += v * inv[base + k];
            }
          } else {
            rhs.fill(0);
            for (let a = 0; a < r.idx.length; a++) { const j = r.idx[a]; if (j >= lo && j < hi) rhs[j] = r.val[a]; }
            const z = design.sys.solve(rhs);
            for (let k = 0; k < n; k++) Z[k * B + c] = z[k];
          }
          let h = 0;
          for (let a = 0; a < r.idx.length; a++) h += r.val[a] * Z[r.idx[a] * B + c];
          hh[t0 + c] += h;                                       // c' (X'X)^-1 c (z summed over components)
        }
        let a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0;
        for (let q = 0; q < nx; q++) {                           // sum_r D_r (x_r . z)^2 and X z for the fit
          let d0 = 0, d1 = 0, d2 = 0, d3 = 0, d4 = 0, d5 = 0, d6 = 0, d7 = 0;
          for (let a = xPtr[q], e = xPtr[q + 1]; a < e; a++) {
            const v = xVal[a], kB = xIdx[a] * B;
            d0 += v * Z[kB]; d1 += v * Z[kB + 1]; d2 += v * Z[kB + 2]; d3 += v * Z[kB + 3];
            d4 += v * Z[kB + 4]; d5 += v * Z[kB + 5]; d6 += v * Z[kB + 6]; d7 += v * Z[kB + 7];
          }
          const w = xWt[q], qB = q * B;
          a0 += w * d0 * d0; a1 += w * d1 * d1; a2 += w * d2 * d2; a3 += w * d3 * d3;
          a4 += w * d4 * d4; a5 += w * d5 * d5; a6 += w * d6 * d6; a7 += w * d7 * d7;
          XZF[qB] += d0; XZF[qB + 1] += d1; XZF[qB + 2] += d2; XZF[qB + 3] += d3;
          XZF[qB + 4] += d4; XZF[qB + 5] += d5; XZF[qB + 6] += d6; XZF[qB + 7] += d7;
        }
        acc[0] = a0; acc[1] = a1; acc[2] = a2; acc[3] = a3; acc[4] = a4; acc[5] = a5; acc[6] = a6; acc[7] = a7;
        for (let c = 0; c < nb; c++) sdC[i][t0 + c] = Math.sqrt(Math.max(acc[c], 0));
      }
      acc.fill(0);
      for (let q = 0; q < nx; q++) { const w = xWt[q], qB = q * B; for (let c = 0; c < B; c++) acc[c] += w * XZF[qB + c] * XZF[qB + c]; }
      for (let c = 0; c < nb; c++) sdF[t0 + c] = Math.sqrt(Math.max(acc[c], 0));
    }
    let cv = 0;
    for (let t = 0; t < L; t++) if (isNum(y[t])) cv += Math.pow(resid[t] / (1 - hh[t]), 2);
    Object.assign(out.forecast, lowerUpper(out.forecast.data, sdF, conf));
    for (let i = 0; i < P; i++) Object.assign(out.predictors[i], lowerUpper(out.predictors[i].data, sdC[i], conf));
    return { out, extra: { cvMSE: cv / nObs } };
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const quantile7 = (sorted, q) => { const h = (sorted.length - 1) * q, lo = Math.floor(h); return lo + 1 < sorted.length ? sorted[lo] + (h - lo) * (sorted[lo + 1] - sorted[lo]) : sorted[lo]; };
  function blockBootstrap(res, rnd, blockLength) {
    const n = res.length, bl = blockLength || Math.max(Math.floor(Math.pow(n, 1 / 3)), 1), nb = Math.ceil(n / bl), out = [];
    for (let k = 0; k < nb; k++) { const s = Math.floor(rnd() * n); for (let o = 0; o < bl; o++) out.push(res[(s + o) % n]); }
    return out.slice(0, n);
  }
  function lowerUpperRSTR(sims, confidence) {   // sims: array of arrays (iterations x time)
    const conf = Array.from(new Set([...confidence, ...confidence.map((c) => 1 - c)])).sort((a, b) => a - b), h = conf.length / 2;
    const lower = [], upper = [];
    for (let t = 0; t < sims[0].length; t++) {
      const col = Float64Array.from(sims, (s) => s[t]).sort(), q = conf.map((c) => quantile7(col, c));
      lower.push(q.slice(0, h)); upper.push(q.slice(h));
    }
    return { lower, upper };
  }

  // Port of RSTRmodel() given a design
  function rstrFit(design, data, lam) {
    const L = design.L, y = toF64(data), coef = solveL1(design, y, lam);
    const fit = Float64Array.from({ length: L }, (_, t) => design.rowDot(t, coef));
    return { y, coef, fit, out: extract(design, coef, Float64Array.from(y, (v, t) => v - fit[t])) };
  }
  function bootstrapDraws(design, F, opts) {                         // same draws, same order as R's loop
    const L = design.L, rnd = mulberry32(opts.seed ?? 1), obs = [];
    for (let t = 0; t < L; t++) if (isNum(F.y[t])) obs.push(t);
    const res = obs.map((t) => F.y[t] - F.fit[t]), dys = [];
    for (let it = 0; it < (opts.nMCIter || 100); it++) {
      const rand = blockBootstrap(res, rnd), dy = new Float64Array(L).fill(NaN);
      obs.forEach((t, q) => (dy[t] = rand[q] - res[q]));
      dys.push(dy);
    }
    return dys;
  }
  function bootstrapBands(design, F, ds, conf) {
    const L = design.L, off = design.offsets, simF = [], simC = design.predictors.map(() => []);
    for (const d of ds) {
      const cR = F.coef.map((v, j) => v + d[j]);
      simF.push(Float64Array.from({ length: L }, (_, t) => design.rowDot(t, cR)));
      simC.forEach((s, i) => s.push(Float64Array.from({ length: L }, (_, t) => design.rowDot(t, cR, off[i], off[i + 1]))));
    }
    Object.assign(F.out.forecast, lowerUpperRSTR(simF, conf));
    simC.forEach((s, i) => Object.assign(F.out.predictors[i], lowerUpperRSTR(s, conf)));
    return F.out;
  }
  function rstrModel(design, data, lam, confidence, opts = {}) {
    const conf = checkConf(confidence), F = rstrFit(design, data, lam);
    if (!conf) return F.out;
    const ds = bootstrapDraws(design, F, opts).map((dy, it) => {
      const d = solveL1(design, dy, lam);
      if (opts.onProgress) opts.onProgress({ iteration: it + 1 });
      return d;
    });
    return bootstrapBands(design, F, ds, conf);
  }
  async function rstrModelAsync(design, data, lam, confidence, opts, pool) {
    if (!pool) return rstrModel(design, data, lam, confidence, opts);
    const conf = checkConf(confidence), F = rstrFit(design, data, lam);
    if (!conf) return F.out;
    return bootstrapBands(design, F, await pool.l1(lam, bootstrapDraws(design, F, opts)), conf);
  }

  // The optimisers are generators: they yield the point to evaluate and receive its value. The same
  // code then runs synchronously (drive) or with asynchronous, parallel evaluations (driveAsync).
  const drive = (gen, fn) => { let r = gen.next(); while (!r.done) r = gen.next(fn(r.value)); return r.value; };
  async function driveAsync(gen, fn) { let r = gen.next(); while (!r.done) r = gen.next(await fn(r.value)); return r.value; }
  function nelderMead(fn, x0, opts = {}) { return drive(nmGen(x0, opts), fn); }
  function brentFmin(f, ax, bx, tol) { return drive(brentGen(ax, bx, tol), f); }

  function* nmGen(x0, opts = {}) {
    const reltol = opts.reltol ?? 1.490116e-8, abstol = opts.abstol ?? -Infinity, maxit = opts.maxit ?? 500;
    const alpha = 1, bet = 0.5, gamm = 2, big = 1.0e35, n = x0.length, n1 = n + 1, C = n + 2;
    function* call(v) { const r = yield Float64Array.from(v); return Number.isFinite(r) ? r : big; }
    let bvec = Float64Array.from(x0);
    let f = yield Float64Array.from(bvec);
    if (!Number.isFinite(f)) throw new Error("function cannot be evaluated at initial parameters");
    let funcount = 1;
    const convtol = reltol * (Math.abs(f) + reltol);
    const P = Array.from({ length: n1 }, () => new Float64Array(n + 2));   // P[i][j], row n1-1 holds f
    P[n1 - 1][0] = f;
    for (let i = 0; i < n; i++) P[i][0] = bvec[i];
    let L = 1, size = 0, step = 0;
    for (let i = 0; i < n; i++) if (0.1 * Math.abs(bvec[i]) > step) step = 0.1 * Math.abs(bvec[i]);
    if (step === 0) step = 0.1;
    for (let j = 2; j <= n1; j++) {
      for (let i = 0; i < n; i++) P[i][j - 1] = bvec[i];
      let trystep = step;
      while (P[j - 2][j - 1] === bvec[j - 2]) { P[j - 2][j - 1] = bvec[j - 2] + trystep; trystep *= 10; }
      size += trystep;
    }
    let oldsize = size, calcvert = true, fail = 0;
    do {
      if (calcvert) {
        for (let j = 0; j < n1; j++) if (j + 1 !== L) { for (let i = 0; i < n; i++) bvec[i] = P[i][j]; f = yield* call(bvec); funcount++; P[n1 - 1][j] = f; }
        calcvert = false;
      }
      let VL = P[n1 - 1][L - 1], VH = VL, H = L;
      for (let j = 1; j <= n1; j++) if (j !== L) { f = P[n1 - 1][j - 1]; if (f < VL) { L = j; VL = f; } if (f > VH) { H = j; VH = f; } }
      if (VH <= VL + convtol || VL <= abstol) break;
      if (opts.trace) console.log("  Nelder-Mead:", VL, "evaluations:", funcount);
      for (let i = 0; i < n; i++) { let temp = -P[i][H - 1]; for (let j = 0; j < n1; j++) temp += P[i][j]; P[i][C - 1] = temp / n; }
      for (let i = 0; i < n; i++) bvec[i] = (1 + alpha) * P[i][C - 1] - alpha * P[i][H - 1];
      f = yield* call(bvec); funcount++;
      const VR = f;
      if (VR < VL) {
        P[n1 - 1][C - 1] = f;
        for (let i = 0; i < n; i++) { f = gamm * bvec[i] + (1 - gamm) * P[i][C - 1]; P[i][C - 1] = bvec[i]; bvec[i] = f; }
        f = yield* call(bvec); funcount++;
        if (f < VR) { for (let i = 0; i < n; i++) P[i][H - 1] = bvec[i]; P[n1 - 1][H - 1] = f; }
        else { for (let i = 0; i < n; i++) P[i][H - 1] = P[i][C - 1]; P[n1 - 1][H - 1] = VR; }
      } else {
        if (VR < VH) { for (let i = 0; i < n; i++) P[i][H - 1] = bvec[i]; P[n1 - 1][H - 1] = VR; }
        for (let i = 0; i < n; i++) bvec[i] = (1 - bet) * P[i][H - 1] + bet * P[i][C - 1];
        f = yield* call(bvec); funcount++;
        if (f < P[n1 - 1][H - 1]) { for (let i = 0; i < n; i++) P[i][H - 1] = bvec[i]; P[n1 - 1][H - 1] = f; }
        else if (VR >= VH) {
          calcvert = true; size = 0;
          for (let j = 0; j < n1; j++) if (j + 1 !== L) for (let i = 0; i < n; i++) { P[i][j] = bet * (P[i][j] - P[i][L - 1]) + P[i][L - 1]; size += Math.abs(P[i][j] - P[i][L - 1]); }
          if (size < oldsize) oldsize = size; else { fail = 10; break; }
        }
      }
    } while (funcount <= maxit);
    if (funcount > maxit) fail = 1;
    const par = []; for (let i = 0; i < n; i++) par.push(P[i][L - 1]);
    return { par, value: P[n1 - 1][L - 1], counts: funcount, convergence: fail };
  }

  function* brentGen(ax, bx, tol) {
    const c = (3 - Math.sqrt(5)) * 0.5, eps = Math.sqrt(2.220446049250313e-16);
    function* ff(z) { const r = yield z; return Number.isFinite(r) ? r : Number.MAX_VALUE; }
    let a = ax, b = bx, v = a + c * (b - a), w = v, x = v, d = 0, e = 0;
    let fx = yield* ff(x), fv = fx, fw = fx;
    const tol3 = tol / 3;
    for (;;) {
      const xm = (a + b) * 0.5, tol1 = eps * Math.abs(x) + tol3, t2 = tol1 * 2;
      if (Math.abs(x - xm) <= t2 - (b - a) * 0.5) break;
      let p = 0, q = 0, r = 0;
      if (Math.abs(e) > tol1) {
        r = (x - w) * (fx - fv); q = (x - v) * (fx - fw); p = (x - v) * q - (x - w) * r; q = (q - r) * 2;
        if (q > 0) p = -p; else q = -q;
        r = e; e = d;
      }
      let u;
      if (Math.abs(p) >= Math.abs(q * 0.5 * r) || p <= q * (a - x) || p >= q * (b - x)) { e = x < xm ? b - x : a - x; d = c * e; }
      else { d = p / q; u = x + d; if (u - a < t2 || b - u < t2) { d = tol1; if (x >= xm) d = -d; } }
      if (Math.abs(d) >= tol1) u = x + d; else if (d > 0) u = x + tol1; else u = x - tol1;
      const fu = yield* ff(u);
      if (fu <= fx) { if (u < x) b = x; else a = x; v = w; w = x; x = u; fv = fw; fw = fx; fx = fu; }
      else {
        if (u < x) a = u; else b = u;
        if (fu <= fw || w === x) { v = w; fv = fw; w = u; fw = fu; }
        else if (fu <= fv || v === x || v === w) { v = u; fv = fu; }
      }
    }
    return x;
  }

  // ------------------------------------------- cross validation + search
  const foldOf = (L, nFold, gap) => Int32Array.from({ length: L }, (_, t) => Math.floor((t % (nFold * gap)) / gap));

  // CV error of each fold separately (so folds can run in parallel), combined in fold order.
  function makeCVFolds(design, data, nFold, gapCV, robust) {
    const y = toF64(data), L = design.L, fold = foldOf(L, nFold, gapCV);
    // each fold's training normal equations, built from its own rows (as R does)
    const train = robust ? null : Array.from({ length: nFold }, (_, f) => design.obsGram(allTimes(L).filter((t) => fold[t] !== f), y));
    const vals = robust ? null : new Float64Array(design.sys.nnz);
    let penLam = null, pen = null;                                 // penalty of the lambdas being evaluated
    const evalFold = (lam, f) => {
      let coef;
      try {
        if (robust) { const yy = Float64Array.from(y, (v, t) => (fold[t] === f ? NaN : v)); coef = solveL1(design, yy, lam); }
        else {
          if (lam !== penLam) { pen = design.penaltyVals(lam); penLam = lam; }
          const g = train[f].vals;
          for (let p = 0; p < vals.length; p++) vals[p] = pen[p] + g[p];
          design.sys.factor(vals);
          coef = design.sys.solve(train[f].b);
        }
        if (!coef.every(Number.isFinite)) throw new Error("non-finite");
      } catch (e) { return [Infinity, 1]; }
      let err = 0, cnt = 0;
      for (let t = 0; t < L; t++) if (fold[t] === f && isNum(y[t])) { const r = y[t] - design.rowDot(t, coef); err += robust ? Math.abs(r) : r * r; cnt++; }
      return [err, cnt];
    };
    return { nFold, evalFold };
  }
  const combineFolds = (parts) => { let err = 0, cnt = 0; for (const [e, c] of parts) { err += e; cnt += c; } return cnt === 0 ? Infinity : err / cnt; };
  function makeCV(design, data, nFold, gapCV, robust) {
    const cv = makeCVFolds(design, data, nFold, gapCV, robust);
    return (lam) => combineFolds(Array.from({ length: nFold }, (_, f) => cv.evalFold(lam, f)));
  }

  const lambdaList = (src, n) => {
    const out = src.map((l) => Array.from(l && l.lambdas !== undefined ? l.lambdas : l, Number));
    if (out.length !== n) throw new Error("lambdas must have one entry per predictor");
    return out;
  };
  function makeResult(data, predictors, lam, out, method, extra) {
    return Object.assign({ output: out, input: { data: Array.from(toF64(data)), predictors, lambdas: lam.map((l) => ({ lambdas: l.slice() })) }, method }, extra || {});
  }

  function searchSetup(data, predictors, o) {
    checkConf(o.confidence);
    const L = predictors[0].data.length;
    if (o.gapCV < 1) throw new Error("gapCV must be greater or equal to 1");
    if (!o.robust && o.nFold * o.gapCV > L) throw new Error(`nFold*gapCV should be less or equal to the data length.\nnFold = ${o.nFold}\ngapCV = ${o.gapCV}\nlength of the data = ${L}`);
    const pattern = (o.pattern ? o.pattern.flat() : predictors.flatMap((p) => Array.from(p.lambdas, (v) => +v > 0))).map(Boolean);
    const allP = (o.lambdas ? lambdaList(o.lambdas, predictors.length) : predictors.map((p) => Array.from(p.lambdas, Number))).flat();
    const initP = allP.filter((_, q) => pattern[q]), origP = allP.map(Math.abs);
    if (!initP.length) throw new Error("no lambda parameters to optimise (all lambdas are zero)");
    const createLambdas = (p) => { const pl = origP.slice(); let c = 0; pattern.forEach((on, q) => { if (on) pl[q] = p[c++]; }); return predictors.map((_, i) => pl.slice(3 * i, 3 * i + 3)); };
    return { design: new Design(predictors, 2), initP, createLambdas };
  }
  // yields lambda sets to cross-validate, receives their CV error; returns the optimum
  function* searchGen(S, o) {
    let evals = 0;
    function* f(par) {
      const p = Array.from(par, Math.exp), v = yield S.createLambdas(p);
      if (o.trace) console.log("Parameters =", p, "CV =", v);
      if (o.onProgress) o.onProgress({ lambdas: p, cv: v, evaluation: ++evals });
      return v;
    }
    let par, value;
    if (o.robust || S.initP.length > 1) {
      const g = nmGen(S.initP.map(Math.log), { reltol: o.reltol });
      let r = g.next();
      while (!r.done) r = g.next(yield* f(r.value));
      par = r.value.par; value = r.value.value;
    } else {
      const ratioGap = o.ratioGap || 1e6;
      const g = brentGen(Math.log(S.initP[0] / ratioGap), Math.log(S.initP[0] * ratioGap), o.reltol);
      let r = g.next();
      while (!r.done) r = g.next(yield* f([r.value]));
      par = [r.value]; value = yield* f(par);
    }
    return { lam: S.createLambdas(par.map(Math.exp)), value };
  }
  function searchResult(data, predictors, o, lam, value, out) {
    if (o.robust) return makeResult(data, predictors, lam, out, "RSTR", { optim_CV_MAE: value, nFold: o.nFold, gapCV: o.gapCV });
    return makeResult(data, predictors, lam, out.out, "STR", Object.assign(out.extra, { optim_CV_MSE: value, nFold: o.nFold, gapCV: o.gapCV }));
  }
  function strSearch(data, predictors, o) {
    const S = searchSetup(data, predictors, o);
    const { lam, value } = drive(searchGen(S, o), makeCV(S.design, data, o.nFold, o.gapCV, o.robust));
    const out = o.robust ? rstrModel(S.design, data, lam, o.confidence, o) : strModel(S.design, data, lam, o.confidence);
    return searchResult(data, predictors, o, lam, value, out);
  }
  // Same search, with the CV folds (and robust bootstrap refits) spread over Web Workers.
  async function strSearchAsync(data, predictors, o) {
    const S = searchSetup(data, predictors, o);
    const hc = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    const sys = S.design.sys, small = sys.rs[sys.n] < (o.robust ? 5000 : 20000);   // tiny systems: workers cost more than they save
    const nW = Math.max(0, Math.min(o.workers ?? (small ? 0 : Math.min(o.nFold, hc)), o.nFold));
    const pool = nW > 0 ? await makePool(nW, { predictors, data: Array.from(toF64(data)), nFold: o.nFold, gapCV: o.gapCV, robust: !!o.robust }) : null;
    if (o.onProgress) o.onProgress({ workers: pool ? pool.size : 0 });
    try {
      let cv;
      if (pool) cv = (lam) => pool.cv(lam, o.nFold);
      else { const cvS = makeCV(S.design, data, o.nFold, o.gapCV, o.robust); cv = async (lam) => { await new Promise((r) => setTimeout(r, 0)); return cvS(lam); }; }
      const { lam, value } = await driveAsync(searchGen(S, o), cv);
      const out = o.robust ? await rstrModelAsync(S.design, data, lam, o.confidence, o, pool) : strModel(S.design, data, lam, o.confidence);
      return searchResult(data, predictors, o, lam, value, out);
    } finally { if (pool) pool.close(); }
  }

  // ------------------------------------------------------------ Web Worker pool
  // Each worker runs this library (from the factory's own source, so no extra file or URL is
  // needed), builds the same design, and evaluates the folds / L1 refits it is sent.
  const workerSource = (factorySrc) => `"use strict";
const stR = (${factorySrc})(null);
let design = null, cv = null;
function handle(m) {
  if (m.type === "init") { design = new stR._internal.Design(m.predictors, 2); cv = stR._internal.makeCVFolds(design, m.data, m.nFold, m.gapCV, m.robust); return { ok: true }; }
  if (m.type === "cv") return { out: m.folds.map((f) => cv.evalFold(m.lam, f)) };
  if (m.type === "l1") return { out: m.ys.map((y) => stR._internal.solveL1(design, y, m.lam)) };
  throw new Error("unknown message");
}
function reply(m) { try { return handle(m); } catch (e) { return { error: String((e && e.message) || e) }; } }
if (typeof importScripts === "function") self.onmessage = (e) => self.postMessage(reply(e.data));
else { const { parentPort } = require("worker_threads"); parentPort.on("message", (m) => parentPort.postMessage(reply(m))); }
`;
  function spawnWorker(src) {
    if (typeof Worker === "function" && typeof Blob === "function" && typeof URL !== "undefined" && URL.createObjectURL) {
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" })), w = new Worker(url);
      return {
        send: (msg) => new Promise((res, rej) => {
          w.onmessage = (e) => (e.data && e.data.error ? rej(new Error(e.data.error)) : res(e.data));
          w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); rej(new Error(e.message || "worker failed")); };
          w.postMessage(msg);
        }),
        close: () => { w.terminate(); URL.revokeObjectURL(url); },
      };
    }
    if (typeof require === "function") {
      const { Worker: NodeWorker } = require("worker_threads"), w = new NodeWorker(src, { eval: true });
      return {
        send: (msg) => new Promise((res, rej) => {
          const ok = (d) => { w.off("error", bad); d && d.error ? rej(new Error(d.error)) : res(d); };
          const bad = (e) => { w.off("message", ok); rej(e); };
          w.once("message", ok); w.once("error", bad);
          w.postMessage(msg);
        }),
        close: () => { w.terminate(); },
      };
    }
    return null;
  }
  async function makePool(n, init) {
    if (!FACTORY_SRC) return null;
    const src = workerSource(FACTORY_SRC), ws = [];
    try {
      for (let i = 0; i < n; i++) { const w = spawnWorker(src); if (!w) break; ws.push(w); }
      if (!ws.length) return null;
      let timer;
      const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("workers did not start")), 15000); });
      try { await Promise.race([Promise.all(ws.map((w) => w.send(Object.assign({ type: "init" }, init)))), timeout]); }
      finally { clearTimeout(timer); }
    } catch (e) { ws.forEach((w) => w.close()); return null; }       // e.g. workers blocked: run on this thread
    return {
      size: ws.length,
      async cv(lam, nFold) {
        const parts = new Array(nFold);
        await Promise.all(ws.map(async (w, k) => {
          const folds = []; for (let f = k; f < nFold; f += ws.length) folds.push(f);
          if (!folds.length) return;
          const r = await w.send({ type: "cv", lam, folds });
          folds.forEach((f, q) => (parts[f] = r.out[q]));
        }));
        return combineFolds(parts);
      },
      async l1(lam, ys) {                                            // solveL1 for each y, in order
        const out = new Array(ys.length);
        await Promise.all(ws.map(async (w, k) => {
          const idx = []; for (let q = k; q < ys.length; q += ws.length) idx.push(q);
          if (!idx.length) return;
          const r = await w.send({ type: "l1", lam, ys: idx.map((q) => ys[q]) });
          idx.forEach((q, j) => (out[q] = r.out[j]));
        }));
        return out;
      },
      close() { ws.forEach((w) => w.close()); },
    };
  }

  // ------------------------------------------------------------ public API
  function STRmodel(data, predictors, opts = {}) {
    const lam = lambdaList(opts.lambdas || predictors, predictors.length), d = new Design(predictors, 2);
    const r = strModel(d, data, lam, opts.confidence);
    return makeResult(data, predictors, lam, r.out, "STRmodel", r.extra);
  }
  function RSTRmodel(data, predictors, opts = {}) {
    const lam = lambdaList(opts.lambdas || predictors, predictors.length), d = new Design(predictors, 1);   // R: STRDesign(predictors, norm = 1)
    return makeResult(data, predictors, lam, rstrModel(d, data, lam, opts.confidence, opts), "RSTRmodel");
  }
  const strDefaults = (opts) => Object.assign({ robust: false, nFold: 5, reltol: 0.005, gapCV: 1, nMCIter: 100, trace: false }, opts);
  function STR(data, predictors, opts = {}) { return strSearch(data, predictors, strDefaults(opts)); }
  // Promise-returning versions that keep the page responsive and spread the CV folds over
  // opts.workers Web Workers (default: one per fold, up to the number of CPU cores; 0 = none).
  function STRAsync(data, predictors, opts = {}) { return strSearchAsync(data, predictors, strDefaults(opts)); }

  function autoPredictors(data, periods, opts = {}) {
    const n = data.length, nFold = 5;
    let per = [].concat(periods).map(Number);
    const frequency = opts.frequency ?? (per.length === 1 ? per[0] : Math.floor(Math.max(...per)));
    const times = opts.times ? Array.from(opts.times, Number) : Array.from({ length: n }, (_, i) => (opts.start ?? 1) + i / frequency);
    if (Math.min(...per) >= n / 2) throw new Error("Series too short");
    per = per.filter((p) => p < n / 2);
    if (per.length === 1 && per[0] === 1) throw new Error("Non-seasonal time series");
    const maxP = Math.max(...per);
    const gapCV = opts.gapCV ?? Math.max(Math.min(maxP, Math.floor(n / nFold) - 1), 1);
    const rseq = (a, b, lo) => { const m = Math.ceil(lo - 1e-10); return Array.from({ length: m }, (_, i) => (m === 1 ? a : a + ((b - a) * i) / (m - 1))); };
    const ones = new Array(n).fill(1);
    const predictors = [{
      name: "Trend", data: ones, times, seasons: ones, timeKnots: rseq(times[0], times[n - 1], Math.max(16, (n / maxP) * 2 + 1)),
      seasonalStructure: { segments: [[0, 1]], sKnots: [[1, 0]] }, lambdas: [1, 0, 0],
    }];
    const nsk = opts.nsKnots ? [].concat(opts.nsKnots) : null;
    per.forEach((p, i) => {
      let lo;
      if (!nsk || nsk[i] == null) { const smaller = per.filter((q) => q < p); lo = Math.floor(p / Math.sqrt(Math.max(1, ...smaller))) + 1; }
      else lo = nsk[i];
      const knots = rseq(0, p, lo).slice(1, -1);
      predictors.push({
        name: "Seasonality " + p, data: ones, times, seasons: Array.from({ length: n }, (_, t) => (t + 1) % p),
        timeKnots: rseq(times[0], times[n - 1], n / maxP + 1),
        seasonalStructure: { segments: [[0, p]], sKnots: knots.map((k) => [k]).concat([[p, 0]]) }, lambdas: [1, 1, 1],
      });
    });
    return { predictors, gapCV, times };
  }
  function AutoSTR(data, periods, opts = {}) {
    checkConf(opts.confidence);
    const y = toF64(data), { predictors, gapCV, times } = autoPredictors(y, periods, opts);
    const res = STR(y, predictors, Object.assign({}, opts, { gapCV, nFold: 5, reltol: opts.reltol ?? 0.001 }));
    res.input.times = times;
    return res;
  }
  async function AutoSTRAsync(data, periods, opts = {}) {
    checkConf(opts.confidence);
    const y = toF64(data), { predictors, gapCV, times } = autoPredictors(y, periods, opts);
    const res = await STRAsync(y, predictors, Object.assign({}, opts, { gapCV, nFold: 5, reltol: opts.reltol ?? 0.001 }));
    res.input.times = times;
    return res;
  }

  function heuristicSTR(data, predictors, opts = {}) {
    const o = Object.assign({ nFold: 5, reltol: 0.005, gapCV: 1, trace: false, ratioGap: 1e12 }, opts);
    const lam = upLambdas(data, predictors, o);
    return STR(data, predictors, Object.assign({}, opts, { lambdas: lam, ratioGap: undefined }));
  }
  function upLambdas(data, predictors, o, nPasses = 2, maxLambda = 1e6) {
    const y = toF64(data);
    let newL = lambdaList(o.lambdas || predictors, predictors.length);
    if (o.nFold * o.gapCV > y.length) throw new Error("nFold*gapCV should be less or equal to the data length.");
    const design = new Design(predictors, 2);
    let oldL = null, oldFit = null, fit = null;
    for (let pass = 0; pass < nPasses; pass++)
      for (let i = 0; i < predictors.length; i++) {
        if (newL[i].reduce((s, v) => s + Math.abs(v), 0) === 0) continue;
        if (o.trace) console.log("Predictor:", i + 1);
        if (!fit) { try { fit = strModel(design, y, newL, null).out; } catch (e) { fit = oldFit; newL = oldL; } }
        const newData = fit.predictors[i].data.map((v, t) => v + fit.random.data[t]);
        const fit_ = strSearch(newData, [predictors[i]], { lambdas: [newL[i]], nFold: o.nFold, reltol: o.reltol, gapCV: o.gapCV, ratioGap: o.ratioGap, robust: false });
        const nw = fit_.input.lambdas[0].lambdas;
        if (nw.reduce((s, v) => s + Math.abs(v), 0) < newL[i].reduce((s, v) => s + Math.abs(v), 0)) continue;
        oldL = newL.map((l) => l.slice()); oldFit = fit;
        newL[i] = nw.map((v) => Math.min(v, maxLambda));
        fit = null;
      }
    return newL;
  }

  function componentColumns(fit) {
    const cols = [["Data", fit.input.data]];
    fit.input.predictors.forEach((p, i) => cols.push([p.name || "", fit.output.predictors[i].data]));
    cols.push(["Random", fit.output.random.data]);
    return cols;
  }
  function components(fit) { const o = {}; componentColumns(fit).forEach(([n, v], i) => (o[n && !(n in o) ? n : n + "#" + i] = v)); return o; }
  function seasadj(fit, include = ["Trend", "Random"]) {
    const cols = componentColumns(fit), names = cols.map((c) => c[0]);
    if (!names[1]) { console.warn("Trend component is not specified by name, using the first component as the Trend component."); names[1] = "Trend"; }
    include.filter((n) => !names.includes(n)).forEach((n) => console.warn(n + " is not one of the components of the decomposion, skipping..."));
    let result = null;
    for (const nm of include) { const k = names.indexOf(nm); if (k < 0) continue; const v = cols[k][1]; result = result ? result.map((x, t) => x + v[t]) : Array.from(v); }
    return result;
  }

  // ------------------------------------------------------- SVG plotting
  function legendText(fit) {
    let l0 = "";
    const s4 = (v) => (+v).toPrecision(4).replace(/\.?0+(e|$)/, "$1");
    if (fit.cvMSE != null) l0 += "LOO MSE = " + s4(fit.cvMSE) + ", ";
    if (fit.optim_CV_MSE != null) l0 += `${fit.nFold} fold ${fit.gapCV} gap MSE = ${s4(fit.optim_CV_MSE)}, `;
    if (fit.optim_CV_MAE != null) l0 += `${fit.nFold} fold ${fit.gapCV} gap MAE = ${s4(fit.optim_CV_MAE)}, `;
    const lam = fit.input.lambdas || [];
    return l0 + (lam.length ? "Lambdas =" + lam.map((p) => " (" + p.lambdas.map((v) => +(+v).toPrecision(3)).join(",") + ")").join("") : "");
  }
  // Port of plot.STR. Panels are 1-based as in R; forecastPanels: null hides the fit panel.
  function plotSVG(fit, el, opts = {}) {
    const outs = fit.output.predictors, preds = fit.input.predictors, P = outs.length, data = fit.input.data, n = data.length;
    const list = (v) => (v == null ? [] : [].concat(v));
    const dataPanels = list(opts.dataPanels ?? 1);
    const predictorPanels = opts.predictorPanels ? opts.predictorPanels.map(list) : outs.map((_, i) => [i + 1]);
    const randomPanels = list(opts.randomPanels === undefined ? P + 1 : opts.randomPanels);
    const forecastPanels = list(opts.forecastPanels === undefined ? P + 2 : opts.forecastPanels);
    const predictorColors = opts.predictorColors || outs.map(() => "red");
    const dataColor = opts.dataColor || "black", randomColor = opts.randomColor || "red", forecastColor = opts.forecastColor || "blue";
    const main = opts.main || (["STR", "STRmodel"].includes(fit.method) ? "STR decomposition" : "Robust STR decomposition");
    const x = Array.from(opts.xTime || fit.input.times || Array.from({ length: n }, (_, i) => i + 1), Number);
    if (x.length !== n) throw new Error("Lengths of x and xTime should be same.");
    const nPanels = Math.max(...predictorPanels.flat(), ...dataPanels, ...randomPanels, ...forecastPanels);
    const width = opts.width || 900, ph = opts.panelHeight || 120, ml = 80, mr = 12, top0 = 52, H = top0 + nPanels * ph + 40;
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${H}`); svg.setAttribute("width", "100%");
    svg.setAttribute("style", "font-family: system-ui, sans-serif; font-size: 11px; background: #fff");
    const mk = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); svg.appendChild(e); return e; };
    let xmin = Infinity, xmax = -Infinity; for (const v of x) { if (v < xmin) xmin = v; if (v > xmax) xmax = v; }
    const sx = (v) => ml + ((v - xmin) / (xmax - xmin || 1)) * (width - ml - mr);
    mk("text", { x: width / 2, y: 16, "text-anchor": "middle", "font-size": 14, "font-weight": 600 }).textContent = main;
    if (opts.showLegend !== false) mk("text", { x: ml, y: 38, fill: "#333" }).textContent = legendText(fit);
    const fc = fit.output.forecast;
    for (let scr = 1; scr <= nPanels; scr++) {
      const items = [];
      outs.forEach((o, k) => { if (predictorPanels[k].includes(scr) && o.upper) for (let l = o.upper[0].length - 1; l >= 0; l--) items.push({ poly: [o.lower.map((r) => r[l]), o.upper.map((r) => r[l])] }); });
      if (forecastPanels.includes(scr) && fc.upper) for (let l = fc.upper[0].length - 1; l >= 0; l--) items.push({ poly: [fc.lower.map((r) => r[l]), fc.upper.map((r) => r[l])] });
      if (dataPanels.includes(scr)) items.push({ line: data, col: dataColor, name: "Observed" });
      if (randomPanels.includes(scr)) items.push({ bars: fit.output.random.data, col: randomColor, name: "Random" });
      outs.forEach((o, k) => { if (predictorPanels[k].includes(scr)) items.push({ line: o.data, col: predictorColors[k], name: preds[k].name || "" }); });
      if (forecastPanels.includes(scr)) items.push({ line: fc.data, col: forecastColor, name: "Fit/Forecast" });
      let lo = Infinity, hi = -Infinity;
      const upd = (a) => { for (const v of a) if (isNum(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } };
      items.forEach((it) => (it.poly ? it.poly.forEach(upd) : upd(it.line || it.bars)));
      if (!(hi > lo)) { lo -= 1; hi += 1; }
      const top = top0 + (scr - 1) * ph, pad = (hi - lo) * 0.04, y0 = lo - pad, y1 = hi + pad;
      const sy = (v) => top + ph - ((v - y0) / (y1 - y0)) * ph;
      mk("rect", { x: ml, y: top, width: width - ml - mr, height: ph, fill: "none", stroke: "#000", "stroke-width": 0.8 });
      if (0 >= y0 && 0 <= y1) mk("line", { x1: ml, x2: width - mr, y1: sy(0), y2: sy(0), stroke: "grey", "stroke-width": 0.8 });
      for (const v of list(opts.vLines)) mk("line", { x1: sx(v), x2: sx(v), y1: top, y2: top + ph, stroke: "grey" });
      for (const it of items) {
        if (it.poly) {
          let d = ""; x.forEach((xv, t) => (d += (t ? "L" : "M") + sx(xv).toFixed(1) + "," + sy(it.poly[1][t]).toFixed(1)));
          for (let t = n - 1; t >= 0; t--) d += "L" + sx(x[t]).toFixed(1) + "," + sy(it.poly[0][t]).toFixed(1);
          mk("path", { d: d + "Z", fill: "grey", stroke: "darkgrey", "stroke-width": 0.6 });
        } else if (it.bars) {
          let d = ""; it.bars.forEach((v, t) => { if (isNum(v)) d += "M" + sx(x[t]).toFixed(1) + "," + sy(0).toFixed(1) + "V" + sy(v).toFixed(1); });
          mk("path", { d, stroke: it.col, "stroke-width": 0.8 });
        } else {
          let d = "", pen = false;
          it.line.forEach((v, t) => { if (isNum(v)) { d += (pen ? "L" : "M") + sx(x[t]).toFixed(1) + "," + sy(v).toFixed(1); pen = true; } else pen = false; });
          mk("path", { d, fill: "none", stroke: it.col, "stroke-width": 1.1 });
        }
      }
      const ylab = items.filter((it) => it.name).map((it) => it.name).join(", ");
      mk("text", { x: 12, y: top + ph / 2, transform: `rotate(-90 12 ${top + ph / 2})`, "text-anchor": "middle" }).textContent = ylab;
      [y0 + pad, (y0 + y1) / 2, y1 - pad].forEach((v) => { mk("text", { x: ml - 4, y: sy(v) + 4, "text-anchor": "end", fill: "#333" }).textContent = +v.toPrecision(3); });
    }
    const yb = top0 + nPanels * ph;
    for (let k = 0; k <= 5; k++) { const v = xmin + ((xmax - xmin) * k) / 5; mk("text", { x: sx(v), y: yb + 14, "text-anchor": "middle", fill: "#333" }).textContent = +v.toPrecision(6); }
    mk("text", { x: width / 2, y: H - 6, "text-anchor": "middle" }).textContent = opts.xlab || "Time";
    if (el) { el.innerHTML = ""; el.appendChild(svg); }
    return svg;
  }

  // Port of plotBeta (dim 1: one line per season; dim 2: heat map of the seasonal surface)
  function plotBetaSVG(fit, el, opts = {}) {
    const k = (opts.predictorN || 1) - 1, pr = fit.input.predictors[k], beta = fit.output.predictors[k].beta;
    const tk = Array.from(pr.timeKnots, Number), nT = tk.length, dim = opts.dim || 1;
    let tt = tk;
    if (opts.xTime) {
      const times = Array.from(pr.times, Number), xT = Array.from(opts.xTime, Number);
      tt = tk.map((kn) => { let li = -1, ri = -1; times.forEach((v, i) => { if (v <= kn) li = i; if (v >= kn && ri < 0) ri = i; }); const ratio = li === ri ? 0 : (kn - times[li]) / (times[ri] - times[li]); return xT[li] + ratio * (xT[ri] - xT[li]); });
    }
    const nS = beta.length / nT, m = Array.from({ length: nS }, (_, s) => tk.map((_, t) => beta[t * nS + s]));
    const width = opts.width || 800, height = opts.height || 360, ml = 60, mr = 20, mt = 30, mb = 40;
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`); svg.setAttribute("width", "100%");
    svg.setAttribute("style", "font-family: system-ui, sans-serif; font-size: 11px; background: #fff");
    const mk = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const a in attrs) e.setAttribute(a, attrs[a]); svg.appendChild(e); return e; };
    const x0 = Math.min(...tt), x1 = Math.max(...tt), sx = (v) => ml + ((v - x0) / (x1 - x0 || 1)) * (width - ml - mr);
    let lo = Infinity, hi = -Infinity; for (const v of beta) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!(hi > lo)) { lo -= 1; hi += 1; }
    mk("text", { x: width / 2, y: 18, "text-anchor": "middle", "font-weight": 600 }).textContent = pr.name || "";
    if (dim === 2 && nS > 1) {
      const h = (height - mt - mb) / nS, rainbow = (u) => `hsl(${Math.round(252 * (1 - u))},90%,50%)`;
      for (let s = 0; s < nS; s++) for (let t = 0; t < nT; t++) {
        const xa = t === 0 ? sx(tt[0]) : (sx(tt[t - 1]) + sx(tt[t])) / 2, xb = t === nT - 1 ? sx(tt[nT - 1]) : (sx(tt[t]) + sx(tt[t + 1])) / 2;
        mk("rect", { x: xa, y: mt + (nS - 1 - s) * h, width: Math.max(xb - xa, 0.5), height: h + 0.3, fill: rainbow((m[s][t] - lo) / (hi - lo)) });
      }
      mk("text", { x: 14, y: height / 2, transform: `rotate(-90 14 ${height / 2})`, "text-anchor": "middle" }).textContent = "Seasons";
    } else {
      const sy = (v) => mt + (height - mt - mb) * (1 - (v - lo) / (hi - lo));
      mk("rect", { x: ml, y: mt, width: width - ml - mr, height: height - mt - mb, fill: "none", stroke: "#000" });
      m.forEach((row, s) => mk("path", { d: row.map((v, t) => (t ? "L" : "M") + sx(tt[t]).toFixed(1) + "," + sy(v).toFixed(1)).join(""), fill: "none", stroke: `hsl(${(s * 360) / Math.max(nS, 1)},70%,45%)` }));
      [lo, (lo + hi) / 2, hi].forEach((v) => { mk("text", { x: ml - 4, y: sy(v) + 4, "text-anchor": "end" }).textContent = +v.toPrecision(3); });
      mk("text", { x: 14, y: height / 2, transform: `rotate(-90 14 ${height / 2})`, "text-anchor": "middle" }).textContent = "Beta";
    }
    for (let q = 0; q <= 5; q++) { const v = x0 + ((x1 - x0) * q) / 5; mk("text", { x: sx(v), y: height - mb + 14, "text-anchor": "middle" }).textContent = +v.toPrecision(6); }
    mk("text", { x: width / 2, y: height - 6, "text-anchor": "middle" }).textContent = "Time";
    if (el) { el.innerHTML = ""; el.appendChild(svg); }
    return svg;
  }

  return {
    STR, STRmodel, RSTRmodel, AutoSTR, heuristicSTR, components, seasadj, plotSVG, plotBetaSVG,
    STRAsync, AutoSTRAsync, nelderMead, brentFmin, qnorm: qnormStd,
    _internal: { Design, strModel, rstrModel, makeCV, makeCVFolds, autoPredictors, solveL1 },
  };
});
