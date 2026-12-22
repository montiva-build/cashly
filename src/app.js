import {
  MONTHS_AR, CATEGORIES, SUBCATEGORIES, todayParts, daysInMonth, makeObligation, makeExpense,
  makeDebt, makeNote, validateObligation, validateExpense, validateDebt, payRecord, undoLastPayment,
  toggleExpensePaid, remaining, isSettled, monthSummary, daySummary, debtsSummary, normalizeState,
  emptyState, formatMoney, formatDateAr, monthLabel, addMonths, formatDuration, categoryName, num,
} from './model.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const CUR = 'ج.م';
const TABS = ['home', 'report', 'daily', 'expenses', 'paid', 'debts', 'notes'];

let state = emptyState();
let tab = 'home';
let cursor = todayParts();
let homeSeg = 'pending';
let appInfo = { version: '', dataPath: '' };
let editing = { ob: null, exp: null, debt: null };
let expDraft = { category: 'home', status: 'due', sub: '' };
let paying = { kind: null, id: null };
let confirmAction = null;
let renamingNote = null;
let missingNotes = new Set();
let locked = true;
let lockMode = 'login';
let pendingRecovery = null;

/* ---------------- helpers ---------------- */

function money(v) { return formatMoney(v); }
function moneyTxt(v) { return `${formatMoney(v)} ${CUR}`; }

function toast(msg, err = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', err);
  el.hidden = false;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.hidden = true; }, 2600);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function parseAmount(raw) { return num(raw); }

function openModal(id) {
  document.getElementById(id).hidden = false;
  const f = document.getElementById(id).querySelector('input, select');
  if (f) setTimeout(() => f.focus(), 40);
}
function closeModal(id) { document.getElementById(id).hidden = true; }

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const out = await window.cashly.saveState(state);
      if (out) state = out;
    } catch { toast('مش قادر أحفظ البيانات', true); }
  }, 100);
}

/* ---------------- icons ---------------- */

const ICONS = {
  home: '<svg viewBox="0 0 24 24"><path d="M4 11.2 12 4l8 7.2V19a1.6 1.6 0 0 1-1.6 1.6h-3.6v-5.2h-5.6v5.2H5.6A1.6 1.6 0 0 1 4 19z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  wallet: '<svg viewBox="0 0 24 24"><rect x="3.5" y="6" width="17" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 10h17M16 14.5h1.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  income: '<svg viewBox="0 0 24 24"><path d="M12 4v13M7 12.5 12 17.5l5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  receipt: '<svg viewBox="0 0 24 24"><path d="M6 4h12v16l-3-2-3 2-3-2-3 2z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 9h6M9 12.5h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  car: '<svg viewBox="0 0 24 24"><path d="M4 16v-3l2-5h12l2 5v3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="7.5" cy="16.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="16.5" cy="16.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18" cy="12" r="1.6" fill="currentColor"/></svg>',
};

/* ---------------- rendering ---------------- */

function render() {
  document.documentElement.dataset.theme = state.settings.theme === 'light' ? 'light' : 'dark';
  $$('.nav-item[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  TABS.forEach((t) => { $(`#view-${t}`).hidden = t !== tab; });
  if (tab === 'home') renderHome();
  if (tab === 'daily') renderDaily();
  if (tab === 'expenses') renderExpenses();
  if (tab === 'paid') renderPaid();
  if (tab === 'debts') renderDebts();
  if (tab === 'notes') renderNotes();
  if (tab === 'report') renderReport();
  $('#menuVersion').textContent = appInfo.version ? `Cashly ${appInfo.version}` : 'Cashly';
}

function go(next) {
  tab = next;
  state.settings.lastTab = next;
  save();
  render();
}

function heroCard({ label, value, note, cols, percent }) {
  const ring = percent == null ? '' : `
    <div class="ring">
      <svg width="96" height="96" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r="40" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="9"/>
        <circle cx="48" cy="48" r="40" fill="none" stroke="var(--gold)" stroke-width="9" stroke-linecap="round"
          stroke-dasharray="${(2 * Math.PI * 40).toFixed(1)}" stroke-dashoffset="${(2 * Math.PI * 40 * (1 - percent / 100)).toFixed(1)}"/>
      </svg>
      <div class="ring-center"><div class="ring-percent">${percent}%</div><div class="ring-label">تم السداد</div></div>
    </div>`;
  return `<div class="hero">
    <div class="hero-top">
      <div>
        <div class="hero-label">${label}</div>
        <div class="hero-value">${money(value)}<span class="cur">${CUR}</span></div>
        ${note ? `<div class="hero-note">${note}</div>` : ''}
      </div>
      ${ring}
    </div>
    ${cols ? `<div class="hero-cols">${cols.map((c) => `
      <div class="hero-col"><div class="hero-col-label">${c.label}</div>
      <div class="hero-col-value ${c.tone || ''}">${c.value}</div></div>`).join('')}</div>` : ''}
  </div>`;
}

function renderHome() {
  const s = monthSummary(state, cursor.year, cursor.month);
  $('#homeMonth').textContent = monthLabel(cursor.year, cursor.month);
  $('#homeHero').innerHTML = heroCard({
    label: 'إجمالي الالتزامات المتبقية',
    value: s.obligations.remaining,
    note: `${s.obligations.pendingCount} التزامات مستحقة من ${money(s.obligations.total)} ${CUR}`,
    percent: s.obligations.percentPaid,
    cols: [{ label: 'إجمالي المسدد', value: `${money(s.obligations.paid)} ${CUR}`, tone: 'green' }],
  });
  $('#homeObSub').textContent = `${s.obligations.pendingCount} التزامات متبقية`;
  $('#segPending').textContent = String(s.obligations.pendingCount);
  $('#segSettled').textContent = String(s.obligations.settledCount);
  $$('#homeSeg .seg').forEach((b) => b.classList.toggle('active', b.dataset.seg === homeSeg));
  const list = homeSeg === 'pending' ? s.obligations.pending : s.obligations.settled;
  $('#homeObList').innerHTML = list.length
    ? list.map((o) => obligationCard(o, homeSeg === 'settled')).join('')
    : emptyBlock('مفيش التزامات هنا', homeSeg === 'pending' ? 'أضف إيجار أو فاتورة أو أي التزام شهري.' : 'أي التزام تدفعه كله هيظهر هنا.');
  bindObligationCards($('#homeObList'));

  $('#homeExpSub').textContent = `${monthLabel(cursor.year, cursor.month)} · ${money(s.expenses.total)} ${CUR}`;
  $('#homeCatCards').innerHTML = s.expenses.byCategory.length
    ? s.expenses.byCategory.map(catCard).join('')
    : emptyBlock('مفيش مصاريف الشهر ده', 'أي مصروف بتسجله بيظهر هنا.');
}

function catCard(cat) {
  return `<div class="cat-card">
    <div class="icon-sq">${ICONS[cat.id] || ICONS.wallet}</div>
    <div class="cat-card-name">مصروف ${esc(cat.name)}</div>
    <div class="cat-card-value">${money(cat.total)} <span style="font-size:12px;color:var(--muted)">${CUR}</span></div>
  </div>`;
}

function obligationCard(o, settled) {
  const left = remaining(o);
  return `<div class="ob-card" data-ob="${o.id}">
    <div class="ob-top">
      <span class="pill ${settled ? 'done' : ''}">${settled ? 'مسدد' : 'مستحق'}</span>
      <span class="icon-sq">${ICONS.receipt}</span>
    </div>
    <div class="ob-title">${esc(o.title)}</div>
    <div class="ob-meta">التزام · كل شهر${settled ? ' · متسدد' : ''}</div>
    <div class="ob-amount">${money(settled ? o.amount : left)}<span class="cur">${CUR}</span></div>
    <div class="ob-actions">
      ${settled
    ? '<button class="act gold" data-act="undo">رجّع</button>'
    : '<button class="act gold" data-act="pay">ادفع</button>'}
      <button class="act" data-act="edit">تعديل</button>
      <button class="act del" data-act="del">حذف</button>
    </div>
  </div>`;
}

function bindObligationCards(root) {
  $$('.ob-card', root).forEach((card) => {
    const id = card.dataset.ob;
    const record = state.obligations.find((o) => o.id === id);
    if (!record) return;
    card.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'pay') openPay('obligation', record);
      if (btn.dataset.act === 'undo') undoObligation(record);
      if (btn.dataset.act === 'edit') openObligationDialog(record);
      if (btn.dataset.act === 'del') askDelete('obligation', record);
    });
  });
}

