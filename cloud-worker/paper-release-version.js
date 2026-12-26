'use strict';
const fs=require('node:fs'),path=require('node:path');
// One release identity for the singleton rotation and worker telemetry.
function readPaperRelease(readFile=fs.readFileSync,file=path.join(__dirname,'PAPER_RELEASE')){
 const version=String(readFile(file,'utf8')).trim();
 if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Invalid PAPER_RELEASE version marker');
 return version;
}
module.exports={readPaperRelease};
