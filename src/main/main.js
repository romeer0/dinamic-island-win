'use strict';
const {
  app, BrowserWindow, Tray, Menu, screen, ipcMain, shell, nativeImage, Notification, powerMonitor, clipboard, dialog,
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const readline = require('readline');
const { spawn } = require('child_process');
const { SyncManager, openUrlWithProfile, listBrowserProfiles } = require('./sync');

// ---------------------------------------------------------------- constantes
const WIN_W = 700;           // ventana transparente (más ancha que la isla expandida)
const WIN_H = 340;
const FLARE_PAD = 18;        // margen para las curvas exteriores superiores
const ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');
const TRAY_ICON = path.join(__dirname, '..', '..', 'assets', 'tray.png');

let win = null;
let tray = null;
let ps = null;               // proceso PowerShell (SMTC)
let psFails = 0;
let quitting = false;
let lastMedia = null;
let lastInWindow = false;
let wakeTimer = null;
let syncMgr = null;
let hover = false;
let ignoring = true;
let rect = { left: 270, right: 430, bottom: 34 }; // rect de la isla (coords de ventana)
const iconCache = new Map();

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
app.setAppUserModelId('com.example.dynamicisland');

// ---------------------------------------------------------------- ventana
function getTargetDisplay() {
  const id = syncMgr ? syncMgr.getDisplayId() : '';
  const all = screen.getAllDisplays();
  if (id) {
    const found = all.find((d) => String(d.id) === id);
    if (found) return found;
  }
  return screen.getPrimaryDisplay();
}

function placeWindow() {
  if (!win || win.isDestroyed()) return;
  const b = getTargetDisplay().bounds;
  win.setBounds({
    x: Math.round(b.x + (b.width - WIN_W) / 2),
    y: b.y,
    width: WIN_W,
    height: WIN_H,
  });
  win.setSize(WIN_W, WIN_H);
}

function createWindow() {
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    type: 'toolbar',          // sin entrada en Alt+Tab
    icon: ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  placeWindow();
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.showInactive());
  win.on('closed', () => { win = null; });

  // Windows puede quitar el "topmost" (p. ej. tras apps a pantalla completa)
  setInterval(() => {
    if (win && !win.isDestroyed() && win.isVisible()) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.moveTop();
    }
  }, 4000);

  // Detección de hover por sondeo del cursor: funciona aunque la ventana esté en
  // modo "click-through" y también mientras se arrastran archivos desde el Explorador.
  setInterval(pollCursor, 40);
}

function pollCursor() {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const x = p.x - b.x;
  const y = p.y - b.y;
  const inside =
    x >= rect.left - FLARE_PAD && x <= rect.right + FLARE_PAD &&
    y >= -4 && y <= Math.max(rect.bottom + 3, 10);

  if (inside !== hover) {
    hover = inside;
    win.webContents.send('hover', inside);
  }
  const wantIgnore = !inside;
  if (wantIgnore !== ignoring) {
    ignoring = wantIgnore;
    if (wantIgnore) win.setIgnoreMouseEvents(true, { forward: true });
    else win.setIgnoreMouseEvents(false);
  }
}

// ---------------------------------------------------------------- tray
function createTray() {
  let img = nativeImage.createFromPath(TRAY_ICON);
  if (img.isEmpty()) img = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('Dynamic Island');
  const menu = () => {
    const displays = screen.getAllDisplays();
    const curId = syncMgr ? syncMgr.getDisplayId() : '';
    const displayMenu = displays.length > 1 ? [{
      label: 'Monitor',
      submenu: displays.map((d, idx) => ({
        label: `Pantalla ${idx + 1} (${d.size.width}×${d.size.height})${d.id === screen.getPrimaryDisplay().id ? ' · Principal' : ''}`,
        type: 'radio',
        checked: curId ? String(d.id) === curId : d.id === screen.getPrimaryDisplay().id,
        click: () => { if (syncMgr) syncMgr.saveDisplayId(d.id); placeWindow(); },
      })),
    }] : [];
    return Menu.buildFromTemplate([
      {
        label: win && win.isVisible() ? 'Ocultar isla' : 'Mostrar isla',
        click: () => { if (win) (win.isVisible() ? win.hide() : win.showInactive()); },
      },
      ...displayMenu,
      ...(app.isPackaged ? [{
        label: 'Iniciar con Windows',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }),
      }] : []),
      { type: 'separator' },
      { label: 'Salir', click: () => { quitting = true; app.quit(); } },
    ]);
  };
  tray.on('click', () => { if (win) (win.isVisible() ? win.hide() : win.showInactive()); });
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
}

