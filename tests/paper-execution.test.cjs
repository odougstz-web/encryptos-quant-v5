'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const paper = require('../js/strategy/paper-execution.js');
const ledgerApi = require('../js/core/paper-account-ledger.js');
const worker = require('../cloud-worker/telegram-top3-notifier.js');

let mockLedgerState = null;
let mockLedgerRevision = 0;
const mockFirebaseFetch = async (_url, options = {}) => {
  if (options.method === 'GET') {
    return {
      ok: true,
      status: 200,
      headers: { get: (name) => String(name).toLowerCase() === 'etag' ? '"v' + mockLedgerRevision + '"' : null },
      json: async () => mockLedgerState == null ? null : JSON.parse(JSON.stringify(mockLedgerState))
    };
  }
  if (options.method !== 'PUT') return { ok: false, status: 405, headers: { get: () => null }, json: async () => null };
  const expected = options.headers && options.headers['If-Match'];
  if (expected !== '"v' + mockLedgerRevision + '"') {
    return { ok: false, status: 412, headers: { get: () => null }, json: async () => null };
  }
  mockLedgerState = JSON.parse(options.body);
  mockLedgerRevision++;
  return { ok: true, status: 200, headers: { get: () => null }, json: async () => mockLedgerState };
};
global.fetch = mockFirebaseFetch;
const sym = 'ALTUSDT';
const cfg = { notifyVacuum: false, notifyPartialBe: false, notifyClose: false, cooldownSec: 600, beReentrySec: 300 };
function setup(side = 'LONG') {
  const dir = side === 'LONG' ? 1 : -1;
  const positionId = 'TG_' + sym + '_1';
  const reservationId = 'TEST_CLOUD_RESERVATION';
  const w = {
    id: positionId,
    source: 'PAPER_CLOUD',
    symbol: sym, side, entry: 100, stop: 100 - dir * 3, leverage: 10,
    liq1: 100 + dir * 3, liq2: 100 + dir * 5, target: 100 + dir * 10,
    openedSec: 1, remWeight: 1, realizedRoePct: 0, partialStage: 0, partialTakePct: 25,
    beTriggerRoePct: 10, beTriggerPrice: 100 + dir, strategyKey: 'E2',
    surfPresetVersion: 2, vec8: Array(8).fill(0.5),
    sizingSnapshot: { plannedQty: 4, plannedMarginUsd: 40, plannedNotionalUsd: 400 },
    qtyInitial: 4, qtyOpen: 4, marginUsd: 40, notionalInitial: 400,
    partials: [], realizedUsd: 0, realizedGrossUsd: 0, feesUsd: 0
  };
  mockLedgerRevision = 0;
  mockLedgerState = ledgerApi.normalizeState({
    revision: 0,
    updatedAt: Date.now(),
    account: { initialEquityUsd: 1000, equityUsd: 1000, realizedNetUsd: 0 },
    daily: { date: new Date().toISOString().slice(0, 10), tradesOpened: 1, netUsd: 0, startingEquityUsd: 1000, consecutiveLosses: 0, pauseUntilTs: 0 },
    reservations: {
      [reservationId]: {
        reservationId,
        idempotencyKey: 'TEST_CLOUD:' + positionId,
        positionId,
        symbol: sym,
        side,
        source: 'PAPER_CLOUD',
        status: 'OPEN',
        marginUsd: 40,
        notionalUsd: 400,
        createdAt: 1,
        updatedAt: 1,
        expiresAt: 0
      }
    },
    positions: {
      [positionId]: {
        id: positionId,
        symbol: sym,
        side,
        source: 'PAPER_CLOUD',
        status: 'OPEN',
        reservationId,
        entry: 100,
        stop: 100 - dir * 3,
        qty: 4,
        remainingQty: 4,
        remainingFraction: 1,
        marginUsd: 40,
        notionalUsd: 400,
        leverage: 10,
        openedAt: 1,
        updatedAt: 1,
        lastSeenAt: 1,
        realizedNetUsd: 0,
        snapshot: w
      }
    }
  });
  return { watching: { [sym]: w }, cooldownBySym: {}, mlModel: worker.ensureMlModel() };
}
const tick = (state, price, bars = [], now) => {
  const position=state.watching[sym];
  const frameTime = now ?? Math.max(500000, (Number(position?.lastTickSec) || 0) + 1);
  return worker.checkPaperPosition(sym, position, { price }, {}, {}, cfg, state, bars, frameTime);
};
const near = (a,b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b);

