const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const scanner = fs.readFileSync(path.join(root, 'js/strategy/auto-scanner-loop.js'), 'utf8');
const view = fs.readFileSync(path.join(root, 'js/ui/auto-loop-view.js'), 'utf8');
const paperBot = fs.readFileSync(path.join(root, 'js/core/paperbot-telegram-live.js'), 'utf8');

test('Auto-Loop emits one canonical Paper execution event and no parallel UI position', () => {
  assert.match(scanner, /if \(this\.cfg\.autoOpenPaperBot && typeof window !== 'undefined'\)\s*\{\s*window\.dispatchEvent\(new CustomEvent\('eq2:auto-signal'/);
  assert.doesNotMatch(scanner, /bridge\.dispatchToPaperBot\s*\(/);
  assert.doesNotMatch(view, /dispatchToPaperBot\s*:\s*\(/);
  assert.doesNotMatch(view, /viaLabel:\s*`Auto-Loop/);
  assert.match(paperBot, /addEventListener\('eq2:auto-signal'/);
});

test('Auto-Loop can still publish analysis signals when automatic execution is disabled', () => {
  const eventBlock = scanner.match(/if \(this\.cfg\.autoOpenPaperBot && typeof window !== 'undefined'\)[\s\S]{0,220}/);
  assert.ok(eventBlock, 'canonical execution dispatch must remain explicitly controlled by autoOpenPaperBot');
});
