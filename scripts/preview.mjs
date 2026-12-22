// Local preview harness: serves src/ in a normal browser with a stand-in for the
// Electron bridge, so the interface can be checked and screenshotted without Electron.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

const MOCK = `
(() => {
  const KEY = 'cashly-preview-state';
  const today = new Date();
  const seed = () => ({
    version: 1,
    currency: 'EGP',
    categories: [
      { id: 'cat-obligations', name: 'التزامات', color: '#E0A83C' },
      { id: 'cat-personal', name: 'مصاريف شخصية', color: '#4D9BFF' },
      { id: 'cat-home', name: 'البيت', color: '#35C6C9' },
      { id: 'cat-transport', name: 'مواصلات', color: '#B47CE0' },
      { id: 'cat-other', name: 'أخرى', color: '#8A99AB' }
    ],
    items: [
      { id: 'i1', title: 'إيجار الشقة', total: 6500, paid: 4000, period: 'month', year: today.getFullYear(), month: today.getMonth() + 1, day: null, categoryId: 'cat-home', note: '', payments: [], createdAt: new Date().toISOString() },
      { id: 'i2', title: 'قسط التلفون', total: 1200, paid: 1200, period: 'month', year: today.getFullYear(), month: today.getMonth() + 1, day: null, categoryId: 'cat-obligations', note: '', payments: [], createdAt: new Date().toISOString() },
      { id: 'i3', title: 'مصاريف السوبر ماركت', total: 340, paid: 100, period: 'day', year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate(), categoryId: 'cat-personal', note: 'أكل الشهر', payments: [], createdAt: new Date().toISOString() },
      { id: 'i4', title: 'تاكسي', total: 85, paid: 0, period: 'day', year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate(), categoryId: 'cat-transport', note: '', payments: [], createdAt: new Date().toISOString() }
    ],
    voiceNotes: [],
    settings: { theme: 'dark', lastView: (location.hash || '#day').slice(1) },
    updatedAt: new Date().toISOString()
  });
  const read = () => { try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch { return null; } };
  const write = (s) => localStorage.setItem(KEY, JSON.stringify(s));
  const normalise = (s) => { if (!s) return s; s.settings = s.settings || {}; if (!s.settings.lastView) s.settings.lastView = (location.hash || '#day').slice(1); return s; };
  window.cashly = {
    loadState: async () => normalise(read() || seed()),
    saveState: async (s) => { write(s); return s; },
    appInfo: async () => ({ version: '1.0.0', dataPath: 'C:\\\\Users\\\\Walid\\\\AppData\\\\Roaming\\\\Cashly\\\\cashly.json', voicePath: '', platform: 'win32' }),
    saveVoice: async (buffer, ext) => { const file = 'note-' + Date.now() + '.' + ext; window.__voices = window.__voices || {}; window.__voices[file] = buffer.byteLength; return { ok: true, file, bytes: buffer.byteLength }; },
    importVoice: async () => ({ ok: true, file: 'note-imported.mp3', bytes: 2048, original: 'فكرة تسجيل.mp3' }),
    deleteVoice: async () => ({ ok: true }),
    missingVoices: async () => [],
    exportBackup: async () => ({ ok: false, canceled: true }),
    importBackup: async () => ({ ok: false, canceled: true }),
    minimize: async () => {}, toggleMaximize: async () => {}, close: async () => {}, isMaximized: async () => false
  };
  window.__resetPreview = () => localStorage.removeItem(KEY);
})();
`;

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf', '.png': 'image/png', '.svg': 'image/svg+xml' };

export function startPreview(port = 7801) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/__mock.js') {
      res.writeHead(200, { 'content-type': types['.js'] });
      res.end(MOCK);
      return;
    }
    let file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root)) { res.writeHead(403); res.end('no'); return; }
    if (!fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
    if (file.endsWith('index.html')) {
      const html = fs.readFileSync(file, 'utf8').replace('<script type="module" src="app.js"></script>', '<script src="/__mock.js"></script>\n  <script type="module" src="app.js"></script>');
      res.writeHead(200, { 'content-type': types['.html'] });
      res.end(html);
      return;
    }
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && process.argv[1].endsWith('preview.mjs')) {
  const port = Number(process.argv[2] || 7801);
  startPreview(port).then(() => console.log(`preview on http://127.0.0.1:${port}/`));
}
