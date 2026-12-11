(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartTraining = function (__eqDeps) {

function scoreSampleWithMlModel(vec) {
      if (!__eqDeps.STATE.mlModel || !Array.isArray(__eqDeps.STATE.mlModel.weights) || !Array.isArray(vec)) return null;
      let z = __eqDeps.STATE.mlModel.bias || 0;
      for (let i = 0; i < Math.min(vec.length, __eqDeps.STATE.mlModel.weights.length); i++) z += vec[i] * __eqDeps.STATE.mlModel.weights[i];
      return Math.round((1 / (1 + Math.exp(-Math.max(-15, Math.min(15, z))))) * 100);
    }

function extractMlFeatureVecFromBar(feats, idx) {
      const f = feats[idx];
      if (!f) return [0, 0, 0, 0, 0, 0, 0, 0];
      return [
        f.oiGreenBull ? 1 : -0.5,
        f.lsrGreenBull ? 1 : -0.5,
        Math.min(2.5, (f.tpsJumpRatio || 1) - 1),
        Math.max(-2, Math.min(2, (f.cvdImb4Pct || 0) / 4)),
        Math.max(-2, Math.min(2, (f.expBtc || 0) / 5)),
        Math.min(2, (f.coilDurationBars || 0) / 4),
        (f.rsi >= 48 && f.rsi <= 69) ? 1 : -0.6,
        (f.boxSweepReclaimUp || f.rangeReleaseUp) ? 1.2 : (f.inDecisionZone ? -0.6 : 0.2)
      ];
    }

function inspectCandleForMl(clickedTime) {
      if (!window.EncryptosBacktestEngine || __eqDeps.STATE.candles.length < 35) return;
      const feats = window.EncryptosBacktestEngine.buildFeatureMatrix({
        symbol: __eqDeps.STATE.symbol, tf: __eqDeps.STATE.tf, candles: __eqDeps.STATE.candles,
        btcCandles: __eqDeps.STATE.btcCandles, oiPoints: __eqDeps.STATE.oiPoints, lsrPoints: __eqDeps.STATE.lsrPoints,
        fundingRate: __eqDeps.STATE.fundingRate, eassetsSnapshot: __eqDeps.STATE.eassetsMap[__eqDeps.STATE.symbol] || null,
        timelineRows: __eqDeps.STATE.timelineMap[__eqDeps.STATE.symbol] || []
      });
      const idx = feats.findIndex((f) => f.time === clickedTime);
      if (idx < 10) return;

      const f0 = feats[idx];
      const entry = f0.close;
      const risk = Math.max(f0.atr * 0.8, entry * 0.004);
      let maxH = entry, minL = entry;
      const end = Math.min(feats.length - 1, idx + __eqDeps.STATE.mlHorizonBars);
      for (let k = idx + 1; k <= end; k++) {
        if (feats[k].high > maxH) maxH = feats[k].high;
        if (feats[k].low < minL) minL = feats[k].low;
      }
      const mfeR = Number(((maxH - entry) / risk).toFixed(2));
      const maeR = Number(((entry - minL) / risk).toFixed(2));
      const mfePct = Number((((maxH - entry) / entry) * 100).toFixed(2));
      const label = (mfeR >= __eqDeps.STATE.mlTargetR && maeR < 1.15) ? 1 : 0;

      __eqDeps.STATE.mlSelectedTime = clickedTime;
      __eqDeps.STATE.mlSelectedSnapshot = {
        id: `${__eqDeps.STATE.symbol}_${__eqDeps.STATE.tf}_${clickedTime}`,
        symbol: __eqDeps.STATE.symbol, tf: __eqDeps.STATE.tf, time: clickedTime, price: entry,
        rsi: Number((f0.rsi || 50).toFixed(1)),
        tpsJump: Number((f0.tpsJumpRatio || 1).toFixed(2)),
        cvdPct: Number((f0.cvdImb4Pct || 0).toFixed(2)),
        expBtc: Number((f0.expBtc || 0).toFixed(2)),
        rangeLvl: Math.max(f0.preMaxRangeLvl || 0, f0.rangeLvl || 0),
        mfePct, mfeR, maeR, label,
        vec: (0, __eqDeps.extractMlFeatureVecFromBar)(feats, idx)
      };

      (0, __eqDeps.applyChartMarkers)();
      (0, __eqDeps.renderMlSidebar)();
    }

function autoMineCurrentChartToMl() {
      if (!window.EncryptosBacktestEngine || __eqDeps.STATE.candles.length < 40) { (0, __eqDeps.showToast)('Aguarde os candles carregarem.', 'err'); return; }
      const feats = window.EncryptosBacktestEngine.buildFeatureMatrix({
        symbol: __eqDeps.STATE.symbol, tf: __eqDeps.STATE.tf, candles: __eqDeps.STATE.candles,
        btcCandles: __eqDeps.STATE.btcCandles, oiPoints: __eqDeps.STATE.oiPoints, lsrPoints: __eqDeps.STATE.lsrPoints
      });
      const existingIds = new Set(__eqDeps.STATE.mlDataset.map((d) => d.id));
      let added = 0;

      for (let i = 15; i < feats.length - __eqDeps.STATE.mlHorizonBars; i += 3) {
        const f0 = feats[i];
        if (!f0.hftIgnited && !f0.coiledFuel) continue;
        const id = `${__eqDeps.STATE.symbol}_${__eqDeps.STATE.tf}_${f0.time}`;
        if (existingIds.has(id)) continue;

        const entry = f0.close, risk = Math.max(f0.atr * 0.8, entry * 0.004);
        let maxH = entry, minL = entry;
        for (let k = i + 1; k <= i + __eqDeps.STATE.mlHorizonBars; k++) {
          if (feats[k].high > maxH) maxH = feats[k].high;
          if (feats[k].low < minL) minL = feats[k].low;
        }
        const mfeR = Number(((maxH - entry) / risk).toFixed(2));
        const maeR = Number(((entry - minL) / risk).toFixed(2));
        const mfePct = Number((((maxH - entry) / entry) * 100).toFixed(2));
        const label = (mfeR >= __eqDeps.STATE.mlTargetR && maeR < 1.15) ? 1 : 0;

        __eqDeps.STATE.mlDataset.push({
          id, symbol: __eqDeps.STATE.symbol, tf: __eqDeps.STATE.tf, time: f0.time, price: entry,
          rsi: Number((f0.rsi || 50).toFixed(1)),
          tpsJump: Number((f0.tpsJumpRatio || 1).toFixed(2)),
          cvdPct: Number((f0.cvdImb4Pct || 0).toFixed(2)),
          expBtc: Number((f0.expBtc || 0).toFixed(2)),
          rangeLvl: Math.max(f0.preMaxRangeLvl || 0, f0.rangeLvl || 0),
          mfePct, mfeR, maeR, label,
          vec: (0, __eqDeps.extractMlFeatureVecFromBar)(feats, i)
        });
        existingIds.add(id);
        added++;
      }

      if (__eqDeps.STATE.mlDataset.length > 1500) __eqDeps.STATE.mlDataset = __eqDeps.STATE.mlDataset.slice(-1500);
      (0, __eqDeps.safeLsSet)(__eqDeps.ML_DATASET_KEY, __eqDeps.STATE.mlDataset);
      (0, __eqDeps.renderMlSidebar)();
      (0, __eqDeps.renderMlWorkspaceModal)();
      (0, __eqDeps.showToast)(`⚡ +${added} velas mineradas (${__eqDeps.STATE.mlDataset.length} total)!`, 'ok');
    }

function trainLogisticMlModel() {
      const ds = __eqDeps.STATE.mlDataset.filter((d) => Array.isArray(d.vec) && d.vec.length === 8);
      if (ds.length < 12) { (0, __eqDeps.showToast)('Mine ao menos 12 velas antes de treinar.', 'err'); return; }
      const w = new Array(8).fill(0);
      let b = 0;
      const lr = 0.08;

      for (let epoch = 0; epoch < 140; epoch++) {
        for (const row of ds) {
          let z = b;
          for (let j = 0; j < 8; j++) z += w[j] * row.vec[j];
          const pred = 1 / (1 + Math.exp(-Math.max(-15, Math.min(15, z))));
          const err = pred - (row.label ? 1 : 0);
          b -= lr * err;
          for (let j = 0; j < 8; j++) w[j] -= lr * (err * row.vec[j] + 0.002 * w[j]);
        }
      }

      let correct = 0;
      for (const row of ds) {
        let z = b;
        for (let j = 0; j < 8; j++) z += w[j] * row.vec[j];
        if (((1 / (1 + Math.exp(-z))) >= 0.5 ? 1 : 0) === row.label) correct++;
      }
      const acc = Math.round((correct / ds.length) * 100);
      __eqDeps.STATE.mlModel = { weights: w.map((n) => Number(n.toFixed(4))), bias: Number(b.toFixed(4)), samples: ds.length, accuracy: acc, trainedAt: Date.now() };
      (0, __eqDeps.safeLsSet)(__eqDeps.ML_MODEL_KEY, __eqDeps.STATE.mlModel);
      (0, __eqDeps.renderMlSidebar)();
      (0, __eqDeps.renderMlWorkspaceModal)();
      (0, __eqDeps.showToast)(`🧠 Modelo ML treinado (${ds.length} velas · Acc ${acc}%)!`, 'ok');
    }

    return { scoreSampleWithMlModel, extractMlFeatureVecFromBar, inspectCandleForMl, autoMineCurrentChartToMl, trainLogisticMlModel };
  };
})(window);
