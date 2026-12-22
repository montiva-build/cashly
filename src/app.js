import {
  MONTHS_AR, daysInMonth, todayParts, makeItem, validateItem, payItem, undoLastPayment,
  remaining, isPaid, summarize, formatMoney, formatDateAr, monthLabel, addMonths,
  normalizeState, emptyState, uid, makeVoiceNote, formatDuration,
} from './model.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const CUR = 'ج.م';
const CAT_COLORS = ['#E0A83C', '#4D9BFF', '#35C6C9', '#B47CE0', '#E2604F', '#43C08A', '#F2A65A', '#8A99AB'];

let state = emptyState();
let view = 'day';
let cursor = todayParts();
let editingItemId = null;
let itemPeriod = 'month';
let payingItemId = null;
let editingCatId = null;
let catColor = CAT_COLORS[0];
let confirmAction = null;
let renamingVoiceId = null;
let appInfo = { version: '1.0.0', dataPath: '', voicePath: '' };
let missingVoiceFiles = new Set();

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const saved = await window.cashly.saveState(state);
      if (saved) state = saved;
    } catch (err) {
      toast('مش قادر أحفظ البيانات', true);
    }
  }, 120);
}

function parseAmount(raw) {
  if (raw == null) return 0;
  const map = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '٫': '.' };
  const text = String(raw).replace(/[٠-٩۰-۹٫]/g, (c) => map[c] || c).replace(/[,\s]/g, '');
  const n = Number(text);
  return Number.isFinite(n) ? n : 0;
}

function moneyText(value) {
  return `${formatMoney(value)} ${CUR}`;
}

function categoryById(id) {
  return state.categories.find((c) => c.id === id) || { id: 'cat-other', name: 'أخرى', color: '#8A99AB' };
}

function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('err', !!isError);
  el.hidden = false;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.hidden = true; }, 2600);
}

function openModal(id) {
  const el = document.getElementById(id);
  el.hidden = false;
  const first = el.querySelector('input:not([type=hidden]), select');
  if (first) setTimeout(() => first.focus(), 30);
}

function closeModal(id) {
  document.getElementById(id).hidden = true;
}

