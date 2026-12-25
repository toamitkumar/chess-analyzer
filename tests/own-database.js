// Every test file gets its own database: files run in parallel, and some drop tables.
const fs = require('fs');
const path = require('path');

const folder = path.join(__dirname, '../data');
process.env.TEST_DATABASE = `chess_analysis_test_${process.pid}_${Date.now()}`;
fs.copyFileSync(path.join(folder, 'chess_analysis_test_template.db'), path.join(folder, `${process.env.TEST_DATABASE}.db`));
