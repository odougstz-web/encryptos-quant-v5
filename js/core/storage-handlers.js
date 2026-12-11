(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.storageHandlers = {
    closeModal(__eqDeps) {
window.closeModal = (id) => document.getElementById(id)?.classList.add('hidden');
    },

    clearAllIndexedDbSnapshots(__eqDeps) {
window.clearAllIndexedDbSnapshots = async function () {
      try {
        const db = await (0, __eqDeps.openSnapshotDB)();
        const tx = db.transaction('snapshots', 'readwrite');
        tx.objectStore('snapshots').clear();
        __eqDeps.state.prevSymbolMap = {};
        document.getElementById('deltaBadgeHeader')?.classList.add('hidden');
        (0, __eqDeps.renderCacheModalList)();
        (0, __eqDeps.showToast)('🗑️ Cache IndexedDB limpo.', 'info');
      } catch (_) {}
    };
    },

    restoreCachedSnapshot(__eqDeps) {
window.restoreCachedSnapshot = async function (id) {
      const list = await (0, __eqDeps.listSnapshotsFromDb)();
      const target = list.find((x) => x.id === id);
      if (!target || !target.rawJson) { (0, __eqDeps.showToast)('Snapshot sem payload armazenado.', 'warn'); return; }
      window.closeModal('cacheModal');
      await (0, __eqDeps.parseAndIngestRawText)(target.rawJson, `Cache: ${target.source}`, false);
    };
    }
  };
})(window);