function movementRow(ex, opts = {}) {
  const isIncome = ex.category === 'income';
  const cat = categoryName(ex.category);
  const metaParts = [ex.sub, isIncome ? 'دخل' : cat, ex.status === 'paid' ? 'مسدد' : 'متبقي'].filter(Boolean);
  const icon = isIncome ? ICONS.income : (ex.category === 'home' ? ICONS.home : ICONS.wallet);
  const amountClass = isIncome ? 'pos' : 'neg';
  const amountText = `${isIncome ? '+' : '-'}${money(ex.amount)}`;
  return `<div class="move" data-ex="${ex.id}">
    <span class="icon-sq">${icon}</span>
    <div class="move-main">
      <div class="move-title">${esc(ex.title)}</div>
      <div class="move-meta">${esc(metaParts.join(' · '))}</div>
    </div>
    <div class="move-amount ${amountClass}">${amountText} <span style="font-size:11px;color:var(--muted)">${CUR}</span></div>
    <div class="move-actions">
      ${isIncome ? '' : `<button class="act ${ex.status === 'paid' ? 'green' : 'gold'}" data-act="toggle">${ex.status === 'paid' ? 'مدفوع ✓' : 'ادفع'}</button>`}
      <button class="act" data-act="edit">تعديل</button>
      <button class="act del" data-act="del">حذف</button>
    </div>
  </div>`;
}

function bindMovements(root) {
  $$('.move', root).forEach((row) => {
    const ex = state.expenses.find((e) => e.id === row.dataset.ex);
    if (!ex) return;
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'toggle') {
        const idx = state.expenses.findIndex((x) => x.id === ex.id);
        state.expenses[idx] = toggleExpensePaid(ex);
        save();
        render();
        toast(state.expenses[idx].status === 'paid' ? 'اتسجلت مدفوعة' : 'رجعت متبقية');
      }
      if (btn.dataset.act === 'edit') openExpenseDialog(ex);
      if (btn.dataset.act === 'del') askDelete('expense', ex);
    });
  });
}

function emptyBlock(title, sub) {
  return `<div class="empty"><strong>${title}</strong>${sub}</div>`;
}

function renderDaily() {
  const s = daySummary(state, cursor.year, cursor.month, cursor.day);
  $('#dailyDate').textContent = formatDateAr(cursor.year, cursor.month, cursor.day);
  $('#dailyHero').innerHTML = heroCard({
    label: 'صرفت في اليوم ده',
    value: s.total,
    cols: [
      { label: 'شخصي', value: money(s.perCategory.personal), tone: 'gold' },
      { label: 'البيت', value: money(s.perCategory.home) },
      { label: 'دخل', value: money(s.perCategory.income), tone: 'green' },
    ],
  });
  $('#dailySub').textContent = s.count ? `${s.count} حركة` : 'مفيش حركات';
  $('#dailyList').innerHTML = s.list.length
    ? s.list.map((e) => movementRow(e)).join('')
    : emptyBlock('مفيش حركات في اليوم ده', 'أي مصروف أو دخل بتسجله بيظهر هنا على طول.');
  bindMovements($('#dailyList'));
}

