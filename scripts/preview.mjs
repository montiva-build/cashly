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
  const AUTH = 'cashly-preview-auth';
  const today = new Date();
  const Y = today.getFullYear();
  const M = today.getMonth() + 1;
  const D = today.getDate();
  const seed = () => ({
    version: 2,
    currency: 'EGP',
    obligations: [
      { id: 'o1', title: 'مصروف البيت', amount: 1000, paid: 1000, period: 'monthly', year: Y, month: M, note: '', payments: [{ id: 'p1', amount: 1000, at: new Date().toISOString() }], createdAt: new Date().toISOString() },
      { id: 'o2', title: 'فاتورة نت', amount: 400, paid: 400, period: 'monthly', year: Y, month: M, note: '', payments: [{ id: 'p2', amount: 400, at: new Date().toISOString() }], createdAt: new Date().toISOString() },
      { id: 'o3', title: 'فاتورة كهرباء', amount: 750, paid: 0, period: 'monthly', year: Y, month: M, note: '', payments: [], createdAt: new Date().toISOString() },
      { id: 'o4', title: 'فاتورة مياة', amount: 460, paid: 0, period: 'monthly', year: Y, month: M, note: '', payments: [], createdAt: new Date().toISOString() },
      { id: 'o5', title: 'غاز', amount: 200, paid: 0, period: 'monthly', year: Y, month: M, note: '', payments: [], createdAt: new Date().toISOString() },
      { id: 'o6', title: 'صبحي', amount: 2750, paid: 0, period: 'monthly', year: Y, month: M, note: '', payments: [], createdAt: new Date().toISOString() }
    ],
    expenses: [
      { id: 'e1', title: 'مصروف البيت', amount: 1000, category: 'home', sub: 'فواتير', status: 'paid', year: Y, month: M, day: D, note: '', createdAt: new Date().toISOString() },
      { id: 'e2', title: 'مواصلات', amount: 100, category: 'personal', sub: 'مواصلات', status: 'due', year: Y, month: M, day: D, note: '', createdAt: new Date().toISOString() },
      { id: 'e3', title: 'سجاري', amount: 125, category: 'personal', sub: 'تاني', status: 'due', year: Y, month: M, day: D, note: '', createdAt: new Date().toISOString() },
      { id: 'e4', title: 'دين بسمة', amount: 300, category: 'personal', sub: 'تاني', status: 'due', year: Y, month: M, day: D, note: '', createdAt: new Date().toISOString() }
    ],
    debts: [],
    notes: [],
    settings: { theme: 'dark', lastTab: (location.hash || '#home').slice(1) },
    updatedAt: new Date().toISOString()
  });
  const read = () => { try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch { return null; } };
  const write = (s) => localStorage.setItem(KEY, JSON.stringify(s));
  const normalise = (s) => { if (!s) return s; s.settings = s.settings || {}; if (!s.settings.lastTab) s.settings.lastTab = (location.hash || '#home').slice(1); return s; };
  window.cashly = {
    authStatus: async () => ({ configured: !!localStorage.getItem(AUTH) }),
    authSetup: async ({ username }) => { localStorage.setItem(AUTH, username || 'user'); return { ok: true, recovery: 'ABCD-EFGH-JKLM-NPQR', username }; },
    authLogin: async () => ({ ok: true }),
    authRecover: async () => ({ ok: true }),
    authChangePassword: async () => ({ ok: true }),
    loadState: async () => normalise(read() || seed()),
    saveState: async (s) => { write(s); return s; },
    appInfo: async () => ({ version: '1.0.0', dataPath: 'C:/Users/Walid/AppData/Roaming/Cashly/cashly.json', voicePath: '', platform: 'win32' }),
    saveVoice: async (buffer, ext) => ({ ok: true, file: 'note-' + Date.now() + '.' + ext, bytes: buffer.byteLength }),
    importVoice: async () => ({ ok: true, file: 'note-imported.mp3', bytes: 2048, original: 'فكرة.mp3' }),
    deleteVoice: async () => ({ ok: true }),
    missingVoices: async () => [],
    exportReport: async () => ({ ok: true, path: 'report.html' }),
    exportBackup: async () => ({ ok: false, canceled: true }),
    importBackup: async () => ({ ok: false, canceled: true }),
    minimize: async () => {}, toggleMaximize: async () => {}, close: async () => {}, isMaximized: async () => false
  };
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
