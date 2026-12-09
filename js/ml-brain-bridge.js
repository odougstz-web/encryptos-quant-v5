/** Indicador do modelo publicado pelo treinador em /encryptos_v5/ml_brain_live. */
(function () {
  'use strict';

  const POLL_MS = 15000;
  let button, dialog, content, status;
  let model = null;
  let generation = 0;
  let inFlight = false;

  function number(value, suffix = '') {
    return typeof value === 'number' && Number.isFinite(value) ? `${value}${suffix}` : '—';
  }

  function weight(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(4) : '—';
  }

  function line(label, value) {
    const row = document.createElement('p');
    const heading = document.createElement('strong');
    heading.textContent = `${label}: `;
    row.append(heading, document.createTextNode(value));
    content.appendChild(row);
  }

  function render() {
    button.textContent = model
      ? `🧠 ML ${number(model.totalSamplesInDb)} • OOS ${number(model.winModel?.oosAccuracyPct, '%')}`
      : '🧠 ML — • OOS —%';
    button.title = status;
    content.replaceChildren();
    line('Estado', status);
    if (!model) return;
    line('Amostras no modelo', number(model.totalSamplesInDb));
    line('Treino / teste OOS', `${number(model.trainCount)} / ${number(model.oosTestCount)}`);
    line('Acurácia OOS (Win)', number(model.winModel?.oosAccuracyPct, '%'));
    line('Taxa de Win OOS: base / selecionados', `${number(model.winModel?.baseOosWinRatePct, '%')} / ${number(model.winModel?.mlOosWinRatePct, '%')}`);
    line('Selecionados no teste OOS', number(model.winModel?.oosSelectedCount));
    line('Treinado em', Number.isFinite(model.trainedAt) ? new Date(model.trainedAt).toLocaleString('pt-BR') : '—');

    const title = document.createElement('h3');
    title.textContent = 'Pesos aprendidos';
    title.style.cssText = 'font-weight:800;color:#e9d5ff;margin:16px 0 6px';
    content.appendChild(title);
    const table = document.createElement('table');
    table.style.cssText = 'width:100%;text-align:left;border-collapse:collapse;font-size:12px';
    const header = document.createElement('tr');
    ['Indicador', 'Win', 'Mega'].forEach(text => {
      const th = document.createElement('th');
      th.textContent = text;
      th.style.cssText = 'padding:6px;border-bottom:1px solid #374151';
      header.appendChild(th);
    });
    table.appendChild(header);
    const names = Array.isArray(model.featureNames) ? model.featureNames : [];
    const wins = Array.isArray(model.winModel?.weights) ? model.winModel.weights : [];
    const megas = Array.isArray(model.megaModel?.weights) ? model.megaModel.weights : [];
    for (let i = 0; i < Math.max(names.length, wins.length, megas.length); i++) {
      const row = document.createElement('tr');
      [typeof names[i] === 'string' ? names[i] : `Indicador ${i + 1}`, weight(wins[i]), weight(megas[i])].forEach(text => {
        const cell = document.createElement('td');
        cell.textContent = text;
        cell.style.cssText = 'padding:6px;border-bottom:1px solid #202938;overflow-wrap:anywhere';
        row.appendChild(cell);
      });
      table.appendChild(row);
    }
    content.appendChild(table);
    if (!names.length && !wins.length && !megas.length) line('Pesos', 'Indisponíveis');
  }

  async function refresh() {
    if (inFlight) return;
    const cfg = window.EncryptosCloudSync?.getConfig?.();
    if (!cfg?.enabled || !cfg.dbUrl || !cfg.dbUrl.startsWith('https://')) {
      model = null;
      status = 'Nuvem desativada ou não configurada.';
      render();
      return;
    }
    const requestGeneration = generation;
    inFlight = true;
    try {
      const url = `${cfg.dbUrl.replace(/\/+$/, '')}/encryptos_v5/ml_brain_live.json`;
      const secret = String(cfg.authSecret || '').trim();
      const response = await fetch(secret ? `${url}?auth=${encodeURIComponent(secret)}` : url, { cache: 'no-store' });
      if (!response.ok) throw new Error('cloud request failed');
      const data = await response.json();
      if (requestGeneration !== generation) return;
      if (data && data.schema === 'encryptos.ml.brain.v1' && data.isRealTrainedModel === true) {
        model = data;
        status = 'Modelo publicado na Nuvem. Atualização consultada a cada 15 segundos.';
      } else {
        model = null;
        status = data == null ? 'Aguardando publicação do modelo na Nuvem.' : 'Modelo publicado em formato não reconhecido.';
      }
    } catch (_) {
      if (requestGeneration !== generation) return;
      status = model ? 'Falha ao atualizar; exibindo a última leitura desta página.' : 'Não foi possível consultar o modelo na Nuvem.';
    } finally {
      if (requestGeneration === generation) {
        inFlight = false;
        render();
      }
    }
  }

  function start() {
    const cloudButton = document.getElementById('btn-cloud-sync');
    if (!cloudButton || document.getElementById('btn-ml-brain')) return;
    button = document.createElement('button');
    button.id = 'btn-ml-brain';
    button.type = 'button';
    button.className = 'px-2.5 py-1.5 rounded-xl bg-[#c084fc]/15 hover:bg-[#c084fc]/25 border border-[#c084fc]/50 text-[#e9d5ff] font-mono text-[11px] font-extrabold transition shrink-0';
    button.style.whiteSpace = 'nowrap';
    button.setAttribute('aria-haspopup', 'dialog');
    cloudButton.insertAdjacentElement('afterend', button);

    dialog = document.createElement('div');
    dialog.id = 'ml-brain-dialog';
    dialog.hidden = true;
    dialog.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.75);display:none;align-items:center;justify-content:center;padding:16px';
    dialog.innerHTML = '<section role="dialog" aria-modal="true" aria-labelledby="ml-brain-title" style="background:#11161d;color:#edf2f7;border:1px solid #c084fc;border-radius:16px;padding:18px;width:min(100%,560px);max-height:85vh;overflow:auto;font:13px system-ui"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2 id="ml-brain-title" style="font-size:16px;font-weight:800">🧠 Cérebro ML</h2><button type="button" data-close-ml style="color:#e9d5ff;font-size:20px" aria-label="Fechar">×</button></div><div data-ml-content style="line-height:1.7;margin-top:10px"></div></section>';
    document.body.appendChild(dialog);
    content = dialog.querySelector('[data-ml-content]');
    const close = () => { dialog.hidden = true; dialog.style.display = 'none'; button.focus(); };
    button.addEventListener('click', () => { dialog.hidden = false; dialog.style.display = 'flex'; dialog.querySelector('[data-close-ml]').focus(); });
    dialog.querySelector('[data-close-ml]').addEventListener('click', close);
    dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !dialog.hidden) close(); });
    window.addEventListener('eq:cloud-config-updated', () => {
      generation++;
      inFlight = false;
      model = null;
      status = 'Consultando modelo na Nuvem...';
      render();
      refresh();
    });
    window.addEventListener('focus', () => refresh());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    status = 'Consultando modelo na Nuvem...';
    render();
    refresh();
    setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
