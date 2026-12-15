import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const R = require('../runtime/report.js');
const golden = JSON.parse(readFileSync(new URL('./report-golden.json', import.meta.url)));

test('report links stay under GitHub\'s limit and keep the newest log lines', () => {
  for (const c of golden.cases) {
    const got = R.issueUrl(c.report);
    assert.equal(got.url, c.url);
    assert.ok(got.url.length <= R.MAX_URL, `${got.url.length} > ${R.MAX_URL}`);
    const u = new URL(got.url);
    assert.equal(u.searchParams.get('template'), 'bug.yml');
    assert.equal(u.searchParams.get('title'), c.title);
    if (got.logLines) assert.ok(u.searchParams.get('details').endsWith(c.report.log.at(-1)), 'newest line kept');
  }
});

test('titles carry the app and report type', () => {
  assert.equal(golden.cases[0].title, '[Android] Something broke: The camera froze after scanning');
  assert.equal(golden.cases[1].title, '[Windows] Wrong price or game: Mario Kart shows the wrong CeX price');
  assert.ok(golden.cases[2].title.length <= 100 && golden.cases[2].title.endsWith('…'));
  assert.equal(golden.cases[3].title, '[Windows] Other');
});

test('the issue form has the fields the apps fill in', () => {
  const form = readFileSync(new URL('../../.github/ISSUE_TEMPLATE/bug.yml', import.meta.url), 'utf8');
  for (const id of ['what', 'version', 'details']) assert.match(form, new RegExp(`id: ${id}\\b`));
});
