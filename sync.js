const { execSync } = require('child_process');
const fs = require('fs');
try {
  console.log(execSync('git add .', { encoding: 'utf8' }));
  const commitMsg = `feat(trap-engine): add institutional-trap-engine.js v1.0.0 (5-pillar anti-herd engine) and integrate with backtest engine

Co-Authored-By: Claude Code <noreply@anthropic.com>`;
  fs.writeFileSync('msg.txt', commitMsg, 'utf8');
  try {
    console.log(execSync('git commit -F msg.txt', { encoding: 'utf8' }));
  } catch (_) {
    console.log('Nothing new to commit or already committed.');
  }
  if (fs.existsSync('msg.txt')) fs.unlinkSync('msg.txt');

  console.log(execSync('git pull --rebase origin main', { encoding: 'utf8' }));
  console.log(execSync('git push origin main', { encoding: 'utf8' }));
  console.log('Successfully synced and pushed Institutional Trap Engine!');
  if (fs.existsSync('sync.js')) fs.unlinkSync('sync.js');
} catch (e) {
  console.error(e.message);
  if (fs.existsSync('msg.txt')) fs.unlinkSync('msg.txt');
  if (fs.existsSync('sync.js')) fs.unlinkSync('sync.js');
  process.exit(1);
}