function render() {
  document.documentElement.dataset.theme = state.settings.theme === 'light' ? 'light' : 'dark';
  $$('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === view));
  $$('.view').forEach((v) => { v.hidden = v.id !== `view-${view}`; });

  const month = summarize(state.items, { year: cursor.year, month: cursor.month });
  $('#sideRemaining').textContent = formatMoney(month.remaining);
  $('#sideMonth').textContent = monthLabel(cursor.year, cursor.month);

  if (view === 'day') renderDay();
  if (view === 'month') renderMonth();
  if (view === 'voices') renderVoices();
  if (view === 'categories') renderCategories();
  if (view === 'settings') renderSettings();
}

function statCard(kind, label, value, sub) {
  return `<div class="stat ${kind}">
    <div class="stat-label">${label}</div>
    <div class="stat-value">${formatMoney(value)}<span class="cur">${CUR}</span></div>
    ${sub ? `<div class="stat-sub">${sub}</div>` : ''}
  </div>`;
}

function renderDay() {
  $('#dayLabel').textContent = formatDateAr(cursor.year, cursor.month, cursor.day);
  const s = summarize(state.items, { year: cursor.year, month: cursor.month, day: cursor.day });
  $('#dayStats').innerHTML = [
    statCard('', 'إجمالي اليوم', s.total, `${s.count} بند`),
    statCard('paid', 'المدفوع', s.paid, s.total ? `${Math.round((s.paid / s.total) * 100)}% من الإجمالي` : '—'),
    statCard('remaining', 'المتبقي', s.remaining, s.remaining === 0 && s.count ? 'كله متدفع' : 'لسه فاضل'),
  ].join('');
  $('#dayCount').textContent = String(s.count);
  const items = s.items.slice().sort((a, b) => Number(b.total) - Number(a.total));
  $('#dayItems').innerHTML = items.length
    ? items.map((i) => itemRow(i)).join('')
    : emptyBlock('مفيش بنود في اليوم ده', 'اضغط «إضافة بند» وسجّل أول مصروف أو التزام.');
  bindItemRows($('#dayItems'));
}

function renderMonth() {
  $('#monthLabel').textContent = monthLabel(cursor.year, cursor.month);
  const all = summarize(state.items, { year: cursor.year, month: cursor.month });
  const monthly = summarize(state.items, { year: cursor.year, month: cursor.month, period: 'month' });
  const daily = summarize(state.items, { year: cursor.year, month: cursor.month, period: 'day' });
  $('#monthStats').innerHTML = [
    statCard('', 'إجمالي الشهر', all.total, `${all.count} بند`),
    statCard('paid', 'المدفوع', all.paid, all.total ? `${Math.round((all.paid / all.total) * 100)}% من الإجمالي` : '—'),
    statCard('remaining', 'المتبقي', all.remaining, all.remaining === 0 && all.count ? 'كله متدفع' : 'لسه فاضل'),
  ].join('');

  $('#monthlyCount').textContent = String(monthly.count);
  $('#monthlyItems').innerHTML = monthly.count
    ? monthly.items.slice().sort((a, b) => Number(b.total) - Number(a.total)).map((i) => itemRow(i)).join('')
    : emptyBlock('مفيش التزامات الشهر ده', 'أضف الإيجار أو الأقساط أو أي بند شهري.');
  bindItemRows($('#monthlyItems'));

  const dailySorted = daily.items.slice().sort((a, b) => (a.day - b.day) || (Number(b.total) - Number(a.total)));
  $('#dailyCount').textContent = String(daily.count);
  $('#dailyItems').innerHTML = dailySorted.length
    ? dailySorted.map((item) => itemRow(item, true)).join('')
    : emptyBlock('مفيش مصاريف يومية في الشهر ده', 'أي بند يومي هيتجمع هنا لوحده.');
  bindItemRows($('#dailyItems'));

  const max = Math.max(1, ...all.byCategory.map((c) => c.total));
  $('#categoryBreakdown').innerHTML = all.byCategory.length
    ? all.byCategory.map((row) => {
      const cat = categoryById(row.categoryId);
      return `<div class="cat-row">
        <div class="cat-row-top">
          <span class="cat-row-name"><i class="dot" style="background:${cat.color}"></i>${escapeHtml(cat.name)}</span>
          <span class="cat-row-val">${formatMoney(row.total)}</span>
        </div>
        <div class="bar"><i style="width:${Math.round((row.total / max) * 100)}%;background:${cat.color}"></i></div>
      </div>`;
    }).join('')
    : '<div class="empty">لسه مفيش بنود في الشهر ده</div>';
}

function itemRow(item, showDay = false) {
  const cat = categoryById(item.categoryId);
  const left = remaining(item);
  const paid = isPaid(item);
  return `<div class="item" data-item-id="${item.id}">
    <div class="item-main">
      <div class="item-title">${escapeHtml(item.title)} ${paid ? '<span class="paid-badge">متدفع</span>' : ''}</div>
      <div class="item-meta">
        <span class="cat-chip"><i class="dot" style="background:${cat.color}"></i>${escapeHtml(cat.name)}</span>
        <span>${showDay || item.period === 'day' ? `${item.day} ${MONTHS_AR[item.month - 1]}` : 'شهري'}</span>
        ${item.note ? `<span class="item-note">${escapeHtml(item.note)}</span>` : ''}
      </div>
    </div>
    <div class="item-money">
      <div class="money-block">
        <div class="money-label">الإجمالي</div>
        <div class="money-value">${formatMoney(item.total)}</div>
      </div>
      <div class="money-block">
        <div class="money-label">المدفوع</div>
        <div class="money-value paid">${formatMoney(item.paid)}</div>
      </div>
      <div class="money-block">
        <div class="money-label">المتبقي</div>
        <div class="money-value left ${left === 0 ? 'zero' : ''}">${formatMoney(left)}</div>
      </div>
    </div>
    <div class="item-actions">
      <button class="act pay" data-act="pay" ${paid ? 'disabled' : ''}>دفع</button>
      <button class="act" data-act="edit">تعديل</button>
      <button class="act del" data-act="del">حذف</button>
    </div>
  </div>`;
}

function bindItemRows(root) {
  $$('.item', root).forEach((row) => {
    const id = row.dataset.itemId;
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'pay') openPayDialog(item);
      if (act === 'edit') openItemDialog(item);
      if (act === 'del') askDeleteItem(item);
    });
  });
}

