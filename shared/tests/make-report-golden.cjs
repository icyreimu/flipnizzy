// Records what shared/runtime/report.js produces, so Android's Report.kt can be checked against it.
//   node shared/tests/make-report-golden.cjs
const fs = require('node:fs');
const path = require('node:path');
const R = require('../runtime/report.js');

const longLog = Array.from({ length: 200 }, (_, i) => `12:00:${String(i % 60).padStart(2, '0')} [info] CeX lookup ${i} for "Mario Kart 8 Deluxe" — £${(i * 1.37).toFixed(2)} via api`);
const reports = [
  { type: 'bug', app: 'Android', version: '3.0.0', device: 'Pixel 8 · Android 16', what: 'The camera froze after scanning', steps: '', games: [], log: ['12:00:01 [info] Ready'], screenshot: false },
  { type: 'price', app: 'Windows', version: '3.0.0', device: 'Windows 11 (26100)', what: 'Mario Kart shows the wrong CeX price\nIt says £14 but the site says £18', steps: '1. Scan the photo\n2. Look at the CeX chip', games: ['Mario Kart 8 Deluxe · Nintendo Switch · Boxed — CeX £14 cash / £19 voucher', 'Splatoon 3 · Nintendo Switch · Boxed — no CeX match'], log: longLog, screenshot: true },
  { type: 'idea', app: 'Android', version: '3.0.0', device: '', what: 'A really long idea '.repeat(400), steps: 'x'.repeat(3000), games: Array.from({ length: 40 }, (_, i) => `Game ${i}`), log: longLog, screenshot: false },
  { type: 'other', app: 'Windows', version: '3.0.0', device: '', what: '', steps: '', games: [], log: [], screenshot: false },
];
const out = reports.map((r) => ({ report: r, title: R.title(r), ...R.issueUrl(r), text: R.text(r) }));
fs.writeFileSync(path.join(__dirname, 'report-golden.json'), `${JSON.stringify({ maxUrl: R.MAX_URL, cases: out }, null, 1)}\n`);
console.log(`Wrote ${out.length} report cases`);
