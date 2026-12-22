'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const trendlines = require('../js/market/trendlines-ltb.js');

function makeCandles(count, tfSeconds, peakIdx) {
  const rows = [];
  const start = 1_700_000_000;
  for (let i = 0; i < count; i++) {
    const base = 100 + Math.sin(i / 2) * 1.5;
    const high = i === peakIdx ? 125 : base + 1;
    const low = base - 1;
    rows.push({
      time: start + i * tfSeconds,
      open: base,
      high,
      low,
      close: base + (i % 2 ? 0.2 : -0.2),
      volume: 1000 + i * 10
    });
  }
  return rows;
}

test('trendline profiles adapt pivot confirmation and filters to each timeframe', () => {
  const oneMinute = trendlines.getTrendlineProfile('1m');
  const fifteenMinute = trendlines.getTrendlineProfile('15m');
  const fourHour = trendlines.getTrendlineProfile('4h');
  const daily = trendlines.getTrendlineProfile('1d');

  assert.equal(oneMinute.pivotWing, 2);
  assert.ok(oneMinute.minSpanBars > fifteenMinute.minSpanBars);
  assert.equal(fourHour.pivotWing, 3);
  assert.equal(daily.pivotWing, 3);
  assert.ok(daily.minSwingAtr > fifteenMinute.minSwingAtr);
  assert.ok(fourHour.breakBufferAtr > oneMinute.breakBufferAtr);
});

test('trendline engine treats a candle as closed only at its exact timeframe boundary', () => {
  const tf = 300;
  const candles = makeCandles(12, tf, 5);
  const last = candles[candles.length - 1];

  assert.equal(trendlines.resolveLastClosedIndex(candles, '5m', last.time + tf - 1), candles.length - 2);
  assert.equal(trendlines.resolveLastClosedIndex(candles, '5m', last.time + tf), candles.length - 1);
});

test('causal pivots never include the still-open candle or unconfirmed right-side bars', () => {
  const tf = 60;
  const candles = makeCandles(14, tf, 7);
  const last = candles[candles.length - 1];
  const pivots = trendlines.detectCausalPivots(candles, '1m', {
    nowSec: last.time + tf - 1
  });

  assert.equal(pivots.closedIdx, candles.length - 2);
  assert.ok(pivots.highs.some((p) => p.idx === 7));
  assert.ok(pivots.highs.every((p) => p.idx <= pivots.closedIdx - 2));
  assert.ok(pivots.lows.every((p) => p.idx <= pivots.closedIdx - 2));
});

test('flow OI/LSR samples snap to candle timestamps on the shared time scale', () => {
  global.window = global.window || {};
  window.EncryptosParts = window.EncryptosParts || {};
  delete require.cache[require.resolve('../js/ui/flow-view.js')];
  require('../js/ui/flow-view.js');

  const flow = window.EncryptosParts.flowView({});
  const candles = [60, 120, 180, 240].map((time) => ({ time }));
  const aligned = flow.alignFlowPointsToCandles([
    { time: 89, value: 100 },
    { time: 121, value: 110 },
    { time: 179, value: 120 },
    { time: 241, value: 130 }
  ], candles);

  assert.deepEqual(aligned.map((p) => p.time), [60, 120, 240]);
  assert.deepEqual(aligned.map((p) => p.value), [100, 120, 130]);
});

