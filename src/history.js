'use strict';
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const MAX_ENTRIES = 60;
let entries = null;
let timer = null;

const file = () => path.join(app.getPath('userData'), 'history.json');

function load() {
  if (entries) return entries;
  try {
    entries = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!Array.isArray(entries)) entries = [];
  } catch {
    entries = [];
  }
  return entries;
}

function flush() {
  clearTimeout(timer);
  if (!entries) return;
  try {
    fs.writeFileSync(`${file()}.tmp`, JSON.stringify(entries));
    fs.renameSync(`${file()}.tmp`, file());
  } catch { /* disk full / locked — try again next save */ }
}

function persist() {
  clearTimeout(timer);
  timer = setTimeout(flush, 600);
}

function list() {
  return load();
}

function save(entry) {
  if (!entry || !entry.id) return;
  const all = load();
  const i = all.findIndex((e) => e.id === entry.id);
  if (i >= 0) all.splice(i, 1);
  all.unshift({ ...entry, savedAt: Date.now() });
  if (all.length > MAX_ENTRIES) all.length = MAX_ENTRIES;
  persist();
}

function remove(id) {
  entries = load().filter((e) => e.id !== id);
  persist();
}

function clear() {
  entries = [];
  persist();
}

module.exports = { list, save, remove, clear, flush };