function emptyBlock(title, sub) {
  return `<div class="empty"><strong>${title}</strong>${sub}</div>`;
}

function escapeHtml(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fillDateSelects(item) {
  const years = [];
  const now = todayParts().year;
  for (let y = now - 3; y <= now + 6; y += 1) years.push(y);
  $('#itemYear').innerHTML = years.map((y) => `<option value="${y}">${y}</option>`).join('');
  $('#itemMonth').innerHTML = MONTHS_AR.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  $('#itemYear').value = String(item.year);
  $('#itemMonth').value = String(item.month);
  const maxDay = daysInMonth(item.year, item.month);
  $('#itemDay').innerHTML = Array.from({ length: maxDay }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  $('#itemDay').value = String(Math.min(item.day || 1, maxDay));
}

function setItemPeriod(period) {
  itemPeriod = period;
  $$('#itemPeriod .seg').forEach((b) => b.classList.toggle('active', b.dataset.period === period));
  $('#dayField').hidden = period !== 'day';
  $('#dateMonthLabel').textContent = period === 'day' ? 'الشهر' : 'شهر البند';
}

function openItemDialog(item = null) {
  editingItemId = item ? item.id : null;
  $('#itemModalTitle').textContent = item ? 'تعديل بند' : 'بند جديد';
  $('#itemSubmit').textContent = item ? 'حفظ التعديل' : 'حفظ';
  const base = item || makeItem({
    period: view === 'day' ? 'day' : 'month',
    year: cursor.year, month: cursor.month, day: cursor.day,
    categoryId: state.categories[0] ? state.categories[0].id : 'cat-other',
  });
  $('#itemTitle').value = item ? item.title : '';
  $('#itemTotal').value = item ? String(item.total) : '';
  $('#itemPaid').value = item ? String(item.paid) : '';
  $('#itemNote').value = item ? item.note : '';
  $('#itemCategory').innerHTML = state.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  $('#itemCategory').value = base.categoryId || (state.categories[0] ? state.categories[0].id : 'cat-other');
  setItemPeriod(base.period);
  fillDateSelects(base);
  $$('.field-error').forEach((e) => { e.textContent = ''; });
  openModal('itemModal');
}

function submitItem(e) {
  e.preventDefault();
  const existing = editingItemId ? state.items.find((i) => i.id === editingItemId) : null;
  const draft = makeItem({
    id: editingItemId || undefined,
    title: $('#itemTitle').value,
    total: parseAmount($('#itemTotal').value),
    paid: parseAmount($('#itemPaid').value),
    period: itemPeriod,
    year: Number($('#itemYear').value),
    month: Number($('#itemMonth').value),
    day: Number($('#itemDay').value),
    categoryId: $('#itemCategory').value,
    note: $('#itemNote').value,
    createdAt: existing ? existing.createdAt : undefined,
    payments: existing ? existing.payments : [],
  });
  const result = validateItem(draft);
  $$('.field-error').forEach((el) => { el.textContent = result.errors[el.dataset.error] || ''; });
  if (!result.ok) return;

  if (editingItemId) {
    const idx = state.items.findIndex((i) => i.id === editingItemId);
    if (idx >= 0) state.items[idx] = draft;
    toast('تم تعديل البند');
  } else {
    state.items.push(draft);
    toast('تمت إضافة البند');
  }
  scheduleSave();
  closeModal('itemModal');
  render();
}

function askDeleteItem(item) {
  confirmAction = () => {
    state.items = state.items.filter((i) => i.id !== item.id);
    scheduleSave();
    render();
    toast('تم حذف البند');
  };
  $('#confirmTitle').textContent = 'حذف بند';
  $('#confirmText').textContent = `هتحذف «${item.title}» بإجماليه ${moneyText(item.total)}. الخطوة دي مش بترجع.`;
  $('#confirmYes').textContent = 'احذف';
  openModal('confirmModal');
}

function openPayDialog(item) {
  payingItemId = item.id;
  const left = remaining(item);
  $('#paySummary').innerHTML = `
    <div class="ps-row"><span>${escapeHtml(item.title)}</span><b>${formatMoney(item.total)}</b></div>
    <div class="ps-row"><span>المدفوع لحد دلوقتي</span><b>${formatMoney(item.paid)}</b></div>
    <div class="ps-row"><span>المتبقي</span><b>${formatMoney(left)}</b></div>`;
  $('#payAmount').value = left ? String(left) : '';
  $$('#payForm .field-error').forEach((e) => { e.textContent = ''; });
  openModal('payModal');
  setTimeout(() => $('#payAmount').select(), 40);
}

function submitPay(e) {
  e.preventDefault();
  const item = state.items.find((i) => i.id === payingItemId);
  if (!item) return;
  const amount = parseAmount($('#payAmount').value);
  const res = payItem(item, amount);
  if (!res.ok) {
    $('#payForm .field-error').textContent = res.error;
    return;
  }
  const idx = state.items.findIndex((i) => i.id === item.id);
  state.items[idx] = res.item;
  scheduleSave();
  closeModal('payModal');
  render();
  toast(isPaid(res.item) ? 'البند خلص خلاص' : `تم دفع ${moneyText(amount)}`);
}

function renderCategories() {
  const rows = state.categories.map((cat) => {
    const items = state.items.filter((i) => i.categoryId === cat.id);
    const total = items.reduce((sum, i) => sum + Number(i.total), 0);
    return `<div class="item" data-cat-id="${cat.id}">
      <div class="item-main">
        <div class="item-title"><i class="dot" style="background:${cat.color};width:10px;height:10px"></i> ${escapeHtml(cat.name)}</div>
        <div class="item-meta">${items.length} بند</div>
      </div>
      <div class="item-money"><div class="money-block"><div class="money-label">الإجمالي</div><div class="money-value">${formatMoney(total)}</div></div></div>
      <div class="item-actions">
        <button class="act" data-act="edit">تعديل</button>
        <button class="act del" data-act="del">حذف</button>
      </div>
    </div>`;
  }).join('');
  $('#catList').innerHTML = rows || emptyBlock('مفيش تصنيفات', 'أضف تصنيف من فوق.');
  $$('#catList .item').forEach((row) => {
    const cat = state.categories.find((c) => c.id === row.dataset.catId);
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'edit') openCatDialog(cat);
      if (btn.dataset.act === 'del') askDeleteCategory(cat);
    });
  });
}

