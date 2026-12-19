(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalStorage = function (__eqDeps) {

function saveRiskState() {
      try {
        localStorage.setItem(__eqDeps.RISK_STORE_KEY, JSON.stringify({
          risk: __eqDeps.state.risk, openPositions: __eqDeps.state.openPositions, journal: __eqDeps.state.journal.slice(0, 120)
        }));
      } catch (_) {}
    }

function loadRiskState() {
      try {
        const saved = JSON.parse(localStorage.getItem(__eqDeps.RISK_STORE_KEY) || 'null');
        if (saved && typeof saved === 'object') {
          if (saved.risk) __eqDeps.state.risk = { ...__eqDeps.state.risk, ...saved.risk };
          if (Array.isArray(saved.openPositions)) __eqDeps.state.openPositions = saved.openPositions;
          if (Array.isArray(saved.journal)) __eqDeps.state.journal = saved.journal;
        }
      } catch (_) {}
    }

function openSnapshotDB() {
      return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('No IDB'));
        const req = indexedDB.open(__eqDeps.DB_NAME, __eqDeps.DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

async function saveSnapshotToDb(source, rawJson, summaryMap, coinCount) {
      try {
        const db = await (0, __eqDeps.openSnapshotDB)();
        const id = `SNAP_${Date.now()}`;
        const rec = { id, ts: Date.now(), source, coinCount, summaryMap, rawJson: rawJson.length < 35000000 ? rawJson : '' };
        await new Promise((res, rej) => {
          const tx = db.transaction('snapshots', 'readwrite');
          tx.objectStore('snapshots').put(rec);
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        });
        const all = await (0, __eqDeps.listSnapshotsFromDb)();
        if (all.length > 5) {
          const txDel = db.transaction('snapshots', 'readwrite');
          for (const old of all.slice(5)) txDel.objectStore('snapshots').delete(old.id);
        }
        return id;
      } catch (_) { return null; }
    }

async function listSnapshotsFromDb() {
      try {
        const db = await (0, __eqDeps.openSnapshotDB)();
        return await new Promise((res) => {
          const tx = db.transaction('snapshots', 'readonly');
          const req = tx.objectStore('snapshots').getAll();
          req.onsuccess = () => res((req.result || []).sort((a, b) => b.ts - a.ts));
          req.onerror = () => res([]);
        });
      } catch (_) { return []; }
    }

async function renderCacheModalList() {
      const box = document.getElementById('cachedSnapshotsList');
      if (!box) return;
      const list = await (0, __eqDeps.listSnapshotsFromDb)();
      if (!list.length) {
        box.innerHTML = '<div class="text-xs text-[#7c8b9e] py-4 text-center">Nenhum snapshot salvo ainda.</div>';
        return;
      }
      box.innerHTML = list.map((s) => `
        <div class="flex items-center justify-between bg-terminal-950 border border-terminal-800 rounded-xl p-2.5 text-xs">
          <div>
            <strong class="text-white">${s.coinCount} moedas</strong>
            <span class="text-[#7c8b9e] ml-1.5">${s.source}</span>
            <div class="text-[10px] text-[#7c8b9e]">${new Date(s.ts).toLocaleString('pt-BR')}</div>
          </div>
          <button type="button" onclick="window.restoreCachedSnapshot('${s.id}')" class="px-2.5 py-1 rounded-lg bg-[#38bdf8]/15 text-[#38bdf8] border border-[#38bdf8]/40 font-bold text-[11px]">Carregar</button>
        </div>
      `).join('');
    }

    return { saveRiskState, loadRiskState, openSnapshotDB, saveSnapshotToDb, listSnapshotsFromDb, renderCacheModalList };
  };
})(window);