function renderExpenses() {
  const s = monthSummary(state, cursor.year, cursor.month);
  $('#expMonth').textContent = monthLabel(cursor.year, cursor.month);
  $('#expHero').innerHTML = heroCard({
    label: 'إجمالي مصاريف الشهر',
    value: s.expenses.total,
    cols: [
      { label: 'مسدد', value: money(s.expenses.paid), tone: 'green' },
      { label: 'متبقي', value: money(s.expenses.due), tone: 'gold' },
      { label: 'دخل', value: money(s.expenses.incomeTotal) },
    ],
  });
  $('#expCatCards').innerHTML = s.expenses.byCategory.length
    ? s.expenses.byCategory.map(catCard).join('')
    : '';
  $('#expSub').textContent = `${s.expenses.count} حركة في الشهر`;
  const list = s.expenses.list.slice().sort((a, b) => (b.month - a.month) || (b.day - a.day) || String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!list.length) {
    $('#expList').innerHTML = emptyBlock('مفيش حركات الشهر ده', 'اضغط «+ مصروف» وسجّل أول حركة.');
  } else {
    const groups = new Map();
    for (const e of list) {
      const key = `${e.year}-${e.month}-${e.day}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    $('#expList').innerHTML = [...groups.values()].map((rows) => {
      const head = rows[0];
      const total = rows.filter((r) => r.category !== 'income').reduce((sum, r) => sum + r.amount, 0);
      return `<div class="day-group">
          <span class="day-group-title">${formatDateAr(head.year, head.month, head.day)}</span>
          <span class="day-group-total">${money(total)} ${CUR}</span>
        </div>
        ${rows.map((e) => movementRow(e)).join('')}`;
    }).join('');
  }
  bindMovements($('#expList'));
}

function renderPaid() {
  const s = monthSummary(state, cursor.year, cursor.month);
  $('#paidMonth').textContent = monthLabel(cursor.year, cursor.month);
  $('#paidHero').innerHTML = heroCard({
    label: 'إجمالي المسدد',
    value: s.paid.total,
    cols: [
      { label: 'عدد البنود', value: String(s.paid.itemsCount) },
      { label: 'الالتزامات', value: String(s.paid.obligationsCount) },
      { label: 'مصاريف', value: String(s.paid.expensesCount), tone: 'gold' },
    ],
  });
  $('#paidObSub').textContent = s.paid.obligationsCount ? `${s.paid.obligationsCount} التزام` : 'مفيش';
  $('#paidObList').innerHTML = s.paid.obligations.length
    ? s.paid.obligations.map((o) => movementLike(o)).join('')
    : emptyBlock('مفيش التزامات مسددة', 'أي التزام تدفعه كله هيظهر هنا.');
  $$('#paidObList .move').forEach((row) => {
    const o = state.obligations.find((x) => x.id === row.dataset.ob);
    if (!o) return;
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'undo') undoObligation(o);
      if (btn.dataset.act === 'edit') openObligationDialog(o);
      if (btn.dataset.act === 'del') askDelete('obligation', o);
    });
  });

  $('#paidExpSub').textContent = s.paid.expensesCount ? `${s.paid.expensesCount} مصروف` : 'مفيش';
  $('#paidExpList').innerHTML = s.paid.expenses.length
    ? s.paid.expenses.map((e) => movementRow(e)).join('')
    : emptyBlock('مفيش مصاريف مسددة', 'أي مصروف تعلّمه مدفوع هيظهر هنا.');
  bindMovements($('#paidExpList'));
}

function movementLike(o) {
  return `<div class="move" data-ob="${o.id}">
    <span class="icon-sq">${ICONS.receipt}</span>
    <div class="move-main">
      <div class="move-title">${esc(o.title)}</div>
      <div class="move-meta">التزام · كل شهر · مسدد</div>
    </div>
    <div class="move-amount">${money(o.amount)} <span style="font-size:11px;color:var(--muted)">${CUR}</span></div>
    <div class="move-actions">
      <button class="act gold" data-act="undo">رجّع</button>
      <button class="act" data-act="edit">تعديل</button>
      <button class="act del" data-act="del">حذف</button>
    </div>
  </div>`;
}

function renderDebts() {
  const d = debtsSummary(state);
  $('#debtsMonth').textContent = monthLabel(cursor.year, cursor.month);
  $('#debtsHero').innerHTML = heroCard({
    label: 'إجمالي الديون',
    value: d.total,
    cols: [
      { label: 'اتسدد', value: money(d.paid), tone: 'green' },
      { label: 'الباقي', value: money(d.remaining), tone: 'gold' },
    ],
  });
  $('#debtsSub').textContent = d.count ? `${d.count} مبلغ` : 'مفيش مبالغ الشهر ده';
  $('#debtsList').innerHTML = d.list.length
    ? d.list.map((debt) => `<div class="move" data-debt="${debt.id}">
        <span class="icon-sq">${ICONS.wallet}</span>
        <div class="move-main">
          <div class="move-title">${esc(debt.title)}</div>
          <div class="move-meta">${monthLabel(debt.year, debt.month)} · ${isSettled(debt) ? 'اتسدد' : `فاضل ${money(remaining(debt))} ${CUR}`}</div>
        </div>
        <div class="move-amount">${money(debt.amount)} <span style="font-size:11px;color:var(--muted)">${CUR}</span></div>
        <div class="move-actions">
          <button class="act gold" data-act="pay" ${isSettled(debt) ? 'disabled' : ''}>سدّد</button>
          <button class="act" data-act="edit">تعديل</button>
          <button class="act del" data-act="del">حذف</button>
        </div>
      </div>`).join('')
    : `<div class="empty">
        <div class="icon-sq" style="margin:0 auto 10px;width:44px;height:44px;color:var(--gold);background:var(--gold-soft);border-color:var(--gold-line)">${ICONS.wallet}</div>
        <strong>مفيش ديون من مدخر</strong>
        سجل أي مبلغ سحبته من مدخراتك علشان ترجعه في وقته.
        <div style="margin-top:12px"><button class="primary-btn" id="debtEmptyAdd">+ إضافة مبلغ</button></div>
      </div>`;
  $$('#debtsList .move').forEach((row) => {
    const debt = state.debts.find((d2) => d2.id === row.dataset.debt);
    if (!debt) return;
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'pay') openPay('debt', debt);
      if (btn.dataset.act === 'edit') openDebtDialog(debt);
      if (btn.dataset.act === 'del') askDelete('debt', debt);
    });
  });
  const emptyAdd = $('#debtEmptyAdd');
  if (emptyAdd) emptyAdd.addEventListener('click', () => openDebtDialog());
}

/* ---------------- dialogs: obligations ---------------- */

function fillMonthYear(monthSel, yearSel, year, month) {
  const now = todayParts().year;
  $(yearSel).innerHTML = Array.from({ length: 8 }, (_, i) => now - 2 + i)
    .map((y) => `<option value="${y}">${y}</option>`).join('');
  $(monthSel).innerHTML = MONTHS_AR.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  $(yearSel).value = String(year);
  $(monthSel).value = String(month);
}

function openObligationDialog(record = null) {
  editing.ob = record ? record.id : null;
  $('#obTitle').textContent = record ? 'تعديل التزام' : 'التزام جديد';
  $('#obName').value = record ? record.title : '';
  $('#obAmount').value = record ? String(record.amount) : '';
  $('#obPaid').value = record ? String(record.paid) : '';
  $('#obNote').value = record ? record.note : '';
  fillMonthYear('#obMonth', '#obYear', record ? record.year : cursor.year, record ? record.month : cursor.month);
  $$('#obForm .field-error').forEach((e) => { e.textContent = ''; });
  openModal('obModal');
}

function submitObligation(e) {
  e.preventDefault();
  const existing = editing.ob ? state.obligations.find((o) => o.id === editing.ob) : null;
  const record = makeObligation({
    id: editing.ob || undefined,
    title: $('#obName').value,
    amount: parseAmount($('#obAmount').value),
    paid: parseAmount($('#obPaid').value),
    year: Number($('#obYear').value),
    month: Number($('#obMonth').value),
    note: $('#obNote').value,
    createdAt: existing ? existing.createdAt : undefined,
    payments: existing ? existing.payments : [],
  });
  const res = validateObligation(record);
  $$('#obForm .field-error').forEach((el) => { el.textContent = res.errors[el.dataset.error] || ''; });
  if (!res.ok) return;
  if (editing.ob) {
    const idx = state.obligations.findIndex((o) => o.id === editing.ob);
    state.obligations[idx] = record;
    toast('تم تعديل الالتزام');
  } else {
    state.obligations.push(record);
    cursor = { year: record.year, month: record.month, day: cursor.day };
    toast('تمت إضافة الالتزام');
  }
  save();
  closeModal('obModal');
  render();
}

function undoObligation(record) {
  const res = undoLastPayment(record);
  if (!res.ok) return;
  const idx = state.obligations.findIndex((o) => o.id === record.id);
  state.obligations[idx] = res.record;
  save();
  render();
  toast('رجعت الالتزام مستحق تاني');
}

/* ---------------- dialogs: expenses ---------------- */

function setExpCategory(cat) {
  expDraft.category = cat;
  $$('#expCategory .seg').forEach((b) => b.classList.toggle('active', b.dataset.cat === cat));
}
function setExpStatus(status) {
  expDraft.status = status;
  $$('#expStatus .seg').forEach((b) => b.classList.toggle('active', b.dataset.status === status));
}
function renderSubChips() {
  const list = ['', ...SUBCATEGORIES];
  $('#expSubs').innerHTML = list.map((s) => `<button type="button" class="chip-btn ${expDraft.sub === s ? 'active' : ''}" data-sub="${esc(s)}">${s || 'بدون'}</button>`).join('');
  $$('#expSubs .chip-btn').forEach((b) => b.addEventListener('click', () => {
    expDraft.sub = b.dataset.sub;
    renderSubChips();
  }));
}

function openExpenseDialog(record = null, preset = {}) {
  editing.exp = record ? record.id : null;
  $('#expTitle').textContent = record ? 'تعديل حركة' : 'حركة جديدة';
  $('#expName').value = record ? record.title : (preset.title || '');
  $('#expAmount').value = record ? String(record.amount) : (preset.amount ? String(preset.amount) : '');
  setExpCategory(record ? record.category : 'home');
  setExpStatus(record ? record.status : 'due');
  expDraft.sub = record ? record.sub : '';
  renderSubChips();
  const now = todayParts().year;
  $('#expYear').innerHTML = Array.from({ length: 8 }, (_, i) => now - 2 + i).map((y) => `<option value="${y}">${y}</option>`).join('');
  $('#expMonthSel').innerHTML = MONTHS_AR.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  const y = record ? record.year : cursor.year;
  const m = record ? record.month : cursor.month;
  $('#expYear').value = String(y);
  $('#expMonthSel').value = String(m);
  const maxDay = daysInMonth(y, m);
  $('#expDay').innerHTML = Array.from({ length: maxDay }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  $('#expDay').value = String(record ? record.day : (cursor.day || todayParts().day));
  $$('#expForm .field-error').forEach((el) => { el.textContent = ''; });
  openModal('expModal');
}

function submitExpense(e) {
  e.preventDefault();
  const existing = editing.exp ? state.expenses.find((x) => x.id === editing.exp) : null;
  const record = makeExpense({
    id: editing.exp || undefined,
    title: $('#expName').value,
    amount: parseAmount($('#expAmount').value),
    category: expDraft.category,
    sub: expDraft.sub,
    status: expDraft.status,
    year: Number($('#expYear').value),
    month: Number($('#expMonthSel').value),
    day: Number($('#expDay').value),
    createdAt: existing ? existing.createdAt : undefined,
  });
  const res = validateExpense(record);
  $$('#expForm .field-error').forEach((el) => { el.textContent = res.errors[el.dataset.error] || ''; });
  if (!res.ok) return;
  if (editing.exp) {
    const idx = state.expenses.findIndex((x) => x.id === editing.exp);
    state.expenses[idx] = record;
    toast('تم تعديل الحركة');
  } else {
    state.expenses.push(record);
    cursor = { year: record.year, month: record.month, day: record.day };
    toast('تمت إضافة الحركة');
  }
  save();
  closeModal('expModal');
  render();
}

/* ---------------- dialogs: debts ---------------- */

function openDebtDialog(record = null) {
  editing.debt = record ? record.id : null;
  $('#debtTitle').textContent = record ? 'تعديل المبلغ' : 'مبلغ من المدخر';
  $('#debtName').value = record ? record.title : '';
  $('#debtAmount').value = record ? String(record.amount) : '';
  $('#debtPaid').value = record ? String(record.paid) : '';
  $$('#debtForm .field-error').forEach((el) => { el.textContent = ''; });
  openModal('debtModal');
}

function submitDebt(e) {
  e.preventDefault();
  const existing = editing.debt ? state.debts.find((d) => d.id === editing.debt) : null;
  const record = makeDebt({
    id: editing.debt || undefined,
    title: $('#debtName').value,
    amount: parseAmount($('#debtAmount').value),
    paid: parseAmount($('#debtPaid').value),
    year: existing ? existing.year : cursor.year,
    month: existing ? existing.month : cursor.month,
    createdAt: existing ? existing.createdAt : undefined,
  });
  const res = validateDebt(record);
  $$('#debtForm .field-error').forEach((el) => { el.textContent = res.errors[el.dataset.error] || ''; });
  if (!res.ok) return;
  if (editing.debt) {
    const idx = state.debts.findIndex((d) => d.id === editing.debt);
    state.debts[idx] = record;
    toast('تم تعديل المبلغ');
  } else {
    state.debts.push(record);
    toast('تمت إضافة المبلغ');
  }
  save();
  closeModal('debtModal');
  render();
}

/* ---------------- pay + delete ---------------- */

function openPay(kind, record) {
  paying = { kind, id: record.id };
  const left = remaining(record);
  $('#payTitle').textContent = kind === 'debt' ? 'سداد من المدخر' : 'دفع';
  $('#paySummary').innerHTML = `
    <div class="ps-row"><span>${esc(record.title)}</span><b>${money(record.amount)}</b></div>
    <div class="ps-row"><span>المدفوع</span><b>${money(record.paid)}</b></div>
    <div class="ps-row"><span>المتبقي</span><b>${money(left)}</b></div>`;
  $('#payAmount').value = left ? String(left) : '';
  $('#payForm .field-error').textContent = '';
  openModal('payModal');
  setTimeout(() => $('#payAmount').select(), 40);
}

function submitPay(e) {
  e.preventDefault();
  const list = paying.kind === 'debt' ? state.debts : state.obligations;
  const record = list.find((r) => r.id === paying.id);
  if (!record) return;
  const amount = parseAmount($('#payAmount').value);
  const res = payRecord(record, amount);
  if (!res.ok) {
    $('#payForm .field-error').textContent = res.error;
    return;
  }
  const idx = list.findIndex((r) => r.id === record.id);
  list[idx] = res.record;
  save();
  closeModal('payModal');
  render();
  toast(isSettled(res.record) ? 'خلص خلاص' : `تم دفع ${moneyTxt(amount)}`);
}

function askDelete(kind, record) {
  const label = kind === 'obligation' ? 'التزام' : kind === 'debt' ? 'مبلغ' : 'حركة';
  confirmAction = () => {
    if (kind === 'obligation') state.obligations = state.obligations.filter((o) => o.id !== record.id);
    if (kind === 'expense') state.expenses = state.expenses.filter((x) => x.id !== record.id);
    if (kind === 'debt') state.debts = state.debts.filter((d) => d.id !== record.id);
    save();
    render();
    toast(`تم حذف ال${label}`);
  };
  $('#confirmTitle').textContent = `حذف ${label}`;
  $('#confirmText').textContent = `هتحذف «${record.title}». الخطوة دي مش بترجع.`;
  openModal('confirmModal');
}

/* ---------------- notes ---------------- */

let recorder = null;
let recChunks = [];
let recStart = 0;
let recTimer = null;
let audio = null;
let playingId = null;

function noteUrl(file) { return `cashly-voice://local/${encodeURIComponent(file)}`; }

function renderNotes() {
  const list = state.notes.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  $('#notesSub').textContent = list.length ? `${list.length} ملاحظة` : 'لسه مفيش ملاحظات';
  if (!list.length) {
    $('#notesList').innerHTML = emptyBlock('مفيش ملاحظات لسه', 'اضغط الزرار الذهبي وسجّل أول ملاحظة صوتية، وهتلاقيها هنا.');
    return;
  }
  $('#notesList').innerHTML = list.map((n) => {
    const missing = missingNotes.has(n.file);
    const d = new Date(n.createdAt);
    const date = `${d.getDate()} ${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}`;
    return `<div class="move" data-note="${n.id}">
      <button class="voice-play" data-act="play" ${missing ? 'disabled' : ''}>${playingId === n.id ? '❚❚' : '▶'}</button>
      <div class="move-main">
        <div class="move-title">${esc(n.title)}</div>
        <div class="move-meta">${date} · ${formatDuration(n.durationMs)}${missing ? ' · الملف مش موجود' : ''}</div>
      </div>
      <div class="move-actions">
        <button class="act" data-act="rename">اسم</button>
        <button class="act del" data-act="del">حذف</button>
      </div>
    </div>`;
  }).join('');
  $$('#notesList .move').forEach((row) => {
    const note = state.notes.find((n) => n.id === row.dataset.note);
    if (!note) return;
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'play') playNote(note);
      if (btn.dataset.act === 'rename') { renamingNote = note.id; $('#noteName').value = note.title; openModal('noteModal'); }
      if (btn.dataset.act === 'del') {
        confirmAction = async () => {
          await window.cashly.deleteVoice(note.file);
          state.notes = state.notes.filter((n) => n.id !== note.id);
          save();
          renderNotes();
          toast('تم حذف الملاحظة');
        };
        $('#confirmTitle').textContent = 'حذف ملاحظة';
        $('#confirmText').textContent = `هتحذف «${note.title}» نهائي.`;
        openModal('confirmModal');
      }
    });
  });
}

