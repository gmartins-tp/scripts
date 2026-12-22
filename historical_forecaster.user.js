// ==UserScript==
// @name         Historical Forecast - AI Starter
// @namespace    http://tampermonkey.net/
// @version      0.46.0
// @description  ForecastIQ: validate system and influenced forecasts (Alpha + Lambda) with statistical seasonality models, machine-learning week clusters and a local AI assistant. Runs in the browser; no external server.
// @author       Gil Martins
// @match        https://prod-rm.tp.proscloud.com/market/forecast/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/alasql/4.23.5/alasql.min.js
// @require      https://cdn.jsdelivr.net/npm/chart.js@4.6.3/dist/chart.umd.min.js
// @require      https://cdn.jsdelivr.net/npm/chartjs-adapter-date-fns@3.0.0/dist/chartjs-adapter-date-fns.bundle.min.js
// @require      https://cdn.jsdelivr.net/npm/date-holidays@3/dist/umd.min.js
// @require      https://raw.githubusercontent.com/gmartins-tp/scripts/refs/heads/main/engine/stR.js?v=1.4.0
// @require      https://raw.githubusercontent.com/gmartins-tp/scripts/refs/heads/main/engine/rm-local-engine.js?v=1.4.0
// @require      https://raw.githubusercontent.com/gmartins-tp/scripts/refs/heads/main/engine/rm-parquet-sp.js?v=1.1.0
// @downloadURL  https://github.com/gmartins-tp/scripts/raw/refs/heads/main/historical_forecaster.user.js
// @updateURL    https://github.com/gmartins-tp/scripts/raw/refs/heads/main/historical_forecaster.user.js
// @noframes
// @grant unsafeWindow
// @grant GM_deleteValue
// @grant GM_listValues
// @grant GM_getValue
// @grant GM_setValue
// @grant GM_xmlhttpRequest
// @grant GM_registerMenuCommand
// @grant GM_info
// @connect tapnet.sharepoint.com
// @connect esm.sh
// @connect cdn.jsdelivr.net
// @connect huggingface.co
// @connect hf.co
// @connect raw.githubusercontent.com
// ==/UserScript==

