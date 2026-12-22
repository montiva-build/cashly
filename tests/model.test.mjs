import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeObligation, makeExpense, makeDebt, makeNote, validateObligation, validateExpense,
  payRecord, undoLastPayment, toggleExpensePaid, remaining, isSettled,
  monthSummary, daySummary, debtsSummary, normalizeState, emptyState, addMonths,
  formatMoney, formatDateAr, monthLabel, daysInMonth, formatDuration, num,
} from '../src/model.js';

const Y = 2026;
const M = 12;

function book() {
  const state = emptyState();
  // his own December screen: 6 obligations, 5,560 total, 1,400 paid, 4,160 left
  state.obligations = [
    makeObligation({ title: 'مصروف البيت', amount: 1000, paid: 1000, year: Y, month: M }),
    makeObligation({ title: 'فاتورة نت', amount: 400, paid: 400, year: Y, month: M }),
    makeObligation({ title: 'فاتورة كهرباء', amount: 750, year: Y, month: M }),
    makeObligation({ title: 'فاتورة مياة', amount: 460, year: Y, month: M }),
    makeObligation({ title: 'غاز', amount: 200, year: Y, month: M }),
    makeObligation({ title: 'صبحي', amount: 2750, year: Y, month: M }),
  ];
  // his expenses: 1,000 paid home bill, 525 due personal (100 + 125 + 300)
  state.expenses = [
    makeExpense({ title: 'مصروف البيت', amount: 1000, category: 'home', sub: 'فواتير', status: 'paid', year: Y, month: M, day: 19 }),
    makeExpense({ title: 'مواصلات', amount: 100, category: 'personal', sub: 'مواصلات', status: 'due', year: Y, month: M, day: 19 }),
    makeExpense({ title: 'سجاري', amount: 125, category: 'personal', sub: 'تاني', status: 'due', year: Y, month: M, day: 19 }),
    makeExpense({ title: 'دين بسمة', amount: 300, category: 'personal', sub: 'تاني', status: 'due', year: Y, month: M, day: 19 }),
  ];
  return state;
}

test('an obligation keeps its month and starts unpaid', () => {
  const ob = makeObligation({ title: 'ايجار', amount: 3000, year: Y, month: M });
  assert.equal(ob.month, M);
  assert.equal(ob.year, Y);
  assert.equal(ob.paid, 0);
  assert.equal(remaining(ob), 3000);
  assert.equal(isSettled(ob), false);
});

test('paid is never more than the amount', () => {
  const ob = makeObligation({ title: 'ايجار', amount: 3000, paid: 5000, year: Y, month: M });
  assert.equal(ob.paid, 3000);
  assert.equal(isSettled(ob), true);
});

test('validation refuses an empty title and a zero amount', () => {
  const res = validateObligation(makeObligation({ title: '  ', amount: 0, year: Y, month: M }));
  assert.equal(res.ok, false);
  assert.ok(res.errors.title);
  assert.ok(res.errors.amount);
  assert.equal(validateExpense(makeExpense({ title: 'أكل', amount: 50, year: Y, month: M })).ok, true);
});

test('paying part of an obligation lowers the remaining amount', () => {
  const ob = makeObligation({ title: 'كهرباء', amount: 750, year: Y, month: M });
  const first = payRecord(ob, 250);
  assert.equal(first.ok, true);
  assert.equal(first.record.paid, 250);
  assert.equal(remaining(first.record), 500);
  const rest = payRecord(first.record, 500);
  assert.equal(isSettled(rest.record), true);
  assert.equal(rest.record.payments.length, 2);
});

test('paying more than what is left is refused', () => {
  const ob = makeObligation({ title: 'كهرباء', amount: 750, paid: 700, year: Y, month: M });
  assert.equal(payRecord(ob, 100).ok, false);
});

test('undoing a payment puts the amount back', () => {
  const paid = payRecord(makeObligation({ title: 'كهرباء', amount: 750, year: Y, month: M }), 300).record;
  const back = undoLastPayment(paid);
  assert.equal(back.ok, true);
  assert.equal(back.record.paid, 0);
  assert.equal(remaining(back.record), 750);
});

test('an expense flips between مسدد and متبقي', () => {
  const ex = makeExpense({ title: 'نت', amount: 300, category: 'home', year: Y, month: M, day: 5 });
  assert.equal(ex.status, 'due');
  assert.equal(toggleExpensePaid(ex).status, 'paid');
  assert.equal(toggleExpensePaid(toggleExpensePaid(ex)).status, 'due');
});

test('the month numbers match his December screen', () => {
  const s = monthSummary(book(), Y, M);
  assert.equal(s.obligations.total, 5560);
  assert.equal(s.obligations.paid, 1400);
  assert.equal(s.obligations.remaining, 4160);
  assert.equal(s.obligations.count, 6);
  assert.equal(s.obligations.percentPaid, 25);
  assert.equal(s.obligations.pendingCount, 4);
  assert.equal(s.obligations.settledCount, 2);
  assert.equal(s.expenses.total, 1525);
  assert.equal(s.expenses.paid, 1000);
  assert.equal(s.expenses.due, 525);
  assert.equal(s.expenses.incomeTotal, 0);
  assert.equal(s.expenses.count, 4);
  assert.deepEqual(s.expenses.byCategory.map((c) => [c.name, c.total]), [['البيت', 1000], ['شخصي', 525]]);
  assert.equal(s.paid.total, 2400);
  assert.equal(s.paid.itemsCount, 3);
  assert.equal(s.paid.obligationsCount, 2);
  assert.equal(s.paid.expensesCount, 1);
});

