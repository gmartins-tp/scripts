// ==UserScript library==
// rm-parquet-sp.js — Parquet → SharePoint export for "Historical Forecast - AI Starter"
// Loaded with @require. Defines the global RMParquetSP. No other script globals are used.
//
// After each run that downloads data (not cache hits), the unified CSV (all DCPs, all POS, every column, unfiltered)
// is converted to Parquet and uploaded to cfg.folder as {origin}_{destination}_{download date}.parquet,
// only if that file is not there yet. It never throws to the caller: errors go to the toast and the console.
//   Parquet writer: hyparquet-writer (https://github.com/hyparam/hyparquet-writer, MIT), ES module loaded at run time.
//   ZSTD: zstd-wasm (https://github.com/bokuweb/zstd-wasm, MIT; zstd itself BSD), loaded at run time; Snappy if it fails.
//   SharePoint: REST API with the browser's SharePoint sign-in (GM_xmlhttpRequest, cookies sent).
//
// Needs in the main script header: @grant GM_xmlhttpRequest, @connect for the SharePoint host, esm.sh, cdn.jsdelivr.net.
//
// API
//   RMParquetSP.VERSION
//   RMParquetSP.configure({ enabled, siteUrl, folder, maxBytes, parquetLibUrl, codec, zstdLevel, zstdLibUrl, zstdWasmUrls })
//   RMParquetSP.config()                                   → copy of the settings in use
//   RMParquetSP.save(csv, origin, destination, { uiVersion, toast })   → Promise (never rejects)
//   RMParquetSP.selfTest({ toast })                        → 3-row file to cfg.folder (Promise, never rejects)
//   RMParquetSP.csvToColumns(csv) / columnsToParquet(cols, meta)   (for tests)
//
// 1.1.0  Moved out of Historical Forecast - AI Starter 0.36.0 unchanged, except: settings in cfg (configure()),
//        toast and UI version passed in by the caller.