function playNote(note) {
  if (audio && playingId === note.id) {
    if (audio.paused) { audio.play(); } else { audio.pause(); playingId = null; renderNotes(); return; }
    playingId = note.id;
    renderNotes();
    return;
  }
  if (audio) audio.pause();
  audio = new Audio(noteUrl(note.file));
  playingId = note.id;
  renderNotes();
  audio.addEventListener('ended', () => { playingId = null; renderNotes(); });
  audio.play().catch(() => toast('مش قادر أشغل الملاحظة', true));
}

async function toggleRecording() {
  if (recorder) return stopRecording(true);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recChunks = [];
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    recorder.addEventListener('dataavailable', (e) => { if (e.data.size) recChunks.push(e.data); });
    recorder.start(200);
    recStart = Date.now();
    $('#recTitle').textContent = 'جاري التسجيل…';
    $('#recSub').textContent = '0:00';
    $('#recActions').hidden = false;
    $('#recToggle').classList.add('recording');
    recTimer = setInterval(() => { $('#recSub').textContent = formatDuration(Date.now() - recStart); }, 200);
  } catch {
    toast('مفيش ميكروفون متاح. استورد ملف صوتي بدل التسجيل.', true);
  }
}

async function stopRecording(saveIt) {
  if (!recorder) return;
  const duration = Date.now() - recStart;
  const r = recorder;
  recorder = null;
  clearInterval(recTimer);
  $('#recTitle').textContent = 'اضغط وسجّل ملاحظة';
  $('#recSub').textContent = 'الصوت بيتخزن جوه التطبيق بس، مش في معرض الصور ولا أي ملفات';
  $('#recActions').hidden = true;
  $('#recToggle').classList.remove('recording');
  if (!saveIt) {
    r.stream.getTracks().forEach((t) => t.stop());
    r.stop();
    return;
  }
  const done = new Promise((res) => r.addEventListener('stop', res, { once: true }));
  r.stop();
  r.stream.getTracks().forEach((t) => t.stop());
  await done;
  const buffer = await new Blob(recChunks, { type: 'audio/webm' }).arrayBuffer();
  const out = await window.cashly.saveVoice(buffer, 'webm');
  if (!out.ok) { toast('مش قادر أحفظ التسجيل', true); return; }
  const now = new Date();
  const h = now.getHours();
  state.notes.push(makeNote({
    title: `ملاحظة ${now.getDate()} ${MONTHS_AR[now.getMonth()]} ${h % 12 === 0 ? 12 : h % 12}:${String(now.getMinutes()).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`,
    file: out.file,
    durationMs: duration,
    createdAt: now.toISOString(),
  }));
  save();
  renderNotes();
  toast('تم حفظ الملاحظة');
}

