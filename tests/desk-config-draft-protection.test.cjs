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

test('Desk presents the shared Paper Bot position cap as an editable operational control', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'desk.html'), 'utf8');
  assert.match(html, /id="cMaxO" type="number"/);
  assert.doesNotMatch(html, /id="cMaxO"[^>]*disabled/);
  assert.match(html, /Limite compartilhado entre Paper Bot e Telegram Cloud/);
});
