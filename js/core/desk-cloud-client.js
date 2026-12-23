// Firebase contract used by the Desk and its cloud worker.
window.createDeskCloudClient = function (getConfig, defaultUrl) {
  function url(node, query) {
    const config = getConfig();
    let base = defaultUrl;
    try {
      const candidate = new URL(config.dbUrl || config.url || defaultUrl);
      if (candidate.protocol === 'https:' && /\.(firebaseio\.com|firebasedatabase\.app)$/i.test(candidate.hostname)) {
        base = candidate.origin + candidate.pathname;
      }
    } catch (_) { /* Use the application default. */ }
    const target = new URL(base.replace(/\/+$/, '') + '/encryptos_v5/' + node + '.json');
    for (const [key,value] of Object.entries(query || {})) target.searchParams.set(key,String(value));
    const secret = String(config.authSecret || config.secret || '').trim();
    if (secret) target.searchParams.set('auth', secret);
    return target;
  }

  async function request(node, options, query) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url(node, query), {...options, signal:controller.signal});
      return {ok:response.ok, status:response.status,
        data:response.ok && !options.method ? await response.json() : null};
    } finally {
      clearTimeout(timer);
    }
  }

  async function read(node, query) {
    try {
      return await request(node, {cache:'no-store'}, query);
    } catch (_) {
      return {ok:false, status:0, data:null};
    }
  }

  async function patch(node, fields) {
    try {
      const response = await request(node, {method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify(fields)});
      return {ok:response.ok, status:response.status};
    } catch (_) {
      return {ok:false, status:0};
    }
  }

  // Conditional writes are reserved for the isolated study field; never overwrite the operational root.
  const labNode='telegram_cloud_config/strategyLab';
  async function readLab() {
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),12000);
    try {
      const response=await fetch(url(labNode),{cache:'no-store',headers:{'X-Firebase-ETag':'true'},signal:controller.signal});
      const etag=response.headers.get('ETag');
      return {ok:response.ok&&Boolean(etag),status:response.status,etag,data:response.ok?await response.json():null};
    } catch (_) {return {ok:false,status:0,data:null};}
    finally{clearTimeout(timer);}
  }
  async function replaceLab(config,etag) {
    if(typeof etag!=='string'||!etag)return {ok:false,status:0};
    try {
      const response=await request(labNode,{method:'PUT',headers:{'Content-Type':'application/json','If-Match':etag},body:JSON.stringify(config)});
      return {ok:response.ok,status:response.status};
    }catch(_){return {ok:false,status:0};}
  }

  async function setPaused(paused) {
    if (typeof paused !== 'boolean') throw new TypeError('Comando Paper inválido');
    const configRevisionAt = Date.now();
    const configRevision = 'desk-switch-' + configRevisionAt;
    const fields = {paused, enabled:!paused, botActive:!paused, configRevision, configRevisionAt, configRevisionSource:'desk', updatedFromDeskAt:configRevisionAt};
    for (const key of ['paused', 'enabled', 'botActive']) fields['operational/' + key] = fields[key];
    const write = await patch('telegram_cloud_config', fields);
    if (!write.ok) return null;
    const {data} = await read('telegram_cloud_config');
    return data && data.configRevision === configRevision && data.paused === paused &&
      data.enabled === !paused && data.botActive === !paused && data.operational?.paused === paused &&
      data.operational.enabled === !paused && data.operational.botActive === !paused ? data : null;
  }

  return {read, patch, setPaused, readLab, replaceLab};
};