async function importNote() {
  const res = await window.cashly.importVoice();
  if (!res.ok) { if (!res.canceled) toast('مش قادر أستورد الملف', true); return; }
  const duration = await new Promise((resolve) => {
    const a = new Audio(noteUrl(res.file));
    a.addEventListener('loadedmetadata', () => resolve(Math.round((a.duration || 0) * 1000)));
    a.addEventListener('error', () => resolve(0));
  });
  state.notes.push(makeNote({ title: (res.original || 'ملف صوتي').replace(/\.[^.]+$/, ''), file: res.file, durationMs: duration }));
  save();
  renderNotes();
  toast('تم استيراد الملف');
}

/* ---------------- lock ---------------- */

function showLock(mode) {
  lockMode = mode;
  locked = true;
  $('#lock').hidden = false;
  $('#shell').style.filter = 'blur(2px)';
  renderLock();
}

function unlock() {
  locked = false;
  $('#lock').hidden = true;
  $('#shell').style.filter = '';
  render();
}

function renderLock() {
  const body = $('#lockBody');
  if (lockMode === 'setup') {
    body.innerHTML = `
      <h2>اعمل حسابك</h2>
      <p>اسم وباسورد بتختارهم انت، بيتخزنوا مشفّرين على الجهاز. مش هيتبعتوا لأي مكان.</p>
      <label class="field"><span>الاسم</span><input id="lockUser" type="text" autocomplete="username" /></label>
      <label class="field"><span>الباسورد</span><input id="lockPass" type="password" autocomplete="new-password" /></label>
      <label class="field"><span>الباسورد تاني</span><input id="lockPass2" type="password" autocomplete="new-password" /></label>
      <div class="lock-error" id="lockError"></div>
      <button class="primary-btn" id="lockSubmit">تمام، افتح البرنامج</button>`;
    $('#lockSubmit').addEventListener('click', async () => {
      const username = $('#lockUser').value.trim();
      const password = $('#lockPass').value;
      if (password !== $('#lockPass2').value) { $('#lockError').textContent = 'الباسورد مش زي بعضه'; return; }
      const res = await window.cashly.authSetup({ username, password });
      if (!res.ok) { $('#lockError').textContent = res.error; return; }
      pendingRecovery = res.recovery;
      lockMode = 'recovery';
      renderLock();
    });
    return;
  }
  if (lockMode === 'recovery') {
    body.innerHTML = `
      <h2>احفظ كود الاسترجاع</h2>
      <p>الكود ده بيظهر مرة واحدة بس. لو نسيت الباسورد هو الطريقة الوحيدة ترجع بيها، غير إنك تمسح ملف القفل من مجلد البرنامج.</p>
      <div class="recovery-code" id="recoveryCode">${esc(pendingRecovery || '')}</div>
      <button class="primary-btn" id="recoveryDone">حفظته، كمّل</button>`;
    $('#recoveryDone').addEventListener('click', () => { pendingRecovery = null; unlock(); });
    return;
  }
  if (lockMode === 'recover') {
    body.innerHTML = `
      <h2>استرجاع</h2>
      <p>اكتب كود الاسترجاع اللي شفته وقت التسجيل، واختار باسورد جديد.</p>
      <label class="field"><span>كود الاسترجاع</span><input id="recCode" type="text" dir="ltr" /></label>
      <label class="field"><span>الباسورد الجديد</span><input id="recPass" type="password" /></label>
      <div class="lock-error" id="lockError"></div>
      <button class="primary-btn" id="recSubmit">غيّر الباسورد وادخل</button>
      <div class="lock-alt"><button id="recBack">رجوع</button></div>`;
    $('#recBack').addEventListener('click', () => { lockMode = 'login'; renderLock(); });
    $('#recSubmit').addEventListener('click', async () => {
      const res = await window.cashly.authRecover({ code: $('#recCode').value, password: $('#recPass').value });
      if (!res.ok) { $('#lockError').textContent = res.error; return; }
      unlock();
    });
    return;
  }
  body.innerHTML = `
    <h2>أهلاً بيك تاني</h2>
    <p>اكتب اسمك والباسورد.</p>
    <label class="field"><span>الاسم</span><input id="loginUser" type="text" autocomplete="username" /></label>
    <label class="field"><span>الباسورد</span><input id="loginPass" type="password" autocomplete="current-password" /></label>
    <div class="lock-error" id="lockError"></div>
    <button class="primary-btn" id="loginSubmit">افتح</button>
    <div class="lock-alt">نسيت الباسورد؟ <button id="toRecover">كود الاسترجاع</button></div>`;
  $('#toRecover').addEventListener('click', () => { lockMode = 'recover'; renderLock(); });
  $('#loginSubmit').addEventListener('click', async () => {
    const res = await window.cashly.authLogin({ username: $('#loginUser').value, password: $('#loginPass').value });
    if (!res.ok) { $('#lockError').textContent = res.error; return; }
    unlock();
  });
  const pass = $('#loginPass');
  pass.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#loginSubmit').click(); });
}


