// Smoke test run against the real packaged app on Windows: it drives the
// interface, checks the money flows, confirms the data file on disk, and saves
// screenshots from the running window.
import fs from 'node:fs';
import path from 'node:path';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const log = (line) => {
  if (typeof global.__smokeLog === 'function') global.__smokeLog(line);
  else console.log(line);
};

export async function runSmoke(win, outDir) {
  const checks = [];
  const warnings = [];
  const shots = [];
  const add = (name, ok, detail = '') => {
    checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 200) });
    log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${String(detail).slice(0, 120)}` : ''}`);
  };
  const js = async (code) => {
    log('STEP ' + code.replace(/\s+/g, ' ').slice(0, 50));
    try {
      return await win.webContents.executeJavaScript(code, true);
    } catch (err) {
      warnings.push(`script failed: ${code.slice(0, 60)} — ${err.message}`);
      log(`WARN  script failed: ${code.slice(0, 60)} — ${err.message}`);
      return null;
    }
  };
  const shot = async (name) => {
    try {
      // A window that is not in the foreground gets its paints throttled, so the
      // surface handed back by capturePage can be several steps old. Bring the
      // window forward, force a repaint, throw the first (stale) grab away, and
      // keep the second one.
      try { win.show(); win.focus(); win.moveTop(); } catch { /* ignore */ }
      try { win.webContents.invalidate(); } catch { /* ignore */ }
      await delay(500);
      try { await win.webContents.capturePage(); } catch { /* ignore */ }
      try { win.webContents.invalidate(); } catch { /* ignore */ }
      await delay(600);
      const image = await win.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, name), image.toPNG());
      shots.push(name);
      return name;
    } catch (err) {
      warnings.push(`${name}: ${err.message}`);
      log(`WARN  could not capture ${name}: ${err.message}`);
      return null;
    }
  };

  try {
    await new Promise((resolve) => {
      if (!win.webContents.isLoading()) resolve();
      else win.webContents.once('did-finish-load', resolve);
    });
    await delay(1200);

    log('DOM ' + String(await js('JSON.stringify({ title: document.title, ids: [...document.querySelectorAll("[id]")].map((e) => e.id).slice(0, 30), len: document.body ? document.body.innerHTML.length : -1 })')));

    add('bridge exposed to the page', (await js('typeof window.cashly')) === 'object');
    add('arabic rtl document', (await js('document.documentElement.dir')) === 'rtl');
    add('the app shell is on screen', await js('!!document.querySelector("#lock") && !!document.querySelector("#view-home")'));

    const lockShown = await js('!document.querySelector("#lock").hidden');
    add('the lock shows on first run', lockShown === true);
    if (lockShown) {
      await js(`
        document.querySelector('#lockUser').value = 'وليد';
        document.querySelector('#lockPass').value = '123456';
        document.querySelector('#lockPass2').value = '123456';
        document.querySelector('#lockSubmit').click();
        'ok'
      `);
      await delay(1000);
      add('setup hands over a recovery code', await js('!!document.querySelector("#recoveryCode") && document.querySelector("#recoveryCode").textContent.length > 10'));
      await shot('smoke-lock-recovery.png');
      await js('document.querySelector("#recoveryDone").click(); "ok"');
      await delay(700);
    }
    add('the app opens after the lock', await js('!document.querySelector("#view-home").hidden'));

    add('home starts empty', String(await js('document.querySelector("#homeHero .hero-value")?.textContent || ""')).startsWith('0'));

    await js('document.querySelector("#obAdd").click(); "ok"');
    await delay(450);
    await js(`
      document.querySelector('#obName').value = 'بند اختبار';
      document.querySelector('#obAmount').value = '500';
      document.querySelector('#obForm').requestSubmit();
      'ok'
    `);
    await delay(550);
    add('an obligation is added', await js(`[...document.querySelectorAll('#homeObList .ob-card')].some((c) => c.textContent.includes('بند اختبار'))`));
    add('the remaining total shows 500', String(await js('document.querySelector("#homeHero .hero-value")?.textContent || ""')).startsWith('500'));

    await js(`[...document.querySelectorAll('#homeObList .ob-card')].find((c) => c.textContent.includes('بند اختبار')).querySelector('[data-act=pay]').click(); "ok"`);
    await delay(450);
    await js('document.querySelector("#payAmount").value = "200"; document.querySelector("#payForm").requestSubmit(); "ok"');
    await delay(550);
    add('a payment of 200 lowers the remaining to 300', String(await js('document.querySelector("#homeHero .hero-value")?.textContent || ""')).startsWith('300'));

    const stored = await js(`window.cashly.loadState().then((s) => JSON.stringify(s.obligations.filter((o) => o.title === 'بند اختبار')))`);
    add('the data is written to the local file', String(stored).includes('"paid":200') && String(stored).includes('"amount":500'), stored);

    await shot('smoke-home-dark.png');

    await js('document.querySelector("[data-tab=expenses]").click(); "ok"');
    await delay(450);
    add('the expenses tab opens', await js('!document.querySelector("#view-expenses").hidden'));

    await js('document.querySelector("[data-tab=debts]").click(); "ok"');
    await delay(350);
    add('the debts tab opens with its empty state', String(await js('document.querySelector("#debtsList")?.textContent || ""')).includes('مفيش ديون من مدخر'));

    await js('document.querySelector("[data-tab=notes]").click(); "ok"');
    await delay(350);
    add('the notes tab opens', await js('!document.querySelector("#view-notes").hidden'));
    await shot('smoke-notes-dark.png');

    await js('document.querySelector("#menuBtn").click(); "ok"');
    await delay(250);
    add('the three-dot menu opens', await js('!document.querySelector("#menu").hidden'));
    await js('document.querySelector("[data-menu=report]").click(); "ok"');
    await delay(450);
    add('the report screen opens', await js('!document.querySelector("#view-report").hidden'));
    await shot('smoke-report-dark.png');

    await js('document.querySelector("#openSettings").click(); "ok"');
    await delay(300);
    await js('document.querySelector("#themeSwitch").click(); "ok"');
    await delay(400);
    add('the light theme switches', (await js('document.documentElement.dataset.theme')) === 'light');
    await js('document.querySelector("[data-close=settingsModal]").click(); "ok"');
    await delay(300);
    await js('document.querySelector("[data-tab=home]").click(); "ok"');
    await delay(500);
    await shot('smoke-home-light.png');

    await js(`[...document.querySelectorAll('#homeObList .ob-card')].find((c) => c.textContent.includes('بند اختبار')).querySelector('[data-act=del]').click(); "ok"`);
    await delay(350);
    await js('document.querySelector("#confirmYes").click(); "ok"');
    await delay(500);
    add('delete removes the obligation', !(await js(`[...document.querySelectorAll('#homeObList .ob-card')].some((c) => c.textContent.includes('بند اختبار'))`)));
  } catch (err) {
    warnings.push(`the run stopped early: ${err.message}`);
    log(`WARN  the run stopped early: ${err.message}`);
  }

  const failed = checks.filter((c) => !c.ok);
  const report = {
    at: new Date().toISOString(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    checks,
    warnings,
    screenshots: shots,
    passed: checks.length - failed.length,
    total: checks.length,
  };
  try {
    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  } catch (err) {
    log(`WARN  could not write the report: ${err.message}`);
  }
  log(`${report.passed}/${report.total} smoke checks passed`);
  return failed.length === 0;
}