// ---------------------------------------------------------------- SMTC (puente nativo C# / fallback PowerShell)
function unpackedPath(name) {
  return path.join(__dirname, name).replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
}

function startMedia() {
  if (process.platform !== 'win32' || quitting) return;
  const exe = unpackedPath('smtc-bridge.exe');
  const useExe = fs.existsSync(exe);
  ps = useExe
    ? spawn(exe, [], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ISLAND_SELF_PID: String(process.pid) },
    })
    : spawn('powershell.exe', [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', unpackedPath('smtc.ps1'),
    ], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ISLAND_SELF_PID: String(process.pid) },
    });

  const startedAt = Date.now();
  readline.createInterface({ input: ps.stdout }).on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      if (msg && msg.kind === 'fg') {
        lastInWindow = !!msg.inWindow;
        if (win && !win.isDestroyed()) win.webContents.send('fg', lastInWindow);
      } else {
        lastMedia = msg;
        if (win && !win.isDestroyed()) win.webContents.send('media', lastMedia);
      }
    } catch { /* línea no JSON: ignorar */ }
  });
  ps.stderr.on('data', (d) => console.error('[smtc]', String(d).trim()));
  ps.stdin.on('error', () => {});
  ps.on('exit', () => {
    ps = null;
    if (quitting) return;
    psFails = Date.now() - startedAt < 5000 ? psFails + 1 : 0;
    if (psFails < 5) setTimeout(startMedia, 3000);
  });
}

function sendMedia(cmd, arg) {
  if (ps && ps.stdin.writable) ps.stdin.write(JSON.stringify({ cmd, arg }) + '\n');
}

// ---------------------------------------------------------------- IPC
ipcMain.on('island:rect', (_e, r) => {
  if (r && [r.left, r.right, r.bottom].every(Number.isFinite)) rect = r;
});
ipcMain.on('media:cmd', (_e, cmd, arg) => sendMedia(String(cmd), arg));
ipcMain.handle('media:last', () => lastMedia);
ipcMain.handle('fg:last', () => lastInWindow);

ipcMain.handle('file:icon', async (_e, p) => {
  try {
    const img = await app.getFileIcon(String(p), { size: 'normal' });
    iconCache.set(p, img);
    return img.toDataURL();
  } catch { return null; }
});
ipcMain.handle('file:existing', (_e, list) =>
  (Array.isArray(list) ? list : []).filter((p) => typeof p === 'string' && fs.existsSync(p)));

// Arrastrar un archivo del estante hacia fuera (copia nativa hacia Explorador, Discord, etc.)
ipcMain.on('shelf:drag', (e, p) => {
  if (typeof p !== 'string' || !fs.existsSync(p)) return;
  const icon = iconCache.get(p) || nativeImage.createFromPath(ICON).resize({ width: 32 });
  e.sender.startDrag({ file: p, icon });
});

// Copiar el archivo al portapapeles (como "Ctrl+C" en el Explorador)
ipcMain.on('file:copy', (_e, p) => {
  if (process.platform !== 'win32' || typeof p !== 'string') return;
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:ISLAND_FILE'],
    { windowsHide: true, env: { ...process.env, ISLAND_FILE: p } });
});

ipcMain.on('shell:open', (_e, p) => { if (typeof p === 'string') shell.openPath(p); });
ipcMain.on('shell:show', (_e, p) => { if (typeof p === 'string') shell.showItemInFolder(p); });
ipcMain.on('shell:external', (_e, u, opts) => {
  const url = String(u || '');
  if (!/^https?:\/\//i.test(url)) return;
  const school = !!(opts && opts.school) || (syncMgr && syncMgr.isSyncedHost(url));
  const profile = syncMgr ? syncMgr.getChromeProfile() : '';
  if (school && profile) openUrlWithProfile(url, profile);
  else shell.openExternal(url);
});
ipcMain.on('notify', (_e, n) => {
  if (Notification.isSupported() && n) {
    const notif = new Notification({
      title: String(n.title || ''),
      body: String(n.body || ''),
      icon: ICON,
    });
    notif.on('click', () => {
      if (win && !win.isDestroyed()) {
        win.showInactive();
        win.webContents.send('notify:click', String(n.view || 'todo'));
      }
    });
    notif.show();
  }
});
// Solo tiene sentido en la app instalada (npm run dist); con `npm start` devuelve null
ipcMain.handle('login:get', () => (app.isPackaged ? app.getLoginItemSettings().openAtLogin : null));
ipcMain.on('login:set', (_e, v) => { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!v }); });
ipcMain.on('app:quit', () => { quitting = true; app.quit(); });