function openCatDialog(cat = null) {
  editingCatId = cat ? cat.id : null;
  $('#catModalTitle').textContent = cat ? 'تعديل تصنيف' : 'تصنيف جديد';
  $('#catName').value = cat ? cat.name : '';
  catColor = cat ? cat.color : CAT_COLORS[0];
  $('#catColors').innerHTML = CAT_COLORS.map((c) => `<button type="button" class="swatch ${c === catColor ? 'active' : ''}" data-color="${c}" style="background:${c}"></button>`).join('');
  $$('#catColors .swatch').forEach((btn) => btn.addEventListener('click', () => {
    catColor = btn.dataset.color;
    $$('#catColors .swatch').forEach((b) => b.classList.toggle('active', b === btn));
  }));
  $$('#catForm .field-error').forEach((e) => { e.textContent = ''; });
  openModal('catModal');
}

function submitCat(e) {
  e.preventDefault();
  const name = $('#catName').value.trim();
  if (!name) {
    $('#catForm .field-error').textContent = 'اكتب اسم التصنيف';
    return;
  }
  if (editingCatId) {
    const cat = state.categories.find((c) => c.id === editingCatId);
    if (cat) { cat.name = name; cat.color = catColor; }
    toast('تم تعديل التصنيف');
  } else {
    state.categories.push({ id: uid('cat'), name, color: catColor });
    toast('تمت إضافة التصنيف');
  }
  scheduleSave();
  closeModal('catModal');
  render();
}

function askDeleteCategory(cat) {
  const used = state.items.filter((i) => i.categoryId === cat.id).length;
  confirmAction = () => {
    state.categories = state.categories.filter((c) => c.id !== cat.id);
    const fallback = state.categories[0];
    if (fallback) {
      state.items.forEach((i) => { if (i.categoryId === cat.id) i.categoryId = fallback.id; });
    }
    scheduleSave();
    render();
    toast('تم حذف التصنيف');
  };
  $('#confirmTitle').textContent = 'حذف تصنيف';
  $('#confirmText').textContent = used
    ? `التصنيف «${cat.name}» فيه ${used} بند. لو حذفته البنود هتتنقل لأول تصنيف عندك.`
    : `هتحذف التصنيف «${cat.name}».`;
  $('#confirmYes').textContent = 'احذف';
  openModal('confirmModal');
}