// ─── ForecastIQ (was: Historical Forecast - AI Starter) ─────────────────────
// 0.45.1 (Local)
//  - Hide experimental AI by default; set ENABLE_EXPERIMENTAL_AI to true to restore it.
//
// 0.45.0 (Local)
//  - Compare methods, step 2: Weekly Seasonality chart gets the same band (lowest → highest Historical Mean of the
//    methods, per ISO week) and a dotted median line, in the chosen scale (Absolute / Relative).
//  - Season agreement (always on the Relative scale, so it is comparable across series): per ISO week, highest −
//    lowest relative effect of the methods; P90 over the weeks → green < AGREE_SEAS_GREEN ≤ amber ≤ AGREE_SEAS_RED
//    < red. Methods that put the peak week or the low week more than AGREE_PEAK_TOL_WEEKS apart → red.
//  - Chip on the Weekly Seasonality chart; the Time Series chip now shows the worse of trend and season agreement.
//
// 0.44.5 (Local)
//  - Renamed in the UI: STL · line 1 → STL · adaptive season, STL · line 0 (flat) → STL · stable season,
//    End extension → End correction. Labels only: settings, engine payload and cache keys are unchanged.
//
// 0.44.4 (Local)
//  - Compare methods: a tick per method ("Use in comparison") to leave out a method that is clearly wrong. Excluded
//    methods are not in the band, the median or the agreement score; the chip says how many were excluded.
//    Kept when switching method in the box; reset when a new result is opened (wrong for one market ≠ wrong for all).
//
// 0.44.3 (Local)
//  - Decomposition box: choosing a method or End extension that is already cached shows it at once (no "Open cached"
//    button). The button only appears as "Run" when the choice has not been run yet. The box stays open after the
//    switch, so you can click through the cached methods.
//
// 0.44.2 (Local)
//  - Changing the decomposition (Run or Open cached) keeps Analysis type, DCP, Departure time and Expand: the new
//    result opens on the same series. A choice that does not exist in the new result falls back to the default.
//
// 0.44.1 (Local)
//  - Update check also runs when the viewer opens (at most every UPDATE_CHECK_VIEWER_MS = 5 min), and the update pill
//    is redrawn when the check finishes (before: only the page-load check, max every 30 min, and the pill could miss it).
//  - Console line after every check: what version.json / the script header said, so a stale version.json is easy to spot.
//
// 0.44.0 (Local)
//  - Decomposition box › "Compare methods": the five settings (STL line 1 / line 1 + ext / line 0 / line 0 + ext / STR)
//    drawn together on the Time Series chart as a green band (lowest → highest trend) and a dotted median trend.
//    Uses the results already cached today; "Run missing" runs the others one after the other (each cached on its own).
//  - Agreement chip next to "Avg Influence": spread of the method trends over the last AGREE_WINDOW_DAYS of history,
//    divided by max(median trend level, IQR of the last year's actuals); P75 of that → green < AGREE_GREEN ≤ amber ≤
//    AGREE_RED < red. Needs AGREE_MIN_METHODS methods; < 2 years of history → green capped at amber. Names the method
//    that causes most of the spread, and compares the influence with the spread (clear / borderline / unclear).
//  - Choice kept across reloads (Time Series options storage). Weekly Seasonality band: not yet.
//
// 0.43.1 (Local)
//  - Decomposition ⓘ texts rewritten in plain language for readers without a statistics background.
//
// 0.43.0 (Local)
//  - Decomposition box: an ⓘ next to STL line 1, STL line 0, STR and End extension. Hover (or click to pin) shows
//    what the method does, pros, cons and when to use it. The popup opens beside the box (under the box if the window
//    is too narrow) and stays inside the window.
//
// 0.42.0 (Local)
//  - Viewer header shows a small "ForecastIQ x.y.z available · Update" pill whenever a newer version is published,
//    also after the page banner was closed with × (the page banner still snoozes for 8 h).
//
// 0.41.1 (Local)
//  - @name back to "Historical Forecast - AI Starter": the script manager identifies an installed script by @name +
//    @namespace, so a new @name could install a second copy instead of updating. Everything users see stays ForecastIQ.
//    Do not change @name or @namespace.
//
// 0.41.0 (Local)
//  - Renamed to "ForecastIQ: statistical seasonality & influence review" (@name, button, viewer title, notices,
//    update banner). @namespace, file URLs and storage keys unchanged, so settings and cache carry over.
//
// 0.40.0 (Local)
//  - Decomposition moved from the header to an options box at the left of the controls bar (visible on every tab):
//    STL line 1 / STL line 0 / STR + End extension (STL only), each marked "in use", "✓ cached" or "— not run";
//    one button: Open cached (instant) or Run (Alpha + Lambda). Progress and errors inside the box; a dot on the
//    button while running (amber) or after a failed run (red). The header keeps a read-only "Model" chip.
//  - Each decomposition setting is cached on its own: switching and back opens the cached result instead of running.
//  - STR never uses End extension (greyed out; cache key '_str').
//  - The main button always runs the default (STL line 1, no End extension); other settings only from the viewer.
//    STL_REMEMBER_CHOICE = true restores "use the last choice".
//
// 0.38.1 (Local)
//  - Update check reads one small file, engine/version.json {"latest", "min", "message"} (replaces min-version.json);
//    if it is missing, the published script's @version is read as before.
//  - A min above the published version is not enforced (no lockout when version.json is pushed before the script).
//  - Version compare ignores a leading 'v' and spaces. Clock moved back no longer stops the checks.
//  - No successful check for 7 days (UPDATE_OFFLINE_GRACE_DAYS) → red banner, AI button disabled until a check succeeds.
//
// 0.38.0 (Local)
//  - Update check: on page load (max every 30 min) reads the @version of the published script; newer → banner with
//    "Update now" (× = remind in 8 h). Optional engine/min-version.json {"min": "x.y.z", "message": "…"}: an installed
//    version below min gets a red banner that cannot be closed and the AI button is disabled. Menu: "Check for updates now".
//
// 0.37.0 (Local)
//  - Parquet → SharePoint export moved to rm-parquet-sp.js (new @require, defines RMParquetSP). Same behaviour and
//    files; settings now in PARQUET_SP_CONFIG. Needs rm-parquet-sp.js 1.0.x.
//  - Libraries now load from the engine/ folder of github.com/gmartins-tp/scripts, pinned with ?v=.
//
// 0.36.0 (Local)
//  - STL settings › Seasonal fit has a third option: STR (AutoSTRAsync). The two yearly stages (daily period 365,
//    weekly period 52) are fitted with stR.AutoSTRAsync (Seasonal-Trend decomposition using Regression, lambdas by
//    cross-validation) instead of STL. Works with End extension. Slower than STL; a series where STR fails uses STL.
//    Needs stR.js (new @require, before the engine) and rm-local-engine.js 1.4.x. Cache suffix '_str'.
//
// 0.35.0 (Local)
//  - Auto YoY pattern now comes straight from the Weekly Seasonality chart's Historical Mean (same series, same
//    ISO week, same scale as the chart's Absolute / Relative toggle):
//      Absolute: forecast = trend forecast + Historical Mean of the ISO week
//      Relative: forecast = trend forecast × (1 + Historical Mean of the ISO week)
//    Read back the engine's way (÷ weekday factor − trend forecast, mean per ISO week), the amber line gives exactly the
//    blue Historical Mean. Amber band = Historical Mean ± 1σ (the blue band; hidden when the chart hides it).
//    ALL uses the ALL series' own table, like the chart. No holiday alignment (the chart has none either).
//  - The Absolute / Relative toggle also redraws the Time Series.
//  - Removed: median of up to 3 years and its settings (YOY_MAX_YEARS / YOY_ONE_YEAR_SHRINK).
//
// 0.34.0 (Local)
//  - Auto YoY pattern simplified: forecast = trend forecast × median of up to 3 past-year ratios
//    (actual ÷ weekday factor ÷ historical trend, holiday-aligned, else nearest same weekday). Missing years are skipped
//    (2 years → their average; 1 year → ratio shrunk halfway to 1; none → no point). Amber band only where ≥ 2 years.
//  - Removed: additive vs multiplicative backtest, Adaptive option (year weights, recent-gap carry-over, 8-week check)
//    and their YOY_A_* / YOY_B_* settings. New settings: YOY_MAX_YEARS / YOY_ONE_YEAR_SHRINK.
//
// 0.33.0 (Local)
//  - STL settings in the header bar of the viewer: Seasonal fit (Line = seasonal_deg 1, as before; Flat = seasonal_deg 0)
//    and End extension (forecast/backcast both ends before the yearly STL, then cut off). They act on the two yearly
//    STL stages only (daily STL period 365, weekly STL 52). ⟳ Recalculate runs Alpha + Lambda again on the same rows
//    (no new download) and reopens the viewer. The choice is saved (GM key hf_stl_settings) and used by the next runs;
//    each setting has its own cache entry, so switching back to a cached setting opens instantly.
//    Needs rm-local-engine.js 1.2.x.
//
// 0.32.1 (Local)
//  - ✨ Ask AI: three more lookups the model can call — deviations (forecast weeks outside the historical normal of their
//    ISO week, trend removed, all series), clusters (Week Clusters maths: where the influence changes a week's Lambda/Alpha
//    group, and forecast weeks in a group that is rare for that week in past years) and demand_profile (DCP Demand Profile
//    for one departure week / dates, or a scan for DCPs outside the historical range). ⚡ Brief me adds deviations.
//
// 0.32.0 (Local)
//  - New tab ✨ Ask AI (TEST): a conversation about the loaded market. The local model picks lookups coded in the script
//    (priorities, one series, one week, by departure time, by DCP, holidays, quality), the script runs them, and the model
//    answers with the places to act first and what to do. ⚡ Brief me = priorities + holiday weeks in one go.
//    Series in answers open the series; weeks ask a follow-up; follow-up suggestions; Stop; 👍/👎 in the test log.
//  - Qwen models load with an 8k context window. The AI test log has a "question" column.
//
// 0.31.0 (Local)
//  - Influence Triage: ✨ local AI assistant (TEST). WebLLM runs a small model on the graphics card (WebGPU); nothing leaves
//    the browser. ✨ Explain on a row sends the script's fact sheet (influence, z per week, verdict, quality, holidays,
//    other metric) and shows keep / review / reduce with reasons; numbers not in the facts are flagged ⚠.
//    👍/👎 + "Export test log" (CSV) to compare with your own decisions. Model choice and language are remembered.
//
// 0.30.9 (Local)
//  - DCP Demand Profile: LAMBDA / ALPHA label (light grey) and the series-quality strip on one line.
//
// 0.30.8 (Local)
//  - Time Series ⚙: borderless gear icon; the options box opens to the left of the cog and is kept inside the window
//    (no longer cut by the chart box).
//
// 0.30.7 (Local)
//  - Time Series: Weighted average, Auto YoY pattern, Adaptive and Holidays moved into a ⚙ options popup.
//    The choices are saved in Tampermonkey storage (GM_setValue, key hf_ts_options) and reused next time.
//
// 0.30.6 (Local)
//  - DCP Demand Profile: one shared legend above the Lambda and Alpha charts; a click shows/hides that line in both.
//
// 0.30.5 (Local)
//  - DCP Demand Profile: Lambda and Alpha charts shown together (65% height each); no Analysis Type selector on this tab.
//  - DCP Demand Profile: Departure Time moved between "Departure dates" and "Scale"; dates, departure time and scale drive both charts.
//
// 0.30.4 (Local)
//  - DCP Demand Profile: the Departure Week dropdown is replaced by a date-range calendar (weeks start on Monday).
//    Click a start and an end day, the same day twice for one day, or the week number for that whole ISO week
//    (★ = influenced forecast week). ◀ ▶ move the selection by its own length. One whole ISO week gives the same
//    result as before (history = same ISO week in previous years); any other range compares with the same weekdays
//    one, two, … years back. Values are the mean over the selected dates.
// 0.30.3 (Local)
//  - Time Series: legend removed from the top of the chart. A 'Variables' button (status strip, before 'How to read
//    this') opens a list of every line/dot series with a checkbox to show or hide it, plus Show all / Hide all.
//    Choices apply to every Time Series chart (also expand mode) and are kept when the DCP / departure changes.
// 0.30.2 (Local)
//  - Weekly seasonality: Forecast Derived line drawn on top of Influenced Derived.
// 0.30.1 (Local)
//  - SharePoint Parquet files are now ZSTD-compressed (was Snappy). Compressor: @bokuweb/zstd-wasm (ESM + wasm,
//    loaded at run time, checked with a round trip). If it cannot load, the file is still saved with Snappy and the
//    toast says so. Toast and menu test show the codec. Settings: PARQUET_CODEC / ZSTD_LEVEL / ZSTD_*_URL.
//  - ES modules are linked from their downloaded text first (native import second): no more CSP errors on PROS.
// 0.30.0 (Local)
//  - Each run that downloads data saves the unified CSV (all DCPs / POS / columns) as Parquet to SharePoint:
//    SP_FOLDER/{origin}_{destination}_{YYYY-MM-DD}.parquet, only if not there yet. Writer: hyparquet-writer (ESM,
//    loaded at run time). Types: DATE, INT32, DOUBLE, STRING (codes keep leading zeros). Tampermonkey menu has a
//    3-row test. Settings: SP_* / PARQUET_LIB_URL.
// 0.29.1 (Local)
//  - Holiday markers: moving holidays (Easter-based, nth weekday, lunar) get a circle around the triangle; popup says so.
// 0.29.0 (Local)
//  - Time Series: holiday markers along the top (POS calendar from date-holidays), history filled / future outlined.
//    Colour = relevance read from the series (peak of actual vs trend near the holiday vs the 3 weeks around it,
//    median over past years). Hover → dates, relevance and per-year peak. Tick 'Holidays'. Settings: HOL_MARK_*.
// 0.28.1 (Local)
//  - Adaptive YoY › year weights now work with under 3 years of history (the 3-year sign test could never run on
//    PROS data). 2-year test: latest year vs the one before, shuffle test of the week-by-week gap (p < 0.01 and gap ≥ 3×
//    week-to-week noise). Legend shows the test result when it does not trigger. Settings: YOY_A2_*.
// 0.28.0 (Local)
//  - Auto YoY pattern › Adaptive (on by default): A = past years weighted by how well they match the latest year, only
//    when the change is significant (sign test) or older years drift; years before an engine regime shift ~0.
//    B = recent gap (last 4 weeks vs trend + pattern) carried into the first forecast days, fading at the speed learnt
//    from the series' history. Legend shows weights, gap and a check on the last 8 weeks. Settings: YOY_A_* / YOY_B_*.
//  - Legend text fixed ('pattern(… ;;').
// 0.27.3 (Local)
//  - Highlight weekday: Trend / Trend Forecast now come from the engine run again on that weekday's rows only
//    (once per type and weekday, in the background; status next to the selector). No more rescaling.
//  - Results keep the engine input rows (cache version v15: older cached results are recalculated once).
// 0.27.2 (Local)
//  - Time Series › Highlight weekday: also plots that weekday's own lines: Trend and Trend Forecast
//    and dashed smoothed Actual / System Forecast (same method, that weekday only, window in weeks).
// 0.27.1 (Local)
//  - Fix: automatic Path choice (no Path filter) now uses the POS, passenger type, compartment and day-of-week filters.
//  - Fix: opening a new result / leaving the page cleans up the previous window (charts, observers, listeners, pop-out).
//  - Fix: demand curves with several Paths selected (lambdas added up instead of an error); errors shown in the popup.
//  - Fix: backend dates read one way everywhere (UTC midnight, time part ignored).
//  - Fix: YoY line uses the same 'same day last year' rule as hover marks and the demand popup.
//  - Fix: Esc-to-stop-drawing listener no longer piles up; works in the pop-out window.
//  - Fix: implied P0 ≤ 0 ignored; P0 spread check guarded.
//  - Quadrant: points drawn on one canvas with one hover listener (was one SVG circle + 2 listeners per point).
//  - Fix: window drag ends on pointer cancel / lost capture.
// 0.27.0 (Local)
//  - Holidays now come from the date-holidays library (@require), replacing the hand-written HOLIDAY_DEFS list.
//    Any POS country the library knows gets a calendar (public + bank holidays). Influence windows are set by rule kind
//    (Easter, Easter-based, nth weekday, fixed date, lunar) in HOL_WIN. If the library does not load: no holiday alignment.
// 0.26.0 (Local)
//  - The STL/YoY engine moved out of this file to rm-local-engine.js in github.com/gmartins-tp/scripts, loaded with @require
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

  // Show Ask AI, Influence Triage Explain, and AI assistant (test).
  const ENABLE_EXPERIMENTAL_AI = false;

  if (typeof Chart === 'undefined') {
    console.error('[RM AI] Chart.js not loaded. Ensure @require is in the metadata block.');
    return;
  }

  // Chart.js doesn't read CSS fonts – set them explicitly so modal & pop-out match
  Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  Chart.defaults.font.size = 11;
  Chart.defaults.color = '#475569';

  const UI_VERSION = '0.45.1-local';

  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // Heuristic thresholds for the reliability level. Tune on real ODs.
  const EXCLUDED_CAUTION_SHARE = 0.02;   // share of rows excluded (zero / invalid)
  const CLIPPED_CAUTION_SHARE  = 0.05;   // the backend always clips ~2% by design
  const SMOOTH_WINDOW_DAYS     = 8;     // centred mean on the time-series chart
  const SMOOTH_PASS2_DAYS = 4; // 2nd pass over the mean; 0 = off
  // Highlight weekday lines: one observation per week, so the smoothing window is this many times wider
  // (same number of observations per window as the all-days lines: 8 days → 8 weeks, 4 days → 4 weeks)
  const WEEKDAY_WINDOW_SCALE = 7;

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
  // Backend date ('YYYY-MM-DD…', any time part ignored) → UTC midnight in ms (NaN if unreadable)
  function dayMs(v) { const d = normDate(v); return d ? Date.parse(d + 'T00:00:00Z') : NaN; }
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
    const p0 = alpha * (1 - Math.log(lambda / dAlpha));
    return p0 > 0 ? p0 : null;                                  // P0 ≤ 0 is not a price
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
    for(const [date,dep,dcp,el,eli,rawDate] of demand.rows){const r = { el: +el || 0, eli: +eli || 0, a: 0, ai: 0, rawDate }, rk = `${date}|${dep}|${dcp}`;
      // Several Paths selected → one row per Path for the same date/dep/DCP: lambdas add up
      const prev = idx.get(rk);
      // (influenced falls back to system per Path, as for a single row)
      if (prev) { prev.eli = (prev.eli > 0 ? prev.eli : prev.el) + (r.eli > 0 ? r.eli : r.el); prev.el += r.el; }
      else idx.set(rk, { ...r });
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

  // ── Holidays: from the date-holidays library (any POS country it knows) ──
  // Used to compare like with like across years: a forecast day/week near a holiday is matched with the same
  // holiday in past years (same offset from it) instead of the same ISO week / nearest weekday.
  // The library (https://www.npmjs.com/package/date-holidays, loaded by @require) gives WHICH holidays apply and WHEN.
  // This file only decides HOW FAR each one influences demand, from the kind of rule:
  //   d = [days before, days after] of influence (day matching) · w = [first, last] week offset vs the holiday's
  //   week (week matching; null = fixed-date holiday, its ISO week barely moves so weeks are not re-keyed).
  const HDAY = 86400000;
  const HOL_TYPES = new Set(['public', 'bank']);                  // library holiday types that count
  const HOL_LANG = 'en';                                          // holiday names in tooltips
  const HOL_LIB = (() => {
    try {
      const H = typeof Holidays !== 'undefined' ? Holidays : (typeof window !== 'undefined' ? window.Holidays : undefined);
      const C = H && (H.default || H);
      return typeof C === 'function' ? C : null;
    } catch { return null; }
  })();
  if (!HOL_LIB) console.warn('[RM AI] date-holidays not loaded: no holiday alignment. Check its @require line.');
  const HOL_KNOWN = (() => { try { return HOL_LIB ? new HOL_LIB().getCountries('en') || {} : {}; } catch { return {}; } })();
  // Influence windows by rule kind (tune here). Easter −3 … +1 (Holy Thursday … Easter Monday) merge into one 'easter'.
  const HOL_EASTER_CORE = [-3, 1];
  const HOL_WIN = {
    easter:     { d: [9, 8], w: [-1, 1] },
    easterMon:  { d: [3, 1], w: [-1, 0] },                        // Whit Monday, Carnival Monday …
    easterTue:  { d: [4, 1], w: [0, 0] },                         // Carnival (Shrove Tuesday)
    easterThu:  { d: [1, 3], w: [0, 0] },                         // Ascension, Corpus Christi (long weekend)
    easterOther:{ d: [1, 1], w: [0, 0] },
    dowMon:     { d: [3, 0], w: [-1, 0] },                        // 'nth monday in …' (MLK, Labor Day, UK bank hols)
    dowThu:     { d: [2, 4], w: [0, 0] },                         // Thanksgiving
    dowOther:   { d: [1, 1], w: [0, 0] },
    lunar:      { d: [1, 1], w: [0, 0] },                         // Islamic / Hebrew / Chinese calendar holidays
    fixed:      { d: [0, 0], w: null },
  };
  // Time Series holiday markers: relevance = biggest peak/dip of actual vs trend (3-day mean, weekday-adjusted) near the
  // holiday, measured against the 3 weeks before and after it (median level, robust spread). Median over past years.
  const HOL_MARK_NEAR = 4;           // days added to each side of the holiday's influence window to look for the peak
  const HOL_MARK_BASE = 21;          // days each side (outside that) used as the normal level and spread
  const HOL_MARK_HIGH = 4.5;         // peak ≥ 4.5× normal spread → high relevance
  const HOL_MARK_MID = 3;            // ≥ 3× → medium; below → low (the largest of ~10 noisy days often reaches 2–2.5×)
  const HOL_MARK_MERGE = 2;          // holidays this many days apart or less share one marker (Christmas + Boxing Day)
  const HOL_FIXED_WIN = { '01-01': [1, 0], '12-25': [1, 1] };     // fixed dates with a wider day window
  const DOW_RX = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/;
  // One library holiday → { id (stable across years), anchor t (UTC ms), d, w, rank } or null
  function holClassify(h) {
    const rule = String(h.rule || '').toLowerCase().trim();
    const day = String(h.date || '').slice(0, 10);
    const t = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
    if (!Number.isFinite(t)) return null;
    const core = rule.split(/\s+(?:if|and if|since|prior to|in (?:even|odd) years|every)\b/)[0].trim();
    const em = /^(easter|orthodox)(?:\s+([+-]?\d+))?\b/.exec(core);
    if (em) {
      const off = em[2] ? +em[2] : 0;
      if (off >= HOL_EASTER_CORE[0] && off <= HOL_EASTER_CORE[1])
        return { id: em[1] === 'easter' ? 'easter' : 'orthodoxEaster', name: em[1] === 'easter' ? 'Easter' : 'Orthodox Easter',
                 t: t - off * HDAY, ...HOL_WIN.easter, rank: 0 };
      const dow = (new Date(t).getUTCDay() + 6) % 7;              // Mon = 0
      const win = dow === 0 ? HOL_WIN.easterMon : dow === 1 ? HOL_WIN.easterTue : dow === 3 ? HOL_WIN.easterThu : HOL_WIN.easterOther;
      return { id: `${em[1]}${off > 0 ? '+' : ''}${off}`, t, ...win, rank: 1 };
    }
    const fm = /^(?:julian\s+)?(\d{2}-\d{2})\b/.exec(core);
    if (fm && !DOW_RX.test(core)) return { id: `fix:${core}`, t, d: HOL_FIXED_WIN[fm[1]] || HOL_WIN.fixed.d, w: null, rank: 3 };
    const dm = DOW_RX.exec(core);
    if (dm) {
      const win = dm[1] === 'monday' ? HOL_WIN.dowMon : dm[1] === 'thursday' ? HOL_WIN.dowThu : HOL_WIN.dowOther;
      return { id: `dow:${core}`, t, ...win, rank: 2 };
    }
    return { id: `cal:${core}`, t, ...HOL_WIN.lunar, rank: 2 };    // lunar/other calendars: moves across years
  }
  // Holiday calendar = the POS of the loaded data (one POS is required). POS codes the library does not know → no holidays.
  const POS_ALIAS = { UK: 'GB' };
  const posHolCountry = pos => {
    const c = String(pos ?? '').trim().toUpperCase();
    const k = POS_ALIAS[c] || c;
    return HOL_KNOWN[k] ? k : null;
  };
  let holCountries = new Set();
  const holMemo = new Map();
  const holLibs = new Map();
  function setHolCountries(list) {
    holCountries = new Set(list);
    holMemo.clear();
  }
  const holSig = () => [...holCountries].sort().join(',');
  function holidaysInYear(y) {
    const k = `y|${y}|${holSig()}`;
    if (holMemo.has(k)) return holMemo.get(k);
    const byId = new Map();
    for (const c of holCountries) {
      let lib = holLibs.get(c);
      if (lib === undefined) {
        try { lib = HOL_LIB ? new HOL_LIB(c) : null; } catch (e) { console.warn('[RM AI] holidays for', c, e); lib = null; }
        holLibs.set(c, lib);
      }
      let list = [];
      try { list = lib ? lib.getHolidays(y, HOL_LANG) || [] : []; } catch (e) { console.warn('[RM AI] holidays', c, y, e); }
      for (const h of list) {
        if (h.substitute || !HOL_TYPES.has(h.type)) continue;     // substitute days follow their holiday
        const x = holClassify(h);
        if (!x) continue;
        const prev = byId.get(x.id);
        const dayStr = String(h.date || '').slice(0, 10);
        if (prev) {                                               // e.g. Good Friday + Easter Monday → one 'easter'
          if (!prev.cs.includes(c)) prev.cs.push(c);
          if (!prev.days.some(z => z.date === dayStr)) prev.days.push({ date: dayStr, name: h.name });
          continue;
        }
        byId.set(x.id, { id: x.id, name: x.name || h.name, t: x.t, d: x.d, w: x.w, y, rank: x.rank, cs: [c],
                         days: [{ date: dayStr, name: h.name }] });
      }
    }
    // order = priority when two overlap: Easter, other moving, fixed
    const out = [...byId.values()].sort((a, b) => a.rank - b.rank || a.t - b.t);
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
        if (off >= h.w[0] && off <= h.w[1]) { out = { key: `${h.id}${off >= 0 ? '+' : ''}${off}`, id: h.id, name: h.name, off }; break; }
      }
      if (out) break;
    }
    holMemo.set(k, out);
    return out;
  }
  const EASTER_WEEKS = { '-1': 'Week before Holy Week', '0': 'Holy Week', '1': 'Easter week' };
  const holWeekLabel = hk => !hk ? '' : hk.id === 'easter' ? EASTER_WEEKS[String(hk.off)]
    : `${hk.name}${hk.off ? ` ${hk.off > 0 ? '+' : '−'}${Math.abs(hk.off)}w` : ''}`;

  // Groups every series of one (type, departure time) by DCP and ISO year-week.
  function buildCurveIndex(store, dep, dcps) {
    const byDcp = {};
    const forecastWeeks = new Map();
    const fcDays = new Set();                 // departure dates with a system / influenced forecast (any DCP)
    let minDate = null, maxDate = null;       // all dates with data (any DCP)

    for (const dcp of dcps) {
      const d = store[`dcp${dcp}_${dep}`];
      const groups = new Map();
      const days = new Map();                 // 'YYYY-MM-DD' → { act: [], sys: [], inf: [] }
      byDcp[dcp] = { groups, days };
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
          let dy = days.get(ds);
          if (!dy) { dy = { act: [], sys: [], inf: [] }; days.set(ds, dy); }
          dy[field].push(v);
          if (!minDate || ds < minDate) minDate = ds;
          if (!maxDate || ds > maxDate) maxDate = ds;

          if (field !== 'act') {
            fcDays.add(ds);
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
    return { byDcp, weeks, fcDays, minDate, maxDate };
  }

  // ── Date-range selection for the DCP Demand Profile ──
  const CURVE_DAY = 86400000;
  const ymdOf = t => new Date(t).toISOString().slice(0, 10);
  const addDaysYmd = (ds, n) => ymdOf(Date.parse(ds + 'T00:00:00Z') + n * CURVE_DAY);
  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / CURVE_DAY);
  const mondayOf = ds => addDaysYmd(ds, -((new Date(ds + 'T00:00:00Z').getUTCDay() + 6) % 7));
  // { from, to } that is exactly one ISO week (Mon–Sun) → { key, year, week }, else null
  function curveSelWeek(sel) {
    if (!sel || mondayOf(sel.from) !== sel.from || daysBetween(sel.from, sel.to) !== 6) return null;
    const { year, week } = isoWeekYear(sel.from);
    return { key: `${year}-${week}`, year, week };
  }
  function curveSelLabel(sel) {
    if (!sel) return '';
    const w = curveSelWeek(sel);
    if (w) return `${w.year}-W${String(w.week).padStart(2, '0')} · ${sel.from} → ${sel.to}`;
    if (sel.from === sel.to) return `${sel.from} (${weekdayOf(sel.from).slice(0, 3)})`;
    return `${sel.from} → ${sel.to} (${daysBetween(sel.from, sel.to) + 1} days)`;
  }
  // Influenced = influenced forecast differs from the system forecast by > 1% on some DCP over the selected dates
  function curveSelInfluenced(index, sel) {
    return Object.values(index.byDcp).some(({ days }) => {
      const sys = [], inf = [];
      for (let ds = sel.from; ds <= sel.to; ds = addDaysYmd(ds, 1)) {
        const e = days?.get(ds);
        if (e) { sys.push(...e.sys); inf.push(...e.inf); }
      }
      if (!sys.length || !inf.length) return false;
      const sv = arrMean(sys), iv = arrMean(inf);
      return sv !== 0 && Math.abs(iv - sv) / Math.abs(sv) > 0.01;
    });
  }
  // One DCP row for a date range. One whole ISO week → curveRow (same ISO week in previous years, as before).
  // Other ranges: mean over the dates; history = same range moved to the same weekdays 1, 2, … years back.
  function curveRowRange(index, dcp, sel) {
    const wk = curveSelWeek(sel);
    if (wk) return curveRow(index, dcp, wk);
    const days = index.byDcp[dcp]?.days || new Map();
    const collect = (from, to, field) => {
      const out = [];
      for (let ds = from; ds <= to; ds = addDaysYmd(ds, 1)) {
        const e = days.get(ds);
        if (e && e[field].length) out.push(...e[field]);
      }
      return out;
    };
    const mean = a => (a.length ? arrMean(a) : null);
    const len = daysBetween(sel.from, sel.to);
    const year0 = Number(sel.from.slice(0, 4));
    const hist = [];
    for (let y = 1; y <= 30; y++) {
      const hFrom = homologousCalendarDate(sel.from, -y), hTo = addDaysYmd(hFrom, len);
      if (!index.minDate || hTo < index.minDate) break;
      const v = mean(collect(hFrom, hTo, 'act'));
      if (v != null) hist.push({ year: year0 - y, value: v });
    }
    const vals = hist.map(h => h.value);
    return {
      dcp,
      act: mean(collect(sel.from, sel.to, 'act')),
      sys: mean(collect(sel.from, sel.to, 'sys')),
      inf: mean(collect(sel.from, sel.to, 'inf')),
      nYears: vals.length,
      histMedian: vals.length ? arrMedian(vals) : null,
      histMin: vals.length >= 2 ? Math.min(...vals) : null,
      histMax: vals.length >= 2 ? Math.max(...vals) : null,
      lastYear: hist.find(h => h.year === year0 - 1)?.value ?? null,
    };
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


// Holiday markers along the top of the Time Series plot; hover one for its details
const HOL_MARK_COLORS = { high: '220, 38, 38', medium: '234, 88, 12', low: '148, 163, 184', unknown: '148, 163, 184' };
const holidayMarksPlugin = {
  id: 'holidayMarks',
  markY: chart => chart.chartArea.top + 16,                 // below the 'Today' / 'Active Range' labels
  afterEvent(chart, args) {
    const items = chart.options?.plugins?.holidayMarks?.items;
    if (!items?.length || !chart.chartArea) return;
    const e = args.event, xs = chart.scales.x, y0 = holidayMarksPlugin.markY(chart);
    let hit = null;
    if (e.type !== 'mouseout' && e.y >= y0 - 4 && e.y <= y0 + 12) {
      let bestD = 8;
      for (const it of items) {
        if (it.t < xs.min || it.t > xs.max) continue;
        const dx = Math.abs(xs.getPixelForValue(it.t) - e.x);
        if (dx < bestD) { bestD = dx; hit = it; }
      }
    }
    if (hit !== (chart.$holHover || null)) { chart.$holHover = hit; args.changed = true; }
  },
  afterDatasetsDraw(chart) {
    const items = chart.options?.plugins?.holidayMarks?.items;
    const xs = chart.scales?.x, a = chart.chartArea;
    if (!items?.length || !xs || !a) return;
    const ctx = chart.ctx, y0 = holidayMarksPlugin.markY(chart), hov = chart.$holHover;
    ctx.save();
    if (hov) {                                                // influence window + dotted line at the holiday
      const x0 = Math.max(a.left, xs.getPixelForValue(hov.t - hov.d[0] * 86400000));
      const x1 = Math.min(a.right, xs.getPixelForValue(hov.t + (hov.d[1] + 1) * 86400000));
      if (x1 > x0) { ctx.fillStyle = `rgba(${HOL_MARK_COLORS[hov.level]}, 0.08)`; ctx.fillRect(x0, a.top, x1 - x0, a.bottom - a.top); }
      const x = Math.round(xs.getPixelForValue(hov.t)) + 0.5;
      ctx.strokeStyle = `rgba(${HOL_MARK_COLORS[hov.level]}, 0.7)`;
      ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, a.bottom); ctx.stroke(); ctx.setLineDash([]);
    }
    // low first, so relevant markers are drawn on top
    const order = { unknown: 0, low: 1, medium: 2, high: 3 };
    [...items].sort((p, q) => order[p.level] - order[q.level]).forEach(it => {
      if (it.t < xs.min || it.t > xs.max) return;
      const x = xs.getPixelForValue(it.t), col = HOL_MARK_COLORS[it.level];
      const r = it.level === 'high' ? 6 : it.level === 'medium' ? 5 : 4;
      ctx.beginPath(); ctx.moveTo(x - r, y0); ctx.lineTo(x + r, y0); ctx.lineTo(x, y0 + r * 1.4); ctx.closePath();
      if (it.future) { ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 1.5; ctx.stroke(); }
      else { ctx.fillStyle = `rgba(${col}, ${it === hov ? 1 : 0.9})`; ctx.fill(); }
      if (it.moving) {                                        // moving holiday (Easter, nth weekday, lunar): circle around it
        ctx.beginPath(); ctx.arc(x, y0 + r * 0.55, r + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 1.2; ctx.stroke();
      }
    });
    ctx.restore();
  },
  afterDraw(chart) {                                          // popup on top of everything
    const it = chart.$holHover, a = chart.chartArea, xs = chart.scales?.x;
    if (!it || !a || !xs) return;
    const ctx = chart.ctx, pad = 6, lh = 14, font = LABEL_FONT();
    ctx.save();
    ctx.font = `bold ${font}`;
    let w = ctx.measureText(it.lines[0]).width;
    ctx.font = font;
    it.lines.slice(1).forEach(l => { w = Math.max(w, ctx.measureText(l).width); });
    const bw = w + pad * 2, bh = it.lines.length * lh + pad * 2 - 2;
    const mx = xs.getPixelForValue(it.t);
    const bx = Math.min(Math.max(mx - bw / 2, 2), chart.width - bw - 2);
    const by = holidayMarksPlugin.markY(chart) + 14;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 4); else ctx.rect(bx, by, bw, bh);
    ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    it.lines.forEach((l, i) => {
      ctx.font = i === 0 ? `bold ${font}` : font;
      ctx.fillStyle = i === 0 ? `rgb(${it.level === 'low' || it.level === 'unknown' ? '226, 232, 240' : HOL_MARK_COLORS[it.level]})` : '#e2e8f0';
      if (i === 0 && (it.level === 'high' || it.level === 'medium')) ctx.fillStyle = it.level === 'high' ? '#fca5a5' : '#fdba74';
      ctx.fillText(l, bx + pad, by + pad + i * lh);
    });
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
    if (!chart.$holHover && e.type !== 'mouseout' && a && e.x >= a.left && e.x <= a.right && e.y >= a.top && e.y <= a.bottom) {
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

  // Cleanup of the modal on screen (charts, observers, listeners, pop-out window); null when none
  let disposeActiveModal = null;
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
        .stl-modal__subtitle { margin-left: 8px; font-size: 13px; font-weight: 400; color: #64748b; }
        /* update available: small pill in the viewer header */
        .stl-upd { display: none; align-items: center; gap: 8px; margin-left: auto; margin-right: 12px; padding: 3px 4px 3px 10px;
          border: 1px solid #bfdbfe; border-radius: 14px; background: #eff6ff; color: #1e40af; font-size: 12px; white-space: nowrap; }
        .stl-upd--on { display: inline-flex; }
        .stl-upd__dot { width: 7px; height: 7px; border-radius: 50%; background: #1a73e8; flex: none; }
        .stl-upd__btn { font: inherit; font-size: 11px; font-weight: 600; padding: 2px 10px; border: 0; border-radius: 10px;
          background: #1a73e8; color: #fff; cursor: pointer; }
        .stl-upd__btn:hover { background: #1765cc; }
        .stl-upd--done .stl-upd__btn { display: none; }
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
        .curve-dep-slot:empty { display: none; }
        .curve-legend { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 14px; margin: 4px 0 2px; font-size: 12px; color: #475569; }
        .curve-legend:empty { display: none; }
        .curve-legend__item { display: inline-flex; align-items: center; gap: 6px; padding: 2px 4px; border-radius: 4px; cursor: pointer; user-select: none; }
        .curve-legend__item:hover { background: #f1f5f9; }
        .curve-legend__item--off { color: #94a3b8; text-decoration: line-through; }
        .curve-legend__item--off .curve-legend__sw { opacity: 0.35; }
        .curve-legend__sw { flex: none; width: 22px; height: 10px; display: inline-flex; align-items: center; justify-content: center; }
        .curve-part + .curve-part { margin-top: 10px; }
        /* LAMBDA / ALPHA label and the series-quality strip on one line */
        .curve-part__head { display: flex; align-items: stretch; gap: 8px; margin: 6px 0 6px; }
        .curve-part__title {
          display: inline-flex; align-items: center; flex: none; padding: 4px 10px; border-radius: 4px;
          background: #e5e7eb; font-size: 12px; font-weight: 700; color: #334155; text-transform: uppercase; letter-spacing: 0.4px;
        }
        .curve-part__head .curve-part__status { flex: 1; min-width: 0; }
        .curve-part__head .curve-part__status:empty { display: none; }
        .curve-part__head .stl-status { margin-bottom: 0; height: 100%; box-sizing: border-box; }
        .curve-part__title--table { margin: 12px 0 4px; }
        /* date-range calendar (DCP Demand Profile) */
        .stl-range { position: relative; display: flex; align-items: stretch; gap: 4px; }
        .stl-control .stl-range button { min-width: 0; cursor: pointer; }
        .stl-control .stl-range .stl-range__field { min-width: 300px; text-align: left; display: flex; align-items: center; gap: 8px; }
        .stl-range__field::after { content: '▾'; margin-left: auto; color: #94a3b8; }
        .stl-control .stl-range .stl-range__step { padding: 6px 8px; color: #475569; }
        .stl-range__field:hover, .stl-range__step:hover, .stl-range--open .stl-range__field { border-color: #1a73e8 !important; }
        .stl-cal {
          display: none; position: absolute; left: 0; top: calc(100% + 4px); z-index: 60; padding: 10px;
          background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; box-shadow: 0 6px 18px rgba(15, 23, 42, .15);
          font-size: 12px; color: #334155; user-select: none;
        }
        .stl-range--open .stl-cal { display: block; }
        .stl-cal__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; font-weight: 600; }
        .stl-control .stl-cal__head button { padding: 2px 8px; font-size: 12px; }
        .stl-cal__grid { display: grid; grid-template-columns: 40px repeat(7, 30px); gap: 2px; }
        .stl-cal__dow { text-align: center; font-size: 10px; font-weight: 600; color: #94a3b8; padding: 2px 0; }
        .stl-cal__wk, .stl-cal__day { height: 26px; display: flex; align-items: center; justify-content: center; border-radius: 4px; cursor: pointer; }
        .stl-cal__wk { font-size: 10px; font-weight: 600; color: #1a73e8; background: #f1f5f9; }
        .stl-cal__wk:hover { background: #dbeafe; }
        .stl-cal__wk--star { color: #7c3aed; }
        .stl-cal__day:hover { background: #e2e8f0; }
        .stl-cal__day--out { color: #cbd5e1; }
        .stl-cal__day--fc { font-weight: 700; }
        .stl-cal__day--today { box-shadow: inset 0 0 0 1px #94a3b8; }
        .stl-cal__day--in { background: #dbeafe; border-radius: 0; }
        .stl-cal__day--edge { background: #1a73e8 !important; color: #fff; border-radius: 4px; }
        .stl-cal__day--off, .stl-cal__wk--off { color: #e2e8f0; cursor: default; background: transparent; pointer-events: none; }
        .stl-cal__hint { margin-top: 8px; font-size: 11px; color: #64748b; max-width: 270px; line-height: 1.4; }
        .stl-cal__hint b { font-weight: 700; color: #334155; }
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
        /* header bar: STL settings + Recalculate */
        .stl-recalc { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
        .stl-recalc select, .stl-recalc button {
          font: inherit; font-size: 11px; padding: 1px 6px; border: 1px solid #cbd5e1; border-radius: 4px; background: #fff; color: #334155;
        }
        .stl-recalc label { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; color: #334155; cursor: pointer; }
        .stl-recalc button { cursor: pointer; }
        .stl-recalc button:not(:disabled):hover { border-color: #1a73e8; color: #1a73e8; }
        .stl-recalc button.stl-recalc--go { background: #1a73e8; border-color: #1a73e8; color: #fff; }
        .stl-recalc button:disabled { opacity: .55; cursor: default; }
        .stl-recalc__status { font-size: 11px; color: #64748b; }
        .stl-recalc__status--bad { color: #b3261e; }
        /* Decomposition options box (controls bar) */
        .stl-model { position: relative; }
        .stl-control .stl-model__btn { display: inline-flex; align-items: center; gap: 8px; min-width: 150px; text-align: left; cursor: pointer; }
        .stl-model__btn::after { content: '▾'; margin-left: auto; color: #94a3b8; }
        .stl-control .stl-model__btn:hover, .stl-model--open .stl-model__btn { border-color: #1a73e8; }
        .stl-model__dot { display: none; width: 8px; height: 8px; border-radius: 50%; flex: none; }
        .stl-model__dot--busy { display: inline-block; background: #d97706; animation: stl-model-pulse 1s infinite ease-in-out; }
        .stl-model__dot--bad { display: inline-block; background: #dc2626; }
        @keyframes stl-model-pulse { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
        .stl-model__pop {
          display: none; position: absolute; left: 0; top: calc(100% + 4px); z-index: 70; width: 340px;
          background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; box-shadow: 0 6px 18px rgba(15, 23, 42, .15);
          padding: 6px 0; font-size: 12px; color: #334155;
        }
        .stl-model--open .stl-model__pop { display: block; }
        .stl-model__head { padding: 2px 12px 6px; font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: .4px; border-bottom: 1px solid #f1f5f9; margin-bottom: 4px; }
        .stl-control .stl-model__opt, .stl-control .stl-model__ext {
          display: flex; align-items: flex-start; gap: 8px; padding: 6px 12px; cursor: pointer;
          font-size: 12px; font-weight: 400; color: #334155; text-transform: none; letter-spacing: 0;
        }
        .stl-model__opt:hover, .stl-model__ext:hover { background: #f8fafc; }
        .stl-model__opt input, .stl-model__ext input { margin: 2px 0 0; cursor: inherit; }
        .stl-control .stl-model__opt--off, .stl-control .stl-model__ext--off { color: #94a3b8; cursor: default; background: none; }
        .stl-model__txt { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
        .stl-model__name { font-weight: 600; }
        .stl-model__note { font-size: 11px; color: #64748b; line-height: 1.35; }
        .stl-model__tag { flex: none; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 3px; background: #f1f5f9; color: #94a3b8; white-space: nowrap; }
        .stl-model__tag--ok { background: #dcfce7; color: #166534; }
        .stl-model__tag--use { background: #e8f0fe; color: #1a73e8; }
        .stl-control .stl-model__ext { border-top: 1px solid #f1f5f9; margin-top: 2px; align-items: center; }
        .stl-model__foot { padding: 8px 12px 4px; border-top: 1px solid #f1f5f9; }
        .stl-control .stl-model__act { width: 100%; min-width: 0; cursor: pointer; font-weight: 600; }
        .stl-control .stl-model__act--go { background: #1a73e8; border-color: #1a73e8; color: #fff; }
        .stl-control .stl-model__act:disabled { opacity: .6; cursor: default; }
        .stl-model__status { padding: 4px 12px 2px; font-size: 11px; color: #64748b; }
        .stl-model__status:empty { display: none; }
        .stl-model__status--bad { color: #b3261e; }
        .stl-model__head--sub { margin-top: 6px; border-top: 1px solid #f1f5f9; padding-top: 8px; }
        .stl-model__cmprun { padding: 2px 12px 6px 10px; }
        .stl-model__cmplist { padding: 0 12px 4px 33px; }
        .stl-model__cmplist-h { font-size: 10px; font-weight: 600; color: #94a3b8; text-transform: uppercase; letter-spacing: .4px; margin: 2px 0 2px; }
        .stl-control .stl-model__cmpm { display: flex; align-items: center; gap: 6px; padding: 2px 0; cursor: pointer;
          font-size: 12px; font-weight: 400; color: #334155; text-transform: none; letter-spacing: 0; }
        .stl-model__cmpm input { margin: 0; }
        .stl-model__cmpname { flex: 1; }
        .stl-control .stl-model__cmpm--off { color: #94a3b8; cursor: default; }
        .stl-model__tag--ex { background: #fee2e2; color: #991b1b; }
        .stl-control .stl-model__cmprun .stl-model__act { font-weight: 500; font-size: 12px; text-align: left; white-space: normal; }
        .stl-agree {
          display: inline-flex; align-items: center; gap: 6px; margin-left: 8px; padding: 1px 4px 1px 8px; border-radius: 3px;
          font-size: 11px; font-weight: 600; background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; cursor: help;
        }
        .stl-agree .stl-info { margin-left: 0; }
        .stl-agree__dot { width: 8px; height: 8px; border-radius: 50%; background: #94a3b8; flex: none; }
        .stl-agree--ok { background: #dcfce7; border-color: #bbf7d0; color: #166534; }
        .stl-agree--ok .stl-agree__dot { background: #16a34a; }
        .stl-agree--mid { background: #fef3c7; border-color: #fde68a; color: #92400e; }
        .stl-agree--mid .stl-agree__dot { background: #d97706; }
        .stl-agree--bad { background: #fee2e2; border-color: #fecaca; color: #991b1b; }
        .stl-agree--bad .stl-agree__dot { background: #dc2626; }
        .stl-agree--na { font-weight: 500; color: #64748b; }
        /* ⓘ in the decomposition box: popup beside the box, not over the options */
        .stl-model .stl-info { margin: 1px 0 0 2px; flex: none; }
        .stl-model .stl-info::after { content: ''; position: absolute; left: 100%; top: -12px; width: 16px; height: 40px; }
        .stl-model .stl-info__pop { left: calc(100% + 14px); right: auto; top: -12px; width: 380px; max-height: 80vh; overflow-y: auto; z-index: 90; box-sizing: border-box; }
        .stl-model .stl-info--below::after { display: none; }
        .stl-model .stl-info--below .stl-info__pop { right: auto; }
        .stl-model .stl-info__pop p { margin: 0 0 6px; }
        .stl-model .stl-info__pop ul { margin: 2px 0 8px; padding-left: 16px; }
        .stl-model .stl-info__pop li { margin: 1px 0; }
        .stl-model .stl-info__pop .stl-info__h { display: block; margin: 6px 0 1px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .4px; color: #93c5fd; }
        .stl-model .stl-info__pop .stl-info__t { display: block; font-size: 13px; font-weight: 700; color: #fff; margin-bottom: 4px; }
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
        /* Local AI assistant (test) on Influence Triage */
        .stl-ai-wrap { margin: 0 0 10px; }
        .stl-ai-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid #e0e7ff;
          background: #f5f7ff; border-radius: 6px; font-size: 12px; color: #334155; }
        .stl-ai-bar__title { font-weight: 700; color: #4338ca; margin-right: 4px; }
        .stl-ai-bar select { font: inherit; padding: 3px 6px; border: 1px solid #cbd5e1; border-radius: 4px; background: #fff; }
        .stl-ai-bar__btn { font: inherit; padding: 3px 10px; border: 1px solid #4f46e5; border-radius: 4px; background: #4f46e5; color: #fff; cursor: pointer; }
        .stl-ai-bar__btn:disabled { opacity: .6; cursor: default; }
        .stl-ai-bar__btn--ghost { background: #fff; color: #4f46e5; }
        .stl-ai-bar__prog { width: 120px; height: 6px; background: #e0e7ff; border-radius: 3px; overflow: hidden; }
        .stl-ai-bar__fill { height: 100%; width: 0; background: #4f46e5; transition: width .2s; }
        .stl-ai-bar__status { flex: 1; min-width: 160px; color: #475569; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .stl-ai-bar__status--err { color: #b91c1c; white-space: normal; }
        .stl-ai-bar__link { font: inherit; font-size: 11px; border: 0; background: none; color: #1a73e8; cursor: pointer; padding: 0 2px; text-decoration: underline; }
        .stl-ai-bar__steps { margin: 6px 0 0; padding: 8px 10px; max-height: 160px; overflow: auto; background: #0f172a; color: #e2e8f0;
          font-size: 11px; border-radius: 6px; white-space: pre-wrap; }
        .stl-ai-td { white-space: nowrap; }
        .stl-ai-btn { font: inherit; font-size: 11px; padding: 2px 8px; border: 1px solid #c7d2fe; border-radius: 12px; background: #eef2ff;
          color: #4338ca; cursor: pointer; }
        .stl-ai-btn:hover, .stl-ai-btn--open { background: #4f46e5; border-color: #4f46e5; color: #fff; }
        .stl-ai-row > td { background: #fafbff; padding: 0 !important; }
        .stl-ai-card { padding: 10px 14px 12px; font-size: 12px; color: #334155; line-height: 1.5; cursor: default; }
        .stl-ai-card__head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; }
        .stl-ai-pill { font-weight: 700; font-size: 11px; padding: 2px 10px; border-radius: 10px; letter-spacing: .5px; }
        .stl-ai-pill--keep { background: #dcfce7; color: #166534; }
        .stl-ai-pill--review { background: #fef3c7; color: #92400e; }
        .stl-ai-pill--reduce { background: #fee2e2; color: #991b1b; }
        .stl-ai-card__conf { color: #64748b; }
        .stl-ai-card__meta { margin-left: auto; color: #94a3b8; font-size: 11px; }
        .stl-ai-card__sum { font-weight: 600; margin: 2px 0 4px; }
        .stl-ai-card__cap { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .4px; color: #64748b; margin-top: 4px; }
        .stl-ai-card__list { margin: 2px 0 2px 18px; padding: 0; }
        .stl-ai-card__warn { margin-top: 6px; padding: 4px 8px; background: #fff7ed; border: 1px solid #fed7aa; border-radius: 4px; color: #9a3412; }
        .stl-ai-card__err { color: #b91c1c; }
        .stl-ai-card__wait { color: #4338ca; }
        .stl-ai-card__raw { margin: 6px 0 0; padding: 6px 8px; background: #f1f5f9; border-radius: 4px; font-size: 11px; white-space: pre-wrap; max-height: 160px; overflow: auto; }
        .stl-ai-card__foot { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
        .stl-ai-rate { font-size: 13px; border: 1px solid #e2e8f0; background: #fff; border-radius: 4px; padding: 0 6px; cursor: pointer; filter: grayscale(1); opacity: .7; }
        .stl-ai-rate--on, .stl-ai-rate:hover { filter: none; opacity: 1; border-color: #4f46e5; }
        .stl-ai-card__facts { margin-top: 6px; }
        .stl-ai-card__facts summary { cursor: pointer; color: #64748b; font-size: 11px; }
        .stl-ai-card__facts pre { margin: 4px 0 0; padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 4px;
          font-size: 11px; max-height: 220px; overflow: auto; }
        /* ✨ Ask AI tab */
        .stl-tab--ask { color: #4f46e5; font-weight: 600; }
        .stl-tab-panel[data-panel="ask"].active { flex: 1; min-height: 0; }
        .stl-ask-box { flex: 1; min-height: 0; display: flex; flex-direction: column; }
        #ask-wrap { flex: 1; min-height: 0; display: flex; flex-direction: column; }
        .stl-ask { flex: 1; min-height: 360px; display: flex; flex-direction: column; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; background: #fbfcff; }
        .stl-ask__log { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
        .stl-ask__form { display: flex; gap: 8px; align-items: flex-end; padding: 10px 12px; border-top: 1px solid #e2e8f0; background: #fff; }
        .stl-ask__input { flex: 1; resize: vertical; min-height: 38px; max-height: 160px; font: inherit; font-size: 13px; padding: 8px 10px;
          border: 1px solid #cbd5e1; border-radius: 8px; outline: none; }
        .stl-ask__input:focus { border-color: #6366f1; box-shadow: 0 0 0 3px rgba(99, 102, 241, .15); }
        .stl-ask__formbtns { display: flex; gap: 6px; align-items: center; }
        .stl-ask__send, .stl-ask__brief { font: inherit; font-size: 12px; min-width: 0; padding: 8px 14px; border-radius: 8px; cursor: pointer; border: 1px solid #4f46e5; }
        .stl-ask__send { background: #4f46e5; color: #fff; }
        .stl-ask__send--stop { background: #fff; color: #b91c1c; border-color: #fca5a5; }
        .stl-ask__brief { background: #eef2ff; color: #4338ca; border-color: #c7d2fe; }
        .stl-ask__brief:disabled { opacity: .5; cursor: default; }
        .stl-ask-hero { margin: auto; max-width: 720px; text-align: center; color: #334155; padding: 20px 0; }
        .stl-ask-hero__icon { font-size: 34px; }
        .stl-ask-hero__title { font-size: 18px; font-weight: 700; color: #1e1b4b; margin: 6px 0; }
        .stl-ask-hero__sub { font-size: 12.5px; color: #64748b; line-height: 1.55; margin-bottom: 14px; }
        .stl-ask-chips { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
        .stl-ask-chips--follow { justify-content: flex-start; margin-top: 10px; }
        .stl-ask-chip { font: inherit; font-size: 12px; min-width: 0; padding: 6px 12px; border-radius: 16px; border: 1px solid #c7d2fe; background: #fff;
          color: #3730a3; cursor: pointer; transition: background .15s, transform .15s; }
        .stl-ask-chip:hover { background: #eef2ff; transform: translateY(-1px); }
        .stl-ask-chip--main { background: linear-gradient(135deg, #4f46e5, #7c3aed); color: #fff; border-color: transparent; font-weight: 600; }
        .stl-ask-chip--main:hover { background: linear-gradient(135deg, #4338ca, #6d28d9); }
        .stl-ask-msg { display: flex; gap: 8px; align-items: flex-start; }
        .stl-ask-msg--user { justify-content: flex-end; }
        .stl-ask-msg--user .stl-ask-bubble { background: #4f46e5; color: #fff; border-radius: 14px 14px 4px 14px; max-width: 70%; white-space: pre-wrap; }
        .stl-ask-msg--ai .stl-ask-bubble { background: #fff; border: 1px solid #e2e8f0; border-radius: 4px 14px 14px 14px; max-width: 86%; flex: 1;
          box-shadow: 0 1px 2px rgba(15, 23, 42, .04); }
        .stl-ask-bubble { padding: 10px 14px; font-size: 13px; line-height: 1.55; color: #1e293b; }
        .stl-ask-avatar { width: 28px; height: 28px; flex: none; border-radius: 50%; display: flex; align-items: center; justify-content: center;
          background: linear-gradient(135deg, #6366f1, #a855f7); color: #fff; font-size: 14px; }
        .stl-ask-steps { display: flex; flex-direction: column; gap: 2px; margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px dashed #e2e8f0; }
        .stl-ask-step summary { cursor: pointer; font-size: 11.5px; color: #6366f1; list-style: none; }
        .stl-ask-step summary::-webkit-details-marker { display: none; }
        .stl-ask-step pre { margin: 4px 0 6px; padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 4px; font-size: 11px;
          max-height: 220px; overflow: auto; white-space: pre-wrap; }
        .stl-ask-step__note { font-size: 11px; color: #94a3b8; }
        .stl-ask-wait { display: flex; align-items: center; gap: 8px; color: #4338ca; font-size: 12px; }
        .stl-ask-dots { width: 22px; height: 6px; background: radial-gradient(circle, #6366f1 2.5px, transparent 3px) 0 0 / 8px 6px repeat-x;
          animation: stl-ask-pulse 1s infinite ease-in-out; }
        @keyframes stl-ask-pulse { 0%, 100% { opacity: .3; } 50% { opacity: 1; } }
        .stl-ask-caret { display: inline-block; width: 7px; height: 14px; margin-left: 2px; background: #6366f1; vertical-align: text-bottom;
          animation: stl-ask-pulse .8s infinite; }
        .stl-ask-md p { margin: 0 0 6px; }
        .stl-ask-md ol, .stl-ask-md ul { margin: 2px 0 8px 20px; padding: 0; }
        .stl-ask-md li { margin: 3px 0; }
        .stl-ask-md code { background: #f1f5f9; padding: 0 4px; border-radius: 3px; font-size: 12px; }
        .stl-ask-ref { color: #4338ca; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 10px; padding: 0 7px; font-weight: 600;
          font-size: 12px; cursor: pointer; text-decoration: none; white-space: nowrap; }
        .stl-ask-ref:hover { background: #4f46e5; color: #fff; }
        .stl-ask-wk { color: #0f766e; border-bottom: 1px dotted #0f766e; cursor: pointer; text-decoration: none; font-weight: 600; }
        .stl-ask-wk:hover { color: #115e59; background: #ccfbf1; }
        .stl-ask-foot { display: flex; align-items: center; gap: 8px; margin-top: 8px; padding-top: 6px; border-top: 1px solid #f1f5f9; }
        .stl-ask-foot .stl-ai-card__meta { margin-left: 0; margin-right: auto; }
        /* Time Series ⚙ options popup */
        .stl-cfg { position: relative; display: inline-flex; align-items: center; }
        .stl-cfg__btn {
          display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0;
          border: 0; border-radius: 50%; background: transparent; color: #64748b; cursor: pointer; min-width: 0;
          transition: background .15s, color .15s;
        }
        .stl-cfg__btn svg { display: block; transition: transform .3s ease; }
        .stl-cfg__btn:hover { background: #eef2f7; color: #1a73e8; }
        .stl-cfg__btn:hover svg { transform: rotate(45deg); }
        .stl-cfg--open .stl-cfg__btn { background: #e8f0fe; color: #1a73e8; }
        .stl-cfg__btn:focus-visible { outline: 2px solid #1a73e8; outline-offset: 1px; }
        /* fixed + placed by script (opens to the left of the cog, kept inside the window) so the modal never clips it */
        .stl-cfg__pop {
          display: none; position: fixed; left: 0; top: 0; z-index: 1000; width: max-content; min-width: 220px;
          background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; box-shadow: 0 6px 18px rgba(15, 23, 42, .15);
          padding: 6px 0; color: #334155; font-size: 12px; font-weight: 400; text-align: left; text-transform: none; letter-spacing: 0;
        }
        .stl-cfg--open .stl-cfg__pop { display: block; }
        .stl-cfg__head { padding: 2px 12px 6px; font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.4px; border-bottom: 1px solid #f1f5f9; margin-bottom: 4px; }
        .stl-cfg__row { display: flex; align-items: center; padding: 4px 12px; }
        .stl-cfg__row:hover { background: #f8fafc; }
        .stl-cfg__row--sub { padding-left: 30px; }
        .stl-cfg__row .stl-ts-out { margin: 0; }
        .stl-cfg__row .stl-info { margin-left: auto; padding-left: 10px; }
        .stl-cfg__row .stl-info__pop { right: 0; left: auto; max-height: 60vh; overflow-y: auto; }
        .stl-cfg__foot { padding: 6px 12px 2px; margin-top: 4px; border-top: 1px solid #f1f5f9; font-size: 10px; color: #94a3b8; }
        /* Time Series 'Variables' button + show/hide list (replaces the chart legend) */
        .stl-vars { position: relative; margin-left: auto; }
        .stl-vars + .stl-link { margin-left: 0; }
        .stl-vars__btn {
          font: inherit; font-size: 10px; padding: 1px 8px; border: 1px solid #cbd5e1; border-radius: 4px;
          background: #fff; color: #334155; cursor: pointer; min-width: 0;
        }
        .stl-vars__btn:hover, .stl-vars--open .stl-vars__btn { border-color: #1a73e8; color: #1a73e8; }
        .stl-vars__pop {
          display: none; position: absolute; right: 0; top: calc(100% + 4px); z-index: 60;
          width: max-content; min-width: 240px; max-width: 460px; max-height: 50vh; overflow-y: auto;
          background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; box-shadow: 0 6px 18px rgba(15, 23, 42, .15);
          padding: 6px 0; color: #334155; font-size: 12px; text-align: left;
        }
        .stl-vars--open .stl-vars__pop { display: block; }
        .stl-vars__actions { display: flex; gap: 12px; padding: 2px 12px 6px; border-bottom: 1px solid #f1f5f9; margin-bottom: 4px; }
        .stl-vars__actions .stl-link { margin-left: 0; font-size: 11px; }
        .stl-vars__item { display: flex; align-items: center; gap: 8px; padding: 3px 12px; cursor: pointer; user-select: none; }
        .stl-vars__item:hover { background: #f8fafc; }
        .stl-vars__item input { margin: 0; cursor: pointer; }
        .stl-vars__item--off .stl-vars__text { color: #94a3b8; text-decoration: line-through; }
        .stl-vars__sw { flex: none; width: 22px; height: 10px; display: inline-flex; align-items: center; justify-content: center; }
        .stl-vars__sw i { display: block; }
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
    disposeActiveModal?.();
    document.querySelectorAll('.stl-modal-overlay').forEach(el => el.remove());

    const overlay = document.createElement('div');
    overlay.className = 'stl-modal-overlay';
    overlay.innerHTML = `
      <div class="stl-modal">
        <div class="stl-modal__header">
          <h3 class="stl-modal__title">ForecastIQ <span class="stl-modal__subtitle">statistical seasonality &amp; influence review</span></h3>
          <span class="stl-upd" id="stl-upd" role="status"></span>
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
          ${ENABLE_EXPERIMENTAL_AI ? `<button class="stl-tab stl-tab--ask" data-tab="ask">✨ Ask AI</button>` : ''}
          <button class="stl-tab" data-tab="correlation">Correlation</button>
          <button class="stl-tab" data-tab="week-clusters">Week Clusters</button>
          <button class="stl-tab" data-tab="quality">Data Quality</button>
          <button class="stl-tab" data-tab="guide">Reliability Guide</button>
          <button class="stl-tab" data-tab="diagnostics">Diagnostics</button>
        </div>
        <div class="stl-modal__controls">
          <div class="stl-control" id="stl-ctl-model">
            <label>Decomposition</label>
            <div id="stl-model-slot"></div>
          </div>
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
                  <label>Departure dates (★ = influenced week)</label>
                  <div id="stl-curve-range"></div>
                </div>
                <div id="stl-curve-dep-slot" class="curve-dep-slot"></div>
                <div class="stl-control">
                  <label>Scale</label>
                  <div class="stl-toggle-group" id="stl-curve-scale">
                    <button class="active" data-mode="raw">Raw</button>
                    <button data-mode="index">Index vs history</button>
                  </div>
                </div>
                <label class="curve-log"><input type="checkbox" id="stl-curve-log"> Log axis</label>
              </div>
              <div class="curve-legend" id="stl-curve-legend"></div>
              ${(hasBothTypes ? [['lambda', 'Lambda'], ['alpha', 'Alpha']] : [['single', '']]).map(([t, name]) => `
              <div class="curve-part" data-curve-type="${t}">
                <div class="curve-part__head">
                  ${name ? `<div class="curve-part__title">${name}</div>` : ''}
                  <div class="curve-part__status"></div>
                </div>
                <div class="stl-chart-wrap" style="height: 247px;"><canvas class="curve-part__canvas"></canvas></div>
              </div>`).join('')}
              <div class="curve-note">
                Values = mean over the selected departure dates. History: for one whole ISO week, the same ISO week in previous years;
                for any other dates, the same weekdays one, two, … years back. Range shown with ≥ 2 previous years.
                Levels are not trend-adjusted: if the system forecast is also outside the range, it is market level, not the influence.
                Zero/invalid observations are excluded from history, so weeks that contained them can look higher than they were.
                Moving holidays (Easter, Carnival) are not aligned by week or weekday.
                Assessments are marked "Indicative" for Caution series and not shown for Unreliable series.
              </div>
              ${(hasBothTypes ? [['lambda', 'Lambda'], ['alpha', 'Alpha']] : [['single', '']]).map(([t, name]) => `
              ${name ? `<div class="curve-part__title curve-part__title--table">${name}</div>` : ''}
              <div style="overflow-x:auto;"><table class="curve-table" data-curve-table="${t}"></table></div>`).join('')}
            </div>
          </div>
          <!-- TAB: Influence Triage -->
          <div class="stl-tab-panel" data-panel="triage">
            <div class="stl-chart-box">
              <div class="stl-chart-box__title">Influence Triage <span>— every influenced series, most urgent first</span></div>
              <div id="triage-wrap"></div>
            </div>
          </div>
          ${ENABLE_EXPERIMENTAL_AI ? `
          <!-- TAB: ✨ Ask AI (conversation about the data) -->
          <div class="stl-tab-panel" data-panel="ask">
            <div class="stl-chart-box stl-ask-box">
              <div class="stl-chart-box__title">✨ Ask AI <span>— a conversation about this market's data (local model, test)</span></div>
              <div id="ask-wrap"></div>
            </div>
          </div>
          ` : ''}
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
    // Highlight weekday → the engine runs again on that weekday's rows only (all DCPs / departure times),
    // once per (type, weekday) while the modal is open. Its trend / trend forecast are that weekday's own.
    const engineInput = analysisJson?.engineInput || null;
    const weekdayRuns = new Map();   // 'alpha|2' → { status: 'running' | 'done' | 'error', result, error }
    function weekdayRun(type, hd) {
      const k = `${type}|${hd}`;
      if (weekdayRuns.has(k)) return weekdayRuns.get(k);
      const run = { status: 'running', result: null, error: null };
      weekdayRuns.set(k, run);
      if (!engineInput?.rows?.length) {
        run.status = 'error';
        run.error = 'this result has no raw data (older format). Run the analysis again.';
        return run;
      }
      const dateCol = engineInput.payload.date_col;
      const rows = engineInput.rows.filter(r => {
        const t = dayMs(r[dateCol]);
        return Number.isFinite(t) && (new Date(t).getUTCDay() + 6) % 7 === hd;
      });
      if (!rows.length) {
        run.status = 'error';
        run.error = `no ${WEEKDAYS[hd]} departures in the data.`;
        return run;
      }
      // copies: the engine must never change the rows kept for later runs
      runLocalJob({ ...engineInput.payload, ...ENGINE_VALUE_COLS[type], rows: rows.map(r => ({ ...r })) }, {})
        .then(res => {
          if (!res || !res.by_dcp) throw new Error(res?.error || 'Empty result');
          run.status = 'done'; run.result = res;
        })
        .catch(e => { run.status = 'error'; run.error = describeJobError(e); })
        .finally(() => {
          // redraw only if the user still looks at this type / weekday
          if (modalEl.isConnected && analysisType === type && highlightDow === String(hd)) renderTs();
        });
      return run;
    }
    let hideOutliers = true;
    let tsBounds = null;   // { lo, hi, hidden } for the current Time Series chart
    let compareWith = null;   // { dcp, dep } overlaid on the Time Series chart (observed values)
    let corrMethod = 'spearman';  // 'spearman' (rank, robust to outliers) or 'pearson' (linear)
    let corrMode = 'detrended';   // 'detrended' = actual − trend, 'raw' = weekday-adjusted actual
    let corrView = 'selected';    // 'selected' = vs selected series, 'all' = full matrix for the DCP/dep
    const corrCache = new Map();
    let expandMode = '';   // '' = single series, 'deps' = all departure times, 'dcps' = all DCPs
    let tsMulti = [];      // expand mode: [{ chart, bounds }] for each Time Series chart
    const tsHidden = new Set();   // Time Series series hidden with the 'Variables' list (by tsKey), kept across redraws
    let tsVarsOpen = null;        // the open 'Variables' list: { close }
    let seasMulti = [];    // expand mode: Weekly Seasonality charts
    const allTsCharts   = () => [chartTs, ...tsMulti.map(m => m.chart)].filter(Boolean);
    const allSeasCharts = () => [chartSeas, ...seasMulti].filter(Boolean);
    let tsTips = false;     // Time Series tooltips
    // Time Series options behind the ⚙ button; saved in Tampermonkey storage (kept across reloads).
    // Key does not start with 'stl_', so the old-cache cleanup never removes it.
    const TS_OPTS_KEY = 'hf_ts_options';
    const tsOpts = (() => {
      const def = { weightedAlpha: true, showYoy: true, showHolidays: true, compareMethods: false };
      try {
        const v = typeof GM_getValue === 'function' ? GM_getValue(TS_OPTS_KEY, null) : null;
        const o = typeof v === 'string' ? JSON.parse(v) : v;
        if (o && typeof o === 'object') Object.keys(def).forEach(k => { if (typeof o[k] === 'boolean') def[k] = o[k]; });
      } catch (e) { /* defaults */ }
      return def;
    })();
    const saveTsOpts = () => {
      const o = { weightedAlpha, showYoy, showHolidays, compareMethods: cmpOn };
      try { if (typeof GM_setValue === 'function') GM_setValue(TS_OPTS_KEY, JSON.stringify(o)); }
      catch (e) { console.warn('[RM AI] could not save Time Series options', e); }
    };
    let weightedAlpha = tsOpts.weightedAlpha; // Alpha only: lambda-weighted rolling average
    let showHolidays = tsOpts.showHolidays;    // Time Series: holiday markers along the top (POS calendar)
    let showYoy = tsOpts.showYoy;       // Time Series: trend forecast + Weekly Seasonality Historical Mean
    let seasTips = true;   // Weekly Seasonality tooltips
    let analysisType = 'lambda';
    if (hasBothTypes && !Object.keys(byDcpLambda).length && Object.keys(byDcpAlpha).length) {
      analysisType = 'alpha';
    }

    const curveCharts = {};   // 'lambda' | 'alpha' | 'single' → Chart
    let chartDemand = null;
    let demandCtx = null;        // { date, dcp, dep } of the open demand popup
    let demandIdx = null;        // built on first use
    let demandKeyHandler = null;
    const demandData = analysisJson?.demand || null;
    let curveScale = 'raw';
    let curveLog = false;
    const curveHidden = new Set();   // dataset _key hidden in both Demand Profile charts (shared legend)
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
    const residCanvas  = modalEl.querySelector('#stl-chart-resid');
    const elCurveRange = modalEl.querySelector('#stl-curve-range');
    let curveSel = null;                 // DCP Demand Profile: selected departure dates { from, to } ('YYYY-MM-DD')
    const elCurveScale = modalEl.querySelector('#stl-curve-scale');
    const elCurveLog   = modalEl.querySelector('#stl-curve-log');
    // One chart part per analysis type (Lambda + Alpha shown together), or one 'single' part
    const curveTypes = hasBothTypes ? ['lambda', 'alpha'] : [null];
    const curveKey = t => t || 'single';
    const curveParts = Object.fromEntries(curveTypes.map(t => {
      const box = modalEl.querySelector(`[data-curve-type="${curveKey(t)}"]`);
      return [curveKey(t), { type: t, canvas: box.querySelector('canvas'), status: box.querySelector('.curve-part__status'),
        table: modalEl.querySelector(`[data-curve-table="${curveKey(t)}"]`) }];
    }));
    // Departure Time selector: moved into the DCP Demand Profile controls while that tab is open
    const elDepCtl = modalEl.querySelector('#stl-ctl-dep');
    const depCtlHome = { parent: elDepCtl.parentElement, next: elDepCtl.nextSibling };
    const elCurveDepSlot = modalEl.querySelector('#stl-curve-dep-slot');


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
    const elTsDowNote = mk('span', 'stl-ts-dow__note', '');   // per-weekday engine run status
    elTsDowNote.style.cssText = 'font-size:11px; color:#64748b; margin-left:6px;';
    dowBar.appendChild(elTsDowNote);
    tsTitle.appendChild(dowBar);   // same line as "Time Series — LAMBDA · DCP 6 · …"

    elTsDow.addEventListener('change', () => {
      highlightDow = elTsDow.value;
      renderTs();                    // rebuild: adds / removes the lines for the selected weekday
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

    // ⚙ Options: Weighted average / Auto YoY pattern / Adaptive / Holidays in a small popup (saved per user)
    const cfgWrap = mk('span', 'stl-cfg');
    const cfgBtn = mk('button', 'stl-cfg__btn');
    cfgBtn.type = 'button';
    cfgBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/>' +
      '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
    cfgBtn.title = 'Time Series options (saved in this browser)';
    cfgBtn.setAttribute('aria-label', 'Time Series options');
    const cfgPop = mk('div', 'stl-cfg__pop');
    cfgPop.appendChild(mk('div', 'stl-cfg__head', 'Time Series options'));
    cfgWrap.append(cfgBtn, cfgPop);
    tsTitle.appendChild(cfgWrap);
    cfgPop.appendChild(mk('div', 'stl-cfg__foot', 'Saved in this browser for your next sessions.'));
    const cfgFoot = cfgPop.lastChild;
    const cfgRowBeforeFoot = () => { const r = mk('div', 'stl-cfg__row'); cfgPop.insertBefore(r, cfgFoot); return r; };
    {
      // Below the cog, right edge on the cog (opens leftwards), clamped to the window; above it if no room below.
      const place = () => {
        const win = cfgBtn.ownerDocument.defaultView;
        const r = cfgBtn.getBoundingClientRect();
        const w = cfgPop.offsetWidth, h = cfgPop.offsetHeight, m = 8;
        const left = Math.max(m, Math.min(r.right - w, win.innerWidth - w - m));
        let top = r.bottom + 4;
        if (top + h > win.innerHeight - m && r.top - 4 - h >= m) top = r.top - 4 - h;
        cfgPop.style.left = left + 'px';
        cfgPop.style.top = top + 'px';
      };
      const onMove = () => place();
      const close = () => {
        cfgWrap.classList.remove('stl-cfg--open');
        try {
          doc().removeEventListener('mousedown', onDown, true); doc().removeEventListener('keydown', onKey, true);
          doc().removeEventListener('scroll', onMove, true); doc().defaultView?.removeEventListener('resize', onMove);
        } catch (e) { /* window gone */ }
      };
      const onDown = e => { if (!cfgWrap.contains(e.target)) close(); };
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
      cfgBtn.addEventListener('click', e => {
        e.stopPropagation();
        if (cfgWrap.classList.contains('stl-cfg--open')) { close(); return; }
        cfgWrap.classList.add('stl-cfg--open');
        place();
        doc().addEventListener('mousedown', onDown, true);
        doc().addEventListener('keydown', onKey, true);
        doc().addEventListener('scroll', onMove, true);          // follow the cog when the modal body scrolls
        doc().defaultView?.addEventListener('resize', onMove);
      });
    }

    const elWeightedAlpha = addTick(cfgRowBeforeFoot(), 'Weighted average', weightedAlpha, on => {
      weightedAlpha = on;
      saveTsOpts();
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

    // Tick: trend forecast + Weekly Seasonality Historical Mean (same ISO week, same scale)
    const elYoy = addTick(cfgRowBeforeFoot(), 'Auto YoY pattern', showYoy, on => { showYoy = on; saveTsOpts(); renderTs(); });
    const holCal = [...holCountries].join(', ');
    const elHol = addTick(cfgRowBeforeFoot(), holCal ? `Holidays (${holCal})` : 'Holidays', showHolidays && !!holCal, on => { showHolidays = on; saveTsOpts(); renderTs(); });
    elHol.disabled = !holCal;
    if (!holCal) elHol.parentElement.title = 'No holiday calendar for this POS (one POS the holiday library knows is needed).';
    elHol.parentElement.after(makeInfo(
        '<b>Holidays (POS calendar)</b><br>' +
        'Triangles along the top of the plot mark the public / bank holidays of the POS country, past and future ' +
        '(filled = history, outlined = future). A circle around a triangle = moving holiday (date changes every year: Easter and ' +
        'Easter-based days, nth-weekday holidays, lunar calendars). Hover a triangle for the dates and how demand behaved around it.<br><br>' +
        '<b>Relevance</b> is read from this series: the biggest peak or dip of actual vs trend (3-day mean, weekday-adjusted) ' +
        `from ${HOL_MARK_NEAR} days before to ${HOL_MARK_NEAR} days after the holiday's influence window, compared with the ` +
        `${HOL_MARK_BASE} days before and after (their median level and normal spread). ` +
        `<b style="color:#dc2626">Red</b> = peak ≥ ${HOL_MARK_HIGH}× normal spread, <b style="color:#ea580c">orange</b> ≥ ${HOL_MARK_MID}×, ` +
        'grey = below that, no history, or a peak in one year and a dip in another. A holiday\'s relevance is the median over the past years in the data; future ' +
        'holidays take it from their past occurrences.'));
    elYoy.parentElement.after(makeInfo(
        '<b>Auto YoY pattern (forecast horizon)</b><br>' +
        'Uses the <b>Historical Mean</b> of the Weekly Seasonality chart (blue line) for the same series, ' +
        'in the scale chosen there:<br>' +
        '<b>Absolute:</b> trend forecast + Historical Mean of the ISO week<br>' +
        '<b>Relative:</b> trend forecast × (1 + Historical Mean of the ISO week)<br>' +
        'then × weekday factor. Historical Mean = mean over all years of (actual ÷ weekday factor − trend), ' +
        'or that ÷ trend in Relative, per ISO week.<br><br>' +
        'Read back like Forecast Derived (÷ weekday factor − trend forecast, mean per ISO week), the amber line gives exactly ' +
        'the blue line. ALL uses the ALL series, like the chart. Weeks without a Historical Mean (e.g. week 53) get no point.<br><br>' +
        '<b>Amber dashed line</b> smoothed like the other lines ' +
        `(weekday-adjusted, ${SMOOTH_WINDOW_DAYS}d mean + ${SMOOTH_PASS2_DAYS}d).<br>` +
        '<b>Amber band</b> = Historical Mean ± 1σ (the blue band); hidden where the chart hides it.<br><br>' +
        'Holidays are not aligned: like the chart, a moving holiday (e.g. Easter) stays in its ISO week.'));

    const seasTitle = seasCanvas.closest('.stl-chart-box').querySelector('.stl-chart-box__title');
    const elSeasAgree = mk('span', 'stl-agree');   // Compare methods: season agreement chip (single-series view)
    elSeasAgree.style.display = 'none';
    modalEl.querySelector('#seas-subtitle').after(elSeasAgree);
    addTick(seasTitle, 'Tooltips', seasTips, on => { seasTips = on; allSeasCharts().forEach(c => setTips(c, on)); });


    //today line
    const elTsInf = mk('span', 'stl-ts-inf');
    tsTitle.insertBefore(elTsInf, dowBar);
    const elCmp = mk('span', 'stl-cmp');
    elCmp.style.display = 'none';
    tsTitle.insertBefore(elCmp, dowBar);
    const elAgree = mk('span', 'stl-agree');   // Compare methods: agreement chip (single-series view)
    elAgree.style.display = 'none';
    tsTitle.insertBefore(elAgree, dowBar);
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

    // ─── Decomposition: options box in the controls bar (applies to every tab) ──────
    // Choose a setting, then Open cached (instant) or Run (Alpha + Lambda again on the kept rows).
    // Every setting has its own cache entry; the box shows which ones are cached.
    const resultStl = normStl(analysisJson?.engineInput?.payload || STL_DEFAULT);
    const STL_OPTIONS = [
      { v: '1',   name: 'STL · adaptive season', note: 'Default. The yearly pattern can drift from year to year.' },
      { v: '0',   name: 'STL · stable season', note: 'Weighted average of the years; recent changes go to the trend.' },
      { v: 'str', name: 'STR (AutoSTR)', note: 'Trend and pattern fitted together by regression; smoothness chosen by cross-validation. Slower.' },
    ];
    // ⓘ texts for the decomposition box (STL runs on the two yearly stages: daily period 365, weekly period 52)
    const infoBlock = (title, what, pros, cons, use) =>
      `<span class="stl-info__t">${title}</span><p>${what}</p>` +
      `<span class="stl-info__h">✓ Advantages</span><ul>${pros.map(x => `<li>${x}</li>`).join('')}</ul>` +
      `<span class="stl-info__h">✗ Disadvantages</span><ul>${cons.map(x => `<li>${x}</li>`).join('')}</ul>` +
      `<span class="stl-info__h">→ Use it when</span><ul>${use.map(x => `<li>${x}</li>`).join('')}</ul>`;
    // Written for readers without a statistics background: no jargon, everyday examples.
    const STL_INFO = {
      '1': infoBlock('STL · adaptive season (default)',
        'The tool splits each history into three parts: the <b>trend</b> (is demand growing or falling overall?), ' +
        'the <b>yearly pattern</b> (the usual ups and downs: summer peak, quiet winter) and the <b>leftovers</b> ' +
        '(anything the first two don’t explain). With this option the yearly pattern is <b>allowed to change a little each year</b>, ' +
        'following the most recent years.',
        ['If the season is changing (for example the summer peak now starts earlier, or a route became more seasonal), it keeps up.',
         'Stays closest to what happened in recent years.',
         'Quick to run, and the most common way to do this.'],
        ['With only 2–3 years of history it can “learn” a one-off event (a strike, a disruption, a big event) as if it ' +
           'happens every year.',
         'Part of a real rise or drop in demand can be mistaken for a change in the season.',
         'The trend over the last few weeks is the least certain part (see End correction).'],
        ['There are 3 or more years of history.',
         'You believe the shape of the year is really changing.',
         'You just want a good first look. That is why it is the default.']),
      '0': infoBlock('STL · stable season',
        'Same idea: trend, yearly pattern and leftovers. But here the yearly pattern is <b>an average of the past years</b>, ' +
        'so it stays <b>steady</b>. Anything that is different this year shows up in the <b>trend</b> (if it lasts) ' +
        'or in the <b>leftovers</b> (if it was a one-off).',
        ['Safer when there are only a few years of history, or for small routes where numbers jump around a lot.',
         'A one-off event is not copied into next year’s season; it stays visible as a leftover, so it is easy to spot.',
         'A real rise or drop in demand shows clearly in the trend, which makes it easier to judge whether an influence ' +
           'follows a real change.'],
        ['If the season really is changing, it is slow to notice; the change shows up as leftovers that repeat every year.',
         'Leftovers are bigger than with adaptive season.',
         'Can play down recent changes in the season.'],
        ['History is short (2–3 years) or the numbers are small and jumpy.',
         'The route has the same seasonal shape every year.',
         'To double-check adaptive season: if both look alike, you can trust the yearly pattern; if they look very different, ' +
           'the season is changing or one-off events are distorting it.']),
      'str': infoBlock('STR (AutoSTR)',
        'A <b>different method</b> for the same split into trend, yearly pattern and leftovers. ' +
        'Instead of you choosing how flexible the pattern is (adaptive or stable season), it <b>tests several options on the history ' +
        'and picks the one that predicts best</b>. Trend and pattern are worked out together in one go.',
        ['No choice to make: the data decides how much the trend and the season may change.',
         'Trend and season are worked out at the same time, so they are less likely to “steal” movement from each other.',
         'Already handles the start and end of the history well, so End correction is not needed.',
         'A second, independent opinion to compare with STL.'],
        ['Much slower than STL.',
         'With short or very jumpy history its automatic choice can be poor: a trend that is too stiff or too wobbly.',
         'If it fails on a series, that series falls back to STL, so one result can mix both methods.',
         'Harder to explain to others than STL.'],
        ['Adaptive season and stable season give very different pictures and you don’t know which to trust.',
         'You want a second opinion on an important market and don’t mind waiting.']),
      cmp: '<span class="stl-info__t">Compare methods</span>' +
        '<p>Draws <b>all five ways of splitting the history</b> together on the Time Series and Weekly Seasonality charts: ' +
        'a <b>green shaded area</b> from the lowest to the highest line, and a <b>dotted line</b> in the middle.</p>' +
        '<p>A label next to “Avg Influence” says whether the methods <b>agree</b>, <b>partly agree</b> or <b>disagree</b>, and ' +
        'whether the influence is bigger than that disagreement.</p>' +
        '<span class="stl-info__h">Why it helps</span><ul>' +
        '<li>If every method shows the same trend, you can trust it.</li>' +
        '<li>If they don’t, the data is not clear enough, and that is useful to know before judging an influence.</li></ul>' +
        '<span class="stl-info__h">How</span><ul>' +
        '<li>Uses the methods already run today. <b>Run missing</b> runs the rest, one after the other (a few minutes each, STR longer). ' +
        'You can keep working meanwhile.</li>' +
        `<li>Needs at least ${AGREE_MIN_METHODS} of the 5 methods.</li>` +
        '<li>If one method is clearly wrong for this market, untick it under <b>Use in comparison</b>: it is left out of the ' +
        'shaded area, the dotted line and the label.</li></ul>',
      ext: infoBlock('End correction (STL only)',
        'The most recent weeks are the hardest part to read: there is history before them but nothing after them yet. ' +
        'This option <b>adds a short, careful estimate of what comes next</b> (and of what came before the start), ' +
        'runs the split, and then <b>throws the estimate away</b>. It only helps the edges of the history look right.',
        ['The trend reacts sooner to recent changes in demand, which matters most for upcoming departures.',
         'Less wobble at the start and end of the trend.'],
        ['The last weeks of the trend now depend partly on that temporary estimate.',
         'When demand grows steadily, it can make the end of the trend look slightly flatter than it is.',
         'Each setting is a separate run (and is saved separately).'],
        ['Demand changed in the last few months and you want the trend to show it now.',
         'You are reviewing influences on departures in the near future.',
         'Not used with STR.']),
    };
    // ⓘ beside the box; under the box when the window is too narrow; always kept inside the window
    function modelInfo(key, label) {
      const w = makeInfo(STL_INFO[key], { span: true, label });
      const pop = w.querySelector('.stl-info__pop');
      const place = () => {
        const win = hostWin();
        pop.style.top = pop.style.left = pop.style.width = pop.style.maxHeight = '';
        const r = w.getBoundingClientRect();
        const below = win.innerWidth - r.right < 410;
        w.classList.toggle('stl-info--below', below);
        if (below) {   // under the whole box, so it does not cover the other options
          const box = (w.closest('.stl-model__pop') || w).getBoundingClientRect();
          const width = Math.min(380, win.innerWidth - 16);
          const left = Math.min(Math.max(box.left, 8), win.innerWidth - 8 - width);
          pop.style.width = `${width}px`;
          pop.style.left = `${left - r.left}px`;
          pop.style.top = `${box.bottom - r.top + 6}px`;
        }
        win.requestAnimationFrame(() => {
          const p = pop.getBoundingClientRect();
          if (!p.height) return;
          const over = p.bottom - (win.innerHeight - 8);
          if (over <= 0) return;
          // under the box: scroll inside the popup rather than covering the options (if at least 220px are left)
          if (below && win.innerHeight - 8 - p.top >= 220) { pop.style.maxHeight = `${win.innerHeight - 8 - p.top}px`; return; }
          pop.style.top = `${Math.max(parseFloat(win.getComputedStyle(pop).top) - over, -(r.top - 8))}px`;
        });
      };
      w.addEventListener('mouseenter', place);
      w.addEventListener('focusin', place);
      w.firstChild.addEventListener('click', place);
      w.firstChild.tabIndex = 0;
      w.firstChild.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); w.firstChild.click(); }
      });
      return w;
    }
    const stlShort = o => (o.seasonal_method === 'str' ? 'STR' : `STL · ${o.seasonal_deg === 0 ? 'stable' : 'adaptive'} season${o.stl_extend ? ' + end correction' : ''}`);
    let recalcBusy = false;
    let modelFailed = false;
    let modelSync = () => {};
    let modelIsOpen = () => false;
    function renderModelControl() {
      const slot = modalEl.querySelector('#stl-model-slot');
      if (!slot) return;
      slot.innerHTML = '';
      const blocker = !analysisJson?.engineInput?.rows?.length
        ? 'This result has no raw data (older format). Run the analysis again first.'
        : !engineHasStlSettings() ? 'The local engine is older than 1.2 and ignores these settings. Update rm-local-engine.js.' : '';
      const strBlock = strBlocker();
      const wrap = mk('div', 'stl-model');
      const btn = mk('button', 'stl-model__btn');
      btn.type = 'button';
      btn.setAttribute('aria-haspopup', 'dialog');
      const dot = mk('span', 'stl-model__dot');
      btn.append(mk('span', null, stlShort(resultStl)), dot);
      const pop = mk('div', 'stl-model__pop');
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Decomposition');
      pop.appendChild(mk('div', 'stl-model__head', 'Decomposition · applies to all tabs'));
      const group = `stl-model-${Math.random().toString(36).slice(2, 8)}`;
      const radios = {};
      STL_OPTIONS.forEach(o => {
        const row = mk('label', 'stl-model__opt');
        const r = mk('input');
        r.type = 'radio'; r.name = group; r.value = o.v;
        const txt = mk('span', 'stl-model__txt');
        txt.append(mk('span', 'stl-model__name', o.name), mk('span', 'stl-model__note', o.note));
        const tag = mk('span', 'stl-model__tag');
        row.append(r, txt, tag, modelInfo(o.v, `About ${o.name}`));
        pop.appendChild(row);
        const off = o.v === 'str' && !!strBlock;
        if (off) { r.disabled = true; row.classList.add('stl-model__opt--off'); row.title = `STR unavailable: ${strBlock}`; }
        radios[o.v] = { r, tag, off };
        r.addEventListener('change', () => onChoice());
      });
      (radios[stlSelValue(resultStl)] || radios['1']).r.checked = true;
      const extLab = mk('label', 'stl-model__ext');
      const ext = mk('input');
      ext.type = 'checkbox';
      ext.checked = resultStl.stl_extend;
      const extTxt = mk('span', null, 'End correction (STL only)');
      extTxt.style.flex = '1';
      extLab.append(ext, extTxt, modelInfo('ext', 'About End correction'));
      ext.addEventListener('change', () => onChoice());
      pop.appendChild(extLab);
      // Compare methods: band of all settings on the Time Series chart
      const cmpHead = mk('div', 'stl-model__head stl-model__head--sub', 'Compare methods');
      const cmpLab = mk('label', 'stl-model__ext');
      const cmpChk = mk('input');
      cmpChk.type = 'checkbox';
      cmpChk.checked = cmpOn;
      const cmpTxt = mk('span', 'stl-model__txt');
      const cmpNote = mk('span', 'stl-model__note');
      cmpTxt.append(mk('span', null, 'Show all methods on the charts'), cmpNote);
      cmpLab.append(cmpChk, cmpTxt, modelInfo('cmp', 'About Compare methods'));
      cmpChk.addEventListener('change', () => { setCompare(cmpChk.checked); modelSync(); });
      // One tick per method: leave a clearly wrong method out of the band and the score
      const cmpList = mk('div', 'stl-model__cmplist');
      cmpList.appendChild(mk('div', 'stl-model__cmplist-h', 'Use in comparison'));
      const cmpRows = CMP_METHODS.map(m => {
        const row = mk('label', 'stl-model__cmpm');
        const c = mk('input');
        c.type = 'checkbox';
        const tag = mk('span', 'stl-model__tag');
        row.append(c, mk('span', 'stl-model__cmpname', stlShort(m)), tag);
        c.addEventListener('change', () => {
          const suf = stlSuffix(m);
          if (c.checked) cmpExcluded.delete(suf); else cmpExcluded.add(suf);
          agreeMemo.clear();
          if (cmpOn) rerenderCmp();
          modelSync();
        });
        cmpList.appendChild(row);
        return { m, row, c, tag };
      });
      const cmpRunRow = mk('div', 'stl-model__cmprun');
      const cmpRun = mk('button', 'stl-model__act');
      cmpRun.type = 'button';
      cmpRunRow.appendChild(cmpRun);
      pop.append(cmpHead, cmpLab, cmpList, cmpRunRow);
      const foot = mk('div', 'stl-model__foot');
      const act = mk('button', 'stl-model__act');
      act.type = 'button';
      foot.appendChild(act);
      const status = mk('div', 'stl-model__status');
      status.setAttribute('aria-live', 'polite');
      pop.append(foot, status);
      wrap.append(btn, pop);
      slot.appendChild(wrap);
      const chosenOf = v => stlFromSel(v, v !== 'str' && ext.checked);
      const selected = () => chosenOf(Object.keys(radios).find(k => radios[k].r.checked) || '1');
      const inUse = s => stlSuffix(s) === stlSuffix(resultStl);
      const cachedS = s => !!analysisJson?.cacheBase && isCached(analysisJson.cacheBase + stlSuffix(s));
      modelSync = () => {
        if (!wrap.isConnected) return;
        const s = selected();
        const isStr = s.seasonal_method === 'str';
        if (isStr) ext.checked = false;
        ext.disabled = isStr || recalcBusy || !!blocker;
        extLab.classList.toggle('stl-model__ext--off', ext.disabled);
        Object.entries(radios).forEach(([v, x]) => {
          const o = chosenOf(v);
          const use = inUse(o), hit = !use && cachedS(o);
          x.tag.textContent = use ? 'in use' : hit ? '✓ cached' : '— not run';
          x.tag.className = 'stl-model__tag' + (use ? ' stl-model__tag--use' : hit ? ' stl-model__tag--ok' : '');
          x.r.disabled = x.off || recalcBusy;
        });
        const same = inUse(s), hit = !same && cachedS(s);
        if (recalcBusy) { act.textContent = 'Running…'; act.disabled = true; }
        else if (same) { act.textContent = 'In use'; act.disabled = true; }
        else if (hit) { act.textContent = 'Opening…'; act.disabled = true; }   // cached: opened at once by onChoice()
        else { act.textContent = '⟳ Run (Alpha + Lambda, a few minutes)'; act.disabled = !!blocker; }
        act.title = !same && !hit && blocker ? blocker : '';
        act.classList.toggle('stl-model__act--go', !act.disabled);
        const ready = cmpReady(), missing = cmpMissing();
        cmpRun.textContent = recalcBusy ? 'Running…' : missing.length
          ? `⟳ Run missing (${missing.length}: ${missing.map(stlShort).join(', ')})` : 'All methods ready';
        cmpRun.disabled = recalcBusy || !missing.length || !!blocker;
        cmpRun.title = missing.length && blocker ? blocker : 'Runs each missing method one after the other (Alpha + Lambda each); a few minutes per method, STR longer';
        cmpRun.classList.toggle('stl-model__act--go', !cmpRun.disabled);
        cmpChk.disabled = !!blocker && ready.length < 2;
        cmpList.style.display = cmpOn ? '' : 'none';
        cmpRows.forEach(({ m, row, c, tag }) => {
          const have = ready.some(r => stlSuffix(r) === stlSuffix(m));
          const ex = cmpExcluded.has(stlSuffix(m));
          c.disabled = !have;
          c.checked = have && !ex;
          row.classList.toggle('stl-model__cmpm--off', !have);
          tag.textContent = !have ? '— not run' : ex ? 'excluded' : cmpInUse(m) ? 'in use' : '✓ cached';
          tag.className = 'stl-model__tag' + (!have ? '' : ex ? ' stl-model__tag--ex' : cmpInUse(m) ? ' stl-model__tag--use' : ' stl-model__tag--ok');
        });
        const used = ready.filter(r => !cmpExcluded.has(stlSuffix(r))).length;
        cmpNote.textContent = `${used} of ${CMP_METHODS.length} in use` +
          (cmpExcluded.size ? ` · ${cmpExcluded.size} excluded` : '') +
          (used < AGREE_MIN_METHODS ? ` · needs ${AGREE_MIN_METHODS}` : '') +
          (strBlock && !ready.some(r => r.seasonal_method === 'str') ? ' · STR unavailable' : '');
        dot.className = 'stl-model__dot' + (recalcBusy ? ' stl-model__dot--busy' : modelFailed ? ' stl-model__dot--bad' : '');
        btn.title = `Decomposition: ${stlLabel(resultStl)}${recalcBusy ? ' · running…' : modelFailed ? ' · last run failed' : ''}`;
      };
      // open / close like the Time Series ⚙ box; an unapplied choice is dropped on close
      const onDown = e => { if (!wrap.contains(e.target)) close(); };
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
      // A cached choice is shown at once; a choice not run yet waits for the Run button
      function onChoice() {
        modelSync();
        const s = selected();
        if (recalcBusy || inUse(s) || !cachedS(s)) return;
        recalcStl(s, status, { cacheOnly: true });
      }
      function close() {
        wrap.classList.remove('stl-model--open');
        btn.setAttribute('aria-expanded', 'false');
        try { doc().removeEventListener('mousedown', onDown, true); doc().removeEventListener('keydown', onKey, true); } catch (e) { /* window gone */ }
        if (!recalcBusy) {
          (radios[stlSelValue(resultStl)] || radios['1']).r.checked = true;
          ext.checked = resultStl.stl_extend;
          modelSync();
        }
      }
      function open() {
        wrap.classList.add('stl-model--open');
        btn.setAttribute('aria-expanded', 'true');
        modelSync();
        doc().addEventListener('mousedown', onDown, true);
        doc().addEventListener('keydown', onKey, true);
      }
      modelIsOpen = () => wrap.classList.contains('stl-model--open');
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (wrap.classList.contains('stl-model--open')) { close(); return; }
        open();
      });
      act.addEventListener('click', () => recalcStl(selected(), status));
      cmpRun.addEventListener('click', () => runMissing(status));
      btn.setAttribute('aria-expanded', 'false');
      modelSync();
      if (opts.view?.modelOpen) open();   // reopened after a switch from the box: keep the box open
    }
    // Runs one decomposition setting (Alpha + Lambda) on the kept rows and caches it. Returns the new result.
    async function runSetting(settings, onText) {
      const ei = analysisJson?.engineInput;
      if (!ei?.rows?.length) throw new Error('this result has no raw data (older format). Run the analysis again first.');
      const key = analysisJson?.cacheBase ? analysisJson.cacheBase + stlSuffix(settings) : null;
      const payload = { ...ei.payload, ...settings };
      const types = hasBothTypes ? ['alpha', 'lambda'] : ['lambda'];
      const prog = {};
      const show = () => onText(types.map(t => `${t === 'alpha' ? 'Alpha' : 'Lambda'} ${prog[t] || 'starting'}`).join(' · '));
      show();
      const settled = await Promise.allSettled(types.map(t =>
        runLocalJob({ ...payload, ...ENGINE_VALUE_COLS[t], rows: ei.rows.map(r => ({ ...r })) },   // copies: kept rows never change
          { onProgress: p => { prog[t] = `${p.done}/${p.total}`; show(); } })));
      const next = { ...analysisJson, errors: {}, engineInput: { rows: ei.rows, payload } };
      settled.forEach((r, i) => {
        const t = types[i];
        if (r.status === 'fulfilled' && r.value && r.value.by_dcp) { next[t] = r.value; return; }
        next[t] = null;
        next.errors[t] = describeJobError(r.status === 'rejected' ? r.reason : (r.value && r.value.error) || 'Empty result');
      });
      if (types.every(t => !next[t])) throw new Error(types.map(t => `${t}: ${next.errors[t]}`).join(' · '));
      next.meta = { ...(analysisJson.meta || {}), generatedAt: new Date().toISOString() };
      if (key && !Object.keys(next.errors).length) await setCached(key, next);
      document.querySelectorAll('.rm-ai-btn--seasonality').forEach(updateCacheBadge);
      return next;
    }
    // Selection to carry over when the viewer reopens with another decomposition
    const currentView = () => ({ type: analysisType, dcp: elDcp.value, dep: elDep.value, expand: expandMode, modelOpen: modelIsOpen(), cmpExcluded: [...cmpExcluded] });
    // cacheOnly: open the cached result, never start a run (used when a choice is clicked)
    async function recalcStl(settings, status, { cacheOnly = false } = {}) {
      if (recalcBusy) return;
      // Each setting has its own cache entry: switching and back opens it instead of running again
      const key = analysisJson?.cacheBase ? analysisJson.cacheBase + stlSuffix(settings) : null;
      if (key) {
        const hit = await getCached(key);
        if (hit) {
          try { unsafeWindow.proshack.lastStlYoy = hit; } catch (e) { /* page object not available */ }
          const view = currentView();
          dispose();
          showStlModal(hit, { fromCache: true, view });
          return;
        }
      }
      if (cacheOnly) { modelSync(); return; }   // cache entry expired meanwhile: the box now offers Run
      if (!analysisJson?.engineInput?.rows?.length) return;
      recalcBusy = true; modelFailed = false; modelSync();
      status.className = 'stl-model__status';
      try {
        const next = await runSetting(settings, txt => { status.textContent = `${stlShort(settings)}: ${txt}`; });
        saveStlSettings(settings);   // only used when STL_REMEMBER_CHOICE is true
        try { unsafeWindow.proshack.lastStlYoy = next; } catch (e) { /* page object not available */ }
        recalcBusy = false;
        const view = currentView();
        dispose();
        showStlModal(next, { fromCache: false, view });
      } catch (e) {
        console.error('[RM AI] STL recalculation failed', e);
        recalcBusy = false;
        modelFailed = true;
        status.className = 'stl-model__status stl-model__status--bad';
        status.textContent = `Run failed: ${describeJobError(e)}`;
        modelSync();
      }
    }

    // ─── Compare methods: the five decomposition settings together (band + median trend + agreement chip) ──────
    const CMP_METHODS = [['1', false], ['1', true], ['0', false], ['0', true], ['str', false]].map(([v, e]) => stlFromSel(v, e));
    let cmpOn = tsOpts.compareMethods === true;
    const cmpData = new Map();   // stlSuffix → { alpha, lambda } / { by_dcp } (no raw rows, to save memory)
    const cmpExcluded = new Set(Array.isArray(opts.view?.cmpExcluded) ? opts.view.cmpExcluded : []);   // stlSuffix left out by the user
    let cmpLoading = null, cmpLoaded = false;
    const agreeMemo = new Map();
    const slimResult = a => (a ? { alpha: a.alpha, lambda: a.lambda, by_dcp: a.by_dcp } : null);
    const byDcpOf = (a, type) => !a ? {} : (a.alpha !== undefined || a.lambda !== undefined)
      ? ((type === 'alpha' ? a.alpha : a.lambda)?.by_dcp || {}) : (a.by_dcp || {});
    const cmpKeyOf = s => (analysisJson?.cacheBase ? analysisJson.cacheBase + stlSuffix(s) : null);
    const cmpInUse = s => stlSuffix(s) === stlSuffix(resultStl);
    const cmpCached = s => { const k = cmpKeyOf(s); return !!k && isCached(k); };
    const cmpRunnable = s => !(s.seasonal_method === 'str' && strBlocker());
    const cmpReady = () => CMP_METHODS.filter(s => cmpInUse(s) || cmpCached(s));
    const cmpMissing = () => CMP_METHODS.filter(s => !cmpInUse(s) && !cmpCached(s) && cmpRunnable(s));
    // Loads the current result + every setting cached today (once; later runs are added as they finish)
    function loadCmp() {
      if (cmpLoading) return cmpLoading;
      cmpLoading = (async () => {
        cmpData.set(stlSuffix(resultStl), slimResult(analysisJson));
        for (const s of CMP_METHODS) {
          const suf = stlSuffix(s);
          if (cmpData.has(suf) || !cmpCached(s)) continue;
          const hit = await getCached(cmpKeyOf(s));
          if (hit) cmpData.set(suf, slimResult(hit));
        }
        cmpLoaded = true;
        agreeMemo.clear();
      })();
      return cmpLoading;
    }
    // Trend (history) + trend forecast (after the history) of every loaded method for one series
    function methodTrends(type, dcp, dep) {
      const out = [];
      CMP_METHODS.forEach(s => {
        if (cmpExcluded.has(stlSuffix(s))) return;
        const a = cmpData.get(stlSuffix(s));
        if (!a) return;
        const d = byDcpOf(a, type || 'lambda')[`dcp${dcp}_${dep}`];
        if (!d || d.error || !Array.isArray(d.historical?.trend)) return;
        const map = new Map();
        let histEnd = -Infinity, histStart = Infinity;
        (d.historical.dates || []).forEach((ds, i) => {
          const t = dayMs(ds), v = d.historical.trend[i];
          if (!Number.isFinite(t) || v == null || !Number.isFinite(v)) return;
          map.set(t, v); histEnd = Math.max(histEnd, t); histStart = Math.min(histStart, t);
        });
        if (!map.size) return;
        (d.trend_forecast?.dates || []).forEach((ds, i) => {
          const t = dayMs(ds), v = d.trend_forecast.values?.[i];
          if (Number.isFinite(t) && t > histEnd && v != null && Number.isFinite(v)) map.set(t, v);
        });
        out.push({ s, name: stlShort(s), map, histEnd, histStart, d });
      });
      return out;
    }
    // Time Series datasets: lower edge, band (filled to the lower edge) and median trend
    function buildMethodBand(dcp, dep) {
      const list = methodTrends(curType(), dcp, dep);
      if (list.length < AGREE_MIN_METHODS) return [];
      const ts = [...new Set(list.flatMap(m => [...m.map.keys()]))].sort((a, b) => a - b);
      const lo = [], hi = [], med = [];
      ts.forEach(t => {
        const v = list.map(m => m.map.get(t)).filter(x => x != null).sort((a, b) => a - b);
        if (v.length < AGREE_MIN_METHODS) return;
        const n = v.length, md = n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
        lo.push({ x: t, y: v[0] }); hi.push({ x: t, y: v[n - 1] }); med.push({ x: t, y: md });
      });
      if (!med.length) return [];
      const GREEN = '0, 128, 0';
      return [
        { _bandLower: true, label: 'Method range lower', data: lo, borderWidth: 0, pointRadius: 0, fill: false, order: 8 },
        { _key: 'Method range', label: `Method range (lowest → highest trend, ${list.length} of ${CMP_METHODS.length} methods)`, data: hi,
          borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: `rgba(${GREEN}, 0.13)`, order: 8 },
        { _key: 'Method median trend', label: `Median trend of ${list.length} methods`, data: med,
          borderColor: 'rgb(0, 90, 0)', backgroundColor: 'transparent', borderWidth: 2, borderDash: [2, 3], pointRadius: 0, order: 1 },
      ];
    }
    // Agreement score for one series: P75 over the last AGREE_WINDOW_DAYS of (highest − lowest trend) ÷ scale
    function agreementFor(type, dcp, dep) {
      const mk2 = `${type}|${dcp}|${dep}|${cmpData.size}|${[...cmpExcluded].sort().join(',')}`;
      if (agreeMemo.has(mk2)) return agreeMemo.get(mk2);
      const res = (() => {
        const list = methodTrends(type, dcp, dep);
        const n = list.length;
        if (n < AGREE_MIN_METHODS) return { n, level: 'na' };
        const end = Math.min(...list.map(m => m.histEnd));
        const from = end - AGREE_WINDOW_DAYS * 864e5;
        const days = [...list[0].map.keys()].filter(t => t >= from && t <= end && list.every(m => m.map.has(t))).sort((a, b) => a - b);
        if (days.length < 7) return { n, level: 'na', why: 'too few common dates' };
        const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b), i = (s.length - 1) * p, a = Math.floor(i), b = Math.ceil(i); return s[a] + (s[b] - s[a]) * (i - a); };
        // scale: median trend level, but never below the IQR of the last year's actuals (small / near-zero series)
        const level = q(days.map(t => q(list.map(m => m.map.get(t)), 0.5)), 0.5);
        const d = list[0].d, acts = [];
        (d.historical?.dates || []).forEach((ds, i) => {
          const t = dayMs(ds), v = d.historical.actual?.[i];
          if (t >= end - 365 * 864e5 && v != null && Number.isFinite(v) && v !== 0) acts.push(v);
        });
        const iqr = acts.length >= 8 ? q(acts, 0.75) - q(acts, 0.25) : 0;
        const scale = Math.max(Math.abs(level), iqr);
        if (!(scale > 0)) return { n, level: 'na', why: 'no level to compare with' };
        const scoreOf = sub => {
          const rs = days.map(t => { const v = sub.map(m => m.map.get(t)); return (Math.max(...v) - Math.min(...v)) / scale; });
          return { score: q(rs, 0.75), end: rs[rs.length - 1] };
        };
        const all = scoreOf(list);
        let odd = null;
        if (all.score >= AGREE_GREEN) {
          let best = null;
          list.forEach((m, i) => {
            const sc = scoreOf(list.filter((_, j) => j !== i)).score;
            if (!best || sc < best.sc) best = { sc, name: m.name };
          });
          if (best && best.sc <= all.score / 2) odd = best.name;
        }
        let level2 = all.score < AGREE_GREEN ? 'ok' : all.score <= AGREE_RED ? 'mid' : 'bad';
        const span = Math.min(...list.map(m => m.histEnd - m.histStart)) / 864e5;
        const short = span < AGREE_SHORT_DAYS;
        if (short && level2 === 'ok') level2 = 'mid';
        return { n, level: level2, score: all.score, end: all.end, odd, short, names: list.map(m => m.name) };
      })();
      agreeMemo.set(mk2, res);
      return res;
    }
    const rerenderCmp = () => { renderTs(); renderSeas(); };
    const LEVEL_RANK = { ok: 0, mid: 1, bad: 2 };
    const AGREE_WORDS = { ok: 'Methods agree', mid: 'Methods partly agree', bad: 'Methods disagree' };
    // Historical Mean per ISO week of every included method, Absolute or Relative scale
    function methodSeasons(type, dcp, dep, rel) {
      const out = [];
      CMP_METHODS.forEach(s => {
        if (cmpExcluded.has(stlSuffix(s))) return;
        const a = cmpData.get(stlSuffix(s));
        if (!a) return;
        const d = byDcpOf(a, type || 'lambda')[`dcp${dcp}_${dep}`];
        const root = d && !d.error ? (rel ? d.relative_weekly_seasonality : d.weekly_seasonality) : null;
        if (!root?.historical?.weeks) return;
        const m = wkMap(root.historical, 'mean');
        const mean = new Map();
        Object.keys(m).forEach(w => { const v = m[w]; if (v != null && Number.isFinite(v)) mean.set(+w, v); });
        if (mean.size) out.push({ s, name: stlShort(s), mean });
      });
      return out;
    }
    // Weekly Seasonality datasets (category axis = ISO weeks): lower edge, band, median
    function buildSeasMethodBand(dcp, dep, weeks) {
      const list = methodSeasons(curType(), dcp, dep, scaleMode === 'relative');
      if (list.length < AGREE_MIN_METHODS) return [];
      const lo = [], hi = [], med = [];
      weeks.forEach(w => {
        const v = list.map(m => m.mean.get(w)).filter(x => x != null).sort((a, b) => a - b);
        if (v.length < AGREE_MIN_METHODS) { lo.push(null); hi.push(null); med.push(null); return; }
        const n = v.length;
        lo.push(v[0]); hi.push(v[n - 1]); med.push(n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2);
      });
      if (!med.some(v => v != null)) return [];
      return [
        { label: 'Method range lower', data: lo, borderWidth: 0, pointRadius: 0, fill: false, spanGaps: false, order: 9 },
        { label: `Method range (${list.length} methods)`, data: hi, borderWidth: 0, pointRadius: 0, fill: '-1',
          backgroundColor: 'rgba(0, 128, 0, 0.13)', spanGaps: false, order: 9 },
        { label: `Median of ${list.length} methods`, data: med, borderColor: 'rgb(0, 90, 0)', backgroundColor: 'transparent',
          borderWidth: 2, borderDash: [2, 3], pointRadius: 0, spanGaps: false, order: 0 },
      ];
    }
    // Season agreement (Relative scale): P90 over ISO weeks of (highest − lowest effect); peak / low week check
    function seasAgreementFor(type, dcp, dep) {
      const mk2 = `seas|${type}|${dcp}|${dep}|${cmpData.size}|${[...cmpExcluded].sort().join(',')}`;
      if (agreeMemo.has(mk2)) return agreeMemo.get(mk2);
      const res = (() => {
        const list = methodSeasons(type, dcp, dep, true);
        const n = list.length;
        if (n < AGREE_MIN_METHODS) return { n, level: 'na' };
        const weeks = [...list[0].mean.keys()].filter(w => list.every(m => m.mean.has(w))).sort((a, b) => a - b);
        if (weeks.length < 10) return { n, level: 'na', why: 'too few common weeks' };
        const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b), i = (s.length - 1) * p, a = Math.floor(i), b = Math.ceil(i); return s[a] + (s[b] - s[a]) * (i - a); };
        const scoreOf = sub => q(weeks.map(w => { const v = sub.map(m => m.mean.get(w)); return Math.max(...v) - Math.min(...v); }), 0.9);
        const score = scoreOf(list);
        // peak / low week of each method; circular distance between ISO weeks
        const ext = (m, pick) => weeks.reduce((b, w) => (b == null || pick(m.mean.get(w), m.mean.get(b)) ? w : b), null);
        const wDist = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 52 - d); };
        const spreadW = arr => Math.max(...arr.flatMap(a => arr.map(b => wDist(a, b))));
        const peaks = list.map(m => ext(m, (x, y) => x > y)), lows = list.map(m => ext(m, (x, y) => x < y));
        const peakOff = spreadW(peaks) > AGREE_PEAK_TOL_WEEKS, lowOff = spreadW(lows) > AGREE_PEAK_TOL_WEEKS;
        let odd = null;
        if (score >= AGREE_SEAS_GREEN) {
          let best = null;
          list.forEach((m, i) => { const sc = scoreOf(list.filter((_, j) => j !== i)); if (!best || sc < best.sc) best = { sc, name: m.name }; });
          if (best && best.sc <= score / 2) odd = best.name;
        }
        let level = score < AGREE_SEAS_GREEN ? 'ok' : score <= AGREE_SEAS_RED ? 'mid' : 'bad';
        if (peakOff || lowOff) level = 'bad';
        return { n, level, score, odd, peakOff, lowOff, peaks, lows, names: list.map(m => m.name) };
      })();
      agreeMemo.set(mk2, res);
      return res;
    }
    const seasDetail = s => [
      `Season: the methods' weekly effects differ by ${(s.score * 100).toFixed(1)} points (90% of weeks are closer than that).`,
      `Season: green below ${Math.round(AGREE_SEAS_GREEN * 100)} points, red above ${Math.round(AGREE_SEAS_RED * 100)}.`,
      s.peakOff ? `Season: the methods disagree on the busiest week (weeks ${[...new Set(s.peaks)].sort((a, b) => a - b).join(', ')}).` : '',
      s.lowOff ? `Season: the methods disagree on the quietest week (weeks ${[...new Set(s.lows)].sort((a, b) => a - b).join(', ')}).` : '',
      s.odd ? `Season: most of the difference comes from ${s.odd}.` : '',
    ].filter(Boolean);
    function renderSeasAgreeChip(dcp, dep) {
      const el = elSeasAgree;
      el.innerHTML = '';
      el.className = 'stl-agree';
      el.title = '';
      if (!cmpOn) { el.style.display = 'none'; return; }
      el.style.display = '';
      const txt = mk('span');
      el.append(mk('span', 'stl-agree__dot'), txt);
      if (!cmpLoaded) { txt.textContent = 'Comparing methods…'; return; }
      const s = seasAgreementFor(curType(), dcp, dep);
      if (s.level === 'na') {
        el.classList.add('stl-agree--na');
        txt.textContent = s.n < AGREE_MIN_METHODS ? `Season: ${s.n} of ${CMP_METHODS.length} methods (needs ${AGREE_MIN_METHODS})` : `Season: no score (${s.why})`;
      } else {
        el.classList.add(`stl-agree--${s.level}`);
        txt.textContent = `Season: ${AGREE_WORDS[s.level].toLowerCase()} · ${s.n}/${CMP_METHODS.length}` +
          (s.peakOff || s.lowOff ? ` · ${s.peakOff ? 'peak' : 'low'} week differs` : '');
        el.title = [`Methods compared: ${s.names.join(', ')}.`, ...seasDetail(s)].join('\n');
      }
      el.appendChild(makeInfo(AGREE_INFO, { left: true, label: 'About Compare methods' }));
    }
    function renderAgreeChip(dcp, dep, infPct) {
      elAgree.innerHTML = '';
      elAgree.className = 'stl-agree';
      if (!cmpOn) { elAgree.style.display = 'none'; return; }
      elAgree.style.display = '';
      const pct = x => `${(x * 100).toFixed(1)}%`;
      const dot = mk('span', 'stl-agree__dot');
      const txt = mk('span');
      elAgree.append(dot, txt);
      if (!cmpLoaded) { txt.textContent = 'Comparing methods…'; return; }
      const a = agreementFor(curType(), dcp, dep);
      const total = CMP_METHODS.length;
      if (a.level === 'na') {
        elAgree.classList.add('stl-agree--na');
        txt.textContent = a.n < AGREE_MIN_METHODS
          ? `Compare methods: ${a.n} of ${total} in use (needs ${AGREE_MIN_METHODS})${cmpExcluded.size ? ` · ${cmpExcluded.size} excluded` : ''}`
          : `Compare methods: no score (${a.why})`;
        elAgree.title = a.n < AGREE_MIN_METHODS ? 'Open the Decomposition box and use "Run missing" to compute the other methods.' : '';
        elAgree.appendChild(makeInfo(AGREE_INFO, { left: true, label: 'About Compare methods' }));
        return;
      }
      const words = AGREE_WORDS;
      const sa = seasAgreementFor(curType(), dcp, dep);
      const seasWorse = sa.level !== 'na' && LEVEL_RANK[sa.level] > LEVEL_RANK[a.level];
      const overall = seasWorse ? sa.level : a.level;   // worse of trend and season
      elAgree.classList.add(`stl-agree--${overall}`);
      let inf = '', infLong = '';
      if (infPct != null && Math.abs(infPct) >= 0.005) {
        const ratio = Math.abs(infPct) / Math.max(a.score, 1e-9);
        inf = ratio > 2 ? 'influence clear' : ratio >= 1 ? 'influence borderline' : 'influence unclear';
        infLong = ratio > 2
          ? `The influence (${fmtPct(infPct)}) is much bigger than the method spread (${pct(a.score)}): the data is clear enough to judge it.`
          : ratio >= 1
            ? `The influence (${fmtPct(infPct)}) is only a little bigger than the method spread (${pct(a.score)}): judge it with care.`
            : `The influence (${fmtPct(infPct)}) is smaller than the method spread (${pct(a.score)}): the data cannot confirm or reject it.`;
      }
      const nEx = cmpExcluded.size;
      txt.textContent = `${words[overall]}${seasWorse ? ' (season)' : ''} · ${a.n}/${total}${nEx ? ` (${nEx} excluded)` : ''}${inf ? ` · ${inf}` : ''}`;
      elAgree.title = [
        `Methods compared: ${a.names.join(', ')}.`,
        nEx ? `Excluded by you: ${CMP_METHODS.filter(s => cmpExcluded.has(stlSuffix(s))).map(stlShort).join(', ')}.` : '',
        `Spread of their trends over the last ${Math.round(AGREE_WINDOW_DAYS / 7)} weeks: ${pct(a.score)} (most days), ${pct(a.end)} on the last day.`,
        `Green below ${pct(AGREE_GREEN)}, red above ${pct(AGREE_RED)}.`,
        a.odd ? `Most of the difference comes from ${a.odd}.` : '',
        a.short ? 'Less than 2 years of history: never shown as fully agreeing.' : '',
        `Trend alone: ${words[a.level].toLowerCase()}.`,
        ...(sa.level !== 'na' ? [`Season alone: ${words[sa.level].toLowerCase()}.`, ...seasDetail(sa)] : []),
        infLong,
      ].filter(Boolean).join('\n');
      elAgree.appendChild(makeInfo(AGREE_INFO, { left: true, label: 'About Compare methods' }));
    }
    const AGREE_INFO =
      '<b>Do the methods agree?</b><br>' +
      'The history can be split into trend and season in five different ways (the options in the Decomposition box). ' +
      'If they all draw about the same trend, you can trust it. If they draw different trends, the data does not clearly ' +
      'show what is happening, and influences should be judged with care.<br><br>' +
      '<b>On the charts:</b> the <b>green shaded area</b> goes from the lowest to the highest line of the methods ' +
      '(trend on the Time Series chart, yearly pattern on the Weekly Seasonality chart); narrow is good. ' +
      'The <b>dotted dark-green line</b> is the middle one of them.<br><br>' +
      '<b>Season label</b> (Weekly Seasonality chart): do the methods draw the same yearly pattern? ' +
      `Agree when they differ by less than ${Math.round(AGREE_SEAS_GREEN * 100)} points in most weeks, ` +
      `disagree above ${Math.round(AGREE_SEAS_RED * 100)} points, or when they don’t agree on the busiest or quietest week of the year. ` +
      'The Time Series label shows the worse of trend and season.<br><br>' +
      '<b>The label:</b> how far apart the trends are over the last 12 weeks, compared with the size of the series. ' +
      `<b style="color:#4ade80">Agree</b> below ${Math.round(AGREE_GREEN * 100)}%, ` +
      `<b style="color:#fbbf24">partly</b> up to ${Math.round(AGREE_RED * 100)}%, <b style="color:#f87171">disagree</b> above that. ` +
      'Hover the label for the numbers and, if one method is the odd one out, which one.<br><br>' +
      '<b>Influence clear / borderline / unclear:</b> is the influence bigger than the disagreement between the methods? ' +
      'If it is not, the data cannot tell whether the influence is right.<br><br>' +
      `Needs at least ${AGREE_MIN_METHODS} of the ${CMP_METHODS.length} methods (use “Run missing”). Results are kept until midnight.`;
    function setCompare(on) {
      cmpOn = on;
      saveTsOpts();
      if (!on) { rerenderCmp(); return; }
      rerenderCmp();   // shows "Comparing methods…" until loaded
      loadCmp().then(() => { if (modalEl.isConnected && cmpOn) rerenderCmp(); });
    }
    if (cmpOn) loadCmp().then(() => { if (modalEl.isConnected && cmpOn) rerenderCmp(); });
    // Runs every missing setting one after the other; each is cached and added to the band as soon as it is done
    async function runMissing(status) {
      if (recalcBusy) return;
      const todo = cmpMissing();
      if (!todo.length) return;
      recalcBusy = true; modelFailed = false; modelSync();
      status.className = 'stl-model__status';
      await loadCmp();
      const fails = [];
      for (let i = 0; i < todo.length; i++) {
        const s = todo[i];
        try {
          const next = await runSetting(s, txt => { status.textContent = `Run missing ${i + 1}/${todo.length} · ${stlShort(s)}: ${txt}`; });
          cmpData.set(stlSuffix(s), slimResult(next));
          agreeMemo.clear();
          if (!modalEl.isConnected) return;
          if (cmpOn) rerenderCmp();
        } catch (e) {
          console.error('[RM AI] Run missing failed', stlShort(s), e);
          fails.push(`${stlShort(s)}: ${describeJobError(e)}`);
        }
        if (!modalEl.isConnected) return;
        modelSync();
      }
      recalcBusy = false;
      modelFailed = fails.length > 0;
      status.className = 'stl-model__status' + (fails.length ? ' stl-model__status--bad' : '');
      status.textContent = fails.length ? `Some runs failed: ${fails.join(' · ')}` : 'All methods ready.';
      modelSync();
    }

    // ─── Viewer header: small "update available" pill (always shown while an update is pending, even after the
    // page banner was closed with ×). Uses the last update check; never fetches anything itself.
    function renderUpdatePill() {
      const pill = modalEl.querySelector('#stl-upd');
      if (!pill) return;
      pill.innerHTML = '';
      pill.className = 'stl-upd';
      let cur = '', remote = null;
      try { cur = installedVersion(); remote = updateGate.remote; } catch (e) { return; }   // update check not loaded
      if (!remote || verCmp(remote, cur) <= 0) return;
      const txt = mk('span', null, `ForecastIQ ${remote} available (you have ${cur})`);
      const go = mk('button', 'stl-upd__btn', 'Update');
      go.type = 'button';
      go.title = 'Opens the script manager\'s update page';
      go.addEventListener('click', e => {
        e.stopPropagation();
        window.open(UPDATE_SCRIPT_URL, '_blank');
        pill.classList.add('stl-upd--done');
        txt.textContent = 'After installing the update, reload this page (F5)';
      });
      pill.append(mk('span', 'stl-upd__dot'), txt, go);
      pill.classList.add('stl-upd--on');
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
      chip('Model', stlShort(resultStl));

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

    // ── Time Series 'Variables' list (replaces the chart legend) ──
    // A series is remembered by a key that stays the same when the DCP / departure / model tag in its label changes.
    const tsKey = ds => ds._key || ds.label;
    const tsInList = ds => ds.label !== 'YoY lower' && !ds._bandLower;   // lower edges are drawn with their band; never listed
    const tsShown = ds => !tsHidden.has(ds.label === 'YoY lower' ? 'YoY range (by year)' : ds._bandLower ? 'Method range' : tsKey(ds));
    function tsVarsBtnText() {
      const n = tsHidden.size;
      return n ? `Variables (${n} hidden) ▾` : 'Variables ▾';
    }
    // Apply the hidden set to every Time Series chart (single + expand mode)
    function applyTsHidden() {
      allTsCharts().forEach(ch => {
        ch.data.datasets.forEach((ds, i) => ch.setDatasetVisibility(i, tsShown(ds)));
        ch.update('none');
      });
      doc().querySelectorAll('.stl-vars__btn').forEach(b => { b.textContent = tsVarsBtnText(); });
    }
    // Small sample of how the series is drawn: dot, line (dashed or not) or band
    function tsSwatch(ds, item) {
      const sw = mk('span', 'stl-vars__sw'), i = mk('i');
      const col = v => (typeof v === 'string' ? v : '#94a3b8');
      if (ds.showLine === false) {
        i.style.cssText = `width:8px;height:8px;border-radius:50%;background:${col(item?.fillStyle ?? ds.backgroundColor)}`;
      } else if ((ds.borderWidth ?? 3) === 0) {
        i.style.cssText = `width:20px;height:8px;border-radius:2px;background:${col(ds.backgroundColor)}`;
      } else {
        const dash = Array.isArray(ds.borderDash) && ds.borderDash.length ? 'dashed' : 'solid';
        i.style.cssText = `width:20px;height:0;border-top:${Math.max(2, Math.min(3, ds.borderWidth || 2))}px ${dash} ${col(item?.strokeStyle ?? ds.borderColor)}`;
      }
      sw.appendChild(i);
      return sw;
    }
    function variablesControl(getChart) {
      const wrap = mk('span', 'stl-vars');
      const btn = mk('button', 'stl-vars__btn', tsVarsBtnText());
      btn.type = 'button';
      btn.title = 'Choose which series are drawn on the chart';
      const pop = mk('div', 'stl-vars__pop');
      wrap.append(btn, pop);
      const fill = () => {
        pop.innerHTML = '';
        const ch = getChart();
        const sets = ch ? ch.data.datasets : [];
        if (!sets.length) { pop.appendChild(mk('div', 'stl-vars__item', 'No series on this chart.')); return; }
        let labels = [];
        try { labels = Chart.defaults.plugins.legend.labels.generateLabels(ch); } catch (e) { /* plain swatches */ }
        const acts = mk('div', 'stl-vars__actions');
        const all = mk('button', 'stl-link', 'Show all'), none = mk('button', 'stl-link', 'Hide all');
        all.type = none.type = 'button';
        all.addEventListener('click', () => { sets.filter(tsInList).forEach(ds => tsHidden.delete(tsKey(ds))); applyTsHidden(); fill(); });
        none.addEventListener('click', () => { sets.filter(tsInList).forEach(ds => tsHidden.add(tsKey(ds))); applyTsHidden(); fill(); });
        acts.append(all, none);
        pop.appendChild(acts);
        sets.forEach((ds, idx) => {
          if (!tsInList(ds)) return;
          const on = !tsHidden.has(tsKey(ds));
          const row = mk('label', 'stl-vars__item' + (on ? '' : ' stl-vars__item--off'));
          const cb = mk('input');
          cb.type = 'checkbox';
          cb.checked = on;
          cb.addEventListener('change', () => {
            if (cb.checked) tsHidden.delete(tsKey(ds)); else tsHidden.add(tsKey(ds));
            row.classList.toggle('stl-vars__item--off', !cb.checked);
            applyTsHidden();
          });
          row.append(cb, tsSwatch(ds, labels.find(l => l.datasetIndex === idx)), mk('span', 'stl-vars__text', ds.label));
          pop.appendChild(row);
        });
      };
      const close = () => {
        wrap.classList.remove('stl-vars--open');
        try { doc().removeEventListener('mousedown', onDown, true); doc().removeEventListener('keydown', onKey, true); } catch (e) { /* window gone */ }
        if (tsVarsOpen?.close === close) tsVarsOpen = null;
      };
      const onDown = e => { if (!wrap.contains(e.target)) close(); };
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (wrap.classList.contains('stl-vars--open')) { close(); return; }
        tsVarsOpen?.close();
        fill();
        wrap.classList.add('stl-vars--open');
        doc().addEventListener('mousedown', onDown, true);
        doc().addEventListener('keydown', onKey, true);
        tsVarsOpen = { close };
      });
      return wrap;
    }

    // Status strip: reliability badge, method ladder and the top reasons
    // opts.variables: () => chart — adds the Time Series 'Variables' button before 'How to read this'
    function renderStatus(slot, ass, opts = {}) {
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
      if (opts.variables) strip.appendChild(variablesControl(opts.variables));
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
    // Esc stops drawing. One listener, on the document the modal is in now (main page or pop-out).
    let drawEsc = null;                                          // { doc, fn }
    function unbindDrawEsc() {
      if (!drawEsc) return;
      try { drawEsc.doc.removeEventListener('keydown', drawEsc.fn); } catch (e) { /* window gone */ }
      drawEsc = null;
    }
    function bindDrawEsc() {
      const d = doc();
      if (drawEsc?.doc === d) return;
      unbindDrawEsc();
      const fn = e => { if (e.key === 'Escape' && wcState.draw.tool) { wcState.draw.tool = null; wcState.draw.sync?.(); } };
      d.addEventListener('keydown', fn);
      drawEsc = { doc: d, fn };
    }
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
        const t = dayMs(s), a = h.actual?.[i], tr = h.trend?.[i];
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
        bindDrawEsc();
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
    function multiItem(list, dcp, dep, withNote, statusOpts) {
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
      renderStatus(status, assessFor(curType(), dcp, dep), statusOpts);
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
        tsVarsOpen?.close();
        renderStatus(modalEl.querySelector('#ts-status'), assessFor(curType(), dcp, dep), { variables: () => chartTs });
        const r = drawTs(tsCanvas, dcp, dep);
        const excluded = r.d?.data_quality?.excluded_count;
        subEl.textContent = r.d && !r.d.error
          ? `— ${typeTag()}DCP ${dcp} · ${depLabel(dep)}${excluded ? ` · ${excluded} zero/invalid excluded` : ''}` : '';
        chartTs = r.chart || null;
        tsBounds = r.bounds || null;
        setInfLabel(elTsInf, r.infPct ?? null, r.nInf);
        renderAgreeChip(dcp, dep, r.infPct ?? null);
        boundsList = [tsBounds];
        renderCmpChip();
      } else {
        const list = multiList(tsCanvas, true);
        const pairs = expandPairs();
        subEl.textContent = expandMode === 'deps'
          ? `— ${typeTag()}DCP ${elDcp.value} · all departure times (${pairs.length})`
          : `— ${typeTag()}${depLabel(elDep.value)} · all DCPs (${pairs.length})`;
        setInfLabel(elTsInf, null, 0);
        elAgree.style.display = 'none';  // agreement chip: single series only (the band is drawn on every chart)
        elCmp.style.display = 'none';   // compare overlay is single-series only
        if (!pairs.length) list.appendChild(mk('div', 'stl-empty-state', 'No series available.'));
        tsVarsOpen?.close();
        pairs.forEach(({ dcp, dep }) => {
          let itChart = null;
          const it = multiItem(list, dcp, dep, false, { variables: () => itChart });
          const r = drawTs(it.canvas, dcp, dep);
          itChart = r.chart || null;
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

    // ── Auto YoY pattern ──
    // Straight from the Weekly Seasonality chart of the same series (dcp, dep — ALL included): Historical Mean of the
    // ISO week, in the chart's scale. Absolute: trend forecast + mean; Relative: trend forecast × (1 + mean).
    // Read back like the engine's forecast_derived (÷ weekday factor − trend forecast, mean per ISO week) it returns
    // exactly the Historical Mean. Band = mean ± 1σ (hidden when the chart hides its band).
    // Returns the YoY lower / range / line datasets for one Time Series chart ([] when off or no data).
    // Same calendar date one year back, snapped to the same weekday (nearest), then its ISO week
    function calAlignedWeek(t) {
      const d = new Date(t);
      const ref = new Date(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), d.getUTCDate()));
      let diff = (d.getUTCDay() - ref.getUTCDay() + 7) % 7;  // 0..6
      if (diff > 3) diff -= 7;                                // nearest same weekday
      ref.setUTCDate(ref.getUTCDate() + diff);
      return isoWeekYear(ref.toISOString().slice(0, 10)).week;
    }

    function buildYoyDatasets({ dcp, dep, histMap, fcDates, fcValues, factorAt, smooth, lambdaWeightAt, smoothTag }) {
      const out = [];
      if (!showYoy || !fcDates.length) return out;
      const d = storeFor(curType())[`dcp${dcp}_${dep}`];
      const rel = scaleMode === 'relative';
      const hist = (rel ? d?.relative_weekly_seasonality : d?.weekly_seasonality)?.historical;
      if (!hist?.weeks) return out;
      const mean = wkMap(hist, 'mean'), sd = wkMap(hist, 'std');
      const showBand = assessFor(curType(), dcp, dep).level !== 'bad';
      const AMBER = '217, 119, 6';
      const level = (tf, e) => rel ? tf * (1 + e) : tf + e;       // trend forecast + seasonal effect, weekday-adjusted
      const yLo = [], yHi = [], yMid = [];
      fcDates.forEach((t, i) => {
        if (histMap.has(t)) return;                               // forecast horizon only
        const tf = fcValues[i];
        if (tf == null || !Number.isFinite(tf)) return;
        //const w = isoWeekYear(new Date(t).toISOString().slice(0, 10)).week;
        const w = calAlignedWeek(t); 
        const m = mean[w];
        if (m == null || !Number.isFinite(m)) return;
        const fT = factorAt(t);                                   // back to the actual scale; smoothing divides it out again
        yMid.push({ x: t, y: level(tf, m) * fT });
        const s = sd[w];
        if (showBand && s != null && Number.isFinite(s)) {
          yLo.push({ x: t, y: level(tf, m - s) * fT });
          yHi.push({ x: t, y: level(tf, m + s) * fT });
        }
      });
      if (!yMid.length) return out;
      // Same smoothing as the other lines: weekday-adjusted, SMOOTH_WINDOW_DAYS mean + SMOOTH_PASS2_DAYS
      const sm = arr => smooth(arr.map(p => ({ x: p.x, y: p.y / factorAt(p.x),
        w: analysisType === 'alpha' ? lambdaWeightAt(p.x, 'system') : 1 })));
      if (yLo.length) {
        out.push({ _yoyBand: true, label: 'YoY lower', data: sm(yLo),
          borderWidth: 0, pointRadius: 0, fill: false, order: 7 });
        out.push({ _yoyBand: true, label: 'YoY range (by year)', data: sm(yHi),
          borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: `rgba(${AMBER}, 0.15)`, order: 7 });
      }
      out.push({ _key: 'Auto YoY pattern', label: `Auto YoY pattern (weekly Historical Mean, ${rel ? 'relative' : 'absolute'}; ${smoothTag})`,
        data: sm(yMid), borderColor: `rgb(${AMBER})`, backgroundColor: 'transparent', borderWidth: 2, borderDash: [5, 3],
        pointRadius: 0, order: 1 });
      return out;
    }

    // Draws one Time Series chart for (dcp, dep) on `canvas`
    // Holiday markers for one Time Series chart: POS holidays in the plotted range, relevance from this series' history
    function buildHolidayMarks(ser, allDates) {
      if (!showHolidays || !holCountries.size || !allDates.length) return [];
      const t0 = allDates[0], t1 = allDates[allDates.length - 1];
      // daily log gap actual vs trend (weekday-adjusted), then 3-day centred mean
      const h = ser?.historical || {}, fF = ser?.dow_factors || null, r = new Map();
      (h.dates || []).forEach((ds, i) => {
        const a = h.actual?.[i], tr = h.trend?.[i], t = dayMs(ds);
        if (!(a > 0) || !(tr > 0) || !Number.isFinite(t)) return;
        const k = (new Date(t).getUTCDay() + 6) % 7, fv = fF ? (fF[k] ?? fF[String(k)]) : 1;
        r.set(t, Math.log(a / (fv > 0 ? fv : 1) / tr));
      });
      const sm = new Map();
      r.forEach((v, t) => {
        let s = 0, n = 0;
        for (const o of [-1, 0, 1]) { const x = r.get(t + o * HDAY); if (x != null) { s += x; n++; } }
        if (n >= 2) sm.set(t, s / n);
      });
      const med = arr => { const v = [...arr].sort((x, y) => x - y), n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : NaN; };
      // one occurrence → { z, dev, off } (peak vs the 3 weeks around) or null without enough history
      const occurrence = hol => {
        const s0 = hol.t - (hol.d[0] + HOL_MARK_NEAR) * HDAY, s1 = hol.t + (hol.d[1] + HOL_MARK_NEAR) * HDAY;
        const near = [], base = [];
        for (let t = s0 - HOL_MARK_BASE * HDAY; t <= s1 + HOL_MARK_BASE * HDAY; t += HDAY) {
          const v = sm.get(t);
          if (v == null) continue;
          if (t >= s0 && t <= s1) near.push({ t, v }); else base.push(v);
        }
        if (near.length < 5 || base.length < 20) return null;
        const lvl = med(base), sd = 1.4826 * med(base.map(v => Math.abs(v - lvl)));
        if (!(sd > 0)) return null;
        let pk = near[0];
        for (const p of near) if (Math.abs(p.v - lvl) > Math.abs(pk.v - lvl)) pk = p;
        return { z: Math.abs(pk.v - lvl) / sd, dev: Math.exp(pk.v - lvl) - 1, off: Math.round((pk.t - hol.t) / HDAY) };
      };
      const y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear();
      const occ = [];
      for (let y = y0 - 1; y <= y1 + 1; y++) {
        for (const hol of holidaysInYear(y)) {
          if (hol.t < t0 - 3 * HDAY || hol.t > t1 + 3 * HDAY) continue;
          occ.push({ hol, res: occurrence(hol) });
        }
      }
      // relevance per holiday id = median over its occurrences with history
      const byId = new Map();
      occ.forEach(o => { if (o.res) { if (!byId.has(o.hol.id)) byId.set(o.hol.id, []); byId.get(o.hol.id).push(o); } });
      const lastHist = h.dates?.length ? dayMs(h.dates[h.dates.length - 1]) : -Infinity;
      const fmtD = ds => { const dt = new Date(ds + 'T00:00:00Z'); return `${weekdayOf(ds)} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`; };
      const offTxt = o => o === 0 ? 'on the day' : `${Math.abs(o)} day${Math.abs(o) > 1 ? 's' : ''} ${o < 0 ? 'before' : 'after'}`;
      const pct = v => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(0)}%`;
      const rank = { unknown: 0, low: 1, medium: 2, high: 3 };
      const items = occ.map(({ hol, res }) => {
        const hist = byId.get(hol.id) || [];
        const zs = hist.map(o => o.res.z), score = zs.length ? med(zs) : null;
        const sameWay = hist.every(o => Math.sign(o.res.dev) === Math.sign(hist[0].res.dev));   // peak vs dip agrees across years
        const level = score == null ? 'unknown' : !sameWay ? 'low'
          : score >= HOL_MARK_HIGH ? 'high' : score >= HOL_MARK_MID ? 'medium' : 'low';
        const future = hol.t > lastHist;
        const days = [...hol.days].sort((p, q) => p.date.localeCompare(q.date));
        const name = `${hol.name}${holCountries.size > 1 ? ` (${hol.cs.join(', ')})` : ''}`;
        const dateLines = days.length === 1 ? [fmtD(days[0].date)] : days.map(z => `${z.name}: ${fmtD(z.date)}`);
        const relLines = [score == null ? 'Relevance: not enough history around it'
          : `Relevance: ${level} (peak ${score.toFixed(1)}× normal spread, ${zs.length === 1 ? '1 year' : `median of ${zs.length} years`}` +
            `${sameWay ? '' : '; peak and dip in different years'})`];
        if (res && !future) relLines.push(`${new Date(hol.t).getUTCFullYear()} (this one): ${pct(res.dev)} vs trend, ${offTxt(res.off)}`);
        hist.filter(o => o.hol !== hol).sort((p, q) => q.hol.t - p.hol.t).slice(0, 4).forEach(o =>
          relLines.push(`${new Date(o.hol.t).getUTCFullYear()}: ${pct(o.res.dev)} vs trend, ${offTxt(o.res.off)}`));
        return { t: hol.t, d: hol.d, level, score: score ?? -1, future, moving: hol.rank < 3, names: [name], dateLines, relLines };
      }).sort((p, q) => p.t - q.t);
      // holidays within HOL_MARK_MERGE days → one marker (relevance and history of the stronger one)
      const merged = [];
      for (const it of items) {
        const m = merged[merged.length - 1];
        if (m && it.t - m.tLast <= HOL_MARK_MERGE * HDAY) {
          m.names.push(...it.names); m.dateLines.push(...it.dateLines); m.tLast = it.t;
          m.d = [Math.max(m.d[0], (m.t - it.t) / HDAY + it.d[0]), Math.max(m.d[1], (it.t - m.t) / HDAY + it.d[1])];
          if (rank[it.level] > rank[m.level] || (it.level === m.level && it.score > m.score)) {
            m.level = it.level; m.score = it.score; m.relLines = it.relLines;
          }
          m.future = m.future && it.future;
          m.moving = m.moving || it.moving;
        } else merged.push({ ...it, names: [...it.names], dateLines: [...it.dateLines], tLast: it.t });
      }
      return merged.map(m => ({ t: m.t, d: m.d, level: m.level, future: m.future, moving: m.moving,
        lines: [m.names.join(' + '), ...m.dateLines, ...(m.moving ? ['Moving holiday: date changes every year'] : []), ...m.relLines, ...(m.future ? ['Future date: relevance from past years'] : [])] }));
    }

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
        const t = dayMs(s);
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
      // Selected weekday only (Highlight weekday):
      //   Trend / Trend forecast = the engine run on that weekday's rows only (weekdayRun), not a rescaled overall trend.
      //   Actual / System forecast = same method as the all-days lines (centred mean + 2nd pass; lambda-weighted
      //   for Alpha when Weighted average is on), using only that weekday, window × WEEKDAY_WINDOW_SCALE.
      const weekdaySets = [];
      if (highlightDow !== '') {
        const hd = +highlightDow, wd = WEEKDAYS[hd];
        const isDay = p => dowOf(p.x) === hd;
        const hasY = p => p.y != null && Number.isFinite(p.y);
        const DARK_GREEN = '0, 100, 0';

        // Engine on this weekday only
        const run = weekdayRun(analysisType, hd);
        const w = run.status === 'done' ? run.result.by_dcp?.[`dcp${dcp}_${dep}`] : null;
        elTsDowNote.textContent =
          run.status === 'running' ? `calculating ${wd} trend…` :
          run.status === 'error'   ? `${wd} trend: ${run.error}` :
          !w || w.error            ? `${wd} trend: ${w?.error ? friendlyError(w.error) : 'no series for this DCP / departure time'}` : '';
        if (w && !w.error) {
          const series = (dates, vals) => (dates || []).map((ds, i) => ({ x: dayMs(ds), y: vals?.[i] }))
            .filter(p => Number.isFinite(p.x) && isDay(p) && hasY(p)).sort((a, b) => a.x - b.x);
          weekdaySets.push(
            { _weekday: true, label: `Trend (${wd} only, own engine run)`, data: series(w.historical?.dates, w.historical?.trend),
              borderColor: `rgb(${DARK_GREEN})`, backgroundColor: 'transparent',
              borderWidth: 2, pointRadius: 0, order: 0 },
            { _weekday: true, label: `Trend Forecast (${wd} only, own engine run)`, data: series(w.trend_forecast?.dates, w.trend_forecast?.values),
              borderColor: `rgb(${DARK_GREEN})`, backgroundColor: 'transparent',
              borderWidth: 2, borderDash: [6, 4], pointRadius: 0, order: 0 });
        }

        // Smoothed actual / system forecast of this weekday (from the loaded data, no engine needed)
        const halfDay = half * WEEKDAY_WINDOW_SCALE;
        const smoothDay = pts => {
          const first = analysisType === 'alpha' && weightedAlpha
            ? calendarWeightedMean(pts, halfDay)
            : calendarMean(pts, halfDay);
          return SMOOTH_PASS2_DAYS > 0 ? calendarMean(first, SMOOTH_PASS2_DAYS * WEEKDAY_WINDOW_SCALE / 2) : first;
        };
        // combined() divides by the weekday factor; one weekday only → back to its observed values
        const dayPts = (fMap, fVals, source) => combined(fMap, fVals, source).filter(isDay)
          .map(p => ({ x: p.x, y: p.y == null ? null : p.y * factorAt(p.x), w: p.w }));
        const sysDay = smoothDay(dayPts(sysFcMap, sysFcValues, 'system'));
        const actDay = sysDay.filter(p => histMap.has(p.x) && hasY(p));
        const fcDay  = sysDay.filter(p => !histMap.has(p.x) && sysFcMap.has(p.x) && hasY(p));
        const tagDay = `${SMOOTH_WINDOW_DAYS}w mean + ${SMOOTH_PASS2_DAYS}w${analysisType === 'alpha' && weightedAlpha ? ', lambda-weighted' : ''}`;
        weekdaySets.push(
          { _weekday: true, label: `Actual (${wd} only, ${tagDay})`, data: actDay,
            borderColor: 'rgb(0, 0, 0)', backgroundColor: 'transparent',
            borderWidth: 2, borderDash: [3, 3], pointRadius: 0, order: 0 },
          { _weekday: true, label: `System Forecast (${wd} only, ${tagDay})`, data: fcDay,
            borderColor: `rgb(${RED})`, backgroundColor: 'transparent',
            borderWidth: 2, borderDash: [3, 3], pointRadius: 0, order: 0 }
        );
        datasets.push(...weekdaySets);
      } else {
        elTsDowNote.textContent = '';
      }

      // Compared series (Correlation tab): its observed values on a right-hand axis
      const cmp = !expandMode && compareWith && !(compareWith.dcp === dcp && compareWith.dep === dep)
        ? storeFor(curType())[`dcp${compareWith.dcp}_${compareWith.dep}`] : null;
      if (cmp && !cmp.error && cmp.historical?.dates) {
        const TEAL = '13, 148, 136';
        const cF = cmp.dow_factors || null;
        const cPts = cmp.historical.dates.map((s, i) => {
          const t = dayMs(s);
          const v = cmp.historical.actual?.[i];
          const dow = (new Date(t).getUTCDay() + 6) % 7;
          const f = cF ? (cF[dow] ?? cF[String(dow)]) : 1;
          return { x: t, y: v == null || !Number.isFinite(v) || v === 0 ? null : v, adj: v == null || !Number.isFinite(v) || v === 0 ? null : v / (f > 0 ? f : 1) };
        }).sort((a, b) => a.x - b.x);
        const cName = `DCP ${compareWith.dcp} · ${depLabel(compareWith.dep)}`;
        datasets.push({ _key: 'compare: observed', label: `${cName} (observed)`, data: cPts.map(p => ({ x: p.x, y: p.y })), yAxisID: 'y2', showLine: false,
          pointRadius: dotRadius(1.5, 3.5), pointHoverRadius: 4, pointBorderWidth: 0,
          pointBackgroundColor: dotColor(TEAL), borderColor: `rgba(${TEAL}, ${OPACITY_DOTS})`,
          backgroundColor: `rgba(${TEAL}, ${OPACITY_DOTS})`, order: 6 });
        const cSmooth = SMOOTH_PASS2_DAYS > 0
          ? calendarMean(calendarMean(cPts.map(p => ({ x: p.x, y: p.adj })), half), SMOOTH_PASS2_DAYS / 2)
          : calendarMean(cPts.map(p => ({ x: p.x, y: p.adj })), half);
        datasets.push({ _key: 'compare: smoothed', label: `${cName} (observed, ${SMOOTH_WINDOW_DAYS}d mean + ${SMOOTH_PASS2_DAYS}d)`, data: cSmooth, yAxisID: 'y2',
          borderColor: `rgb(${TEAL})`, backgroundColor: 'transparent', borderWidth: 2.5, borderDash: [5, 3],
          pointRadius: 0, order: 0 });
      }
      if (dsTrendOrig) {
        datasets.push({ label: 'Trend before shift adjustment', data: dsTrendOrig,
          borderColor: 'rgba(0, 128, 0, 0.4)', backgroundColor: 'transparent',
          borderWidth: 1.5, borderDash: [3, 3], pointRadius: 0, spanGaps: false, order: 6 });
      }

      // Compare methods: band (lowest → highest trend of the methods) + median trend
      const cmpSets = cmpOn ? buildMethodBand(dcp, dep) : [];
      datasets.push(...cmpSets);
      datasets.push(...buildYoyDatasets({ dcp, dep, histDates, histMap, fcDates, fcValues, msToDay, factorAt, smooth, lambdaWeightAt, smoothTag }));

      // Sparse series (one or few flight days) are separated by null dates that come from other
      // series. Connect across them instead of leaving isolated, invisible points.
      datasets.forEach(d => { d.spanGaps = true; });
      // Series switched off in the 'Variables' list start hidden
      datasets.forEach(d => { d.hidden = !tsShown(d); });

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
                        ...finite(dsTrend), ...finite(dsForecast), ...weekdaySets.flatMap(w => finite(w.data)),
                        ...cmpSets.flatMap(w => finite(w.data))];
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
        plugins: [regimeShadePlugin, dcpRangePlugin, todayLinePlugin, holidayMarksPlugin, homologHoverPlugin],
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
            holidayMarks: { items: buildHolidayMarks(d, allDates) },
            legend: { display: false },          // series are listed in the 'Variables' button instead
            tooltip: {
              enabled: tsTips,
              filter: ctx => !ctx.dataset._yoyBand && !ctx.dataset._bandLower,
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
      if (!demandIdx) {
        try { demandIdx = buildDemandIndex(demandData); }
        catch (e) {
          console.error('[RM AI] demand index', e);
          msg(`Demand data could not be read: ${e.message || e}`);
          return;
        }
      }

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
      const p0Spread = shared.n > 1 && shared.p0 > 0 ? (shared.max - shared.min) / shared.p0 : 0;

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
        renderSeasAgreeChip(dcp, dep);
        return;
      }
      elSeasAgree.style.display = 'none';   // chip: single series only (the band is drawn on every chart)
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
            // Chart.js draws higher 'order' first, so Forecast Derived (order 1) sits on top of Influenced Derived (order 2)
            { label: 'Forecast Derived', data: fcMeanArr, borderColor: 'rgb(254, 85, 87)',
              backgroundColor: 'transparent', borderWidth: 2, pointRadius: 2, spanGaps: false, order: 1 },
            { label: 'Influenced Derived', data: infMeanArr, borderColor: 'rgb(148, 92, 249)',
              backgroundColor: 'transparent', borderWidth: 2, pointRadius: 2, spanGaps: false, order: 2 },
            // Compare methods: band + median of the methods' Historical Mean (lower edge first: the band fills to it)
            ...(cmpOn ? buildSeasMethodBand(dcp, dep, weeks) : [])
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
                filter: (item) => !item.text.includes('Hist lower') && !item.text.includes('Hist upper') && item.text !== 'Method range lower'
              }
            },
            tooltip: {
              enabled: seasTips,
              filter: (ctx) => {
                const lbl = ctx.dataset.label;
                return !lbl.includes('Hist lower') && !lbl.includes('Hist upper') && lbl !== 'Method range lower';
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
      svg.style.cssText = `position:absolute; left:0; top:0; width:${width}px; height:${height}px;`;

      // Points: drawn on one canvas above the SVG background (thousands of SVG circles with their own
      // listeners were slow to build and to redraw on resize). One mousemove listener finds the point.
      const stage = dc.createElement('div');
      stage.style.cssText = `position:relative; width:${width}px; height:${height}px;`;
      const canvas = dc.createElement('canvas');
      const dpr = hostWin().devicePixelRatio || 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.cssText = `position:absolute; left:0; top:0; width:${width}px; height:${height}px;`;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      const QUAD_MAX_R = 8;
      const drawn = points.map(p => ({ p, cx: xScale(p.x), cy: yScale(p.y), r: 3 + (p.dcp / 16) * 5 }));
      const paintPoints = hover => {
        ctx.clearRect(0, 0, width, height);
        for (const q of drawn) {
          const big = q === hover;
          ctx.globalAlpha = big ? 1 : (q.p.isHistorical ? 0.9 : 0.5);
          ctx.beginPath();
          ctx.arc(q.cx, q.cy, big ? QUAD_MAX_R : q.r, 0, 2 * Math.PI);
          ctx.fillStyle = dcpColors[q.p.dcp - 1] || '#999';
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.lineWidth = 1;
          ctx.strokeStyle = '#fff';
          ctx.stroke();
        }
      };
      paintPoints(null);

      let hovered = null, raf = 0;
      const hitTest = (x, y) => {                                 // topmost point under the cursor (drawn last)
        for (let i = drawn.length - 1; i >= 0; i--) {
          const q = drawn[i], dx = x - q.cx, dy = y - q.cy;
          if (dx * dx + dy * dy <= q.r * q.r) return q;
        }
        return null;
      };
      canvas.addEventListener('mousemove', e => {
        const cx = e.clientX, cy = e.clientY;
        if (raf) return;
        raf = hostWin().requestAnimationFrame(() => {
          raf = 0;
          const rc = canvas.getBoundingClientRect();
          const q = hitTest((cx - rc.left) * width / rc.width, (cy - rc.top) * height / rc.height);
          canvas.style.cursor = q ? 'pointer' : '';
          if (q !== hovered) { hovered = q; paintPoints(q); }
          if (!q) { tooltip.style.display = 'none'; return; }
          const r = wrap.getBoundingClientRect(), p = q.p;
          tooltip.style.display = 'block';
          tooltip.style.left = (cx - r.left + 10) + 'px';
          tooltip.style.top = (cy - r.top - 10) + 'px';
          tooltip.textContent = `DCP ${p.dcp} · ${p.date}\nα = ${p.x.toFixed(4)} (${p.alphaSource})\nλ = ${p.y.toFixed(1)} (${p.lambdaSource})\nElasticity at p = −p/α (−1 at p = α)`;
        });
      });
      canvas.addEventListener('mouseleave', () => {
        if (raf) { hostWin().cancelAnimationFrame(raf); raf = 0; }
        tooltip.style.display = 'none';
        canvas.style.cursor = '';
        if (hovered) { hovered = null; paintPoints(null); }
      });

      stage.appendChild(svg);
      stage.appendChild(canvas);
      wrap.innerHTML = '';
      wrap.appendChild(stage);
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


// ─── Local AI assistant (test) on Influence Triage ─────────────────────────
const aiResults = new Map();     // `${type}|${dep}|${dcp}` → { state, raw, parsed, facts, meta, logIdx, error }
const aiOpenRows = new Set();    // keys whose explanation row is open
const aiHosts = new Map();       // key → the panel cell currently on screen (the table is rebuilt on every redraw)
const r1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const r2 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
function seriesInfPct(d) {
  if (!d || d.error) return null;
  const sysM = new Map((d.system_forecast?.dates || []).map((t, i) => [t, d.system_forecast.values[i]]));
  let sS = 0, sI = 0;
  (d.influenced_forecast?.dates || []).forEach((t, i) => {
    const s = sysM.get(t), v = d.influenced_forecast.values[i];
    if (Number.isFinite(s) && Number.isFinite(v)) { sS += s; sI += v; }
  });
  return sS ? sI / sS - 1 : null;
}
// Every assessed week of one triage row (largest shift first): z before/after, band, influence %, dates, holidays
function triageWeeks(type, r) {
  const d = storeFor(type)[`dcp${r.dcp}_${r.dep}`] || {};
  const root = d.relative_weekly_seasonality || d.weekly_seasonality;
  const mean = wkMap(root?.historical, 'mean'), sd = wkMap(root?.historical, 'std');
  const fc = wkMap(root?.forecast_derived, 'mean'), inf = wkMap(root?.influenced_derived, 'mean');
  // ISO week → dates and raw influence (influenced vs system, summed over the days of the week)
  const sysM = new Map((d.system_forecast?.dates || []).map((t, i) => [t, d.system_forecast.values[i]]));
  const wk = new Map();
  (d.influenced_forecast?.dates || []).forEach((t, i) => {
    const s = sysM.get(t), v = d.influenced_forecast.values[i];
    if (!Number.isFinite(s) || !Number.isFinite(v)) return;
    const ds = String(t).slice(0, 10);
    const { year, week } = isoWeekYear(ds);
    let g = wk.get(week);
    if (!g) { g = { from: ds, to: ds, s: 0, i: 0, year }; wk.set(week, g); }
    if (ds < g.from) g.from = ds;
    if (ds > g.to) g.to = ds;
    g.s += s; g.i += v;
  });
  const holidaysIn = (from, to) => {
    const names = new Set();
    const y0 = +from.slice(0, 4), y1 = +to.slice(0, 4);
    for (let y = y0; y <= y1; y++) {
      try { holidaysInYear(y).forEach(h => h.days.forEach(x => { if (x.date >= from && x.date <= to) names.add(x.name); })); }
      catch (e) { /* no calendar */ }
    }
    return [...names];
  };
  const weeks = [];
  Object.keys(inf).forEach(w => {
    const m = mean[w], s = sd[w], iv = inf[w], sv = fc[w];
    if (m == null || !(s > 0) || iv == null || sv == null) return;
    const zi = (iv - m) / s, zs = (sv - m) / s;
    const g = wk.get(+w);
    const out = z => (Math.abs(z) > TRIAGE_K ? 'outside' : 'inside');
    weeks.push({
      iso_week: +w,
      dates: g ? `${g.from} to ${g.to}` : null,
      influence_pct: g && g.s ? r1((g.i / g.s - 1) * 100) : null,
      z_system: r2(zs), z_influenced: r2(zi), shift: r2(zi - zs),
      band_system: out(zs), band_influenced: out(zi),
      holidays: g ? holidaysIn(g.from, g.to) : [],
    });
  });
  weeks.sort((a, b) => Math.abs(b.shift) - Math.abs(a.shift) || Math.abs(b.z_influenced) - Math.abs(a.z_influenced));
  return weeks;
}
// Fact sheet for one triage row: everything is computed here; the model only reads it.
function triageFacts(type, r) {
  const weeks = triageWeeks(type, r);
  const facts = {
    market: { OD: meta?.od || null, POS: meta?.filters?.POS || null, compartment: meta?.compartment || null },
    series: {
      metric: type === 'alpha' ? 'Alpha (price sensitivity)' : type === 'lambda' ? 'Lambda (demand volume)' : 'forecast',
      departure_time: depLabel(r.dep), dcp: r.dcp,
    },
    series_quality: {
      level: r.assess.label,
      notes: (r.assess.reasons || []).filter(x => x.sev === 'bad' || x.sev === 'caution').slice(0, 3).map(x => String(x.text).replace(/<[^>]+>/g, '')),
    },
    total_influence_vs_system_pct: r1(r.infPct * 100),
    script_verdict: {
      worst_week_verdict: r.worst.text, weeks_with_that_verdict: r.nWorst, weeks_assessed: r.nWeeks,
      max_abs_z_influenced: r2(r.maxZ), max_shift_sigma: r2(r.maxShift),
      weeks_outside_after_influence: weeks.filter(x => x.band_influenced === 'outside').length,
      weeks_outside_before_influence: weeks.filter(x => x.band_system === 'outside').length,
    },
    weeks_most_changed: weeks.slice(0, 6),
  };
  if (hasBothTypes && type) {
    const other = type === 'alpha' ? 'lambda' : 'alpha';
    const op = seriesInfPct(storeFor(other)[`dcp${r.dcp}_${r.dep}`]);
    facts.other_metric = { metric: other === 'alpha' ? 'Alpha' : 'Lambda',
      total_influence_vs_system_pct: op == null ? null : r1(op * 100) };
  }
  return facts;
}
function aiMessages(facts, lang) {
  return [
    { role: 'system', content: AI_SYSTEM },
    { role: 'user', content: `Fact sheet (JSON):\n${JSON.stringify(facts)}\n\n` +
      `Give your recommendation for this influence as the JSON object.${lang === 'pt' ? ' Write summary, reasons and check_next in European Portuguese.' : ''}` },
  ];
}
const aiLang = () => aiPrefs().lang || 'en';
const aiBase = () => { const b = aiPrefs().model; return AI_MODELS.some(m => m.base === b) ? b : AI_MODELS[0].base; };
async function aiCopy(text) {
  try { await doc().defaultView.navigator.clipboard.writeText(text); return true; }
  catch (e) {
    const ta = doc().createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
    doc().body.appendChild(ta); ta.select();
    let ok = false; try { ok = doc().execCommand('copy'); } catch (err) { /* no clipboard */ }
    ta.remove();
    return ok;
  }
}
function aiExportLog() {
  const log = aiReadLog();
  if (!log.length) { spToast('The AI test log is empty.', 'info', 3000); return; }
  const cols = ['time', 'model', 'question', 'od', 'pos', 'metric', 'departure_time', 'dcp', 'influence_pct', 'script_verdict', 'series_quality',
                'ai_recommendation', 'ai_confidence', 'ai_summary', 'unknown_numbers', 'seconds', 'tokens_per_s', 'rating', 'facts_json'];
  const q = v => { const s = v == null ? '' : String(v); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = '\uFEFF' + [cols.join(';'), ...log.map(e => cols.map(c => q(e[c])).join(';'))].join('\r\n');
  const a = doc().createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `ai-influence-test-${new Date().toISOString().slice(0, 10)}.csv`;
  doc().body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function buildAiBar() {
  const bar = mk('div', 'stl-ai-bar');
  bar.appendChild(mk('span', 'stl-ai-bar__title', '✨ AI assistant (test)'));
  const sel = mk('select', 'stl-ai-bar__model');
  AI_MODELS.forEach(m => { const o = mk('option', null, `${m.label} · ~${m.gb} GB`); o.value = m.base; sel.appendChild(o); });
  sel.value = aiBase();
  sel.title = 'Model (downloaded once to this browser, then loaded from browser storage)';
  const lang = mk('select', 'stl-ai-bar__lang');
  [['en', 'English'], ['pt', 'Português']].forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; lang.appendChild(o); });
  lang.value = aiLang();
  const load = mk('button', 'stl-ai-bar__btn');
  load.type = 'button';
  const unload = mk('button', 'stl-ai-bar__btn stl-ai-bar__btn--ghost', 'Unload');
  unload.type = 'button';
  unload.title = 'Free the graphics memory (the files stay in browser storage)';
  const exp = mk('button', 'stl-ai-bar__btn stl-ai-bar__btn--ghost', 'Export test log');
  exp.type = 'button';
  exp.title = 'Download every answer with your 👍/👎 as CSV (stored in this browser, last 300)';
  const prog = mk('div', 'stl-ai-bar__prog');
  const progFill = mk('div', 'stl-ai-bar__fill');
  prog.appendChild(progFill);
  const status = mk('span', 'stl-ai-bar__status');
  const stepsBtn = mk('button', 'stl-ai-bar__link', 'details');
  stepsBtn.type = 'button';
  const steps = mk('pre', 'stl-ai-bar__steps');
  steps.style.display = 'none';
  stepsBtn.addEventListener('click', () => { steps.style.display = steps.style.display === 'none' ? '' : 'none'; paint(ai); });
  bar.append(sel, lang, load, unload, exp, prog, status, stepsBtn, makeInfo(
    '<b>Local AI assistant (test)</b><br>' +
    'Runs a small language model on this computer\'s graphics card (WebGPU, WebLLM). No data leaves the browser.<br><br>' +
    'The script computes every number (influence %, z per week, verdict, quality, holidays). The model only reads that fact sheet ' +
    'and suggests <b>keep / review / reduce</b> with reasons. Numbers it writes that are not in the facts are flagged with ⚠.<br><br>' +
    'First use downloads the model (about 1–2 GB) to browser storage; later it loads from there. ' +
    'Rate answers with 👍/👎 and use <b>Export test log</b> to compare against your own decisions.', { left: true }));
  const wrapBar = mk('div', 'stl-ai-wrap');
  wrapBar.append(bar, steps);

  sel.addEventListener('change', () => { aiSavePrefs({ model: sel.value }); paint(ai); });
  lang.addEventListener('change', () => aiSavePrefs({ lang: lang.value }));
  load.addEventListener('click', () => { aiLoadModel(sel.value).catch(() => {}); });
  unload.addEventListener('click', () => { aiUnload(); });
  exp.addEventListener('click', aiExportLog);

  function paint(s) {
    const want = aiModelId(sel.value, s.gpu);
    const loaded = s.engine && s.modelId && (s.gpu ? s.modelId === want : true);
    load.disabled = s.status === 'loading' || s.status === 'busy';
    load.textContent = s.status === 'loading' ? 'Loading…' : loaded ? 'Loaded ✓' : s.engine ? 'Switch model' : 'Load model';
    if (loaded) load.disabled = true;
    unload.style.display = s.engine ? '' : 'none';
    prog.style.display = s.status === 'loading' ? '' : 'none';
    progFill.style.width = `${Math.round((s.progress || 0) * 100)}%`;
    status.textContent = s.status === 'busy' ? 'Writing…' : s.text || 'Not loaded. Click "Load model", or "Explain" on a row.';
    status.className = `stl-ai-bar__status${s.status === 'error' ? ' stl-ai-bar__status--err' : ''}`;
    status.title = s.text || '';
    if (steps.style.display !== 'none') steps.textContent = s.steps.join('\n') || '—';
  }
  // one listener per bar (Influence Triage and Ask AI each have one); removed once its bar leaves the page
  const barListener = s => { if (!wrapBar.isConnected) { ai.listeners.delete(barListener); return; } paint(s); };
  ai.listeners.add(barListener);
  paint(ai);
  return wrapBar;
}

// Explanation panel under a triage row
function renderAiPanel(host, key, type, r) {
  host.innerHTML = '';
  const res = aiResults.get(key);
  const card = mk('div', 'stl-ai-card');
  host.appendChild(card);
  if (!res) return;
  if (res.state === 'loading' || res.state === 'writing') {
    card.appendChild(mk('div', 'stl-ai-card__wait', res.state === 'loading' ? `Loading the model… ${ai.text || ''}` : 'Writing…'));
    if (res.raw) card.appendChild(mk('pre', 'stl-ai-card__raw', res.raw));
    return;
  }
  if (res.state === 'error') {
    card.appendChild(mk('div', 'stl-ai-card__err', `AI error: ${res.error}`));
  } else if (!res.parsed) {
    card.appendChild(mk('div', 'stl-ai-card__err', 'The model did not return a readable answer. Raw text:'));
    card.appendChild(mk('pre', 'stl-ai-card__raw', res.raw || '(empty)'));
  } else {
    const p = res.parsed;
    const head = mk('div', 'stl-ai-card__head');
    head.appendChild(mk('span', `stl-ai-pill stl-ai-pill--${p.recommendation}`, p.recommendation.toUpperCase()));
    head.appendChild(mk('span', 'stl-ai-card__conf', `confidence: ${p.confidence}`));
    head.appendChild(mk('span', 'stl-ai-card__meta',
      `${res.meta.model} · ${res.meta.secs.toFixed(1)} s${res.meta.tps ? ` · ${res.meta.tps.toFixed(1)} tokens/s` : ''}`));
    card.appendChild(head);
    if (p.summary) card.appendChild(mk('div', 'stl-ai-card__sum', p.summary));
    const list = (title, items) => {
      if (!items.length) return;
      card.appendChild(mk('div', 'stl-ai-card__cap', title));
      const ul = mk('ul', 'stl-ai-card__list');
      items.forEach(t => ul.appendChild(mk('li', null, t)));
      card.appendChild(ul);
    };
    list('Why', p.reasons);
    list('Check next', p.check_next);
    if (res.unknown?.length) {
      card.appendChild(mk('div', 'stl-ai-card__warn',
        `⚠ Numbers not in the facts (possible mistake): ${res.unknown.join(', ')}`));
    }
  }
  // footer: rating, copy, facts, again
  const foot = mk('div', 'stl-ai-card__foot');
  if (res.logIdx != null) {
    const rate = v => {
      const log = aiReadLog();
      const e = log.find(x => x.id === res.logId);
      if (e) { e.rating = e.rating === v ? '' : v; aiWriteLog(log); res.rating = e.rating; }
      renderAiPanel(host, key, type, r);
    };
    const up = mk('button', `stl-ai-rate${res.rating === 'good' ? ' stl-ai-rate--on' : ''}`, '👍');
    const dn = mk('button', `stl-ai-rate${res.rating === 'bad' ? ' stl-ai-rate--on' : ''}`, '👎');
    up.type = dn.type = 'button';
    up.title = 'Good answer (saved in the test log)';
    dn.title = 'Wrong or unhelpful answer (saved in the test log)';
    up.addEventListener('click', () => rate('good'));
    dn.addEventListener('click', () => rate('bad'));
    foot.append(up, dn);
  }
  const again = mk('button', 'stl-ai-bar__link', 'Ask again');
  again.type = 'button';
  again.addEventListener('click', () => aiExplain(key, type, r, host, true));
  const copy = mk('button', 'stl-ai-bar__link', 'Copy prompt');
  copy.type = 'button';
  copy.title = 'Copy the instructions + fact sheet, e.g. to compare with a company-approved AI';
  copy.addEventListener('click', async () => {
    const m = aiMessages(res.facts, aiLang());
    const ok = await aiCopy(`${m[0].content}\n\n${m[1].content}`);
    copy.textContent = ok ? 'Copied ✓' : 'Copy failed';
    setTimeout(() => { copy.textContent = 'Copy prompt'; }, 1500);
  });
  const factsD = mk('details', 'stl-ai-card__facts');
  factsD.appendChild(mk('summary', null, 'Facts sent to the model'));
  factsD.appendChild(mk('pre', null, JSON.stringify(res.facts, null, 2)));
  foot.append(again, copy);
  card.append(foot, factsD);
}

async function aiExplain(key, type, r, host, force) {
  const facts = triageFacts(type, r);
  if (!force && aiResults.get(key)?.state === 'done') { renderAiPanel(host, key, type, r); return; }
  const res = { state: 'loading', facts, raw: '' };
  aiResults.set(key, res);
  const repaint = () => { const h = aiHosts.get(key) || host; if (h.isConnected) renderAiPanel(h, key, type, r); };
  const onAi = () => { if (res.state === 'loading') repaint(); };
  ai.listeners.add(onAi);
  repaint();
  try {
    const base = aiBase();
    if (!ai.engine || (ai.gpu && ai.modelId !== aiModelId(base, ai.gpu))) await aiLoadModel(base);
    res.state = 'writing'; repaint();
    let last = 0;
    const out = await aiChat(aiMessages(facts, aiLang()), {
      onText: t => { res.raw = t; const now = performance.now(); if (now - last > 120) { last = now; repaint(); } },
    });
    res.raw = out.text;
    res.parsed = aiParse(out.text);
    res.meta = { model: out.model, secs: out.secs, tps: out.tps };
    res.unknown = res.parsed ? aiUnknownNumbers(res.parsed, facts) : [];
    res.state = 'done';
    // test log
    const log = aiReadLog();
    res.logId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    log.push({
      id: res.logId, time: new Date().toISOString(), model: out.model, od: facts.market.OD, pos: facts.market.POS,
      metric: facts.series.metric, departure_time: facts.series.departure_time, dcp: r.dcp,
      influence_pct: facts.total_influence_vs_system_pct, script_verdict: r.worst.text, series_quality: r.assess.label,
      ai_recommendation: res.parsed?.recommendation ?? '(unreadable)', ai_confidence: res.parsed?.confidence ?? '',
      ai_summary: res.parsed?.summary ?? out.text.slice(0, 300), unknown_numbers: (res.unknown || []).join(' '),
      seconds: r1(out.secs), tokens_per_s: r1(out.tps), rating: '', facts_json: JSON.stringify(facts),
    });
    aiWriteLog(log);
    res.logIdx = log.length - 1;
  } catch (e) {
    res.state = 'error';
    res.error = e?.message || String(e);
  } finally {
    ai.listeners.delete(onAi);
  }
  repaint();
}

// ─── ✨ Ask AI: a conversation about this market's data (local model + script tools) ─────────────
// The model never computes: it picks a lookup (tool) coded here, the script runs it, and the model writes the answer
// from the overview + lookup results. Series in answers ([Lambda 08:00 DCP 5]) and weeks (W14) become links.
const ASK_TOOLS = ['priorities', 'series', 'week', 'by_departure_time', 'by_dcp', 'holidays', 'quality', 'deviations', 'clusters', 'demand_profile'];
const ASK_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    tool: { type: 'string', enum: [...ASK_TOOLS, 'answer'] },
    args: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['lambda', 'alpha', 'both'] },
        departure_time: { type: 'string' },
        dcp: { type: 'integer' },
        week: { type: 'integer' },
        n: { type: 'integer' },
        from: { type: 'string' },
        to: { type: 'string' },
      },
    },
  },
  required: ['tool', 'args'],
};
const ASK_MAX_LOOKUPS = 3;
// (lookups: see askTool — priorities, series, week, by_departure_time, by_dcp, holidays, quality, deviations, clusters, demand_profile)
const askChat = [];            // turns of this modal session: { q, steps[], answer, state, ... }
let askBusy = false;
let askRender = null;          // repaint function of the Ask tab (null until built)

const askTypes = () => (hasBothTypes ? ['lambda', 'alpha'] : [curType()]);
const askMetricName = t => (t === 'alpha' ? 'Alpha' : t === 'lambda' ? 'Lambda' : 'Series');
const askLabel = (t, dep, dcp) => `[${askMetricName(t)} ${depLabel(dep)} DCP ${dcp}]`;
const askNorm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
function askDep(s) {
  if (s == null || s === '') return null;
  const n = askNorm(s);
  return allDeps.find(d => askNorm(d) === n || askNorm(depLabel(d)) === n) ??
         allDeps.find(d => n && (askNorm(d).startsWith(n) || n.startsWith(askNorm(d)))) ?? null;
}
const askTypeArg = s => {
  const v = String(s || '').toLowerCase();
  if (!hasBothTypes) return askTypes();
  return v.startsWith('alpha') ? ['alpha'] : v.startsWith('lambda') ? ['lambda'] : askTypes();
};
const askVerdictKey = v => Object.keys(VERDICT).find(k => VERDICT[k] === v) || 'na';
const askPct = v => (v == null || !Number.isFinite(v) ? null : `${v > 0 ? '+' : ''}${r1(v * 100)}%`);
const askFit = (s, max) => (s.length <= max ? s : `${s.slice(0, max)}…(cut)`);

// Every influenced series (both metrics), with its weeks, a priority score and the script's suggested action
function askRows() {
  const out = [];
  askTypes().forEach(type => {
    let rows = [];
    try { rows = triageRows(type); } catch (e) { rows = []; }
    rows.forEach(r => {
      const weeks = triageWeeks(type, r);
      const vk = askVerdictKey(r.worst);
      const after = weeks.filter(w => w.band_influenced === 'outside');
      const newly = weeks.filter(w => w.band_influenced === 'outside' && w.band_system === 'inside');
      const back = weeks.filter(w => w.band_influenced === 'inside' && w.band_system === 'outside');
      const VW = { out: 4, both: 2.5, back: 0.5, in: 0.5, na: 1 };
      let score = VW[vk] + Math.min(r.maxShift || 0, 5) * 0.8 + Math.min(Math.abs(r.infPct) * 100, 40) / 8 + newly.length * 0.5;
      if (r.assess.level === 'bad') score = 1 + Math.min(Math.abs(r.infPct) * 100, 40) / 10;
      else if (r.indicative) score *= 0.7;
      const wl = list => list.slice(0, 3).map(w => `W${w.iso_week}`).join(', ');
      const hol = list => [...new Set(list.slice(0, 3).flatMap(w => w.holidays || []))].join(', ');
      const prob = (vk === 'out' ? newly : vk === 'both' ? after : vk === 'back' ? back : [])
        .slice().sort((a, b) => Math.abs(b.shift) - Math.abs(a.shift));
      const h = hol(prob);
      let action;
      if (r.assess.level === 'bad') action = 'Check the data first: the history is unreliable, so the band cannot judge this influence.';
      else if (vk === 'out') action = `Reduce or remove the influence on ${wl(prob) || 'the flagged weeks'}: it moves them outside the normal band${h ? ` (check whether ${h} justifies it)` : ''}.`;
      else if (vk === 'both') action = `Check ${wl(prob) || 'the flagged weeks'}: system and influence are both outside the band; keep only if a known event justifies it${h ? ` (${h})` : ''}.`;
      else if (vk === 'back') action = `Keep: the influence brings ${wl(prob) || 'weeks'} back into the normal band.`;
      else if (vk === 'in') action = Math.abs(r.infPct) >= 0.15 ? `Keep, but check the size (${askPct(r.infPct)}): every week stays inside the band.` : 'Keep: every week stays inside the band.';
      else action = 'Not assessed: no seasonal band for this series.';
      out.push({
        type, r, weeks, vk, score: r1(score), action, label: askLabel(type, r.dep, r.dcp),
        nAfter: after.length, nBefore: weeks.filter(w => w.band_system === 'outside').length, nNew: newly.length,
      });
    });
  });
  return out.sort((a, b) => b.score - a.score);
}
const askTopWeeks = (x, n = 3) => x.weeks.slice(0, n).map(w =>
  `W${w.iso_week}${w.dates ? ` (${w.dates})` : ''}: influence ${w.influence_pct == null ? 'n/a' : `${w.influence_pct > 0 ? '+' : ''}${w.influence_pct}%`}, ` +
  `z ${w.z_system}→${w.z_influenced} (${w.band_influenced})${w.holidays?.length ? `, ${w.holidays.join(' / ')}` : ''}`).join('; ');
const askRowBrief = (x, i) => ({
  rank: i + 1, series: x.label, priority: x.score, influence_vs_system: askPct(x.r.infPct), verdict: x.r.worst.text,
  weeks_outside_after: x.nAfter, weeks_outside_before: x.nBefore, quality: x.r.assess.label,
  main_weeks: askTopWeeks(x), suggested_action: x.action,
});

// ISO week → dates and holidays over the forecast horizon (union of all series)
function askWeekCal() {
  const cal = new Map();
  askTypes().forEach(type => {
    const st = storeFor(type);
    Object.values(st).forEach(d => (d?.influenced_forecast?.dates || []).forEach(t => {
      const ds = String(t).slice(0, 10);
      const { week } = isoWeekYear(ds);
      const g = cal.get(week);
      if (!g) cal.set(week, { from: ds, to: ds });
      else { if (ds < g.from) g.from = ds; if (ds > g.to) g.to = ds; }
    }));
  });
  cal.forEach(g => {
    const names = new Set();
    for (let y = +g.from.slice(0, 4); y <= +g.to.slice(0, 4); y++) {
      try { holidaysInYear(y).forEach(h => h.days.forEach(x => { if (x.date >= g.from && x.date <= g.to) names.add(x.name); })); }
      catch (e) { /* no calendar */ }
    }
    g.holidays = [...names];
  });
  return cal;
}

// Always sent: who/what/where + counts + the 5 highest priorities
function askOverview(rows) {
  const counts = {};
  askTypes().forEach(t => {
    const c = { influenced_series: 0 };
    rows.filter(x => x.type === t).forEach(x => { c.influenced_series++; c[x.r.worst.text] = (c[x.r.worst.text] || 0) + 1; });
    counts[askMetricName(t)] = c;
  });
  const dates = [];
  askTypes().forEach(t => Object.values(storeFor(t)).forEach(d => {
    const a = d?.influenced_forecast?.dates;
    if (a?.length) { dates.push(String(a[0]).slice(0, 10), String(a[a.length - 1]).slice(0, 10)); }
  }));
  dates.sort();
  return {
    market: { OD: meta?.od || null, POS: meta?.filters?.POS || null, compartment: meta?.compartment || null },
    metrics: askTypes().map(askMetricName),
    departure_times: allDeps.map(depLabel), dcps: allDcps,
    forecast_dates: dates.length ? `${dates[0]} to ${dates[dates.length - 1]}` : null,
    influenced_series_by_verdict: counts,
    top_priorities: rows.slice(0, 5).map((x, i) => ({
      rank: i + 1, series: x.label, priority: x.score, influence_vs_system: askPct(x.r.infPct),
      verdict: x.r.worst.text, suggested_action: x.action })),
  };
}

// ── Lookups over the Week Clusters and DCP Demand Profile calculations ──
const askSig = v => (v == null || !Number.isFinite(v) ? null : Number(v.toPrecision(3)));
const askPctV = v => (v == null || !Number.isFinite(v) ? null : r1(v * 100));
// Week clusters on calendar weeks with the BIC-chosen number of groups (same maths as the Week Clusters tab)
function askClusterData() {
  const prev = wcState.week;
  wcState.week = 'cal';
  try {
    const data = wcPoints();
    if (data.pts.length < 20) return null;
    wcAllK(data);
    const bic = data.bic || [];
    const k = bic.length ? bic.reduce((a, b) => (b[1] < a[1] ? b : a))[0] : Math.max(2, Math.min(wcState.k, WCLU_MAX_K));
    const fit = wcFit(data, k);
    return { data, k, fit };
  } finally { wcState.week = prev; }
}
function askClusters(args, types) {
  const cd = askClusterData();
  if (!cd) return { label: 'Checked the week clusters', result: { note: 'Not enough observed weeks to cluster.' } };
  const { data, k, fit } = cd;
  const isoOf = wk => isoWeekYear(new Date(wk).toISOString().slice(0, 10)).week;
  const dep = askDep(args.departure_time), dcp = args.dcp != null ? String(args.dcp) : null, week = args.week != null ? +args.week : null;
  const keep = s => (!dep || s.dep === dep) && (!dcp || s.dcp === dcp);
  // groups: median Lambda / Alpha % vs trend in history
  const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
  const G = Array.from({ length: k }, () => ({ L: [], A: [], n: 0 }));
  const histShare = new Map();                       // `${s}|${iso}` → Map(group → count)
  data.pts.forEach((p, i) => {
    const g = fit.lab[i];
    G[g].L.push(p.L); G[g].A.push(p.A); G[g].n++;
    const key = `${p.s}|${isoOf(p.wk)}`;
    if (!histShare.has(key)) histShare.set(key, new Map());
    const m = histShare.get(key); m.set(g, (m.get(g) || 0) + 1);
  });
  const groups = G.map((g, c) => ({ group: `G${c + 1}`, history_weeks: g.n,
    lambda_vs_trend_pct: askPctV(med(g.L)), ...(data.useAlpha ? { alpha_vs_trend_pct: askPctV(med(g.A)) } : {}) }));
  const fs = wcFcPoints(data, 'system'), fi = wcFcPoints(data, 'influenced');
  const ls = wcClassify(data, fit, fs.pts), li = wcClassify(data, fit, fi.pts);
  const Us = wcMembership(data, fit, fs.pts), Ui = wcMembership(data, fit, fi.pts);
  const sysAt = new Map(fs.pts.map((p, i) => [`${p.s}|${p.wk}`, i]));
  const moved = [], unusual = [];
  let nCells = 0;
  fi.pts.forEach((p, i) => {
    const s = data.series[p.s];
    const iso = isoOf(p.wk);
    if (!keep(s) || (week && iso !== week)) return;
    nCells++;
    const j = sysAt.get(`${p.s}|${p.wk}`);
    const base = { series: askLabel(data.useAlpha ? 'lambda' : askTypes()[0], s.dep, s.dcp), iso_week: iso,
      week_of: new Date(p.wk).toISOString().slice(0, 10) };
    if (j != null) {
      let sh = 0;
      for (let c = 0; c < k; c++) sh = Math.max(sh, Math.abs(Ui[i * k + c] - Us[j * k + c]));
      if (p.inf && sh >= FUZZY_SHIFT_MIN) moved.push({ ...base, group_system: `G${ls[j] + 1}`, group_influenced: `G${li[i] + 1}`,
        membership_shift_pct: Math.round(sh * 100),
        lambda_vs_trend_pct: `${askPctV(fs.pts[j].L)} → ${askPctV(p.L)}`,
        ...(data.useAlpha ? { alpha_vs_trend_pct: `${askPctV(fs.pts[j].A)} → ${askPctV(p.A)}` } : {}), _o: sh });
    }
    const hs = histShare.get(`${p.s}|${iso}`);
    const tot = hs ? [...hs.values()].reduce((a, b) => a + b, 0) : 0;
    if (tot >= 3) {
      const share = (hs.get(li[i]) || 0) / tot;
      if (share < 0.2) {
        const usual = [...hs.entries()].sort((a, b) => b[1] - a[1])[0];
        unusual.push({ ...base, forecast_group: `G${li[i] + 1}${p.inf ? ' (influenced)' : ''}`,
          usual_group_this_week: `G${usual[0] + 1} (${usual[1]} of ${tot} years)`,
          forecast_group_in_history: `${hs.get(li[i]) || 0} of ${tot} years`,
          lambda_vs_trend_pct: askPctV(p.L), ...(data.useAlpha ? { alpha_vs_trend_pct: askPctV(p.A) } : {}), _o: 1 - share + (p.inf ? 0.5 : 0) });
      }
    }
  });
  const top = (a, n) => a.sort((x, y) => y._o - x._o).slice(0, n).map(({ _o, ...x }) => x);
  return {
    label: `Checked the week clusters (Lambda${data.useAlpha ? ' + Alpha' : ''} vs trend, ${k} groups)${dep ? ` at ${depLabel(dep)}` : ''}${week ? ` in W${week}` : ''}`,
    result: {
      method: `Each week = ${data.useAlpha ? 'Lambda and Alpha' : 'Lambda'} % above/below trend; history grouped into ${k} groups (BIC).`,
      groups, forecast_weeks_checked: nCells,
      influence_shifts_group: { note: `the influence moves a group membership by >= ${FUZZY_SHIFT_MIN * 100} points (outlined on the Week Clusters heatmap)`,
        count: moved.length, top: top(moved, 8) },
      forecast_unusual_for_that_week: { note: 'forecast group seen in < 20% of past years for the same series and ISO week',
        count: unusual.length, top: top(unusual, 8) },
    },
  };
}
// Forecast weeks vs the historical band of the same ISO week (all series, influenced or not)
function askDeviations(args, types) {
  const dep = askDep(args.departure_time), dcp = args.dcp != null ? +args.dcp : null, week = args.week != null ? +args.week : null;
  const cal = askWeekCal();
  const list = [];
  let nSys = 0, nInf = 0, nNew = 0, nBack = 0, nWeeks = 0;
  types.forEach(type => allDeps.forEach(dp => allDcps.forEach(p => {
    if ((dep && dp !== dep) || (dcp != null && p !== dcp)) return;
    const d = storeFor(type)[`dcp${p}_${dp}`];
    if (!d || d.error || assessFor(type, p, dp).level === 'bad') return;
    const root = d.relative_weekly_seasonality || d.weekly_seasonality;
    const mean = wkMap(root?.historical, 'mean'), sd = wkMap(root?.historical, 'std');
    const fc = wkMap(root?.forecast_derived, 'mean'), inf = wkMap(root?.influenced_derived, 'mean');
    let trS = null, trI = null;
    Object.keys(fc).forEach(w => {
      if (week && +w !== week) return;
      const m = mean[w], s = sd[w], sv = fc[w], iv = inf[w] ?? sv;
      if (m == null || !(s > 0) || sv == null) return;
      const zs = (sv - m) / s, zi = (iv - m) / s;
      const os = Math.abs(zs) > TRIAGE_K, oi = Math.abs(zi) > TRIAGE_K;
      nWeeks++; if (os) nSys++; if (oi) nInf++; if (oi && !os) nNew++; if (os && !oi) nBack++;
      if (!os && !oi) return;
      const g = cal.get(+w);
      if (!trS) { trS = wcFcSeries(type, p, dp, 'system'); trI = wcFcSeries(type, p, dp, 'influenced'); }
      const mon = g ? Date.parse(mondayOf(g.from) + 'T00:00:00Z') : null;
      const ts = mon != null ? trS.get(mon) : null, ti = mon != null ? trI.get(mon) : null;
      list.push({ series: askLabel(type, dp, p), iso_week: +w, dates: g ? `${g.from} to ${g.to}` : null,
        z_system: r2(zs), z_influenced: r2(zi),
        status: oi && !os ? 'influence moves outside' : os && !oi ? 'influence brings back inside' : 'outside before and after',
        vs_trend_pct: ts ? `${askPctV(ts.v)} → ${askPctV(ti?.v ?? ts.v)}` : null,
        holidays: g?.holidays || [], _o: Math.max(Math.abs(zi), Math.abs(zs)) + (oi && !os ? 2 : 0) });
    });
  })));
  list.sort((a, b) => b._o - a._o);
  return {
    label: `Checked forecast deviations vs the historical normal${types.length > 1 ? '' : ` (${askMetricName(types[0])})`}${dep ? ` at ${depLabel(dep)}` : ''}${week ? ` in W${week}` : ''}`,
    result: {
      method: `z = (forecast week − historical mean of that ISO week) ÷ σ, trend removed; outside = |z| > ${TRIAGE_K}. vs_trend_pct = % above trend, system → influenced.`,
      forecast_weeks_checked: nWeeks, outside_system: nSys, outside_influenced: nInf,
      moved_outside_by_influence: nNew, brought_back_by_influence: nBack,
      top: list.slice(0, 10).map(({ _o, ...x }) => x),
    },
  };
}
// DCP Demand Profile: one departure week (or date range) by DCP, or a scan of every forecast week
const askCurveMemo = new Map();
const askCurveIdx = (type, dep) => {
  const k = `${type}|${dep}`;
  if (!askCurveMemo.has(k)) askCurveMemo.set(k, buildCurveIndex(storeFor(type), dep, allDcps));
  return askCurveMemo.get(k);
};
function askProfile(args, types) {
  const dep = askDep(args.departure_time);
  const week = args.week != null ? +args.week : null;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(args.from || '') ? args.from : null;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(args.to || '') ? args.to : from;
  const rowOut = (type, dp, r) => {
    r.assess = assessFor(type, r.dcp, dp);
    const f = curveFlag(r);
    return { dcp: r.dcp, system: askSig(r.sys), influenced: askSig(r.inf), history_median: askSig(r.histMedian),
      history_range: r.histMin == null ? null : `${askSig(r.histMin)} to ${askSig(r.histMax)}`, last_year: askSig(r.lastYear),
      years: r.nYears, flag: f.text, _cls: f.cls };
  };
  if ((week || from) && dep) {
    const res = {};
    types.forEach(type => {
      const idx = askCurveIdx(type, dep);
      let rows;
      if (week) {
        const fw = idx.weeks.find(w => w.week === week);
        if (!fw) { res[askMetricName(type)] = { note: `W${week} is not in the forecast` }; return; }
        rows = allDcps.map(p => rowOut(type, dep, curveRow(idx, p, fw)));
        res[askMetricName(type)] = { dates: `${fw.minDate} to ${fw.maxDate}`, by_dcp: rows.map(({ _cls, ...x }) => x) };
      } else {
        rows = allDcps.map(p => rowOut(type, dep, curveRowRange(idx, p, { from, to })));
        res[askMetricName(type)] = { dates: `${from} to ${to}`, by_dcp: rows.map(({ _cls, ...x }) => x) };
      }
    });
    return { label: `Read the DCP demand profile of ${depLabel(dep)} for ${week ? `W${week}` : `${from} to ${to}`}`,
      result: { method: 'mean per DCP over the departure dates vs the same week in past years (range = min to max of those years)', ...res } };
  }
  // scan: every forecast week × DCP of the departure time(s)
  const counts = {}, flagged = [];
  types.forEach(type => (dep ? [dep] : allDeps).forEach(dp => {
    const idx = askCurveIdx(type, dp);
    idx.weeks.forEach(fw => {
      if (week && fw.week !== week) return;
      allDcps.forEach(p => {
        const o = rowOut(type, dp, curveRow(idx, p, fw));
        if (o.influenced == null) return;
        counts[o.flag] = (counts[o.flag] || 0) + 1;
        if (o._cls !== 'high' && o._cls !== 'warn') return;
        const r = curveRow(idx, p, fw);
        const width = Math.max(1e-9, (r.histMax - r.histMin) || Math.abs(r.histMedian) || 1);
        const dist = r.inf > r.histMax ? (r.inf - r.histMax) / width : (r.histMin - r.inf) / width;
        const { _cls, dcp, ...x } = o;
        flagged.push({ series: askLabel(type, dp, p), iso_week: fw.week, dates: `${fw.minDate} to ${fw.maxDate}`, ...x,
          _o: dist + (_cls === 'high' ? 1 : 0) });
      });
    });
  }));
  flagged.sort((a, b) => b._o - a._o);
  return { label: `Scanned the DCP demand profiles${dep ? ` of ${depLabel(dep)}` : ''}${week ? ` in W${week}` : ''} for values outside the historical range`,
    result: { method: 'each forecast week × DCP: influenced vs the min to max of the same ISO week in past years',
      cells_by_flag: counts, top_outside_range: flagged.slice(0, 10).map(({ _o, ...x }) => x) } };
}

// The lookups the model can ask for. Each returns { label, result } (result = JSON-able facts)
function askTool(name, args, rows) {
  args = args || {};
  const types = askTypeArg(args.metric);
  const dep = askDep(args.departure_time);
  const sel = rows.filter(x => types.includes(x.type) && (!dep || x.r.dep === dep));
  const metricTxt = types.length > 1 ? '' : ` ${askMetricName(types[0])}`;
  switch (name) {
    case 'priorities': {
      const n = Math.max(1, Math.min(12, +args.n || 8));
      return { label: `Ranked the influenced${metricTxt} series${dep ? ` at ${depLabel(dep)}` : ''} by priority (top ${n})`,
        result: { total_influenced: sel.length, ranked: sel.slice(0, n).map(askRowBrief) } };
    }
    case 'series': {
      const dcp = +args.dcp;
      const t = types.length === 1 ? types[0] : (rows.find(x => x.r.dcp === dcp && (!dep || x.r.dep === dep))?.type || types[0]);
      const x = rows.find(y => y.type === t && y.r.dcp === dcp && (!dep || y.r.dep === dep));
      if (!x) {
        const d = dep || allDeps[0];
        const ok = Number.isFinite(dcp) && storeFor(t)[`dcp${dcp}_${d}`];
        return { label: `Looked for ${askLabel(t, d, args.dcp ?? '?')}`,
          result: { series: askLabel(t, d, args.dcp ?? '?'), found: !!ok,
            note: ok ? `No influence on this series (|influence| below ${(TRIAGE_MIN_INFLUENCE * 100).toFixed(1)}%).` : 'This series does not exist in the data.' } };
      }
      const { series: sd, ...f } = triageFacts(x.type, x.r);
      return { label: `Looked at ${x.label} in detail`,
        result: { series: x.label, metric: sd.metric, priority: x.score, suggested_action: x.action, ...f } };
    }
    case 'week': {
      const w = Math.round(+args.week);
      const cal = askWeekCal().get(w);
      const hits = [];
      sel.forEach(x => {
        const e = x.weeks.find(y => y.iso_week === w);
        if (e) hits.push({ series: x.label, influence_pct: e.influence_pct, z_system: e.z_system, z_influenced: e.z_influenced,
          shift: e.shift, band_after: e.band_influenced, band_before: e.band_system });
      });
      hits.sort((a, b) => Math.abs(b.shift) - Math.abs(a.shift));
      return { label: `Looked at W${w} across all${metricTxt} series`,
        result: { iso_week: w, dates: cal ? `${cal.from} to ${cal.to}` : null, holidays: cal?.holidays || [],
          influenced_series_with_this_week: hits.length,
          outside_band_after_influence: hits.filter(h => h.band_after === 'outside').length,
          outside_band_before_influence: hits.filter(h => h.band_before === 'outside').length,
          most_changed: hits.slice(0, 8) } };
    }
    case 'by_departure_time':
    case 'by_dcp': {
      const byDep = name === 'by_departure_time';
      const groups = new Map();
      sel.forEach(x => {
        const k = `${x.type}|${byDep ? x.r.dep : x.r.dcp}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(x);
      });
      const res = [...groups.entries()].map(([k, xs]) => {
        const [t, g] = k.split('|');
        const top = xs[0];
        return {
          metric: askMetricName(t), [byDep ? 'departure_time' : 'dcp']: byDep ? depLabel(g) : +g,
          influenced_series: xs.length, avg_influence: askPct(xs.reduce((s, x) => s + x.r.infPct, 0) / xs.length),
          series_moving_weeks_outside: xs.filter(x => x.vk === 'out').length,
          weeks_outside_after_influence: xs.reduce((s, x) => s + x.nAfter, 0),
          weeks_outside_before_influence: xs.reduce((s, x) => s + x.nBefore, 0),
          highest_priority: `${top.label} (priority ${top.score})`, _p: xs.reduce((s, x) => s + x.score, 0),
        };
      }).sort((a, b) => b._p - a._p);
      res.forEach(o => { o.total_priority = r1(o._p); delete o._p; });
      return { label: `Compared${metricTxt} ${byDep ? 'departure times' : 'DCPs'}`, result: { groups: res.slice(0, 14) } };
    }
    case 'holidays': {
      const cal = askWeekCal();
      const res = [...cal.entries()].filter(([, g]) => g.holidays.length).sort((a, b) => a[1].from.localeCompare(b[1].from)).map(([w, g]) => {
        const hits = sel.map(x => x.weeks.find(y => y.iso_week === w)).filter(Boolean);
        const inf = hits.map(h => h.influence_pct).filter(v => v != null);
        return { iso_week: w, dates: `${g.from} to ${g.to}`, holidays: g.holidays, influenced_series: hits.length,
          avg_influence_pct: inf.length ? r1(inf.reduce((s, v) => s + v, 0) / inf.length) : null,
          outside_band_after_influence: hits.filter(h => h.band_influenced === 'outside').length,
          outside_band_before_influence: hits.filter(h => h.band_system === 'outside').length };
      });
      return { label: 'Checked the holiday weeks in the forecast', result: { holiday_weeks: res.slice(0, 14) } };
    }
    case 'quality': {
      const res = {};
      types.forEach(t => {
        const c = {}; const bad = [];
        allDeps.forEach(d => allDcps.forEach(p => {
          if (!storeFor(t)[`dcp${p}_${d}`]) return;
          const a = assessFor(t, p, d);
          c[a.label] = (c[a.label] || 0) + 1;
          if (a.level === 'bad' && bad.length < 8) bad.push({ series: askLabel(t, d, p),
            why: String((a.reasons || []).find(z => z.sev === 'bad')?.text || '').replace(/<[^>]+>/g, '').slice(0, 140) });
        }));
        res[askMetricName(t)] = { series_by_quality: c, unreliable_examples: bad };
      });
      return { label: 'Checked how reliable the series are', result: res };
    }
    case 'deviations': return askDeviations(args, types);
    case 'clusters': return askClusters(args, types);
    case 'demand_profile': return askProfile(args, types);
    default:
      return null;
  }
}

// When the model's pick is unreadable: a keyword guess
function askGuess(q) {
  const s = String(q).toLowerCase();
  const wk = s.match(/\b(?:w|wk|week|semana|sem)\s*(\d{1,2})\b/);
  const dcp = s.match(/\bdcp\s*(\d{1,2})\b/);
  const metric = /alpha/.test(s) ? 'alpha' : /lambda/.test(s) ? 'lambda' : 'both';
  if (dcp) {
    const depM = allDeps.find(d => d !== 'ALL' && s.includes(String(depLabel(d)).toLowerCase()));
    if (depM) return { tool: 'series', args: { metric, departure_time: depLabel(depM), dcp: +dcp[1] } };
  }
  if (wk) return { tool: 'week', args: { week: +wk[1], metric } };
  if (/cluster|group|grupo/.test(s)) return { tool: 'clusters', args: wk ? { week: +wk[1] } : {} };
  if (/profile|perfil|curve|curva|booking/.test(s)) return { tool: 'demand_profile', args: wk ? { metric, week: +wk[1] } : { metric } };
  if (/unusual|abnormal|normal|deviat|desvio|trend|tend[eê]ncia|history|hist[oó]ric/.test(s)) return { tool: 'deviations', args: wk ? { metric, week: +wk[1] } : { metric } };
  if (/holiday|feriado|easter|p[aá]scoa|natal|christmas|carnival|carnaval|event/.test(s)) return { tool: 'holidays', args: {} };
  if (/departure time|hor[aá]rio|hora|time of day/.test(s)) return { tool: 'by_departure_time', args: { metric } };
  if (/\bdcps?\b/.test(s)) return { tool: 'by_dcp', args: { metric } };
  if (/quality|reliab|trust|confi|qualidade/.test(s)) return { tool: 'quality', args: { metric } };
  return { tool: 'priorities', args: { metric, n: 8 } };
}

const ASK_DEFS = [
  '- Lambda = demand volume; Alpha = price sensitivity. Influence = the analyst\'s manual change to the system forecast; +% = raised.',
  '- z = how far a week is from its usual seasonal level in past years, in standard deviations (trend removed). |z| <= 1.5 = inside the normal band; > 1.5 outside; > 3 far outside.',
  '- z a→b = system forecast → after influence. Verdicts: "Influence moves outside band" (worst), "Both outside band", "Influence brings back into band" (good), "Within band".',
  '- priority = script score (higher = act first). suggested_action = the script\'s rule-based action. quality: Reliable / Caution (indicative) / Unreliable.',
].join('\n');
function askPlanSystem(ov) {
  return [
    'You choose the data lookup that answers an airline Revenue Management analyst\'s question about ONE market.',
    'Reply with JSON only: {"tool": "<name>", "args": {...}}. One lookup per reply.',
    'Tools:',
    '- priorities {metric?, departure_time?, n?}: influenced series ranked by priority, with problem weeks and a suggested action. For "what first", "where to act", "risks", "recommendations".',
    '- series {metric, departure_time, dcp}: detail of one series (most changed weeks, holidays, quality, other metric).',
    '- week {week, metric?}: one ISO week across all series.',
    '- by_departure_time {metric?}: totals per departure time.',
    '- by_dcp {metric?}: totals per DCP (booking window).',
    '- holidays {}: holiday weeks in the forecast and how they are influenced.',
    '- quality {metric?}: how reliable the series data is.',
    '- deviations {metric?, departure_time?, dcp?, week?}: forecast weeks (influenced or not) outside the historical normal of that ISO week, trend removed. For "unusual", "abnormal", "vs history", "vs trend".',
    '- clusters {departure_time?, dcp?, week?}: Week Clusters (Lambda + Alpha % vs trend grouped): where the influence changes a week\'s group, and forecast weeks in a group unusual for that week in past years.',
    '- demand_profile {metric?, departure_time?, week?, from?, to?}: DCP Demand Profile. With departure_time + week (or from/to dates YYYY-MM-DD): values by DCP vs past years. Without: scan for DCPs outside the historical range.',
    '- answer {}: the overview and the lookups already done answer the question.',
    'metric = "lambda", "alpha" or "both". departure_time exactly as in the overview list. Never repeat a lookup already done.',
    '',
    'Overview:',
    JSON.stringify(ov),
  ].join('\n');
}
const ASK_PLAN_EXAMPLES = [
  ['What should I fix first?', '{"tool":"priorities","args":{"metric":"both","n":8}}'],
  ['What is going on in week 14 for alpha?', '{"tool":"week","args":{"week":14,"metric":"alpha"}}'],
  ['Is anything unusual compared with history?', '{"tool":"deviations","args":{"metric":"both"}}'],
];
function askAnswerSystem(lang) {
  return [
    'You are the data assistant of an airline Revenue Management analyst at TAP Air Portugal, inside a forecast review tool for ONE market.',
    'A script computed an overview and lookup results. Answer the question using ONLY them.',
    '',
    ASK_DEFS,
    '',
    'How to answer:',
    '- Start with the answer in one sentence.',
    '- For priorities or "what to do": a numbered list (max 5), highest priority first. Each item: the series in square brackets exactly as in the facts (e.g. [Lambda 08:00 DCP 5]), what is wrong with numbers copied from the facts, then the concrete action.',
    '- Write weeks as W14. Copy numbers exactly; never compute new ones. Never invent events, competitors or causes; if the facts do not cover something, say what to check.',
    '- Max about 180 words. Markdown allowed: **bold**, "- " bullets, numbered lists. No tables, no headings.',
    lang === 'pt' ? '- Answer in European Portuguese (keep series names and W14 as written).' : '',
  ].filter(Boolean).join('\n');
}
const askHistory = (upTo) => askChat.slice(0, upTo).filter(t => t.state === 'done' && t.answer).slice(-2)
  .flatMap(t => [{ role: 'user', content: t.q }, { role: 'assistant', content: askFit(t.answer, 700) }]);

async function askRun(q, { preset = null } = {}) {
  if (askBusy || !String(q).trim()) return;
  askBusy = true;
  const idx = askChat.length;
  const turn = { q: String(q).trim(), steps: [], answer: '', state: 'thinking', status: 'Thinking…', t0: performance.now() };
  askChat.push(turn);
  const paint = () => askRender?.();
  paint();
  let lastPaint = 0;
  const softPaint = () => { const n = performance.now(); if (n - lastPaint > 120) { lastPaint = n; paint(); } };
  const onAi = () => { if (turn.state === 'loading') { turn.status = `Loading the model… ${ai.text || ''}`; softPaint(); } };
  ai.listeners.add(onAi);
  try {
    const base = aiBase();
    if (!ai.engine || (ai.gpu && ai.modelId !== aiModelId(base, ai.gpu))) { turn.state = 'loading'; paint(); await aiLoadModel(base); }
    turn.state = 'thinking'; turn.status = 'Reading the data…'; paint();
    const rows = askRows();
    const ov = askOverview(rows);
    turn.overview = ov;
    const done = new Set();
    const HEAVY = { clusters: 'Computing the week clusters…', deviations: 'Checking every forecast week against history…', demand_profile: 'Reading the DCP demand profiles…' };
    const runTool = async (tool, args) => {
      const sig = `${tool}|${JSON.stringify(args || {})}`;
      if (done.has(sig)) return false;
      turn.status = HEAVY[tool] || 'Looking it up…'; paint();
      await new Promise(r => setTimeout(r, 30));
      const res = askTool(tool, args || {}, rows);
      if (!res) return false;
      done.add(sig);
      turn.steps.push({ tool, args, ...res });
      paint();
      return true;
    };
    if (preset) { for (const [t, a] of preset) await runTool(t, a); }
    else {
      const sys = askPlanSystem(ov);
      const hist = askHistory(idx);
      for (let i = 0; i < ASK_MAX_LOOKUPS && !turn.stopped; i++) {
        turn.status = i ? 'Deciding whether more data is needed…' : 'Choosing what to look up…'; paint();
        const msgs = [{ role: 'system', content: sys }];
        ASK_PLAN_EXAMPLES.forEach(([u, a]) => msgs.push({ role: 'user', content: u }, { role: 'assistant', content: a }));
        msgs.push(...hist, { role: 'user', content: turn.q });
        turn.steps.forEach(s => {
          msgs.push({ role: 'assistant', content: JSON.stringify({ tool: s.tool, args: s.args || {} }) });
          msgs.push({ role: 'user', content: `Result of ${s.tool}:\n${askFit(JSON.stringify(s.result), 1400)}\n\nNext lookup, or {"tool":"answer","args":{}} if this answers: ${turn.q}` });
        });
        let pick = null;
        try {
          const out = await aiChat(msgs, { schema: ASK_PLAN_SCHEMA, maxTokens: 90, temperature: 0 });
          const s = String(out.text || '').replace(/```(?:json)?/gi, '');
          const a = s.indexOf('{'), b = s.lastIndexOf('}');
          if (a >= 0 && b > a) pick = JSON.parse(s.slice(a, b + 1));
        } catch (e) { pick = null; }
        if (!pick || (pick.tool !== 'answer' && !ASK_TOOLS.includes(pick.tool))) {
          if (turn.steps.length) break;
          pick = askGuess(turn.q);
          turn.guessed = true;
        }
        if (pick.tool === 'answer') { if (turn.steps.length) break; pick = askGuess(turn.q); turn.guessed = true; }
        if (!(await runTool(pick.tool, pick.args))) break;
      }
    }
    if (turn.stopped) throw new Error('Stopped');
    // Final answer, streamed as text
    turn.state = 'writing'; turn.status = 'Writing…'; paint();
    // characters of data that fit: context − answer (700) − instructions/history (~1100), ~2.8 characters per token; ≤ 12k for speed
    const ctxChars = Math.min(12000, Math.max(4000, ((ai.ctx || 4096) - 700 - 1100) * 2.8));
    let facts = `Overview:\n${JSON.stringify(ov)}`;
    const budget = Math.max(800, Math.floor((ctxChars - facts.length) / Math.max(1, turn.steps.length)));
    turn.steps.forEach(s => { facts += `\n\nLookup "${s.label}":\n${askFit(JSON.stringify(s.result), budget)}`; });
    turn.factsText = facts;
    const msgs = [{ role: 'system', content: askAnswerSystem(aiLang()) }, ...askHistory(idx),
      { role: 'user', content: `${facts}\n\nQuestion: ${turn.q}` }];
    const out = await aiChat(msgs, { json: false, maxTokens: 700, temperature: 0.3,
      onText: t => { turn.answer = t; softPaint(); } });
    turn.answer = out.text.trim();
    if (turn.stopped) throw new Error('Stopped');
    turn.meta = { model: out.model, secs: (performance.now() - turn.t0) / 1000, tps: out.tps };
    turn.unknown = aiUnknownNumbers({ summary: turn.answer, reasons: [], check_next: [] }, { f: facts });
    turn.state = 'done';
    const log = aiReadLog();
    turn.logId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    log.push({ id: turn.logId, time: new Date().toISOString(), model: out.model, od: ov.market.OD, pos: ov.market.POS,
      metric: 'chat', question: turn.q, ai_recommendation: 'chat', ai_summary: turn.answer,
      unknown_numbers: (turn.unknown || []).join(' '), seconds: r1(turn.meta.secs), tokens_per_s: r1(out.tps), rating: '',
      script_verdict: turn.steps.map(s => s.tool).join(' + '), facts_json: askFit(facts, 20000) });
    aiWriteLog(log);
  } catch (e) {
    turn.state = turn.stopped ? 'stopped' : 'error';
    turn.error = e?.message || String(e);
  } finally {
    ai.listeners.delete(onAi);
    askBusy = false;
    paint();
  }
}
function askStop() {
  const t = askChat[askChat.length - 1];
  if (!askBusy || !t) return;
  t.stopped = true;
  try { ai.engine?.interruptGenerate?.(); } catch (e) { /* nothing running */ }
}

// Small, safe markdown → HTML (escape first), with series and week links
function askMd(text) {
  const inline = s => {
    let h = esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    h = h.replace(/\[(Lambda|Alpha|Series)\s+([^\]]+?)\s+DCP\s*(\d+)\]/gi, (m, t, d, p) => {
      const type = /alpha/i.test(t) ? 'alpha' : /lambda/i.test(t) ? 'lambda' : null;
      const dep = askDep(d.replace(/&amp;/g, '&'));
      if (!dep || !storeFor(hasBothTypes ? type : curType())[`dcp${p}_${dep}`]) return `<b>${t} ${d} DCP ${p}</b>`;
      return `<a class="stl-ask-ref" data-type="${type || ''}" data-dep="${esc(dep)}" data-dcp="${p}" title="Open this series">${t} ${d} DCP ${p}</a>`;
    });
    h = h.replace(/(^|[^\w>-])(W|week |semana )(\d{1,2})\b/gi, (m, pre, w, n) =>
      (+n >= 1 && +n <= 53) ? `${pre}<a class="stl-ask-wk" data-wk="${n}" title="Ask about this week">${w}${n}</a>` : m);
    return h;
  };
  const lines = String(text || '').split(/\r?\n/);
  let html = '', list = null;
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  lines.forEach(l => {
    const ul = l.match(/^\s*[-*•]\s+(.*)$/), ol = l.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      const want = ul ? 'ul' : 'ol';
      if (list !== want) { close(); html += `<${want}>`; list = want; }
      html += `<li>${inline((ul || ol)[1])}</li>`;
    } else if (!l.trim()) close();
    else { close(); html += `<p>${inline(l.replace(/^#+\s*/, ''))}</p>`; }
  });
  close();
  return html;
}

// Follow-up chips computed by the script from what the answer referenced
function askFollowUps(turn) {
  const out = [];
  const refs = [...String(turn.answer).matchAll(/\[(Lambda|Alpha|Series)\s+([^\]]+?)\s+DCP\s*(\d+)\]/gi)];
  if (refs[0]) out.push(`Explain ${refs[0][0]} in detail`);
  const wk = String(turn.answer).match(/\bW(\d{1,2})\b/);
  if (wk) out.push(`What is happening in W${wk[1]} across all series?`);
  const used = new Set(turn.steps.map(s => s.tool));
  if (!used.has('by_departure_time')) out.push('Which departure times need the most attention?');
  else if (!used.has('holidays')) out.push('Are the holiday weeks influenced sensibly?');
  if (!used.has('deviations')) out.push('Which forecast weeks are outside the historical normal?');
  else if (!used.has('demand_profile')) out.push('Do the DCP demand profiles show values outside the historical range?');
  if (!used.has('priorities')) out.push('What should I fix first?');
  return out.slice(0, 3);
}

const ASK_SUGGEST = [
  ['🚨', 'What needs my attention first, and what should I do?'],
  ['🕒', 'Which departure times have the riskiest influences?'],
  ['📅', 'Are the holiday weeks influenced sensibly?'],
  ['🎯', 'Which influences push weeks outside the normal band?'],
  ['🧪', 'Which series should I not trust?'],
  ['📈', 'Which DCPs carry the biggest influences?'],
  ['🧭', 'Which forecast weeks are outside the historical normal vs trend?'],
  ['🔬', 'Do the week clusters show influences changing a week\'s pattern?'],
  ['📊', 'Do the DCP demand profiles show values outside the historical range?'],
];

function renderAsk() {
  if (!ENABLE_EXPERIMENTAL_AI) return;
  const wrap = modalEl.querySelector('#ask-wrap');
  if (!wrap) return;
  if (wrap.dataset.built) { askRender?.(); return; }
  wrap.dataset.built = '1';
  wrap.appendChild(buildAiBar());
  const box = mk('div', 'stl-ask');
  const logEl = mk('div', 'stl-ask__log');
  const form = mk('div', 'stl-ask__form');
  const ta = mk('textarea', 'stl-ask__input');
  ta.rows = 2;
  ta.placeholder = 'Ask about this market… e.g. "Where should I act first?" (Enter to send, Shift+Enter for a new line)';
  const send = mk('button', 'stl-ask__send', 'Send');
  send.type = 'button';
  const brief = mk('button', 'stl-ask__brief', '⚡ Brief me');
  brief.type = 'button';
  brief.title = 'Priorities + deviations vs history + holiday weeks in one go (fastest: no lookup decisions)';
  const clear = mk('button', 'stl-ai-bar__link', 'Clear');
  clear.type = 'button';
  const btns = mk('div', 'stl-ask__formbtns');
  btns.append(send, brief, clear);
  form.append(ta, btns);
  box.append(logEl, form);
  wrap.appendChild(box);

  const ask = (q, opts) => { if (!askBusy) askRun(q, opts); };
  const doBrief = () => ask('Brief me: what needs attention first in this market, and what should I do?',
    { preset: [['priorities', { metric: 'both', n: 8 }], ['deviations', { metric: 'both' }], ['holidays', {}]] });
  send.addEventListener('click', () => {
    if (askBusy) { askStop(); return; }
    const q = ta.value; ta.value = ''; ask(q);
  });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send.click(); } });
  brief.addEventListener('click', doBrief);
  clear.addEventListener('click', () => { if (!askBusy) { askChat.length = 0; paint(); } });
  logEl.addEventListener('click', e => {
    const ref = e.target.closest('.stl-ask-ref');
    if (ref) { goToSeries(ref.dataset.type || null, +ref.dataset.dcp, ref.dataset.dep); return; }
    const wk = e.target.closest('.stl-ask-wk');
    if (wk) { ask(`What is happening in W${wk.dataset.wk} across all series?`); return; }
    const chip = e.target.closest('[data-ask]');
    if (chip) { if (chip.dataset.ask === '__brief') doBrief(); else ask(chip.dataset.ask); }
  });

  const chip = (text, q, cls = '') => { const b = mk('button', `stl-ask-chip ${cls}`, text); b.type = 'button'; b.dataset.ask = q; return b; };
  function paintTurn(t, i) {
    const u = mk('div', 'stl-ask-msg stl-ask-msg--user');
    u.appendChild(mk('div', 'stl-ask-bubble', t.q));
    const a = mk('div', 'stl-ask-msg stl-ask-msg--ai');
    const bub = mk('div', 'stl-ask-bubble');
    a.appendChild(mk('div', 'stl-ask-avatar', '✨'));
    a.appendChild(bub);
    if (t.steps.length) {
      const st = mk('div', 'stl-ask-steps');
      t.steps.forEach(s => {
        const d = mk('details', 'stl-ask-step');
        d.appendChild(mk('summary', null, `🔎 ${s.label}`));
        d.appendChild(mk('pre', null, JSON.stringify(s.result, null, 2)));
        st.appendChild(d);
      });
      if (t.guessed) st.appendChild(mk('div', 'stl-ask-step__note', 'lookup picked by keyword (the model\'s choice was unreadable)'));
      bub.appendChild(st);
    }
    if (t.state !== 'done' && t.state !== 'error' && t.state !== 'stopped') {
      const w = mk('div', 'stl-ask-wait');
      w.append(mk('span', 'stl-ask-dots'), mk('span', null, t.status || ''));
      if (!t.answer) bub.appendChild(w);
    }
    if (t.answer) {
      const md = mk('div', 'stl-ask-md');
      md.innerHTML = askMd(t.answer) + (t.state === 'writing' ? '<span class="stl-ask-caret"></span>' : '');
      bub.appendChild(md);
    }
    if (t.state === 'error') bub.appendChild(mk('div', 'stl-ai-card__err', `AI error: ${t.error}`));
    if (t.state === 'stopped') bub.appendChild(mk('div', 'stl-ask-step__note', 'Stopped.'));
    if (t.state === 'done') {
      if (t.unknown?.length) bub.appendChild(mk('div', 'stl-ai-card__warn', `⚠ Numbers not in the data (possible mistake): ${t.unknown.join(', ')}`));
      const foot = mk('div', 'stl-ask-foot');
      foot.appendChild(mk('span', 'stl-ai-card__meta', `${t.meta.model} · ${t.meta.secs.toFixed(1)} s${t.meta.tps ? ` · ${t.meta.tps.toFixed(1)} tok/s` : ''}`));
      const rate = v => {
        const log = aiReadLog(); const e = log.find(x => x.id === t.logId);
        if (e) { e.rating = e.rating === v ? '' : v; aiWriteLog(log); t.rating = e.rating; }
        paint();
      };
      [['good', '👍'], ['bad', '👎']].forEach(([v, s]) => {
        const b = mk('button', `stl-ai-rate${t.rating === v ? ' stl-ai-rate--on' : ''}`, s);
        b.type = 'button'; b.addEventListener('click', () => rate(v)); foot.appendChild(b);
      });
      const cp = mk('button', 'stl-ai-bar__link', 'Copy');
      cp.type = 'button';
      cp.addEventListener('click', async () => { cp.textContent = (await aiCopy(t.answer)) ? 'Copied ✓' : 'Copy failed'; });
      const cpp = mk('button', 'stl-ai-bar__link', 'Copy prompt');
      cpp.type = 'button';
      cpp.title = 'Copy the instructions + data sent to the model (e.g. to compare with a company-approved AI)';
      cpp.addEventListener('click', async () => {
        cpp.textContent = (await aiCopy(`${askAnswerSystem(aiLang())}\n\n${t.factsText}\n\nQuestion: ${t.q}`)) ? 'Copied ✓' : 'Copy failed';
      });
      foot.append(cp, cpp);
      bub.appendChild(foot);
      if (i === askChat.length - 1) {
        const f = mk('div', 'stl-ask-chips stl-ask-chips--follow');
        askFollowUps(t).forEach(q => f.appendChild(chip(`↳ ${q}`, q)));
        bub.appendChild(f);
      }
    }
    return [u, a];
  }
  function paint() {
    if (!logEl.isConnected) return;
    const atBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 60;
    logEl.innerHTML = '';
    if (!askChat.length) {
      const hero = mk('div', 'stl-ask-hero');
      hero.appendChild(mk('div', 'stl-ask-hero__icon', '✨'));
      hero.appendChild(mk('div', 'stl-ask-hero__title', 'Ask about this market\'s forecast'));
      hero.appendChild(mk('div', 'stl-ask-hero__sub',
        'The local AI looks things up in the loaded data (priorities, series, weeks, departure times, DCPs, holidays, quality, ' +
        'deviations vs history and trend, week clusters, DCP demand profiles), ' +
        'then answers with the places to act first and what to do. Click a series in an answer to open it; click a week to ask about it.'));
      const chips = mk('div', 'stl-ask-chips');
      chips.appendChild(chip('⚡ Brief me', '__brief', 'stl-ask-chip--main'));
      ASK_SUGGEST.forEach(([ic, q]) => chips.appendChild(chip(`${ic} ${q}`, q)));
      hero.appendChild(chips);
      logEl.appendChild(hero);
    } else {
      askChat.forEach((t, i) => paintTurn(t, i).forEach(el => logEl.appendChild(el)));
    }
    send.textContent = askBusy ? '■ Stop' : 'Send';
    send.classList.toggle('stl-ask__send--stop', askBusy);
    brief.disabled = askBusy;
    if (atBottom || askBusy) logEl.scrollTop = logEl.scrollHeight;
  }
  askRender = paint;
  paint();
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
  if (ENABLE_EXPERIMENTAL_AI) wrap.appendChild(buildAiBar());
  wrap.appendChild(mk('div', 'stl-q-counts',
    `${name}: ${rows.length} influenced series (|influence| ≥ ${(TRIAGE_MIN_INFLUENCE * 100).toFixed(1)}%). Click a row to open it.${ENABLE_EXPERIMENTAL_AI ? ' ✨ Explain asks the local AI.' : ''}`));
  if (!rows.length) return;

  const table = mk('table', 'curve-table stl-triage');
  const head = mk('tr');
  ['#', 'Departure time', 'DCP', 'Influence vs system', 'Max |z| influenced',
   'Max shift by influence (σ)', 'Weeks', 'Series', 'Worst week verdict', ...(ENABLE_EXPERIMENTAL_AI ? ['AI'] : [])]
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
    if (!ENABLE_EXPERIMENTAL_AI) return;

    // ✨ Explain: opens a row below with the local AI's recommendation (kept while the modal is open)
    const key = `${type}|${r.dep}|${r.dcp}`;
    const tdAi = mk('td', 'stl-ai-td');
    const bAi = mk('button', 'stl-ai-btn', aiResults.get(key)?.state === 'done' ? '✨ Answer' : '✨ Explain');
    bAi.type = 'button';
    bAi.title = 'Ask the local AI whether this influence looks reasonable';
    tdAi.appendChild(bAi);
    tr.appendChild(tdAi);

    const trAi = mk('tr', 'stl-ai-row');
    const tdPanel = mk('td');
    tdPanel.colSpan = 10;
    trAi.appendChild(tdPanel);
    table.appendChild(trAi);
    const show = on => {
      trAi.style.display = on ? '' : 'none';
      bAi.classList.toggle('stl-ai-btn--open', on);
      on ? aiOpenRows.add(key) : aiOpenRows.delete(key);
    };
    aiHosts.set(key, tdPanel);
    show(aiOpenRows.has(key));
    if (aiOpenRows.has(key)) renderAiPanel(tdPanel, key, type, r);
    bAi.addEventListener('click', e => {
      e.stopPropagation();
      const open = trAi.style.display === 'none';
      show(open);
      if (!open) return;
      const st = aiResults.get(key)?.state;
      if (st === 'done' || st === 'loading' || st === 'writing') renderAiPanel(tdPanel, key, type, r);
      else aiExplain(key, type, r, tdPanel, false).then(() => { bAi.textContent = aiResults.get(key)?.state === 'done' ? '✨ Answer' : '✨ Explain'; });
    });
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

    function getCurveTypeIndex(type) {
      const k = `${type || 'single'}|${elDep.value}`;
      if (!curveCache.has(k)) curveCache.set(k, buildCurveIndex(storeFor(type), elDep.value, allDcps));
      return curveCache.get(k);
    }
    // Calendar index: Lambda and Alpha merged (dates with data in either; week ★ if either is influenced)
    function getCurveIndex() {
      const k = `cal|${elDep.value}`;
      if (curveCache.has(k)) return curveCache.get(k);
      const parts = curveTypes.map(getCurveTypeIndex);
      if (parts.length === 1) return parts[0];
      const weeks = new Map();
      const fcDays = new Set();
      let minDate = null, maxDate = null;
      parts.forEach(ix => {
        ix.fcDays.forEach(d => fcDays.add(d));
        if (ix.minDate && (!minDate || ix.minDate < minDate)) minDate = ix.minDate;
        if (ix.maxDate && (!maxDate || ix.maxDate > maxDate)) maxDate = ix.maxDate;
        ix.weeks.forEach(w => {
          const m = weeks.get(w.key);
          if (!m) weeks.set(w.key, { ...w });
          else {
            m.influenced = m.influenced || w.influenced;
            if (w.minDate < m.minDate) m.minDate = w.minDate;
            if (w.maxDate > m.maxDate) m.maxDate = w.maxDate;
          }
        });
      });
      const merged = { byDcp: parts[0].byDcp, fcDays, minDate, maxDate,
        weeks: [...weeks.values()].sort((a, b) => (a.minDate < b.minDate ? -1 : a.minDate > b.minDate ? 1 : 0)) };
      curveCache.set(k, merged);
      return merged;
    }

    // Keep the selection while it still has data for this departure time; else the first influenced forecast
    // week (else the first forecast week), as the old week dropdown did.
    function populateCurveRange() {
      const idx = getCurveIndex();
      const ok = curveSel && idx.minDate && curveSel.to >= idx.minDate && curveSel.from <= idx.maxDate;
      if (!ok) {
        const first = idx.weeks.find(w => w.influenced) || idx.weeks[0];
        if (first) { const m = mondayOf(first.minDate); curveSel = { from: m, to: addDaysYmd(m, 6) }; }
        else if (idx.maxDate) { const m = mondayOf(idx.maxDate); curveSel = { from: m, to: addDaysYmd(m, 6) }; }
        else curveSel = null;
      }
      curvePicker.update();
    }

    // Date-range calendar: Monday-first month grid with ISO week numbers on the left.
    function createRangePicker(host, onPick) {
      const wrap = mk('div', 'stl-range');
      const prev = mk('button', 'stl-range__step', '◀'), next = mk('button', 'stl-range__step', '▶');
      const field = mk('button', 'stl-range__field');
      prev.title = 'Previous period (same length)';
      next.title = 'Next period (same length)';
      field.title = 'Choose departure dates';
      [prev, field, next].forEach(b => { b.type = 'button'; });
      const cal = mk('div', 'stl-cal');
      wrap.append(prev, field, next, cal);
      host.appendChild(wrap);

      let month = null;        // first day of the shown month 'YYYY-MM-01'
      let pending = null;      // first click of a range
      let hover = null;
      const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const apply = sel => { curveSel = sel; pending = null; close(); update(); onPick(); };
      const inData = (idx, ds) => idx.minDate && ds >= idx.minDate && ds <= idx.maxDate;

      function draw() {
        const idx = getCurveIndex();
        cal.innerHTML = '';
        const head = mk('div', 'stl-cal__head');
        const pm = mk('button', null, '‹'), nm = mk('button', null, '›');
        pm.type = nm.type = 'button';
        pm.title = 'Previous month';
        nm.title = 'Next month';
        const y = +month.slice(0, 4), mo = +month.slice(5, 7) - 1;
        pm.addEventListener('click', () => { month = ymdOf(Date.UTC(y, mo - 1, 1)); draw(); });
        nm.addEventListener('click', () => { month = ymdOf(Date.UTC(y, mo + 1, 1)); draw(); });
        head.append(pm, mk('span', null, `${MONTHS[mo]} ${y}`), nm);
        cal.appendChild(head);

        const grid = mk('div', 'stl-cal__grid');
        ['Wk', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].forEach(t => grid.appendChild(mk('div', 'stl-cal__dow', t)));
        const lo = pending ? (hover && hover < pending ? hover : pending) : curveSel?.from;
        const hi = pending ? (hover && hover > pending ? hover : pending) : curveSel?.to;
        const today = ymdOf(Date.now());
        let wkStart = mondayOf(month);
        const last = ymdOf(Date.UTC(y, mo + 1, 0));
        while (wkStart <= last) {
          const wkEnd = addDaysYmd(wkStart, 6);
          const { year: wy, week: ww } = isoWeekYear(wkStart);
          const fw = idx.weeks.find(w => w.key === `${wy}-${ww}`);
          const wkHasData = idx.minDate && wkEnd >= idx.minDate && wkStart <= idx.maxDate;
          const wk = mk('div', 'stl-cal__wk' + (fw?.influenced ? ' stl-cal__wk--star' : '') + (wkHasData ? '' : ' stl-cal__wk--off'),
            `${fw?.influenced ? '★' : ''}W${String(ww).padStart(2, '0')}`);
          wk.title = `${wy}-W${String(ww).padStart(2, '0')}: ${wkStart} → ${wkEnd}${fw?.influenced ? ' (influenced forecast)' : ''}`;
          const ws = wkStart;
          wk.addEventListener('click', () => apply({ from: ws, to: addDaysYmd(ws, 6) }));
          grid.appendChild(wk);
          for (let i = 0; i < 7; i++) {
            const ds = addDaysYmd(wkStart, i);
            const cls = ['stl-cal__day'];
            if (+ds.slice(5, 7) - 1 !== mo) cls.push('stl-cal__day--out');
            if (!inData(idx, ds)) cls.push('stl-cal__day--off');
            if (idx.fcDays?.has(ds)) cls.push('stl-cal__day--fc');
            if (ds === today) cls.push('stl-cal__day--today');
            if (lo && hi && ds >= lo && ds <= hi) cls.push('stl-cal__day--in');
            if (ds === lo || ds === hi) cls.push('stl-cal__day--edge');
            const cell = mk('div', cls.join(' '), String(+ds.slice(8, 10)));
            cell.title = `${ds} (${weekdayOf(ds)})${idx.fcDays?.has(ds) ? ' · forecast' : ''}`;
            cell.addEventListener('click', () => {
              if (!pending) { pending = ds; hover = null; draw(); return; }
              const a = pending < ds ? pending : ds, b = pending < ds ? ds : pending;
              apply({ from: a, to: b });
            });
            cell.addEventListener('mouseenter', () => { if (pending && hover !== ds) { hover = ds; draw(); } });
            grid.appendChild(cell);
          }
          wkStart = addDaysYmd(wkStart, 7);
        }
        cal.appendChild(grid);
        const hint = mk('div', 'stl-cal__hint');
        hint.innerHTML = pending
          ? `Start <b>${pending}</b>: click the end day, or the same day again for one day.`
          : 'Click a start and an end day · the same day twice for one day · a <b>week number</b> for that week (Mon–Sun). <b>Bold</b> = forecast dates.';
        cal.appendChild(hint);
      }

      function close() {
        wrap.classList.remove('stl-range--open');
        pending = null; hover = null;
        try { doc().removeEventListener('mousedown', onDown, true); doc().removeEventListener('keydown', onKey, true); } catch (e) { /* window gone */ }
      }
      const onDown = e => { if (!wrap.contains(e.target)) close(); };
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
      field.addEventListener('click', () => {
        if (wrap.classList.contains('stl-range--open')) { close(); return; }
        const base = curveSel?.from || getCurveIndex().maxDate || ymdOf(Date.now());
        month = base.slice(0, 8) + '01';
        pending = null; hover = null;
        draw();
        wrap.classList.add('stl-range--open');
        doc().addEventListener('mousedown', onDown, true);
        doc().addEventListener('keydown', onKey, true);
      });
      const step = dir => {
        if (!curveSel) return;
        const n = (daysBetween(curveSel.from, curveSel.to) + 1) * dir;
        apply({ from: addDaysYmd(curveSel.from, n), to: addDaysYmd(curveSel.to, n) });
      };
      prev.addEventListener('click', () => step(-1));
      next.addEventListener('click', () => step(1));

      function update() {
        const idx = getCurveIndex();
        const star = curveSel && curveSelInfluenced(idx, curveSel) ? '★ ' : '';
        field.textContent = curveSel ? `${star}${curveSelLabel(curveSel)}` : 'No departure dates';
        prev.disabled = next.disabled = field.disabled = !idx.minDate;
        if (wrap.classList.contains('stl-range--open')) draw();
      }
      return { update, close };
    }
    const curvePicker = createRangePicker(elCurveRange, () => renderCurve());

    function renderCurveTable(rows, elCurveTable) {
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

    function destroyCurveCharts() {
      Object.keys(curveCharts).forEach(k => { curveCharts[k]?.destroy(); delete curveCharts[k]; });
    }

    // One legend above the Lambda and Alpha charts; a click shows/hides that line in both.
    function renderCurveLegend(datasets) {
      const box = modalEl.querySelector('#stl-curve-legend');
      box.innerHTML = '';
      (datasets || []).filter(d => !d._band && d._key).forEach(d => {
        const item = mk('span', `curve-legend__item${curveHidden.has(d._key) ? ' curve-legend__item--off' : ''}`);
        item.title = 'Click to show / hide in both charts';
        const sw = mk('span', 'curve-legend__sw');
        const doc = box.ownerDocument;
        const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', '22'); svg.setAttribute('height', '10');
        const line = doc.createElementNS('http://www.w3.org/2000/svg', 'line');
        [['x1', 1], ['y1', 5], ['x2', 21], ['y2', 5], ['stroke', d.borderColor], ['stroke-width', 2]].forEach(([a, v]) => line.setAttribute(a, v));
        if (d.borderDash?.length) line.setAttribute('stroke-dasharray', d.borderDash.join(' '));
        const dot = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
        [['cx', 11], ['cy', 5], ['r', 3], ['fill', d.borderColor]].forEach(([a, v]) => dot.setAttribute(a, v));
        svg.append(line, dot); sw.appendChild(svg);
        item.append(sw, mk('span', null, d.label));
        item.addEventListener('click', () => {
          const off = !curveHidden.has(d._key);
          off ? curveHidden.add(d._key) : curveHidden.delete(d._key);
          item.classList.toggle('curve-legend__item--off', off);
          Object.values(curveCharts).forEach(ch => {
            ch.data.datasets.forEach((ds, i) => { if (ds._key === d._key) ch.setDatasetVisibility(i, !off); });
            ch.update('none');
          });
        });
        box.appendChild(item);
      });
    }

    function renderCurve() {
      destroyCurveCharts();
      let legendSets = null;
      const sel = curveSel;
      modalEl.querySelector('#curve-status').innerHTML = '';
      modalEl.querySelector('#curve-subtitle').textContent = sel
        ? `— ${depLabel(elDep.value)} · ${curveSelLabel(sel)} · ${curveScale === 'index' ? 'index vs historical median' : 'raw'}`
        : '';
      elCurveLog.disabled = curveScale === 'index';
      curveTypes.forEach(t => { legendSets = renderCurvePart(t, sel) || legendSets; });
      renderCurveLegend(legendSets);
    }

    function renderCurvePart(type, sel) {
      const part = curveParts[curveKey(type)];
      const curveCanvas = part.canvas;
      const statusSlot = part.status;
      statusSlot.innerHTML = '';

      if (!sel) {
        showChartMessage(curveCanvas, 'No departure dates available');
        renderCurveTable([], part.table);
        return;
      }

      const idx = getCurveTypeIndex(type);
      const rows = allDcps.map(dcp => {
        const row = curveRowRange(idx, dcp, sel);
        row.assess = assessFor(type, dcp, elDep.value);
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

      renderCurveTable(rows, part.table);

      if (!rows.some(r => r.sys != null || r.inf != null || r.act != null)) {
        showChartMessage(curveCanvas, 'No data for these dates');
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
      datasets.forEach(d => { d.backgroundColor ??= 'transparent'; d.spanGaps = false; d.hidden = !!d._key && curveHidden.has(d._key); });

      curveCharts[curveKey(type)] = new Chart(curveCanvas.getContext('2d'), {
        type: 'line',
        data: { labels: rows.map(r => `DCP ${r.dcp}`), datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          devicePixelRatio: hostWin().devicePixelRatio || 1,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },   // shared legend above both charts (renderCurveLegend)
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
                  : (type || 'value')
              },
              grid: { color: '#f1f5f9' }
            }
          }
        }
      });
      return datasets;
    }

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
      const noSelectors = name === 'quality' || name === 'guide' || name === 'week-clusters' || name === 'ask';
      show('#stl-ctl-type', !noSelectors && name !== 'booking-curve');   // Demand Profile shows Lambda and Alpha together
      // Departure Time sits between "Departure dates" and "Scale" on the Demand Profile tab
      if (name === 'booking-curve') { if (elDepCtl.parentElement !== elCurveDepSlot) elCurveDepSlot.appendChild(elDepCtl); }
      else if (elDepCtl.parentElement !== depCtlHome.parent) depCtlHome.parent.insertBefore(elDepCtl, depCtlHome.next);
      show('#stl-ctl-dcp', name === 'time-series' || name === 'diagnostics' || name === 'correlation');
      show('#stl-ctl-dep', !noSelectors && name !== 'triage');
      show('#stl-ctl-expand', name === 'time-series');
      // Expand only affects this tab: re-enable the selectors elsewhere
      elDcp.disabled = name === 'time-series' && expandMode === 'dcps';
      elDep.disabled = name === 'time-series' && expandMode === 'deps';
    }

    function selectTab(name) {
      if (name === 'ask' && !ENABLE_EXPERIMENTAL_AI) name = 'time-series';
      tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === name));
      panels.forEach(p => p.classList.toggle('active', p.dataset.panel === name));
      applyTabControls(name);
      if (name === 'diagnostics') { renderHeatmap(); renderResid(); renderQuadrant(); }
      if (name === 'booking-curve') { populateCurveRange(); renderCurve(); }
      if (name === 'quality') renderQuality();
      if (name === 'guide') renderGuide();
      if (name === 'triage') renderTriage();
      if (name === 'ask') renderAsk();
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
        populateCurveRange();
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
      if (showYoy) renderTs();                                  // Auto YoY pattern follows the chart's scale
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
        header.removeEventListener('pointercancel', up);
        header.removeEventListener('lostpointercapture', up);
      };
      header.addEventListener('pointermove', move);
      header.addEventListener('pointerup', up);
      header.addEventListener('pointercancel', up);           // touch interrupted, window lost focus …
      header.addEventListener('lostpointercapture', up);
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
      [...allTsCharts(), ...allSeasCharts(), ...Object.values(curveCharts), chartResid, chartDemand, chartWc].forEach(c => {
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
      destroyCurveCharts();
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
    function dispose() {
      if (closing) return;
      closing = true;
      closeDemandPopup();
      unbindDrawEsc();
      sizeObserver?.disconnect();
      clearTimeout(sizeTimer);
      destroyCharts();
      if (popWin) { try { popWin.close(); } catch (e) { /* already closed */ } popWin = null; }
      Chart.defaults.font.size = 11;
      overlay.remove();
      if (disposeActiveModal === dispose) disposeActiveModal = null;
    }
    disposeActiveModal = dispose;
    modalEl.querySelector('.stl-modal__x').onclick = dispose;

    renderMeta();
    renderUpdatePill();
    // Fresh check when the viewer opens (max every 5 min); redraw the pill when it is done
    try {
      checkForUpdate(false, UPDATE_CHECK_VIEWER_MS)
        .then(() => { if (modalEl.isConnected) renderUpdatePill(); })
        .catch(e => console.warn('[RM AI] update check failed', e));
    } catch (e) { /* update check not available */ }
    renderModelControl();
    // Reopened after a decomposition change: same Analysis type, DCP, Departure time and Expand (if they exist here)
    if (opts.view) {
      const v = opts.view;
      const has = (sel, val) => !!sel && val != null && [...sel.options].some(o => o.value === String(val));
      const typeHasData = t => Object.keys(t === 'alpha' ? byDcpAlpha : byDcpLambda).length > 0;
      if (elType && (v.type === 'alpha' || v.type === 'lambda') && has(elType, v.type) && typeHasData(v.type)) {
        analysisType = v.type; elType.value = v.type;
      }
      if (has(elDcp, v.dcp)) elDcp.value = String(v.dcp);
      if (has(elDep, v.dep)) elDep.value = String(v.dep);
      if (has(elExpand, v.expand)) setExpand(v.expand);
    }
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
        noticeId = rmNotice.show({ title: 'ForecastIQ', closable: false });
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
  // The STL/YoY engine and its runner are in engine/rm-local-engine.js
  // (github.com/gmartins-tp/scripts, folder engine/), loaded by the @require line in the
  // header: pinned to a git tag and checked with sha256 by Tampermonkey.
  // That file defines the global RMLocalEngine.
  const RM_ENGINE_SERIES = '1.4';             // accepted engine versions: 1.4.x (STL settings need >= 1.2, STR >= 1.4)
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

  // Value columns per analysis type (main run and the per-weekday runs use the same ones)
  const ENGINE_VALUE_COLS = {
    alpha:  { value_col: "Final Alpha Seasonal",  influenced_col: "Final Alpha Influenced" },
    lambda: { value_col: "Final Lambda Seasonal", influenced_col: "Final Lambda Influenced" },
  };
  function runLocalJob(payload, opts) {
    try { return rmEngine().runLocalJob(payload, opts); } catch (e) { return Promise.reject(e); }
  }

  // STL settings for the two yearly STL stages (engine payload keys seasonal_deg / stl_extend).
  // Saved in Tampermonkey storage; the defaults give the same results as before 0.33.0.
  const STL_SETTINGS_KEY = 'hf_stl_settings';
  // seasonal_method: 'stl' (seasonal_deg 1 / 0) or 'str' (stR.AutoSTRAsync; seasonal_deg not used)
  // Compare methods: agreement score thresholds (starting values; tune on known markets)
  const AGREE_WINDOW_DAYS = 84;     // last 12 weeks of history are scored
  const AGREE_GREEN = 0.05;         // P75 relative spread below this → methods agree
  const AGREE_RED = 0.12;           // above this → methods disagree
  const AGREE_MIN_METHODS = 3;      // fewer methods → no band, no score
  const AGREE_SHORT_DAYS = 730;     // less history than this → best verdict is "partly agree"
  const AGREE_SEAS_GREEN = 0.03;    // season: P90 spread of the relative weekly effect below 3 points → agree
  const AGREE_SEAS_RED = 0.08;      // above 8 points → disagree
  const AGREE_PEAK_TOL_WEEKS = 2;   // peak / low week may differ by this many ISO weeks between methods
  const STL_DEFAULT = Object.freeze({ seasonal_deg: 1, stl_extend: false, seasonal_method: 'stl' });
  function normStl(o) {
    const str = o?.seasonal_method === 'str';
    return { seasonal_deg: str ? 1 : Number(o?.seasonal_deg) === 0 ? 0 : 1,
             stl_extend: !str && o?.stl_extend === true,           // STR: end extension never used
             seasonal_method: str ? 'str' : 'stl' };
  }
  // Seasonal fit <select> value ↔ settings
  const stlSelValue = o => (o.seasonal_method === 'str' ? 'str' : String(o.seasonal_deg));
  const stlFromSel = (v, extend) => normStl({ seasonal_method: v === 'str' ? 'str' : 'stl', seasonal_deg: v === '0' ? 0 : 1, stl_extend: extend });
  const STL_REMEMBER_CHOICE = false;   // false: the main button always runs STL_DEFAULT (line 1, no end extension)
  function stlSettings() {
    if (!STL_REMEMBER_CHOICE) return { ...STL_DEFAULT };
    let s;
    try {
      const v = typeof GM_getValue === 'function' ? GM_getValue(STL_SETTINGS_KEY, null) : null;
      const o = typeof v === 'string' ? JSON.parse(v) : v;
      s = o && typeof o === 'object' ? normStl(o) : { ...STL_DEFAULT };
    } catch (e) { s = { ...STL_DEFAULT }; }
    if (s.seasonal_method === 'str' && strBlocker()) s.seasonal_method = 'stl';   // saved STR, but STR cannot run here
    return s;
  }
  function saveStlSettings(o) {
    try { if (typeof GM_setValue === 'function') GM_setValue(STL_SETTINGS_KEY, JSON.stringify(normStl(o))); }
    catch (e) { console.warn('[RM AI] could not save STL settings', e); }
  }
  // Cache key suffix: none for the defaults, so results cached before 0.33.0 stay valid
  const stlSuffix = o => (o.seasonal_method === 'str' ? '_str' : o.seasonal_deg === 0 ? '_sd0' : '') + (o.stl_extend ? '_ext' : '');
  const stlLabel = o => `${o.seasonal_method === 'str' ? 'STR (AutoSTRAsync)' : o.seasonal_deg === 0 ? 'STL · stable season' : 'STL · adaptive season'}` +
    ` · End correction ${o.stl_extend ? 'on' : 'off'}`;
  // '' when STR can run; else why not (engine older than 1.3, or stR.js not loaded)
  function strBlocker() {
    try {
      const [a, b] = String(rmEngine().VERSION).split('.').map(Number);
      if (!(a > 1 || (a === 1 && b >= 4))) return 'the local engine is older than 1.4. Update rm-local-engine.js.';
    } catch (e) { return 'the local engine did not load.'; }
    const lib = typeof stR !== 'undefined' ? stR : (typeof window !== 'undefined' ? window.stR : undefined);
    return lib && typeof lib.AutoSTRAsync === 'function' ? '' : 'stR.js did not load. Check its @require line.';
  }
  function engineHasStlSettings() {
    try {
      const [a, b] = String(rmEngine().VERSION).split('.').map(Number);
      return a > 1 || (a === 1 && b >= 2);
    } catch (e) { return false; }
  }
  // <<< RM LOCAL ENGINE <<<

  // >>> PARQUET → SHAREPOINT >>>
  // The export code is in rm-parquet-sp.js (github.com/gmartins-tp/scripts, folder engine/), loaded by @require; it defines
  // RMParquetSP. Settings stay here. After each run that downloads data (not cache hits), the unified CSV is saved as Parquet
  // to PARQUET_SP_CONFIG.folder as {origin}_{destination}_{download date}.parquet, only if not there yet. Never blocks the analysis.
  const RM_PARQUET_SERIES = '1.1';           // accepted rm-parquet-sp.js versions: 1.0.x
  const PARQUET_SP_CONFIG = Object.freeze({
    enabled: true,
    siteUrl: 'https://tapnet.sharepoint.com/sites/GR',
    folder: '/sites/GR/Shared Documents/Demand/zDatasets',
    codec: 'ZSTD',                           // 'ZSTD' or 'SNAPPY'
    zstdLevel: 9,                            // 1 (fast) … 19 (smallest)
  });
  let rmParquetReady = false;
  function rmParquet() {
    const lib = typeof RMParquetSP !== 'undefined' ? RMParquetSP : null;
    if (!lib || typeof lib.save !== 'function') {
      throw new Error('rm-parquet-sp.js did not load. Check its @require line in the script header, then bump @version so the script manager downloads it.');
    }
    if (!rmParquetReady) {
      rmParquetReady = true;
      lib.configure(PARQUET_SP_CONFIG);
      if (!String(lib.VERSION).startsWith(RM_PARQUET_SERIES + '.')) {
        console.warn(`[RM AI] rm-parquet-sp.js is v${lib.VERSION}; this script expects v${RM_PARQUET_SERIES}.x`);
        spToast(`rm-parquet-sp.js is v${lib.VERSION}; this script expects v${RM_PARQUET_SERIES}.x. Update the @require line.`, 'error', 20000);
      }
    }
    return lib;
  }
  function saveDownloadToSharePoint(csvString, origin, destination) {
    if (!PARQUET_SP_CONFIG.enabled || !csvString) return Promise.resolve();
    let lib;
    try { lib = rmParquet(); }
    catch (e) { console.error('[RM AI]', e); spToast(`Could not save to SharePoint:\n${e.message}`, 'error', 20000); return Promise.resolve(); }
    return lib.save(csvString, origin, destination, { uiVersion: UI_VERSION, toast: spToast });
  }
  // Tampermonkey / ScriptCat menu: Parquet writer + upload with a 3-row file
  //try {
  //  GM_registerMenuCommand('Test: Parquet → SharePoint', () => {
  //    try { rmParquet().selfTest({ toast: spToast }); }
  //    catch (e) { console.error('[RM AI] Parquet test failed', e); spToast(`Parquet test FAILED:\n${e.message}`, 'error', 30000); }
  //  });
  //} catch { /* menu not available */ }
  // <<< PARQUET → SHAREPOINT <<<

  // Toast (bottom right): used by the SharePoint export and the AI test log

  const spToast = (() => {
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

  // ES module linker for the local AI loader: downloads the module text with GM_xmlhttpRequest and links it here
  // (the PROS page's Content Security Policy blocks native imports from esm.sh).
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

  // ═══════════════════════════════════════════════════════════════════════
  // LOCAL AI ASSISTANT (TEST) — WebLLM running on this computer's graphics card (WebGPU)
  // Nothing is sent to a server: the model is downloaded once (browser storage) and runs in this page.
  // The script computes every number; the model only reads a short fact sheet and writes a recommendation.
  // ═══════════════════════════════════════════════════════════════════════
  const AI_LIB_URLS = [
    'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2/+esm',
    'https://esm.sh/@mlc-ai/web-llm@0.2?bundle',
  ];
  // q4f16 when the graphics card has 16-bit shaders, else q4f32. gb = approximate one-off download.
  const AI_MODELS = [
    { base: 'Qwen2.5-3B-Instruct',   label: 'Qwen 2.5 · 3B (recommended)', gb: 1.7 },
    { base: 'Qwen2.5-1.5B-Instruct', label: 'Qwen 2.5 · 1.5B (light, faster)', gb: 0.9 },
    { base: 'Llama-3.2-3B-Instruct', label: 'Llama 3.2 · 3B', gb: 1.8 },
    { base: 'Phi-4-mini-instruct',   label: 'Phi-4 mini · 3.8B', gb: 2.2 },
    { base: 'Qwen3-4B',              label: 'Qwen 3 · 4B (slower)', gb: 2.3 },
  ];
  const AI_PREFS_KEY = 'hf_ai_prefs';
  const AI_LOG_KEY = 'hf_ai_log';
  const AI_LOG_MAX = 300;
  const AI_SCHEMA = {
    type: 'object',
    properties: {
      recommendation: { type: 'string', enum: ['keep', 'review', 'reduce'] },
      confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
      summary: { type: 'string' },
      reasons: { type: 'array', items: { type: 'string' } },
      check_next: { type: 'array', items: { type: 'string' } },
    },
    required: ['recommendation', 'confidence', 'summary', 'reasons', 'check_next'],
  };
  const AI_SYSTEM = [
    'You are an assistant for an airline Revenue Management analyst at TAP Air Portugal.',
    'The analyst has put an influence (a manual adjustment) on the system demand forecast of one series',
    '(one market, one departure time, one DCP = booking window before departure). You get a fact sheet computed by a script.',
    'Your job: say whether the influence looks reasonable, and why, so the analyst can decide faster.',
    '',
    'How to read the facts:',
    '- metric Lambda = demand volume; Alpha = price sensitivity (willingness to pay). Positive influence % = the analyst raised the forecast.',
    '- z = distance of a week from its usual seasonal level in past years, in historical standard deviations (trend and weekday removed).',
    '  |z| <= 1.5 = inside the normal band; |z| > 1.5 = outside; |z| > 3 = far outside.',
    '- z_system = the system forecast before the influence; z_influenced = after the influence. shift = z_influenced - z_system.',
    '- script verdict: "Influence moves outside band" (most worrying), "Both outside band", "Influence brings back into band" (good sign), "Within band".',
    '- series quality: Reliable / Caution (indicative only) / Unreliable (history cannot be trusted).',
    '- holidays listed in a week can explain an unusual level (e.g. Easter, Christmas, Carnival).',
    '- other_metric: the influence on the other metric (Alpha or Lambda) of the same series; opposite directions deserve a comment.',
    '',
    'Recommendation rules:',
    '- keep: the influence keeps or brings the weeks inside the band, or a listed holiday/event clearly explains it.',
    '- review: the influence moves weeks outside the band without a listed reason, or the series quality is Caution, or the facts are mixed.',
    '- reduce: the influence pushes weeks far outside the band (|z| > 3) with no listed holiday or event and the series is Reliable.',
    '- Unreliable series: recommend review with low confidence.',
    '',
    'Strict rules: use ONLY numbers that appear in the facts (copy them, do not compute new ones). Do not invent events, competitors or',
    'causes that are not in the facts; if a cause is unknown, say what the analyst should check. Be short and concrete:',
    'summary = 1 sentence; reasons = 2 to 4 short bullet sentences; check_next = 1 to 3 short items. Answer with the JSON object only.',
  ].join('\n');

  const ai = {
    lib: null, libP: null, engine: null, modelId: null, loadP: null, gpu: null, cacheBackend: null,
    status: 'idle', text: '', progress: 0, listeners: new Set(), queue: Promise.resolve(), steps: [],
  };
  const aiEmit = () => ai.listeners.forEach(f => { try { f(ai); } catch (e) { /* closed window */ } });
  const aiSet = patch => { Object.assign(ai, patch); aiEmit(); };
  const aiStep = msg => {
    ai.steps.push(`${new Date().toISOString().slice(11, 19)}  ${msg}`);
    if (ai.steps.length > 60) ai.steps.shift();
    console.log('[RM AI] AI:', msg);
    aiSet({ text: msg });
  };
  const aiPrefs = () => {
    try { const v = GM_getValue(AI_PREFS_KEY, null); return (typeof v === 'string' ? JSON.parse(v) : v) || {}; } catch (e) { return {}; }
  };
  const aiSavePrefs = p => { try { GM_setValue(AI_PREFS_KEY, JSON.stringify({ ...aiPrefs(), ...p })); } catch (e) { /* not saved */ } };
  const aiReadLog = () => {
    try { const v = GM_getValue(AI_LOG_KEY, '[]'); const a = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  };
  const aiWriteLog = a => { try { GM_setValue(AI_LOG_KEY, JSON.stringify(a.slice(-AI_LOG_MAX))); } catch (e) { /* not saved */ } };

  // fetch() for the model files: the browser's own fetch first; if the page's security policy blocks a host,
  // the same request through Tampermonkey (GM_xmlhttpRequest), returned as a normal Response.
  const aiNativeFetch = (...a) => fetch(...a);
  function aiGmFetch(url, init = {}) {
    return new Promise((resolve, reject) => {
      const headers = {};
      const h = init.headers;
      if (h) (typeof h.forEach === 'function' ? h.forEach((v, k) => { headers[k] = v; }) : Object.assign(headers, h));
      GM_xmlhttpRequest({
        method: init.method || 'GET', url, headers, data: init.body, responseType: 'arraybuffer', anonymous: true, timeout: 0,
        onload: r => {
          if (!r.status) { reject(new TypeError(`Download failed (no response) on ${url}`)); return; }
          const hdr = new Headers();
          String(r.responseHeaders || '').trim().split(/[\r\n]+/).forEach(line => {
            const i = line.indexOf(':');
            if (i > 0) { try { hdr.append(line.slice(0, i).trim(), line.slice(i + 1).trim()); } catch (e) { /* bad header */ } }
          });
          if (/\.wasm(\?|$)/.test(url)) hdr.set('content-type', 'application/wasm');
          const empty = r.status === 204 || r.status === 304 || (init.method || 'GET').toUpperCase() === 'HEAD';
          const res = new Response(empty ? null : r.response, { status: r.status, statusText: r.statusText || '', headers: hdr });
          try { Object.defineProperty(res, 'url', { value: r.finalUrl || url }); } catch (e) { /* read-only */ }
          resolve(res);
        },
        onerror: e => reject(new TypeError(`Download blocked (${e?.error || 'network'}) on ${url}`)),
        ontimeout: () => reject(new TypeError(`Timeout on ${url}`)),
      });
    });
  }
  const aiGmHosts = new Set();
  async function aiFetch(input, init) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    if (!url || /^(blob|data):/.test(url)) return aiNativeFetch(input, init);
    const host = new URL(url, location.href).host;
    if (!aiGmHosts.has(host)) {
      try { return await aiNativeFetch(input, init); }
      catch (e) {
        if (init?.signal?.aborted) throw e;
        aiGmHosts.add(host);
        aiStep(`Direct download from ${host} blocked by the page; using Tampermonkey for it`);
      }
    }
    return aiGmFetch(url, { ...(init || {}), method: init?.method || (typeof input === 'object' && input?.method) || 'GET' });
  }
  async function aiProbe(url, method) {
    try { const r = await aiNativeFetch(url, { method, cache: 'no-store' }); return r.ok || r.status === 405; }
    catch (e) { return false; }
  }

  // ES module bundle (jsDelivr "+esm" / esm.sh "?bundle"): only the import/export statements at the top and the
  // export list at the end are rewritten, the code in between is left untouched. `shadow` names (fetch, navigator)
  // are given to the module code as local variables.
  async function linkBundle(entry, shadow = {}) {
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const done = new Map();
    const shadowNames = Object.keys(shadow), shadowVals = shadowNames.map(k => shadow[k]);
    const load = async (url, depth) => {
      if (done.has(url)) return done.get(url);
      if (depth > 25) throw new Error('module chain too deep');
      const exp = {};
      done.set(url, exp);
      const r = await gmReq('GET', url, { headers: { Accept: '*/*' } });
      if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status} on ${url}`);
      const base = r.finalUrl || url;
      const parts = splitBundle(r.responseText);
      const deps = [];
      const dep = s => { const u = new URL(s, base).href; let k = deps.indexOf(u); if (k < 0) { deps.push(u); k = deps.length - 1; } return `__m[${k}]`; };
      const pre = [], post = [];
      const names = l => l.split(',').map(x => x.trim()).filter(Boolean).map(x => x.split(/\s+as\s+/).map(s => s.trim()));
      for (const st of parts.head) {
        if (st.kind === 'import') {
          const m = dep(st.from);
          if (st.def) pre.push(`const ${st.def}=${m}.default;`);
          if (st.ns) pre.push(`const ${st.ns}=${m};`);
          if (st.list != null) {
            const ls = names(st.list);
            if (ls.length) pre.push(`const {${ls.map(([a, b]) => (b ? `${JSON.stringify(a)}:${b}` : a)).join(',')}}=${m};`);
          }
        } else if (st.kind === 'bare') dep(st.from);
        else if (st.kind === 'star') post.push(st.as ? `__exp[${JSON.stringify(st.as)}]=${dep(st.from)};` : `__star(${dep(st.from)});`);
        else if (st.kind === 'from') {
          const m = dep(st.from);
          names(st.list).forEach(([a, b]) => post.push(`__exp[${JSON.stringify(b || a)}]=${m}[${JSON.stringify(a)}];`));
        }
      }
      for (const st of parts.tail) {
        if (st.kind === 'list') names(st.list).forEach(([a, b]) => post.push(`__exp[${JSON.stringify(b || a)}]=${a};`));
        else if (st.kind === 'default') post.push(`__exp.default=(${st.expr});`);
      }
      const mods = [];
      for (const u of deps) mods.push(await load(u, depth + 1));
      const star = m => { for (const k of Object.keys(m)) if (k !== 'default' && !(k in exp)) exp[k] = m[k]; };
      const body = parts.body.replace(/\bimport\.meta\.url\b/g, JSON.stringify(base));
      const fn = new AsyncFn('__m', '__exp', '__star', ...shadowNames, `"use strict";\n${pre.join('\n')}\n${body}\n;${post.join('\n')}`);
      await fn(mods, exp, star, ...shadowVals);
      return exp;
    };
    return load(entry, 0);
  }
  // → { head: [statements], body, tail: [statements] }
  function splitBundle(src) {
    let i = 0;
    const n = src.length;
    const skip = () => {
      for (;;) {
        while (i < n && /\s/.test(src[i])) i++;
        if (src.startsWith('/*', i)) { const j = src.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; continue; }
        if (src.startsWith('//', i)) { const j = src.indexOf('\n', i); i = j < 0 ? n : j + 1; continue; }
        break;
      }
    };
    const RX = [
      ['import', /import\s*(?:([\w$]+)\s*(?:,\s*)?)?(?:\*\s*as\s+([\w$]+)\s*)?(?:\{([^}]*)\}\s*)?from\s*(["'])([^"']+)\4\s*;?/y],
      ['bare', /import\s*(["'])([^"']+)\1\s*;?/y],
      ['star', /export\s*\*\s*(?:as\s+([\w$]+)\s*)?from\s*(["'])([^"']+)\2\s*;?/y],
      ['from', /export\s*\{([^}]*)\}\s*from\s*(["'])([^"']+)\2\s*;?/y],
    ];
    const head = [];
    outer: for (;;) {
      skip();
      for (const [kind, rx] of RX) {
        rx.lastIndex = i;
        const m = rx.exec(src);
        if (!m) continue;
        if (kind === 'import') head.push({ kind, def: m[1], ns: m[2], list: m[3], from: m[5] });
        else if (kind === 'bare') head.push({ kind, from: m[2] });
        else if (kind === 'star') head.push({ kind, as: m[1], from: m[3] });
        else head.push({ kind, list: m[1], from: m[3] });
        i = rx.lastIndex;
        continue outer;
      }
      break;
    }
    let end = n;
    const tail = [];
    const TAIL = [
      ['ws', /(?:\s|\/\/[^\n]*|\/\*(?:[^*]|\*(?!\/))*\*\/)+$/],
      ['list', /export\s*\{([^}]*)\}\s*;?$/],
      ['default', /export\s+default\s+([\w$.]+|null|\{\s*\})\s*;?$/],
    ];
    for (let guard = 0; guard < 20; guard++) {
      const s = src.slice(Math.max(i, end - 20000), end);
      let hit = false;
      for (const [kind, rx] of TAIL) {
        const m = rx.exec(s);
        if (!m || !m[0].length) continue;
        end -= m[0].length;
        if (kind === 'list') tail.unshift({ kind, list: m[1] });
        else if (kind === 'default') tail.unshift({ kind, expr: m[1] });
        hit = true;
        break;
      }
      if (!hit) break;
    }
    return { head, body: src.slice(i, end), tail };
  }

  async function aiCheckGpu() {
    if (ai.gpu) return ai.gpu;
    const navs = [typeof navigator !== 'undefined' ? navigator : null,
                  typeof unsafeWindow !== 'undefined' ? unsafeWindow.navigator : null].filter(Boolean);
    const nav = navs.find(x => x.gpu);
    if (!nav) throw new Error('WebGPU is not available in this browser. Use a recent Chrome or Edge, and check chrome://gpu (WebGPU: Hardware accelerated).');
    const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('WebGPU is present, but the browser gave no graphics adapter (blocked by browser policy or driver).');
    const info = adapter.info || {};
    ai.gpu = {
      nav, f16: adapter.features.has('shader-f16'),
      name: [info.vendor, info.architecture, info.description].filter(Boolean).join(' · ') || 'graphics adapter',
      maxBufMB: Math.round((adapter.limits?.maxStorageBufferBindingSize || 0) / 1048576),
    };
    return ai.gpu;
  }
  const aiModelId = (base, gpu) => `${base}-${gpu?.f16 ? 'q4f16_1' : 'q4f32_1'}-MLC`;

  function aiLoadLib(gpu) {
    if (ai.lib) return Promise.resolve(ai.lib);
    if (ai.libP) return ai.libP;
    ai.libP = (async () => {
      const ok = m => m && typeof m.CreateMLCEngine === 'function' && m.prebuiltAppConfig;
      const errs = [];
      for (const url of AI_LIB_URLS) {
        aiStep(`Loading WebLLM library from ${new URL(url).host}…`);
        try { const m = await linkBundle(url, { fetch: aiFetch, navigator: gpu.nav }); if (ok(m)) return (ai.lib = m); errs.push(`${url}: no CreateMLCEngine`); }
        catch (e) { errs.push(`${new URL(url).host} (bundle): ${e.message}`); }
        try { const m = await linkEsm(url); if (ok(m)) return (ai.lib = m); errs.push(`${url}: no CreateMLCEngine (link)`); }
        catch (e) { errs.push(`${new URL(url).host} (link): ${e.message}`); }
      }
      throw new Error(`WebLLM library did not load: ${errs.join(' | ')}`);
    })();
    ai.libP.catch(() => { ai.libP = null; });
    return ai.libP;
  }

  // Load (or switch to) a model; one load at a time.
  function aiLoadModel(base) {
    if (ai.loadP) return ai.loadP;
    const p = (async () => {
      aiSet({ status: 'loading', progress: 0 });
      aiStep('Checking WebGPU…');
      const gpu = await aiCheckGpu();
      aiStep(`WebGPU OK: ${gpu.name}${gpu.f16 ? ' · 16-bit shaders' : ' · no 16-bit shaders (q4f32 models)'}`);
      const lib = await aiLoadLib(gpu);
      const id = aiModelId(base, gpu);
      if (ai.engine && ai.modelId === id) return ai.engine;
      const rec = lib.prebuiltAppConfig.model_list.find(m => m.model_id === id);
      if (!rec) throw new Error(`Model ${id} is not in this WebLLM version. Pick another model.`);
      if (!ai.cacheBackend) {
        const modelBase = rec.model.replace(/\/+$/, '') + (/\/resolve\//.test(rec.model) ? '/' : '/resolve/main/');
        const direct = await aiProbe(modelBase + 'mlc-chat-config.json', 'GET') && await aiProbe(rec.model_lib, 'HEAD');
        ai.cacheBackend = direct ? 'cache' : 'indexeddb';
        aiStep(direct ? 'Direct downloads allowed (browser cache storage)'
                      : 'Direct downloads blocked by the page: downloading through Tampermonkey (IndexedDB storage)');
      }
      aiStep(`Loading ${id} (first time: download ~${AI_MODELS.find(m => m.base === base)?.gb ?? '?'} GB, then from browser storage)…`);
      const appConfig = { ...lib.prebuiltAppConfig, cacheBackend: ai.cacheBackend, useIndexedDBCache: ai.cacheBackend === 'indexeddb' };
      // Qwen models: 8k context (room for the Ask AI lookups); others keep their default
      const chatOpts = /^Qwen/i.test(base) ? { context_window_size: 8192 } : undefined;
      const ctx = chatOpts?.context_window_size || rec.overrides?.context_window_size || 4096;
      const initProgressCallback = r => aiSet({ progress: Number.isFinite(r?.progress) ? r.progress : ai.progress, text: r?.text || ai.text });
      if (ai.engine) {
        try { ai.engine.setInitProgressCallback?.(initProgressCallback); } catch (e) { /* old version */ }
        await ai.engine.reload(id, chatOpts);
      } else {
        ai.engine = await lib.CreateMLCEngine(id, { appConfig, initProgressCallback }, chatOpts);
      }
      aiSavePrefs({ model: base });
      aiSet({ modelId: id, progress: 1, ctx });
      aiStep(`Ready: ${id}`);
      return ai.engine;
    })();
    ai.loadP = p;
    p.then(() => aiSet({ status: 'ready' }), e => { aiStep(`Error: ${e?.message || e}`); aiSet({ status: 'error' }); })
      .then(() => { if (ai.loadP === p) ai.loadP = null; });
    return p;
  }
  async function aiUnload() {
    const e = ai.engine;
    aiSet({ engine: null, modelId: null, status: 'idle', progress: 0 });
    try { await e?.unload?.(); } catch (err) { /* already gone */ }
    aiStep('Model unloaded (graphics memory freed; files stay in browser storage)');
    aiSet({ status: 'idle' });
  }

  // One answer at a time (queued). onText gets the text so far while it is written.
  function aiChat(messages, { onText, json = true, schema = AI_SCHEMA, maxTokens = 600, temperature = 0.2 } = {}) {
    const run = async () => {
      const eng = ai.engine;
      if (!eng) throw new Error('No model loaded');
      const req = { messages, temperature, top_p: 0.9, max_tokens: maxTokens, stream: true, stream_options: { include_usage: true } };
      if (json) req.response_format = schema ? { type: 'json_object', schema: JSON.stringify(schema) } : { type: 'json_object' };
      if (/^Qwen3/i.test(ai.modelId || '')) req.extra_body = { enable_thinking: false };
      aiSet({ status: 'busy' });
      const t0 = performance.now();
      let tFirst = null, text = '', usage = null;
      try {
        let stream;
        try { stream = await eng.chat.completions.create(req); }
        catch (e) { if (!req.response_format) throw e; delete req.response_format; stream = await eng.chat.completions.create(req); }
        for await (const ch of stream) {
          const d = ch?.choices?.[0]?.delta?.content;
          if (d) { if (tFirst == null) tFirst = performance.now(); text += d; onText?.(text); }
          if (ch?.usage) usage = ch.usage;
        }
      } finally { aiSet({ status: ai.engine ? 'ready' : 'idle' }); }
      const t1 = performance.now();
      const toks = usage?.completion_tokens;
      const tps = usage?.extra?.decode_tokens_per_s ?? (toks && tFirst != null && t1 > tFirst ? toks / ((t1 - tFirst) / 1000) : null);
      return { text, secs: (t1 - t0) / 1000, tps, tokens: toks ?? null, model: ai.modelId };
    };
    const p = ai.queue.then(run, run);
    ai.queue = p.catch(() => {});
    return p;
  }

  // Model text → { recommendation, confidence, summary, reasons[], check_next[] } or null
  function aiParse(text) {
    let s = String(text || '').replace(/```(?:json)?/gi, '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try {
      const o = JSON.parse(s.slice(a, b + 1));
      const arr = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => String(x)).filter(Boolean);
      return {
        recommendation: ['keep', 'review', 'reduce'].includes(String(o.recommendation).toLowerCase()) ? String(o.recommendation).toLowerCase() : 'review',
        confidence: ['low', 'medium', 'high'].includes(String(o.confidence).toLowerCase()) ? String(o.confidence).toLowerCase() : 'low',
        summary: String(o.summary || ''), reasons: arr(o.reasons), check_next: arr(o.check_next),
      };
    } catch (e) { return null; }
  }
  // Numbers the model wrote that are not in the fact sheet (±1% or ±0.05) → list (hallucination check)
  function aiUnknownNumbers(parsed, facts) {
    const known = (JSON.stringify(facts).match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    const text = [parsed.summary, ...parsed.reasons, ...parsed.check_next].join(' ');
    const seen = new Set();
    return (text.match(/[-+−]?\d+(?:[.,]\d+)?/g) || []).filter(tok => {
      const v = Math.abs(Number(tok.replace('−', '-').replace(',', '.')));
      if (!Number.isFinite(v) || v <= 3 || seen.has(tok)) return false;      // small counts (1–3) are fine
      seen.add(tok);
      return !known.some(k => Math.abs(Math.abs(k) - v) <= Math.max(0.051, Math.abs(k) * 0.01));
    });
  }

  // ─── Button logic ────────────────────────────────────────────────────────────

  async function onSeasonalityClick(btn, target) {
    if (updateGate.blocked) {
      rmNotice.show({ kind: 'error', title: updateGate.reason === 'offline' ? 'Update check needed' : 'Update required',
        message: updateGate.reason === 'offline'
          ? `The script could not check for updates for more than ${UPDATE_OFFLINE_GRACE_DAYS} days (GitHub not reachable). ` +
            'Check your connection, then use "Check for updates now" in the script menu or reload the page.'
          : `This version (${installedVersion()}) is below the minimum ${updateGate.min}. ` +
            'Click "Update now" in the red banner at the top, install the update, then reload the page.' +
            (updateGate.message ? `\n\n${updateGate.message}` : '') });
      return;
    }
    setLoading(btn, true);
    const progress = createProgress(btn);

    try {
      const { activeOD, filters, baseKey, cacheKey } = buildCacheKey();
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
          WHERE -- to solve a bug where sometimes the PROS data comes as zeros
              (CASE WHEN a.[Final Alpha Seasonal] = 0 THEN a.[Alpha] ELSE a.[Final Alpha Seasonal] END) > 0
              AND
              (CASE WHEN a.[Final Lambda Seasonal] = 0 THEN a.[Lambda] ELSE a.[Final Lambda Seasonal] END) > 0
      `;

      // Shared WHERE: the demand-curve query uses exactly the same filters
      let where = ` a.[Passenger Type] = 'I' AND a.[Compartment] = 'Y'`;

      const markets = filters["POS"].split(",").map(s => s.trim()).filter(Boolean);
      if (markets.length > 0) {
        where += ` AND ( ${markets.map(m => `a.POS = '${m.replace(/'/g, "''")}'`).join(" OR ")} )`;
      }

      // Day of week first, so the automatic Path choice below sees every other filter
      if ("DOW" in filters) {
        const dayOfWeekMap = {Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6};
        const days = filters["DOW"].split(",").map(s => s.trim()).filter(Boolean)
          .map(day => dayOfWeekMap[day] !== undefined ? dayOfWeekMap[day] : null).filter(day => day !== null);
        if (days.length > 0) {
          where += ` AND ( ${days.map(d => `a.[Day of Week] = ${d}`).join(" OR ")} )`;
        }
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
            // Same filters as the main query (POS, passenger type, compartment, day of week)
            `SELECT a.[Path] AS [Path], COUNT(*) AS n FROM CSV(?, {headers:true}) AS a WHERE ${where} GROUP BY a.[Path] ORDER BY n DESC LIMIT 1`,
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

      sql += " AND " + where;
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
          WHERE ${where}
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
        max_dcp: 16,
        damp_factor: "auto",
        bypass_dampener: false,
        ...(engineHasStlSettings() ? stlSettings() : {}),   // seasonal_deg / stl_extend / seasonal_method (yearly stages)
        lambda_col: "Final Lambda Seasonal",              
        influenced_lambda_col: "Final Lambda Influenced"  
      };

      const jobOpts = (name) => ({
        onProgress: (p) => progress.status(name, `${p.done}/${p.total} series`)
      });

      progress.status('alpha', 'starting');
      progress.status('lambda', 'starting');

      const alphaJob = runLocalJob({ ...commonPayload, ...ENGINE_VALUE_COLS.alpha }, jobOpts('alpha'));
      const lambdaJob = runLocalJob({ ...commonPayload, ...ENGINE_VALUE_COLS.lambda }, jobOpts('lambda'));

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

      // engineInput: the same rows and settings, so the modal can run the engine again on a subset
      // (Highlight weekday → that weekday's own trend). Stored with the cached result.
      const { rows: _rows, ...enginePayload } = commonPayload;
      const engineInput = { rows: rawRows, payload: enginePayload };
      const analysis = { alpha, lambda, meta, errors, demand, engineInput, cacheBase: baseKey };   // cacheBase: ⟳ Recalculate caches under it
      console.log("[RM AI] STL/YoY result:", analysis);
      unsafeWindow.proshack.lastStlYoy = analysis;

      // Only complete results are cached, so a failed type is retried on the next click
      // Results without demand data are not cached either, so the next click retries the query
      if (!Object.keys(errors).length && demand && demand.rows.length) await setCached(cacheKey, analysis);
      showStlModal(analysis, { fromCache: false });
      // Unified download → Parquet in SharePoint (background, only if today's file for this OD is not there yet)
      saveDownloadToSharePoint(csvString, origin, destination);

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
  const CACHE_VERSION = 'v16-local';   // v15: results carry engineInput (raw rows) for per-weekday runs    // bump after backend / result-format changes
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
    const baseKey = `${activeOD}_${subkey}`;
    return { activeOD, filters, baseKey, cacheKey: baseKey + stlSuffix(stlSettings()) };
  }

  const BTN_LABEL = 'ForecastIQ';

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

  // ─── Update check ───────────────────────────────────────────────────────────
  // On page load (at most every UPDATE_CHECK_EVERY_MS) the script reads engine/version.json:
  //   { "latest": "x.y.z", "min": "x.y.z", "message": "…" }      (min and message optional)
  // If that file is missing (404) or has no "latest", the @version of the published script is read instead (no min then).
  //   newer version                     → blue banner with "Update now" (× = remind in 8 h)
  //   installed < min                   → red banner, AI button disabled; only when the published version itself
  //                                       reaches min (a min above the published version is never enforced: no lockout)
  //   no successful check for UPDATE_OFFLINE_GRACE_DAYS → red banner, AI button disabled until a check succeeds
  // Network errors keep the last saved answer.
  const UPDATE_SCRIPT_URL = 'https://raw.githubusercontent.com/gmartins-tp/scripts/refs/heads/main/historical_forecaster.user.js';
  const UPDATE_VERSION_URL = 'https://raw.githubusercontent.com/gmartins-tp/scripts/refs/heads/main/engine/version.json';
  const UPDATE_CHECK_EVERY_MS = 30 * 60 * 1000;      // 30 min (page load)
  const UPDATE_CHECK_VIEWER_MS = 5 * 60 * 1000;      // 5 min (viewer opened)
  const UPDATE_SNOOZE_MS = 8 * 60 * 60 * 1000;       // × on the banner hides that version for 8 h
  const UPDATE_OFFLINE_GRACE_DAYS = 7;               // 0 = never block because GitHub cannot be reached
  const UPDATE_STATE_KEY = 'hf_update_state';        // { checkedAt, okAt, firstTryAt, remote, min, message, dismissed, dismissedAt }
  const updateGate = { blocked: false, reason: '', min: null, remote: null, message: '', okAt: null };
  // Version text → 'x.y.z' ('v1.2', ' 1.2 ' → '1.2'); '' when it has no number
  const verNorm = v => String(v ?? '').trim().replace(/^v/i, '').replace(/[^0-9.].*$/, '').replace(/\.+$/, '');
  // a > b → 1, a < b → -1, equal → 0 (dotted numbers; leading 'v', spaces and any suffix like '-local' ignored)
  function verCmp(a, b) {
    const p = v => verNorm(v).split('.').map(n => parseInt(n, 10) || 0);
    const x = p(a), y = p(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
    }
    return 0;
  }
  function installedVersion() {
    try { if (GM_info?.script?.version) return String(GM_info.script.version); } catch (e) { /* no GM_info */ }
    return UI_VERSION.replace(/-.*$/, '');
  }
  const readUpdateState = () => {
    try { const v = GM_getValue(UPDATE_STATE_KEY, null); return (typeof v === 'string' ? JSON.parse(v) : v) || {}; }
    catch (e) { return {}; }
  };
  const writeUpdateState = s => { try { GM_setValue(UPDATE_STATE_KEY, JSON.stringify(s)); } catch (e) { /* not saved */ } };
  function gmText(url) {
    return new Promise(resolve => {
      GM_xmlhttpRequest({
        method: 'GET', url: `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, timeout: 15000, anonymous: true,
        headers: { 'Cache-Control': 'no-cache' },
        onload: r => resolve({ status: r.status, text: r.responseText || '' }),
        onerror: () => resolve({ status: 0, text: '' }),
        ontimeout: () => resolve({ status: 0, text: '' }),
      });
    });
  }
  const isOk = r => r.status >= 200 && r.status < 300;
  // Fallback: @version from the header of the published script (downloads the whole file)
  async function publishedScriptVersion() {
    const r = await gmText(UPDATE_SCRIPT_URL);
    if (!isOk(r)) return { status: r.status, version: null };
    return { status: r.status, version: verNorm((r.text.match(/^\/\/\s*@version\s+(\S+)/m) || [])[1]) || null };
  }
  const fmtDay = ms => new Date(ms).toLocaleDateString('en-CA');
  function showUpdateBanner({ cur, remote, min, message, mode, since }) {   // mode: 'newer' | 'min' | 'offline'
    document.getElementById('rm-ai-update-bar')?.remove();
    const blocking = mode !== 'newer';
    const bar = document.createElement('div');
    bar.id = 'rm-ai-update-bar';
    bar.setAttribute('role', 'alert');
    bar.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:min(760px,94vw);' +
      `padding:8px 10px 8px 14px;border-radius:6px;background:${blocking ? '#b91c1c' : '#1a73e8'};color:#fff;` +
      'font:13px/1.4 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;display:flex;gap:12px;align-items:center;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.25)';
    const txt = document.createElement('span');
    txt.textContent =
      mode === 'min' ? `ForecastIQ ${cur} is no longer supported (minimum ${min}). Update to ${remote} or newer; the ForecastIQ button is disabled until then.`
      : mode === 'offline' ? `ForecastIQ could not check for updates since ${fmtDay(since)} (GitHub not reachable). ` +
                             'The ForecastIQ button is disabled until a check succeeds: check your connection, then use "Check for updates now" in the script menu or reload.'
      : `ForecastIQ ${remote} is available (you have ${cur}).`;
    if (message && mode !== 'offline') { txt.appendChild(document.createElement('br')); txt.appendChild(document.createTextNode(message)); }
    bar.appendChild(txt);
    if (mode !== 'offline') {
      const go = document.createElement('button');
      go.type = 'button';
      go.textContent = 'Update now';
      go.style.cssText = 'flex:none;padding:4px 12px;border:0;border-radius:4px;background:#fff;color:#0f172a;font-weight:600;cursor:pointer';
      go.addEventListener('click', () => {
        window.open(UPDATE_SCRIPT_URL, '_blank');          // the script manager shows its install / update page
        txt.textContent = 'After installing the update, reload this page (F5).';
      });
      bar.appendChild(go);
    }
    if (!blocking) {
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = '×';
      x.title = 'Remind me later';
      x.style.cssText = 'flex:none;padding:0 6px;border:0;background:none;color:#fff;font-size:20px;line-height:1;cursor:pointer';
      x.addEventListener('click', () => {
        writeUpdateState({ ...readUpdateState(), dismissed: remote, dismissedAt: Date.now() });
        bar.remove();
      });
      bar.appendChild(x);
    }
    (document.body || document.documentElement).appendChild(bar);
  }
  // force: ignore the 30-min throttle and the snooze (menu command); returns a short status text
  async function checkForUpdate(force = false, maxAgeMs = UPDATE_CHECK_EVERY_MS) {
    const cur = installedVersion();
    const now = Date.now();
    let s = readUpdateState();
    // A time in the future (clock moved back) counts as "never"
    const past = v => (Number.isFinite(v) && v <= now ? v : null);
    s = { ...s, checkedAt: past(s.checkedAt), okAt: past(s.okAt), dismissedAt: past(s.dismissedAt), firstTryAt: past(s.firstTryAt) ?? now };
    if (force || !s.checkedAt || now - s.checkedAt > maxAgeMs) {
      const next = { ...s, checkedAt: now };
      let ok = false, reached = false;
      const vj = await gmText(UPDATE_VERSION_URL);
      reached = vj.status > 0;
      let latest = null, fromJson = false;
      if (isOk(vj)) {
        try {
          const j = JSON.parse(vj.text);
          latest = verNorm(j.latest) || null;
          next.min = verNorm(j.min) || null;
          next.message = j.message ? String(j.message) : '';
          fromJson = true;
        } catch (e) { console.warn('[RM AI] version.json is not valid JSON; the previous answer is kept'); }
      } else if (vj.status === 404) { next.min = null; next.message = ''; }          // no file → no minimum
      if (fromJson || vj.status === 404) {
        if (!latest) {                                                               // no "latest" → read the script header
          const sv = await publishedScriptVersion();
          reached = reached || sv.status > 0;
          latest = sv.version;
        }
        if (latest) { next.remote = latest; ok = true; }
      }
      if (ok) next.okAt = now;
      console.info(`[RM AI] update check: installed ${cur}, published ${latest || '?'} ` +
        `(from ${fromJson && verNorm(JSON.parse(vj.text || '{}').latest) ? 'engine/version.json "latest"' : 'script header'}; HTTP ${vj.status})`);
      if (!reached) next.checkedAt = s.checkedAt || 0;                                // offline: retry on the next load
      writeUpdateState(next);
      s = next;
    }
    // ── decide ──
    const minApplies = !!(s.min && verCmp(cur, s.min) < 0);
    const canReachMin = !!(s.min && s.remote && verCmp(s.remote, s.min) >= 0);
    if (minApplies && !canReachMin) {
      console.warn(`[RM AI] version.json min ${s.min} is above the published version ${s.remote || '?'}: not enforced (publish the script first).`);
    }
    const graceMs = UPDATE_OFFLINE_GRACE_DAYS * 86400000;
    const since = s.okAt || s.firstTryAt;                                            // last successful check, else first attempt
    const offline = graceMs > 0 && now - since > graceMs;
    Object.assign(updateGate, { remote: s.remote || null, min: s.min || null, message: s.message || '', okAt: s.okAt || null });
    updateGate.blocked = (minApplies && canReachMin) || offline;
    updateGate.reason = minApplies && canReachMin ? 'min' : offline ? 'offline' : '';
    if (updateGate.reason === 'min') {
      showUpdateBanner({ cur, remote: s.remote, min: s.min, message: s.message, mode: 'min' });
      return `Version ${cur} is below the minimum ${s.min}.`;
    }
    if (updateGate.reason === 'offline') {
      showUpdateBanner({ cur, mode: 'offline', since });
      return `No successful update check since ${fmtDay(since)}.`;
    }
    document.getElementById('rm-ai-update-bar')?.remove();
    if (s.remote && verCmp(s.remote, cur) > 0) {
      const snoozed = !force && s.dismissed === s.remote && s.dismissedAt && now - s.dismissedAt < UPDATE_SNOOZE_MS;
      if (!snoozed) showUpdateBanner({ cur, remote: s.remote, message: s.message, mode: 'newer' });
      return `Version ${s.remote} is available (you have ${cur}).`;
    }
    return s.remote ? `Up to date (${cur}).` : `Could not read the published version (you have ${cur}).`;
  }
  try {
    GM_registerMenuCommand('Check for updates now', async () => {
      const msg = await checkForUpdate(true);
      spToast(msg, updateGate.blocked ? 'error' : 'info', 8000);
    });
  } catch { /* menu not available */ }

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
    function show({ title = 'ForecastIQ', message = '', kind = 'info',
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
    disposeActiveModal?.();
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
    checkForUpdate().catch(e => console.warn('[RM AI] update check failed', e));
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

