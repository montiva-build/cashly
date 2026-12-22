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

  await goto(`${BASE}?fresh=1#home`);
  await evaluate('localStorage.clear()');
  await goto(`${BASE}?fresh=2#home`);
  await waitFor('!document.querySelector("#lock").hidden && !!document.querySelector("#lockBody h2")');

  const lockShot = await shot('00-lock-setup');
  check('first run shows the lock setup', await evaluate('document.querySelector("#lockBody h2").textContent.includes("اعمل حسابك")'));
  await evaluate(`
    document.querySelector('#lockUser').value = 'وليد';
    document.querySelector('#lockPass').value = '123456';
    document.querySelector('#lockPass2').value = '123456';
    document.querySelector('#lockSubmit').click();
  `);
  await waitFor('!!document.querySelector("#recoveryCode")');
  check('setup shows a recovery code once', (await evaluate('document.querySelector("#recoveryCode").textContent')).includes('ABCD'));
  await evaluate('document.querySelector("#recoveryDone").click()');
  await waitFor('document.querySelector("#lock").hidden && !document.querySelector("#view-home").hidden');
  check('the app opens after setup', await evaluate('!document.querySelector("#view-home").hidden'));

  check('home shows the month name', (await evaluate('document.querySelector("#homeMonth").textContent')).includes('2026'));
  check('home remaining obligations are 4,160', (await evaluate('document.querySelector("#homeHero .hero-value").textContent')).startsWith('4,160'));
  check('home note reads 4 due of 5,560', (await evaluate('document.querySelector("#homeHero .hero-note").textContent')).includes('5,560'));
  check('the ring shows 25%', (await evaluate('document.querySelector("#homeHero .ring-percent").textContent')) === '25%');
  check('four pending obligations listed', (await evaluate('document.querySelectorAll("#homeObList .ob-card").length')) === 4);
  check('two category cards under the month expenses', (await evaluate('document.querySelectorAll("#homeCatCards .cat-card").length')) === 2);
  const homeShot = await shot('01-home-dark');

  await evaluate('document.querySelector("#homeSeg [data-seg=settled]").click()');
  await sleep(200);
  check('the settled segment shows the two paid obligations', (await evaluate('document.querySelectorAll("#homeObList .ob-card").length')) === 2);
  await evaluate('document.querySelector("#homeSeg [data-seg=pending]").click()');
  await sleep(200);

  await evaluate(`[...document.querySelectorAll('#homeObList .ob-card')].find(c => c.textContent.includes('كهرباء')).querySelector('[data-act=pay]').click()`);
  await waitFor('!document.querySelector("#payModal").hidden');
  check('the pay dialog prefills what is left', (await evaluate('document.querySelector("#payAmount").value')) === '750');
  await evaluate('document.querySelector("#payForm").requestSubmit()');
  await sleep(350);
  check('paying lowers the remaining obligations to 3,410', (await evaluate('document.querySelector("#homeHero .hero-value").textContent')).startsWith('3,410'));
  check('three pending obligations left', (await evaluate('document.querySelectorAll("#homeObList .ob-card").length')) === 3);

  await evaluate('document.querySelector("#obAdd").click()');
  await waitFor('!document.querySelector("#obModal").hidden');
  await evaluate(`
    document.querySelector('#obName').value = 'ايجار الشقة';
    document.querySelector('#obAmount').value = '3000';
    document.querySelector('#obForm').requestSubmit();
  `);
  await sleep(350);
  check('a new obligation is added', await evaluate(`[...document.querySelectorAll('#homeObList .ob-card')].some(c => c.textContent.includes('ايجار الشقة'))`));
  check('and the remaining total follows', (await evaluate('document.querySelector("#homeHero .hero-value").textContent')).startsWith('6,410'));

  await evaluate('document.querySelector("[data-tab=expenses]").click()');
  await waitFor('!document.querySelector("#view-expenses").hidden');
  check('month expenses total 1,525', (await evaluate('document.querySelector("#expHero .hero-value").textContent')).startsWith('1,525'));
  const cols = await evaluate(`[...document.querySelectorAll('#expHero .hero-col-value')].map(e => e.textContent.trim())`);
  check('paid 1,000 and due 525', cols[0].startsWith('1,000') && cols[1].startsWith('525'), cols.join(' | '));
  check('four movements listed', (await evaluate('document.querySelectorAll("#expList .move").length')) === 4);
  check('movements are grouped under a date', (await evaluate('document.querySelectorAll("#expList .day-group").length')) >= 1);
  const expShot = await shot('02-expenses-dark');

  await evaluate(`[...document.querySelectorAll('#expList .move')].find(r => r.textContent.includes('مواصلات')).querySelector('[data-act=toggle]').click()`);
  await sleep(300);
  const cols2 = await evaluate(`[...document.querySelectorAll('#expHero .hero-col-value')].map(e => e.textContent.trim())`);
  check('marking a movement paid moves it to paid', cols2[0].startsWith('1,100') && cols2[1].startsWith('425'), cols2.join(' | '));

  await evaluate('document.querySelector("[data-tab=daily]").click()');
  await waitFor('!document.querySelector("#view-daily").hidden');
  const dailyCols = await evaluate(`[...document.querySelectorAll('#dailyHero .hero-col-value')].map(e => e.textContent.trim())`);
  check('daily totals split personal and home', dailyCols[0].startsWith('525') && dailyCols[1].startsWith('1,000'), dailyCols.join(' | '));
  check('daily lists the day movements', (await evaluate('document.querySelectorAll("#dailyList .move").length')) === 4);

  await evaluate('document.querySelector("[data-tab=paid]").click()');
  await waitFor('!document.querySelector("#view-paid").hidden');
  check('paid tab totals 3,250', (await evaluate('document.querySelector("#paidHero .hero-value").textContent')).startsWith('3,250'));
  const paidCols = await evaluate(`[...document.querySelectorAll('#paidHero .hero-col-value')].map(e => e.textContent.trim())`);
  check('paid tab counts items, obligations and expenses', paidCols.join(',') === '5,3,2', paidCols.join(','));
  const paidShot = await shot('03-paid-dark');

  await evaluate('document.querySelector("[data-tab=debts]").click()');
  await waitFor('!document.querySelector("#view-debts").hidden');
  check('debts start empty with the explanation', (await evaluate('document.querySelector("#debtsList").textContent')).includes('مفيش ديون من مدخر'));
  await evaluate('document.querySelector("#debtEmptyAdd").click()');
  await waitFor('!document.querySelector("#debtModal").hidden');
  await evaluate(`
    document.querySelector('#debtName').value = 'سلفة من المدخر';
    document.querySelector('#debtAmount').value = '2000';
    document.querySelector('#debtPaid').value = '500';
    document.querySelector('#debtForm').requestSubmit();
  `);
  await sleep(350);
  check('a debt shows its total, paid and remaining', (await evaluate('document.querySelector("#debtsHero .hero-value").textContent')).startsWith('2,000')
    && (await evaluate('document.querySelector("#debtsHero .hero-col-value.gold").textContent')).startsWith('1,500'));
  const debtShot = await shot('04-debts-dark');

  await evaluate('document.querySelector("[data-tab=notes]").click()');
  await waitFor('!document.querySelector("#view-notes").hidden');
  await evaluate('document.querySelector("#recToggle").click()');
  await waitFor('!document.querySelector("#recActions").hidden', 6000);
  await sleep(1200);
  await evaluate('document.querySelector("#recStop").click()');
  await waitFor('document.querySelectorAll("#notesList .move").length === 1', 8000);
  check('a voice note records and lists', (await evaluate('document.querySelectorAll("#notesList .move").length')) === 1);
  const noteShot = await shot('05-notes-dark');

  await goto(`${BASE}?run=2#home`);
  await waitFor('!document.querySelector("#lock").hidden');
  check('a second run asks for the password', (await evaluate('document.querySelector("#lockBody h2").textContent')).includes('أهلاً'));
  await evaluate(`document.querySelector('#loginUser').value = 'وليد'; document.querySelector('#loginPass').value = '123456'; document.querySelector('#loginSubmit').click();`);
  await waitFor('document.querySelector("#lock").hidden');
  await evaluate('document.querySelector("[data-tab=home]").click()');
  await sleep(500);
  check('data survives a reload', (await evaluate('document.querySelector("#homeHero .hero-value").textContent')).startsWith('6,410'));

  await evaluate('document.querySelector("#menuBtn").click()');
  await sleep(200);
  check('the menu opens from the three dots', await evaluate('!document.querySelector("#menu").hidden'));
  await evaluate('document.querySelector("[data-menu=report]").click()');
  await sleep(350);
  check('the report screen opens', await evaluate('!document.querySelector("#view-report").hidden'));
  check('the report carries the month figures', (await evaluate('document.querySelector("#reportObligations").textContent')).includes('6,410'));
  check('the report has four panels', (await evaluate('document.querySelectorAll("#view-report .panel").length')) === 4);
  const reportShot = await shot('06-report-dark');

  await evaluate('document.querySelector("#openSettings").click()');
  await waitFor('!document.querySelector("#settingsModal").hidden');
  await evaluate('document.querySelector("#themeSwitch").click()');
  await sleep(250);
  check('light theme switches on', (await evaluate('document.documentElement.dataset.theme')) === 'light');
  await evaluate('document.querySelector("[data-close=settingsModal]").click()');
  await sleep(250);
  const lightHome = await shot('07-home-light');

  await evaluate('document.querySelector("#obAdd").click()');
  await sleep(300);
  const obShot = await shot('09-dialog-obligation');
  await evaluate('document.querySelector("[data-close=obModal]").click()');
  await evaluate('document.querySelector("[data-tab=expenses]").click(); document.querySelector("#expAdd").click()');
  await sleep(300);
  const expShotDlg = await shot('10-dialog-expense');
  await evaluate('document.querySelector("[data-close=expModal]").click()');
  await evaluate('document.querySelector("[data-tab=debts]").click(); document.querySelector("#debtAdd").click()');
  await sleep(300);
  const debtShotDlg = await shot('11-dialog-debt');
  await evaluate('document.querySelector("[data-close=debtModal]").click()');
  await evaluate('document.querySelector("[data-tab=expenses]").click()');
  await sleep(300);
  const lightExp = await shot('08-expenses-light');

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  console.log(`shots: ${homeShot}, ${expShot}, ${paidShot}, ${debtShot}, ${lockShot}, ${noteShot}, ${reportShot}, ${lightHome}, ${lightExp}, ${obShot}, ${expShotDlg}, ${debtShotDlg}`);

  ws.close();
  chrome.kill('SIGKILL');
  server.close();
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error('UI test crashed:', err.message);
  process.exit(2);
});
