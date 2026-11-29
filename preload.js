'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (callback) => {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  init: () => ipcRenderer.invoke('app:init'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  listModels: (apiKey) => ipcRenderer.invoke('models:list', apiKey),
  scanClipboard: () => ipcRenderer.invoke('scan:clipboard'),
  scanImage: (bytes) => ipcRenderer.invoke('scan:image', bytes),
  cancelScan: () => ipcRenderer.invoke('scan:cancel'),
  addItem: (item) => ipcRenderer.invoke('item:add', item),
  research: (item) => ipcRenderer.invoke('item:research', item),
  togglePause: () => ipcRenderer.invoke('pause:toggle'),
  snip: () => ipcRenderer.invoke('snip'),
  browser: (action) => ipcRenderer.invoke('browser:action', action),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  copyText: (text) => ipcRenderer.invoke('copy:text', text),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  listHistory: () => ipcRenderer.invoke('history:list'),
  saveHistory: (entry) => ipcRenderer.invoke('history:save', entry),
  deleteHistory: (id) => ipcRenderer.invoke('history:delete', id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  saveFile: (file) => ipcRenderer.invoke('file:save', file),
  onStatus: listen('status'),
  onLog: listen('log'),
  onState: listen('state'),
  onScanStart: listen('scan:start'),
  onScanAi: listen('scan:ai'),
  onItemsAdd: listen('items:add'),
  onItemUpdate: listen('item:update'),
  onOpenSettings: listen('open-settings'),
});