var RMParquetSP = (() => {
  'use strict';
  const VERSION = '1.1.0';

  const DEFAULTS = Object.freeze({
    enabled: true,
    siteUrl: 'https://tapnet.sharepoint.com/sites/GR',
    folder: '/sites/GR/Shared Documents/Demand/zDatasets',
    maxBytes: 200 * 1024 * 1024,                                          // single-request upload limit kept well below SharePoint's
    parquetLibUrl: 'https://esm.sh/hyparquet-writer@0.16.1?bundle',       // pinned version
    // 'ZSTD' (smaller files) or 'SNAPPY' (hyparquet-writer's built-in default).
    // hyparquet-compressors is NOT usable here: it only decompresses (it is for reading these files back with hyparquet).
    codec: 'ZSTD',
    zstdLevel: 9,                                                         // 1 (fast) … 19 (smallest); zstd default is 3
    zstdLibUrl: 'https://esm.sh/@bokuweb/zstd-wasm@0.0.27?bundle',        // pinned version
    zstdWasmUrls: Object.freeze([                                          // the wasm binary inside that package
      'https://cdn.jsdelivr.net/npm/@bokuweb/zstd-wasm@0.0.27/lib/wasm/zstd.wasm',
      'https://cdn.jsdelivr.net/npm/@bokuweb/zstd-wasm@0.0.27/dist/web/zstd.wasm',
    ]),
  });
  const cfg = { ...DEFAULTS, zstdWasmUrls: [...DEFAULTS.zstdWasmUrls] };
  function configure(o) {
    if (!o || typeof o !== 'object') return { ...cfg };
    for (const k of Object.keys(o)) {
      if (!(k in DEFAULTS)) { console.warn('[RM Parquet] unknown setting ignored:', k); continue; }
      if (o[k] !== undefined) cfg[k] = k === 'zstdWasmUrls' ? [...o[k]] : o[k];
    }
    return { ...cfg };
  }

  // Set by save() / selfTest() from the caller's options
  let toast = null;
  let uiVersion = '';

  const defaultToast = (() => {
    let el = null, timer = null;
    return (text, kind = 'info', ms = 8000) => {
      try {
        if (!el || !el.isConnected) {
          el = document.createElement('div');
          el.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:420px;padding:10px 14px;' +
            'border-radius:6px;font:12px/1.4 Arial,sans-serif;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);white-space:pre-line;cursor:pointer';
          el.title = 'Click to close';
          el.addEventListener('click', () => { el.style.display = 'none'; });
          document.body.appendChild(el);
        }
        el.style.background = kind === 'error' ? '#b91c1c' : kind === 'ok' ? '#15803d' : '#334155';
        el.textContent = text;
        el.style.display = 'block';
        clearTimeout(timer);
        if (ms) timer = setTimeout(() => { el.style.display = 'none'; }, ms);
      } catch { /* no page body */ }
    };
  })();

  // GM_xmlhttpRequest as a promise; sends the browser's cookies (SharePoint sign-in)
  function gmReq(method, url, { headers = {}, data, responseType } = {}) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method, url, data, responseType, anonymous: false, timeout: 120000,
        headers: { Accept: 'application/json;odata=nometadata', ...headers },
        onload: resolve,
        onerror: e => reject(new Error(`Network error (${e?.error || 'blocked'}) on ${url}`)),
        ontimeout: () => reject(new Error(`Timeout on ${url}`)),
      });
    });
  }

  // ── Departure-date parsing (copy of the main script's helpers) ──
  function ymd(y,m,d){y=+y;m=+m;d=+d;const x=new Date(Date.UTC(y,m-1,d));return y>=1900&&y<=2200&&x.getUTCFullYear()===y&&x.getUTCMonth()===m-1&&x.getUTCDate()===d?`${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`:null;}
  function detectDateFormat(values){
    const v=[...new Set((values||[]).filter(x=>x!=null&&String(x).trim()).map(x=>String(x).trim()))];if(!v.length)throw Error('Departure Date is empty.');
    const c=[['YMD-',/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/,m=>[m[1],m[2],m[3]]],['YMD/',/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:[T\s].*)?$/,m=>[m[1],m[2],m[3]]],['DMY/',/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T\s].*)?$/,m=>[m[3],m[2],m[1]]],['MDY/',/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T\s].*)?$/,m=>[m[3],m[1],m[2]]],['DMY-',/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[T\s].*)?$/,m=>[m[3],m[2],m[1]]],['MDY-',/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[T\s].*)?$/,m=>[m[3],m[1],m[2]]],['YMD8',/^(\d{4})(\d{2})(\d{2})$/,m=>[m[1],m[2],m[3]]]];
    const ok=c.filter(([,q,f])=>v.every(x=>{const m=x.match(q);return m&&ymd(...f(m))}));if(!ok.length)throw Error(`Mixed/invalid Departure Date format: ${v.slice(0,5).join(', ')}`);
    for(const [a,b,z] of [['DMY/','MDY/','/'],['DMY-','MDY-','-']])if(ok.some(x=>x[0]===a)&&ok.some(x=>x[0]===b)){let da=0,ma=0;for(const x of v){const q=x.split(/[T\s]/)[0].split(z).map(Number);if(q[0]>12)da++;if(q[1]>12)ma++;}if(da&&!ma)return{format:a,examples:v.slice(0,5)};if(ma&&!da)return{format:b,examples:v.slice(0,5)};throw Error(`Ambiguous Departure Date format: ${a} or ${b}`)}
    if(ok.length!==1)throw Error('Ambiguous Departure Date format.');return{format:ok[0][0],examples:v.slice(0,5)};
  }
  function parseDateUsingFormat(v,f){const p=String(v??'').trim().split(/[T\s]/)[0],q=f.endsWith('/')?'\\/':'-',m=f==='YMD8'?p.match(/^(\d{4})(\d{2})(\d{2})$/):p.match(new RegExp(`^(\\d{1,4})${q}(\\d{1,2})${q}(\\d{1,4})$`));if(!m)return null;if(f.startsWith('YMD'))return ymd(m[1],m[2],m[3]);if(f.startsWith('DMY'))return ymd(m[3],m[2],m[1]);return ymd(m[3],m[1],m[2]);}

  // ── ES module loader (Parquet writer, zstd compressor) ──
  // 1) download the module text with GM_xmlhttpRequest and link it here (imports → previously loaded modules,
  //    exports → an object); 2) native dynamic import only if that fails. Linking goes first because the PROS page's
  //    Content Security Policy blocks script loads from esm.sh, so a native import there only logs a CSP error.
  async function loadEsm(url, ok, what) {
    const errs = [];
    try { const m = await linkEsm(url); if (ok(m)) return m; errs.push(`link: no ${what}`); }
    catch (e) { errs.push(`link: ${e.message}`); }
    try { const m = await import(url); if (ok(m)) return m; errs.push(`import: no ${what}`); }
    catch (e) { errs.push(`import: ${e.message}`); }
    throw new Error(`${what} did not load (${errs.join(' | ')})`);
  }
  let parquetLibP = null;
  function loadParquetLib() {
    if (parquetLibP) return parquetLibP;
    parquetLibP = loadEsm(cfg.parquetLibUrl,
      m => m && (typeof m.parquetWrite === 'function' || typeof m.parquetWriteBuffer === 'function'), 'Parquet writer');
    parquetLibP.catch(() => { parquetLibP = null; });         // retry on the next run
    return parquetLibP;
  }

  // ── zstd compressor ──
  // The wasm binary is downloaded with GM_xmlhttpRequest (not blocked by the page's security policy) and handed to
  // init() as bytes; if init() wants a URL instead, a blob: URL of the same bytes, then the plain URL, are tried.
  // A compress → decompress round trip must give the input back before ZSTD is used.
  let zstdP = null;
  function loadZstd() {
    if (zstdP) return zstdP;
    zstdP = (async () => {
      const z = await loadEsm(cfg.zstdLibUrl,
        m => m && typeof m.init === 'function' && typeof m.compress === 'function', 'zstd compressor');
      const errs = [];
      const works = () => {
        const probe = new TextEncoder().encode('zstd round trip check '.repeat(50));
        const back = z.decompress(z.compress(probe, cfg.zstdLevel));
        return back && back.length === probe.length && back.every((b, i) => b === probe[i]);
      };
      for (const url of cfg.zstdWasmUrls) {
        let bytes = null;
        try {
          const r = await gmReq('GET', url, { headers: { Accept: '*/*' }, responseType: 'arraybuffer' });
          if (r.status < 200 || r.status >= 300 || !r.response) { errs.push(`HTTP ${r.status} on ${url}`); continue; }
          bytes = new Uint8Array(r.response);
        } catch (e) { errs.push(e.message); continue; }
        const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/wasm' }));
        try {
          for (const [how, arg] of [['bytes', bytes], ['blob', blobUrl], ['url', url]]) {
            try { await z.init(arg); if (works()) return z; errs.push(`${how}: round trip failed`); }
            catch (e) { errs.push(`${how}: ${e?.message || e}`); }
          }
        } finally { URL.revokeObjectURL(blobUrl); }
      }
      throw new Error(`zstd wasm did not start (${errs.join(' | ')})`);
    })();
    zstdP.catch(() => { zstdP = null; });                     // retry on the next run
    return zstdP;
  }
  async function linkEsm(entry) {
    const done = new Map();
    const load = async (url, depth) => {
      if (done.has(url)) return done.get(url);
      if (depth > 25) throw new Error('module chain too deep');
      const exp = {};
      done.set(url, exp);
      const r = await gmReq('GET', url, { headers: { Accept: '*/*' } });
      if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status} on ${url}`);
      const base = r.finalUrl || url;
      let src = r.responseText;
      const abs = s => new URL(s, base).href;
      const deps = [], tail = [];
      const dep = s => { const u = abs(s); let k = deps.findIndex(d => d === u); if (k < 0) { deps.push(u); k = deps.length - 1; } return `__m[${k}]`; };
      const names = s => s.split(',').map(x => x.trim()).filter(Boolean).map(x => x.split(/\s+as\s+/));
      src = src
        .replace(/\bimport\.meta\.url\b/g, JSON.stringify(base))
        .replace(/\bexport\s*\*\s*from\s*["']([^"']+)["'];?/g, (_, s) => { tail.push(`__star(${dep(s)});`); return ''; })
        .replace(/\bexport\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/g, (_, l, s) => {
          const m = dep(s); names(l).forEach(([a, b]) => tail.push(`__exp[${JSON.stringify(b || a)}]=${m}[${JSON.stringify(a)}];`)); return ''; })
        .replace(/\bimport\s*\*\s*as\s+([\w$]+)\s*from\s*["']([^"']+)["'];?/g, (_, n, s) => `const ${n}=${dep(s)};`)
        .replace(/\bimport\s*([\w$]+)\s*,\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/g, (_, d, l, s) => {
          const m = dep(s); return `const ${d}=${m}.default,{${names(l).map(([a, b]) => b ? `${a}:${b}` : a).join(',')}}=${m};`; })
        .replace(/\bimport\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/g, (_, l, s) =>
          `const {${names(l).map(([a, b]) => b ? `${a}:${b}` : a).join(',')}}=${dep(s)};`)
        .replace(/\bimport\s+([\w$]+)\s+from\s*["']([^"']+)["'];?/g, (_, n, s) => `const ${n}=${dep(s)}.default;`)
        .replace(/\bimport\s*["']([^"']+)["'];?/g, (_, s) => { dep(s); return ''; })
        .replace(/\bexport\s*\{([^}]*)\};?/g, (_, l) => { names(l).forEach(([a, b]) => tail.push(`__exp[${JSON.stringify(b || a)}]=${a};`)); return ''; })
        .replace(/\bexport\s+default\s+/g, '__exp.default=')
        .replace(/\bexport\s+(async\s+function\*?|function\*?|class|const|let|var)\s+([\w$]+)/g, (_, k, n) => { tail.push(`__exp[${JSON.stringify(n)}]=${n};`); return `${k} ${n}`; });
      const mods = [];
      for (const u of deps) mods.push(await load(u, depth + 1));
      const star = m => { for (const k of Object.keys(m)) if (k !== 'default' && !(k in exp)) exp[k] = m[k]; };
      new Function('__m', '__exp', '__star', `"use strict";\n${src}\n;${tail.join('\n')}`)(mods, exp, star);
      return exp;
    };
    return load(entry, 0);
  }

  // ── CSV → columns (raw strings, so codes like '0800' keep their leading zero) ──
  const pqYield = () => new Promise(r => setTimeout(r, 0));          // keep the page responsive on big files
  async function parseCsvRaw(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const nl = text.indexOf('\n'), head = text.slice(0, nl < 0 ? text.length : nl);
    const delim = [',', ';', '\t'].map(d => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const D = delim.charCodeAt(0), n = text.length, rows = [];
    let row = [], f = '', i = 0, q = false;
    while (i < n) {
      const c = text.charCodeAt(i);
      if (q) {
        if (c === 34) { if (text.charCodeAt(i + 1) === 34) { f += '"'; i += 2; } else { q = false; i++; } continue; }
        const j = text.indexOf('"', i);
        if (j < 0) { f += text.slice(i); i = n; } else { f += text.slice(i, j); i = j; }
        continue;
      }
      if (c === 34 && f === '') { q = true; i++; continue; }
      if (c === D) { row.push(f); f = ''; i++; continue; }
      if (c === 10 || c === 13) {
        row.push(f); f = '';
        if (!(row.length === 1 && row[0] === '')) rows.push(row);
        row = [];
        if ((rows.length & 16383) === 0) await pqYield();
        if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
        i++; continue;
      }
      let j = i;
      while (j < n) { const d = text.charCodeAt(j); if (d === D || d === 10 || d === 13 || d === 34) break; j++; }
      if (j === i) { f += text[i]; i++; } else { f = f === '' ? text.slice(i, j) : f + text.slice(i, j); i = j; }
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return { header: rows[0] || [], rows: rows.slice(1) };
  }

  // Column types: DATE (name contains 'date', one consistent format), INT32, DOUBLE, else STRING. Empty → null.
  // Numbers with a leading zero ('0800') stay text, so codes keep their exact form.
  const pqNum = v => {
    const c0 = v.charCodeAt(0), k = c0 === 45 ? 1 : 0;                  // '-'
    if (v.length > k + 1 && v.charCodeAt(k) === 48 && v.charCodeAt(k + 1) !== 46) return NaN;   // '0…' not '0.'
    const x = Number(v);
    return v.charCodeAt(0) === 43 || /[xXboO_ ]/.test(v) ? NaN : x;    // no '+5', hex, binary, octal
  };
  async function csvToColumns(csvString) {
    const { header, rows } = await parseCsvRaw(csvString);
    const seen = new Map();
    const names = header.map((h, i) => {
      let nm = String(h || '').trim() || `col_${i + 1}`;
      const k = nm.toLowerCase();
      if (seen.has(k)) { seen.set(k, seen.get(k) + 1); nm = `${nm}_${seen.get(k)}`; } else seen.set(k, 1);
      return nm;
    });
    const out = [];
    for (let c = 0; c < names.length; c++) {
      await pqYield();
      const name = names[c], n = rows.length;
      const raw = new Array(n);
      let nVal = 0;
      for (let i = 0; i < n; i++) {
        const v = rows[i][c];
        const s = v == null ? '' : (v.length && (v.charCodeAt(0) <= 32 || v.charCodeAt(v.length - 1) <= 32) ? v.trim() : v);
        raw[i] = s === '' ? null : s;
        if (s !== '') nVal++;
      }
      if (!nVal) { out.push({ name, type: 'STRING', data: raw }); continue; }
      if (/date/i.test(name)) {
        try {
          const uniq = [...new Set(raw.filter(v => v != null))];
          const fmt = detectDateFormat(uniq).format, memo = new Map();
          for (const u of uniq) { const d = parseDateUsingFormat(u, fmt); if (!d) throw 0; memo.set(u, new Date(d + 'T00:00:00Z')); }
          out.push({ name, type: 'DATE', data: raw.map(v => v == null ? null : memo.get(v)) });
          continue;
        } catch { /* not a clean date column */ }
      }
      const num = new Array(n);
      let allNum = true, allInt = true;
      for (let i = 0; i < n; i++) {
        const v = raw[i];
        if (v == null) { num[i] = null; continue; }
        const x = pqNum(v);
        if (!Number.isFinite(x)) { allNum = false; break; }
        if (allInt && !(Number.isInteger(x) && Math.abs(x) < 2147483648 && !/[.eE]/.test(v))) allInt = false;
        num[i] = x;
      }
      out.push(allNum ? { name, type: allInt ? 'INT32' : 'DOUBLE', data: num } : { name, type: 'STRING', data: raw });
    }
    return out;
  }
  const PQ_SCHEMA = {
    STRING: { type: 'BYTE_ARRAY', converted_type: 'UTF8' },
    INT32:  { type: 'INT32' },
    DOUBLE: { type: 'DOUBLE' },
    DATE:   { type: 'INT32', converted_type: 'DATE' },
  };
  async function columnsToParquet(cols, meta) {
    const lib = await loadParquetLib();
    const schema = [{ name: 'root', num_children: cols.length },
      ...cols.map(c => ({ name: c.name, repetition_type: 'OPTIONAL', ...PQ_SCHEMA[c.type] }))];
    const columnData = cols.map(c => ({ name: c.name, data: c.data }));
    // Codec: ZSTD when the compressor loads, else Snappy (the file is saved either way; fallbackReason says why)
    let codec = 'SNAPPY', compressors, fallbackReason = '';
    if (cfg.codec === 'ZSTD') {
      try {
        const z = await loadZstd();
        codec = 'ZSTD';
        compressors = { ZSTD: input => z.compress(input, cfg.zstdLevel) };
      } catch (e) {
        fallbackReason = e.message;
        console.warn('[RM AI] zstd not available, using Snappy:', e);
      }
    }
    const kvMetadata = Object.entries({ ...(meta || {}), compression: codec === 'ZSTD' ? `ZSTD level ${cfg.zstdLevel}` : codec })
      .map(([key, value]) => ({ key, value: String(value) }));
    const opts = { columnData, schema, kvMetadata, codec, ...(compressors ? { compressors } : {}) };
    let buffer;
    if (typeof lib.ByteWriter === 'function' && typeof lib.parquetWrite === 'function') {
      const writer = new lib.ByteWriter();
      lib.parquetWrite({ writer, ...opts });
      buffer = writer.getBuffer();
    } else buffer = lib.parquetWriteBuffer(opts);
    return { buffer, codec, fallbackReason };
  }
  const codecLabel = (codec, why) => codec === 'ZSTD' ? `ZSTD level ${cfg.zstdLevel}` : `${codec}${why ? ' (zstd failed to load: see console)' : ''}`;

  // ── SharePoint REST ──
  const spQ = s => encodeURI(String(s).replace(/'/g, "''")).replace(/#/g, '%23');
  function spCheck(r, step) {
    const head = (r.finalUrl || '') + String(r.responseText || '').slice(0, 200);
    if (r.status === 200 && /login\.microsoftonline|<html/i.test(head))
      throw new Error(`${step}: SharePoint asked for sign-in. Open ${cfg.siteUrl} in this browser, sign in, then run again.`);
    if (r.status < 200 || r.status >= 300) {
      let msg = '';
      try { const j = JSON.parse(r.responseText); msg = j?.['odata.error']?.message?.value || j?.error?.message?.value || ''; } catch { }
      throw new Error(`${step}: HTTP ${r.status} ${msg || r.statusText || ''}`.trim());
    }
    try { return JSON.parse(r.responseText); } catch { return null; }
  }
  async function spFileExists(folder, name) {
    const r = await gmReq('GET', `${cfg.siteUrl}/_api/web/GetFileByServerRelativeUrl('${spQ(`${folder}/${name}`)}')?$select=Exists,Length`);
    if (r.status === 404) return false;
    const j = spCheck(r, 'Check file');
    return j?.Exists !== false;
  }
  async function spUpload(folder, name, buffer) {
    const ctx = spCheck(await gmReq('POST', `${cfg.siteUrl}/_api/contextinfo`), 'Get upload token');
    if (!ctx?.FormDigestValue) throw new Error('Get upload token: no token in the reply');
    const url = `${cfg.siteUrl}/_api/web/GetFolderByServerRelativeUrl('${spQ(folder)}')/Files/add(url='${spQ(name)}',overwrite=false)`;
    return spCheck(await gmReq('POST', url, {
      headers: { 'X-RequestDigest': ctx.FormDigestValue, 'Content-Type': 'application/octet-stream' },
      data: new Blob([buffer], { type: 'application/octet-stream' }),
    }), 'Upload');
  }

  // Unified CSV of one run → Parquet in SharePoint (skipped when today's file for this OD exists)
  async function saveDownload(csvString, origin, destination) {
    if (!cfg.enabled || !csvString) return;
    const clean = s => String(s || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'NA';
    const day = new Date().toLocaleDateString('en-CA');                 // download date, local YYYY-MM-DD
    const name = `${clean(origin)}_${clean(destination)}_${day}.parquet`;
    try {
      if (await spFileExists(cfg.folder, name)) { console.log('[RM AI] SharePoint: already there, skipped', name); return; }
      toast(`Saving ${name} to SharePoint…`, 'info', 0);
      await new Promise(r => setTimeout(r, 50));                         // let the toast paint before the heavy part
      const t0 = performance.now();
      const cols = await csvToColumns(csvString);
      const nRows = cols[0]?.data.length || 0;
      const { buffer: buf, codec, fallbackReason } = await columnsToParquet(cols, {
        source: 'PROS historical_downloadAllCSVs (unified CSV, unfiltered)', origin, destination, download_date: day,
        created_utc: new Date().toISOString(), script: `Historical Forecast - AI Starter ${uiVersion}`, rows: nRows });
      const bytes = buf.byteLength;
      if (bytes > cfg.maxBytes) throw new Error(`file is ${(bytes / 1048576).toFixed(0)} MB, above the ${cfg.maxBytes / 1048576} MB single-upload limit`);
      const up = await spUpload(cfg.folder, name, buf);
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      console.log('[RM AI] SharePoint: saved', up?.ServerRelativeUrl || name, { rows: nRows, cols: cols.map(c => `${c.name}:${c.type}`), bytes, codec, secs });
      toast(`Saved to SharePoint: ${name}\n${nRows.toLocaleString()} rows · ${cols.length} columns · ${(bytes / 1048576).toFixed(1)} MB · ${codecLabel(codec, fallbackReason)}`, 'ok');
    } catch (e) {
      // Another tab saving the same file at the same time → 'already exists' is fine
      if (/already exists/i.test(e.message)) { console.log('[RM AI] SharePoint: already there', name); toast(`Already in SharePoint: ${name}`, 'info'); return; }
      console.error('[RM AI] SharePoint save failed', e);
      toast(`Could not save ${name} to SharePoint:\n${e.message}`, 'error', 20000);
    }
  }

  // ── Public API ──
  function useOpts(opts) {
    toast = typeof opts?.toast === 'function' ? opts.toast : defaultToast;
    uiVersion = opts?.uiVersion != null ? String(opts.uiVersion) : '';
  }
  async function save(csvString, origin, destination, opts) {
    useOpts(opts);
    try { await saveDownload(csvString, origin, destination); }
    catch (e) { console.error('[RM AI] SharePoint save failed', e); }   // saveDownload already reports; never reject
  }
  async function selfTest(opts) {
    useOpts(opts);
    const name = `parquet_selftest_${new Date().toISOString().replace(/[:.]/g, '-')}.parquet`;
    try {
      toast(`Parquet test (rm-parquet-sp ${VERSION}): loading the writer…`, 'info', 0);
      const cols = await csvToColumns('Departure Date,Departure Time,DCP,Final Lambda Seasonal,POS\n2026-12-07,0800,1,12.5,PT\n2026-12-08,0800,2,,GB\n2026-12-09,1430,3,7.25,PT\n');
      const { buffer: buf, codec, fallbackReason } = await columnsToParquet(cols, { test: 'yes' });
      await spUpload(cfg.folder, name, buf);
      toast(`Parquet test OK: ${name}\n(${buf.byteLength} bytes; ${codecLabel(codec, fallbackReason)}; ${cols.map(c => `${c.name}: ${c.type}`).join(', ')})` +
        (fallbackReason ? `\nzstd: ${fallbackReason}` : ''), 'ok', 20000);
    } catch (e) {
      console.error('[RM AI] Parquet test failed', e);
      toast(`Parquet test FAILED:\n${e.message}`, 'error', 30000);
    }
  }
  return Object.freeze({ VERSION, configure, config: () => ({ ...cfg, zstdWasmUrls: [...cfg.zstdWasmUrls] }),
    save, selfTest, csvToColumns, columnsToParquet });
})();
