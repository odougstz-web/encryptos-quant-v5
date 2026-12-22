'use strict';

// Keep scheduled maintenance independent from data recovery. After one
// ordinary reload, wait for the source to recover rather than cycling pages.
function createCollectorRecovery({ graceMs = 120000 } = {}) {
  let emptySince = null;
  let attempted = false;
  return {
    observe(ok, now) {
      if (ok) { emptySince = null; attempted = false; }
      else if (emptySince === null) emptySince = now;
    },
    shouldReload(now) {
      return emptySince !== null && !attempted && now - emptySince >= graceMs;
    },
    markReload() { attempted = true; },
    status(now) {
      return {
        state: emptySince === null ? 'HEALTHY' : attempted ? 'WAITING_AFTER_RELOAD' : 'WAITING_GRACE',
        emptyForMs: emptySince === null ? 0 : Math.max(0, now - emptySince)
      };
    }
  };
}

module.exports = { createCollectorRecovery };
