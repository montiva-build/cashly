// Headless smoke test run against the real packaged app on Windows.
// It drives the interface, checks the money flows, confirms the data file on
// disk, and saves screenshots from the running window.
import fs from 'node:fs';
import path from 'node:path';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runSmoke(win, outDir) {
  const checks = [];
  const add = (name, ok, detail = '') => {
    checks.push({ name, ok: !!ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  };
  const js = async (code) => {
    try {
      return await win.webContents.executeJavaScript(code, true);
    } catch (err) {
      warnings.push(`script failed: ${code.slice(0, 60)} — ${err.message}`);
      console.log(`WARN  script failed: ${code.slice(0, 60)} — ${err.message}`);
      return null;
    }
  };
  const shot = async (name) => {
    const image = await win.webContents.capturePage();
    const file = path.join(outDir, name);
    fs.writeFileSync(file, image.toPNG());
    return file;
  };

  await new Promise((resolve) => {
    if (!win.webContents.isLoading()) resolve();
    else win.webContents.once('did-finish-load', resolve);
  });
  await delay(1200);

  add('bridge exposed to the page', (await js('typeof window.cashly')) === 'object');
  add('arabic rtl document', (await js('document.documentElement.dir')) === 'rtl');
  add('day view is the first screen', (await js('!document.querySelector("#view-day").hidden')) === true);

  await js('document.querySelector("#dayAdd").click(); "ok"');
  await delay(250);
  await js(`
    document.querySelector('#itemTitle').value = 'بند اختبار';
    document.querySelector('#itemTotal').value = '500';
    document.querySelector('#itemForm').requestSubmit();
    'ok'
  `);
  await delay(400);
  add('item added through the form', await js(`[...document.querySelectorAll('#dayItems .item')].some(r => r.textContent.includes('بند اختبار'))`));
  add('day total shows 500', String(await js('document.querySelector("#dayStats .stat-value").textContent')).startsWith('500'));

  await js(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('بند اختبار')).querySelector('[data-act=pay]').click(); 'ok'`);
  await delay(300);
  await js('document.querySelector("#payAmount").value = "200"; document.querySelector("#payForm").requestSubmit(); "ok"');
  await delay(450);
  const rowText = await js(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('بند اختبار')).textContent`);
  add('payment of 200 recorded', rowText.includes('200'));
  add('remaining drops to 300', rowText.includes('300'));

  const stored = await js(`window.cashly.loadState().then((s) => JSON.stringify(s.items.filter((i) => i.title === 'بند اختبار')))`);
  add('data saved to the local file', stored.includes('"paid":200') && stored.includes('"total":500'), stored.slice(0, 120));

  await delay(300);
  const darkShot = await shot('smoke-day-dark.png');

  await js('document.querySelector("[data-view=month]").click(); "ok"');
  await delay(400);
  const monthShot = await shot('smoke-month-dark.png');
  add('month view shows the item', await js(`document.querySelectorAll('#monthlyItems .item').length + document.querySelectorAll('#dailyItems .item').length > 0`));

  await js('document.querySelector("[data-view=voices]").click(); "ok"');
  await delay(300);
  add('voices tab opens', (await js('!document.querySelector("#view-voices").hidden')) === true);

  await js('document.querySelector("[data-view=categories]").click(); "ok"');
  await delay(250);
  add('categories listed', (await js('document.querySelectorAll("#catList .item").length')) >= 5);

  await js('document.querySelector("[data-view=settings]").click(); "ok"');
  await delay(250);
  await js('document.querySelector("#themeSwitch").click(); "ok"');
  await delay(350);
  add('light theme switches', (await js('document.documentElement.dataset.theme')) === 'light');
  const lightShot = await shot('smoke-settings-light.png');

  await js('document.querySelector("[data-view=day]").click(); "ok"');
  await delay(400);
  const lightDayShot = await shot('smoke-day-light.png');

  await js(`[...document.querySelectorAll('#dayItems .item')].find(r => r.textContent.includes('بند اختبار')).querySelector('[data-act=del]').click(); 'ok'`);
  await delay(250);
  await js('document.querySelector("#confirmYes").click(); "ok"');
  await delay(400);
  add('delete removes the item', !(await js(`[...document.querySelectorAll('#dayItems .item')].some(r => r.textContent.includes('بند اختبار'))`)));

  const failed = checks.filter((c) => !c.ok);
  const report = {
    at: new Date().toISOString(),
    version: process.env.npm_package_version || null,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    checks,
    passed: checks.length - failed.length,
    total: checks.length,
    screenshots: [darkShot, monthShot, lightShot, lightDayShot].map((p) => path.basename(p)),
  };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\n${report.passed}/${report.total} smoke checks passed`);
  return failed.length === 0;
}
