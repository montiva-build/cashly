// Cashly — data model and calculations. Pure, no I/O, so it can be tested alone.
//
// Three kinds of record, the way his app has them:
//   obligations — a monthly commitment (ايجار، فاتورة نت) with a total and a paid part
//   expenses    — a dated movement: مصروف or دخل, in a category, مسدد or متبقي
//   debts       — an amount taken from his savings, with a paid part and a remaining part

export const MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export const CATEGORIES = [
  { id: 'home', name: 'البيت', icon: 'home' },
  { id: 'personal', name: 'شخصي', icon: 'wallet' },
  { id: 'income', name: 'دخل', icon: 'income' },
];

export const SUBCATEGORIES = ['فواتير', 'مواصلات', 'أكل', 'تاني'];

let seq = 0;
export function uid(prefix = 'id') {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}${seq.toString(36)}`;
}

export function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

export function todayParts(d = new Date()) {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const map = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '٫': '.' };
    const cleaned = v.replace(/[٠-٩۰-۹٫]/g, (c) => map[c] || c).replace(/[,\s]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

export function emptyState() {
  return {
    version: 2,
    currency: 'EGP',
    obligations: [],
    expenses: [],
    debts: [],
    notes: [],
    settings: { theme: 'dark', lastTab: 'home' },
    updatedAt: new Date().toISOString(),
  };
}

function clampMonth(m) {
  return Math.min(12, Math.max(1, Number(m) || todayParts().month));
}

export function makeObligation(input = {}) {
  const today = todayParts();
  const year = Number(input.year) || today.year;
  const month = clampMonth(input.month || today.month);
  const amount = round2(Math.max(0, num(input.amount)));
  const paid = Math.min(amount, round2(Math.max(0, num(input.paid))));
  const now = new Date().toISOString();
  return {
    id: input.id || uid('ob'),
    title: String(input.title || '').trim(),
    amount,
    paid,
    period: 'monthly',
    year,
    month,
    note: String(input.note || '').trim(),
    payments: Array.isArray(input.payments) ? input.payments.slice() : [],
    createdAt: input.createdAt || now,
    updatedAt: now,
  };
}

export function makeExpense(input = {}) {
  const today = todayParts();
  const year = Number(input.year) || today.year;
  const month = clampMonth(input.month || today.month);
  const day = Math.min(daysInMonth(year, month), Math.max(1, Number(input.day) || today.day));
  const category = CATEGORIES.some((c) => c.id === input.category) ? input.category : 'personal';
  const now = new Date().toISOString();
  return {
    id: input.id || uid('ex'),
    title: String(input.title || '').trim(),
    amount: round2(Math.max(0, num(input.amount))),
    category,
    sub: String(input.sub || '').trim(),
    status: input.status === 'paid' ? 'paid' : 'due',
    year,
    month,
    day,
    note: String(input.note || '').trim(),
    createdAt: input.createdAt || now,
    updatedAt: now,
  };
}

export function makeDebt(input = {}) {
  const today = todayParts();
  const year = Number(input.year) || today.year;
  const month = clampMonth(input.month || today.month);
  const amount = round2(Math.max(0, num(input.amount)));
  const paid = Math.min(amount, round2(Math.max(0, num(input.paid))));
  const now = new Date().toISOString();
  return {
    id: input.id || uid('debt'),
    title: String(input.title || '').trim(),
    amount,
    paid,
    year,
    month,
    note: String(input.note || '').trim(),
    createdAt: input.createdAt || now,
    updatedAt: now,
  };
}

export function makeNote(input = {}) {
  return {
    id: input.id || uid('note'),
    title: String(input.title || 'ملاحظة').trim() || 'ملاحظة',
    file: String(input.file || ''),
    durationMs: Math.max(0, Number(input.durationMs) || 0),
    createdAt: input.createdAt || new Date().toISOString(),
  };
}

export function remaining(record) {
  return round2(Math.max(0, num(record.amount) - num(record.paid)));
}

export function isSettled(record) {
  return remaining(record) <= 0.0001;
}

export function validateObligation(record) {
  const errors = {};
  if (!record.title || !record.title.trim()) errors.title = 'اكتب اسم الالتزام';
  if (!(num(record.amount) > 0)) errors.amount = 'المبلغ لازم يكون أكبر من صفر';
  if (num(record.paid) > num(record.amount)) errors.paid = 'المدفوع أكبر من الإجمالي';
  return { ok: Object.keys(errors).length === 0, errors };
}

export function validateExpense(record) {
  const errors = {};
  if (!record.title || !record.title.trim()) errors.title = 'اكتب اسم الحركة';
  if (!(num(record.amount) > 0)) errors.amount = 'المبلغ لازم يكون أكبر من صفر';
  return { ok: Object.keys(errors).length === 0, errors };
}

export function validateDebt(record) {
  const errors = {};
  if (!record.title || !record.title.trim()) errors.title = 'اكتب المبلغ ده ليه أو لمين';
  if (!(num(record.amount) > 0)) errors.amount = 'المبلغ لازم يكون أكبر من صفر';
  if (num(record.paid) > num(record.amount)) errors.paid = 'المدفوع أكبر من الإجمالي';
  return { ok: Object.keys(errors).length === 0, errors };
}

export function payRecord(record, amount, at = new Date().toISOString()) {
  const value = round2(num(amount));
  if (!(value > 0)) return { ok: false, error: 'اكتب مبلغ صحيح', record };
  if (value > remaining(record) + 0.0001) return { ok: false, error: 'المبلغ أكبر من المتبقي', record };
  const paid = round2(num(record.paid) + value);
  return {
    ok: true,
    record: {
      ...record,
      paid,
      payments: [...(record.payments || []), { id: uid('pay'), amount: value, at }],
      updatedAt: new Date().toISOString(),
    },
  };
}

export function undoLastPayment(record) {
  const payments = [...(record.payments || [])];
  if (!payments.length) {
    if (num(record.paid) > 0) {
      return { ok: true, record: { ...record, paid: 0, payments: [], updatedAt: new Date().toISOString() } };
    }
    return { ok: false, error: 'مفيش دفعات', record };
  }
  const last = payments.pop();
  const paid = round2(Math.max(0, num(record.paid) - num(last.amount)));
  return { ok: true, record: { ...record, paid, payments, updatedAt: new Date().toISOString() } };
}

export function toggleExpensePaid(expense) {
  return { ...expense, status: expense.status === 'paid' ? 'due' : 'paid', updatedAt: new Date().toISOString() };
}

export function inMonth(record, year, month) {
  return Number(record.year) === Number(year) && Number(record.month) === Number(month);
}

export function onDay(record, year, month, day) {
  return inMonth(record, year, month) && Number(record.day) === Number(day);
}

export function categoryName(id) {
  const cat = CATEGORIES.find((c) => c.id === id);
  return cat ? cat.name : 'شخصي';
}

export function monthSummary(state, year, month) {
  const obligations = (state.obligations || []).filter((o) => inMonth(o, year, month));
  const expenses = (state.expenses || []).filter((e) => inMonth(e, year, month));

  const obTotal = round2(obligations.reduce((sum, o) => sum + num(o.amount), 0));
  const obPaid = round2(obligations.reduce((sum, o) => sum + num(o.paid), 0));
  const obRemaining = round2(Math.max(0, obTotal - obPaid));
  const obPending = obligations.filter((o) => !isSettled(o));
  const obSettled = obligations.filter((o) => isSettled(o));

  const spending = expenses.filter((e) => e.category !== 'income');
  const income = expenses.filter((e) => e.category === 'income');
  const spendingTotal = round2(spending.reduce((sum, e) => sum + num(e.amount), 0));
  const spendingPaid = round2(spending.filter((e) => e.status === 'paid').reduce((sum, e) => sum + num(e.amount), 0));
  const spendingDue = round2(spendingTotal - spendingPaid);
  const incomeTotal = round2(income.reduce((sum, e) => sum + num(e.amount), 0));

  const byCategory = CATEGORIES.filter((c) => c.id !== 'income').map((cat) => {
    const rows = spending.filter((e) => e.category === cat.id);
    return {
      id: cat.id,
      name: cat.name,
      total: round2(rows.reduce((sum, e) => sum + num(e.amount), 0)),
      count: rows.length,
    };
  }).filter((c) => c.count > 0);

  const settledExpenses = spending.filter((e) => e.status === 'paid');
  const paidTotal = round2(
    obSettled.reduce((sum, o) => sum + num(o.paid), 0)
    + settledExpenses.reduce((sum, e) => sum + num(e.amount), 0),
  );

  return {
    obligations: {
      list: obligations,
      pending: obPending,
      settled: obSettled,
      total: obTotal,
      paid: obPaid,
      remaining: obRemaining,
      count: obligations.length,
      pendingCount: obPending.length,
      settledCount: obSettled.length,
      percentPaid: obTotal > 0 ? Math.min(100, Math.round((obPaid / obTotal) * 100)) : 0,
    },
    expenses: {
      list: expenses,
      spending,
      income,
      total: spendingTotal,
      paid: spendingPaid,
      due: spendingDue,
      incomeTotal,
      count: expenses.length,
      byCategory,
    },
    paid: {
      total: paidTotal,
      obligations: obSettled,
      expenses: settledExpenses,
      itemsCount: obSettled.length + settledExpenses.length,
      obligationsCount: obSettled.length,
      expensesCount: settledExpenses.length,
    },
  };
}

export function daySummary(state, year, month, day) {
  const movements = (state.expenses || []).filter((e) => onDay(e, year, month, day));
  const spending = movements.filter((e) => e.category !== 'income');
  const income = movements.filter((e) => e.category === 'income');
  const perCategory = { home: 0, personal: 0, income: 0 };
  for (const e of movements) {
    perCategory[e.category] = round2((perCategory[e.category] || 0) + num(e.amount));
  }
  return {
    list: movements.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    total: round2(spending.reduce((sum, e) => sum + num(e.amount), 0)),
    income: round2(income.reduce((sum, e) => sum + num(e.amount), 0)),
    perCategory,
    count: movements.length,
  };
}

export function debtsSummary(state) {
  const debts = state.debts || [];
  const total = round2(debts.reduce((sum, d) => sum + num(d.amount), 0));
  const paid = round2(debts.reduce((sum, d) => sum + num(d.paid), 0));
  return {
    list: debts.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    total,
    paid,
    remaining: round2(Math.max(0, total - paid)),
    count: debts.length,
  };
}

export function formatMoney(value) {
  const n = round2(value);
  const hasFraction = Math.abs(n % 1) > 0.0001;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(n);
}

export function formatDateAr(year, month, day) {
  const d = new Date(year, month - 1, day);
  return `${WEEKDAYS_AR[d.getDay()]} ${day} ${MONTHS_AR[month - 1]} ${year}`;
}

export function monthLabel(year, month) {
  return `${MONTHS_AR[month - 1]} ${year}`;
}

export function addMonths(year, month, delta) {
  const idx = (year * 12 + (month - 1)) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.round(Number(ms) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function normalizeState(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== 'object') return base;

  const legacyObligations = [];
  const legacyExpenses = [];
  if (Array.isArray(raw.items) && !Array.isArray(raw.obligations) && !Array.isArray(raw.expenses)) {
    for (const item of raw.items) {
      if (!item || typeof item !== 'object') continue;
      if (item.period === 'day') {
        legacyExpenses.push(makeExpense({
          title: item.title,
          amount: item.total,
          category: 'personal',
          status: num(item.paid) >= num(item.total) ? 'paid' : 'due',
          year: item.year,
          month: item.month,
          day: item.day,
          note: item.note,
          createdAt: item.createdAt,
        }));
      } else {
        legacyObligations.push(makeObligation({
          title: item.title,
          amount: item.total,
          paid: item.paid,
          year: item.year,
          month: item.month,
          note: item.note,
          createdAt: item.createdAt,
        }));
      }
    }
  }

  const obligations = (Array.isArray(raw.obligations) ? raw.obligations : legacyObligations)
    .filter((o) => o && typeof o === 'object')
    .map((o) => makeObligation(o));

  const expenses = (Array.isArray(raw.expenses) ? raw.expenses : legacyExpenses)
    .filter((e) => e && typeof e === 'object')
    .map((e) => makeExpense(e));

  const debts = (Array.isArray(raw.debts) ? raw.debts : [])
    .filter((d) => d && typeof d === 'object')
    .map((d) => makeDebt(d));

  const notes = (Array.isArray(raw.notes) ? raw.notes : Array.isArray(raw.voiceNotes) ? raw.voiceNotes : [])
    .filter((n) => n && typeof n === 'object' && n.file)
    .map((n) => makeNote(n));

  return {
    version: 2,
    currency: raw.currency && raw.currency !== 'EGP' ? String(raw.currency) : 'EGP',
    obligations,
    expenses,
    debts,
    notes,
    settings: {
      theme: raw.settings && raw.settings.theme === 'light' ? 'light' : 'dark',
      lastTab: raw.settings && typeof raw.settings.lastTab === 'string' ? raw.settings.lastTab : 'home',
    },
    updatedAt: new Date().toISOString(),
  };
}