test('live order-book depth aggregates executable levels into price-anchored USD walls', () => {
  global.window = global.window || {};
  window.EncryptosParts = window.EncryptosParts || {};
  delete require.cache[require.resolve('../js/market/liquidity-book.js')];
  require('../js/market/liquidity-book.js');

  const deps = {
    STATE: { candles: [] },
    scheduleHeatmapDraw: () => {},
    renderLiquidityOverlay: () => {},
    fmtUsd: (n) => String(n)
  };
  const book = window.EncryptosParts.liquidityBook(deps);
  const asks = book.aggregateDepthWalls([
    ['101.00', '100'],
    ['101.05', '200'],
    ['102.00', '5']
  ], 'ASK', 100);

  assert.ok(asks.length >= 1);
  assert.ok(asks.every((wall) => wall.side === 'ASK' && wall.mkt === 'BINANCE_PERP_WS'));
  assert.ok(asks.every((wall) => wall.price > 100 && wall.usd > 1500));
  assert.notEqual(asks[0].price, asks[1].price, 'distinct exchange levels retain distinct prices');

  assert.equal(book.isDepthUpdateContinuous(100, true, { U: 99, u: 102, pu: 98 }), true);
  assert.equal(book.isDepthUpdateContinuous(102, false, { U: 103, u: 104, pu: 102 }), true);
  assert.equal(book.isDepthUpdateContinuous(102, false, { U: 104, u: 105, pu: 103 }), false);
});

test('liquidation chart distinguishes confirmed exchange events from estimated OI flushes', () => {
  const bubbles = read('js/ui/chart-liquidity-bubbles.js');
  assert.match(bubbles, /isEstimated: ev\.src === 'OI_FLUSH'/);
  assert.match(bubbles, /source: 'BINANCE_FORCE_ORDER'/);
  assert.match(bubbles, /source: 'BYBIT_ALL_LIQ'/);
  assert.match(bubbles, /parseFloat\(o\.z\) \|\| parseFloat\(o\.l\)/);
  assert.match(bubbles, /executionStatus !== 'FILLED'/);
  assert.match(bubbles, /AVERAGE_EXECUTION_PRICE/);
  assert.match(bubbles, /BANKRUPTCY_PRICE/);
  assert.ok(bubbles.includes('wss://fstream.binance.com/market/stream?streams='));
  assert.match(bubbles, /eq:main-chart-range-changed/);
  assert.match(bubbles, /ctx\.setLineDash\(\[3, 2\]\)/);
  assert.match(bubbles, /Pools ESTIMADOS/);
  assert.match(bubbles, /USDM_COHORT_V2/);
  assert.doesNotMatch(bubbles, /state.localPools = computeLocalPoolsFromCandles/);
  const worker = read('cloud-worker/liquidity-24x7.js');
  assert.match(worker, /maxLevSourceBySym/);
  assert.match(worker, /CROSS_EXCHANGE_REFERENCE/);
  assert.match(worker, /LEVERAGE_TIER_ESTIMATE/);
});

test('live chart has incremental derivatives refresh, reconnect backoff and streamed depth hooks', () => {
  const live = read('js/market/chart-live.js');
  const setup = read('js/ui/chart-setup.js');
  const liquidity = read('js/market/liquidity-book.js');
  const flow = read('js/ui/flow-view.js');

  assert.match(live, /fapi\/v1\/openInterest\?symbol=/);
  assert.match(live, /futures\/data\/globalLongShortAccountRatio/);
  assert.match(live, /}, 15000\)/);
  assert.match(live, /getDerivativesPeriodMs\(tf\)/);
  assert.match(live, /lastLsrRefreshTs >= lsrRefreshMs/);
  assert.match(live, /derivativesBusySeqs\.has\(seq\)/);
  assert.match(live, /scheduleKlineReconnect/);
  assert.match(live, /requestAnimationFrame\(__eqDeps\.flushLiveKlineTick\)/);
  assert.match(live, /connectLiveLiquidityDepth/);
  assert.ok(live.includes('wss://fstream.binance.com/market/ws'));
  assert.match(setup, /eq:main-chart-range-changed/);
  assert.match(setup, /scheduleFlowDraw/);
  assert.ok(liquidity.includes('@depth@100ms'));
  assert.ok(liquidity.includes('/fapi/v1/depth?symbol='));
  assert.ok(liquidity.includes('U') && liquidity.includes('pu'));
  assert.ok(liquidity.includes('restartDepthStream'));
  assert.ok(liquidity.includes('/fapi/v1/depth'));
  assert.ok(liquidity.includes('lastUpdateId'));
  assert.ok(liquidity.includes('isDepthUpdateContinuous'));
  assert.ok(liquidity.includes('wss://fstream.binance.com/public/ws/'));
  assert.match(liquidity, /BINANCE_PERP_WS/);
  assert.match(flow, /timeScale\.timeToCoordinate/);
});

