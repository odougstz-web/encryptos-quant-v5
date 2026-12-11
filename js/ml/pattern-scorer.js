(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EncryptosPatternScorer = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

function createVaultScorer({ DNA_DIMENSIONS, TOTAL_WEIGHT, clamp }) {
function computeWeightedSimilarityPct(vecA, vecB) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== 16 || vecB.length !== 16) return 0;
    let dot = 0, normA = 0, normB = 0, sqDist = 0;
    for (let j = 0; j < 16; j++) {
      const w = DNA_DIMENSIONS[j].weight;
      const a = Number(vecA[j]) || 0;
      const b = Number(vecB[j]) || 0;
      dot += w * a * b;
      normA += w * a * a;
      normB += w * b * b;
      const diff = a - b;
      sqDist += w * diff * diff;
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    const cos01 = (1 + (denom > 1e-9 ? clamp(dot / denom, -1, 1) : 0)) / 2;
    const dist01 = Math.exp(-1.28 * Math.sqrt(sqDist / TOTAL_WEIGHT));
    return Number(clamp((0.56 * cos01 + 0.44 * dist01) * 100, 0, 99.9).toFixed(1));
  }
  return computeWeightedSimilarityPct;
}

function createContextScorer({ VEC16_WEIGHTS, WEIGHT_SUM, clamp }) {
function calcSimilarityPct(vecA, vecB) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== 16 || vecB.length !== 16) return 0;
    let dot = 0, nA = 0, nB = 0, sq = 0;
    for (let i = 0; i < 16; i++) {
      const w = VEC16_WEIGHTS[i], a = Number(vecA[i]) || 0, b = Number(vecB[i]) || 0;
      dot += w * a * b; nA += w * a * a; nB += w * b * b;
      sq += w * (a - b) * (a - b);
    }
    const cos01 = (1 + (nA > 1e-9 && nB > 1e-9 ? clamp(dot / (Math.sqrt(nA) * Math.sqrt(nB)), -1, 1) : 0)) / 2;
    const rbf01 = Math.exp(-1.25 * Math.sqrt(sq / WEIGHT_SUM));
    return Number(Math.max(0, Math.min(99.9, (0.55 * cos01 + 0.45 * rbf01) * 100)).toFixed(1));
  }
  return calcSimilarityPct;
}

  return { createVaultScorer, createContextScorer };
});
