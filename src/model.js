// Cashly — data model and calculations. Pure, no I/O, so it can be tested on its own.

export const MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export const WEEKDAYS_AR = [
  'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت',
];

export const DEFAULT_CATEGORIES = [
  { id: 'cat-obligations', name: 'التزامات', color: '#E0A83C' },
  { id: 'cat-personal', name: 'مصاريف شخصية', color: '#4D9BFF' },
  { id: 'cat-home', name: 'البيت', color: '#35C6C9' },
  { id: 'cat-transport', name: 'مواصلات', color: '#B47CE0' },
  { id: 'cat-other', name: 'أخرى', color: '#8A99AB' },
];

let seq = 0;
export function uid(prefix = 'id') {
  seq += 1;
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${t}-${r}${seq.toString(36)}`;
}

export function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

export function todayParts(d = new Date()) {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

export function isValidPeriod(p) {
  return p === 'month' || p === 'day';
}

function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[٫,\s]/g, '.').replace(/[^\d.\-]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

export function round2(n) {
  return Math.round((num(n) + Number.EPSILON) * 100) / 100;
}

export function emptyState() {
  return {
    version: 1,
    currency: 'EGP',
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    items: [],
    voiceNotes: [],
    settings: { theme: 'dark', lastView: 'day' },
    updatedAt: new Date().toISOString(),
  };
}

export function makeItem(input = {}) {
  const period = isValidPeriod(input.period) ? input.period : 'month';
  const year = Number(input.year) || todayParts().year;
  const month = Math.min(12, Math.max(1, Number(input.month) || todayParts().month));
  const maxDay = daysInMonth(year, month);
  const day = period === 'day'
    ? Math.min(maxDay, Math.max(1, Number(input.day) || todayParts().day))
    : null;
  const total = round2(Math.max(0, num(input.total)));
  const paid = Math.min(total, round2(Math.max(0, num(input.paid))));
  const now = new Date().toISOString();
  return {
    id: input.id || uid('item'),
    title: String(input.title || '').trim(),
    total,
    paid,
    period,
    year,
    month,
    day,
    categoryId: input.categoryId || 'cat-other',
    note: String(input.note || '').trim(),
    payments: Array.isArray(input.payments) ? input.payments.slice() : [],
    createdAt: input.createdAt || now,
    updatedAt: now,
  };
}

export function validateItem(item) {
  const errors = {};
  if (!item.title || !item.title.trim()) errors.title = 'اكتب اسم البند';
  if (!(num(item.total) > 0)) errors.total = 'المبلغ لازم يكون أكبر من صفر';
  if (num(item.paid) < 0) errors.paid = 'المدفوع مش ممكن يكون أقل من صفر';
  if (num(item.paid) > num(item.total)) errors.paid = 'المدفوع أكبر من الإجمالي';
  return { ok: Object.keys(errors).length === 0, errors };
}

export function remaining(item) {
  return round2(Math.max(0, num(item.total) - num(item.paid)));
}

export function isPaid(item) {
  return remaining(item) <= 0.0001;
}

// Paying adds to the paid amount; the remaining amount drops by the same value.
export function payItem(item, amount, at = new Date().toISOString()) {
  const value = round2(num(amount));
  if (!(value > 0)) return { ok: false, error: 'اكتب مبلغ صحيح', item };
  const left = remaining(item);
  if (value > left + 0.0001) return { ok: false, error: 'المبلغ أكبر من المتبقي', item };
  const paid = round2(num(item.paid) + value);
  const next = {
    ...item,
    paid,
    payments: [...(item.payments || []), { id: uid('pay'), amount: value, at }],
    updatedAt: new Date().toISOString(),
  };
  return { ok: true, item: next };
}

// Undo the last payment: the remaining amount goes back up by that value.
export function undoLastPayment(item) {
  const payments = [...(item.payments || [])];
  if (!payments.length) return { ok: false, error: 'مفيش دفعات', item };
  const last = payments.pop();
  const paid = round2(Math.max(0, num(item.paid) - num(last.amount)));
  return {
    ok: true,
    item: { ...item, paid, payments, updatedAt: new Date().toISOString() },
  };
}

export function matchesMonth(item, year, month) {
  return Number(item.year) === Number(year) && Number(item.month) === Number(month);
}

export function matchesDay(item, year, month, day) {
  return item.period === 'day'
    && Number(item.year) === Number(year)
    && Number(item.month) === Number(month)
    && Number(item.day) === Number(day);
}

export function summarize(items, { year, month, day = null, period = null } = {}) {
  const list = (items || []).filter((item) => {
    if (!matchesMonth(item, year, month)) return false;
    if (day != null) return matchesDay(item, year, month, day);
    if (period) return item.period === period;
    return true;
  });
  const byCategory = new Map();
  let total = 0;
  let paid = 0;
  for (const item of list) {
    total += num(item.total);
    paid += num(item.paid);
    const key = item.categoryId || 'cat-other';
    const row = byCategory.get(key) || { categoryId: key, total: 0, paid: 0, count: 0 };
    row.total += num(item.total);
    row.paid += num(item.paid);
    row.count += 1;
    byCategory.set(key, row);
  }
  const categories = [...byCategory.values()]
    .map((row) => ({
      ...row,
      total: round2(row.total),
      paid: round2(row.paid),
      remaining: round2(Math.max(0, row.total - row.paid)),
    }))
    .sort((a, b) => b.total - a.total);
  return {
    count: list.length,
    total: round2(total),
    paid: round2(paid),
    remaining: round2(Math.max(0, total - paid)),
    byCategory: categories,
    items: list,
  };
}

// Per-day totals for the month strip: only daily items carry a day.
export function dailyTotals(items, year, month) {
  const days = daysInMonth(year, month);
  const out = Array.from({ length: days }, (_, i) => ({ day: i + 1, total: 0, paid: 0 }));
  for (const item of items || []) {
    if (item.period !== 'day') continue;
    if (!matchesMonth(item, year, month)) continue;
    const idx = Number(item.day) - 1;
    if (idx < 0 || idx >= days) continue;
    out[idx].total = round2(out[idx].total + num(item.total));
    out[idx].paid = round2(out[idx].paid + num(item.paid));
  }
  return out;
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

export function normalizeState(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== 'object') return base;
  const categories = Array.isArray(raw.categories) && raw.categories.length
    ? raw.categories
      .filter((c) => c && typeof c === 'object' && String(c.name || '').trim())
      .map((c) => ({
        id: String(c.id || uid('cat')),
        name: String(c.name).trim(),
        color: /^#[0-9a-fA-F]{3,8}$/.test(String(c.color || '')) ? c.color : '#8A99AB',
      }))
    : base.categories;
  const seen = new Set();
  const uniqueCategories = categories.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
  const categoryIds = new Set(uniqueCategories.map((c) => c.id));
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .filter((i) => i && typeof i === 'object')
    .map((i) => {
      const item = makeItem(i);
      if (!categoryIds.has(item.categoryId)) item.categoryId = 'cat-other';
      if (!categoryIds.has('cat-other')) {
        uniqueCategories.push({ id: 'cat-other', name: 'أخرى', color: '#8A99AB' });
        categoryIds.add('cat-other');
      }
      return item;
    });
  const voiceNotes = (Array.isArray(raw.voiceNotes) ? raw.voiceNotes : [])
    .filter((v) => v && typeof v === 'object' && v.file)
    .map((v) => ({
      id: String(v.id || uid('voice')),
      title: String(v.title || 'تسجيل').trim(),
      file: String(v.file),
      durationMs: Number(v.durationMs) || 0,
      createdAt: v.createdAt || new Date().toISOString(),
    }));
  return {
    version: 1,
    currency: raw.currency === 'EGP' || !raw.currency ? 'EGP' : String(raw.currency),
    categories: uniqueCategories,
    items,
    voiceNotes,
    settings: {
      theme: raw.settings && raw.settings.theme === 'light' ? 'light' : 'dark',
      lastView: raw.settings && typeof raw.settings.lastView === 'string' ? raw.settings.lastView : 'day',
    },
    updatedAt: new Date().toISOString(),
  };
}

export function makeVoiceNote(input = {}) {
  return {
    id: input.id || uid('voice'),
    title: String(input.title || 'تسجيل جديد').trim() || 'تسجيل جديد',
    file: String(input.file || ''),
    durationMs: Math.max(0, Number(input.durationMs) || 0),
    createdAt: input.createdAt || new Date().toISOString(),
  };
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.round(Number(ms) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
