'use strict';
// Public force-order samples only. 180 global minute slots, independent of
// symbol turnover. One ACK-only small write per minute; never a bulk GET.
function createLiquidationArchive({write,clock=Date.now}={}){
 let lastEnd=0,busy=false,lastError=null;
 async function flush(feed){
  const at=clock(),end=Math.floor((at-15000)/60000)*60000;
  if(busy||end<=lastEnd||typeof write!=='function')return false;
  const row=feed?.completedMinute?.(end,at);
  if(!row)return false;
  busy=true;
  try{await write('paper_liq_minutes_v1/m'+String(Math.floor(end/60000)%180),row);lastEnd=end;lastError=null;return true;}
  catch(e){lastError='WRITE_NOT_CONFIRMED';return false;}finally{busy=false;}
 }
 return {flush,status:()=>({mode:'BOUNDED_SAMPLE_ARCHIVE',retentionMinutes:180,lastEnd,lastError})};
}
module.exports={createLiquidationArchive};
