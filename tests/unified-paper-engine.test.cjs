'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../js/strategy/unified-paper-engine.js');

const cfg = { partialTakePct: 25, autoTightenVacuum: false };

function radarPosition() {
  return {
    id: 'PAPER_RADAR_TEST',
    source: 'PAPER_RADAR',
    symbol: 'ALTUSDT',
    side: 'LONG',
    entry: 100,
    stop: 97,
    liq1: 103,
    liq2: 105,
    target: 110,
    leverage: 10,
    beTriggerRoePct: 10,
    partialTakePct: 25,
    qtyInitial: 4,
    qtyOpen: 4,
    marginUsd: 40,
    notionalInitial: 400,
    partials: [],
    realizedUsd: 0,
    realizedGrossUsd: 0,
    feesUsd: 0,
    hitLiq1: false,
    hitLiq2: false,
    beLocked: false
  };
}

function cloudPosition() {
  return {
    id: 'PAPER_CLOUD_TEST',
    source: 'PAPER_CLOUD',
    symbol: 'ALTUSDT',
    side: 'LONG',
    entry: 100,
    stop: 97,
    liq1: 103,
    liq2: 105,
    target: 110,
    leverage: 10,
    beTriggerRoePct: 10,
    partialTakePct: 25,
    partialStage: 0,
    remWeight: 1,
    sizingSnapshot: {
      plannedQty: 4,
      plannedMarginUsd: 40,
      plannedNotionalUsd: 400
    },
    partials: [],
    realizedRoePct: 0,
    beLocked: false
  };
}

test('Cloud and Radar produce identical partials, stops, remaining size and close decisions', () => {
  let radar = radarPosition();
  let cloud = cloudPosition();

  for (const price of [100, 103, 105, 108, 110]) {
    const radarStep = Engine.transition(radar, price, null, cfg);
    const cloudStep = Engine.transition(cloud, price, null, cfg);
    assert.equal(radarStep.ok, true);
    assert.equal(cloudStep.ok, true);

    radar = radarStep.position;
    cloud = cloudStep.position;

    assert.equal(radar.stop, cloud.stop);
    assert.equal(radar.beLocked, cloud.beLocked);
    assert.equal(radar.partialStage, cloud.partialStage);
    assert.equal(radar.remWeight, cloud.remWeight);
    assert.equal(radar.qtyOpen, cloud.qtyOpen);
    assert.equal(radarStep.close, cloudStep.close);
    assert.deepEqual(
      radarStep.events.map((event) => event.type),
      cloudStep.events.map((event) => event.type)
    );
    assert.ok(Math.abs(radar.realizedUsd - cloud.realizedUsd) < 1e-8);
    assert.ok(Math.abs(radar.realizedGrossUsd - cloud.realizedGrossUsd) < 1e-8);
    assert.ok(Math.abs(radar.feesUsd - cloud.feesUsd) < 1e-8);
    assert.ok(Math.abs(radar.realizedRoePct - cloud.realizedRoePct) < 1e-8);
  }

  assert.equal(radar.partialStage, 2);
  assert.equal(radar.remWeight, 0.5);
  assert.equal(radar.qtyOpen, 2);
  assert.equal(radar.partials.length, 2);
  assert.equal(cloud.partials.length, 2);
  assert.deepEqual(radar.partials.map((partial) => partial.qty), [1, 1]);
  assert.deepEqual(cloud.partials.map((partial) => partial.qty), [1, 1]);
  assert.equal(radar.realizedUsd, cloud.realizedUsd);
});

test('a Cloud snapshot with legacy partials resumes without losing or re-crediting realized PnL', () => {
  const position = cloudPosition();
  position.partialStage = 1;
  position.remWeight = 0.75;
  position.beLocked = true;
  position.realizedRoePct = 7.11375;
  position.partials = [{
    step: 'LIQ1',
    price: 103,
    qty: 1,
    grossUsd: 3,
    feesUsd: 0.1545,
    netUsd: 2.8455,
    at: 1000
  }];

  const result = Engine.transition(position, 103, null, cfg);
  assert.equal(result.ok, true);
  assert.ok(Math.abs(result.position.realizedUsd - 2.8455) < 1e-8);
  assert.equal(result.events.some((event) => event.fraction), false);

  const afterRestart = JSON.parse(JSON.stringify(result.position));
  const second = Engine.transition(afterRestart, 103, null, cfg);
  assert.equal(second.ok, true);
  assert.ok(Math.abs(second.position.realizedUsd - 2.8455) < 1e-8);
  assert.equal(second.events.some((event) => event.fraction), false);
});

test('shared reserve and commit helpers preserve idempotent recovery and release failed commits', async () => {
  const reservation = {
    reservationId: 'r_test',
    positionId: 'PAPER_test',
    status: 'RESERVED'
  };
  let released = null;
  const ledger = {
    async reserveOpen() {
      return { ok: true, reservation };
    },
    async commitOpen(id, position) {
      assert.equal(id, reservation.reservationId);
      return { ok: true, position: { id: position.id, snapshot: position } };
    },
    async releaseReservation(id, reason) {
      released = { id, reason };
      return { ok: true };
    }
  };

  const reserved = await Engine.reserveOpen(ledger, { symbol: 'ALTUSDT' });
  assert.equal(reserved.ok, true);
  assert.equal(reserved.reservation.positionId, 'PAPER_test');

  const committed = await Engine.commitOpen(ledger, reservation, { id: 'PAPER_test' });
  assert.equal(committed.ok, true);
  assert.equal(committed.position.id, 'PAPER_test');

  const recoveredLedger = {
    async reserveOpen() {
      return {
        ok: true,
        status: 'OPEN',
        position: { id: 'PAPER_test', snapshot: { id: 'PAPER_test', symbol: 'ALTUSDT' } }
      };
    }
  };
  const recovered = await Engine.reserveOpen(recoveredLedger, { symbol: 'ALTUSDT' });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.position.snapshot.symbol, 'ALTUSDT');

  const failedLedger = {
    async commitOpen() {
      return { ok: false, reason: 'commit_failed' };
    },
    async releaseReservation(id, reason) {
      released = { id, reason };
      return { ok: true };
    }
  };
  const failed = await Engine.commitOpen(failedLedger, reservation, { id: 'PAPER_test' });
  assert.equal(failed.ok, false);
  assert.deepEqual(released, { id: 'r_test', reason: 'commit_failed' });
});
