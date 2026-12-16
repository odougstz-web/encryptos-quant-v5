(function (root) {
  'use strict';

  var KEY = 'eq5_engine_runtime_status_v1';

  function readAll() {
    try {
      if (!root.localStorage) return {};
      var raw = root.localStorage.getItem(KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function read(engine) {
    var snapshot = readAll();
    if (engine) return snapshot[engine] && typeof snapshot[engine] === 'object' ? snapshot[engine] : null;
    return snapshot;
  }

  function publish(engine, values) {
    var name = String(engine || '').trim();
    if (!/^[a-z][a-zA-Z0-9_-]{1,31}$/.test(name) || !root.localStorage) return false;
    var snapshot = readAll();
    var record = Object.assign({}, values && typeof values === 'object' ? values : {}, {
      engine: name,
      updatedAt: Date.now()
    });
    snapshot[name] = record;
    try {
      root.localStorage.setItem(KEY, JSON.stringify(snapshot));
    } catch (_) {
      return false;
    }
    try {
      if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('eq5:engine-runtime-status-changed', {
          detail: { engine: name, status: record }
        }));
      }
    } catch (_) {}
    return true;
  }

  root.EncryptosEngineRuntimeStatus = {
    KEY: KEY,
    read: read,
    publish: publish
  };
})(typeof window !== 'undefined' ? window : globalThis);
