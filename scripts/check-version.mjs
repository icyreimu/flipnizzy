#!/usr/bin/env node
// Fails if the apps disagree about the version, or (with --tag vX.Y.Z) if it doesn't match the tag.
import { files, isVersion, readText } from './version-files.mjs';

const want = readText('VERSION').trim();
let ok = isVersion(want);
if (!ok) console.error(`VERSION must look like 1.2.3 (found "${want}")`);
for (const f of files) {
  const got = f.read(readText(f.path));
  if (got !== want) {
    console.error(`${f.path} says ${got}, VERSION says ${want}. Run: node scripts/bump-version.mjs ${want}`);
    ok = false;
  }
}
const i = process.argv.indexOf('--tag');
if (i > 0) {
  const tag = String(process.argv[i + 1] || '').replace(/^refs\/tags\//, '');
  if (tag !== `v${want}`) {
    console.error(`Tag ${tag} doesn't match VERSION ${want} (expected v${want}).`);
    ok = false;
  }
}
if (!ok) process.exit(1);
console.log(`All versions agree: ${want}`);