test('both scanners share a decision per symbol and direction without losing a SHORT', () => {
  const shortlist = { symbols: ['ALTUSDT','BUSDT'], preferredSideBySym: { ALTUSDT: 'LONG', BUSDT: 'SHORT' } };
  const rows = ['ALTUSDT','BUSDT','CUSDT','DUSDT'].map(symbol => ({ symbol }));
  const merged = worker.mergeOpportunities(shortlist, rows, {}, { DUSDT: {} });
  assert.deepEqual(merged[0].sources, ['CLOUD','SUPER_PANEL']);
  assert.deepEqual(merged.map(x => x.symbol + x.side), ['ALTUSDTLONG','BUSDTSHORT','BUSDTLONG','CUSDTLONG']);
  assert.equal(worker.mergeOpportunities(shortlist, rows, { sideMode: 'SHORT_ONLY' }, {}).length, 1);
});

for (const side of ['LONG','SHORT']) {
  const dir = side === 'LONG' ? 1 : -1;
  test(side + ' partials survive restart, lock profit and reconcile every leg', async () => {
    let state = setup(side);
    await tick(state, 100);
    await tick(state, 100 + dir * 3);
    assert.equal(state.watching[sym].remWeight, 0.75);
    state = JSON.parse(JSON.stringify(state));
    await tick(state, 100 + dir * 3);
    await tick(state, 100 + dir * 5);
    assert.equal(state.watching[sym].remWeight, 0.5);
    assert.equal(state.watching[sym].stop, 100 + dir * 3);
    await tick(state, 100 + dir * 10);
    assert.equal(state.watching[sym], undefined);
    const rec = state.history[0];
    assert.deepEqual(rec.partials.map(x => x.qty), [1,1]);
    near(rec.grossUsd, 28);
    near(rec.netUsd, rec.grossUsd - rec.feesUsd);
    near(rec.netUsd, state.realizedPaperUsd);
    near(rec.roePct, Math.round(rec.netUsd / 40 * 10000) / 100);
    assert.equal(rec.reason, 'ALVO SURF MÁXIMO');
    assert.equal(state.mlModel.byStrategy.E2[side.toLowerCase()].samples, 1);
  });
  test(side + ' break-even pays both fees, including after restart', async () => {
    const state = setup(side);
    await tick(state, 100 + 2 * dir);
    await tick(state, state.watching[sym].stop);
    near(state.history[0].netUsd, 0);
    assert.equal(state.history[0].mlOutcome, 'BE_SCRATCH');
    assert.ok(state.secondChanceBySym[sym]);
  });
}
test('a large MFE followed by a loss trains only the loss side of the correct strategy', () => {
  const model = worker.ensureMlModel();
  const rec = { side: 'LONG', strategyKey: 'E3', netPct: -1, roePct: -10, mfePct: 25, vec8: Array(8).fill(0.3) };
  assert.equal(worker.trainMlFromClosedTrade(model, rec), 'LOSS_TRAP');
  const restored = worker.ensureMlModel(JSON.parse(JSON.stringify(model)));
  assert.equal(restored.byStrategy.E3.long.losses, 1);
  assert.equal(restored.byStrategy.E1.long.samples, 0);
  assert.equal(restored.long.megaWins, 0);
  assert.equal(worker.trainMlFromClosedTrade(restored, { ...rec, netPct: NaN }), null);
});
test('a missed bar crossing both boundaries executes the previous stop first', async () => {
  const state = setup();
  await tick(state, 110, [{time:60,high:112,low:96,close:111},{time:120,close:110}],130);
  assert.equal(state.history[0].exit, 97);
  assert.equal(state.history[0].partials.length, 0);
});
test('zero partials keep all quantity, 100 percent closes without another leg', async () => {
  for (const pct of [0,100]) {
    const state = setup();
    state.watching[sym].partialTakePct = pct;
    await tick(state, 105);
    if (pct === 0) assert.equal(state.watching[sym].remWeight, 1);
    else assert.equal(state.history[0].partials[0].qty, 4);
  }
});
test('sizing respects both available margin and loss including execution costs', () => {
  const size = paper.size(100,103,1000,0.5,2);
  near(-paper.leg('SHORT',100,103,size.qty).netUsd,5);
  assert.ok(paper.size(100,100.001,1000,3,1).marginUsd <= 1000);
  assert.equal(paper.size(100,100,1000,3,1),null);
});

