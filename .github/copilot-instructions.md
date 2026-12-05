# Copilot project instructions — ENCRYPTOS QUANT v5

These instructions apply to all changes in this repository. Preserve existing behavior unless a task explicitly asks to change it.

## 1. Runtime and hosting constraints

- The site is hosted as a static GitHub Pages site at `https://odougstz-web.github.io/encryptos-quant-v5/`.
- No build step: do not introduce React, TypeScript, Vite, Webpack, npm build steps, or other compilation requirements. Use HTML5, Tailwind CSS CDN, and native browser JavaScript ES modules.
- Prioritize Safari on iPhone: keep layouts responsive, respect safe areas, use vertical cards without horizontal scrolling on small screens, and avoid blocking the main thread with heavy synchronous processing.
- Never use `alert()`, `confirm()`, or `prompt()`. Use the existing visual toast mechanism (`showToast`).
- Keep clipboard operations compatible with iOS, including the existing fallback behavior.
- Preserve `<meta name="eassets-terminal" content="active" />` and `window.__EASSETS_TERMINAL__ = true`.
- Do not break external ingestion hooks: `window.onEAssetsSync`, `window.processRawJson`, `postMessage` payloads `EASSETS_SYNC_PAYLOAD` and `LEGEND_LIQUIDITY_PUSH`, or the `eassets:data` event.
- Do not hardcode a selected coin in charting, searches, or market panels. Resolve the active symbol dynamically from the terminal selection or symbol-open event; use BTCUSDT only as a neutral fallback.

## 2. Required module boundaries

Make surgical changes in the module responsible for the feature; do not rewrite unrelated files.

1. `index.html`: PWA shell, four-tab layout, module diagnostics, BTC master banner, and bridge modal. Load the app through a native module script with a correct relative path.
2. `js/1-ingest-bridge.js`: eAssets parser and schema normalization, truncated JSON salvage, invalid/incomplete asset filtering, IndexedDB snapshot persistence, JSON/ZIP/GZ handling, Binance USD-M funding and `@aggTrade` TPS/CVD, userscript and CoinGlass bridge.
3. `js/2-btc-liquidity.js`: BTC regime analysis and liquidity mapping, including equal highs/lows, tactical/macro walls, micro-channel filtering (<0.35%), and spoofing warning.
4. `js/3-wyckoff-scanner.js`: Wyckoff flow judge, top-down funnel (1D/4h → 1h → 15m/5m/1m), six synchrony pillars, HFT/TPS analysis, Spring, UTAD/Long Trap, exhaustion reversals, phases 1–8, six action drawers, and rankings.
5. `js/4-risk-journal.js`: deterministic risk engine and veto, 12-point report builder, and persistent trade journal/CSV export.
6. `js/app.js`: UI orchestration, event binding, drawer/Top 10/scanner rendering, chart and order-sheet integration. Its imports should resolve to sibling modules under `js/` (for example `./1-ingest-bridge.js`).
7. `js/tv-wyckoff-chart.js`: interactive TradingView-style chart, free horizontal/vertical zoom and pan, multi-exchange liquidity aggregation, and independent liquidity/Wyckoff visibility controls.

Avoid duplicate bootstraps. The page should initialize the application exactly once. Check every module URL and relative import against the actual repository paths and GitHub Pages base path.

## 3. Quant methodology and business rules

All signals and filters should answer: who is positioned, who is vulnerable, where liquidity is located, and what observed evidence shows flow shifting?

