import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeItem, validateItem, payItem, undoLastPayment, remaining, isPaid,
  summarize, dailyTotals, normalizeState, emptyState, addMonths, formatMoney,
  formatDateAr, monthLabel, daysInMonth, makeVoiceNote, formatDuration,
} from '../src/model.js';

const item = (over = {}) => makeItem({ title: 'إيجار', total: 1000, paid: 0, period: 'month', year: 2026, month: 12, ...over });

test('makeItem fills sane defaults and clamps paid to total', () => {
  const i = makeItem({ title: 'كهربا', total: 300, paid: 900, year: 2026, month: 12 });
  assert.equal(i.total, 300);
  assert.equal(i.paid, 300);
  assert.equal(i.period, 'month');
  assert.equal(i.day, null);
  assert.ok(i.id.startsWith('item-'));
});

test('validation rejects an empty title and a zero total', () => {
  const bad = makeItem({ title: '  ', total: 0, year: 2026, month: 12 });
  const res = validateItem(bad);
  assert.equal(res.ok, false);
  assert.ok(res.errors.title);
  assert.ok(res.errors.total);
});

test('a monthly item is dated by month and year only', () => {
  const i = item();
  assert.equal(i.month, 12);
  assert.equal(i.year, 2026);
  assert.equal(i.day, null);
});

test('a daily item keeps the day and respects short months', () => {
  const i = makeItem({ title: 'أكل', total: 50, period: 'day', year: 2026, month: 2, day: 31 });
  assert.equal(i.period, 'day');
  assert.equal(i.day, 28);
});

test('paying part of an item adds to paid and drops the remaining amount', () => {
  const i = item();
  const first = payItem(i, 400);
  assert.equal(first.ok, true);
  assert.equal(first.item.paid, 400);
  assert.equal(remaining(first.item), 600);
  assert.equal(isPaid(first.item), false);
  const second = payItem(first.item, 600);
  assert.equal(second.item.paid, 1000);
  assert.equal(remaining(second.item), 0);
  assert.equal(isPaid(second.item), true);
  assert.equal(second.item.payments.length, 2);
});

test('paying more than what is left is refused and changes nothing', () => {
  const i = item({ paid: 900 });
  const res = payItem(i, 200);
  assert.equal(res.ok, false);
  assert.equal(res.item.paid, 900);
});

test('paying zero or a negative amount is refused', () => {
  assert.equal(payItem(item(), 0).ok, false);
  assert.equal(payItem(item(), -50).ok, false);
});

test('undoing the last payment puts the remaining amount back', () => {
  const paid = payItem(item(), 250).item;
  const undone = undoLastPayment(paid);
  assert.equal(undone.ok, true);
  assert.equal(undone.item.paid, 0);
  assert.equal(remaining(undone.item), 1000);
  assert.equal(undone.item.payments.length, 0);
  assert.equal(undoLastPayment(undone.item).ok, false);
});

test('month summary adds monthly and daily items of that month only', () => {
  const items = [
    item({ total: 1000, paid: 200 }),
    makeItem({ title: 'مواصلات', total: 100, paid: 100, period: 'day', year: 2026, month: 12, day: 22 }),
    makeItem({ title: 'يناير', total: 500, paid: 0, period: 'month', year: 2027, month: 1 }),
  ];
  const s = summarize(items, { year: 2026, month: 12 });
  assert.equal(s.count, 2);
  assert.equal(s.total, 1100);
  assert.equal(s.paid, 300);
  assert.equal(s.remaining, 800);
});

test('day summary only counts that day items', () => {
  const items = [
    item({ total: 1000 }),
    makeItem({ title: 'أكل', total: 80, paid: 40, period: 'day', year: 2026, month: 12, day: 22 }),
    makeItem({ title: 'بنزين', total: 200, paid: 0, period: 'day', year: 2026, month: 12, day: 21 }),
  ];
  const day = summarize(items, { year: 2026, month: 12, day: 22 });
  assert.equal(day.count, 1);
  assert.equal(day.total, 80);
  assert.equal(day.paid, 40);
  assert.equal(day.remaining, 40);
});

test('category breakdown sums per category', () => {
  const items = [
    item({ total: 1000, categoryId: 'cat-home' }),
    item({ total: 500, categoryId: 'cat-home' }),
    item({ total: 250, categoryId: 'cat-personal' }),
  ];
  const s = summarize(items, { year: 2026, month: 12 });
  const home = s.byCategory.find((c) => c.categoryId === 'cat-home');
  assert.equal(home.total, 1500);
  assert.equal(home.count, 2);
  assert.equal(s.byCategory[0].categoryId, 'cat-home');
});

test('daily totals line up with the days of the month', () => {
  const items = [makeItem({ title: 'أكل', total: 90, period: 'day', year: 2026, month: 2, day: 3 })];
  const totals = dailyTotals(items, 2026, 2);
  assert.equal(totals.length, 28);
  assert.equal(totals[2].total, 90);
});

test('money formatting keeps thousands and drops a trailing .00', () => {
  assert.equal(formatMoney(1250), '1,250');
  assert.equal(formatMoney(1250.5), '1,250.50');
  assert.equal(formatMoney(0), '0');
});

test('Arabic dates use the right weekday and month names', () => {
  assert.equal(formatDateAr(2026, 12, 22), 'الثلاثاء 22 ديسمبر 2026');
  assert.equal(monthLabel(2026, 12), 'ديسمبر 2026');
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2028, 2), 29);
});

test('moving months crosses the year correctly', () => {
  assert.deepEqual(addMonths(2026, 12, 1), { year: 2027, month: 1 });
  assert.deepEqual(addMonths(2026, 1, -1), { year: 2025, month: 12 });
  assert.deepEqual(addMonths(2026, 12, -11), { year: 2026, month: 1 });
});

test('loading a damaged file still gives a usable book', () => {
  const state = normalizeState({ items: [{ title: 'قديم', total: '250', paid: '50', categoryId: 'gone', year: 2026, month: 12 }] });
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].total, 250);
  assert.equal(state.items[0].categoryId, 'cat-other');
  assert.ok(state.categories.some((c) => c.id === 'cat-other'));
  assert.equal(normalizeState(null).items.length, 0);
  assert.equal(normalizeState({}).categories.length, emptyState().categories.length);
});

test('a duplicate category id is kept once', () => {
  const state = normalizeState({
    categories: [{ id: 'a', name: 'واحد' }, { id: 'a', name: 'مكرر' }],
    items: [],
  });
  assert.equal(state.categories.filter((c) => c.id === 'a').length, 1);
});

test('voice notes carry a title, a file and a duration', () => {
  const note = makeVoiceNote({ title: ' فكرة ', file: 'note-1.webm', durationMs: 5000 });
  assert.equal(note.title, 'فكرة');
  assert.equal(note.file, 'note-1.webm');
  assert.equal(formatDuration(5000), '0:05');
  assert.equal(formatDuration(125000), '2:05');
  assert.equal(makeVoiceNote({}).title, 'تسجيل جديد');
});
