'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Desk preserves unsaved configuration drafts during Firebase refresh', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'desk.html'), 'utf8');
  assert.match(html, /cfgDraftDirty\s*&&\s*\$id\('cfgBg'\)\.classList\.contains\('open'\)/);
  assert.match(html, /\['input','change'\]\.forEach/);
  assert.match(html, /S\.cfgDraftDirty=false;\$id\('cfgBg'\)\.classList\.remove\('open'\)/);
  assert.match(html, /if\(ok\)closeCfg\(\)/);
});

test('Desk does not present the Paper Bot position cap as active in test mode', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'desk.html'), 'utf8');
  assert.match(html, /id="cMaxO"[^>]*disabled/);
  assert.match(html, /o motor Paper Bot ignora o limite configurado/);
  assert.match(html, /PAPER_TEST_UNLIMITED_ENTRIES/);
});
