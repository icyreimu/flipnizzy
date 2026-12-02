'use strict';
// Writes build/icon.png and a multi-size build/icon.ico for electron-builder (exe, installer, shortcuts).
const fs = require('fs');
const path = require('path');
const { iconPng, iconIco } = require('../src/icon');

const out = path.join(__dirname, '..', 'build');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon.png'), iconPng(512));
fs.writeFileSync(path.join(out, 'icon.ico'), iconIco());
console.log('Icons written to build/icon.png and build/icon.ico');