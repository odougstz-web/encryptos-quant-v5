const { execSync } = require('child_process');
try {
  console.log(execSync('git add .', { encoding: 'utf8' }));
  const commitMsg = `feat(risk): add adaptive-leverage-risk.js v1.0.0 and integrate unified leverage, anti-violin stop & G5 dynamic shield

Co-Authored-By: Claude Code <noreply@anthropic.com>`;

  fs = require('fs');
  fs.writeFileSync('msg.txt', commitMsg, 'utf8');
  console.log(execSync('git commit -F msg.txt', { encoding: 'utf8' }));
  if (fs.existsSync('msg.txt')) fs.unlinkSync('msg.txt');

  console.log(execSync('git push origin main', { encoding: 'utf8' }));
  console.log('Successfully committed and pushed!');
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