let mediaRecorder = null;
let recChunks = [];
let recStart = 0;
let recTimer = null;
let currentAudio = null;
let currentVoiceId = null;

function voiceUrl(file) {
  return `cashly-voice://local/${encodeURIComponent(file)}`;
}

function clock(d) {
  const h24 = d.getHours();
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  const suffix = h24 < 12 ? 'ص' : 'م';
  return `${h}:${String(d.getMinutes()).padStart(2, '0')} ${suffix}`;
}

function dateParts(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return Object.values(todayParts());
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
}

function renderVoices() {
  const list = state.voiceNotes.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!list.length) {
    $('#voiceList').innerHTML = emptyBlock('مفيش فويسات لسه', 'اضغط «تسجيل جديد» واتكلم، أو استورد ملف صوتي من جهازك.');
    return;
  }
  $('#voiceList').innerHTML = list.map((note) => {
    const missing = missingVoiceFiles.has(note.file);
    const parts = dateParts(note.createdAt);
    return `<div class="voice" data-voice-id="${note.id}">
      <button class="voice-play" data-act="play" aria-label="تشغيل" ${missing ? 'disabled' : ''}>
        <svg viewBox="0 0 16 16"><path d="M5 3.6l7 4.4-7 4.4z" fill="currentColor"/></svg>
      </button>
      <div class="voice-body">
        <div class="voice-title">${escapeHtml(note.title)}</div>
        <div class="voice-meta">
          <span>${formatDateAr(parts[0], parts[1], parts[2])}</span>
          <span>${formatDuration(note.durationMs)}</span>
          ${missing ? '<span style="color:var(--red)">الملف مش موجود</span>' : ''}
        </div>
        <div class="voice-progress"><i></i></div>
      </div>
      <div class="voice-actions">
        <button class="act" data-act="rename">اسم</button>
        <button class="act del" data-act="del">حذف</button>
      </div>
    </div>`;
  }).join('');
  $$('#voiceList .voice').forEach((row) => {
    const note = state.voiceNotes.find((n) => n.id === row.dataset.voiceId);
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'play') togglePlay(note, row);
      if (btn.dataset.act === 'rename') openVoiceRename(note);
      if (btn.dataset.act === 'del') askDeleteVoice(note);
    });
  });
}

const PLAY_ICON = '<svg viewBox="0 0 16 16"><path d="M5 3.6l7 4.4-7 4.4z" fill="currentColor"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 16 16"><rect x="4.5" y="3.5" width="2.6" height="9" fill="currentColor"/><rect x="8.9" y="3.5" width="2.6" height="9" fill="currentColor"/></svg>';

function togglePlay(note, row) {
  const bar = row.querySelector('.voice-progress > i');
  const icon = row.querySelector('.voice-play');
  if (currentAudio && currentVoiceId === note.id) {
    if (currentAudio.paused) {
      currentAudio.play();
      icon.innerHTML = PAUSE_ICON;
    } else {
      currentAudio.pause();
      icon.innerHTML = PLAY_ICON;
    }
    return;
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  $$('.voice-play').forEach((b) => { b.innerHTML = PLAY_ICON; });
  $$('.voice-progress > i').forEach((b) => { b.style.width = '0%'; });
  currentAudio = new Audio(voiceUrl(note.file));
  currentVoiceId = note.id;
  icon.innerHTML = PAUSE_ICON;
  currentAudio.addEventListener('timeupdate', () => {
    if (!currentAudio.duration) return;
    bar.style.width = `${Math.min(100, (currentAudio.currentTime / currentAudio.duration) * 100)}%`;
  });
  currentAudio.addEventListener('ended', () => {
    icon.innerHTML = PLAY_ICON;
    bar.style.width = '0%';
    currentVoiceId = null;
  });
  currentAudio.play().catch(() => { toast('مش قادر أشغل التسجيل', true); });
}

async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recChunks = [];
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    mediaRecorder.addEventListener('dataavailable', (e) => { if (e.data.size) recChunks.push(e.data); });
    mediaRecorder.start(200);
    recStart = Date.now();
    $('#recBar').hidden = false;
    $('#voiceRecord').disabled = true;
    recTimer = setInterval(() => {
      $('#recTime').textContent = formatDuration(Date.now() - recStart);
    }, 200);
  } catch (err) {
    toast('مفيش ميكروفون متاح. استورد ملف صوتي بدل التسجيل.', true);
  }
}

