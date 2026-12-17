'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
  path.join(__dirname, '../js/ui/super-ensemble-panel.js'),
  'utf8'
);

test('E1 só confirma ignição inicial na própria gaveta e perto da origem', () => {
  assert.match(source, /candidate\.bucket === 'E1_WAVE_START'[\s\S]{0,180}candidate\.accum\.maxRng >= 3/);
  assert.match(source, /e1AtOrigin[\s\S]{0,240}distEma29Pct <= 3\.6[\s\S]{0,100}effDistBaseAtr <= 2\.45/);
  assert.match(source, /candidate\.bucket === 'E1_WAVE_START'[\s\S]{0,120}e1AtOrigin[\s\S]{0,120}releaseNow/);
});

test('E2 exige toque na zona de EMA, estrutura preservada e retomada', () => {
  assert.match(source, /pullbackTouchedZone[\s\S]{0,220}closedBar\.low <= ema29 \* 1\.012/);
  assert.match(source, /pullbackHeldStructure[\s\S]{0,180}closedBar\.close >= ema21 \* 0\.997/);
  assert.match(source, /candidate\.bucket === 'E2_PULLBACK'[\s\S]{0,100}triadPowerConfirmed && reloadSignal/);
  assert.match(source, /effDistBaseAtr <= 2\.0/);
});

test('E3 exige primeiro impulso, reacumulação e rompimento da nova caixa', () => {
  assert.match(source, /candidate\.hadFirstShot[\s\S]{0,100}candidate\.accum\.hasHtfAccum[\s\S]{0,80}candidate\.accum\.maxRng >= 3/);
  assert.match(source, /secondLegBaseReady[\s\S]{0,500}secondLegBreakout/);
  assert.match(source, /candidate\.bucket === 'E3_NEW_OPPORTUNITY'[\s\S]{0,100}triadPowerConfirmed && springOr2ndWave/);
});

test('cada gatilho é exclusivo da estratégia classificada e ranking não autoriza entrada sozinho', () => {
  assert.match(source, /candidate\.bucket === 'E1_WAVE_START'[\s\S]{0,100}e1AtOrigin/);
  assert.match(source, /candidate\.bucket === 'E2_PULLBACK'[\s\S]{0,100}reloadSignal/);
  assert.match(source, /candidate\.bucket === 'E3_NEW_OPPORTUNITY'[\s\S]{0,100}springOr2ndWave/);
  assert.match(source, /candidate\.bucketState === 'TRIGGERED' && winner\.triggered && playbookReady && !candleShieldVeto/);
});
