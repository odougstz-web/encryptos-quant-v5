const { execSync } = require('child_process');
const fs = require('fs');
try {
  console.log(execSync('git add .', { encoding: 'utf8' }));
  const commitMsg = `feat(telegram-bot): upgrade telegram-top3-notifier.js to v4.5.0 (bidirectional trap catcher, 5 pillars & adaptive leverage)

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
  console.log('Successfully synced and pushed Telegram Notifier v4.5.0!');
  if (fs.existsSync('sync.js')) fs.unlinkSync('sync.js');
} catch (e) {
  console.error(e.message);
  if (fs.existsSync('msg.txt')) fs.unlinkSync('msg.txt');
  if (fs.existsSync('sync.js')) fs.unlinkSync('sync.js');
  process.exit(1);
}