async function stopRecording(save) {
  if (!mediaRecorder) return;
  const duration = Date.now() - recStart;
  const recorder = mediaRecorder;
  mediaRecorder = null;
  clearInterval(recTimer);
  $('#recBar').hidden = true;
  $('#voiceRecord').disabled = false;

  if (!save) {
    recorder.stream.getTracks().forEach((t) => t.stop());
    recorder.stop();
    return;
  }
  const done = new Promise((resolve) => recorder.addEventListener('stop', resolve, { once: true }));
  recorder.stop();
  recorder.stream.getTracks().forEach((t) => t.stop());
  await done;
  const blob = new Blob(recChunks, { type: 'audio/webm' });
  const buffer = await blob.arrayBuffer();
  const res = await window.cashly.saveVoice(buffer, 'webm');
  if (!res.ok) {
    toast('مش قادر أحفظ التسجيل', true);
    return;
  }
  const now = new Date();
  const note = makeVoiceNote({
    title: `تسجيل ${now.getDate()} ${MONTHS_AR[now.getMonth()]} ${clock(now)}`,
    file: res.file,
    durationMs: duration,
    createdAt: now.toISOString(),
  });
  state.voiceNotes.push(note);
  scheduleSave();
  renderVoices();
  toast('تم حفظ التسجيل');
}

async function importVoice() {
  const res = await window.cashly.importVoice();
  if (!res.ok) {
    if (!res.canceled) toast('مش قادر أستورد الملف', true);
    return;
  }
  const duration = await new Promise((resolve) => {
    const a = new Audio(voiceUrl(res.file));
    a.addEventListener('loadedmetadata', () => resolve(Math.round((a.duration || 0) * 1000)));
    a.addEventListener('error', () => resolve(0));
  });
  const title = (res.original || 'ملف صوتي').replace(/\.[^.]+$/, '');
  state.voiceNotes.push(makeVoiceNote({ title, file: res.file, durationMs: duration }));
  scheduleSave();
  renderVoices();
  toast('تم استيراد الملف');
}

function openVoiceRename(note) {
  renamingVoiceId = note.id;
  $('#voiceName').value = note.title;
  openModal('voiceModal');
}

function submitVoiceName(e) {
  e.preventDefault();
  const note = state.voiceNotes.find((n) => n.id === renamingVoiceId);
  if (!note) return;
  const name = $('#voiceName').value.trim();
  if (name) note.title = name;
  scheduleSave();
  closeModal('voiceModal');
  renderVoices();
}

function askDeleteVoice(note) {
  confirmAction = async () => {
    await window.cashly.deleteVoice(note.file);
    state.voiceNotes = state.voiceNotes.filter((n) => n.id !== note.id);
    missingVoiceFiles.delete(note.file);
    scheduleSave();
    renderVoices();
    toast('تم حذف التسجيل');
  };
  $('#confirmTitle').textContent = 'حذف تسجيل';
  $('#confirmText').textContent = `هتحذف «${note.title}» نهائي.`;
  $('#confirmYes').textContent = 'احذف';
  openModal('confirmModal');
}

function renderSettings() {
  $('#themeSwitch').setAttribute('aria-checked', state.settings.theme === 'light' ? 'true' : 'false');
  $('#appVersion').textContent = appInfo.version || '—';
  $('#dataPath').textContent = appInfo.dataPath || '—';
}

async function exportBackup() {
  const res = await window.cashly.exportBackup();
  if (res.ok) toast('تم حفظ نسخة من البيانات');
  else if (!res.canceled) toast('مش قادر أحفظ النسخة', true);
}

async function importBackup() {
  const res = await window.cashly.importBackup();
  if (res.ok && res.state) {
    state = normalizeState(res.state);
    render();
    toast('تم استرجاع النسخة');
  } else if (!res.canceled) {
    toast(res.error || 'مش قادر أسترجع النسخة', true);
  }
}