- Evaluate BTCUSDT regime before permitting long exposure in altcoins. During BTC corrections, prioritize altcoins with positive relative strength (`exp_btc`).
- Six synchrony pillars: positive `exp_btc` on 5m and 1h; positive `oi_trend:5m`; negative `lsr_trend:5m`; above-baseline `trades_second:1m` or `trades_level:1m >= 1`; intense compression (R4/R5); and healthy RSI with non-extreme funding.
- Wyckoff action drawers: `BUY_NOW` (Spring/SOS + LPS, 15m–5m), `SELL_NOW` (UTAD/SOW + LPSY, 15m–5m), `BORDER_ALARM` (Phase B/cause, R4/R5), `HFT_IGNITION` (TPS 1m + OI + range), `EXHAUSTION_PROFIT` (short-to-long or long-to-short climax), and `FORBIDDEN_NOISE` (micro-channel, absent flow, or truncated data).
- Risk controls are vetoes, not suggestions: default risk 0.5% per trade, daily drawdown breaker 1.5%, maximum three trades per shift, 60-minute cooldown after two consecutive losses, effective leverage cap 3x, and no operation without a `STOP_MARKET` invalidation stop. Preserve these defaults unless explicitly instructed otherwise.
- Position sizing must account for fees and slippage: `Q = (C × R%) / (|entry - stop| + entry × (fee + slippage))`.
- The 12-point report must distinguish observed data, interpretation, hypothesis, required confirmation, and uncertainty. Never invent an entry or imply a signal is confirmed when the source data is missing or incomplete.

## 4. Editing and validation checklist

Before editing:
- Inspect the target files and their actual paths; do not infer module locations from a pasted snippet.
- Check the current page bootstrap and avoid loading both the legacy monolith and the modular app.
- Preserve the v5 normalized asset schema; attach new calculated fields to normalized assets without removing existing properties.

After editing:
- Check braces, parentheses, brackets, template literals, and module import paths.
- Ensure feature code is not duplicated and bootstrapping runs once.
- Validate that missing optional DOM elements do not crash the app, and that dynamic symbols remain selected correctly.
- Where execution/testing tools are unavailable, clearly state which checks were performed and which still require browser verification.

## 5. Ready-to-use task prompts

Use the following as focused prompts when requesting a feature. Inspect the existing implementation first and make only the necessary changes.

### Connect the interactive chart to every terminal asset

> Integrate `js/tv-wyckoff-chart.js` with the selected asset in the Encryptos Quant v5 terminal. Resolve the symbol dynamically from the analysis picker and `[data-open-symbol]` flow, use BTCUSDT only as fallback, and update the chart when the active symbol changes. Preserve the v5 schema and ingestion hooks, use native ES modules, and keep the chart usable on Safari iPhone. Verify relative paths and avoid duplicate bootstraps.

### Link the live chart wall to eAssets Top 4 / Top 10

> Connect the live chart wall to the current Top 4 or Top 10 assets from the eAssets snapshot rather than a hardcoded symbol list. Refresh it when a new snapshot or ranking arrives, preserve manual symbols only if that is existing intended behavior, clean up/reuse WebSocket subscriptions, and keep resource use reasonable on iPhone. Do not disturb the terminal's existing Binance feeds or ingestion events.

### Refine Wyckoff chart annotations

> Improve the chart annotations for Spring, UTAD, sweep wicks, and the Wyckoff cause box using the existing evaluator output and observed candle data. Clearly distinguish confirmed observations from hypotheses; do not manufacture patterns when history is insufficient. Keep Liquidity and Wyckoff visibility independently toggleable and preserve mobile zoom/pan behavior.

### Improve multi-exchange liquidity aggregation

> Audit and improve the liquidity aggregator for Binance Futures, Binance Spot, Bybit Linear, and OKX Swap, including distant large orders up to the configured range. Normalize symbols and units, handle unavailable exchanges and rate limits without breaking other sources, and label source, timestamp, and uncertainty. Keep aggregation asynchronous and avoid treating displayed resting orders as guaranteed liquidity.

### Anti-bug audit when something disappears

> Audit why the requested UI or data stopped appearing. Trace the full path from `index.html` bootstrap through imports, ingestion event, state update, and render function. Check browser-console errors, DOM IDs, module paths/casing, duplicate event listeners, and stale symbol state. Make the smallest safe fix, preserve the static/no-build architecture and bridge hooks, then report the root cause and the checks performed.
