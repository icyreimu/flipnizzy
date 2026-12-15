// Copies the shared files the desktop window needs into desktop/ui/shared (git-ignored).
// Runs automatically before `npm run dev` / `npm run build` (see tauri.conf.json).
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'desktop', 'ui', 'shared');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const file of ['pricing.js', 'report.js', 'platforms.json']) cpSync(join(root, 'shared', 'runtime', file), join(out, file));
console.log('Synced shared files into desktop/ui/shared');
