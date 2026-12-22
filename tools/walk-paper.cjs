'use strict';
const fs=require('node:fs');
const {walkForward,buildRows}=require('../cloud-worker/ml-paper-cohort');
const {trainLogisticHead}=require('../cloud-worker/ml-trainer');
const [file,cutover='1797743780815',asOf='1797952080000']=process.argv.slice(2);
const rows=buildRows(JSON.parse(fs.readFileSync(file)),+cutover,{asOfMs:+asOf});
console.log(JSON.stringify({samples:rows.length,win:rows.filter(x=>x.y_win).length,
  contextual:rows.filter(x=>x.contextV1).length,...walkForward(rows,trainLogisticHead)},null,2));