test('dry run uses original LONG strategy with Firebase and Telegram mocked', async t => {
  const base = {
    price: 1,
    __tpsRatio: 1.3,
    'oi:5m': 2500000,
    'oi_trend:5m': 5,
    'oi_trend:4h': 30,
    'lsr:5m': 1.05,
    'lsr_trend:5m': -0.6,
    'lsr_trend:4h': -30,
    'exp_btc:5m': 4,
    'exp_btc:15m': 3,
    'exp_btc:1h': 2,
    'exp_btc:4h': 30,
    'exp_btc:1D': 80,
    'exp:1m': 1,
    'exp:5m': 3,
    'rsi:5m': 50,
    'price_change:1D': 1,
    'range_level:5m': 4,
    'range_level:15m': 2,
    'range_level:1h': 2,
    'range_level:4h': 2,
    'range_level:1D': 1,
    'trades_second:1m': 10,
    'trades_second:5m': 5,
    'trades_second:30m': 2,
    'trades:1D': 100000,
    'trades_level:1m': 1
  };
  const coins = {
    TESTUSDT: { ...base, __panelRank: 90, 'trades_minute:1m': 600 },
    GOODUSDT: { ...base, __panelRank: 20, 'trades_minute:1m': 800 },
    VVVUSDT: { ...base, __panelRank: 21, 'trades_minute:1m': 800 }
  };

  const writes = {};
  const snapshot = { schemaVersion: 1, openCount: 0, updatedAt: Date.now(), localEquityUsd: 1000 };
  const mock = {
    standardized_latest: { coins, ts: Date.now() }, paperbot_local_open_state: snapshot,
    telegram_cloud_config: { paused: true, onlyBinanceAlpha: false, notifyStatusChange: false },
    telegram_cloud_state: { ...setup(), watching: {} }
  };
  const candles = period => {
    const width={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000}[period]||300000;
    const open=Math.floor(Date.now()/width)*width;
    return Array.from({length:240}, (_, i) => {
      const start=open-(239-i)*width, price=1+(i%4)*0.0001;
      return [start,price,price+0.005,price-0.005,price+0.001,5000,start+width-1,5050,800,3000,3030];
    });
  };
  t.mock.method(global, 'fetch', async (url, options = {}) => {
    const requestUrl = new URL(url);
    const key = requestUrl.pathname.split('/').pop().replace('.json', '');
    if (key === 'klines' && requestUrl.searchParams.get('symbol') === 'VVVUSDT') return Response.json([]);
    if (options.body) writes[key] = JSON.parse(options.body);
    return Response.json(key === 'klines' ? candles(requestUrl.searchParams.get('interval')) : mock[key] || writes[key] || null);
  });
  const result = await worker.runCloudAlertCycle();
  assert.equal(result.paused, true);
  assert.ok(result.candidatesCount > 0);
  assert.equal(result.signalsSent, 0);
  assert.ok(writes.desk_live_radar.scannedQueue.length > 0);
  const radar = writes.desk_live_radar;
  assert.equal(radar.scanCoverage.bySymbol.VVVUSDT?.status, 'DATA_UNAVAILABLE');
  assert.match(radar.scanCoverage.bySymbol.VVVUSDT?.reason, /USD_M/);
  const row = radar.scannedQueue.find(candidate => candidate.symbol === 'GOODUSDT');
  assert.equal(row.audit.entryPolicy,'PAPER_LEGACY_V14_INTRABAR');
  assert.equal(row.structureAudit.legacyReference,'448302c6cf8d691b8fd4f3d8ec3a1fc784b1ac20');
  assert.equal(row.side,'LONG');
  assert.equal(row.mlProb,null);
  assert.equal(radar.agentLearning.mode,'SHADOW_ONLY');
  assert.equal(radar.agentLearning.roles.length,12);
  assert.equal(row.learningContext.asOfMs,row.ts);
  assert.equal(row.learningContext.route,'WARMUP');
  assert.ok(row.discoverySources.includes('SUPER_PANEL'));
  assert.deepEqual(row.discoverySources,['SUPER_PANEL']);
  assert.equal(radar.paperEntryAuthority.cloudAnalysis,false);
  assert.equal(radar.paperEntryAuthority.short,'DISABLED_NO_LEGACY_AUTHORITY');
  assert.ok(radar.scannedQueue.every(row=>row.side==='LONG'));
  assert.equal(row.plan.entry,row.structureAudit.legacyOriginal.plan.entry);
});

test('daily limits combine local and server activity once and reset on UTC rollover', () => {
  const date = new Date().toISOString().slice(0,10);
  const state = { paperDay: {date, count: 2, closedPnlUsd: -8} };
  const local = {date, count: 1, maxTrades: 3, netUsd: -8};
  const cfg = {capitalUsd:984};
  assert.equal(worker.paperLimit(state,local,cfg), 'limite_diario_paper');
  assert.equal(worker.paperLimit(state,local,{...cfg,allowUnlimitedPaperEntries:true}), 'disjuntor_diario_paper');
  local.date = state.paperDay.date = '2001-01-01';
  assert.equal(worker.paperLimit(state,local,cfg), null);
});

