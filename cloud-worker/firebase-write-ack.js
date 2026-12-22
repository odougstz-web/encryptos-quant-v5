'use strict';
// Only callers that need confirmation rather than a returned Firebase JSON
// value opt in. Preserve ordinary GETs and atomic/conditional ledger writes.
const ACK_ONLY=Object.freeze({silent:true});
function firebaseRequestUrl(url,method,options) {
  if(options?.silent!==true)return url;
  if(method!=='PUT'&&method!=='PATCH')throw new TypeError('Firebase ACK-only requires PUT or PATCH');
  const endpoint=new URL(url);
  endpoint.searchParams.set('print','silent');
  return endpoint;
}
function firebaseSuccessBody(response,options) {
  if(options?.silent===true&&response.status===204)return true;
  return response.json();
}
module.exports={ACK_ONLY,firebaseRequestUrl,firebaseSuccessBody};
