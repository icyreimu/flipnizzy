'use strict';
const fs = require('fs');
const path = require('path');
const { iconPng } = require('../src/icon');

const outDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), iconPng(512));
console.log('Wrote build/icon.png');