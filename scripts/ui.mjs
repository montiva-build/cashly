// Interface test: drives the real renderer in headless Chrome with a stand-in
// bridge, checks the money flows end to end, and saves screenshots.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { startPreview } from './preview.mjs';

const PORT = 7811;
const CDP_PORT = 9344;
const SHOTS = '/downloads/cashly-shots';
const BASE = `http://127.0.0.1:${PORT}/`;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await startPreview(PORT);
  const chrome = spawn('google-chrome', [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    '--user-data-dir=/tmp/chrome-cashly-profile',
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1280,820',
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let wsUrl = null;
  for (let i = 0; i < 60 && !wsUrl; i += 1) {
    await sleep(250);
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      const data = await res.json();
      wsUrl = data.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
  }
  if (!wsUrl) throw new Error('chrome did not start');

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    id += 1;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Runtime.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false }, sessionId);

  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || 'page error');
    return res.result.value;
  };

  const goto = async (url) => {
    await send('Page.navigate', { url }, sessionId);
    for (let i = 0; i < 60; i += 1) {
      await sleep(150);
      try {
        const ready = await evaluate('document.readyState === "complete" && !!document.querySelector(".view")');
        if (ready) break;
      } catch { /* mid-navigation */ }
    }
    await sleep(350);
  };

  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    const file = path.join(SHOTS, `${name}.png`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
  };

  const waitFor = async (expr, ms = 4000) => {
    const started = Date.now();
    while (Date.now() - started < ms) {
      if (await evaluate(expr)) return true;
      await sleep(100);
    }
    return false;
  };

  await goto(`${BASE}#day`);
  await evaluate('localStorage.clear()');
  await goto(`${BASE}#day`);
  await waitFor('document.querySelectorAll("#dayItems .item").length === 2');

  const dayStats = await evaluate(`[...document.querySelectorAll('#dayStats .stat-value')].map(e => e.textContent.trim())`);
  check('day view lists today items', (await evaluate('document.querySelectorAll("#dayItems .item").length')) === 2);
  check('day total is 425', dayStats[0].startsWith('425'), dayStats[0]);
  check('day paid is 100', dayStats[1].startsWith('100'), dayStats[1]);
  check('day remaining is 325', dayStats[2].startsWith('325'), dayStats[2]);
  check('rtl document', (await evaluate('document.documentElement.dir')) === 'rtl');
  const darkShot = await shot('01-day-dark');

  // add an item
  await evaluate('document.querySelector("#dayAdd").click()');
  await waitFor('!document.querySelector("#itemModal").hidden');
  await evaluate(`
    document.querySelector('#itemTitle').value = 'فطار';
    document.querySelector('#itemTotal').value = '60';
    document.querySelector('#itemForm').requestSubmit();
  `);
  await waitFor('document.querySelectorAll("#dayItems .item").length === 3');
  check('adding a day item works', (await evaluate('document.querySelectorAll("#dayItems .item").length')) === 3);
  check('total rises to 485', (await evaluate('document.querySelector("#dayStats .stat-value").textContent')).startsWith('485'));

  // pay it in full
  await evaluate(`
    [...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('فطار')).querySelector('[data-act=pay]').click()
  `);
  await waitFor('!document.querySelector("#payModal").hidden');
  check('pay dialog prefills the remaining amount', (await evaluate('document.querySelector("#payAmount").value')) === '60');
  await evaluate('document.querySelector("#payForm").requestSubmit()');
  await waitFor(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('فطار'))?.textContent.includes('متدفع')`);
  check('paying marks the item paid', await evaluate(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('فطار')).textContent.includes('متدفع')`));
  check('paid total rises to 160', (await evaluate('document.querySelectorAll("#dayStats .stat-value")[1].textContent')).startsWith('160'));

  // edit the total up, remaining must follow
  await evaluate(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('فطار')).querySelector('[data-act=edit]').click()`);
  await waitFor('!document.querySelector("#itemModal").hidden');
  await evaluate(`document.querySelector('#itemTotal').value = '90'; document.querySelector('#itemForm').requestSubmit();`);
  await waitFor(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('فطار'))?.textContent.includes('30')`);
  check('editing the total updates the remaining amount', await evaluate(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('فطار')).textContent.includes('30')`));

  // paying more than what is left is refused
  await evaluate(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('فطار')).querySelector('[data-act=pay]').click()`);
  await waitFor('!document.querySelector("#payModal").hidden');
  await evaluate(`document.querySelector('#payAmount').value = '999'; document.querySelector('#payForm').requestSubmit();`);
  await sleep(250);
  check('overpaying is refused with a message', (await evaluate('document.querySelector("#payForm .field-error").textContent')).includes('أكبر'));
  await evaluate('document.querySelector("#payModal").hidden = true');

  // delete it
  await evaluate(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('فطار')).querySelector('[data-act=del]').click()`);
  await waitFor('!document.querySelector("#confirmModal").hidden');
  await evaluate('document.querySelector("#confirmYes").click()');
  await waitFor('document.querySelectorAll("#dayItems .item").length === 2');
  check('deleting removes the item and restores the total', (await evaluate('document.querySelector("#dayStats .stat-value").textContent')).startsWith('425'));

  // month view
  await evaluate('document.querySelector("[data-view=month]").click()');
  await waitFor('!document.querySelector("#view-month").hidden');
  check('month view splits monthly and daily items',
    (await evaluate('document.querySelectorAll("#monthlyItems .item").length')) === 2
    && (await evaluate('document.querySelectorAll("#dailyItems .item").length')) === 2);
  check('month total is 8125', (await evaluate('document.querySelector("#monthStats .stat-value").textContent')).startsWith('8,125'));
  check('category breakdown has bars', (await evaluate('document.querySelectorAll("#categoryBreakdown .cat-row").length')) >= 3);
  const monthShot = await shot('02-month-dark');

  // categories
  await evaluate('document.querySelector("[data-view=categories]").click()');
  await waitFor('!document.querySelector("#view-categories").hidden');
  const catsBefore = await evaluate('document.querySelectorAll("#catList .item").length');
  await evaluate('document.querySelector("#catAdd").click()');
  await waitFor('!document.querySelector("#catModal").hidden');
  await evaluate(`document.querySelector('#catName').value = 'تعليم'; document.querySelector('#catForm').requestSubmit();`);
  await waitFor(`document.querySelectorAll("#catList .item").length === ${catsBefore + 1}`);
  check('adding a category works', (await evaluate('document.querySelectorAll("#catList .item").length')) === catsBefore + 1);
  await evaluate(`[...document.querySelectorAll('#catList .item')].find(r => r.textContent.includes('تعليم')).querySelector('[data-act=del]').click()`);
  await waitFor('!document.querySelector("#confirmModal").hidden');
  await evaluate('document.querySelector("#confirmYes").click()');
  await waitFor(`document.querySelectorAll("#catList .item").length === ${catsBefore}`);
  check('deleting a category works', (await evaluate('document.querySelectorAll("#catList .item").length')) === catsBefore);

  // voices: record with the fake microphone
  await evaluate('document.querySelector("[data-view=voices]").click()');
  await waitFor('!document.querySelector("#view-voices").hidden');
  await evaluate('document.querySelector("#voiceRecord").click()');
  const started = await waitFor('!document.querySelector("#recBar").hidden', 6000);
  check('recording starts from the microphone', started);
  await sleep(1400);
  await evaluate('document.querySelector("#recStop").click()');
  const saved = await waitFor('document.querySelectorAll("#voiceList .voice").length === 1', 8000);
  check('recording is saved and listed', saved);
  const voiceShot = await shot('03-voices-dark');

  // persistence across a reload
  await goto(`${BASE}#day`);
  await waitFor('document.querySelectorAll("#dayItems .item").length === 2');
  check('data survives a reload', (await evaluate('document.querySelectorAll("#dayItems .item").length')) === 2);

  // light theme
  await evaluate('document.querySelector("[data-view=settings]").click()');
  await waitFor('!document.querySelector("#view-settings").hidden');
  await evaluate('document.querySelector("#themeSwitch").click()');
  await sleep(200);
  const theme = await evaluate('document.documentElement.dataset.theme');
  check('light theme switches on', theme === 'light', theme);
  await evaluate('document.querySelector("[data-view=day]").click()');
  await sleep(250);
  const lightShot = await shot('04-day-light');

  await evaluate('document.querySelector("[data-view=month]").click()');
  await sleep(250);
  const lightMonthShot = await shot('05-month-light');

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  console.log(`shots: ${darkShot}, ${monthShot}, ${voiceShot}, ${lightShot}, ${lightMonthShot}`);

  ws.close();
  chrome.kill('SIGKILL');
  server.close();
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error('UI test crashed:', err.message);
  process.exit(2);
});