/* ---------------- report ---------------- */

function reportRows(rows) {
  return rows.map(([label, value, tone]) => `<div class="rep-row"><span>${label}</span><b class="${tone || ''}">${value}</b></div>`).join('');
}

function renderReport() {
  const s = monthSummary(state, cursor.year, cursor.month);
  const d = debtsSummary(state);
  $('#reportMonth').textContent = monthLabel(cursor.year, cursor.month);
  $('#reportHero').innerHTML = heroCard({
    label: 'إجمالي المسدد في الشهر',
    value: s.paid.total,
    note: `${s.paid.itemsCount} بند اتسدد · ${money(s.expenses.incomeTotal)} ${CUR} دخل`,
    percent: s.obligations.percentPaid,
  });
  $('#reportObligations').innerHTML = reportRows([
    ['عدد الالتزامات', String(s.obligations.count)],
    ['الإجمالي', moneyTxt(s.obligations.total)],
    ['المسدد', moneyTxt(s.obligations.paid), 'green'],
    ['المتبقي', moneyTxt(s.obligations.remaining), 'gold'],
    ['التزامات لسه متبقية', String(s.obligations.pendingCount)],
  ]);
  $('#reportCategories').innerHTML = s.expenses.byCategory.length
    ? reportRows(s.expenses.byCategory.map((c) => [`مصروف ${c.name}`, moneyTxt(c.total)]).concat([
      ['إجمالي المصاريف', moneyTxt(s.expenses.total)],
      ['مسدد', moneyTxt(s.expenses.paid), 'green'],
      ['متبقي', moneyTxt(s.expenses.due), 'gold'],
      ['دخل', moneyTxt(s.expenses.incomeTotal)],
    ]))
    : reportRows([['إجمالي المصاريف', moneyTxt(0)], ['دخل', moneyTxt(0)]]);
  $('#reportPaid').innerHTML = reportRows([
    ['بنود مسددة', String(s.paid.itemsCount)],
    ['التزامات', String(s.paid.obligationsCount)],
    ['مصاريف', String(s.paid.expensesCount)],
    ['إجمالي المسدد', moneyTxt(s.paid.total), 'green'],
  ]);
  $('#reportDebts').innerHTML = reportRows([
    ['عدد المبالغ', String(d.count)],
    ['إجمالي الديون', moneyTxt(d.total)],
    ['اتسدد', moneyTxt(d.paid), 'green'],
    ['الباقي', moneyTxt(d.remaining), 'gold'],
  ]);
}

