'use strict';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs at most `limit` async jobs at once. */
function createLimiter(limit) {
  let active = 0;
  const queue = [];
  const pump = () => {
    while (active < limit && queue.length) {
      const { fn, resolve, reject } = queue.shift();
      active++;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => { active--; pump(); });
    }
  };
  const run = (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); pump(); });
  run.setLimit = (n) => { limit = Math.max(1, n | 0); pump(); };
  return run;
}

/** Time-limited cache that also merges identical in-flight lookups. */
class TtlCache {
  constructor(max = 500) {
    this.max = max;
    this.map = new Map();
    this.inflight = new Map();
  }

  async get(key, ttlMs, producer, force = false) {
    if (!force && ttlMs > 0) {
      const hit = this.map.get(key);
      if (hit && Date.now() - hit.at < ttlMs) return { value: hit.value, cached: true };
    }
    if (this.inflight.has(key)) return { value: await this.inflight.get(key), cached: true };
    const pending = Promise.resolve().then(producer);
    this.inflight.set(key, pending);
    try {
      const value = await pending;
      this.map.delete(key);
      this.map.set(key, { at: Date.now(), value });
      if (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
      return { value, cached: false };
    } finally {
      this.inflight.delete(key);
    }
  }

  clear() { this.map.clear(); }
}

// Order matters: more specific platforms first.
const PLATFORMS = [
  ['switch2', /switch\s*2/i, 'Nintendo Switch 2'],
  ['switch', /switch/i, 'Nintendo Switch'],
  ['ps5', /playstation\s*5|\bps5\b/i, 'PlayStation 5'],
  ['ps4', /playstation\s*4|\bps4\b/i, 'PlayStation 4'],
  ['ps3', /playstation\s*3|\bps3\b/i, 'PlayStation 3'],
  ['ps2', /playstation\s*2|\bps2\b/i, 'PlayStation 2'],
  ['vita', /vita/i, 'PS Vita'],
  ['psp', /\bpsp\b|playstation\s*portable/i, 'PSP'],
  ['ps1', /playstation|\bps1\b|\bpsx\b|ps\s?one/i, 'PlayStation'],
  ['xseries', /xbox\s*series/i, 'Xbox Series X'],
  ['xone', /xbox\s*one/i, 'Xbox One'],
  ['x360', /xbox\s*360/i, 'Xbox 360'],
  ['xbox', /xbox/i, 'Xbox'],
  ['wiiu', /wii\s*u\b/i, 'Wii U'],
  ['wii', /\bwii\b/i, 'Wii'],
  ['3ds', /[23]ds/i, 'Nintendo 3DS'],
  ['ds', /\bds\b|\bdsi\b/i, 'Nintendo DS'],
  ['gamecube', /gamecube|\bngc\b/i, 'GameCube'],
  ['gba', /game\s*boy\s*advance|\bgba\b/i, 'Game Boy Advance'],
  ['gbc', /game\s*boy\s*colou?r|\bgbc\b/i, 'Game Boy Color'],
  ['gb', /game\s*boy/i, 'Game Boy'],
  ['n64', /nintendo\s*64|\bn64\b/i, 'Nintendo 64'],
  ['snes', /\bsnes\b|super\s*nintendo/i, 'SNES'],
  ['nes', /\bnes\b/i, 'NES'],
  ['megadrive', /mega\s*drive|genesis/i, 'Sega Mega Drive'],
  ['dreamcast', /dreamcast/i, 'Dreamcast'],
  ['pc', /\bpc\b|windows/i, 'PC'],
];

function platformId(text) {
  const s = String(text || '');
  if (!s.trim()) return '';
  for (const [id, re] of PLATFORMS) if (re.test(s)) return id;
  return '';
}

function canonicalConsole(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  const id = platformId(s);
  const hit = PLATFORMS.find((p) => p[0] === id);
  return hit ? hit[2] : s;
}

const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12', xiii: '13', xv: '15' };
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'edition', 'game', 'games', 'for', 'nintendo', 'playstation', 'sony', 'xbox', 'microsoft', 'sega', 'switch']);

function tokens(s) {
  return new Set(
    String(s || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter(Boolean)
      .map((w) => ROMAN[w] || w)
      .filter((w) => !STOP.has(w)),
  );
}

/** 0..1 — how well a shop's product name matches the title we searched for. */
function similarity(query, candidate) {
  const a = tokens(query);
  const b = tokens(candidate);
  if (!a.size || !b.size) return 0;
  let hit = 0;
  for (const w of a) if (b.has(w)) hit++;
  return (hit / a.size) * 0.7 + (hit / b.size) * 0.3;
}

module.exports = { sleep, createLimiter, TtlCache, platformId, canonicalConsole, similarity };