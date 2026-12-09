'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // main -> renderer
  onHover: (cb) => ipcRenderer.on('hover', (_e, v) => cb(!!v)),
  onMedia: (cb) => ipcRenderer.on('media', (_e, v) => cb(v)),
  lastMedia: () => ipcRenderer.invoke('media:last'),
  onForeground: (cb) => ipcRenderer.on('fg', (_e, v) => cb(!!v)),
  lastForeground: () => ipcRenderer.invoke('fg:last'),
  onSystemAway: (cb) => ipcRenderer.on('system:away', (_e, v) => cb(!!v)),
  onSystemWake: (cb) => ipcRenderer.on('system:wake', () => cb()),
  onNotifyClick: (cb) => ipcRenderer.on('notify:click', (_e, view) => cb(view)),
  onSyncTasks: (cb) => ipcRenderer.on('sync:tasks', (_e, res) => cb(res)),
  onClipboard: (cb) => ipcRenderer.on('clipboard:change', (_e, txt) => cb(txt)),

  // renderer -> main
  sendRect: (r) => ipcRenderer.send('island:rect', r),
  media: (cmd, arg) => ipcRenderer.send('media:cmd', cmd, arg),

  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  fileIcon: (p) => ipcRenderer.invoke('file:icon', p),
  existing: (list) => ipcRenderer.invoke('file:existing', list),
  startDrag: (p) => ipcRenderer.send('shelf:drag', p),
  copyFile: (p) => ipcRenderer.send('file:copy', p),
  openPath: (p) => ipcRenderer.send('shell:open', p),
  showInFolder: (p) => ipcRenderer.send('shell:show', p),
  openExternal: (u, opts) => ipcRenderer.send('shell:external', u, opts),

  notify: (title, body, view) => ipcRenderer.send('notify', { title, body, view }),
  syncStatus: () => ipcRenderer.invoke('sync:status'),
  browserProfiles: () => ipcRenderer.invoke('sync:profiles'),
  syncSave: (cfg) => ipcRenderer.invoke('sync:save', cfg),
  syncGoogleConnect: () => ipcRenderer.invoke('sync:google-connect'),
  syncGoogleDisconnect: () => ipcRenderer.invoke('sync:google-disconnect'),
  syncNow: () => ipcRenderer.invoke('sync:now'),
  weatherFetch: (coords) => ipcRenderer.invoke('weather:fetch', coords),
  weatherGeocode: (q) => ipcRenderer.invoke('weather:geocode', q),
  weatherAutoLoc: () => ipcRenderer.invoke('weather:autoloc'),
  backupExport: (jsonStr) => ipcRenderer.invoke('backup:export', jsonStr),
  backupImport: () => ipcRenderer.invoke('backup:import'),
  writeClipboard: (txt) => ipcRenderer.send('clipboard:write', txt),
  sysStats: () => ipcRenderer.invoke('sys:stats'),
  launchApp: (target) => ipcRenderer.send('app:launch', target),
  aiConfig: () => ipcRenderer.invoke('ai:config'),
  aiSave: (cfg) => ipcRenderer.invoke('ai:save', cfg),
  aiOllamaModels: () => ipcRenderer.invoke('ai:ollama-models'),
  aiAsk: (messages) => ipcRenderer.invoke('ai:ask', messages),
  getLogin: () => ipcRenderer.invoke('login:get'),
  setLogin: (v) => ipcRenderer.send('login:set', !!v),
  quit: () => ipcRenderer.send('app:quit'),
});
