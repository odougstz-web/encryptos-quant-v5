// Firebase contract used by the Desk and its cloud worker.
window.createDeskCloudClient = function (getConfig, defaultUrl) {
  function url(node) {
    const config = getConfig();
    let base = defaultUrl;
    try {
      const candidate = new URL(config.dbUrl || config.url || defaultUrl);
      if (candidate.protocol === 'https:' && /\.(firebaseio\.com|firebasedatabase\.app)$/i.test(candidate.hostname)) {
        base = candidate.origin + candidate.pathname;
      }
    } catch (_) { /* Use the application default. */ }
    const target = new URL(base.replace(/\/+$/, '') + '/encryptos_v5/' + node + '.json');
    const secret = String(config.authSecret || config.secret || '').trim();
    if (secret) target.searchParams.set('auth', secret);
    return target;
  }

  async function read(node) {
    try {
      const response = await fetch(url(node), {cache:'no-store'});
      return {ok:response.ok, status:response.status, data:response.ok ? await response.json() : null};
    } catch (_) {
      return {ok:false, status:0, data:null};
    }
  }

  async function patch(node, fields) {
    try {
      const response = await fetch(url(node), {method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify(fields)});
      return {ok:response.ok, status:response.status};
    } catch (_) {
      return {ok:false, status:0};
    }
  }

  async function setPaused(paused) {
    const configRevisionAt = Date.now();
    const configRevision = 'desk-switch-' + configRevisionAt;
    const fields = {paused, enabled:!paused, botActive:!paused, configRevision, configRevisionAt, configRevisionSource:'desk', updatedFromDeskAt:configRevisionAt};
    for (const key of ['paused', 'enabled', 'botActive']) fields['operational/' + key] = fields[key];
    const write = await patch('telegram_cloud_config', fields);
    if (!write.ok) return null;
    const {data} = await read('telegram_cloud_config');
    return data && data.configRevision === configRevision && data.paused === paused &&
      data.enabled === !paused && data.botActive === !paused && data.operational?.paused === paused ? data : null;
  }

  return {read, patch, setPaused};
};