function reportHtml() {
  const s = monthSummary(state, cursor.year, cursor.month);
  const d = debtsSummary(state);
  const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>تقرير ${monthLabel(cursor.year, cursor.month)}</title>
<style>
body{font-family:'Segoe UI',Tahoma,sans-serif;background:#fff;color:#111;padding:32px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px;color:#8a6a1f}
table{border-collapse:collapse;width:100%;max-width:560px}
td{border-bottom:1px solid #e6e2d8;padding:7px 4px;font-size:14px}
td:last-child{text-align:left;font-weight:700}
.muted{color:#666;font-size:12px}
</style></head><body>
<h1>Cashly — تقرير ${monthLabel(cursor.year, cursor.month)}</h1>
<div class="muted">اتولد في ${new Date().toLocaleString('ar-EG')}</div>
<h2>الالتزامات</h2><table>
${row('عدد الالتزامات', s.obligations.count)}
${row('الإجمالي', moneyTxt(s.obligations.total))}
${row('المسدد', moneyTxt(s.obligations.paid))}
${row('المتبقي', moneyTxt(s.obligations.remaining))}
</table>
<h2>المصاريف</h2><table>
${s.expenses.byCategory.map((c) => row(`مصروف ${esc(c.name)}`, moneyTxt(c.total))).join('')}
${row('إجمالي المصاريف', moneyTxt(s.expenses.total))}
${row('مسدد', moneyTxt(s.expenses.paid))}
${row('متبقي', moneyTxt(s.expenses.due))}
${row('دخل', moneyTxt(s.expenses.incomeTotal))}
</table>
<h2>المدفوعات</h2><table>
${row('بنود مسددة', s.paid.itemsCount)}
${row('التزامات', s.paid.obligationsCount)}
${row('مصاريف', s.paid.expensesCount)}
${row('إجمالي المسدد', moneyTxt(s.paid.total))}
</table>
<h2>الديون من المدخر</h2><table>
${row('عدد المبالغ', d.count)}
${row('إجمالي الديون', moneyTxt(d.total))}
${row('اتسدد', moneyTxt(d.paid))}
${row('الباقي', moneyTxt(d.remaining))}
</table>
</body></html>`;
}

async function exportReport() {
  try {
    const res = await window.cashly.exportReport(reportHtml());
    if (res && res.ok) toast('تم حفظ التقرير');
    else if (res && !res.canceled) toast(res.error || 'مش قادر أحفظ التقرير', true);
  } catch {
    toast('مش قادر أحفظ التقرير', true);
  }
}

/* ---------------- wiring ---------------- */


function bind() {
  $('#nav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (btn) go(btn.dataset.tab);
  });
  $('#winMin').addEventListener('click', () => window.cashly.minimize());
  $('#winMax').addEventListener('click', () => window.cashly.toggleMaximize());
  $('#winClose').addEventListener('click', () => window.cashly.close());

  $('#homeChangeMonth').addEventListener('click', () => go('expenses'));
  $('#homeExpDetails').addEventListener('click', () => go('expenses'));
  $$('#homeSeg .seg').forEach((b) => b.addEventListener('click', () => { homeSeg = b.dataset.seg; renderHome(); }));
  $('#obAdd').addEventListener('click', () => openObligationDialog());
  $('#homeTheme').addEventListener('click', toggleTheme);
  $('#quickOpen').addEventListener('click', () => openExpenseDialog());
  $('#quickSave').addEventListener('click', quickSave);

  $('#dayPrev').addEventListener('click', () => shiftDay(-1));
  $('#dayNext').addEventListener('click', () => shiftDay(1));
  $('#dayToday').addEventListener('click', () => { cursor = todayParts(); render(); });
  $('#dayExpAdd').addEventListener('click', () => openExpenseDialog());

  $('#expPrev').addEventListener('click', () => shiftMonth(-1));
  $('#expNext').addEventListener('click', () => shiftMonth(1));
  $('#expThis').addEventListener('click', () => { cursor = todayParts(); render(); });
  $('#expAdd').addEventListener('click', () => openExpenseDialog());

  $('#paidPrev').addEventListener('click', () => shiftMonth(-1));
  $('#paidNext').addEventListener('click', () => shiftMonth(1));
  $('#paidThis').addEventListener('click', () => { cursor = todayParts(); render(); });

  $('#debtAdd').addEventListener('click', () => openDebtDialog());
  $('#repPrev').addEventListener('click', () => shiftMonth(-1));
  $('#repNext').addEventListener('click', () => shiftMonth(1));
  $('#repThis').addEventListener('click', () => { cursor = todayParts(); render(); });
  $('#repExport').addEventListener('click', exportReport);

  const menu = $('#menu');
  $('#menuBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    $('#menuBtn').setAttribute('aria-expanded', String(!menu.hidden));
  });
  document.addEventListener('click', () => { menu.hidden = true; });
  menu.addEventListener('click', (e) => {
    const item = e.target.closest('[data-menu]');
    if (!item) return;
    menu.hidden = true;
    const which = item.dataset.menu;
    if (which === 'report') go('report');
    if (which === 'settings') { renderSettings(); openModal('settingsModal'); }
    if (which === 'lock') showLock('login');
  });

  $('#obForm').addEventListener('submit', submitObligation);
  $('#expForm').addEventListener('submit', submitExpense);
  $('#debtForm').addEventListener('submit', submitDebt);
  $('#payForm').addEventListener('submit', submitPay);
  $('#noteForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const note = state.notes.find((n) => n.id === renamingNote);
    if (note && $('#noteName').value.trim()) note.title = $('#noteName').value.trim();
    save();
    closeModal('noteModal');
    renderNotes();
  });

  $$('#expCategory .seg').forEach((b) => b.addEventListener('click', () => setExpCategory(b.dataset.cat)));
  $$('#expStatus .seg').forEach((b) => b.addEventListener('click', () => setExpStatus(b.dataset.status)));
  $('#expMonthSel').addEventListener('change', () => {
    const y = Number($('#expYear').value);
    const m = Number($('#expMonthSel').value);
    const max = daysInMonth(y, m);
    const cur = Number($('#expDay').value) || 1;
    $('#expDay').innerHTML = Array.from({ length: max }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
    $('#expDay').value = String(Math.min(cur, max));
  });

  $('#payAll').addEventListener('click', () => {
    const list = paying.kind === 'debt' ? state.debts : state.obligations;
    const rec = list.find((r) => r.id === paying.id);
    if (rec) $('#payAmount').value = String(remaining(rec));
  });
  $('#payHalf').addEventListener('click', () => {
    const list = paying.kind === 'debt' ? state.debts : state.obligations;
    const rec = list.find((r) => r.id === paying.id);
    if (rec) $('#payAmount').value = String(Math.round((remaining(rec) / 2) * 100) / 100);
  });

  $('#recToggle').addEventListener('click', toggleRecording);
  $('#recStop').addEventListener('click', () => stopRecording(true));
  $('#recCancel').addEventListener('click', () => stopRecording(false));
  $('#noteImport').addEventListener('click', importNote);

  $('#openSettings').addEventListener('click', () => { renderSettings(); openModal('settingsModal'); });
  $('#themeSwitch').addEventListener('click', toggleTheme);
  $('#backupExport').addEventListener('click', async () => {
    const r = await window.cashly.exportBackup();
    if (r.ok) toast('تم حفظ نسخة من البيانات');
  });
  $('#backupImport').addEventListener('click', async () => {
    const r = await window.cashly.importBackup();
    if (r.ok && r.state) { state = normalizeState(r.state); render(); toast('تم استرجاع النسخة'); }
    else if (!r.canceled) toast(r.error || 'مش قادر أسترجع النسخة', true);
  });
  $('#changePass').addEventListener('click', async () => {
    const current = prompt('الباسورد الحالي');
    if (!current) return;
    const next = prompt('الباسورد الجديد (٦ حروف على الأقل)');
    if (!next) return;
    const r = await window.cashly.authChangePassword({ current, next });
    toast(r.ok ? 'تم تغيير الباسورد' : (r.error || 'مش قادر أغيّر الباسورد'), !r.ok);
  });
  $('#lockNow').addEventListener('click', () => { closeModal('settingsModal'); showLock('login'); });

  $('#confirmYes').addEventListener('click', async () => {
    const fn = confirmAction;
    confirmAction = null;
    closeModal('confirmModal');
    if (fn) await fn();
  });
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
  $$('.modal-backdrop').forEach((bg) => bg.addEventListener('mousedown', (e) => { if (e.target === bg) bg.hidden = true; }));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const open = $$('.modal-backdrop').find((m) => !m.hidden);
      if (open) open.hidden = true;
    }
    if (e.key.toLowerCase() === 'n' && (e.ctrlKey || e.metaKey) && !locked) {
      e.preventDefault();
      openExpenseDialog();
    }
  });
}

function toggleTheme() {
  state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light';
  save();
  render();
  if (!$('#settingsModal').hidden) renderSettings();
}

function renderSettings() {
  $('#themeSwitch').setAttribute('aria-checked', state.settings.theme === 'light' ? 'true' : 'false');
  $('#appVersion').textContent = appInfo.version || '—';
  $('#dataPath').textContent = appInfo.dataPath || '—';
}

function quickSave() {
  const value = parseAmount($('#quickAmount').value);
  if (!(value > 0)) { toast('اكتب المبلغ الأول', true); return; }
  openExpenseDialog(null, { amount: value });
}

function shiftDay(delta) {
  const d = new Date(cursor.year, cursor.month - 1, cursor.day);
  d.setDate(d.getDate() + delta);
  cursor = { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
  render();
}

function shiftMonth(delta) {
  const next = addMonths(cursor.year, cursor.month, delta);
  cursor = { year: next.year, month: next.month, day: 1 };
  render();
}

async function init() {
  bind();
  try { appInfo = await window.cashly.appInfo(); } catch { /* ignore */ }
  const loaded = await window.cashly.loadState();
  state = normalizeState(loaded);
  tab = TABS.includes(state.settings.lastTab) ? state.settings.lastTab : 'home';
  cursor = todayParts();
  try {
    const missing = await window.cashly.missingVoices(state.notes.map((n) => n.file));
    missingNotes = new Set(missing || []);
  } catch { /* ignore */ }
  const auth = await window.cashly.authStatus();
  if (!auth.configured) showLock('setup');
  else { showLock('login'); $('#lockUser')?.focus(); }
}

init();