test('flow observer repairs VIRTUAL with exact closed USD-M data, dedupes and does not delay execution', async t => {
  const worker = require('../cloud-worker/telegram-top3-notifier.js');
  const end = 900 * 240;
  const quoteTape = Array.from({length:19},(_,i)=>{
    const start = (end-19*900+i*900)*1000;
    return [start,'101','102','100','101','1',start+899999,'100','20','0.5','50'];
  });
  const calls = [];
  t.mock.method(global,'fetch',async url=>{
    calls.push(new URL(url));
    return Response.json(quoteTape);
  });
  const budget = {remaining:1};
  const first = worker.observePerpFlow('VIRTUALUSDT', [], end+60, 1.15, budget);
  assert.equal(first.state,'NO_DATA');
  assert.equal(first.dataReason,'FETCHING_USD_M');
  const pending = worker.requestPerpFlowRepair('VIRTUALUSDT',end+61,budget);
  assert.equal(pending.pending,true);
  assert.equal(budget.remaining,0);
  assert.equal(worker.requestPerpFlowRepair('OTHERUSDT',end+61,budget),null);
  await pending.done;
  assert.equal(calls.length,1);
  assert.equal(calls[0].hostname,'fapi.binance.com');
  assert.equal(calls[0].searchParams.get('endTime'),String(end*1000-1));
  assert.equal(calls[0].searchParams.get('interval'),'15m');
  const next = worker.observePerpFlow('VIRTUALUSDT', [], end+90,1.15,budget);
  assert.equal(next.state,'IDLE');
  assert.equal(next.source,'DIRECT_USD_M_15M');
  assert.equal(worker.observePerpFlow('VIRTUALUSDT', [], end+901,1.15,budget).state,'NO_DATA');
});

test('flow observer reuses complete USD-M and never fetches or substitutes spot when it has a valid tape', async t => {
  const worker = require('../cloud-worker/telegram-top3-notifier.js');
  let calls = 0;
  t.mock.method(global,'fetch',async ()=>{calls++;throw Error('not expected');});
  const end = 900*240;
  const real = Array.from({length:57},(_,i)=>({time:end-19*900+i*300,
    open:101, high:102, low:100, close:101, volume:100, observedBuyQuote:50}));
  const simulated = Array.from({length:19},(_,i)=>({time:end-19*900+i*900,
    open:101, high:102, low:100, close:101, volume:100, observedBuyQuote:null,takerBuyVol:90}));
  const budget = {remaining:4};
  const out = worker.observePerpFlow('VIRTUALUSDT',[{tf:'15m',bars:simulated},{tf:'5m',bars:real}],end+1,1.15,budget);
  assert.equal(out.state,'IDLE');
  assert.equal(out.contextTf,'5m');
  assert.equal(out.source,'REUSED_USD_M');
  assert.equal(calls,0);
  assert.equal(budget.remaining,4);
});

test('small PAPER wallet rounds entry down without inflating risk to meet USD-M minimums',()=>{
  const api=require('../js/strategy/paper-execution');
  const rules={minQty:1,maxQty:100000,stepSize:1,minNotional:5};
  const result=api.sizeWithMarketRules(.1,.097,44.19459765,.5,3,rules);
  assert.equal(result.ok,true);
  assert.equal(result.size.qty,Math.floor(result.size.qty));
  assert.ok(result.size.riskUsd<=44.19459765*.005);
  assert.equal(api.sizeWithMarketRules(.1,.097,5,.5,3,rules).reason,'PAPER_LOTE_ABAIXO_MINIMO_USDM');
  assert.equal(api.sizeWithMarketRules(.1,.097,44,.5,3,null).reason,'PAPER_REGRA_LOTE_USDM_INDISPONIVEL');
});
test('new wallet partials are actual reduce-only lot quantities, not fractional imaginary fills',()=>{
  const api=require('../js/strategy/paper-execution');
  const rules={minQty:1,maxQty:100000,stepSize:1,minNotional:5};
  const p={entry:1,stop:.97,side:'LONG',leverage:3,beTriggerRoePct:35,liq1:1.05,liq2:1.1,target:1.2,stage:0,remaining:1,partialTakePct:25,qtyInitial:7,sizingSnapshot:{orderRules:rules}};
  const result=api.step(p,1.06,null,{});
  assert.equal(result.events.find(e=>e.type==='LIQ1').fraction*7,1);
  const tooSmall=api.step({...p,qtyInitial:3},1.06,null,{});
  assert.equal(tooSmall.stage,0);
  assert.equal(tooSmall.remaining,1);
  assert.equal(tooSmall.events.find(e=>e.type==='LIQ1'),undefined);
});
test('contract catalog refuses stale and missing rules; uses explicit native market filters',()=>{
  const {parse,createRules}=require('../cloud-worker/paper-usdm-order-rules');
  const at=1e9,seed=parse({symbols:[{symbol:'XUSDT',status:'TRADING',quoteAsset:'USDT',contractType:'PERPETUAL',filters:[{filterType:'MARKET_LOT_SIZE',minQty:'1',maxQty:'1000',stepSize:'1'},{filterType:'MIN_NOTIONAL',notional:'5'}]}]},at);
  const rules=createRules({seed,clock:()=>at});
  assert.equal(rules.get('XUSDT').minNotional,5);
  assert.equal(rules.get('MISSING'),null);
  assert.equal(createRules({seed,clock:()=>at+8*86400000}).get('XUSDT'),null);
});

