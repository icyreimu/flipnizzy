'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const listen = (channel) => (callback) => {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  init: invoke('app:init'),
  saveSettings: invoke('settings:save'),
  listModels: invoke('models:list'),
  scanClipboard: invoke('scan:clipboard'),
  scanImage: invoke('scan:image'),
  cancelScan: invoke('scan:cancel'),
  addItem: invoke('item:add'),
  research: invoke('item:research'), // item may include parts: ['cex'] or ['ebay'] to redo only those
  togglePause: invoke('pause:toggle'),
  snip: invoke('snip'),
  browser: invoke('browser:action'),
  openExternal: invoke('open:external'),
  copyText: invoke('copy:text'),
  clearCache: invoke('cache:clear'),
  listHistory: invoke('history:list'),
  saveHistory: invoke('history:save'),
  deleteHistory: invoke('history:delete'),
  clearHistory: invoke('history:clear'),
  saveFile: invoke('file:save'),
  checkForUpdates: invoke('update:check'),
  installUpdate: invoke('update:install'),
  releaseNotes: invoke('update:notes'),
  onStatus: listen('status'),
  onLog: listen('log'),
  onState: listen('state'),
  onScanStart: listen('scan:start'),
  onScanAi: listen('scan:ai'),
  onItemsAdd: listen('items:add'),
  onItemUpdate: listen('item:update'),
  onOpenSettings: listen('open-settings'),
  onUpdate: listen('update'),
});