test('chart market engine modules retain valid JavaScript syntax', () => {
  for (const file of [
    'js/market/chart-live.js',
    'js/ui/flow-view.js',
    'js/ui/chart-setup.js',
    'js/market/liquidity-book.js',
    'js/ui/chart-liquidity-bubbles.js',
    'js/market/trendlines-ltb.js',
    'js/ui/chart-app.js',
    'cloud-worker/liquidity-24x7.js'
  ]) {
    assert.doesNotThrow(() => new Function(read(file)), file);
  }
});

test('kline callback and queued paint cannot overwrite a new symbol/timeframe; observed zero is not missing', () => {
  const vm = require('node:vm');
  const win = {addEventListener(){}, dispatchEvent(){}};
  const frames = [], sockets = [], rendered = [];
  class FakeSocket {
    constructor(url) { this.url = url; sockets.push(this); }
    close() {}
  }
  vm.runInNewContext(read('js/market/chart-live.js'), {
    window:win, document:{getElementById:()=>null,addEventListener(){}}, WebSocket:FakeSocket,
    performance:{now:()=>0}, CustomEvent:class {},
    setTimeout:()=>1, clearTimeout(){},
    requestAnimationFrame: fn => frames.push(fn)
  });
  const deps = {STATE:{symbol:'VVVUSDT',tf:'5m',candles:[],candleSeries:{update:b=>rendered.push(b)}},
    PERF:{lastDomTickTs:0},scheduleFlowDraw(){}};
  const api = win.EncryptosParts.chartLive(deps);
  deps.flushLiveKlineTick=api.flushLiveKlineTick;
  const onBar=(socket, s, i, Q) => socket.onmessage({data:JSON.stringify({k:{s,i,Q,t:180000,o:'10',h:'11',l:'9',c:'10',q:'100',n:10}})});
  api.connectLiveKlineWs('VVVUSDT','5m');
  onBar(sockets[0],'VVVUSDT','5m','61');
  assert.equal(frames.length,1);
  Object.assign(deps.STATE,{symbol:'RIVERUSDT',tf:'15m'});
  api.connectLiveKlineWs('RIVERUSDT','15m');
  frames.shift()();
  onBar(sockets[0],'VVVUSDT','5m','61');
  onBar(sockets[1],'RIVERUSDT','5m','61');
  assert.equal(rendered.length,0);
  assert.equal(frames.length,0);
  onBar(sockets[1],'RIVERUSDT','15m','0');
  frames.shift()();
  assert.equal(rendered[0].takerBuyVol,0);
  onBar(sockets[1],'RIVERUSDT','15m',undefined);
  frames.shift()();
  assert.equal(rendered[1].takerBuyVol,50);
});

test('regular Binance Futures feeds use market and depth uses public across Desk, mobile and Radar', () => {
  const files=['chart.html','desk.html','mobile.html','js/core/ingest-bridge.js','js/core/paperbot-telegram-live.js','js/market/chart-live.js','js/market/liquidity-book.js','js/market/live-stream.js','js/strategy/wyckoff-scanner.js','js/ui/chart-liquidity-bubbles.js','js/ui/wyckoff-chart.js'];
  for(const f of files) assert.doesNotMatch(read(f),/wss:\/\/fstream\.binance\.com\/(?:ws\/|stream\?)/,f);
  const desk=read('desk.html');
  assert.ok(desk.includes("wss://fstream.binance.com/market/ws/'+sl+'@kline_"));
  assert.ok(desk.includes("wss://fstream.binance.com/public/ws/'+sl+'@depth10@500ms"));
  assert.ok(desk.includes('wss://fstream.binance.com/market/ws/!forceOrder@arr'));
});