test('the paid tab counts paid obligations and paid expenses only', () => {
  const state = book();
  state.expenses.push(makeExpense({ title: 'أكل', amount: 80, category: 'personal', status: 'paid', year: Y, month: M, day: 2 }));
  const s = monthSummary(state, Y, M);
  assert.equal(s.paid.total, 2480);
  assert.equal(s.paid.itemsCount, 4);
});

test('income is counted apart and never as spending', () => {
  const state = book();
  state.expenses.push(makeExpense({ title: 'شغل فريلانس', amount: 3000, category: 'income', status: 'paid', year: Y, month: M, day: 20 }));
  const s = monthSummary(state, Y, M);
  assert.equal(s.expenses.total, 1525);
  assert.equal(s.expenses.incomeTotal, 3000);
  assert.equal(s.expenses.count, 5);
});

test('another month sees none of December', () => {
  const s = monthSummary(book(), 2027, 1);
  assert.equal(s.obligations.count, 0);
  assert.equal(s.expenses.count, 0);
  assert.equal(s.paid.total, 0);
});

test('the day view totals each category for that day', () => {
  const state = book();
  state.expenses.push(makeExpense({ title: 'قهوة', amount: 40, category: 'personal', status: 'due', year: Y, month: M, day: 22 }));
  state.expenses.push(makeExpense({ title: 'دخل يوم', amount: 500, category: 'income', status: 'paid', year: Y, month: M, day: 22 }));
  const day = daySummary(state, Y, M, 22);
  assert.equal(day.count, 2);
  assert.equal(day.total, 40);
  assert.equal(day.income, 500);
  assert.deepEqual(day.perCategory, { home: 0, personal: 40, income: 500 });
  assert.equal(daySummary(state, Y, M, 19).count, 4);
});

test('debts carry a total, a paid part and a remaining part', () => {
  const state = emptyState();
  state.debts = [
    makeDebt({ title: 'سلفة من المدخر', amount: 2000, paid: 500, year: Y, month: M }),
    makeDebt({ title: 'مبلغ تاني', amount: 300, year: Y, month: M }),
  ];
  const d = debtsSummary(state);
  assert.equal(d.total, 2300);
  assert.equal(d.paid, 500);
  assert.equal(d.remaining, 1800);
  assert.equal(d.count, 2);
});

test('money formatting keeps thousands and drops a trailing .00', () => {
  assert.equal(formatMoney(1250), '1,250');
  assert.equal(formatMoney(1250.5), '1,250.50');
  assert.equal(formatMoney(0), '0');
});

test('arabic dates and months are right', () => {
  assert.equal(formatDateAr(Y, M, 19), 'السبت 19 ديسمبر 2026');
  assert.equal(monthLabel(Y, M), 'ديسمبر 2026');
  assert.equal(daysInMonth(Y, 2), 28);
  assert.equal(addMonths(Y, 12, 1).year, 2027);
  assert.equal(addMonths(Y, 1, -1).month, 12);
});

test('arabic digits typed into an amount are read as numbers', () => {
  assert.equal(num('١٢٥٠'), 1250);
  assert.equal(num('1,250'), 1250);
  assert.equal(num('٤٠٠٫٥'), 400.5);
});

test('a damaged file still opens', () => {
  const state = normalizeState({ obligations: [{ title: 'قديم', amount: '250', year: Y, month: M }] });
  assert.equal(state.obligations.length, 1);
  assert.equal(state.obligations[0].amount, 250);
  assert.equal(normalizeState(null).obligations.length, 0);
});

test('a file from the first build is carried over', () => {
  const state = normalizeState({
    items: [
      { title: 'ايجار', total: 3000, paid: 1000, period: 'month', year: Y, month: M },
      { title: 'أكل', total: 90, paid: 90, period: 'day', year: Y, month: M, day: 3 },
    ],
    voiceNotes: [{ title: 'فكرة', file: 'note-1.webm', durationMs: 4000 }],
  });
  assert.equal(state.obligations.length, 1);
  assert.equal(state.obligations[0].paid, 1000);
  assert.equal(state.expenses.length, 1);
  assert.equal(state.expenses[0].status, 'paid');
  assert.equal(state.notes.length, 1);
});

test('a note carries a title, a file and a duration', () => {
  const note = makeNote({ title: ' فكرة ', file: 'n.webm', durationMs: 65000 });
  assert.equal(note.title, 'فكرة');
  assert.equal(formatDuration(65000), '1:05');
  assert.equal(makeNote({}).title, 'ملاحظة');
});