test('lot catalog expiration is visible before fail-closed; unsuccessful refresh keeps genuine timestamp',async()=>{
  const {parse,createRules}=require('../cloud-worker/paper-usdm-order-rules');
  const at=1e9,day=86400000;let now=at;
  const seed=parse({symbols:[{symbol:'XUSDT',status:'TRADING',quoteAsset:'USDT',contractType:'PERPETUAL',filters:[{filterType:'MARKET_LOT_SIZE',minQty:'1',maxQty:'1000',stepSize:'1'},{filterType:'MIN_NOTIONAL',notional:'5'}]}]},at);
  let response={ok:false,status:451};
  const rules=createRules({seed,clock:()=>now,fetchImpl:async()=>response});
  assert.equal(rules.status().state,'FRESH');
  now+=5*day;await rules.refresh();
  assert.equal(rules.status().state,'RENEWAL_DUE');
  assert.equal(rules.status().lastRefreshStatus,'HTTP_451');
  assert.equal(rules.status().observedAt,at);
  assert.ok(rules.get('XUSDT'));
  now+=2*day+1;assert.equal(rules.status().state,'EXPIRED_OR_UNAVAILABLE');
  assert.equal(rules.get('XUSDT'),null);
  response={ok:true,json:async()=>({symbols:[{symbol:'XUSDT',status:'TRADING',quoteAsset:'USDT',contractType:'PERPETUAL',filters:[{filterType:'MARKET_LOT_SIZE',minQty:'2',maxQty:'1000',stepSize:'1'},{filterType:'MIN_NOTIONAL',notional:'5'}]}]})};
  await rules.refresh();assert.equal(rules.get('XUSDT').minQty,2);
  assert.equal(rules.status().observedAt,now);
  assert.equal(rules.status().state,'FRESH');
});

test('lot catalog accepts only newer verified project snapshots after direct HTTP 451; never refreshes an old timestamp',async()=>{
  const {createRules}=require('../cloud-worker/paper-usdm-order-rules');
  const day=86400000,at=1e9;let now=at+7*day+1;
  const seed={source:'BINANCE_USDM_EXCHANGE_INFO',observedAt:at,rows:{XUSDT:[1,1000,1,5]}};
  let copy={...seed};
  const rules=createRules({seed,clock:()=>now,fetchImpl:async url=>url.includes('fapi.binance.com')?{ok:false,status:451}:{ok:true,json:async()=>copy}});
  await rules.refresh();assert.equal(rules.get('XUSDT'),null);
  assert.equal(rules.status().projectRefreshStatus,'INVALID_OR_EXPIRED');
  now+=3600001;copy={...seed,observedAt:now+1};await rules.refresh();
  assert.equal(rules.get('XUSDT'),null);
  now+=3600001;copy={...seed,observedAt:now,rows:{XUSDT:[2,1000,1,5]}};
  await rules.refresh();assert.equal(rules.get('XUSDT').minQty,2);
  assert.equal(rules.status().transport,'PROJECT_SNAPSHOT');
  assert.equal(rules.status().observedAt,now);
  now+=3600001;copy={...seed,observedAt:now-2*3600001};await rules.refresh();
  assert.equal(rules.get('XUSDT').minQty,2);assert.equal(rules.status().projectRefreshStatus,'NO_NEWER_SNAPSHOT');
});
