(function () {
  'use strict';

  // The iOS app shell embeds the original pages in same-origin iframes.
  // Never redirect those frames, or the shell would recursively embed itself.
  var isEmbedded = false;
  try {
    isEmbedded = window.self !== window.top;
  } catch (_) {
    isEmbedded = true;
  }
  if (isEmbedded) return;

  // Keep desktop navigation unchanged; use the app shell for narrow mobile browsers.
  if (typeof window.matchMedia !== 'function' || !window.matchMedia('(max-width: 767px)').matches) return;

  var path = String(window.location.pathname || '').toLowerCase();
  var tab = 'radar';

  if (/chart\.html$/.test(path)) tab = 'chart';
  else if (/desk\.html$/.test(path)) tab = 'desk';
  else if (/backtest\.html$/.test(path)) tab = 'backtest';
  else if (/signals-db\.html$/.test(path)) tab = 'signals';

  var params = new URLSearchParams(window.location.search || '');
  var requestedTab = String(params.get('tab') || '').toLowerCase();
  var validTabs = ['radar', 'terminal', 'chart', 'desk', 'backtest', 'signals', 'lab'];

  // An explicit legacy tab on the Radar URL remains supported.
  if (tab === 'radar' && validTabs.indexOf(requestedTab) !== -1) tab = requestedTab;
  params.set('tab', tab);

  var target = new URL('./mobile.html', window.location.href);
  target.search = params.toString();
  target.hash = window.location.hash || '';
  if (target.href !== window.location.href) window.location.replace(target.href);
})();
