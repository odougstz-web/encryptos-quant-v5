<!DOCTYPE html>
<html lang="pt-BR" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="theme-color" content="#090c10" />
  <title>Encryptos Chart Pro — Ignição de Fluxo &amp; Surf de Liquidez</title>

  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet" />

  <!-- Motor Isolado de Backtest (edite apenas js/backtest-engine.js no iPhone para ajustar regras/alvos!) -->
  <script src="./js/backtest-engine.js"></script>

  <script src="https://cdn.tailwindcss.com"></script>
  <script>
    tailwind.config = {
      darkMode: 'class',
      theme: {
        extend: {
          fontFamily: {
            sans: ['Inter', 'system-ui', 'sans-serif'],
            mono: ['JetBrains Mono', 'monospace']
          }
        }
      }
    };
  </script>
  <style>
    :root {
      --bg-canvas: #090c10;
      --bg-surface: #11161d;
      --bg-elevated: #171e28;
      --border-subtle: #202938;
      --text-primary: #edf2f7;
      --text-muted: #7c8b9e;
      --accent-bull: #00d992;
      --accent-bear: #ff4d6d;
      --accent-gold: #f5b700;
      --accent-cyan: #38bdf8;
      --accent-ai: #c084fc;
    }
    html, body {
      background-color: var(--bg-canvas);
      color: var(--text-primary);
      margin: 0;
      padding: 0;
    }
    .clean-scroll::-webkit-scrollbar { height: 4px; width: 4px; }
    .clean-scroll::-webkit-scrollbar-track { background: transparent; }
    .clean-scroll::-webkit-scrollbar-thumb { background: #243042; border-radius: 99px; }
  </style>
</head>
<body class="font-sans antialiased h-[100dvh] w-screen overflow-hidden flex flex-col select-none">

  <!-- TOAST DE NOTIFICAÇÕES -->
  <div id="toast-wrap" class="fixed top-14 right-3 z-50 flex flex-col gap-2 pointer-events-none max-w-xs"></div>

  <!-- MODAL PARA COLAR JSON OU TIMELINE DO EASSETS -->
  <div id="eassets-paste-modal" class="hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-3">
    <div class="w-full max-w-lg bg-[#11161d] border border-[#202938] rounded-2xl p-4 space-y-3 shadow-2xl">
      <div class="flex items-center justify-between">
        <span class="font-mono text-xs font-semibold text-[#38bdf8]">Colar JSON ou Timeline 1m do eAssets</span>
        <button id="btn-close-eassets-modal" type="button" class="w-7 h-7 rounded-lg bg-[#171e28] hover:bg-[#202938] text-[#7c8b9e] hover:text-white text-xs">✕</button>
      </div>
      <textarea id="eassets-paste-input" rows="5" placeholder="Cole aqui o JSON do eAssets (rows/full) OU o JSON/texto copiado do Timeline 1m..."
        class="w-full rounded-xl bg-[#090c10] border border-[#202938] focus:border-[#00d992] p-3 text-xs font-mono text-white outline-none select-text"></textarea>
      <div class="flex items-center justify-end gap-2">
        <button id="btn-apply-eassets-json" type="button" class="px-4 py-2 rounded-xl bg-[#00d992] hover:opacity-90 text-[#090c10] font-bold text-xs transition">
          Plotar Dados &amp; Ignições
        </button>
      </div>
    </div>
  </div>

  <!-- CABEÇALHO CLEAN UX -->
  <header class="relative z-40 shrink-0 bg-[#11161d]/95 backdrop-blur-md border-b border-[#202938] px-3 py-2 space-y-2 pt-[max(0.45rem,env(safe-area-inset-top))]">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <a href="./index.html" title="Voltar ao Terminal" class="shrink-0 px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] text-[11px] font-medium text-[#7c8b9e] hover:text-white transition">
          ←
        </a>

        <form id="sym-form" class="flex items-center bg-[#090c10] border border-[#202938] focus-within:border-[#38bdf8] rounded-xl p-0.5 transition">
          <input id="sym-input" type="text" value="BTCUSDT" autocomplete="off" spellcheck="false"
            class="w-24 sm:w-28 px-2 py-1 bg-transparent text-xs font-mono font-bold text-white uppercase outline-none select-text" />
          <button type="submit" class="px-2.5 py-1 rounded-lg bg-[#171e28] hover:bg-[#00d992] hover:text-[#090c10] text-[#edf2f7] font-semibold text-[11px] transition">Ir</button>
        </form>

        <div class="hidden sm:flex items-baseline gap-2 font-mono pl-1">
          <strong id="hdr-price" class="text-sm text-white font-bold tracking-tight">$--</strong>
          <span id="hdr-chg" class="text-[11px] font-semibold text-[#7c8b9e]">--%</span>
        </div>

        <span id="hdr-btc-badge" class="hidden px-2 py-0.5 rounded-lg bg-[#00d992]/15 text-[#00d992] border border-[#00d992]/30 font-mono text-[10px] font-semibold truncate">
          Forte vs BTC
        </span>
        <span id="hdr-cg-badge" class="hidden shrink-0 px-2 py-0.5 rounded-lg bg-[#f5b700]/15 text-[#f5b700] border border-[#f5b700]/30 font-mono text-[10px] font-semibold">
          CoinGlass
        </span>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <button id="btn-open-eassets-paste" type="button" class="px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] font-mono text-[11px] font-semibold text-[#38bdf8] transition">
          eAssets <span id="eassets-count-badge" class="text-[#7c8b9e]">(0)</span>
        </button>
        <button id="btn-run-ai" type="button" class="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#00d992] to-[#38bdf8] hover:opacity-95 text-[#090c10] font-mono text-[11px] font-extrabold shadow-lg transition">
          🤖 Ler com IA
        </button>
        <button id="btn-toggle-ind-drawer" type="button" class="px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] font-mono text-[11px] font-semibold text-[#edf2f7] transition">
          Indicadores ▾
        </button>
        <button id="btn-refresh" type="button" title="Atualizar" class="w-8 h-8 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] text-xs text-[#7c8b9e] hover:text-white transition">
          ↻
        </button>
        <button id="btn-toggle-sidebar" type="button" class="lg:hidden px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] text-[11px] font-semibold text-[#f5b700] transition">
          Painel
        </button>
      </div>
    </div>

    <!-- Linha 2: Timeframes + Camadas + Zoom -->
    <div class="flex items-center justify-between gap-2 overflow-x-auto pb-0.5 clean-scroll">
      <div id="tf-bar" class="flex items-center gap-0.5 bg-[#090c10] p-0.5 rounded-xl border border-[#202938] font-mono text-[11px] shrink-0">
        <button type="button" data-tf="1m" class="px-2.5 py-1 rounded-lg font-medium text-[#7c8b9e] hover:text-white transition">1m</button>
        <button type="button" data-tf="5m" class="px-2.5 py-1 rounded-lg font-medium text-[#7c8b9e] hover:text-white transition">5m</button>
        <button type="button" data-tf="15m" class="px-2.5 py-1 rounded-lg font-bold bg-[#171e28] text-[#00d992] shadow-sm transition">15m</button>
        <button type="button" data-tf="1h" class="px-2.5 py-1 rounded-lg font-medium text-[#7c8b9e] hover:text-white transition">1H</button>
        <button type="button" data-tf="4h" class="px-2.5 py-1 rounded-lg font-medium text-[#7c8b9e] hover:text-white transition">4H</button>
        <button type="button" data-tf="1d" class="px-2.5 py-1 rounded-lg font-medium text-[#7c8b9e] hover:text-white transition">1D</button>
      </div>

      <div class="flex items-center gap-1.5 shrink-0 text-[11px] font-mono font-medium">
        <button id="btn-ind-ai" type="button" class="px-2.5 py-1 rounded-xl border bg-[#090c10] text-[#7c8b9e] border-[#202938] transition">
          🤖 IA: OFF
        </button>
        <button id="btn-ind-flip" type="button" title="Plota o Gatilho de Ignição no Início (OI↑ + LSR↓ + TPS/TrdLvl↑ + EXP & EXP_BTC > 0)" class="px-2.5 py-1 rounded-xl border bg-[#00d992]/15 text-[#00d992] border-[#00d992]/45 font-bold transition">
          🚀 Ignição
        </button>
        <button id="btn-ind-wyckoff" type="button" class="px-2.5 py-1 rounded-xl border bg-[#090c10] text-[#7c8b9e] border-[#202938] transition">
          Wyckoff
        </button>
        <button id="btn-ind-liq" type="button" class="px-2.5 py-1 rounded-xl border bg-[#f5b700]/15 text-[#f5b700] border-[#f5b700]/40 font-bold transition">
          Heatmap
        </button>
        <button id="btn-ind-ema" type="button" class="px-2.5 py-1 rounded-xl border bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/40 font-bold transition">
          EMAs
        </button>
        <button id="btn-ind-flow" type="button" class="px-2.5 py-1 rounded-xl border bg-[#818cf8]/15 text-[#818cf8] border-[#818cf8]/40 font-bold transition">
          OI/LSR
        </button>

        <div class="w-px h-4 bg-[#202938] mx-0.5"></div>

        <button id="btn-auto-snap" type="button" title="Travar escala automática grudada nos candles" class="px-2.5 py-1 rounded-xl border bg-[#00d992]/15 text-[#00d992] border-[#00d992]/40 font-semibold transition">
          📌 Auto
        </button>

        <select id="sel-min-wall" class="px-2 py-1 rounded-xl bg-[#090c10] border border-[#202938] text-[11px] font-mono text-[#f5b700] outline-none">
          <option value="0">Todas</option>
          <option value="50000">&gt; $50K</option>
          <option value="250000">&gt; $250K</option>
          <option value="1000000">&gt; $1M</option>
        </select>

        <div class="flex items-center gap-0.5 bg-[#090c10] p-0.5 rounded-xl border border-[#202938]">
          <button id="btn-zoom-in" type="button" title="Zoom +" class="px-2 py-0.5 rounded-lg hover:bg-[#171e28] text-white font-bold text-xs">+</button>
          <button id="btn-zoom-out" type="button" title="Zoom -" class="px-2 py-0.5 rounded-lg hover:bg-[#171e28] text-white font-bold text-xs">−</button>
          <button id="btn-zoom-reset" type="button" title="Resetar Escala" class="px-2 py-0.5 rounded-lg hover:bg-[#171e28] text-[#38bdf8] font-bold text-xs">⤢</button>
        </div>
      </div>
    </div>

    <!-- Gaveta Retrátil dos 11 Indicadores eAssets -->
    <div id="eassets-drawer" class="hidden pt-2 border-t border-[#202938] flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
        <span class="text-[#7c8b9e] mr-1">Exibição:</span>
        <button id="btn-toggle-subpanes" type="button" class="px-2 py-1 rounded-lg border bg-[#00d992]/15 text-[#00d992] border-[#00d992]/40 font-semibold transition">
          Abaixo: ON
        </button>
        <button id="btn-toggle-glue" type="button" title="Grudar sinais HFT diretamente nos candles" class="px-2 py-1 rounded-lg border bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/40 font-semibold transition">
          Grudar Candles: ON
        </button>
        <button id="btn-toggle-hud" type="button" class="px-2 py-1 rounded-lg border bg-[#090c10] text-[#7c8b9e] border-[#202938] transition">
          HUD: OFF
        </button>
      </div>
      <div id="eassets-toggles-bar" class="flex flex-wrap items-center gap-1 font-mono text-[10px] font-medium"></div>
    </div>
  </header>

  <!-- CORPO PRINCIPAL -->
  <div class="flex-1 min-h-0 flex relative overflow-hidden">
    <main class="flex-1 min-w-0 flex flex-col bg-[#090c10] overflow-hidden">
      <!-- Container do Gráfico (absolute inset-0 garante altura exata no iOS Safari) -->
      <div class="relative flex-1 min-h-[220px] w-full overflow-hidden">
        <div id="tv-ohlc-legend" class="pointer-events-none absolute top-2.5 left-3 z-20 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono bg-[#11161d]/80 backdrop-blur-md px-2.5 py-1 rounded-xl border border-[#202938]/80 max-w-[90%]">
          <span id="leg-sym" class="font-bold text-white">BTCUSDT • 15M</span>
          <span id="leg-ohlc" class="text-[#7c8b9e]">O:-- H:-- L:-- C:--</span>
          <span id="leg-ema" class="text-[10px] hidden sm:inline">
            <span class="text-[#38bdf8]">EMA9</span> · <span class="text-[#c084fc]">EMA21</span>
          </span>
        </div>

        <div id="eassets-chart-hud" class="hidden pointer-events-none absolute top-11 left-3 z-20 flex flex-col gap-1 max-w-[90%] sm:max-w-[520px] font-mono text-[10px]"></div>

        <div id="chart-loading-pill" class="hidden pointer-events-none absolute bottom-3 left-3 z-20 px-3 py-1 rounded-xl bg-[#11161d]/90 border border-[#38bdf8]/40 font-mono text-[11px] text-[#38bdf8]">
          Carregando candles e liquidez...
        </div>

        <div id="ai-verdict-pill" class="hidden pointer-events-none absolute bottom-3 right-20 z-20 px-2.5 py-1 rounded-xl bg-[#11161d]/90 backdrop-blur-md border border-[#202938] font-mono text-[10px] text-[#edf2f7] shadow-lg max-w-[74%] truncate">
          IA: Pronta
        </div>

        <div id="tv-chart-mount" class="absolute inset-0 w-full h-full"></div>
        <canvas id="heatmap-overlay-canvas" class="pointer-events-none absolute inset-0 z-10 w-full h-full"></canvas>
      </div>

      <!-- SUB-PAINÉIS INDEPENDENTES SINCRONIZADOS -->
      <div id="eassets-subpanes-wrap" class="hidden shrink-0 max-h-[34vh] overflow-y-auto clean-scroll bg-[#090c10] border-t border-[#202938] divide-y divide-[#202938]"></div>

      <!-- PAINEL FLUXO OI × LSR × VOLUME -->
      <div id="flow-panel-wrap" class="shrink-0 h-[108px] bg-[#11161d] border-t border-[#202938] px-3 py-1.5 flex flex-col gap-1">
        <div class="flex items-center justify-between gap-2 font-mono text-[10px]">
          <span id="flow-diagnosis" class="font-semibold text-[#edf2f7] truncate">Carregando OI &amp; LSR...</span>
          <div class="flex items-center gap-3 shrink-0 text-[#7c8b9e]">
            <span><strong class="text-[#00d992]">━</strong> OI</span>
            <span><strong class="text-[#ff4d6d]">━</strong> LSR</span>
            <span><strong class="text-[#38bdf8]">▮</strong> Vol</span>
          </div>
        </div>
        <div class="flex-1 min-h-0 w-full rounded-xl bg-[#090c10] border border-[#202938]/70 overflow-hidden relative">
          <canvas id="flow-canvas" class="block w-full h-full"></canvas>
        </div>
      </div>
    </main>

    <!-- PAINEL LATERAL DIREITO -->
    <aside id="right-sidebar" class="hidden lg:flex flex-col w-[305px] xl:w-[325px] shrink-0 bg-[#11161d] border-l border-[#202938] overflow-hidden z-30 fixed lg:static inset-y-0 right-0 shadow-2xl lg:shadow-none">
      <div class="flex items-center justify-between px-3 py-2.5 border-b border-[#202938]">
        <div class="flex items-center gap-1 font-mono text-[11px] font-semibold">
          <button type="button" data-side-tab="ai" class="side-tab-btn px-2.5 py-1 rounded-lg bg-[#00d992]/15 text-[#00d992]">🚀 IA</button>
          <button type="button" data-side-tab="walls" class="side-tab-btn px-2.5 py-1 rounded-lg text-[#7c8b9e] hover:text-white">Heatmap</button>
          <button type="button" data-side-tab="signals" class="side-tab-btn px-2.5 py-1 rounded-lg text-[#7c8b9e] hover:text-white">Ignições</button>
          <button type="button" data-side-tab="watchlist" class="side-tab-btn px-2.5 py-1 rounded-lg text-[#7c8b9e] hover:text-white">Lista</button>
        </div>
        <button id="btn-close-sidebar" type="button" class="lg:hidden w-7 h-7 rounded-lg bg-[#171e28] text-[#7c8b9e] text-xs font-bold">✕</button>
      </div>

      <div id="side-panel-ai" class="flex-1 overflow-y-auto clean-scroll p-3 space-y-3 font-mono text-[11px]"></div>
      <div id="side-panel-walls" class="hidden flex-1 overflow-y-auto clean-scroll p-3 space-y-3 font-mono text-[11px]"></div>
      <div id="side-panel-signals" class="hidden flex-1 overflow-y-auto clean-scroll p-3 space-y-2.5 font-mono text-[11px]"></div>
      <div id="side-panel-watchlist" class="hidden flex-1 overflow-y-auto clean-scroll p-3 space-y-2 font-mono text-[11px]"></div>
    </aside>
  </div>

  <!-- MOTOR ÚNICO AUDITADO (ZERO DUPLICATAS / SAFARI iOS READY) -->
  <script>
  (function () {
    'use strict';

    const DEFAULT_WL = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'UAIUSDT', 'CKBUSDT', 'STRKUSDT', 'FIGHTUSDT', 'DOGEUSDT'];

    const EASSETS_METRICS = [
      { key: 'ema_trend', label: 'EMA Trend', color: 'text-cyan-300 border-cyan-500/50 bg-cyan-500/15' },
      { key: 'rsi', label: 'RSI', color: 'text-violet-300 border-violet-500/50 bg-violet-500/15' },
      { key: 'trades_second', label: 'TPS', color: 'text-sky-300 border-sky-500/50 bg-sky-500/15' },
      { key: 'trades_minute', label: 'Trd/Min', color: 'text-blue-300 border-blue-500/50 bg-blue-500/15' },
      { key: 'trades_level', label: 'Trd Lvl', color: 'text-amber-300 border-amber-500/50 bg-amber-500/15' },
      { key: 'exp', label: 'EXP USD', color: 'text-emerald-300 border-emerald-500/50 bg-emerald-500/15' },
      { key: 'exp_btc', label: 'EXP BTC', color: 'text-teal-300 border-teal-500/50 bg-teal-500/15' },
      { key: 'range_level', label: 'Range R4/R5', color: 'text-orange-300 border-orange-500/50 bg-orange-500/15' },
      { key: 'lsr', label: 'LSR', color: 'text-rose-300 border-rose-500/50 bg-rose-500/15' },
      { key: 'oi', label: 'OI Trend', color: 'text-lime-300 border-lime-500/50 bg-lime-500/15' },
      { key: 'daily', label: '1D Var/Trd', color: 'text-fuchsia-300 border-fuchsia-500/50 bg-fuchsia-500/15' }
    ];

    function normSym(raw) {
      let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
      return s || 'BTCUSDT';
    }

    function fmtPrice(p) {
      if (!Number.isFinite(p) || p <= 0) return '--';
      if (p >= 10000) return p.toFixed(1);
      if (p >= 100) return p.toFixed(2);
      if (p >= 1) return p.toFixed(3);
      if (p >= 0.01) return p.toFixed(5);
      return p.toFixed(6);
    }

    function fmtUsd(v) {
      if (!Number.isFinite(v)) return '--';
      const abs = Math.abs(v);
      const sign = v < 0 ? '-' : '';
      if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(2) + 'B';
      if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(2) + 'M';
      if (abs >= 1e3) return sign + '$' + (abs / 1e3).toFixed(0) + 'K';
      return sign + '$' + abs.toFixed(0);
    }

    function fmtNum(v, dec = 2, signed = false) {
      if (v === null || v === undefined || !Number.isFinite(v)) return '--';
      return `${signed && v > 0 ? '+' : ''}${v.toFixed(dec)}`;
    }

    function loadEassetsToggles() {
      const defaults = {};
      const initialOn = new Set(['trades_second', 'exp_btc', 'lsr', 'oi']);
      EASSETS_METRICS.forEach((m) => { defaults[m.key] = initialOn.has(m.key); });
      try {
        const saved = JSON.parse(localStorage.getItem('eq_tv_eassets_toggles_v3') || 'null');
        if (saved && typeof saved === 'object') return { ...defaults, ...saved };
      } catch (_) {}
      return defaults;
    }

    function loadWatchlist() {
      try {
        const saved = JSON.parse(localStorage.getItem('eq_tv_watchlist') || 'null');
        if (Array.isArray(saved) && saved.length) return saved;
      } catch (_) {}
      return [...DEFAULT_WL];
    }

    function loadSavedDnaSpecs() {
      try {
        const saved = JSON.parse(localStorage.getItem('eq_tv_saved_dna_v1') || 'null');
        if (Array.isArray(saved)) return saved;
      } catch (_) {}
      return [];
    }

    function getInitialSymbol() {
      try {
        const q = new URLSearchParams(window.location.search).get('symbol');
        if (q) return normSym(q);
      } catch (_) {}
      try {
        const last = localStorage.getItem('eq_tv_last_sym');
        if (last) return normSym(last);
      } catch (_) {}
      return 'BTCUSDT';
    }

    const STATE = {
      symbol: getInitialSymbol(),
      tf: '15m',
      candleLimit: 500,
      autoReRunAi: false,
      minWallUsd: 0,
      showAi: false,
      aiAnalyzed: false,
      aiMode: 'IGNITION_LONG',
      showFlip1m: true,
      showWyckoff: false,
      showLiquidity: true,
      showEma: true,
      showFlow: true,
      showSubPanes: true,
      glueToCandles: true,
      autoSnap: true,
      showHud: false,

      chart: null,
      candleSeries: null,
      volumeSeries: null,
      ema9Series: null,
      ema21Series: null,
      liqLines: [],
      wyckoffLines: [],
      aiLines: [],
      heatmapRaf: 0,

      candles: [],
      btcCandles: [],
      walls: [],
      cgPack: null,
      fundingRate: null,
      eassetsMap: {},
      eassetsMeta: null,
      timelineMap: {},
      flipMarkers: [],
      eassetsToggles: loadEassetsToggles(),
      subCharts: new Map(),
      computedSeries: {},
      isSyncingRange: false,
      markers: [],
      aiSignals: [],
      aiStrategies: [],
      aiSelectedStratId: null,
      aiCurrent: null,
      aiStats: null,
      aiRefinementReport: null,
      savedDnaSpecs: loadSavedDnaSpecs(),
      wyckoffBox: { high: 0, low: 0 },
      eqhEql: { eqHigh: null, eqLow: null, eqHighTouches: 0, eqLowTouches: 0 },
      oiSeries: [],
      lsrSeries: [],
      oiPoints: [],
      lsrPoints: [],
      btcHigherLow: false,
      watchlist: loadWatchlist(),
      ws: null
    };

    /* ---------------------------------------------------------------------
     * A. UTILITÁRIOS DE UI E REDE
     * --------------------------------------------------------------------- */
    function showToast(msg, tone = 'info') {
      const wrap = document.getElementById('toast-wrap');
      if (!wrap) return;
      const cls = tone === 'ok'
        ? 'bg-[#0b1f18]/95 border-[#00d992]/50 text-[#00d992]'
        : tone === 'err'
          ? 'bg-[#260f16]/95 border-[#ff4d6d]/50 text-[#ff4d6d]'
          : 'bg-[#11161d]/95 border-[#38bdf8]/40 text-[#edf2f7]';
      const el = document.createElement('div');
      el.className = `pointer-events-auto px-3 py-2 rounded-xl border font-mono text-[11px] shadow-xl backdrop-blur-md transition-opacity duration-300 ${cls}`;
      el.textContent = msg;
      wrap.appendChild(el);
      setTimeout(() => {
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 300);
      }, 3200);
    }

    function setLoading(visible, text = '') {
      const pill = document.getElementById('chart-loading-pill');
      if (!pill) return;
      if (text) pill.textContent = text;
      pill.classList.toggle('hidden', !visible);
    }

    async function fetchJson(url) {
      try {
        const res = await fetch(url);
        return res.ok ? await res.json() : null;
      } catch (_) {
        return null;
      }
    }

    function loadScriptTag(src) {
      return new Promise((resolve) => {
        const sc = document.createElement('script');
        sc.src = src;
        sc.async = true;
        sc.onload = () => resolve(Boolean(window.LightweightCharts));
        sc.onerror = () => resolve(false);
        document.head.appendChild(sc);
      });
    }

    async function ensureChartLib() {
      if (window.LightweightCharts) return true;
      const ok1 = await loadScriptTag('https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js');
      if (ok1) return true;
      return await loadScriptTag('https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js');
    }

    /* ---------------------------------------------------------------------
     * B. GRÁFICO TRADINGVIEW, EMAS E LEGENDA OHLC
     * --------------------------------------------------------------------- */
    function calcEma(candles, period) {
      if (!candles || !candles.length) return [];
      const k = 2 / (period + 1);
      const out = [];
      let ema = candles[0].close;
      for (let i = 0; i < candles.length; i++) {
        ema = i === 0 ? candles[i].close : candles[i].close * k + ema * (1 - k);
        out.push({ time: candles[i].time, value: Number(ema.toPrecision(7)) });
      }
      return out;
    }

    function renderEmaOverlay() {
      if (!STATE.ema9Series || !STATE.ema21Series) return;
      if (!STATE.showEma || STATE.candles.length < 5) {
        STATE.ema9Series.setData([]);
        STATE.ema21Series.setData([]);
        return;
      }
      STATE.ema9Series.setData(calcEma(STATE.candles, 9));
      STATE.ema21Series.setData(calcEma(STATE.candles, 21));
    }

    function updateOhlcLegend(bar) {
      const symEl = document.getElementById('leg-sym');
      const ohlcEl = document.getElementById('leg-ohlc');
      if (symEl) symEl.textContent = `${STATE.symbol} • ${STATE.tf.toUpperCase()}`;
      if (!ohlcEl || !bar) return;
      const bull = bar.close >= bar.open;
      const col = bull ? 'text-[#00d992]' : 'text-[#ff4d6d]';
      ohlcEl.innerHTML =
        `O:<span class="${col}">${fmtPrice(bar.open)}</span> ` +
        `H:<span class="${col}">${fmtPrice(bar.high)}</span> ` +
        `L:<span class="${col}">${fmtPrice(bar.low)}</span> ` +
        `C:<span class="${col}">${fmtPrice(bar.close)}</span>`;
    }

    function initChart() {
      const mountEl = document.getElementById('tv-chart-mount');
      if (!mountEl || !window.LightweightCharts) return;

      const rect = mountEl.parentElement.getBoundingClientRect();
      const initW = Math.max(300, mountEl.clientWidth || rect.width || window.innerWidth);
      const initH = Math.max(240, mountEl.clientHeight || rect.height || 380);

      STATE.chart = window.LightweightCharts.createChart(mountEl, {
        width: initW,
        height: initH,
        layout: {
          background: { color: '#090c10' },
          textColor: '#7c8b9e',
          fontFamily: '"JetBrains Mono", monospace',
          fontSize: 11
        },
        grid: {
          vertLines: { color: 'rgba(32, 41, 56, 0.35)' },
          horzLines: { color: 'rgba(32, 41, 56, 0.35)' }
        },
        crosshair: { mode: window.LightweightCharts.CrosshairMode.Normal },
        rightPriceScale: {
          borderColor: '#202938',
          autoScale: STATE.autoSnap,
          scaleMargins: { top: 0.12, bottom: 0.22 }
        },
        timeScale: {
          borderColor: '#202938',
          timeVisible: true,
          secondsVisible: false,
          rightOffset: 8
        },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: true
        },
        handleScale: {
          axisPressedMouseMove: { time: true, price: true },
          mouseWheel: true,
          pinch: true
        }
      });

      STATE.candleSeries = STATE.chart.addCandlestickSeries({
        upColor: '#00d992',
        downColor: '#ff4d6d',
        borderVisible: false,
        wickUpColor: '#00d992',
        wickDownColor: '#ff4d6d'
      });

      STATE.volumeSeries = STATE.chart.addHistogramSeries({
        priceFormat: { type: 'volume' },
        priceScaleId: ''
      });
      STATE.volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 }
      });

      STATE.ema9Series = STATE.chart.addLineSeries({
        color: '#38bdf8',
        lineWidth: 1.4,
        priceLineVisible: false,
        lastValueVisible: false
      });

      STATE.ema21Series = STATE.chart.addLineSeries({
        color: '#c084fc',
        lineWidth: 1.4,
        priceLineVisible: false,
        lastValueVisible: false
      });

      STATE.chart.subscribeCrosshairMove((param) => {
        if (!param || !param.time) {
          const last = STATE.candles[STATE.candles.length - 1];
          if (last) updateOhlcLegend(last);
          return;
        }
        const bar = param.seriesData.get(STATE.candleSeries);
        if (bar) updateOhlcLegend(bar);
        updateSubPanesReadoutAtTime(param.time);
        scheduleHeatmapDraw();
      });

      STATE.chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        scheduleHeatmapDraw();
        if (STATE.isSyncingRange || !range) return;
        STATE.isSyncingRange = true;
        STATE.subCharts.forEach((entry) => {
          try { entry.chart.timeScale().setVisibleLogicalRange(range); } catch (_) {}
        });
        STATE.isSyncingRange = false;
      });

      mountEl.addEventListener('wheel', scheduleHeatmapDraw, { passive: true });
      mountEl.addEventListener('pointermove', (ev) => {
        if (ev.buttons > 0) scheduleHeatmapDraw();
      }, { passive: true });

      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(() => {
          const r = mountEl.parentElement.getBoundingClientRect();
          const w = Math.floor(r.width);
          const h = Math.floor(r.height);
          if (STATE.chart && w > 0 && h > 0) {
            STATE.chart.applyOptions({ width: w, height: h });
            scheduleHeatmapDraw();
          }
        }).observe(mountEl.parentElement);
      }
    }

    /* ---------------------------------------------------------------------
     * C. LIQUIDEZ MULTI-CORRETORAS + MAPA DE CALOR HD SOBREPOSTO
     * --------------------------------------------------------------------- */
    async function fetchMultiExchangeLiquidity(sym, refPrice) {
      const base = sym.replace(/(USDT|USDC)$/, '');
      const [binPerp, binSpot, bybit, okx] = await Promise.all([
        fetchJson(`https://fapi.binance.com/fapi/v1/depth?symbol=${sym}&limit=1000`),
        fetchJson(`https://api.binance.com/api/v3/depth?symbol=${sym}&limit=5000`),
        fetchJson(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${sym}&limit=200`),
        fetchJson(`https://www.okx.com/api/v5/market/books?instId=${base}-USDT-SWAP&sz=400`)
      ]);

      const step = refPrice * 0.004;
      const buckets = new Map();
      const minP = refPrice * 0.55;
      const maxP = refPrice * 1.45;

      const ingest = (levels, side, tag) => {
        if (!Array.isArray(levels)) return;
        for (const lv of levels) {
          const p = parseFloat(lv[0]);
          const q = parseFloat(lv[1]);
          if (!Number.isFinite(p) || !Number.isFinite(q) || p < minP || p > maxP) continue;
          const usd = p * q;
          if (usd < 2500) continue;
          const key = `${side}|${Math.round(p / step)}`;
          const cur = buckets.get(key) || { wp: 0, usd: 0, side, tags: new Set() };
          cur.wp += p * usd;
          cur.usd += usd;
          cur.tags.add(tag);
          buckets.set(key, cur);
        }
      };

      if (binPerp) { ingest(binPerp.asks, 'ASK', 'PERP'); ingest(binPerp.bids, 'BID', 'PERP'); }
      if (binSpot) { ingest(binSpot.asks, 'ASK', 'SPOT'); ingest(binSpot.bids, 'BID', 'SPOT'); }
      if (bybit?.result) { ingest(bybit.result.a, 'ASK', 'PERP'); ingest(bybit.result.b, 'BID', 'PERP'); }
      if (okx?.data?.[0]) { ingest(okx.data[0].asks, 'ASK', 'PERP'); ingest(okx.data[0].bids, 'BID', 'PERP'); }

      const all = [];
      buckets.forEach((b) => {
        if (b.usd <= 0) return;
        const price = b.wp / b.usd;
        const distPct = ((price - refPrice) / refPrice) * 100;
        const mkt = b.tags.size > 1 ? 'P+S' : Array.from(b.tags)[0];
        all.push({ price, usd: b.usd, side: b.side, distPct, mkt });
      });

      const topAsks = all.filter((x) => x.side === 'ASK').sort((a, b) => b.usd - a.usd).slice(0, 14);
      const topBids = all.filter((x) => x.side === 'BID').sort((a, b) => b.usd - a.usd).slice(0, 14);
      return [...topAsks, ...topBids];
    }

    function mergeCoinGlassWalls(baseWalls, cgPack) {
      const out = [...(baseWalls || [])];
      if (!cgPack || normSym(cgPack.symbol) !== STATE.symbol || !Array.isArray(cgPack.walls)) return out;
      const ref = STATE.candles[STATE.candles.length - 1]?.close || cgPack.refPrice || 1;
      for (const w of cgPack.walls) {
        if (!w || !Number.isFinite(w.price) || !Number.isFinite(w.usd) || w.usd < 5000) continue;
        const side = w.side || (w.price >= ref ? 'ASK' : 'BID');
        const distPct = ((w.price - ref) / ref) * 100;
        const exists = out.some((x) => x.side === side && Math.abs(x.price - w.price) / w.price <= 0.003);
        if (!exists) out.push({ price: w.price, usd: w.usd, side, distPct, mkt: 'CG' });
      }
      return out;
    }

    function scheduleHeatmapDraw() {
      if (STATE.heatmapRaf) cancelAnimationFrame(STATE.heatmapRaf);
      STATE.heatmapRaf = requestAnimationFrame(drawHeatmapOverlay);
    }

    function drawHeatmapOverlay() {
      const canvas = document.getElementById('heatmap-overlay-canvas');
      const mountEl = document.getElementById('tv-chart-mount');
      if (!canvas || !mountEl) return;

      const w = mountEl.clientWidth || 320;
      const h = mountEl.clientHeight || 300;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      if (!STATE.showLiquidity || !STATE.candleSeries || !STATE.walls.length) return;

      const filtered = STATE.walls.filter((wall) => wall.usd >= STATE.minWallUsd);
      if (!filtered.length) return;

      const maxUsd = Math.max(...filtered.map((wall) => wall.usd), 1);
      const axisReserve = 66;
      const plotW = Math.max(80, w - axisReserve);
      const profileMaxW = Math.min(110, plotW * 0.24);
      const usedLabelYs = [];
      const sorted = [...filtered].sort((a, b) => a.usd - b.usd);

      for (const wall of sorted) {
        const y = STATE.candleSeries.priceToCoordinate(wall.price);
        if (y === null || y < 8 || y > h - 26) continue;

        const ratio = Math.min(1, Math.pow(wall.usd / maxUsd, 0.58));
        const isAsk = wall.side === 'ASK';
        const isMega = ratio >= 0.72;
        const bandH = Math.max(4, Math.min(16, 4 + ratio * 12));

        const grad = ctx.createLinearGradient(0, y, plotW, y);
        if (isMega) {
          grad.addColorStop(0, 'rgba(245, 183, 0, 0.04)');
          grad.addColorStop(0.55, 'rgba(245, 183, 0, 0.14)');
          grad.addColorStop(1, 'rgba(250, 204, 21, 0.34)');
        } else if (isAsk) {
          grad.addColorStop(0, 'rgba(255, 77, 109, 0.02)');
          grad.addColorStop(0.6, `rgba(255, 77, 109, ${(0.06 + ratio * 0.12).toFixed(3)})`);
          grad.addColorStop(1, `rgba(255, 77, 109, ${(0.14 + ratio * 0.20).toFixed(3)})`);
        } else {
          grad.addColorStop(0, 'rgba(0, 217, 146, 0.02)');
          grad.addColorStop(0.6, `rgba(0, 217, 146, ${(0.06 + ratio * 0.12).toFixed(3)})`);
          grad.addColorStop(1, `rgba(0, 217, 146, ${(0.14 + ratio * 0.20).toFixed(3)})`);
        }

        ctx.fillStyle = grad;
        ctx.fillRect(0, y - bandH / 2, plotW, bandH);

        const barW = Math.max(8, ratio * profileMaxW);
        const barH = Math.max(3, bandH * 0.52);
        ctx.fillStyle = isMega ? '#f5b700' : (isAsk ? '#ff4d6d' : '#00d992');
        ctx.globalAlpha = isMega ? 0.85 : 0.6;
        ctx.fillRect(plotW - barW, y - barH / 2, barW, barH);
        ctx.globalAlpha = 1;

        if ((isMega || ratio >= 0.42) && !usedLabelYs.some((uy) => Math.abs(uy - y) < 18)) {
          usedLabelYs.push(y);
          const lbl = `${fmtUsd(wall.usd)} · ${wall.mkt}`;
          ctx.font = '600 9.5px "JetBrains Mono", monospace';
          const tw = ctx.measureText(lbl).width + 10;
          const tx = Math.max(8, plotW - barW - tw - 6);

          ctx.fillStyle = 'rgba(17, 22, 29, 0.88)';
          ctx.strokeStyle = isMega ? 'rgba(245, 183, 0, 0.65)' : (isAsk ? 'rgba(255, 77, 109, 0.5)' : 'rgba(0, 217, 146, 0.5)');
          ctx.lineWidth = 1;
          ctx.fillRect(tx, y - 8, tw, 16);
          ctx.strokeRect(tx, y - 8, tw, 16);
          ctx.fillStyle = isMega ? '#fde047' : '#edf2f7';
          ctx.fillText(lbl, tx + 5, y + 3);
        }
      }
    }

    function renderLiquidityOverlay() {
      if (!STATE.candleSeries) return;
      STATE.liqLines.forEach((l) => { try { STATE.candleSeries.removePriceLine(l); } catch (_) {} });
      STATE.liqLines = [];

      const filtered = STATE.walls.filter((w) => w.usd >= STATE.minWallUsd);
      if (STATE.showLiquidity && filtered.length) {
        const topAsk = filtered.filter((w) => w.side === 'ASK').sort((a, b) => b.usd - a.usd)[0];
        const topBid = filtered.filter((w) => w.side === 'BID').sort((a, b) => b.usd - a.usd)[0];
        [topAsk, topBid].filter(Boolean).forEach((w) => {
          const line = STATE.candleSeries.createPriceLine({
            price: w.price,
            color: w.side === 'ASK' ? 'rgba(255, 77, 109, 0.65)' : 'rgba(0, 217, 146, 0.65)',
            lineWidth: 1,
            lineStyle: window.LightweightCharts.LineStyle.Dotted,
            axisLabelVisible: true,
            title: `${w.side === 'ASK' ? 'MAX ASK' : 'MAX BID'} ${fmtUsd(w.usd)}`
          });
          STATE.liqLines.push(line);
        });
      }
      scheduleHeatmapDraw();
      renderWallsSidebar(filtered);
    }

    /* ---------------------------------------------------------------------
     * D. EQH/EQL + WYCKOFF OPCIONAL + IGNIÇÃO PURA DE FLUXO NO INÍCIO
     * --------------------------------------------------------------------- */
    function detectEqhEql(candles) {
      if (!candles || candles.length < 20) return { eqHigh: null, eqLow: null, eqHighTouches: 0, eqLowTouches: 0 };
      const slice = candles.slice(-90);
      const cur = slice[slice.length - 1].close;
      const highs = [], lows = [];
      for (let i = 2; i < slice.length - 2; i++) {
        const c = slice[i];
        if (c.high >= slice[i - 1].high && c.high >= slice[i + 1].high && c.high >= slice[i - 2].high && c.high >= slice[i + 2].high) highs.push(c.high);
        if (c.low <= slice[i - 1].low && c.low <= slice[i + 1].low && c.low <= slice[i - 2].low && c.low <= slice[i + 2].low) lows.push(c.low);
      }
      let eqHigh = null, eqHighTouches = 0;
      for (const h of highs) {
        if (h < cur * 0.998) continue;
        const cl = highs.filter((x) => Math.abs(x - h) / h <= 0.0014);
        if (cl.length >= 2 && cl.length > eqHighTouches) {
          eqHighTouches = cl.length;
          eqHigh = cl.reduce((a, b) => a + b, 0) / cl.length;
        }
      }
      let eqLow = null, eqLowTouches = 0;
      for (const l of lows) {
        if (l > cur * 1.002) continue;
        const cl = lows.filter((x) => Math.abs(x - l) / l <= 0.0014);
        if (cl.length >= 2 && cl.length > eqLowTouches) {
          eqLowTouches = cl.length;
          eqLow = cl.reduce((a, b) => a + b, 0) / cl.length;
        }
      }
      return { eqHigh, eqLow, eqHighTouches, eqLowTouches };
    }

    function renderWyckoffOverlay() {
      if (!STATE.candleSeries) return;
      STATE.wyckoffLines.forEach((l) => { try { STATE.candleSeries.removePriceLine(l); } catch (_) {} });
      STATE.wyckoffLines = [];
      STATE.markers = [];

      if (STATE.candles.length >= 25) {
        STATE.eqhEql = detectEqhEql(STATE.candles);
        const boxSlice = STATE.candles.slice(-48, -3);
        STATE.wyckoffBox = {
          high: Math.max(...boxSlice.map((x) => x.high)),
          low: Math.min(...boxSlice.map((x) => x.low))
        };
      }

      if (!STATE.showWyckoff || STATE.candles.length < 25) {
        applyChartMarkers();
        renderSignalsSidebar();
        return;
      }

      const c = STATE.candles;
      const markers = [];
      for (let i = 18; i < c.length; i++) {
        const cur = c[i];
        const prev = c.slice(i - 18, i);
        const localHigh = Math.max(...prev.map((x) => x.high));
        const localLow = Math.min(...prev.map((x) => x.low));
        const avgVol = prev.reduce((acc, x) => acc + x.volume, 0) / prev.length;
        const body = Math.abs(cur.close - cur.open) || (cur.high - cur.low) * 0.1;
        const lowerWick = Math.min(cur.open, cur.close) - cur.low;
        const upperWick = cur.high - Math.max(cur.open, cur.close);

        if (cur.low < localLow && cur.close > localLow && lowerWick > body * 0.75) {
          markers.push({ time: cur.time, position: 'belowBar', color: '#10b981', shape: 'arrowUp', text: 'SPRING', price: cur.low });
        } else if (cur.high > localHigh && cur.close < localHigh && upperWick > body * 0.75) {
          markers.push({ time: cur.time, position: 'aboveBar', color: '#f43f5e', shape: 'arrowDown', text: 'UTAD', price: cur.high });
        } else if (cur.close > localHigh && cur.close > cur.open && cur.volume > avgVol * 1.6) {
          markers.push({ time: cur.time, position: 'belowBar', color: '#34d399', shape: 'arrowUp', text: 'SOS', price: cur.close });
        } else if (cur.close < localLow && cur.close < cur.open && cur.volume > avgVol * 1.6) {
          markers.push({ time: cur.time, position: 'aboveBar', color: '#fb7185', shape: 'arrowDown', text: 'SOW', price: cur.close });
        }
      }

      STATE.markers = markers.slice(-24);
      STATE.wyckoffLines.push(
        STATE.candleSeries.createPriceLine({ price: STATE.wyckoffBox.high, color: '#38bdf8', lineWidth: 1, lineStyle: window.LightweightCharts.LineStyle.Dotted, axisLabelVisible: true, title: 'Topo Caixa' }),
        STATE.candleSeries.createPriceLine({ price: STATE.wyckoffBox.low, color: '#38bdf8', lineWidth: 1, lineStyle: window.LightweightCharts.LineStyle.Dotted, axisLabelVisible: true, title: 'Fundo Caixa' })
      );
      applyChartMarkers();
      renderSignalsSidebar();
    }

    function computeTimelineFlipMarkers() {
      STATE.flipMarkers = [];
      const c = STATE.candles;
      const cs = STATE.computedSeries;
      if (!c || c.length < 15 || !cs || !cs.exp) return;

      const toValMap = (arr) => {
        const m = new Map();
        for (const p of arr || []) m.set(p.time, p.value);
        return m;
      };
      const emaMap = toValMap(cs.ema_trend?.data);
      const rsiMap = toValMap(cs.rsi?.data);
      const tpsMap = toValMap(cs.trades_second?.data);
      const trdLvlMap = toValMap(cs.trades_level?.data);
      const expMap = toValMap(cs.exp?.data);
      const expBtcMap = toValMap(cs.exp_btc?.data);
      const oiMap = toValMap(cs.oi?.data);
      const lsrMap = toValMap(cs.lsr?.data);

      const tlRows = STATE.timelineMap[STATE.symbol] || [];
      const tlByMin = new Map();
      for (const r of tlRows) {
        if (r && Number.isFinite(r.time)) tlByMin.set(Math.floor(r.time / 60) * 60, r);
      }

      const flips = [];
      let lastFlipIdx = -8;

      for (let i = 8; i < c.length; i++) {
        if (i - lastFlipIdx < 5) continue;
        const bar = c[i];
        const minKey = Math.floor(bar.time / 60) * 60;
        const tlCur = tlByMin.get(minKey);

        const emaNow = tlCur?.emaDir !== undefined ? tlCur.emaDir * 4 : (emaMap.get(bar.time) ?? 0);
        const rsiNow = tlCur?.rsi ?? rsiMap.get(bar.time) ?? 50;
        const tpsNow = tlCur?.tps ?? tpsMap.get(bar.time) ?? 0;
        const trdLvl = tlCur?.trdLvl ?? trdLvlMap.get(bar.time) ?? 0;
        const expNow = tlCur?.exp ?? expMap.get(bar.time) ?? 0;
        const expBtcNow = tlCur?.expBtc ?? expBtcMap.get(bar.time) ?? 0;

        let prevTpsSum = 0;
        let wasQuietOrNegative = false;
        let wasBullishBefore = false;

        for (let k = i - 6; k < i; k++) {
          const pk = Math.floor(c[k].time / 60) * 60;
          const tlk = tlByMin.get(pk);
          prevTpsSum += tlk?.tps ?? tpsMap.get(c[k].time) ?? 0;
          const ek = tlk?.exp ?? expMap.get(c[k].time) ?? 0;
          const ebk = tlk?.expBtc ?? expBtcMap.get(c[k].time) ?? 0;
          if (ek <= 1.2 || (STATE.symbol !== 'BTCUSDT' && ebk <= 1.2)) wasQuietOrNegative = true;
          if (ek >= -1.2 || (STATE.symbol !== 'BTCUSDT' && ebk >= -1.2)) wasBullishBefore = true;
        }

        const avgPrevTps = Math.max(0.2, prevTpsSum / 6);
        const tpsJump = tpsNow / avgPrevTps;
        const hftBurst = trdLvl >= 1 || tpsJump >= 1.35;

        const oiNow = oiMap.get(bar.time);
        const oiPrev = oiMap.get(c[i - 3].time);
        const lsrNow = lsrMap.get(bar.time);
        const lsrPrev = lsrMap.get(c[i - 3].time);
        const oiOk = (oiNow && oiPrev) ? oiNow >= oiPrev * 0.9995 : true;
        const lsrOk = (lsrNow && lsrPrev) ? lsrNow <= lsrPrev * 1.001 : true;

        const relBullOk = STATE.symbol === 'BTCUSDT' ? expNow > 0 : (expBtcNow > 0);
        const relBearOk = STATE.symbol === 'BTCUSDT' ? expNow < 0 : (expBtcNow < 0);

        const bullTransition =
          wasQuietOrNegative && expNow > 0 && relBullOk && hftBurst && oiOk && lsrOk &&
          rsiNow >= 52 && rsiNow <= 74 && bar.close > bar.open &&
          (emaNow >= 0 || (expNow >= 4 && expBtcNow >= 2));

        const bearTransition =
          wasBullishBefore && expNow < 0 && relBearOk && hftBurst &&
          rsiNow <= 48 && rsiNow >= 26 && bar.close < bar.open &&
          (emaNow <= 0 || (expNow <= -4 && expBtcNow <= -2));

        if (bullTransition) {
          lastFlipIdx = i;
          flips.push({
            time: bar.time, side: 'LONG', price: bar.close, tps: tpsNow, tpsJump, exp: expNow, expBtc: expBtcNow, rsi: rsiNow,
            position: 'belowBar', color: '#00d992', shape: 'arrowUp',
            text: `🚀 IGNIÇÃO ▲ (${tpsJump.toFixed(1)}x TPS)${tlCur ? ' [TL]' : ''}`
          });
        } else if (bearTransition) {
          lastFlipIdx = i;
          flips.push({
            time: bar.time, side: 'SHORT', price: bar.close, tps: tpsNow, tpsJump, exp: expNow, expBtc: expBtcNow, rsi: rsiNow,
            position: 'aboveBar', color: '#ff4d6d', shape: 'arrowDown',
            text: `🩸 FLUSH ▼ (${tpsJump.toFixed(1)}x TPS)${tlCur ? ' [TL]' : ''}`
          });
        }
      }
      STATE.flipMarkers = flips.slice(-28);
    }

    function applyChartMarkers() {
      if (!STATE.candleSeries) return;
      const combined = [];
      if (STATE.showWyckoff && STATE.markers.length) combined.push(...STATE.markers);
      if (STATE.showFlip1m && STATE.flipMarkers.length) combined.push(...STATE.flipMarkers);

      if (STATE.aiAnalyzed && STATE.showAi && STATE.aiSignals.length) {
        const icon = STATE.aiCurrent?.isRefined ? '🧬' : '🚀';
        for (const sig of STATE.aiSignals) {
          const tag = sig.outcome === 'WIN' ? '✅' : sig.outcome === 'BE' ? '🛡️' : sig.outcome === 'LOSS' ? '✕' : '🌊';
          combined.push({
            time: sig.time,
            position: sig.side === 'LONG' ? 'belowBar' : 'aboveBar',
            color: sig.outcome === 'BE' ? '#38bdf8' : (sig.side === 'LONG' ? '#00d992' : '#ff4d6d'),
            shape: sig.side === 'LONG' ? 'arrowUp' : 'arrowDown',
            text: `${icon}${sig.side === 'LONG' ? 'L' : 'S'} ${sig.setupTag} ${tag}`
          });
          if (sig.exitTime && sig.outcome !== 'OPEN' && sig.exitTime !== sig.time) {
            const pctTxt = `${sig.resultPct >= 0 ? '+' : ''}${sig.resultPct.toFixed(1)}%`;
            combined.push({
              time: sig.exitTime,
              position: sig.side === 'LONG' ? 'aboveBar' : 'belowBar',
              color: sig.outcome === 'WIN' ? '#f5b700' : sig.outcome === 'BE' ? '#38bdf8' : '#7c8b9e',
              shape: 'circle',
              text: sig.outcome === 'WIN' ? `🏁 SURF ${pctTxt}` : (sig.outcome === 'BE' ? `🛡️ BE ${pctTxt}` : `🛑 ${pctTxt}`)
            });
          }
        }
      }

      if (STATE.glueToCandles && STATE.computedSeries) {
        const hftArr = STATE.eassetsToggles.trades_level ? (STATE.computedSeries.trades_level?.data || []) : [];
        const usedT = new Set(combined.map((m) => m.time));
        for (let i = Math.max(0, hftArr.length - 60); i < hftArr.length; i++) {
          const h = hftArr[i];
          if (h.value >= 3 && !usedT.has(h.time)) {
            usedT.add(h.time);
            combined.push({ time: h.time, position: 'aboveBar', color: '#38bdf8', shape: 'circle', text: `HFT${h.value}` });
          }
        }
      }

      // Lightweight Charts exige tempos únicos ou ordenados estritamente em setMarkers
      combined.sort((a, b) => a.time - b.time);
      STATE.candleSeries.setMarkers(combined);
    }

    function clearAiPriceLines() {
      if (!STATE.candleSeries || !STATE.aiLines.length) return;
      STATE.aiLines.forEach((l) => { try { STATE.candleSeries.removePriceLine(l); } catch (_) {} });
      STATE.aiLines = [];
    }

    function renderAiPriceLines() {
      clearAiPriceLines();
      if (!STATE.candleSeries || !STATE.aiAnalyzed || !STATE.showAi) return;
      const plan = STATE.aiCurrent?.livePlan || STATE.aiCurrent?.tacticalPlan;
      if (!plan) return;
      const isLive = Boolean(STATE.aiCurrent?.livePlan);

      STATE.aiLines.push(
        STATE.candleSeries.createPriceLine({
          price: plan.entry,
          color: plan.side === 'LONG' ? '#00d992' : '#ff4d6d',
          lineWidth: isLive ? 2 : 1,
          lineStyle: isLive ? window.LightweightCharts.LineStyle.Solid : window.LightweightCharts.LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${isLive ? '🚀 ENTRADA' : '⏳ GATILHO'} ${plan.side}`
        }),
        STATE.candleSeries.createPriceLine({
          price: plan.stop,
          color: '#ff4d6d',
          lineWidth: 1,
          lineStyle: window.LightweightCharts.LineStyle.Dashed,
          axisLabelVisible: true,
          title: `🛑 STOP (${plan.stopLabel || 'Estrut.'})`
        })
      );
      if (plan.liq1) {
        STATE.aiLines.push(STATE.candleSeries.createPriceLine({
          price: plan.liq1, color: '#38bdf8', lineWidth: 1,
          lineStyle: window.LightweightCharts.LineStyle.Dotted, axisLabelVisible: true, title: '🛡️ LIQ 1 (25% + BE)'
        }));
      }
      if (plan.liq2) {
        STATE.aiLines.push(STATE.candleSeries.createPriceLine({
          price: plan.liq2, color: '#f5b700', lineWidth: 1,
          lineStyle: window.LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: `🧲 LIQ 2 (${plan.liq2Label || 'Pool'})`
        }));
      }
      if (plan.target) {
        STATE.aiLines.push(STATE.candleSeries.createPriceLine({
          price: plan.target, color: '#c084fc', lineWidth: 1.5,
          lineStyle: window.LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: `🌊 SURF MÁX (${plan.rrLabel || 'Onda'})`
        }));
      }
    }

    function syncAiToggleButton() {
      const btn = document.getElementById('btn-ind-ai');
      if (!btn) return;
      const on = STATE.aiAnalyzed && STATE.showAi;
      btn.textContent = on ? '🤖 IA: ON' : '🤖 IA: OFF';
      btn.className = on
        ? 'px-2.5 py-1 rounded-xl border bg-[#c084fc]/20 text-[#c084fc] border-[#c084fc]/50 font-bold transition'
        : 'px-2.5 py-1 rounded-xl border bg-[#090c10] text-[#7c8b9e] border-[#202938] transition';
    }

    /* ---------------------------------------------------------------------
     * E. MOTOR IA: IGNIÇÃO EXPLOSIVA NO INÍCIO + SURF DE ONDA PÓS-ENTRADA
     * --------------------------------------------------------------------- */
    const AI_ATOMIC_GATES = [
      { id: 'G_OI_GREEN', label: 'OI Entrando (Verde)', test: (f, s) => s === 'LONG' ? f.oiGreenBull : f.oiGreenBear },
      { id: 'G_LSR_GREEN', label: 'LSR Caindo (Verde)', test: (f, s) => s === 'LONG' ? f.lsrGreenBull : f.lsrGreenBear },
      { id: 'G_TPS_16X', label: 'TPS ≥ 1.6x Basal', test: (f) => f.tpsJumpRatio >= 1.6 || f.trdLvl >= 2 },
      { id: 'G_TPS_20X', label: 'Explosão TPS ≥ 2.0x', test: (f) => f.tpsJumpRatio >= 2.0 || f.trdLvl >= 3 },
      { id: 'G_TRD_LVL_2', label: 'Trades Level ≥ 2', test: (f) => f.trdLvl >= 2 },
      { id: 'G_EXP_ACCEL', label: 'EXP & EXP_BTC Acelerando', test: (f, s) => s === 'LONG' ? (f.expRising && f.expBtcRising) : (f.expFalling && f.expBtcFalling) },
      { id: 'G_EARLY_ENTRY', label: 'Início da Onda (Não Esticado)', test: (f, s) => s === 'LONG' ? (f.distFromBaseAtr <= 2.3 && f.rsi <= 68) : (f.distFromTopAtr <= 2.3 && f.rsi >= 32) },
      { id: 'G_TAKER_54', label: 'Agressão Taker ≥ 54%', test: (f, s) => s === 'LONG' ? f.takerBuyPct >= 54 : f.takerBuyPct <= 46 },
      { id: 'G_EMA_ALIGN', label: 'EMA Virando a Favor', test: (f, s) => s === 'LONG' ? f.ema >= 0 : f.ema <= 0 },
      { id: 'G_CLEAR_ROOM', label: 'Espaço Livre ≥ 1.6R', test: (f, s) => (s === 'LONG' ? f.roomToResAtr : f.roomToSupAtr) >= 1.6 },
      { id: 'G_SCORE_70', label: 'Score Ignição ≥ 70', test: (f, s) => (s === 'LONG' ? f.ignitionScoreLong : f.ignitionScoreShort) >= 70 }
    ];

    const AI_GATE_MAP = new Map(AI_ATOMIC_GATES.map((g) => [g.id, g]));

    function buildCandleFeatureMatrix() {
      const c = STATE.candles;
      const cs = STATE.computedSeries;
      if (!c || c.length < 35 || !cs || !cs.rsi) return [];

      const toMap = (arr) => {
        const m = new Map();
        for (const p of arr || []) m.set(p.time, p.value);
        return m;
      };
      const emaMap = toMap(cs.ema_trend?.data);
      const rsiMap = toMap(cs.rsi?.data);
      const tpsMap = toMap(cs.trades_second?.data);
      const trdLvlMap = toMap(cs.trades_level?.data);
      const expMap = toMap(cs.exp?.data);
      const expBtcMap = toMap(cs.exp_btc?.data);
      const oiMap = toMap(cs.oi?.data);
      const lsrMap = toMap(cs.lsr?.data);

      const e9Arr = calcEma(c, 9);
      const e21Arr = calcEma(c, 21);

      const tlRows = STATE.timelineMap[STATE.symbol] || [];
      const tlByMin = new Map();
      for (const r of tlRows) {
        if (r && Number.isFinite(r.time)) tlByMin.set(Math.floor(r.time / 60) * 60, r);
      }

      const atrArr = new Array(c.length).fill(0);
      for (let i = 1; i < c.length; i++) {
        const tr = Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
        atrArr[i] = i < 14 ? tr : (atrArr[i - 1] * 13 + tr) / 14;
      }

      let oiFast = 0, oiSlow = 0, lsrFast = 0, lsrSlow = 0;
      const kFast = 2 / 5, kSlow = 2 / 13;

      const confirmedSwingHighs = [];
      const confirmedSwingLows = [];
      let lastSwingHigh = c[0].high;
      let lastSwingLow = c[0].low;

      const features = new Array(c.length);

      for (let i = 0; i < c.length; i++) {
        let newPivotLow = null, newPivotHigh = null;
        if (i >= 4) {
          const p = i - 2;
          const cp = c[p];
          if (cp.high >= c[p - 1].high && cp.high >= c[p - 2].high && cp.high >= c[p + 1].high && cp.high >= c[p + 2].high) {
            lastSwingHigh = cp.high;
            newPivotHigh = cp.high;
            confirmedSwingHighs.push({ idx: p, price: cp.high });
            if (confirmedSwingHighs.length > 30) confirmedSwingHighs.shift();
          }
          if (cp.low <= c[p - 1].low && cp.low <= c[p - 2].low && cp.low <= c[p + 1].low && cp.low <= c[p + 2].low) {
            lastSwingLow = cp.low;
            newPivotLow = cp.low;
            confirmedSwingLows.push({ idx: p, price: cp.low });
            if (confirmedSwingLows.length > 30) confirmedSwingLows.shift();
          }
        }

        const cur = c[i];
        const t = cur.time;
        const atr = Math.max(atrArr[i], cur.close * 0.0025);
        const totVol = Math.max(cur.volume, 1e-9);
        const takerBuyUsd = Number.isFinite(cur.takerBuyVol) && cur.takerBuyVol > 0 ? cur.takerBuyVol : totVol * (cur.close >= cur.open ? 0.54 : 0.46);
        const takerBuyPct = (takerBuyUsd / totVol) * 100;

        const prev10 = i >= 10 ? c.slice(i - 10, i) : c.slice(0, Math.max(1, i));
        const prev20 = i >= 20 ? c.slice(i - 20, i) : prev10;
        const low4 = i >= 4 ? Math.min(cur.low, c[i - 1].low, c[i - 2].low, c[i - 3].low) : cur.low;
        const high4 = i >= 4 ? Math.max(cur.high, c[i - 1].high, c[i - 2].high, c[i - 3].high) : cur.high;
        const low10 = prev10.length ? Math.min(...prev10.map((x) => x.low)) : cur.low;
        const high10 = prev10.length ? Math.max(...prev10.map((x) => x.high)) : cur.high;
        const avgVol = prev20.length ? prev20.reduce((s, x) => s + x.volume, 0) / prev20.length : cur.volume;
        const volRatio = cur.volume / Math.max(1e-9, avgVol);

        const distFromBaseAtr = (cur.close - low10) / atr;
        const distFromTopAtr = (high10 - cur.close) / atr;

        const minKey = Math.floor(t / 60) * 60;
        const tlCur = tlByMin.get(minKey);
        const trdLvl = tlCur?.trdLvl ?? trdLvlMap.get(t) ?? 0;
        const tpsNow = tlCur?.tps ?? tpsMap.get(t) ?? 0;
        const ema = tlCur?.emaDir !== undefined ? tlCur.emaDir * 4 : (emaMap.get(t) ?? 0);
        const rsi = tlCur?.rsi ?? rsiMap.get(t) ?? 50;
        const exp = tlCur?.exp ?? expMap.get(t) ?? 0;
        const expBtc = tlCur?.expBtc ?? expBtcMap.get(t) ?? 0;

        const expPrev3 = i >= 3 ? (expMap.get(c[i - 3].time) ?? 0) : 0;
        const expBtcPrev3 = i >= 3 ? (expBtcMap.get(c[i - 3].time) ?? 0) : 0;
        const expRising = exp > 0 && exp > expPrev3;
        const expFalling = exp < 0 && exp < expPrev3;
        const expBtcRising = STATE.symbol === 'BTCUSDT' ? expRising : (expBtc > 0 && expBtc > expBtcPrev3);
        const expBtcFalling = STATE.symbol === 'BTCUSDT' ? expFalling : (expBtc < 0 && expBtc < expBtcPrev3);

        let baseTpsSum = 0, baseTpsCnt = 0;
        let wasQuietFlow = false, wasBullFlow = false;
        for (let k = Math.max(0, i - 11); k < Math.max(0, i - 1); k++) {
          baseTpsSum += tpsMap.get(c[k].time) ?? 0;
          baseTpsCnt++;
        }
        for (let k = Math.max(0, i - 7); k < i; k++) {
          const ek = expMap.get(c[k].time) ?? 0;
          const ebk = expBtcMap.get(c[k].time) ?? 0;
          const emk = emaMap.get(c[k].time) ?? 0;
          if (ek <= 1.5 || (STATE.symbol !== 'BTCUSDT' && ebk <= 1.5) || emk <= 0) wasQuietFlow = true;
          if (ek >= -1.5 || (STATE.symbol !== 'BTCUSDT' && ebk >= -1.5) || emk >= 0) wasBullFlow = true;
        }
        const avgBaseTps = Math.max(0.15, baseTpsCnt > 0 ? baseTpsSum / baseTpsCnt : tpsNow);
        const tpsJumpRatio = tpsNow / avgBaseTps;
        const hftIgnited = trdLvl >= 1 || tpsJumpRatio >= 1.35;

        const oiNow = oiMap.get(t);
        const oiPrev = i >= 3 ? oiMap.get(c[i - 3].time) : null;
        let oiTrend = 0, oiDeltaPct = 0;
        const hasRealOi = Number.isFinite(oiNow) && oiNow > 0;
        if (hasRealOi) {
          oiFast = oiFast === 0 ? oiNow : oiNow * kFast + oiFast * (1 - kFast);
          oiSlow = oiSlow === 0 ? oiNow : oiNow * kSlow + oiSlow * (1 - kSlow);
          oiTrend = ((oiFast - oiSlow) / Math.max(1e-9, oiSlow)) * 1000;
          if (oiPrev && oiPrev > 0) oiDeltaPct = ((oiNow - oiPrev) / oiPrev) * 100;
        }

        const lsrNow = lsrMap.get(t);
        const lsrPrev = i >= 3 ? lsrMap.get(c[i - 3].time) : null;
        let lsrTrend = 0, lsrDeltaPct = 0;
        const hasRealLsr = Number.isFinite(lsrNow) && lsrNow > 0;
        if (hasRealLsr) {
          lsrFast = lsrFast === 0 ? lsrNow : lsrNow * kFast + lsrFast * (1 - kFast);
          lsrSlow = lsrSlow === 0 ? lsrNow : lsrNow * kSlow + lsrSlow * (1 - kSlow);
          lsrTrend = ((lsrFast - lsrSlow) / Math.max(1e-9, lsrSlow)) * 1000;
          if (lsrPrev && lsrPrev > 0) lsrDeltaPct = ((lsrNow - lsrPrev) / lsrPrev) * 100;
        }

        const oiGreenBull = hasRealOi ? (oiDeltaPct > 0.04 || oiTrend > 0.08) : (volRatio >= 1.25 && takerBuyPct >= 52.5);
        const lsrGreenBull = hasRealLsr ? (lsrDeltaPct < -0.03 || lsrTrend < -0.05 || lsrNow <= 1.20) : (takerBuyPct >= 52 && rsi <= 70);
        const oiGreenBear = hasRealOi ? (Math.abs(oiDeltaPct) > 0.05 && cur.close < cur.open) : (volRatio >= 1.25 && takerBuyPct <= 47.5);
        const lsrGreenBear = hasRealLsr ? (lsrNow >= 1.75 || lsrDeltaPct > 0.04 || lsrTrend > 0.05) : (takerBuyPct <= 48 && rsi >= 30);

        const poolsAbove = confirmedSwingHighs.filter((h) => h.price > cur.close * 1.002).map((h) => h.price).sort((a, b) => a - b);
        const poolsBelow = confirmedSwingLows.filter((l) => l.price < cur.close * 0.998).map((l) => l.price).sort((a, b) => b - a);
        const roomToResAtr = ((poolsAbove[0] || cur.close + atr * 3.5) - cur.close) / atr;
        const roomToSupAtr = (cur.close - (poolsBelow[0] || cur.close - atr * 3.5)) / atr;

        const freshBullStart =
          i >= 10 && wasQuietFlow && cur.close > cur.open &&
          exp > 0 && (STATE.symbol === 'BTCUSDT' || expBtc > 0) &&
          distFromBaseAtr <= 2.8 && rsi >= 48 && rsi <= 74;

        const freshBearStart =
          i >= 10 && wasBullFlow && cur.close < cur.open &&
          exp < 0 && (STATE.symbol === 'BTCUSDT' || expBtc < 0) &&
          distFromTopAtr <= 2.8 && rsi <= 52 && rsi >= 26;

        let p1L = Math.min(25, (oiGreenBull ? 16 : 4) + (oiDeltaPct > 0.25 || takerBuyPct >= 55 ? 9 : 0));
        let p2L = Math.min(25, (lsrGreenBull ? 16 : 4) + (lsrDeltaPct < -0.25 || (hasRealLsr && lsrNow < 1.15) ? 9 : 0));
        let p3L = Math.min(25, (trdLvl >= 2 ? 13 : trdLvl >= 1 ? 8 : 0) + (tpsJumpRatio >= 1.8 ? 12 : tpsJumpRatio >= 1.3 ? 8 : volRatio >= 1.3 ? 5 : 0));
        let p4L = (exp > 0 ? (expRising ? 10 : 6) : 0) + ((STATE.symbol === 'BTCUSDT' ? exp > 2 : expBtc > 0) ? (expBtcRising ? 10 : 6) : 0) + (freshBullStart ? 5 : 0);
        if (rsi > 75 || distFromBaseAtr > 3.4) p4L = Math.max(0, p4L - 15);
        p4L = Math.min(25, p4L);

        let p1S = Math.min(25, (oiGreenBear ? 16 : 4) + (takerBuyPct <= 45 ? 9 : 0));
        let p2S = Math.min(25, (lsrGreenBear ? 16 : 4) + (hasRealLsr && lsrNow >= 2.05 ? 9 : 0));
        const p3S = p3L;
        let p4S = (exp < 0 ? (expFalling ? 10 : 6) : 0) + ((STATE.symbol === 'BTCUSDT' ? exp < -2 : expBtc < 0) ? (expBtcFalling ? 10 : 6) : 0) + (freshBearStart ? 5 : 0);
        if (rsi < 25 || distFromTopAtr > 3.4) p4S = Math.max(0, p4S - 15);
        p4S = Math.min(25, p4S);

        features[i] = {
          i, time: t, open: cur.open, high: cur.high, low: cur.low, close: cur.close, atr,
          ema9: e9Arr[i].value, ema21: e21Arr[i].value, volRatio, takerBuyPct,
          low4, high4, low10, high10, lastSwingLow, lastSwingHigh, newPivotLow, newPivotHigh,
          poolsAbove: poolsAbove.slice(0, 6), poolsBelow: poolsBelow.slice(0, 6),
          roomToResAtr, roomToSupAtr, distFromBaseAtr, distFromTopAtr,
          trdLvl, tpsNow, tpsJumpRatio, hftIgnited, ema, rsi, exp, expBtc,
          expRising, expFalling, expBtcRising, expBtcFalling,
          oiGreenBull, lsrGreenBull, oiGreenBear, lsrGreenBear,
          freshBullStart, freshBearStart,
          p1L, p2L, p3L, p4L, p1S, p2S, p3S, p4S,
          ignitionScoreLong: p1L + p2L + p3L + p4L,
          ignitionScoreShort: p1S + p2S + p3S + p4S
        };
      }
      return features;
    }

    function getBaseRulesCatalog() {
      const longRules = [
        {
          id: 'IGN_PURE_TRANSITION',
          name: '🚀 Ignição Pura (OI↑ + LSR↓ + TPS↑ + Forte vs BTC/USD)',
          isLongOnly: true,
          tags: ['OI Trend Verde', 'LSR Caindo', 'TPS + Trd Lvl', 'EXP & EXP_BTC > 0'],
          check: (f) => (f.freshBullStart && f.oiGreenBull && f.lsrGreenBull && f.hftIgnited && f.expRising && f.expBtcRising) ? 'LONG' : null
        },
        {
          id: 'IGN_EARLY_EXPLOSION',
          name: '💥 Explosão no Início (Salto TPS ≥1.6x + Virada EXP/BTC)',
          isLongOnly: true,
          tags: ['TPS ≥1.6x Basal', 'Início da Onda', 'Forte vs BTC'],
          check: (f) => (f.freshBullStart && (f.tpsJumpRatio >= 1.6 || f.trdLvl >= 2) && f.exp > 0 && (STATE.symbol === 'BTCUSDT' || f.expBtc > 0) && (f.oiGreenBull || f.lsrGreenBull) && f.distFromBaseAtr <= 2.4) ? 'LONG' : null
        },
        {
          id: 'IGN_SHORT_SQUEEZE_WAVE',
          name: '🧲 Ignição Short Squeeze (OI Entrando + Queda LSR)',
          isLongOnly: true,
          tags: ['OI↑ + LSR↓', 'Taker Compra', 'EXP & BTC Positivos'],
          check: (f) => (f.close > f.open && f.oiGreenBull && f.lsrGreenBull && f.takerBuyPct >= 52.5 && f.hftIgnited && f.exp > 0 && (STATE.symbol === 'BTCUSDT' || f.expBtc > 0) && f.rsi >= 50 && f.rsi <= 70 && f.distFromBaseAtr <= 2.6) ? 'LONG' : null
        },
        {
          id: 'IGN_SCORE_SNIPER_72',
          name: '🎯 Sincronia Máxima no Início (4 Pilares ≥ 72 pts)',
          isLongOnly: true,
          tags: ['Score Ignição ≥72', 'Base Curta', 'Acima EMA9'],
          check: (f) => (f.freshBullStart && f.ignitionScoreLong >= 72 && f.ema >= -2 && f.close > f.ema9) ? 'LONG' : null
        },
        {
          id: 'IGN_HFT_WAKEUP',
          name: '⚡ Despertar HFT da Moeda (Trd Lvl ≥2 + Fluxo Verde)',
          isLongOnly: true,
          tags: ['Trd Lvl ≥2', 'Agressão ≥53%', 'EXP & BTC > 0'],
          check: (f) => (f.trdLvl >= 2 && f.close > f.open && f.takerBuyPct >= 53 && f.exp > 0 && (STATE.symbol === 'BTCUSDT' || f.expBtc > 0) && f.rsi >= 50 && f.rsi <= 72 && f.distFromBaseAtr <= 2.7) ? 'LONG' : null
        }
      ];

      const bothRules = [
        {
          id: 'IGN_BIDIRECTIONAL_CORE',
          name: '⚡ Transição Explosiva Dupla (Ignição Long & Flush Short)',
          isLongOnly: false,
          tags: ['OI + LSR Sync', 'Salto TPS/HFT', 'EXP & BTC Alinhados'],
          check: (f) => {
            if (f.freshBullStart && f.oiGreenBull && f.lsrGreenBull && f.hftIgnited && f.expRising && f.expBtcRising) return 'LONG';
            if (f.freshBearStart && f.oiGreenBear && f.lsrGreenBear && f.hftIgnited && f.expFalling && f.expBtcFalling) return 'SHORT';
            return null;
          }
        },
        {
          id: 'IGN_BIDIRECTIONAL_72',
          name: '🔥 Sincronia 72+ Long & Short (Início da Onda)',
          isLongOnly: false,
          tags: ['Score ≥72', 'TPS Ativo', 'Anti-Exaustão'],
          check: (f) => {
            if (f.freshBullStart && f.ignitionScoreLong >= 72 && f.hftIgnited) return 'LONG';
            if (f.freshBearStart && f.ignitionScoreShort >= 72 && f.hftIgnited) return 'SHORT';
            return null;
          }
        }
      ];

      return { longRules, bothRules, all: [...longRules, ...bothRules] };
    }

    function mapPostEntryWaveLevels(f, side, includeLiveWalls = false) {
      const entry = f.close;
      const minRisk = Math.max(f.atr * 0.60, entry * 0.0028);
      const baseAnchor = side === 'LONG' ? Math.min(f.low, f.low4) : Math.max(f.high, f.high4);
      const rawStop = side === 'LONG' ? baseAnchor - f.atr * 0.20 : baseAnchor + f.atr * 0.20;
      const risk = Math.min(f.atr * 2.1, Math.max(minRisk, Math.abs(entry - rawStop)));
      const stop = side === 'LONG' ? entry - risk : entry + risk;

      const candidates = [];
      if (side === 'LONG') {
        for (const p of f.poolsAbove || []) {
          if (p > entry + risk * 1.15) candidates.push({ price: p, label: 'Topo/Stops', usd: 0 });
        }
        if (includeLiveWalls && STATE.walls?.length) {
          for (const w of STATE.walls) {
            if (w.side === 'ASK' && w.price > entry + risk * 1.15) candidates.push({ price: w.price, label: `Parede ${w.mkt}`, usd: w.usd });
          }
        }
        if (includeLiveWalls && STATE.eqhEql?.eqHigh && STATE.eqhEql.eqHigh > entry + risk * 1.15) {
          candidates.push({ price: STATE.eqhEql.eqHigh, label: `EQH (${STATE.eqhEql.eqHighTouches}x)`, usd: 0 });
        }
        candidates.sort((a, b) => a.price - b.price);
      } else {
        for (const p of f.poolsBelow || []) {
          if (p < entry - risk * 1.15) candidates.push({ price: p, label: 'Fundo/Stops', usd: 0 });
        }
        if (includeLiveWalls && STATE.walls?.length) {
          for (const w of STATE.walls) {
            if (w.side === 'BID' && w.price < entry - risk * 1.15) candidates.push({ price: w.price, label: `Parede ${w.mkt}`, usd: w.usd });
          }
        }
        if (includeLiveWalls && STATE.eqhEql?.eqLow && STATE.eqhEql.eqLow < entry - risk * 1.15) {
          candidates.push({ price: STATE.eqhEql.eqLow, label: `EQL (${STATE.eqhEql.eqLowTouches}x)`, usd: 0 });
        }
        candidates.sort((a, b) => b.price - a.price);
      }

      const c1 = candidates.find((c) => Math.abs(c.price - entry) >= risk * 1.25 && Math.abs(c.price - entry) <= risk * 2.4);
      const liq1 = c1 ? c1.price : (side === 'LONG' ? entry + risk * 1.5 : entry - risk * 1.5);
      const liq1Label = c1 ? (c1.usd ? `${c1.label} ${fmtUsd(c1.usd)}` : c1.label) : '1.5R (Destrava BE)';

      const c2 = candidates.find((c) => Math.abs(c.price - entry) >= risk * 2.5 && Math.abs(c.price - entry) <= risk * 5.2);
      const liq2 = c2 ? c2.price : (side === 'LONG' ? entry + risk * 3.2 : entry - risk * 3.2);
      const liq2Label = c2 ? (c2.usd ? `${c2.label} ${fmtUsd(c2.usd)}` : c2.label) : '3.2R Expansão';

      const megaWalls = candidates.filter((c) => Math.abs(c.price - entry) >= risk * 5.3);
      const biggestWall = megaWalls.sort((a, b) => (b.usd - a.usd) || (Math.abs(b.price - entry) - Math.abs(a.price - entry)))[0];
      const target = biggestWall ? biggestWall.price : (side === 'LONG' ? entry + risk * 6.5 : entry - risk * 6.5);
      const maxLabel = biggestWall ? (biggestWall.usd ? `Mega ${fmtUsd(biggestWall.usd)}` : 'Pool Macro') : 'Surf Estrutural HL';

      return { entry, stop, risk, liq1, liq1Label, liq2, liq2Label, target, maxLabel };
    }

    function getRiskProfilesCatalog() {
      return [
        { pid: 'SURF_HL_STRUCT', mode: 'HL_TRAIL', label: '🌊 Surf por Pivôs Estruturais (HL) + Liquidez', stopLabel: 'Trail HL', rrLabel: 'Surf Onda', isCore: true, calcLevels: (f, side, live) => mapPostEntryWaveLevels(f, side, live) },
        { pid: 'SURF_EMA21_WAVE', mode: 'EMA21_TRAIL', label: '🚀 Surf Tendência (EMA21 Lock + BE em Liq 1)', stopLabel: 'EMA21 Surf', rrLabel: 'Onda Completa', isCore: true, calcLevels: (f, side, live) => mapPostEntryWaveLevels(f, side, live) },
        { pid: 'LIQ_POOLS_SPLIT', mode: 'LIQ_TARGETS', label: '🧲 Parciais nas Piscinas de Liquidez (Liq 1 & Liq 2)', stopLabel: 'Base+BE', rrLabel: 'Pools Liq.', isCore: true, calcLevels: (f, side, live) => mapPostEntryWaveLevels(f, side, live) }
      ];
    }

    function buildStrategyFromDnaSpec(spec, rulesMap, riskMap) {
      if (!spec) return null;
      const baseRule = rulesMap.get(spec.baseRuleId);
      const rp = riskMap.get(spec.riskPid);
      if (!baseRule || !rp) return null;
      const gates = (spec.gateIds || []).map((gid) => AI_GATE_MAP.get(gid)).filter(Boolean);
      return {
        id: spec.id || `DNA__${baseRule.id}__${gates.map((g) => g.id).join('_')}__${rp.pid}`,
        ruleId: baseRule.id,
        riskPid: rp.pid,
        surfMode: rp.mode,
        isRefined: true,
        isSavedDna: Boolean(spec.isSavedDna),
        dnaSpec: { id: spec.id, name: spec.name, baseRuleId: baseRule.id, gateIds: gates.map((g) => g.id), riskPid: rp.pid, isSavedDna: Boolean(spec.isSavedDna) },
        name: spec.name || `🧬 ${baseRule.name}`,
        riskLabel: rp.label,
        stopLabel: rp.stopLabel,
        rrLabel: rp.rrLabel,
        isLongOnly: baseRule.isLongOnly,
        tags: [...baseRule.tags, ...gates.map((g) => g.label)],
        check: (f) => {
          const side = baseRule.check(f);
          if (!side) return null;
          for (let i = 0; i < gates.length; i++) {
            if (!gates[i].test(f, side)) return null;
          }
          return side;
        },
        calcLevels: rp.calcLevels
      };
    }

    function getCandidateStrategies(mode) {
      const catalog = getBaseRulesCatalog();
      const baseRules = mode === 'IGNITION_LONG' ? catalog.longRules : catalog.all;
      const riskProfiles = getRiskProfilesCatalog();
      const combos = [];

      for (const r of baseRules) {
        for (const rp of riskProfiles) {
          combos.push({
            id: `${r.id}__${rp.pid}`, ruleId: r.id, riskPid: rp.pid, surfMode: rp.mode,
            isRefined: false, name: r.name, riskLabel: rp.label, stopLabel: rp.stopLabel,
            rrLabel: rp.rrLabel, isLongOnly: r.isLongOnly, tags: r.tags, check: r.check, calcLevels: rp.calcLevels
          });
        }
      }

      if (STATE.savedDnaSpecs?.length) {
        const rulesMap = new Map(catalog.all.map((r) => [r.id, r]));
        const riskMap = new Map(riskProfiles.map((r) => [r.pid, r]));
        for (const spec of STATE.savedDnaSpecs) {
          const built = buildStrategyFromDnaSpec({ ...spec, isSavedDna: true }, rulesMap, riskMap);
          if (built && (mode !== 'IGNITION_LONG' || built.isLongOnly)) combos.push(built);
        }
      }
      return combos;
    }

    function simulateStrategyBacktest(strategy, features) {
      const FEE_SLIP_PCT = 0.15;
      const surfMode = strategy.surfMode || 'HL_TRAIL';
      const oosSplitIdx = Math.floor(features.length * 0.70);
      const signals = [];
      let wins = 0, losses = 0, scratches = 0;
      let oosWins = 0, oosLosses = 0, oosNetPct = 0;
      let netReturnPct = 0, grossWinPct = 0, grossLossPct = 0;
      let maxWavePct = 0, equityCurve = 0, peakEquity = 0, maxDrawdownPct = 0;
      let lastExitIdx = 15;

      for (let i = 16; i < features.length - 1; i++) {
        if (i < lastExitIdx + 2) continue;
        const f = features[i];
        const side = strategy.check(f);
        if (!side) continue;

        const { entry, stop, risk, liq1, liq2, target } = strategy.calcLevels(f, side, false);
        const beStopPrice = side === 'LONG' ? entry * 1.0018 : entry * 0.9982;
        let activeStop = stop;
        let hitLiq1 = false, hitLiq2 = false;
        let realizedPctWeighted = 0, remainingWeight = 1.0;
        let outcome = 'OPEN', exitIdx = features.length - 1;
        const horizon = Math.min(features.length, i + 110);

        for (let k = i + 1; k < horizon; k++) {
          const fut = features[k];
          const favMoveR = side === 'LONG' ? (fut.high - entry) / risk : (entry - fut.low) / risk;

          if (side === 'LONG') {
            if (fut.low <= activeStop) {
              realizedPctWeighted += remainingWeight * (((activeStop - entry) / entry) * 100);
              remainingWeight = 0; exitIdx = k;
              outcome = realizedPctWeighted > 0.28 ? 'WIN' : (hitLiq1 ? 'BE' : 'LOSS');
              break;
            }
            if (!hitLiq1 && fut.high >= liq1) {
              hitLiq1 = true;
              realizedPctWeighted += 0.25 * (((liq1 - entry) / entry) * 100);
              remainingWeight -= 0.25;
              if (beStopPrice > activeStop) activeStop = beStopPrice;
            }
            if (surfMode === 'LIQ_TARGETS' && hitLiq1 && fut.high >= liq2) {
              realizedPctWeighted += remainingWeight * (((liq2 - entry) / entry) * 100);
              remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
            }
            if (fut.high >= target) {
              realizedPctWeighted += remainingWeight * (((target - entry) / entry) * 100);
              remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
            }
            if (hitLiq1) {
              if (!hitLiq2 && fut.high >= liq2) {
                hitLiq2 = true;
                const lockProf = entry + (liq1 - entry) * 0.85;
                if (lockProf > activeStop) activeStop = lockProf;
              }
              if (surfMode === 'HL_TRAIL' && fut.newPivotLow && fut.newPivotLow > entry) {
                const structTrail = fut.newPivotLow - fut.atr * 0.18;
                if (structTrail > activeStop && structTrail < fut.close) activeStop = structTrail;
              } else if (surfMode === 'EMA21_TRAIL' && favMoveR >= 2.0 && fut.close < fut.ema21) {
                realizedPctWeighted += remainingWeight * (((fut.close - entry) / entry) * 100);
                remainingWeight = 0; exitIdx = k;
                outcome = realizedPctWeighted > 0.25 ? 'WIN' : 'BE';
                break;
              }
            }
          } else {
            if (fut.high >= activeStop) {
              realizedPctWeighted += remainingWeight * (((entry - activeStop) / entry) * 100);
              remainingWeight = 0; exitIdx = k;
              outcome = realizedPctWeighted > 0.28 ? 'WIN' : (hitLiq1 ? 'BE' : 'LOSS');
              break;
            }
            if (!hitLiq1 && fut.low <= liq1) {
              hitLiq1 = true;
              realizedPctWeighted += 0.25 * (((entry - liq1) / entry) * 100);
              remainingWeight -= 0.25;
              if (beStopPrice < activeStop) activeStop = beStopPrice;
            }
            if (surfMode === 'LIQ_TARGETS' && hitLiq1 && fut.low <= liq2) {
              realizedPctWeighted += remainingWeight * (((entry - liq2) / entry) * 100);
              remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
            }
            if (fut.low <= target) {
              realizedPctWeighted += remainingWeight * (((entry - target) / entry) * 100);
              remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
            }
            if (hitLiq1) {
              if (!hitLiq2 && fut.low <= liq2) {
                hitLiq2 = true;
                const lockProf = entry - (entry - liq1) * 0.85;
                if (lockProf < activeStop) activeStop = lockProf;
              }
              if (surfMode === 'HL_TRAIL' && fut.newPivotHigh && fut.newPivotHigh < entry) {
                const structTrail = fut.newPivotHigh + fut.atr * 0.18;
                if (structTrail < activeStop && structTrail > fut.close) activeStop = structTrail;
              } else if (surfMode === 'EMA21_TRAIL' && favMoveR >= 2.0 && fut.close > fut.ema21) {
                realizedPctWeighted += remainingWeight * (((entry - fut.close) / entry) * 100);
                remainingWeight = 0; exitIdx = k;
                outcome = realizedPctWeighted > 0.25 ? 'WIN' : 'BE';
                break;
              }
            }
          }
        }

        if (remainingWeight > 0) {
          const lastBar = features[Math.min(features.length - 1, horizon - 1)];
          const openLegPct = side === 'LONG' ? ((lastBar.close - entry) / entry) * 100 : ((entry - lastBar.close) / entry) * 100;
          realizedPctWeighted += remainingWeight * openLegPct;
          if (horizon < features.length) {
            exitIdx = horizon - 1;
            outcome = realizedPctWeighted > 0.28 ? 'WIN' : (realizedPctWeighted >= -0.15 ? 'BE' : 'LOSS');
          }
        }

        const resultPct = Number((realizedPctWeighted - FEE_SLIP_PCT).toFixed(2));
        if (outcome !== 'OPEN') lastExitIdx = Math.max(i + 1, Math.min(exitIdx, i + 18));

        if (outcome === 'WIN') {
          wins++; grossWinPct += Math.max(0, resultPct);
          if (resultPct > maxWavePct) maxWavePct = resultPct;
          if (i >= oosSplitIdx) { oosWins++; oosNetPct += resultPct; }
        } else if (outcome === 'LOSS') {
          losses++; grossLossPct += Math.abs(Math.min(0, resultPct));
          if (i >= oosSplitIdx) { oosLosses++; oosNetPct += resultPct; }
        } else if (outcome === 'BE') {
          scratches++;
          if (i >= oosSplitIdx) oosNetPct += resultPct;
        }

        if (outcome !== 'OPEN') {
          netReturnPct += resultPct;
          equityCurve += resultPct;
          if (equityCurve > peakEquity) peakEquity = equityCurve;
          const dd = peakEquity - equityCurve;
          if (dd > maxDrawdownPct) maxDrawdownPct = dd;
        }

        const setupTag = (f.tpsJumpRatio >= 2.0 || f.trdLvl >= 3) ? `IGN ${f.tpsJumpRatio.toFixed(1)}x` : 'IGN';
        signals.push({
          idx: i, time: f.time, exitTime: features[exitIdx]?.time || f.time,
          side, setupTag, entry, stop, liq1, liq2, target, outcome, resultPct, featureSnap: f
        });
      }

      const closedCount = wins + losses;
      const totalExec = wins + losses + scratches;
      const winRate = closedCount > 0 ? Math.round((wins / closedCount) * 100) : 0;
      const profitFactor = grossLossPct > 0.05 ? Number((grossWinPct / grossLossPct).toFixed(2)) : (grossWinPct > 0 ? 9.9 : 0);
      const samplePenalty = totalExec < 3 ? -35 : (totalExec < 5 ? -12 : 0);
      const rankScore = Number((netReturnPct * 1.45 + winRate * 0.45 + Math.min(5, profitFactor) * 8 + oosNetPct * 0.8 - maxDrawdownPct * 1.15 + samplePenalty).toFixed(1));

      return {
        id: strategy.id, strategy, signals,
        stats: {
          wins, losses, scratches, totalExec, winRate,
          oosNetPct: Number(oosNetPct.toFixed(2)),
          netReturnPct: Number(netReturnPct.toFixed(2)),
          maxWavePct: Number(maxWavePct.toFixed(2)),
          maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
          profitFactor, rankScore
        }
      };
    }

    function buildLiveStatusForStrategy(stratResult, features) {
      const f = features[features.length - 1];
      if (!f || !stratResult) return null;
      const eas = STATE.eassetsMap[STATE.symbol] || null;
      const easOi4h = readEassetsVal(eas, 'oi_trend', '4h');
      const easLsr5m = readEassetsVal(eas, 'lsr_trend', '5m');
      const easTps1m = readEassetsVal(eas, 'trades_second', '1m');
      const easExpBtc = readEassetsVal(eas, 'exp_btc', STATE.tf);

      const p1 = Math.min(25, f.p1L + (easOi4h !== null && easOi4h > 0 ? 4 : 0));
      const p2 = Math.min(25, f.p2L + (easLsr5m !== null && easLsr5m < 0 ? 4 : 0));
      const p3 = Math.min(25, f.p3L + (easTps1m !== null && easTps1m > 15 ? 3 : 0));
      const p4 = Math.min(25, f.p4L + (easExpBtc !== null && easExpBtc > 0 ? 4 : 0));
      const scoreLong = Math.min(100, p1 + p2 + p3 + p4);

      const directSide = stratResult.strategy.check(f);
      const preferredSide = directSide || (STATE.aiMode === 'IGNITION_LONG' ? 'LONG' : (scoreLong >= f.ignitionScoreShort ? 'LONG' : 'SHORT'));
      const mapped = stratResult.strategy.calcLevels(f, preferredSide, true);

      const planObj = {
        ...mapped,
        side: preferredSide,
        stopLabel: stratResult.strategy.stopLabel,
        rrLabel: `${mapped.maxLabel} (${((Math.abs(mapped.target - mapped.entry) / mapped.risk)).toFixed(1)}R)`
      };

      const reasons = [];
      if (f.oiGreenBull || (easOi4h !== null && easOi4h > 0)) reasons.push('🟢 OI Entrando / Trend Verde');
      if (f.lsrGreenBull || (easLsr5m !== null && easLsr5m < 0)) reasons.push('🟢 LSR Caindo / Trend Verde');
      if (f.hftIgnited) reasons.push(`⚡ TPS ${f.tpsJumpRatio.toFixed(1)}x (Lvl ${f.trdLvl})`);
      if (f.exp > 0 && (STATE.symbol === 'BTCUSDT' || f.expBtc > 0)) reasons.push('💪 Forte vs BTC & USD');
      reasons.push(f.distFromBaseAtr <= 2.5 ? '🎯 Início da Onda' : '⚠️ Afastado da Base');

      return {
        isRefined: Boolean(stratResult.strategy.isRefined),
        strategyName: stratResult.strategy.name,
        scoreLong,
        pillars: { p1, p2, p3, p4 },
        directTrigger: Boolean(directSide),
        livePlan: directSide ? planObj : null,
        tacticalPlan: !directSide ? planObj : null,
        reasons
      };
    }

    function applySelectedStrategyResult(res, features) {
      if (!res) return;
      STATE.aiSelectedStratId = res.id;
      STATE.aiSignals = res.signals.slice(-36);
      STATE.aiStats = res.stats;
      STATE.aiCurrent = buildLiveStatusForStrategy(res, features);

      const pill = document.getElementById('ai-verdict-pill');
      if (pill) {
        pill.classList.toggle('hidden', !(STATE.aiAnalyzed && STATE.showAi));
        const st = res.stats;
        const statusTxt = STATE.aiCurrent?.directTrigger
          ? `🚀 IGNIÇÃO ATIVA (${STATE.aiCurrent.livePlan.side})`
          : `⏳ Aguardando Ignição (${STATE.aiCurrent?.scoreLong || 0}/100)`;
        pill.innerHTML = `<strong class="text-[#00d992]">${statusTxt}</strong> · Win ${st.winRate}% · Net ${st.netReturnPct >= 0 ? '+' : ''}${st.netReturnPct}%`;
      }

      syncAiToggleButton();
      applyChartMarkers();
      renderAiPriceLines();
      renderAiSidebar();
    }

    function runAiIgnitionOptimizer() {
      computeCandleIndicatorSeries();

      // Delega prioritariamente para o motor separado js/backtest-engine.js quando carregado
      if (window.EncryptosBacktestEngine) {
        const extRes = window.EncryptosBacktestEngine.runFullOptimization({
          symbol: STATE.symbol,
          tf: STATE.tf,
          mode: STATE.aiMode,
          candles: STATE.candles,
          btcCandles: STATE.btcCandles,
          oiPoints: STATE.oiPoints,
          lsrPoints: STATE.lsrPoints,
          timelineRows: STATE.timelineMap[STATE.symbol] || [],
          eassetsSnapshot: STATE.eassetsMap[STATE.symbol] || null,
          walls: STATE.walls,
          eqhEql: STATE.eqhEql,
          savedDnaSpecs: STATE.savedDnaSpecs
        });
        if (!extRes.ok) {
          showToast(extRes.reason || 'Velas insuficientes.', 'err');
          return;
        }
        STATE.aiStrategies = extRes.strategies;
        STATE.aiAnalyzed = true;
        STATE.showAi = true;
        STATE.aiRefinementReport = null;
        applySelectedStrategyResult(extRes.best, extRes.features);
        const sidebar = document.getElementById('right-sidebar');
        if (sidebar && window.innerWidth < 1024) {
          sidebar.classList.remove('hidden');
          sidebar.classList.add('flex');
        }
        showToast(`🚀 [Engine v${window.EncryptosBacktestEngine.VERSION}] ${extRes.strategies.length} modelos! Campeão: ${extRes.best.stats.netReturnPct >= 0 ? '+' : ''}${extRes.best.stats.netReturnPct}%`, 'ok');
        return;
      }

      const features = buildCandleFeatureMatrix();
      if (features.length < 35) {
        showToast('Velas insuficientes para testar ignições.', 'err');
        return;
      }

      const candidates = getCandidateStrategies(STATE.aiMode);
      const evaluated = candidates.map((st) => simulateStrategyBacktest(st, features));
      evaluated.sort((a, b) => b.stats.rankScore - a.stats.rankScore);

      STATE.aiStrategies = evaluated;
      STATE.aiAnalyzed = true;
      STATE.showAi = true;
      STATE.aiRefinementReport = null;

      const best = evaluated[0];
      applySelectedStrategyResult(best, features);

      const sidebar = document.getElementById('right-sidebar');
      if (sidebar && window.innerWidth < 1024) {
        sidebar.classList.remove('hidden');
        sidebar.classList.add('flex');
      }
      showToast(`🚀 ${evaluated.length} modelos testados! Campeão: ${best.stats.netReturnPct >= 0 ? '+' : ''}${best.stats.netReturnPct}% (${best.stats.winRate}% Win)`, 'ok');
    }

    function refineCurrentStrategyDna() {
      if (window.EncryptosBacktestEngine) {
        const extFeatures = window.EncryptosBacktestEngine.buildFeatureMatrix({
          symbol: STATE.symbol,
          tf: STATE.tf,
          candles: STATE.candles,
          btcCandles: STATE.btcCandles,
          oiPoints: STATE.oiPoints,
          lsrPoints: STATE.lsrPoints,
          timelineRows: STATE.timelineMap[STATE.symbol] || [],
          eassetsSnapshot: STATE.eassetsMap[STATE.symbol] || null
        });
        const cur = STATE.aiStrategies.find((s) => s.id === STATE.aiSelectedStratId) || STATE.aiStrategies[0];
        const refOut = window.EncryptosBacktestEngine.refineStrategyDna(cur, extFeatures, STATE.symbol);
        if (!refOut.ok) {
          showToast(refOut.reason, 'info');
          return;
        }
        STATE.aiRefinementReport = refOut.report;
        STATE.aiStrategies = [refOut.refined, ...STATE.aiStrategies.filter((x) => x.id !== refOut.refined.id)];
        applySelectedStrategyResult(refOut.refined, extFeatures);
        showToast(`🧬 DNA Refinado: ${refOut.refined.stats.winRate}% acerto (${refOut.refined.stats.netReturnPct >= 0 ? '+' : ''}${refOut.refined.stats.netReturnPct}%)!`, 'ok');
        return;
      }

      const features = buildCandleFeatureMatrix();
      const currentRes = STATE.aiStrategies.find((s) => s.id === STATE.aiSelectedStratId) || STATE.aiStrategies[0];
      if (!currentRes || features.length < 35) return;

      const winsList = currentRes.signals.filter((s) => s.outcome === 'WIN');
      const lossList = currentRes.signals.filter((s) => s.outcome === 'LOSS');
      if (!lossList.length) {
        showToast('Estratégia já está com 0 stops nesta janela!', 'ok');
        return;
      }

      const scoredGates = AI_ATOMIC_GATES.map((g) => {
        const winKeep = winsList.length ? winsList.filter((s) => g.test(s.featureSnap, s.side)).length / winsList.length : 0;
        const lossCut = lossList.filter((s) => !g.test(s.featureSnap, s.side)).length / lossList.length;
        return { gate: g, edge: lossCut * 1.25 - (1 - winKeep), winKeep, lossCut };
      }).filter((x) => x.winKeep >= 0.45 && x.lossCut >= 0.20).sort((a, b) => b.edge - a.edge);

      const catalog = getBaseRulesCatalog();
      const rulesMap = new Map(catalog.all.map((r) => [r.id, r]));
      const riskList = getRiskProfilesCatalog();
      const riskMap = new Map(riskList.map((r) => [r.pid, r]));

      const topGates = scoredGates.slice(0, 4).map((x) => x.gate.id);
      const comboCandidates = [];
      for (let i = 0; i < topGates.length; i++) {
        comboCandidates.push([topGates[i]]);
        for (let j = i + 1; j < topGates.length; j++) comboCandidates.push([topGates[i], topGates[j]]);
      }

      let bestRefined = null;
      for (const gateIds of comboCandidates) {
        for (const rp of riskList) {
          const spec = {
            id: `REF_${currentRes.strategy.ruleId}_${gateIds.join('_')}_${rp.pid}`,
            name: `🧬 Refinada (${gateIds.length} Filtros + ${rp.stopLabel})`,
            baseRuleId: currentRes.strategy.ruleId,
            gateIds,
            riskPid: rp.pid
          };
          const strat = buildStrategyFromDnaSpec(spec, rulesMap, riskMap);
          if (!strat) continue;
          const sim = simulateStrategyBacktest(strat, features);
          if (sim.stats.totalExec >= 2 && (!bestRefined || sim.stats.rankScore > bestRefined.stats.rankScore)) bestRefined = sim;
        }
      }

      if (!bestRefined) {
        showToast('Nenhum filtro adicional superou o retorno atual.', 'info');
        return;
      }

      STATE.aiRefinementReport = {
        beforeWins: currentRes.stats.wins, beforeLosses: currentRes.stats.losses,
        beforeWinRate: currentRes.stats.winRate, beforeNet: currentRes.stats.netReturnPct,
        afterWins: bestRefined.stats.wins, afterLosses: bestRefined.stats.losses,
        afterWinRate: bestRefined.stats.winRate, afterNet: bestRefined.stats.netReturnPct,
        addedTags: (bestRefined.strategy.dnaSpec?.gateIds || []).map((id) => AI_GATE_MAP.get(id)?.label).filter(Boolean)
      };

      STATE.aiStrategies = [bestRefined, ...STATE.aiStrategies.filter((x) => x.id !== bestRefined.id)];
      applySelectedStrategyResult(bestRefined, features);
      showToast(`🧬 Estratégia refinada: ${bestRefined.stats.winRate}% acerto (${bestRefined.stats.netReturnPct >= 0 ? '+' : ''}${bestRefined.stats.netReturnPct}%)!`, 'ok');
    }

    function saveCurrentDnaSpec() {
      const cur = STATE.aiStrategies.find((s) => s.id === STATE.aiSelectedStratId);
      if (!cur || !cur.strategy.dnaSpec) {
        showToast('Refine uma estratégia primeiro para salvar seu DNA.', 'info');
        return;
      }
      const spec = { ...cur.strategy.dnaSpec, isSavedDna: true };
      if (!STATE.savedDnaSpecs.some((x) => x.id === spec.id)) {
        STATE.savedDnaSpecs.unshift(spec);
        STATE.savedDnaSpecs = STATE.savedDnaSpecs.slice(0, 8);
        try { localStorage.setItem('eq_tv_saved_dna_v1', JSON.stringify(STATE.savedDnaSpecs)); } catch (_) {}
      }
      showToast('💾 DNA salvo para todas as moedas!', 'ok');
    }

    function copyTacticalOrderPlan() {
      const plan = STATE.aiCurrent?.livePlan || STATE.aiCurrent?.tacticalPlan;
      if (!plan) return;
      const capital = 10000;
      const unitRisk = Math.abs(plan.entry - plan.stop) + plan.entry * 0.0015;
      const qty = Math.min((capital * 0.005) / Math.max(1e-9, unitRisk), (capital * 3.0) / plan.entry);
      const qtyFmt = plan.entry >= 100 ? qty.toFixed(3) : plan.entry >= 1 ? qty.toFixed(2) : qty.toFixed(0);

      try {
        localStorage.setItem('eq5_pending_4d_order', JSON.stringify({
          symbol: STATE.symbol, tf: STATE.tf, side: plan.side,
          entry: Number(fmtPrice(plan.entry)), stop: Number(fmtPrice(plan.stop)),
          liq1: Number(fmtPrice(plan.liq1)), liq2: Number(fmtPrice(plan.liq2)),
          target: Number(fmtPrice(plan.target)), qty: Number(qtyFmt), ts: Date.now()
        }));
      } catch (_) {}

      const text = [
        `🚀 PLANO IGNIÇÃO & SURF — ${STATE.symbol} (${STATE.tf.toUpperCase()})`,
        `Direção: ${plan.side} | Lote (0.5% risco pós-taxas): ${qtyFmt}`,
        `Entrada Início da Onda: $${fmtPrice(plan.entry)}`,
        `Stop Estrutural: $${fmtPrice(plan.stop)}`,
        `Liq 1 (25% + BE): $${fmtPrice(plan.liq1)} (${plan.liq1Label})`,
        `Liq 2 (Pool/Parede): $${fmtPrice(plan.liq2)} (${plan.liq2Label})`,
        `Surf Máximo: $${fmtPrice(plan.target)} (${plan.maxLabel})`
      ].join('\n');

      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast('📋 Plano copiado!', 'ok')).catch(() => {});
      } else {
        showToast('Plano salvo para o Terminal!', 'ok');
      }
    }

    function renderAiSidebar() {
      const box = document.getElementById('side-panel-ai');
      if (!box) return;

      if (!STATE.aiAnalyzed || !STATE.aiStats || !STATE.aiCurrent) {
        box.innerHTML = `
          <div class="bg-[#171e28] border border-[#202938] rounded-xl p-3 space-y-2.5">
            <div class="flex items-center justify-between">
              <span class="text-[#00d992] font-bold text-xs">🚀 Ignição &amp; Surf (Sem Wyckoff)</span>
              <span class="text-[10px] text-[#7c8b9e]">${STATE.candles.length || STATE.candleLimit}v</span>
            </div>
            <p class="text-[11px] text-[#7c8b9e] leading-relaxed">
              Pega a transição explosiva no início: <strong class="text-white">OI entrando (verde) + LSR caindo + salto de TPS/Trades Lvl + Forte vs BTC e USD</strong>. Depois da entrada, mapeia estrutura e liquidez para surfar a onda.
            </p>
            <div class="grid grid-cols-2 gap-1.5 text-[10px]">
              <button type="button" data-ai-mode="IGNITION_LONG" class="py-1.5 rounded-lg border font-bold ${STATE.aiMode === 'IGNITION_LONG' ? 'bg-[#00d992]/20 text-[#00d992] border-[#00d992]/50' : 'bg-[#090c10] text-[#7c8b9e] border-[#202938]'}">🚀 Só Explosão Long</button>
              <button type="button" data-ai-mode="IGNITION_BOTH" class="py-1.5 rounded-lg border font-bold ${STATE.aiMode === 'IGNITION_BOTH' ? 'bg-[#38bdf8]/20 text-[#38bdf8] border-[#38bdf8]/50' : 'bg-[#090c10] text-[#7c8b9e] border-[#202938]'}">⚡ Long + Short</button>
            </div>
            <div class="flex items-center justify-between gap-1 text-[10px]">
              <span class="text-[#7c8b9e]">Histórico:</span>
              <div class="flex gap-1">
                ${[300, 500, 1000].map((n) => `<button type="button" data-candle-lim="${n}" class="px-2 py-0.5 rounded border ${STATE.candleLimit === n ? 'bg-[#11161d] text-[#38bdf8] border-[#38bdf8]/50 font-bold' : 'bg-[#090c10] text-[#7c8b9e] border-[#202938]'}">${n}v</button>`).join('')}
              </div>
            </div>
            <button type="button" id="btn-side-run-ai" class="w-full py-2 rounded-xl bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-xs shadow-lg">
              🤖 Ler Transições &amp; Testar Surf
            </button>
          </div>
        `;
        return;
      }

      const cur = STATE.aiCurrent;
      const st = STATE.aiStats;
      const plan = cur.livePlan || cur.tacticalPlan;
      const p = cur.pillars;
      const refRep = STATE.aiRefinementReport;

      box.innerHTML = `
        <div class="flex items-center justify-between gap-1">
          <div class="flex gap-1 text-[10px]">
            <button type="button" data-ai-mode="IGNITION_LONG" class="px-2 py-1 rounded-lg border font-bold ${STATE.aiMode === 'IGNITION_LONG' ? 'bg-[#00d992]/20 text-[#00d992] border-[#00d992]/50' : 'bg-[#090c10] text-[#7c8b9e] border-[#202938]'}">🚀 Só Long</button>
            <button type="button" data-ai-mode="IGNITION_BOTH" class="px-2 py-1 rounded-lg border font-bold ${STATE.aiMode === 'IGNITION_BOTH' ? 'bg-[#38bdf8]/20 text-[#38bdf8] border-[#38bdf8]/50' : 'bg-[#090c10] text-[#7c8b9e] border-[#202938]'}">⚡ L &amp; S</button>
          </div>
          <div class="flex gap-1 text-[10px]">
            ${[300, 500, 1000].map((n) => `<button type="button" data-candle-lim="${n}" class="px-1.5 py-1 rounded border ${STATE.candleLimit === n ? 'bg-[#171e28] text-[#38bdf8] border-[#38bdf8]/50 font-bold' : 'bg-[#090c10] text-[#7c8b9e] border-[#202938]'}">${n}v</button>`).join('')}
          </div>
        </div>

        <div class="bg-[#171e28] border ${cur.directTrigger ? 'border-[#00d992]' : 'border-[#202938]'} rounded-xl p-2.5 space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-bold text-xs ${cur.directTrigger ? 'text-[#00d992]' : 'text-white'}">
              ${cur.directTrigger ? `🚀 IGNIÇÃO ATIVA (${plan.side})` : '⏳ Monitorando Início de Onda'}
            </span>
            <span class="px-2 py-0.5 rounded bg-[#090c10] text-[#00d992] font-bold text-[11px]">${cur.scoreLong}/100</span>
          </div>
          <div class="grid grid-cols-4 gap-1 text-[9px] text-center">
            <div class="bg-[#090c10] rounded p-1 border border-[#202938]"><div class="text-[#7c8b9e]">OI↑</div><strong class="${p.p1 >= 16 ? 'text-[#00d992]' : 'text-[#7c8b9e]'}">${p.p1}/25</strong></div>
            <div class="bg-[#090c10] rounded p-1 border border-[#202938]"><div class="text-[#7c8b9e]">LSR↓</div><strong class="${p.p2 >= 16 ? 'text-[#00d992]' : 'text-[#7c8b9e]'}">${p.p2}/25</strong></div>
            <div class="bg-[#090c10] rounded p-1 border border-[#202938]"><div class="text-[#7c8b9e]">TPS/Lvl</div><strong class="${p.p3 >= 15 ? 'text-[#38bdf8]' : 'text-[#7c8b9e]'}">${p.p3}/25</strong></div>
            <div class="bg-[#090c10] rounded p-1 border border-[#202938]"><div class="text-[#7c8b9e]">BTC/USD</div><strong class="${p.p4 >= 16 ? 'text-[#f5b700]' : 'text-[#7c8b9e]'}">${p.p4}/25</strong></div>
          </div>
          <div class="flex flex-wrap gap-1">
            ${cur.reasons.map((r) => `<span class="px-1.5 py-0.5 rounded bg-[#090c10] text-[9.5px] text-[#edf2f7] border border-[#202938]">${r}</span>`).join('')}
          </div>
        </div>

        <div class="bg-[#171e28] border border-[#202938] rounded-xl p-2.5 space-y-2">
          <div class="text-[10px] font-bold text-[#38bdf8] truncate">${cur.strategyName}</div>
          <div class="grid grid-cols-3 gap-1.5 text-center bg-[#090c10] rounded-lg p-2 border border-[#202938]">
            <div><div class="text-[9px] text-[#7c8b9e]">Win (BE:${st.scratches})</div><div class="text-xs font-bold text-[#00d992]">${st.winRate}% (${st.wins}W/${st.losses}L)</div></div>
            <div><div class="text-[9px] text-[#7c8b9e]">Retorno Líq.</div><div class="text-xs font-bold ${st.netReturnPct >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${st.netReturnPct >= 0 ? '+' : ''}${st.netReturnPct}%</div></div>
            <div><div class="text-[9px] text-[#7c8b9e]">Maior Onda</div><div class="text-xs font-bold text-[#f5b700]">+${st.maxWavePct}%</div></div>
          </div>
          <div class="flex items-center justify-between text-[9.5px] text-[#7c8b9e]">
            <span>PF: <strong class="text-white">${st.profitFactor}</strong> · DD: <strong class="text-[#ff4d6d]">-${st.maxDrawdownPct}%</strong></span>
            <span>OOS (30%): <strong class="${st.oosNetPct >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${st.oosNetPct >= 0 ? '+' : ''}${st.oosNetPct}%</strong></span>
          </div>
          <div class="flex gap-1.5 pt-0.5">
            <button type="button" id="btn-refine-dna" class="flex-1 py-1.5 px-2 rounded-lg bg-[#c084fc]/20 hover:bg-[#c084fc]/30 border border-[#c084fc]/50 text-[#e9d5ff] font-bold text-[10px] transition">
              🧬 Refinar (${st.wins}W vs ${st.losses}L)
            </button>
            ${cur.isRefined ? `<button type="button" id="btn-save-dna" class="py-1.5 px-2.5 rounded-lg bg-[#00d992]/20 border border-[#00d992]/40 text-[#00d992] font-bold text-[10px]">💾 DNA</button>` : ''}
          </div>
          ${refRep ? `
            <div class="bg-[#090c10] border border-[#c084fc]/40 rounded-lg p-2 text-[9.5px] space-y-1">
              <div class="text-[#c084fc] font-bold">Raio-X Antes ➔ Depois:</div>
              <div>${refRep.beforeWinRate}% (${refRep.beforeWins}W/${refRep.beforeLosses}L, ${refRep.beforeNet}%) ➔ <strong class="text-[#00d992]">${refRep.afterWinRate}% (${refRep.afterWins}W/${refRep.afterLosses}L, ${refRep.afterNet >= 0 ? '+' : ''}${refRep.afterNet}%)</strong></div>
              <div class="text-[#7c8b9e]">Filtros: ${refRep.addedTags.join(' + ')}</div>
            </div>
          ` : ''}
        </div>

        ${plan ? `
          <div class="bg-[#171e28] border border-[#202938] rounded-xl p-2.5 space-y-1.5">
            <div class="flex items-center justify-between text-[10px]">
              <span class="font-bold text-[#f5b700]">🌊 Mapa Pós-Entrada (Surf Liquidez)</span>
              <span class="text-[#7c8b9e]">${plan.side}</span>
            </div>
            <div class="space-y-1 text-[10px] bg-[#090c10] rounded-lg p-2 border border-[#202938]">
              <div class="flex justify-between"><span>Entrada Ignição:</span><strong class="text-white">$${fmtPrice(plan.entry)}</strong></div>
              <div class="flex justify-between"><span>Stop Estrutural:</span><strong class="text-[#ff4d6d]">$${fmtPrice(plan.stop)}</strong></div>
              <div class="flex justify-between"><span>🛡️ Liq 1 (25% + BE):</span><strong class="text-[#38bdf8]">$${fmtPrice(plan.liq1)}</strong></div>
              <div class="flex justify-between"><span>🧲 Liq 2 (Pool/Book):</span><strong class="text-[#f5b700]">$${fmtPrice(plan.liq2)}</strong></div>
              <div class="flex justify-between"><span>🌊 Alvo Surf Máx:</span><strong class="text-[#c084fc]">$${fmtPrice(plan.target)}</strong></div>
            </div>
            <button type="button" id="btn-copy-ai-order" class="w-full py-2 rounded-lg bg-[#f5b700] hover:opacity-95 text-[#090c10] font-extrabold text-[11px]">
              📋 Copiar Plano p/ Surfar Onda
            </button>
          </div>
        ` : ''}

        <div class="space-y-1">
          <div class="text-[10px] font-semibold text-[#7c8b9e]">Top 5 Modelos Testados:</div>
          ${STATE.aiStrategies.slice(0, 5).map((item, idx) => `
            <button type="button" data-strat-id="${item.id}" class="w-full text-left p-2 rounded-lg border transition ${item.id === STATE.aiSelectedStratId ? 'bg-[#171e28] border-[#00d992]/60' : 'bg-[#090c10] border-[#202938] hover:border-[#38bdf8]/40'}">
              <div class="flex items-center justify-between text-[10px]">
                <span class="font-bold text-white truncate">#${idx + 1} ${item.strategy.name}</span>
                <strong class="${item.stats.netReturnPct >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'} shrink-0 ml-1">${item.stats.netReturnPct >= 0 ? '+' : ''}${item.stats.netReturnPct}%</strong>
              </div>
              <div class="text-[9.5px] text-[#7c8b9e] flex justify-between mt-0.5">
                <span>${item.strategy.stopLabel}</span>
                <span>Win ${item.stats.winRate}% (${item.stats.wins}W/${item.stats.losses}L)</span>
              </div>
            </button>
          `).join('')}
        </div>
      `;
    }

    /* ---------------------------------------------------------------------
     * F. EASSETS / TIMELINE 1M + 11 SUB-PAINÉIS SINCRONIZADOS
     * --------------------------------------------------------------------- */
    function readEassetsVal(symObj, baseKey, tf) {
      if (!symObj || typeof symObj !== 'object') return null;
      if (baseKey.includes(':') && symObj[baseKey] !== undefined && symObj[baseKey] !== null) {
        const raw = symObj[baseKey];
        const v = Array.isArray(raw) ? raw[raw.length - 1] : raw;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      }
      const tfMap = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D', '1D': '1D' };
      const mapped = tfMap[tf] || tf || '5m';
      const candidates = [`${baseKey}:${mapped}`, `${baseKey}:${tf}`, `${baseKey}:5m`, `${baseKey}:1m`, `${baseKey}:4h`, baseKey];
      for (const ck of candidates) {
        if (symObj[ck] !== undefined && symObj[ck] !== null) {
          const v = symObj[ck];
          const last = Array.isArray(v) ? v[v.length - 1] : v;
          const n = Number(last);
          if (Number.isFinite(n)) return n;
        }
      }
      return null;
    }

    function ingestTimelinePack(pack) {
      if (!pack || !Array.isArray(pack.rows) || !pack.rows.length) return false;
      const sym = normSym(pack.symbol || STATE.symbol);
      const mapByTime = new Map();
      for (const r of STATE.timelineMap[sym] || []) {
        if (r && Number.isFinite(r.time)) mapByTime.set(r.time, r);
      }
      for (const r of pack.rows) {
        if (r && Number.isFinite(r.time) && Number.isFinite(r.price)) mapByTime.set(r.time, r);
      }
      STATE.timelineMap[sym] = Array.from(mapByTime.values()).sort((a, b) => a.time - b.time);

      if (sym === STATE.symbol && STATE.candles.length) {
        computeCandleIndicatorSeries();
        computeTimelineFlipMarkers();
        applyChartMarkers();
        renderIndicatorSubPanes();
        renderSignalsSidebar();
      }
      showToast(`⚡ Timeline ${sym}: ${STATE.timelineMap[sym].length} min sincronizados!`, 'ok');
      return true;
    }

    function parseRawTimelineTextLines(rawText) {
      const lines = String(rawText || '').split(/\r?\n/);
      const rows = [];
      const dtRe = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;
      const parseNum = (tk) => {
        if (!tk) return NaN;
        const m = String(tk).replace(/,/g, '').replace(/%/g, '').match(/^([+−-]?\d+(?:\.\d+)?)([kKmMbB])?$/);
        if (!m) return NaN;
        const n = parseFloat(m[1].replace('−', '-'));
        const u = (m[2] || '').toLowerCase();
        return u === 'b' ? n * 1e9 : u === 'm' ? n * 1e6 : u === 'k' ? n * 1e3 : n;
      };

      for (const ln of lines) {
        const m = ln.match(dtRe);
        if (!m) continue;
        const dtStr = m[1];
        const tsSec = Math.floor(new Date(dtStr.replace(/\//g, '-').replace(/\s+/, 'T')).getTime() / 1000);
        if (!Number.isFinite(tsSec)) continue;
        const after = ln.slice(ln.indexOf(dtStr) + dtStr.length);
        const chgM = after.match(/([+−-]?\d+(?:\.\d+)?)%/);
        const chgPct = chgM ? parseFloat(chgM[1].replace('−', '-')) : 0;
        const emaDir = /[⌃^▲↑]/.test(after) ? 1 : /[⌄∨▼↓]/.test(after) ? -1 : 0;
        const tks = after.replace(/([+−-]?\d+(?:\.\d+)?)%/g, ' ').replace(/[⌃^▲↑⌄∨▼↓—–■▪]/g, ' ').trim().split(/\s+/);
        const nums = tks.map((t) => ({ raw: t, val: parseNum(t) })).filter((x) => Number.isFinite(x.val));
        if (nums.length < 6) continue;
        const hasLvl = nums.length >= 7 && nums[2].val >= 1 && nums[2].val <= 20 && !/[kKmMbB]/.test(nums[2].raw);
        const off = hasLvl ? 1 : 0;
        rows.push({
          time: tsSec, dt: dtStr, price: nums[0].val, chgPct, emaDir,
          trades: nums[1]?.val ?? 0, trdLvl: hasLvl ? nums[2].val : 0,
          trdMin: nums[2 + off]?.val ?? 0, tps: nums[3 + off]?.val ?? 0,
          rsi: nums[4 + off]?.val ?? 50, exp: nums[5 + off]?.val ?? 0,
          expBtc: nums[6 + off]?.val ?? 0, rangeLvl: 0
        });
      }
      return rows;
    }

    function ingestEassetsJson(rawInput) {
      if (!rawInput) return false;
      let parsed = null;
      if (typeof rawInput === 'string') {
        const trimmed = rawInput.trim();
        try {
          parsed = JSON.parse(trimmed);
        } catch (_) {
          const tlRows = parseRawTimelineTextLines(trimmed);
          if (tlRows.length > 0) return ingestTimelinePack({ __timeline: true, symbol: STATE.symbol, rows: tlRows });
          showToast('Formato inválido. Cole o JSON do eAssets ou texto do Timeline.', 'err');
          return false;
        }
      } else if (typeof rawInput === 'object') {
        parsed = rawInput;
      }

      if (!parsed || typeof parsed !== 'object') return false;
      if (parsed.__timeline || Array.isArray(parsed.rows)) return ingestTimelinePack(parsed);

      const container = (parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) ? parsed.data : parsed;
      const skip = new Set(['manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope', 'symbols', 'limit', 'meta']);
      let count = 0;
      for (const [k, v] of Object.entries(container)) {
        if (skip.has(k.toLowerCase()) || !v || typeof v !== 'object') continue;
        const sym = normSym(k);
        if (!sym) continue;
        STATE.eassetsMap[sym] = v;
        count++;
      }

      if (!count) return false;
      STATE.eassetsMeta = { count, ts: parsed.timestamp || new Date().toISOString() };
      const badge = document.getElementById('eassets-count-badge');
      if (badge) badge.textContent = `(${Object.keys(STATE.eassetsMap).length})`;

      computeCandleIndicatorSeries();
      computeTimelineFlipMarkers();
      applyChartMarkers();
      renderEassetsChartOverlay();
      renderIndicatorSubPanes();
      renderWatchlist();
      showToast(`✅ eAssets sincronizado (${count} moedas)! Toque em "🤖 Ler com IA".`, 'ok');
      return true;
    }

    function renderEassetsToggleButtons() {
      const bar = document.getElementById('eassets-toggles-bar');
      if (!bar) return;
      bar.innerHTML = EASSETS_METRICS.map((m) => {
        const on = Boolean(STATE.eassetsToggles[m.key]);
        const cls = on ? m.color : 'text-[#7c8b9e] border-[#202938] bg-[#090c10]';
        return `<button type="button" data-eas-key="${m.key}" class="px-2 py-1 rounded-lg border transition ${cls}">${m.label}</button>`;
      }).join('');
    }

    function renderEassetsChartOverlay() {
      const hud = document.getElementById('eassets-chart-hud');
      if (!hud) return;
      const symObj = STATE.eassetsMap[STATE.symbol];
      if (!STATE.showHud || !symObj) {
        hud.classList.add('hidden');
        return;
      }
      hud.classList.remove('hidden');
      const pills = [];
      for (const m of EASSETS_METRICS) {
        if (!STATE.eassetsToggles[m.key]) continue;
        let val = null;
        if (m.key === 'daily') val = readEassetsVal(symObj, 'price_change', '1d');
        else if (m.key === 'oi') val = readEassetsVal(symObj, 'oi_trend', STATE.tf);
        else val = readEassetsVal(symObj, m.key, STATE.tf);
        if (val !== null) pills.push(`<span class="px-2 py-0.5 rounded border backdrop-blur-md ${m.color}">${m.label}: <strong>${fmtNum(val, 2, true)}</strong></span>`);
      }
      hud.innerHTML = `<div class="flex flex-wrap gap-1">${pills.join('')}</div>`;
    }

    function calcRsiSeries(candles, period = 14) {
      const out = [];
      if (!candles.length) return out;
      let avgGain = 0, avgLoss = 0;
      for (let i = 0; i < candles.length; i++) {
        if (i === 0) { out.push({ time: candles[i].time, value: 50 }); continue; }
        const diff = candles[i].close - candles[i - 1].close;
        const gain = diff > 0 ? diff : 0;
        const loss = diff < 0 ? -diff : 0;
        if (i <= period) {
          avgGain = (avgGain * (i - 1) + gain) / i;
          avgLoss = (avgLoss * (i - 1) + loss) / i;
        } else {
          avgGain = (avgGain * (period - 1) + gain) / period;
          avgLoss = (avgLoss * (period - 1) + loss) / period;
        }
        const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
        out.push({ time: candles[i].time, value: Number((100 - 100 / (1 + rs)).toFixed(2)) });
      }
      return out;
    }

    function computeCandleIndicatorSeries() {
      const c = STATE.candles;
      if (!c || c.length < 5) { STATE.computedSeries = {}; return; }

      const tfSecMap = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
      const tfSec = tfSecMap[STATE.tf] || 900;

      const e9 = calcEma(c, 9);
      const e21 = calcEma(c, 21);
      const e50 = calcEma(c, 50);
      const e100 = calcEma(c, 100);
      const rsiArr = calcRsiSeries(c, 14);

      const btcByTime = new Map();
      for (const b of STATE.btcCandles || []) btcByTime.set(b.time, b.close);
      let lastBtc = STATE.btcCandles?.[0]?.close || 1;
      const ratioSeries = c.map((bar) => {
        if (btcByTime.has(bar.time)) lastBtc = btcByTime.get(bar.time);
        return { time: bar.time, close: STATE.symbol === 'BTCUSDT' ? bar.close : bar.close / Math.max(1e-9, lastBtc) };
      });
      const rEmaFast = calcEma(ratioSeries, 6);
      const rEmaSlow = calcEma(ratioSeries, 18);

      const emaTrendData = [], tpsData = [], trdMinData = [], trdLvlData = [];
      const expData = [], expBtcData = [], rangeData = [], oiData = [], lsrData = [], dailyData = [];

      let oiPtr = 0, lsrPtr = 0;
      const oiPts = STATE.oiPoints || [];
      const lsrPts = STATE.lsrPoints || [];

      for (let i = 0; i < c.length; i++) {
        const bar = c[i];
        const t = bar.time;

        let score = (bar.close > e9[i].value ? 2 : -2) + (e9[i].value > e21[i].value ? 2 : -2) + (e21[i].value > e50[i].value ? 1 : -1) + (e50[i].value > e100[i].value ? 1 : -1);
        emaTrendData.push({ time: t, value: score, color: score >= 2 ? '#00d992' : score <= -2 ? '#ff4d6d' : '#7c8b9e' });

        const rawTrades = bar.trades > 0 ? bar.trades : Math.round((bar.volume / Math.max(1e-9, bar.close)) * 0.25);
        const tps = Number((rawTrades / tfSec).toFixed(2));
        tpsData.push({ time: t, value: tps, color: bar.close >= bar.open ? 'rgba(56,189,248,0.75)' : 'rgba(255,77,109,0.65)' });
        trdMinData.push({ time: t, value: Math.round((rawTrades / tfSec) * 60) });

        let baseSum = 0, cnt = 0;
        for (let k = Math.max(0, i - 20); k < i; k++) { baseSum += tpsData[k].value; cnt++; }
        const baseTps = cnt > 0 ? Math.max(0.2, baseSum / cnt) : Math.max(0.2, tps);
        const ratio = tps / baseTps;
        const lvl = ratio >= 3.2 ? 5 : ratio >= 2.4 ? 4 : ratio >= 1.8 ? 3 : ratio >= 1.45 ? 2 : ratio >= 1.2 ? 1 : 0;
        trdLvlData.push({ time: t, value: lvl, color: lvl >= 3 ? '#f5b700' : lvl >= 1 ? '#38bdf8' : '#243042' });

        const expUsd = ((e9[i].value - e21[i].value) / Math.max(1e-9, e21[i].value)) * 1000;
        expData.push({ time: t, value: Number(expUsd.toFixed(2)), color: expUsd >= 0 ? '#00d992' : '#ff4d6d' });

        const expBtc = STATE.symbol === 'BTCUSDT' ? 0 : ((rEmaFast[i].value - rEmaSlow[i].value) / Math.max(1e-9, rEmaSlow[i].value)) * 1000;
        expBtcData.push({ time: t, value: Number(expBtc.toFixed(2)), color: expBtc >= 0 ? '#00d992' : '#ff4d6d' });

        if (i >= 20) {
          const w12 = c.slice(i - 12, i + 1);
          const w40 = c.slice(Math.max(0, i - 40), i + 1);
          const comp = (Math.max(...w12.map((x) => x.high)) - Math.min(...w12.map((x) => x.low))) / Math.max(1e-9, Math.max(...w40.map((x) => x.high)) - Math.min(...w40.map((x) => x.low)));
          const rLvl = comp <= 0.24 ? 5 : comp <= 0.34 ? 4 : comp <= 0.45 ? 3 : comp <= 0.58 ? 2 : comp <= 0.72 ? 1 : 0;
          rangeData.push({ time: t, value: rLvl, color: rLvl >= 5 ? '#ff4d6d' : rLvl === 4 ? '#fb923c' : '#475569' });
        } else {
          rangeData.push({ time: t, value: 0, color: '#475569' });
        }

        while (oiPtr + 1 < oiPts.length && oiPts[oiPtr + 1].time <= t + tfSec) oiPtr++;
        if (oiPts.length && oiPts[oiPtr].time <= t + tfSec * 2) oiData.push({ time: t, value: oiPts[oiPtr].value });

        while (lsrPtr + 1 < lsrPts.length && lsrPts[lsrPtr + 1].time <= t + tfSec) lsrPtr++;
        if (lsrPts.length && lsrPts[lsrPtr].time <= t + tfSec * 2) lsrData.push({ time: t, value: lsrPts[lsrPtr].value });

        const prevClose = c[Math.max(0, i - 1)].close;
        const chgBar = ((bar.close - prevClose) / Math.max(1e-9, prevClose)) * 100;
        dailyData.push({ time: t, value: Number(chgBar.toFixed(2)), color: chgBar >= 0 ? '#00d992' : '#ff4d6d' });
      }

      const symObj = STATE.eassetsMap[STATE.symbol];
      if (symObj && c.length > 0) {
        const lastIdx = c.length - 1;
        const ovTps = readEassetsVal(symObj, 'trades_second', STATE.tf);
        const ovLvl = readEassetsVal(symObj, 'trades_level', STATE.tf);
        const ovExp = readEassetsVal(symObj, 'exp', STATE.tf);
        const ovExpBtc = readEassetsVal(symObj, 'exp_btc', STATE.tf);
        const ovLsr = readEassetsVal(symObj, 'lsr', '5m');
        if (ovTps !== null) tpsData[lastIdx].value = ovTps;
        if (ovLvl !== null) trdLvlData[lastIdx].value = ovLvl;
        if (ovExp !== null) expData[lastIdx].value = ovExp;
        if (ovExpBtc !== null && STATE.symbol !== 'BTCUSDT') expBtcData[lastIdx].value = ovExpBtc;
        if (ovLsr !== null && lsrData.length) lsrData[lsrData.length - 1].value = ovLsr;
      }

      STATE.computedSeries = {
        ema_trend: { type: 'hist', label: 'EMA Trend (-6 a +6)', data: emaTrendData },
        rsi: { type: 'line', label: 'RSI (14)', color: '#c084fc', data: rsiArr },
        trades_second: { type: 'hist', label: 'Trades / Seg (TPS)', data: tpsData },
        trades_minute: { type: 'line', label: 'Trades / Min', color: '#38bdf8', data: trdMinData },
        trades_level: { type: 'hist', label: 'Trades Level (Spike HFT)', data: trdLvlData },
        exp: { type: 'hist', label: 'EXP USD (Inclinação)', data: expData },
        exp_btc: { type: 'hist', label: 'EXP BTC (Força vs BTC)', data: expBtcData },
        range_level: { type: 'hist', label: 'Range Level (R0–R5)', data: rangeData },
        lsr: { type: 'line', label: 'Long/Short Ratio (LSR)', color: '#ff4d6d', data: lsrData },
        oi: { type: 'line', label: 'Open Interest (USD)', color: '#00d992', data: oiData },
        daily: { type: 'hist', label: 'Variação % Vela', data: dailyData }
      };
    }

    function destroySubCharts() {
      STATE.subCharts.forEach((entry) => {
        try { entry.ro?.disconnect(); entry.chart.remove(); } catch (_) {}
      });
      STATE.subCharts.clear();
    }

    function renderIndicatorSubPanes() {
      const wrap = document.getElementById('eassets-subpanes-wrap');
      if (!wrap || !window.LightweightCharts) return;
      destroySubCharts();

      const activeKeys = EASSETS_METRICS.map((m) => m.key).filter((k) => STATE.eassetsToggles[k]);
      if (!STATE.showSubPanes || !activeKeys.length || !STATE.candles.length) {
        wrap.classList.add('hidden');
        wrap.innerHTML = '';
        return;
      }

      wrap.classList.remove('hidden');
      wrap.innerHTML = activeKeys.map((key) => {
        const cfg = STATE.computedSeries[key];
        if (!cfg || !cfg.data?.length) return '';
        const lastV = cfg.data[cfg.data.length - 1]?.value;
        const disp = key === 'oi' ? fmtUsd(lastV) : fmtNum(lastV, 2, false);
        return `
          <div class="px-3 py-1 bg-[#090c10]">
            <div class="flex items-center justify-between text-[10px] font-mono mb-0.5">
              <span class="font-semibold text-[#edf2f7]">${cfg.label}: <strong id="sub-val-${key}" class="text-[#38bdf8]">${disp}</strong></span>
              <button type="button" data-close-pane="${key}" class="text-[#7c8b9e] hover:text-white px-1">✕</button>
            </div>
            <div id="sub-mount-${key}" class="w-full h-[64px]"></div>
          </div>
        `;
      }).join('');

      const mainRange = STATE.chart?.timeScale().getVisibleLogicalRange();

      for (const key of activeKeys) {
        const cfg = STATE.computedSeries[key];
        const mount = document.getElementById(`sub-mount-${key}`);
        if (!cfg || !mount || !cfg.data.length) continue;

        const subChart = window.LightweightCharts.createChart(mount, {
          width: mount.clientWidth || 320,
          height: 64,
          layout: { background: { color: '#090c10' }, textColor: '#7c8b9e', fontFamily: '"JetBrains Mono", monospace', fontSize: 9 },
          grid: { vertLines: { color: 'rgba(32,41,56,0.25)' }, horzLines: { color: 'rgba(32,41,56,0.25)' } },
          rightPriceScale: { borderColor: '#202938', autoScale: true, scaleMargins: { top: 0.12, bottom: 0.12 } },
          timeScale: { visible: false },
          crosshair: { mode: window.LightweightCharts.CrosshairMode.Normal }
        });

        const series = cfg.type === 'hist'
          ? subChart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false })
          : subChart.addLineSeries({ color: cfg.color || '#38bdf8', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });

        series.setData(cfg.data);
        if (mainRange) {
          try { subChart.timeScale().setVisibleLogicalRange(mainRange); } catch (_) {}
        }

        subChart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
          if (STATE.isSyncingRange || !r || !STATE.chart) return;
          STATE.isSyncingRange = true;
          try { STATE.chart.timeScale().setVisibleLogicalRange(r); } catch (_) {}
          STATE.isSyncingRange = false;
        });

        const ro = typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(() => {
              if (mount.clientWidth > 0) subChart.applyOptions({ width: mount.clientWidth });
            })
          : null;
        ro?.observe(mount);

        STATE.subCharts.set(key, { chart: subChart, series, valByTime: new Map(cfg.data.map((d) => [d.time, d.value])), ro });
      }
    }

    function updateSubPanesReadoutAtTime(timeSec) {
      STATE.subCharts.forEach((entry, key) => {
        const el = document.getElementById(`sub-val-${key}`);
        if (!el || !entry.valByTime.has(timeSec)) return;
        const v = entry.valByTime.get(timeSec);
        el.textContent = key === 'oi' ? fmtUsd(v) : fmtNum(v, 2, false);
      });
    }

    /* ---------------------------------------------------------------------
     * G. FLUXO OI × LSR (500 PERÍODOS) + PAINÉIS LATERAIS
     * --------------------------------------------------------------------- */
    async function fetchDerivativesFlow(sym, tf) {
      const periodMap = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d' };
      const period = periodMap[tf] || '15m';

      const [oiRaw, lsrRaw, prem] = await Promise.all([
        fetchJson(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${period}&limit=500`),
        fetchJson(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${period}&limit=500`),
        fetchJson(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${sym}`)
      ]);

      STATE.fundingRate = prem && prem.lastFundingRate !== undefined ? parseFloat(prem.lastFundingRate) : null;

      STATE.oiPoints = Array.isArray(oiRaw)
        ? oiRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value))
        : [];

      STATE.lsrPoints = Array.isArray(lsrRaw)
        ? lsrRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value))
        : [];

      STATE.oiSeries = STATE.oiPoints.slice(-60).map((x) => x.value);
      STATE.lsrSeries = STATE.lsrPoints.slice(-60).map((x) => x.value);
    }

    function checkBtcRelativeStrength(sym, candles, btcCandles) {
      const badge = document.getElementById('hdr-btc-badge');
      STATE.btcHigherLow = false;
      if (!badge || sym === 'BTCUSDT' || !candles.length || !btcCandles.length) {
        badge?.classList.add('hidden');
        return;
      }
      const aSlice = candles.slice(-16);
      const bSlice = btcCandles.slice(-16);
      if (aSlice.length < 10 || bSlice.length < 10) { badge.classList.add('hidden'); return; }

      const altChg = (aSlice[aSlice.length - 1].close - aSlice[0].close) / aSlice[0].close;
      const btcChg = (bSlice[bSlice.length - 1].close - bSlice[0].close) / bSlice[0].close;
      if (altChg > btcChg + 0.004) {
        STATE.btcHigherLow = true;
        badge.textContent = `💪 +${((altChg - btcChg) * 100).toFixed(1)}% vs BTC`;
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }

    function drawFlowCanvas() {
      const wrap = document.getElementById('flow-panel-wrap');
      const canvas = document.getElementById('flow-canvas');
      const diag = document.getElementById('flow-diagnosis');
      if (!wrap || !canvas) return;

      wrap.classList.toggle('hidden', !STATE.showFlow);
      if (!STATE.showFlow) return;

      const rect = canvas.parentElement.getBoundingClientRect();
      const w = Math.max(240, rect.width || 320);
      const h = Math.max(60, rect.height || 74);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const oi = STATE.oiSeries;
      const lsr = STATE.lsrSeries;
      const vols = STATE.candles.slice(-60).map((c) => c.volume);
      const padL = 6, padR = 72, padT = 8, padB = 8;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      if (vols.length > 1) {
        const maxV = Math.max(...vols, 1);
        const bw = Math.max(2, (plotW / vols.length) * 0.65);
        for (let i = 0; i < vols.length; i++) {
          const bx = padL + (i / (vols.length - 1)) * plotW - bw / 2;
          const bh = (vols[i] / maxV) * (plotH * 0.52);
          ctx.fillStyle = vols[i] >= maxV * 0.68 ? 'rgba(56,189,248,0.45)' : 'rgba(36,48,66,0.55)';
          ctx.fillRect(bx, h - padB - bh, bw, bh);
        }
      }

      const drawCurve = (arr, color) => {
        if (!arr || arr.length < 2) return;
        const mn = Math.min(...arr), mx = Math.max(...arr), sp = mx - mn || 1;
        ctx.beginPath();
        for (let i = 0; i < arr.length; i++) {
          const x = padL + (i / (arr.length - 1)) * plotW;
          const y = padT + (1 - (arr[i] - mn) / sp) * plotH;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      };

      drawCurve(oi, '#00d992');
      drawCurve(lsr, '#ff4d6d');

      const oiPct = oi.length >= 4 && oi[oi.length - 4] > 0 ? ((oi[oi.length - 1] - oi[oi.length - 4]) / oi[oi.length - 4]) * 100 : 0;
      const lsrLast = lsr.length ? lsr[lsr.length - 1] : 0;
      const lsrPct = lsr.length >= 4 && lsr[lsr.length - 4] > 0 ? ((lsrLast - lsr[lsr.length - 4]) / lsr[lsr.length - 4]) * 100 : 0;

      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#00d992';
      ctx.fillText(`OI ${oiPct >= 0 ? '+' : ''}${oiPct.toFixed(2)}%`, w - padR + 4, 18);
      ctx.fillStyle = '#ff4d6d';
      ctx.fillText(`LSR ${lsrLast ? lsrLast.toFixed(2) : '--'}`, w - padR + 4, 34);

      if (diag) {
        if (oiPct > 0.08 && lsrPct < -0.05) {
          diag.innerHTML = `<span class="text-[#00d992]">🚀 IGNIÇÃO DE FLUXO: OI Entrando (+${oiPct.toFixed(2)}%) + LSR Caindo (${lsrPct.toFixed(2)}%)</span>`;
        } else if (oiPct < -0.2 && lsrLast >= 1.9) {
          diag.innerHTML = `<span class="text-[#ff4d6d]">🩸 RISCO LONG FLUSH: OI Caindo + Varejo Comprado (LSR ${lsrLast.toFixed(2)})</span>`;
        } else {
          diag.textContent = `OI: ${oi.length ? fmtUsd(oi[oi.length - 1]) : 'N/D'} (${oiPct >= 0 ? '+' : ''}${oiPct.toFixed(2)}%) · LSR: ${lsrLast ? lsrLast.toFixed(2) : 'N/D'}${STATE.fundingRate !== null ? ` · Fund: ${(STATE.fundingRate * 100).toFixed(4)}%` : ''}`;
        }
      }
    }

    function renderWallsSidebar(filtered) {
      const box = document.getElementById('side-panel-walls');
      if (!box) return;
      const asks = (filtered || []).filter((w) => w.side === 'ASK').sort((a, b) => b.usd - a.usd).slice(0, 8);
      const bids = (filtered || []).filter((w) => w.side === 'BID').sort((a, b) => b.usd - a.usd).slice(0, 8);

      box.innerHTML = `
        <div class="space-y-1.5">
          <div class="text-[10px] font-bold text-[#ff4d6d]">🔴 MAIORES PAREDES ACIMA (ALVOS)</div>
          ${asks.length ? asks.map((w) => `
            <div class="flex items-center justify-between bg-[#090c10] px-2.5 py-1.5 rounded-lg border border-[#202938]">
              <span>$${fmtPrice(w.price)} <span class="text-[#ff4d6d] text-[9.5px]">(+${w.distPct.toFixed(1)}%)</span> <span class="text-[#7c8b9e] text-[9px]">${w.mkt}</span></span>
              <strong class="text-[#f5b700]">${fmtUsd(w.usd)}</strong>
            </div>
          `).join('') : '<div class="text-[#7c8b9e] text-[10px]">Nenhuma parede acima neste filtro.</div>'}
        </div>
        <div class="space-y-1.5 pt-2">
          <div class="text-[10px] font-bold text-[#00d992]">🟢 MAIORES PAREDES ABAIXO (DEFESA)</div>
          ${bids.length ? bids.map((w) => `
            <div class="flex items-center justify-between bg-[#090c10] px-2.5 py-1.5 rounded-lg border border-[#202938]">
              <span>$${fmtPrice(w.price)} <span class="text-[#00d992] text-[9.5px]">(${w.distPct.toFixed(1)}%)</span> <span class="text-[#7c8b9e] text-[9px]">${w.mkt}</span></span>
              <strong class="text-[#f5b700]">${fmtUsd(w.usd)}</strong>
            </div>
          `).join('') : '<div class="text-[#7c8b9e] text-[10px]">Nenhuma parede abaixo neste filtro.</div>'}
        </div>
      `;
    }

    function renderSignalsSidebar() {
      const box = document.getElementById('side-panel-signals');
      if (!box) return;
      const list = [...STATE.flipMarkers].reverse();
      if (!list.length) {
        box.innerHTML = `<div class="text-[#7c8b9e] text-[11px] bg-[#171e28] p-3 rounded-xl border border-[#202938]">Nenhuma transição explosiva recente neste timeframe.</div>`;
        return;
      }
      box.innerHTML = list.map((f) => {
        const dt = new Date(f.time * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        return `
          <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2.5 space-y-1">
            <div class="flex items-center justify-between">
              <strong class="${f.side === 'LONG' ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${f.text}</strong>
              <span class="text-[10px] text-[#7c8b9e]">${dt}</span>
            </div>
            <div class="text-[10px] text-[#edf2f7] flex justify-between">
              <span>Preço: $${fmtPrice(f.price)}</span>
              <span>EXP: ${fmtNum(f.exp, 1, true)} · BTC: ${fmtNum(f.expBtc, 1, true)}</span>
            </div>
          </div>
        `;
      }).join('');
    }

    function renderWatchlist() {
      const box = document.getElementById('side-panel-watchlist');
      if (!box) return;
      const merged = Array.from(new Set([...STATE.watchlist, ...Object.keys(STATE.eassetsMap).slice(0, 24)]));
      box.innerHTML = merged.map((sym) => {
        const eas = STATE.eassetsMap[sym];
        const tps = eas ? readEassetsVal(eas, 'trades_second', '1m') : null;
        const expB = eas ? readEassetsVal(eas, 'exp_btc', '5m') : null;
        return `
          <button type="button" data-wl-sym="${sym}" class="w-full flex items-center justify-between px-2.5 py-2 rounded-xl border transition ${sym === STATE.symbol ? 'bg-[#171e28] border-[#00d992]/60 text-white' : 'bg-[#090c10] border-[#202938] text-[#edf2f7] hover:border-[#38bdf8]/40'}">
            <span class="font-bold">${sym}</span>
            <span class="text-[10px] text-[#7c8b9e]">${tps !== null ? `TPS:${tps}` : ''} ${expB !== null ? `· BTC:${fmtNum(expB, 1, true)}` : ''}</span>
          </button>
        `;
      }).join('');
    }

    /* ---------------------------------------------------------------------
     * H. CARREGADOR DE DADOS, WEBSOCKET E EVENTOS DE INTERFACE
     * --------------------------------------------------------------------- */
    function connectLiveWs(sym, tf, isSpotOnly) {
      if (STATE.ws) { try { STATE.ws.close(); } catch (_) {} STATE.ws = null; }
      const url = isSpotOnly
        ? `wss://stream.binance.com:9443/ws/${sym.toLowerCase()}@kline_${tf}`
        : `wss://fstream.binance.com/ws/${sym.toLowerCase()}@kline_${tf}`;
      try {
        const ws = new WebSocket(url);
        STATE.ws = ws;
        ws.onmessage = (ev) => {
          try {
            const k = JSON.parse(ev.data)?.k;
            if (!k || !STATE.candleSeries) return;
            const bar = {
              time: Math.floor(k.t / 1000),
              open: parseFloat(k.o), high: parseFloat(k.h), low: parseFloat(k.l), close: parseFloat(k.c),
              volume: parseFloat(k.q) || parseFloat(k.v) * parseFloat(k.c),
              trades: Number(k.n) || 0, takerBuyVol: parseFloat(k.Q) || 0
            };
            STATE.candleSeries.update(bar);
            STATE.volumeSeries?.update({
              time: bar.time, value: bar.volume,
              color: bar.close >= bar.open ? 'rgba(0, 217, 146, 0.35)' : 'rgba(255, 77, 109, 0.35)'
            });

            if (STATE.candles.length) {
              const last = STATE.candles[STATE.candles.length - 1];
              if (last.time === bar.time) STATE.candles[STATE.candles.length - 1] = bar;
              else if (bar.time > last.time) STATE.candles.push(bar);
              const first = STATE.candles[0];
              const chg = ((bar.close - first.open) / Math.max(1e-9, first.open)) * 100;
              const pEl = document.getElementById('hdr-price');
              const cEl = document.getElementById('hdr-chg');
              if (pEl) pEl.textContent = '$' + fmtPrice(bar.close);
              if (cEl) {
                cEl.textContent = `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`;
                cEl.className = `text-[11px] font-semibold ${chg >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}`;
              }
            }
            updateOhlcLegend(bar);
            scheduleHeatmapDraw();
          } catch (_) {}
        };
      } catch (_) {}
    }

    async function loadAllData() {
      if (!STATE.candleSeries) return;
      setLoading(true, `Carregando ${STATE.symbol} (${STATE.tf.toUpperCase()})...`);

      try {
        if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
          const url = new URL(window.location.href);
          url.searchParams.set('symbol', STATE.symbol);
          window.history.replaceState(null, '', url.toString());
        }
      } catch (_) {}
      try { localStorage.setItem('eq_tv_last_sym', STATE.symbol); } catch (_) {}

      const symInput = document.getElementById('sym-input');
      if (symInput) symInput.value = STATE.symbol;

      const lim = STATE.candleLimit || 500;
      let raw = await fetchJson(`https://fapi.binance.com/fapi/v1/klines?symbol=${STATE.symbol}&interval=${STATE.tf}&limit=${lim}`);
      let isSpotOnly = false;
      if (!Array.isArray(raw) || raw.length < 10) {
        raw = await fetchJson(`https://api.binance.com/api/v3/klines?symbol=${STATE.symbol}&interval=${STATE.tf}&limit=${lim}`);
        isSpotOnly = true;
      }

      if (!Array.isArray(raw) || raw.length < 10) {
        setLoading(false);
        showToast(`Par ${STATE.symbol} não encontrado na Binance.`, 'err');
        return;
      }

      const mapKline = (k) => ({
        time: Math.floor(k[0] / 1000),
        open: parseFloat(k[1]), high: parseFloat(k[2]), low: parseFloat(k[3]), close: parseFloat(k[4]),
        volume: parseFloat(k[7]) || parseFloat(k[5]) * parseFloat(k[4]),
        trades: Number(k[8]) || 0,
        takerBuyVol: parseFloat(k[10]) || (parseFloat(k[7]) * 0.5)
      });

      STATE.candles = raw.map(mapKline);
      if (STATE.symbol === 'BTCUSDT') {
        STATE.btcCandles = STATE.candles;
      } else {
        const btcRaw = await fetchJson(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${STATE.tf}&limit=${lim}`);
        STATE.btcCandles = Array.isArray(btcRaw) ? btcRaw.map(mapKline) : [];
      }

      STATE.candleSeries.setData(STATE.candles);
      STATE.volumeSeries.setData(STATE.candles.map((x) => ({
        time: x.time, value: x.volume,
        color: x.close >= x.open ? 'rgba(0, 217, 146, 0.32)' : 'rgba(255, 77, 109, 0.32)'
      })));
      STATE.chart.timeScale().fitContent();

      const lastBar = STATE.candles[STATE.candles.length - 1];
      const firstBar = STATE.candles[0];
      const chg = ((lastBar.close - firstBar.open) / Math.max(1e-9, firstBar.open)) * 100;
      const pEl = document.getElementById('hdr-price');
      const cEl = document.getElementById('hdr-chg');
      if (pEl) pEl.textContent = '$' + fmtPrice(lastBar.close);
      if (cEl) {
        cEl.textContent = `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`;
        cEl.className = `text-[11px] font-semibold ${chg >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}`;
      }
      updateOhlcLegend(lastBar);

      const [baseWalls] = await Promise.all([
        fetchMultiExchangeLiquidity(STATE.symbol, lastBar.close),
        fetchDerivativesFlow(STATE.symbol, STATE.tf)
      ]);

      STATE.walls = mergeCoinGlassWalls(baseWalls, STATE.cgPack);
      checkBtcRelativeStrength(STATE.symbol, STATE.candles, STATE.btcCandles);

      renderEmaOverlay();
      computeCandleIndicatorSeries();
      computeTimelineFlipMarkers();
      renderLiquidityOverlay();
      renderWyckoffOverlay();
      renderEassetsChartOverlay();
      renderIndicatorSubPanes();
      drawFlowCanvas();
      renderWatchlist();

      if (STATE.autoReRunAi) {
        STATE.autoReRunAi = false;
        runAiIgnitionOptimizer();
      } else {
        STATE.aiAnalyzed = false;
        clearAiPriceLines();
        syncAiToggleButton();
        document.getElementById('ai-verdict-pill')?.classList.add('hidden');
        applyChartMarkers();
        renderAiSidebar();
      }

      connectLiveWs(STATE.symbol, STATE.tf, isSpotOnly);
      window.dispatchEvent(new CustomEvent('eq93:request-liquidity', { detail: { symbol: STATE.symbol } }));
      setLoading(false);
    }

    function changeSymbol(rawSym) {
      const next = normSym(rawSym);
      if (!next) return;
      STATE.symbol = next;
      if (!STATE.watchlist.includes(next)) {
        STATE.watchlist.unshift(next);
        STATE.watchlist = STATE.watchlist.slice(0, 16);
        try { localStorage.setItem('eq_tv_watchlist', JSON.stringify(STATE.watchlist)); } catch (_) {}
      }
      loadAllData();
    }

    function styleHeaderBtn(el, on, activeClasses) {
      if (!el) return;
      el.className = on
        ? `px-2.5 py-1 rounded-xl border font-bold transition ${activeClasses}`
        : 'px-2.5 py-1 rounded-xl border bg-[#090c10] text-[#7c8b9e] border-[#202938] transition';
    }

    function bindEvents() {
      document.getElementById('sym-form')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        changeSymbol(document.getElementById('sym-input')?.value || 'BTCUSDT');
      });

      document.getElementById('btn-open-eassets-paste')?.addEventListener('click', () => {
        document.getElementById('eassets-paste-modal')?.classList.remove('hidden');
      });
      document.getElementById('btn-close-eassets-modal')?.addEventListener('click', () => {
        document.getElementById('eassets-paste-modal')?.classList.add('hidden');
      });
      document.getElementById('btn-apply-eassets-json')?.addEventListener('click', () => {
        const val = document.getElementById('eassets-paste-input')?.value || '';
        if (ingestEassetsJson(val)) document.getElementById('eassets-paste-modal')?.classList.add('hidden');
      });

      document.getElementById('btn-run-ai')?.addEventListener('click', runAiIgnitionOptimizer);
      document.getElementById('btn-refresh')?.addEventListener('click', loadAllData);
      document.getElementById('btn-toggle-ind-drawer')?.addEventListener('click', () => {
        document.getElementById('eassets-drawer')?.classList.toggle('hidden');
      });

      document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
        const sb = document.getElementById('right-sidebar');
        if (!sb) return;
        const hidden = sb.classList.contains('hidden');
        sb.classList.toggle('hidden', !hidden);
        sb.classList.toggle('flex', hidden);
      });
      document.getElementById('btn-close-sidebar')?.addEventListener('click', () => {
        const sb = document.getElementById('right-sidebar');
        sb?.classList.add('hidden');
        sb?.classList.remove('flex');
      });

      document.getElementById('tf-bar')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-tf]');
        if (!btn) return;
        STATE.tf = btn.getAttribute('data-tf');
        document.querySelectorAll('#tf-bar [data-tf]').forEach((b) => {
          b.className = b === btn
            ? 'px-2.5 py-1 rounded-lg font-bold bg-[#171e28] text-[#00d992] shadow-sm transition'
            : 'px-2.5 py-1 rounded-lg font-medium text-[#7c8b9e] hover:text-white transition';
        });
        loadAllData();
      });

      document.getElementById('btn-ind-ai')?.addEventListener('click', () => {
        if (!STATE.aiAnalyzed) { runAiIgnitionOptimizer(); return; }
        STATE.showAi = !STATE.showAi;
        syncAiToggleButton();
        document.getElementById('ai-verdict-pill')?.classList.toggle('hidden', !STATE.showAi);
        applyChartMarkers();
        renderAiPriceLines();
      });

      document.getElementById('btn-ind-flip')?.addEventListener('click', (ev) => {
        STATE.showFlip1m = !STATE.showFlip1m;
        styleHeaderBtn(ev.currentTarget, STATE.showFlip1m, 'bg-[#00d992]/15 text-[#00d992] border-[#00d992]/45');
        applyChartMarkers();
      });

      document.getElementById('btn-ind-wyckoff')?.addEventListener('click', (ev) => {
        STATE.showWyckoff = !STATE.showWyckoff;
        styleHeaderBtn(ev.currentTarget, STATE.showWyckoff, 'bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/45');
        renderWyckoffOverlay();
      });

      document.getElementById('btn-ind-liq')?.addEventListener('click', (ev) => {
        STATE.showLiquidity = !STATE.showLiquidity;
        styleHeaderBtn(ev.currentTarget, STATE.showLiquidity, 'bg-[#f5b700]/15 text-[#f5b700] border-[#f5b700]/40');
        renderLiquidityOverlay();
      });

      document.getElementById('btn-ind-ema')?.addEventListener('click', (ev) => {
        STATE.showEma = !STATE.showEma;
        styleHeaderBtn(ev.currentTarget, STATE.showEma, 'bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/40');
        renderEmaOverlay();
      });

      document.getElementById('btn-ind-flow')?.addEventListener('click', (ev) => {
        STATE.showFlow = !STATE.showFlow;
        styleHeaderBtn(ev.currentTarget, STATE.showFlow, 'bg-[#818cf8]/15 text-[#818cf8] border-[#818cf8]/40');
        drawFlowCanvas();
        setTimeout(() => scheduleHeatmapDraw(), 50);
      });

      document.getElementById('btn-auto-snap')?.addEventListener('click', (ev) => {
        STATE.autoSnap = !STATE.autoSnap;
        styleHeaderBtn(ev.currentTarget, STATE.autoSnap, 'bg-[#00d992]/15 text-[#00d992] border-[#00d992]/40');
        STATE.chart?.priceScale('right').applyOptions({ autoScale: STATE.autoSnap });
        scheduleHeatmapDraw();
      });

      document.getElementById('sel-min-wall')?.addEventListener('change', (ev) => {
        STATE.minWallUsd = Number(ev.target.value || 0);
        renderLiquidityOverlay();
      });

      const zoomBy = (factor) => {
        const ts = STATE.chart?.timeScale();
        const r = ts?.getVisibleLogicalRange();
        if (!r) return;
        const mid = (r.from + r.to) / 2;
        const half = ((r.to - r.from) / 2) * factor;
        ts.setVisibleLogicalRange({ from: mid - half, to: mid + half });
      };
      document.getElementById('btn-zoom-in')?.addEventListener('click', () => zoomBy(0.68));
      document.getElementById('btn-zoom-out')?.addEventListener('click', () => zoomBy(1.42));
      document.getElementById('btn-zoom-reset')?.addEventListener('click', () => {
        STATE.chart?.timeScale().fitContent();
        STATE.chart?.priceScale('right').applyOptions({ autoScale: true });
        scheduleHeatmapDraw();
      });

      document.getElementById('btn-toggle-subpanes')?.addEventListener('click', (ev) => {
        STATE.showSubPanes = !STATE.showSubPanes;
        ev.currentTarget.textContent = STATE.showSubPanes ? 'Abaixo: ON' : 'Abaixo: OFF';
        renderIndicatorSubPanes();
      });
      document.getElementById('btn-toggle-glue')?.addEventListener('click', (ev) => {
        STATE.glueToCandles = !STATE.glueToCandles;
        ev.currentTarget.textContent = STATE.glueToCandles ? 'Grudar Candles: ON' : 'Grudar Candles: OFF';
        applyChartMarkers();
      });
      document.getElementById('btn-toggle-hud')?.addEventListener('click', (ev) => {
        STATE.showHud = !STATE.showHud;
        ev.currentTarget.textContent = STATE.showHud ? 'HUD: ON' : 'HUD: OFF';
        renderEassetsChartOverlay();
      });

      document.getElementById('eassets-toggles-bar')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-eas-key]');
        if (!btn) return;
        const k = btn.getAttribute('data-eas-key');
        STATE.eassetsToggles[k] = !STATE.eassetsToggles[k];
        try { localStorage.setItem('eq_tv_eassets_toggles_v3', JSON.stringify(STATE.eassetsToggles)); } catch (_) {}
        renderEassetsToggleButtons();
        renderEassetsChartOverlay();
        renderIndicatorSubPanes();
        applyChartMarkers();
      });

      document.getElementById('eassets-subpanes-wrap')?.addEventListener('click', (ev) => {
        const closeBtn = ev.target.closest('[data-close-pane]');
        if (!closeBtn) return;
        const k = closeBtn.getAttribute('data-close-pane');
        STATE.eassetsToggles[k] = false;
        renderEassetsToggleButtons();
        renderIndicatorSubPanes();
      });

      document.querySelectorAll('.side-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tab = btn.getAttribute('data-side-tab');
          document.querySelectorAll('.side-tab-btn').forEach((b) => {
            b.className = b === btn
              ? 'side-tab-btn px-2.5 py-1 rounded-lg bg-[#00d992]/15 text-[#00d992]'
              : 'side-tab-btn px-2.5 py-1 rounded-lg text-[#7c8b9e] hover:text-white';
          });
          ['ai', 'walls', 'signals', 'watchlist'].forEach((t) => {
            document.getElementById(`side-panel-${t}`)?.classList.toggle('hidden', t !== tab);
          });
        });
      });

      document.getElementById('side-panel-ai')?.addEventListener('click', (ev) => {
        if (ev.target.closest('#btn-side-run-ai')) { runAiIgnitionOptimizer(); return; }

        const modeBtn = ev.target.closest('[data-ai-mode]');
        if (modeBtn) {
          STATE.aiMode = modeBtn.getAttribute('data-ai-mode');
          if (STATE.aiAnalyzed) runAiIgnitionOptimizer(); else renderAiSidebar();
          return;
        }

        const limBtn = ev.target.closest('[data-candle-lim]');
        if (limBtn) {
          STATE.candleLimit = Number(limBtn.getAttribute('data-candle-lim')) || 500;
          STATE.autoReRunAi = STATE.aiAnalyzed;
          loadAllData();
          return;
        }

        const stratBtn = ev.target.closest('[data-strat-id]');
        if (stratBtn) {
          const chosen = STATE.aiStrategies.find((s) => s.id === stratBtn.getAttribute('data-strat-id'));
          if (chosen) applySelectedStrategyResult(chosen, buildCandleFeatureMatrix());
          return;
        }

        if (ev.target.closest('#btn-refine-dna')) { refineCurrentStrategyDna(); return; }
        if (ev.target.closest('#btn-save-dna')) { saveCurrentDnaSpec(); return; }
        if (ev.target.closest('#btn-copy-ai-order')) { copyTacticalOrderPlan(); }
      });

      document.getElementById('side-panel-watchlist')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-wl-sym]');
        if (btn) changeSymbol(btn.getAttribute('data-wl-sym'));
      });

      window.addEventListener('resize', () => {
        drawFlowCanvas();
        scheduleHeatmapDraw();
      });

      window.addEventListener('eq94:eassets-data', (ev) => { if (ev?.detail) ingestEassetsJson(ev.detail); });
      window.addEventListener('eq94:timeline-data', (ev) => { if (ev?.detail) ingestTimelinePack(ev.detail); });
      window.addEventListener('eq93:liquidity-pack', (ev) => {
        const pk = ev?.detail;
        if (!pk || normSym(pk.symbol) !== STATE.symbol) return;
        STATE.cgPack = pk;
        document.getElementById('hdr-cg-badge')?.classList.remove('hidden');
        STATE.walls = mergeCoinGlassWalls(STATE.walls, pk);
        renderLiquidityOverlay();
      });
    }

    function checkUrlTimelineHash() {
      try {
        const m = window.location.hash.match(/eq94_tl=([^&]+)/);
        if (m && m[1]) {
          const obj = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[1])))));
          if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
          setTimeout(() => ingestTimelinePack(obj), 350);
        }
      } catch (_) {}
    }

    async function boot() {
      renderEassetsToggleButtons();
      renderAiSidebar();
      bindEvents();
      checkUrlTimelineHash();

      const ok = await ensureChartLib();
      if (!ok) {
        showToast('Erro ao carregar biblioteca TradingView.', 'err');
        return;
      }

      initChart();
      await loadAllData();
      window.dispatchEvent(new CustomEvent('eq94:request-data'));
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  })();
  </script>
</body>
</html>
