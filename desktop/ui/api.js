/*
 * Bridge between the window and the Rust app (Tauri commands + events).
 * Same shape as Flipnizzy 2's Electron preload, so app.js talks to `window.api` exactly as before.
 */
(function () {
  'use strict';
  const T = window.__TAURI__;
  const invoke = (cmd, args) => T.core.invoke(cmd, args);
  const listen = (event) => (callback) => {
    let unlisten = null;
    T.event.listen(event, (e) => callback(e.payload)).then((fn) => { unlisten = fn; });
    return () => { if (unlisten) unlisten(); };
  };
  const ua = navigator.userAgent;

  window.api = {
    platform: /Windows/.test(ua) ? 'win32' : /Mac/.test(ua) ? 'darwin' : 'linux',
    init: () => invoke('app_init'),
    ready: () => invoke('app_ready'),
    saveSettings: (patch) => invoke('save_settings', { patch }),
    listModels: (key) => invoke('list_models', { key }),
    scanClipboard: () => invoke('scan_clipboard'),
    scanImage: (bytes) => invoke('scan_image', bytes), // raw bytes, no JSON
    cancelScan: () => invoke('cancel_scan'),
    rescan: () => invoke('rescan'),
    copyImage: (dataUrl) => invoke('copy_image', { dataUrl }),
    qrSvg: (text) => invoke('qr_svg', { text }),
    addItem: (item) => invoke('add_item', { item }),
    research: (item) => invoke('research', { item }), // item.parts: ['cex'] or ['ebay'] redoes only that half
    togglePause: () => invoke('toggle_pause'),
    snip: () => invoke('snip'),
    browser: (action) => invoke('browser_action', { action }),
    openBrowser: (url) => invoke('open_browser', { url }),
    openExternal: (url) => invoke('open_external', { url }),
    copyText: (text) => invoke('copy_text', { text }),
    clearCache: () => invoke('clear_cache'),
    listHistory: () => invoke('list_history'),
    saveHistory: (entry) => invoke('save_history', { entry }),
    deleteHistory: (id) => invoke('delete_history', { id }),
    clearHistory: () => invoke('clear_history'),
    saveFile: ({ name, content }) => invoke('save_file', { name, content }),
    checkForUpdates: () => invoke('check_updates'),
    installUpdate: () => invoke('install_update'),
    releaseNotes: (version) => invoke('release_notes', { version }),
    notify: (title, body) => invoke('notify', { title, body }),
    setTraySummary: (text) => invoke('set_tray_summary', { text }),
    windowAction: (action) => invoke('window_action', { action }),
    onStatus: listen('status'),
    onLog: listen('log'),
    onState: listen('state'),
    onScanStart: listen('scan:start'),
    onScanAi: listen('scan:ai'),
    onScanDone: listen('scan:done'),
    onItemsAdd: listen('items:add'),
    onItemUpdate: listen('item:update'),
    onOpenSettings: listen('open-settings'),
    onUpdate: listen('update'),
    onBrowserClosed: listen('browser:closed'),
  };
}());
