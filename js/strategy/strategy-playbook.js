(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EncryptosStrategyPlaybook = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STRATEGIES = Object.freeze({
    E1: Object.freeze({
      key: 'E1', bucket: 'E1_WAVE_START', title: 'Começo da onda',
      engine: 'E1_BOX_IGNITION',
      stages: ['Caixa inicial', 'Preço próximo da origem', 'Rompimento', 'Fluxo confirma']
    }),
    E2: Object.freeze({
      key: 'E2', bucket: 'E2_PULLBACK', title: 'Pullback / Reload',
      engine: 'E2_RELOAD_INCUBATOR',
      stages: ['Primeiro impulso', 'Toque na zona', 'Estrutura preservada', 'Retomada confirmada']
    }),
    E3: Object.freeze({
      key: 'E3', bucket: 'E3_NEW_OPPORTUNITY', title: 'Segunda perna',
      engine: 'E3_SWEEP_LTB',
      stages: ['Primeiro impulso', 'Nova acumulação', 'Caixa formada', 'Rompimento da segunda perna']
    })
  });

  function bool(value) { return value === true; }
  function keyForBucket(bucket) {
    var found = Object.keys(STRATEGIES).find(function (key) { return STRATEGIES[key].bucket === bucket; });
    return found || null;
  }
  function evaluate(input) {
    var x = input && typeof input === 'object' ? input : {};
    var selectedKey = keyForBucket(x.bucket);
    var shared = {
      flow: bool(x.flowConfirmed),
      trend: bool(x.trendConfirmed),
      exhausted: bool(x.exhaustionDetected),
      shielded: bool(x.shieldVeto),
      extended: bool(x.extended)
    };
    var e1 = {
      base: bool(x.initialBaseFormed),
      origin: !shared.extended && bool(x.nearOrigin),
      breakout: bool(x.firstImpulseBreakout)
    };
    e1.criteriaMet = e1.base && e1.origin && e1.breakout && shared.flow && shared.trend && !shared.exhausted && !shared.shielded;
    e1.ready = selectedKey === 'E1' && e1.criteriaMet;
    var e2 = {
      impulse: bool(x.firstImpulseDone),
      touch: bool(x.pullbackTouchedZone),
      structure: bool(x.pullbackHeldStructure),
      reclaim: bool(x.pullbackReclaimed)
    };
    e2.criteriaMet = e2.impulse && e2.touch && e2.structure && e2.reclaim && shared.flow && shared.trend && !shared.exhausted && !shared.shielded;
    e2.ready = selectedKey === 'E2' && e2.criteriaMet;
    var e3 = {
      impulse: bool(x.firstImpulseDone),
      base: bool(x.secondBaseFormed),
      box: bool(x.secondBoxFormed),
      breakout: bool(x.secondLegBreakout)
    };
    e3.criteriaMet = e3.impulse && e3.base && e3.box && e3.breakout && shared.flow && shared.trend && !shared.exhausted && !shared.shielded;
    e3.ready = selectedKey === 'E3' && e3.criteriaMet;

    var byStrategy = { E1: e1, E2: e2, E3: e3 };
    var selected = selectedKey ? byStrategy[selectedKey] : null;
    var ready = Boolean(selected && selected.ready);
    var reason = '';
    if (!selectedKey) reason = 'Estratégia não identificada: aguardando classificação explícita.';
    else if (shared.shielded) reason = String(x.shieldReason || 'Proteção de mercado ativa.');
    else if (shared.exhausted) reason = 'Exaustão detectada: aguardar nova estrutura.';
    else if (!shared.flow) reason = 'Aguardando confirmação de fluxo.';
    else if (!shared.trend) reason = 'Aguardando alinhamento de tendência e regime.';
    else if (selectedKey === 'E1' && !e1.base) reason = 'E1: aguardando formação da caixa inicial.';
    else if (selectedKey === 'E1' && !e1.origin) reason = 'E1: movimento já afastado da origem; não perseguir.';
    else if (selectedKey === 'E1' && !e1.breakout) reason = 'E1: caixa pronta, aguardando rompimento confirmado.';
    else if (selectedKey === 'E2' && !e2.impulse) reason = 'E2: aguardando o primeiro impulso.';
    else if (selectedKey === 'E2' && !e2.touch) reason = 'E2: primeiro impulso ocorreu; aguardando pullback à zona.';
    else if (selectedKey === 'E2' && !e2.structure) reason = 'E2: pullback ainda não preservou a estrutura.';
    else if (selectedKey === 'E2' && !e2.reclaim) reason = 'E2: pullback tocou a zona; aguardando retomada.';
    else if (selectedKey === 'E3' && !e3.impulse) reason = 'E3: aguardando confirmação do primeiro impulso.';
    else if (selectedKey === 'E3' && !e3.base) reason = 'E3: primeiro impulso concluído; aguardando reacumulação.';
    else if (selectedKey === 'E3' && !e3.box) reason = 'E3: reacumulação identificada; aguardando caixa válida.';
    else if (selectedKey === 'E3' && !e3.breakout) reason = 'E3: segunda base pronta; aguardando o novo arranque.';
    else reason = ready ? 'Gatilho específico da estratégia confirmado.' : 'Aguardando confirmação do estágio.';
    return {
      schema: 'encryptos.strategy-playbook.v1',
      selectedKey,
      selectedBucket: selectedKey ? STRATEGIES[selectedKey].bucket : null,
      selectedEngine: selectedKey ? STRATEGIES[selectedKey].engine : null,
      ready,
      status: ready ? 'TRIGGERED' : 'ARMING',
      reason,
      shared,
      byStrategy,
      stages: selectedKey ? STRATEGIES[selectedKey].stages.slice() : []
    };
  }

  return { VERSION: '1.0.0', STRATEGIES: STRATEGIES, keyForBucket: keyForBucket, evaluate: evaluate };
});