function shiftDay(delta) {
  const d = new Date(cursor.year, cursor.month - 1, cursor.day);
  d.setDate(d.getDate() + delta);
  cursor = { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
  render();
}

function bind() {
  $('#nav').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-item');
    if (!btn) return;
    view = btn.dataset.view;
    state.settings.lastView = view;
    scheduleSave();
    render();
  });

  $('#winMin').addEventListener('click', () => window.cashly.minimize());
  $('#winMax').addEventListener('click', () => window.cashly.toggleMaximize());
  $('#winClose').addEventListener('click', () => window.cashly.close());

  $('#dayPrev').addEventListener('click', () => shiftDay(-1));
  $('#dayNext').addEventListener('click', () => shiftDay(1));
  $('#dayToday').addEventListener('click', () => { cursor = todayParts(); render(); });
  $('#dayAdd').addEventListener('click', () => openItemDialog());

  $('#monthPrev').addEventListener('click', () => { cursor = { ...addMonths(cursor.year, cursor.month, -1), day: 1 }; render(); });
  $('#monthNext').addEventListener('click', () => { cursor = { ...addMonths(cursor.year, cursor.month, 1), day: 1 }; render(); });
  $('#monthThis').addEventListener('click', () => { cursor = todayParts(); render(); });
  $('#monthAdd').addEventListener('click', () => openItemDialog());

  $('#itemForm').addEventListener('submit', submitItem);
  $('#payForm').addEventListener('submit', submitPay);
  $('#catForm').addEventListener('submit', submitCat);
  $('#voiceForm').addEventListener('submit', submitVoiceName);

  $$('#itemPeriod .seg').forEach((btn) => btn.addEventListener('click', () => setItemPeriod(btn.dataset.period)));
  $('#itemMonth').addEventListener('change', () => {
    const maxDay = daysInMonth(Number($('#itemYear').value), Number($('#itemMonth').value));
    const current = Number($('#itemDay').value) || 1;
    $('#itemDay').innerHTML = Array.from({ length: maxDay }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
    $('#itemDay').value = String(Math.min(current, maxDay));
  });

  $('#payAll').addEventListener('click', () => {
    const item = state.items.find((i) => i.id === payingItemId);
    if (item) $('#payAmount').value = String(remaining(item));
  });
  $('#payHalf').addEventListener('click', () => {
    const item = state.items.find((i) => i.id === payingItemId);
    if (item) $('#payAmount').value = String(Math.round((remaining(item) / 2) * 100) / 100);
  });

  $('#voiceRecord').addEventListener('click', startRecording);
  $('#recStop').addEventListener('click', () => stopRecording(true));
  $('#recCancel').addEventListener('click', () => stopRecording(false));
  $('#voiceImport').addEventListener('click', importVoice);

  $('#catAdd').addEventListener('click', () => openCatDialog());

  $('#themeSwitch').addEventListener('click', () => {
    state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light';
    scheduleSave();
    render();
  });
  $('#backupExport').addEventListener('click', exportBackup);
  $('#backupImport').addEventListener('click', importBackup);

  $('#confirmYes').addEventListener('click', async () => {
    const action = confirmAction;
    confirmAction = null;
    closeModal('confirmModal');
    if (action) await action();
  });

  $$('[data-close]').forEach((btn) => btn.addEventListener('click', () => closeModal(btn.dataset.close)));
  $$('.modal-backdrop').forEach((backdrop) => backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) backdrop.hidden = true;
  }));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const open = $$('.modal-backdrop').find((m) => !m.hidden);
      if (open) { open.hidden = true; return; }
      if (!$('#recBar').hidden) stopRecording(false);
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      const open = $$('.modal-backdrop').find((m) => !m.hidden);
      if (open) {
        const form = open.querySelector('form');
        if (form) form.requestSubmit();
      }
    }
    if (e.key.toLowerCase() === 'n' && (e.ctrlKey || e.metaKey) && view !== 'voices') {
      e.preventDefault();
      openItemDialog();
    }
  });
}

async function init() {
  bind();
  try {
    appInfo = await window.cashly.appInfo();
  } catch { /* ignore */ }
  const loaded = await window.cashly.loadState();
  state = normalizeState(loaded);
  view = ['day', 'month', 'voices', 'categories', 'settings'].includes(state.settings.lastView)
    ? state.settings.lastView : 'day';
  cursor = todayParts();
  try {
    const missing = await window.cashly.missingVoices(state.voiceNotes.map((v) => v.file));
    missingVoiceFiles = new Set(missing || []);
  } catch { /* ignore */ }
  render();
}

init();
