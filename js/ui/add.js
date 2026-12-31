// 記一筆、編輯記帳（SPEC 3.3，設計圖 2）：App 內的數字鍵盤，上方即時顯示記完後的結果

import { formatAmount, previewEntry, entryDateProblem, defaultOverTo, activeTrip, periodIndexOf, isValidDate } from '../calc.js';
import { newId, readLastChoice, writeLastChoice } from '../storage.js';
import { escapeHtml, dateLabel, chips, toast, blurOnEnter } from './dom.js';

let isOpen = false;

// options：{ entry } 編輯；{ itemId, amount, date } 從首頁的一列、提醒帶入
export function openAdd(ctx, { entry = null, itemId = null, amount = null, date = null } = {}) {
  if (isOpen) return;
  isOpen = true;
  const data = ctx.getData();
  const last = readLastChoice();
  const f = entry ? {
    amount: String(entry.amount), source: entry.source, daily: entry.tag ?? 0, savings: entry.tag ?? 0,
    item: entry.itemId, overTo: entry.overTo, date: entry.date, note: entry.note,
  } : {
    amount: amount ? String(amount) : '', source: itemId ? 'item' : 'daily', daily: last.daily, savings: last.savings,
    item: itemId || last.item, overTo: null, date: date || ctx.today, note: '',
  };

  // 目前表單的內容。overTo 沒選過時用預設（每年一次的項目 → 存款，其他 → 日常）
  const draft = (item) => ({
    id: entry ? entry.id : 'draft', amount: Number(f.amount || 0), date: f.date, note: f.note.trim(), createdAt: entry ? entry.createdAt : ctx.nowIso(),
    source: f.source, itemId: f.source === 'item' ? f.item : null, tag: f.source === 'item' ? null : f[f.source],
    overTo: f.source === 'item' ? (f.overTo || defaultOverTo(item)) : null,
  });
  // 這個日期所屬的那一期可以選的項目。自動扣款的不用記帳，不列出來（編輯改成自動扣款之前記的那一筆除外）
  const itemsAt = () => previewEntry(data, ctx.today, { ...draft(null), source: 'savings' }, entry ? entry.id : null).before.items
    .filter((i) => !i.auto || (entry && i.id === entry.itemId));
  const compute = () => {
    if (entryDateProblem(f.date, ctx.today, data.periods)) return null;
    const items = itemsAt();
    if (f.source === 'item' && !items.some((i) => i.id === f.item)) {
      if (!entry || f.item !== entry.itemId) f.item = items.length ? items[0].id : null;   // 上次用的項目這期沒有了
    }
    const item = items.find((i) => i.id === f.item) || null;
    if (f.source === 'item' && !f.item) return { items, item: null, p: null };
    return { items, item, p: previewEntry(data, ctx.today, draft(item), entry ? entry.id : null) };
  };

  function messageHtml(c) {
    if (!c) return '';
    if (f.source === 'savings') return '不影響今天能花的錢';
    if (f.source === 'item') {
      if (!c.p) return '這一期沒有計畫項目';
      const name = escapeHtml(c.p.item.name);
      if (c.p.over > 0) return `<span class="amber">${name}超過 <span class="n">${formatAmount(c.p.over)}</span>，多的從哪裡付？</span>`;
      if (c.p.item.auto) return `${name}會自動扣款，這筆不會重複計算`;
      if (c.p.item.savingsOnly) return `${name}從存款付，不影響今天`;
      if (c.p.item.mode === 'single' && Number(f.amount || 0) > 0) return `${name}記完就算已付，不影響今天`;
      return `${name}還剩 <span class="n">${formatAmount(c.p.item.remaining)}</span>，不影響今天`;
    }
    const v = c.p.after;
    // 日期不是今天、出差中、等薪水時，不顯示今天的預覽
    if (f.date !== ctx.today || activeTrip(data) || v.waitingSalary) return `這期日常還剩 <span class="n">${formatAmount(v.dailyLeft)}</span>`;
    if (v.todayCan >= 0) return `記完後，今天還能花 <span class="n">${formatAmount(v.todayCan)}</span>`;
    return `<span class="amber">今天超過 <span class="n">${formatAmount(-v.todayCan)}</span>${v.lastDay ? '' : `，明天起每天 <span class="n">${formatAmount(v.tomorrow)}</span>`}</span>`;
  }

  const screen = document.createElement('div');
  screen.className = 'screen';
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-label', entry ? '編輯記帳' : '記一筆');
  document.body.appendChild(screen);
  document.body.classList.add('locked');
  const close = () => {
    isOpen = false;
    screen.remove();
    document.body.classList.remove('locked');
    ctx.refresh();
  };

  // 金額改變時只更新上面的數字和訊息
  function live() {
    const c = compute();
    screen.querySelector('.add-amount').textContent = formatAmount(Number(f.amount || 0));
    screen.querySelector('.add-msg').innerHTML = messageHtml(c);
    screen.querySelector('#over').innerHTML = c && c.p && c.p.over > 0
      ? `<div class="grid2" style="margin-top:6px">${chips('overTo', [['daily', '從日常'], ['savings', '從存款']], f.overTo || defaultOverTo(c.item))}</div>` : '';
    const problem = entryDateProblem(f.date, ctx.today, data.periods);
    const err = screen.querySelector('.error');
    err.hidden = !problem;
    err.textContent = problem || '';
  }

  function draw() {
    const c = compute();
    const scroll = screen.querySelector('.add-body') ? screen.querySelector('.add-body').scrollTop : 0;
    const options = f.source === 'item' ? (c ? c.items : []).map((i) => [i.id, i.name]) : data.settings.tags.map((t, i) => [i, t]);
    if (f.source === 'item' && entry && f.item === entry.itemId && !options.some(([id]) => id === f.item)) {
      const it = data.items.find((i) => i.id === f.item);
      options.push([f.item, it ? it.name : '原本的項目']);
    }
    screen.innerHTML = `
    <div class="add">
      <div class="top"><h1>${entry ? '編輯記帳' : '記一筆'}</h1><button class="link" data-action="cancel">取消</button></div>
      <div class="add-body">
        <div class="add-amount n"></div>
        <div class="add-msg"></div>
        <div id="over"></div>
        <div class="sub" style="margin-top:10px">從哪裡付</div>
        <div class="grid3" style="margin-top:6px">${chips('source', [['daily', '日常'], ['item', '計畫'], ['savings', '存款']], f.source)}</div>
        <div class="grid3" style="gap:6px;margin-top:10px">${chips('second', options, f.source === 'item' ? f.item : f[f.source], 'flat')}</div>
        <div class="add-line">
          <span class="date">${f.date === ctx.today ? '今天' : dateLabel(f.date)} ⌄<input type="date" data-f="date" value="${f.date}" min="${data.periods[0].startDate}" max="${ctx.today}" aria-label="日期"></span>
          <label class="note">備註<input type="text" data-f="note" value="${escapeHtml(f.note)}" placeholder="可以不填" maxlength="60" autocomplete="off"></label>
        </div>
        <p class="error" hidden></p>
        ${entry ? '<button class="link red center" data-action="delete">刪除這一筆</button>' : ''}
      </div>
      <div class="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '清除', '0', '⌫'].map((k) => `<button class="n" data-key="${k}" ${k === '⌫' ? 'aria-label="刪除一位"' : ''}>${k}</button>`).join('')}</div>
      <button class="btn primary" data-action="save">儲存</button>
    </div>`;
    screen.querySelector('.add-body').scrollTop = scroll;
    live();
  }

  screen.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const { key, pick, v, action } = btn.dataset;
    if (key) {
      if (key === '清除') f.amount = '';
      else if (key === '⌫') f.amount = f.amount.slice(0, -1);
      else f.amount = (f.amount + key).replace(/^0+/, '').slice(0, 7);
      live();
    } else if (pick === 'overTo') { f.overTo = v; live(); } else if (pick === 'source') { f.source = v; draw(); } else if (pick === 'second') {
      if (f.source === 'item') { if (f.item !== v) f.overTo = null; f.item = v; } else f[f.source] = Number(v);
      draw();
    } else if (action === 'cancel') close();
    else if (action === 'delete') {
      if (!confirm('刪除這一筆記帳？')) return;
      ctx.commit((d) => { d.entries = d.entries.filter((x) => x.id !== entry.id); });
      close();
      toast('已刪除');
    } else if (action === 'save') save();
  });
  screen.addEventListener('input', (e) => { if (e.target.dataset.f === 'note') f.note = e.target.value; });
  screen.addEventListener('change', (e) => {
    if (e.target.dataset.f !== 'date' || !isValidDate(e.target.value)) return;
    f.date = e.target.value;
    draw();
  });
  blurOnEnter(screen);

  function save() {
    const c = compute();
    if (!c) { live(); screen.querySelector('.error').scrollIntoView({ block: 'nearest' }); return; }
    if (!Number(f.amount)) { toast('請輸入金額，至少 1 元', 'error'); return; }
    if (!c.p) { toast('這一期沒有計畫項目，請改選日常或存款', 'error'); return; }
    const saved = draft(c.item);
    if (entry) ctx.commit(() => { Object.assign(entry, saved); });
    else {
      ctx.commit((d) => { d.entries.push({ ...saved, id: newId() }); });
      writeLastChoice({ daily: f.daily, savings: f.savings, item: f.item });
    }
    close();
    const index = periodIndexOf(f.date, data.periods);
    toast(index < data.periods.length - 1 ? '已存到過去的那一期' : '已儲存');
  }

  draw();
}
