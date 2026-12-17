'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AutoLoop = require('../js/strategy/auto-scanner-loop.js');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('AutoLoop LTB and Median20 hard gates match the Desk rule semantics', () => {
  const allOff = AutoLoop.evaluateDeskAutoLoopFilters({
    requireLtbBreak: false,
    requireMedian20: false,
    ltbBreakAvailable: false,
    aboveMedian20: false
  });
  const missingLtb = AutoLoop.evaluateDeskAutoLoopFilters({
    requireLtbBreak: true,
    requireMedian20: false,
    ltbBreakAvailable: false,
    aboveMedian20: true
  });
  const belowMedian = AutoLoop.evaluateDeskAutoLoopFilters({
    requireLtbBreak: false,
    requireMedian20: true,
    ltbBreakAvailable: true,
    aboveMedian20: false
  });
  const passed = AutoLoop.evaluateDeskAutoLoopFilters({
    requireLtbBreak: true,
    requireMedian20: true,
    ltbBreakAvailable: true,
    aboveMedian20: true
  });

  assert.equal(allOff.ok, true);
  assert.equal(missingLtb.ok, false);
  assert.equal(missingLtb.veto, 'ltb_break_required_missing_multi_tf');
  assert.equal(belowMedian.ok, false);
  assert.equal(belowMedian.veto, 'median20_below_required');
  assert.equal(passed.ok, true);
});

test('AutoLoop consults current timeframe, cached 1H/4H and F1-F6 5m metrics before emitting signals', () => {
  const source = read('js/strategy/auto-scanner-loop.js');
  assert.ok(source.includes('root.EncryptosDeskTechnicalPack'));
  assert.ok(source.includes('root.EncryptosPhasesF1F6.fetchCandlesSafe(sym, \'5m\', 64)'));
  assert.ok(source.includes('getCachedHtfCandles?.(sym, \'1h\')'));
  assert.ok(source.includes('getCachedHtfCandles?.(sym, \'4h\')'));
  assert.ok(source.includes('prefetchHtfContext(sym, filterOnlyTimeframes)'));
  assert.ok(source.includes('deskFilterEvidence'));
  assert.ok(source.includes('evaluateDeskAutoLoopFilters'));
  assert.ok(source.includes('if (!deskFilterResult.ok)'));
});

test('Fractal engine exposes read-only cached candles for the Desk AutoLoop LTB check', () => {
  const source = read('js/strategy/fractal-mtf-engine.js');
  assert.ok(source.includes('getCachedHtfCandles: function (symbol, timeframe)'));
  assert.ok(source.includes('return cached && Array.isArray(cached.candles) ? cached.candles.slice() : []'));
});

test('Paper Bot repeats Desk evidence checks for automated AutoLoop and Super Panel entries', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  assert.ok(source.includes("['RADAR_AUTO_LOOP', 'SUPER_PANEL_RADAR'].includes(meta.sourcePipeline) && cfg.requireLtbBreak === true && meta.ltbBroken !== true"));
  assert.ok(source.includes("['RADAR_AUTO_LOOP', 'SUPER_PANEL_RADAR'].includes(meta.sourcePipeline) && cfg.requireMedian20 !== false && meta.aboveMedian20 !== true"));
  assert.ok(source.includes('sourcePipeline: String(rawOrder?.sourcePipeline || options.sourcePipeline || \'\')'));
  assert.ok(source.includes('deskFilterEvidence: rawOrder?.deskFilterEvidence'));
  assert.ok(source.includes('deskFilterEvidence: sig.deskFilterEvidence || null'));
});

test('Super Panel uses the shared technical pack for multi-timeframe LTB and Median20 entry gates', () => {
  const source = read('js/ui/super-ensemble-panel.js');
  assert.ok(source.includes('root.EncryptosDeskTechnicalPack'));
  assert.ok(source.includes('calcTechPack(candlesTf, tf)'));
  assert.ok(source.includes('calcTechPack(c1h, \'1h\')'));
  assert.ok(source.includes('calcTechPack(c4h, \'4h\')'));
  assert.ok(source.includes('deskStrategyCfg.requireLtbBreak'));
  assert.ok(source.includes('deskStrategyCfg.requireMedian20'));
  assert.ok(source.includes("sourcePipeline: 'SUPER_PANEL_RADAR'"));
  assert.ok(source.includes('aboveMedian20: auditedItem.aboveMedian20 === true'));
});

test('main terminal loads the canonical strategy playbook before the updated Super Panel', () => {
  const source = read('js/ui/index-bootstrap.js');
  assert.ok(source.includes('./js/strategy/strategy-playbook.js?v=1.0.0'));
  assert.ok(source.includes('./js/ui/super-ensemble-panel.js?v=1.5.0'));
  assert.ok(source.indexOf('strategy-playbook.js') < source.indexOf('super-ensemble-panel.js'));
});

test('main terminal loads the shared technical pack before the AutoLoop controller', () => {
  const html = read('index.html');
  const tech = html.indexOf('desk-technical-pack.js');
  const loop = html.indexOf('auto-scanner-loop.js');
  assert.ok(tech >= 0);
  assert.ok(loop > tech);
});