// ---------------------------------------------------------------- sincronización (Moodle / Classroom)
async function runSync() {
  if (!syncMgr) return null;
  const res = await syncMgr.syncAll();
  if (win && !win.isDestroyed()) win.webContents.send('sync:tasks', res);
  return res;
}

ipcMain.handle('sync:status', () => syncMgr.getStatus());
ipcMain.handle('sync:profiles', () => listBrowserProfiles());
ipcMain.handle('displays:list', () => {
  const pri = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, idx) => ({
    id: String(d.id),
    label: `Display ${idx + 1} (${d.size.width}×${d.size.height})${d.id === pri ? ' · Primary' : ''}`,
  }));
});
ipcMain.handle('displays:get', () => (syncMgr ? syncMgr.getDisplayId() : ''));
ipcMain.handle('displays:set', (_e, id) => {
  if (syncMgr) syncMgr.saveDisplayId(id);
  placeWindow();
  return syncMgr ? syncMgr.getDisplayId() : '';
});
ipcMain.handle('sync:save', (_e, cfg) => syncMgr.saveConfig(cfg || {}));
ipcMain.handle('sync:google-connect', async () => {
  const status = await syncMgr.connectGoogle();
  const sync = await runSync();
  return { status, sync };
});
ipcMain.handle('sync:google-disconnect', () => syncMgr.disconnectGoogle());
ipcMain.handle('sync:now', () => runSync());

// ---------------------------------------------------------------- AI Chat (Gemini / Ollama)
ipcMain.handle('ai:config', () => syncMgr.getAiConfig());
ipcMain.handle('ai:save', (_e, cfg) => syncMgr.saveAiConfig(cfg || {}));
ipcMain.handle('ai:ollama-models', () => syncMgr.listOllamaModels());
ipcMain.handle('ai:ask', (_e, messages) => syncMgr.askAi(messages));

// ---------------------------------------------------------------- tiempo (Open-Meteo)
ipcMain.handle('weather:fetch', async (_e, coords) => {
  const lat = Number(coords?.lat ?? 36.7213);
  const lon = Number(coords?.lon ?? -4.4214);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('Invalid coordinates');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m' +
    '&hourly=temperature_2m,weather_code,precipitation_probability,is_day' +
    '&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=2';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather HTTP ${res.status}`);
  return res.json();
});

ipcMain.handle('weather:geocode', async (_e, query) => {
  const q = String(query || '').trim();
  if (!q) return null;
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=es&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Geocode HTTP ${res.status}`);
  const data = await res.json();
  const r = Array.isArray(data.results) ? data.results[0] : null;
  if (!r) return null;
  return {
    name: r.name,
    country: r.country_code || r.country || '',
    lat: r.latitude,
    lon: r.longitude,
  };
});

ipcMain.handle('weather:autoloc', async () => {
  try {
    const res = await fetch('https://get.geojs.io/v1/ip/geo.json');
    if (res.ok) {
      const d = await res.json();
      const lat = Number(d.latitude);
      const lon = Number(d.longitude);
      if (d.city && Number.isFinite(lat) && Number.isFinite(lon)) {
        return { name: String(d.city), lat, lon };
      }
    }
  } catch { /* fallback */ }
  return { name: 'Madrid', lat: 40.4168, lon: -3.7038 };
});

