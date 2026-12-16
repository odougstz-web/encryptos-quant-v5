(function () {
  'use strict';

  // Independent event delegation keeps the Desk configuration surface usable
  // even when another part of the large terminal script fails during startup.
  function byId(id) {
    return document.getElementById(id);
  }

  function closest(target, selector) {
    var node = target && target.nodeType === 3 ? target.parentElement : target;
    return node && typeof node.closest === 'function' ? node.closest(selector) : null;
  }

  function setTab(key) {
    var tabs = document.querySelectorAll('[data-cfg-tab]');
    var panes = document.querySelectorAll('[data-cfg-pane]');
    var found = false;

    Array.prototype.forEach.call(tabs, function (tab) {
      var active = tab.getAttribute('data-cfg-tab') === key;
      if (active) found = true;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (!found) return false;

    Array.prototype.forEach.call(panes, function (pane) {
      pane.classList.toggle('active', pane.getAttribute('data-cfg-pane') === key);
    });

    return true;
  }

  function openConfig(trigger) {
    var bg = byId('cfgBg');
    if (!bg) return false;

    bg.classList.add('open');
    bg.setAttribute('aria-hidden', 'false');
    setTab('geral');

    // The main Desk API populates values and retains all existing save logic.
    // Call it only as a fallback; its normal onclick handler otherwise runs next.
    var api = window.EncryptosDeskConfigApi;
    if (trigger && typeof trigger.onclick !== 'function' && api && typeof api.open === 'function') {
      try {
        api.open();
      } catch (err) {
        showConfigError(err);
      }
    }
    return true;
  }

  function closeConfig() {
    var bg = byId('cfgBg');
    if (!bg) return;
    bg.classList.remove('open');
    bg.setAttribute('aria-hidden', 'true');
    var secret = byId('cFbSec');
    if (secret) secret.value = '';
  }

  function setStatus(message, warning) {
    var status = byId('fbVerifyLine');
    if (!status) return;
    status.textContent = message;
    status.style.color = warning ? '#fbbf24' : '#4ade80';
  }

  function showConfigError(err) {
    var message = err && err.message ? err.message : String(err || 'erro desconhecido');
    setStatus('Falha na interface Config: ' + message, true);
    if (window.console && typeof window.console.error === 'function') {
      window.console.error('[Desk Config Controller]', err);
    }
  }

  async function saveFallback(button) {
    var api = window.EncryptosDeskConfigApi;
    if (!api || typeof api.save !== 'function') {
      setStatus('O salvamento não foi inicializado pelo Desk. Recarregue a página e confira os erros de inicialização.', true);
      return;
    }

    button.disabled = true;
    try {
      var saved = await api.save();
      if (saved) closeConfig();
    } catch (err) {
      showConfigError(err);
    } finally {
      button.disabled = false;
    }
  }

  document.addEventListener('click', function (event) {
    var trigger = closest(event.target, '#btnCfg, #botAvatar');
    if (trigger) {
      openConfig(trigger);
      return;
    }

    var tab = closest(event.target, '[data-cfg-tab]');
    if (tab) {
      setTab(tab.getAttribute('data-cfg-tab'));
      return;
    }

    var closeButton = closest(event.target, '#btnCloseCfg');
    if (closeButton) {
      closeConfig();
      return;
    }

    var saveButton = closest(event.target, '#btnSaveCfg');
    if (saveButton) {
      // The established handler is preferred. This is only for partial startup.
      if (typeof saveButton.onclick !== 'function') {
        event.preventDefault();
        saveFallback(saveButton);
      }
      return;
    }

    var bg = byId('cfgBg');
    if (bg && event.target === bg) closeConfig();
  }, true);

  document.addEventListener('keydown', function (event) {
    var bg = byId('cfgBg');
    if (event.key === 'Escape' && bg && bg.classList.contains('open')) closeConfig();
  }, true);

  document.addEventListener('input', function () {
    var api = window.EncryptosDeskConfigApi;
    if (api && typeof api.markDirty === 'function') api.markDirty();
  }, true);

  document.addEventListener('change', function () {
    var api = window.EncryptosDeskConfigApi;
    if (api && typeof api.markDirty === 'function') api.markDirty();
  }, true);

  window.addEventListener('error', function (event) {
    var bg = byId('cfgBg');
    if (bg && bg.classList.contains('open') && event && event.message) {
      setStatus('Erro de inicialização da interface: ' + event.message, true);
    }
  });
})();
