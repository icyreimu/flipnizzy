// Every place the app version is written down. Android reads VERSION directly at build time.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (p) => join(root, p);

export const files = [
  {
    path: 'VERSION',
    read: (t) => t.trim(),
    write: (t, v) => `${v}\n`,
  },
  {
    path: 'desktop/package.json',
    read: (t) => JSON.parse(t).version,
    write: (t, v) => t.replace(/("version":\s*")[^"]+(")/, `$1${v}$2`),
  },
  {
    path: 'desktop/src-tauri/tauri.conf.json',
    read: (t) => JSON.parse(t).version,
    write: (t, v) => t.replace(/("version":\s*")[^"]+(")/, `$1${v}$2`),
  },
  {
    path: 'desktop/src-tauri/Cargo.toml',
    read: (t) => (t.match(/^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m) || [])[1],
    write: (t, v) => t.replace(/(^\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m, `$1${v}$2`),
  },
];

export const readText = (p) => readFileSync(at(p), 'utf8');
export const writeText = (p, t) => writeFileSync(at(p), t);
export const isVersion = (v) => /^\d+\.\d+\.\d+$/.test(v);