// ---------------------------------------------------------------- copia de seguridad
ipcMain.handle('backup:export', async (_e, jsonStr) => {
  const res = await dialog.showSaveDialog(win || undefined, {
    title: 'Export Dynamic Island Backup',
    defaultPath: 'dynamic-island-backup.json',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return false;
  fs.writeFileSync(res.filePath, String(jsonStr || '{}'), 'utf8');
  return true;
});

ipcMain.handle('backup:import', async () => {
  const res = await dialog.showOpenDialog(win || undefined, {
    title: 'Import Dynamic Island Backup',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return null;
  return JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
});

// ---------------------------------------------------------------- portapapeles, stats y lanzador
let lastClip = '';
function startClipboardWatch() {
  try { lastClip = clipboard.readText() || ''; } catch { lastClip = ''; }
  setInterval(() => {
    if (quitting) return;
    try {
      const txt = clipboard.readText() || '';
      if (txt && txt !== lastClip) {
        lastClip = txt;
        if (win && !win.isDestroyed()) win.webContents.send('clipboard:change', txt.slice(0, 2000));
      }
    } catch { /* ignorar */ }
  }, 1000);
}
ipcMain.on('clipboard:write', (_e, txt) => {
  const s = String(txt || '');
  lastClip = s;
  clipboard.writeText(s);
});

let prevCpu = null;
function cpuSnapshot() {
  const cpus = os.cpus();
  let idle = 0; let total = 0;
  for (const c of cpus) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
  }
  return { idle, total };
}
ipcMain.handle('sys:stats', () => {
  const cur = cpuSnapshot();
  let cpuPct = 0;
  if (prevCpu && cur.total > prevCpu.total) {
    cpuPct = Math.round((1 - (cur.idle - prevCpu.idle) / (cur.total - prevCpu.total)) * 100);
  }
  prevCpu = cur;
  const totalMem = os.totalmem();
  const usedMem = totalMem - os.freemem();
  return {
    cpu: Math.max(0, Math.min(100, cpuPct)),
    memPct: Math.round((usedMem / totalMem) * 100),
    memUsedGb: (usedMem / 1073741824).toFixed(1),
    memTotalGb: (totalMem / 1073741824).toFixed(1),
    uptimeSec: Math.floor(os.uptime()),
  };
});

ipcMain.on('app:launch', (_e, target) => {
  const t = String(target || '').trim();
  if (!t) return;
  if (/^https?:\/\//i.test(t)) {
    const school = syncMgr && syncMgr.isSyncedHost(t);
    const profile = syncMgr ? syncMgr.getChromeProfile() : '';
    if (school && profile) openUrlWithProfile(t, profile);
    else shell.openExternal(t);
    return;
  }
  if (fs.existsSync(t)) { shell.openPath(t); return; }
  if (/^[a-z0-9._-]+$/i.test(t)) {
    spawn('cmd.exe', ['/c', 'start', '', t], { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
  }
});

// ---------------------------------------------------------------- energía / autoarranque
function setupPowerMonitor() {
  const setAway = (v) => {
    clearTimeout(wakeTimer);
    if (win && !win.isDestroyed()) win.webContents.send('system:away', v);
    if (!v) {
      wakeTimer = setTimeout(() => {
        if (win && !win.isDestroyed()) {
          placeWindow();
          win.setAlwaysOnTop(true, 'screen-saver');
          win.webContents.send('system:wake');
          runSync().catch(() => {});
        }
      }, 1800);
    }
  };
  powerMonitor.on('suspend', () => setAway(true));
  powerMonitor.on('lock-screen', () => setAway(true));
  powerMonitor.on('resume', () => setAway(false));
  powerMonitor.on('unlock-screen', () => setAway(false));
}

function initAutoLaunch() {
  if (!app.isPackaged) return;
  const flag = path.join(app.getPath('userData'), 'autolaunch-init');
  if (!fs.existsSync(flag)) {
    try {
      app.setLoginItemSettings({ openAtLogin: true });
      fs.writeFileSync(flag, '1');
    } catch { /* ignorar error de registro */ }
  }
}

// ---------------------------------------------------------------- ciclo de vida
app.whenReady().then(() => {
  syncMgr = new SyncManager(app.getPath('userData'));
  initAutoLaunch();
  createWindow();
  createTray();
  startMedia();
  startClipboardWatch();
  setupPowerMonitor();
  setTimeout(() => runSync().catch(() => {}), 3500);
  setInterval(() => runSync().catch(() => {}), 15 * 60000);
  screen.on('display-metrics-changed', placeWindow);
  screen.on('display-added', placeWindow);
  screen.on('display-removed', placeWindow);
});
app.on('second-instance', () => { if (win) win.showInactive(); });
app.on('before-quit', () => { quitting = true; if (ps) ps.kill(); });
app.on('window-all-closed', () => { if (quitting) app.quit(); });
