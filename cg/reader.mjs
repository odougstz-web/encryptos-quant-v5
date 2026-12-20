import {url} from './auth.mjs'
export function createReader(base,fetcher=fetch){
 let user=null, generation=0, cached=null
 return {
  reset(){generation++;user=null;cached=null},
  async read(who,symbol,{visible=()=>true,signal}={}){
   if(!visible()||signal?.aborted)return null
   if(user!==who){generation++;user=who;cached=null}
   const g=generation
   const valid=()=>g===generation&&visible()&&!signal?.aborted
   async function get(path){
    for(let attempt=0;attempt<2;attempt++){
     if(!valid())return null
     const token=await who.getIdToken(attempt===1)
     if(!valid())return null
     const deadline=AbortSignal.timeout(15000)
     const r=await fetcher(url(base,path,token),{cache:'no-store',redirect:'error',signal:signal?AbortSignal.any([deadline,signal]):deadline})
     if(attempt===0&&(r.status===401||r.status===403))continue
     if(!r.ok)throw Error('Read failed: '+r.status)
     return await r.json()
    }
   }
   const path='latest/'+symbol
   const stamp=await get(path+'/orders/collectedAt')
   if(!valid()||!Number.isSafeInteger(stamp))return null
   if(cached?.symbol===symbol&&cached?.stamp===stamp)return cached.value
   const value=await get(path)
   if(!valid()||!Number.isSafeInteger(value?.orders?.collectedAt)||value.orders.collectedAt<stamp)return null
   cached={symbol,stamp:value.orders.collectedAt,value}
   return value
  }
 }
}
