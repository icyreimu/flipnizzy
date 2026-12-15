#!/usr/bin/env node
// Prints the CHANGELOG.md section for a version (used as the GitHub release text).
//   node scripts/release-notes.mjs 3.0.0
import { readText } from './version-files.mjs';

const version = process.argv[2] || readText('VERSION').trim();
const lines = readText('CHANGELOG.md').split(/\r?\n/);
const start = lines.findIndex((l) => new RegExp(`^##\\s+\\[?v?${version.replace(/\./g, '\\.')}\\]?(\\s|$)`).test(l));
if (start < 0) {
  console.error(`CHANGELOG.md has no "## ${version}" section.`);
  process.exit(1);
}
let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
if (end < 0) end = lines.length;
console.log(lines.slice(start + 1, end).join('\n').trim());
