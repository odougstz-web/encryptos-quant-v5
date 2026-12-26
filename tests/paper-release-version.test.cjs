'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {readPaperRelease}=require('../cloud-worker/paper-release-version');
test('worker uses the same valid semver file as release-triggered singleton rotation',()=>{
 const marker=fs.readFileSync(path.join(__dirname,'../cloud-worker/PAPER_RELEASE'),'utf8').trim();
 a.equal(readPaperRelease(),marker);a.match(marker,/^\d+\.\d+\.\d+$/);
 const worker=fs.readFileSync(path.join(__dirname,'../cloud-worker/telegram-top3-notifier.js'),'utf8');
 a.match(worker,/const VERSION = require\('\.\/paper-release-version'\)\.readPaperRelease\(\);/);
 a.equal(readPaperRelease(()=> '9.1.2\n'),'9.1.2');
 a.throws(()=>readPaperRelease(()=> 'not-a-version'),/Invalid PAPER_RELEASE/);
});
