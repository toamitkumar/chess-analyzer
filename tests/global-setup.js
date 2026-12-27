// Makes one ready database that every test file copies (see own-database.js), and
// removes what earlier runs left behind. Used as globalTeardown too.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const folder = path.join(__dirname, '../data');

module.exports = async () => {
  fs.mkdirSync(folder, { recursive: true });
  for (const file of fs.readdirSync(folder)) {
    if (/^chess_analysis_test.*\.db/.test(file)) fs.rmSync(path.join(folder, file), { force: true });
  }
  if (process.env.TEST_TEMPLATE_READY) return;
  process.env.TEST_TEMPLATE_READY = '1';
  execFileSync(process.execPath, ['-e', "require('./src/models/database').getDatabase().initialize().then(() => process.exit(0), error => { console.error(error); process.exit(1); })"], {
    cwd: path.join(__dirname, '..'), stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: '', TEST_DATABASE: 'chess_analysis_test_template' }
  });
};
