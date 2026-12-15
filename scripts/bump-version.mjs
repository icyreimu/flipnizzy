#!/usr/bin/env node
// Sets the version of both apps in one go.
//   node scripts/bump-version.mjs 3.1.0     (or: patch | minor | major)
import { files, isVersion, readText, writeText } from './version-files.mjs';

const arg = process.argv[2];
const current = readText('VERSION').trim();
let next = arg;
if (['major', 'minor', 'patch'].includes(arg)) {
  const [a, b, c] = current.split('.').map(Number);
  next = arg === 'major' ? `${a + 1}.0.0` : arg === 'minor' ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
}
if (!next || !isVersion(next)) {
  console.error('Usage: node scripts/bump-version.mjs <x.y.z | major | minor | patch>');
  process.exit(1);
}
const [ma, mi, pa] = next.split('.').map(Number);
if (mi > 99 || pa > 99) {
  console.error('Minor and patch must be 0–99 (Android builds its version code from them).');
  process.exit(1);
}
for (const f of files) {
  const text = readText(f.path);
  const updated = f.write(text, next);
  if (f.read(updated) !== next) throw new Error(`Couldn't update the version in ${f.path}`);
  writeText(f.path, updated);
}
console.log(`Flipnizzy ${current} → ${next}  (Android versionCode ${ma * 10000 + mi * 100 + pa})`);
console.log(`Next: add a "## ${next}" section to CHANGELOG.md, commit, then tag v${next} and push the tag.`);
