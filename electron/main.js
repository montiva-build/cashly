import { app, BrowserWindow, ipcMain, dialog, protocol, net, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { normalizeState, emptyState } from '../src/model.js';

const isDev = !app.isPackaged;
const APP_NAME = 'Cashly';
const SMOKE = process.argv.includes('--smoke') || process.env.CASHLY_SMOKE === '1';
const SMOKE_DIR = process.env.CASHLY_SMOKE_DIR || path.join(process.cwd(), 'smoke');

app.setName(APP_NAME);

if (SMOKE) {
  fs.mkdirSync(SMOKE_DIR, { recursive: true });
  app.setPath('userData', process.env.CASHLY_SMOKE_USERDATA || path.join(SMOKE_DIR, 'userdata'));
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'cashly-voice',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: false },
  },
]);

const userDataDir = () => app.getPath('userData');
const dataFile = () => path.join(userDataDir(), 'cashly.json');
const voiceDir = () => path.join(userDataDir(), 'voice');
const windowStateFile = () => path.join(userDataDir(), 'window-state.json');

function ensureDirs() {
  fs.mkdirSync(userDataDir(), { recursive: true });
  fs.mkdirSync(voiceDir(), { recursive: true });
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJsonAtomic(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
  await fsp.rename(tmp, file);
}

function loadState() {
  ensureDirs();
  const raw = readJson(dataFile(), null);
  if (!raw) return emptyState();
  return normalizeState(raw);
}

async function saveState(state) {
  ensureDirs();
  const clean = normalizeState(state);
  if (fs.existsSync(dataFile())) {
    try {
      await fsp.copyFile(dataFile(), `${dataFile()}.bak`);
    } catch {
      /* a failed backup must never block the save */
    }
  }
  await writeJsonAtomic(dataFile(), clean);
  return clean;
}

function safeVoicePath(file) {
  const base = voiceDir();
  const full = path.resolve(base, String(file || ''));
  if (!full.startsWith(path.resolve(base) + path.sep)) return null;
  return full;
}

function loadWindowState() {
  const s = readJson(windowStateFile(), null);
  if (!s || typeof s !== 'object') return { width: 1180, height: 780 };
  return {
    width: Math.max(920, Number(s.width) || 1180),
    height: Math.max(620, Number(s.height) || 780),
    x: Number.isFinite(s.x) ? s.x : undefined,
    y: Number.isFinite(s.y) ? s.y : undefined,
    maximized: !!s.maximized,
  };
}

let win = null;

function createWindow() {
  const ws = loadWindowState();
  win = new BrowserWindow({
    width: ws.width,
    height: ws.height,
    x: ws.x,
    y: ws.y,
    minWidth: 920,
    minHeight: 620,
    show: false,
    frame: false,
    backgroundColor: '#0A0A0D',
    title: APP_NAME,
    icon: path.join(import.meta.dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      paintWhenInitiallyHidden: true,
      backgroundThrottling: false,
    },
  });

  win.loadFile(path.join(import.meta.dirname, '..', 'src', 'index.html'));
  win.once('ready-to-show', () => {
    if (SMOKE) return;
    if (ws.maximized) win.maximize();
    win.show();
  });

  const saveBounds = () => {
    if (!win || win.isDestroyed()) return;
    const b = win.getNormalBounds();
    try {
      fs.writeFileSync(
        windowStateFile(),
        JSON.stringify({ ...b, maximized: win.isMaximized() }),
        'utf8',
      );
    } catch {
      /* not worth failing over */
    }
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  win.on('maximize', saveBounds);
  win.on('unmaximize', saveBounds);
  win.on('closed', () => { win = null; });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  ensureDirs();

  protocol.handle('cashly-voice', async (request) => {
    try {
      const url = new URL(request.url);
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const full = safeVoicePath(rel);
      if (!full || !fs.existsSync(full)) return new Response('not found', { status: 404 });
      return net.fetch(pathToFileURL(full).toString());
    } catch {
      return new Response('bad request', { status: 400 });
    }
  });

  ipcMain.handle('state:load', () => loadState());
  ipcMain.handle('state:save', async (_e, state) => saveState(state));
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    dataPath: dataFile(),
    voicePath: voiceDir(),
    platform: process.platform,
  }));

  ipcMain.handle('voice:save', async (_e, payload) => {
    const { buffer, ext = 'webm' } = payload || {};
    if (!buffer) return { ok: false, error: 'مفيش تسجيل' };
    ensureDirs();
    const safeExt = String(ext).replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'webm';
    const name = `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${safeExt}`;
    const full = safeVoicePath(name);
    if (!full) return { ok: false, error: 'مسار غير صالح' };
    await fsp.writeFile(full, Buffer.from(buffer));
    return { ok: true, file: name, bytes: fs.statSync(full).size };
  });

  ipcMain.handle('voice:import', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: 'اختار ملف صوتي',
      properties: ['openFile'],
      filters: [{ name: 'صوت', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'opus', 'webm', 'aac', 'flac'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const src = res.filePaths[0];
    ensureDirs();
    const ext = path.extname(src).replace('.', '').toLowerCase() || 'mp3';
    const name = `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const full = safeVoicePath(name);
    await fsp.copyFile(src, full);
    return { ok: true, file: name, bytes: fs.statSync(full).size, original: path.basename(src) };
  });

  ipcMain.handle('voice:delete', async (_e, file) => {
    const full = safeVoicePath(file);
    if (!full) return { ok: false };
    try {
      await fsp.unlink(full);
      return { ok: true };
    } catch {
      return { ok: true };
    }
  });

  ipcMain.handle('voice:missing', async (_e, files) => {
    const missing = [];
    for (const f of Array.isArray(files) ? files : []) {
      const full = safeVoicePath(f);
      if (!full || !fs.existsSync(full)) missing.push(f);
    }
    return missing;
  });

  ipcMain.handle('backup:export', async () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(win, {
      title: 'حفظ نسخة من البيانات',
      defaultPath: path.join(app.getPath('documents'), `cashly-${stamp}.json`),
      filters: [{ name: 'Cashly backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    await fsp.copyFile(dataFile(), res.filePath);
    return { ok: true, path: res.filePath };
  });

  ipcMain.handle('backup:import', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: 'استرجاع نسخة من البيانات',
      properties: ['openFile'],
      filters: [{ name: 'Cashly backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const raw = readJson(res.filePaths[0], null);
    if (!raw || !Array.isArray(raw.items)) return { ok: false, error: 'الملف مش نسخة صالحة من كاشلي' };
    const state = await saveState(raw);
    return { ok: true, state };
  });

  ipcMain.handle('win:minimize', () => win?.minimize());
  ipcMain.handle('win:toggle-maximize', () => {
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('win:close', () => win?.close());
  ipcMain.handle('win:is-maximized', () => !!win?.isMaximized());

  createWindow();

  if (SMOKE) {
    import('./smoke.js')
      .then(({ runSmoke }) => runSmoke(win, SMOKE_DIR))
      .then((ok) => app.exit(ok ? 0 : 1))
      .catch((err) => {
        console.error('smoke failed:', err);
        app.exit(2);
      });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

if (isDev) {
  app.commandLine.appendSwitch('remote-debugging-port', '9222');
}
