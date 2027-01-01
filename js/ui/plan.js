// 計畫頁和編輯面板（SPEC 3.2，設計圖 4、5）

import {
  currentView, isInstallmentFinished, installmentAmount, monthOf, addMonths, hasEntriesIn, itemBase, releaseAmount,
  activeTrip, yearlyPlan, dueMonthLabel, dailyPerDay, canSettle, keepDeletedTag, addDays, shortDate, parseAmount, formatAmount, isValidDate,
} from '../calc.js';
import { newId } from '../storage.js';
import { escapeHtml, money, dateLabel, dateBox, chips, amountInput, digits, openSheet, toast } from './dom.js';
import { openTrip } from './trip.js';

const MODE = { single: '一次付清', multi: '分次用', rest: '期末付剩下的', auto: '自動扣款' };
const open = { sub: false, inst: false };   // 訂閱、分期有沒有展開

export function renderPlan(el, ctx) {
  const draw = () => { el.innerHTML = pageHtml(ctx); };
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (action === 'settings') ctx.go('settings');
    else if (action === 'salary') openSalary(ctx, draw);
    else if (action === 'payday') openPayDate(ctx, draw);
    else if (action === 'item') openItem(ctx, id, 'plan', draw);
    else if (action === 'add') openItem(ctx, null, btn.dataset.group, draw);
    else if (action === 'toggle') { open[btn.dataset.key] = !open[btn.dataset.key]; draw(); }
    else if (action === 'inst') openInstallment(ctx, id || null, draw);
    else if (action === 'trip') openTrip(ctx, draw);
  });
  draw();
}

// 分類的選單（選填）。value 是分類的索引，空字串是不分類
const tagField = (tags, tag) => `<label class="field"><span>分類</span><select class="input" data-f="tag"><option value="">不分類</option>${tags.map((t, i) => `<option value="${i}" ${tag === i ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}</select></label>`;
const readTag = (value) => (value === '' ? null : Number(value));
// 不分類就不存這個欄位，跟舊資料一樣
function setTag(target, tag) {
  if (tag === null) delete target.tag; else target.tag = tag;
}

// 項目名稱下面的小字
function itemNote(it, period, data, today) {
  const parts = [];
  const yearly = it.cycle === 'yearly';
  if (yearly) parts.push(`${dueMonthLabel(it.nextMonth, today)}繳${period && it.remind ? '，還沒繳' : ''}`);
  else if (it.mode !== 'single') parts.push(MODE[it.mode]);
  if (it.cycle === 'once') parts.push('只有這期');
  if (!yearly && period && it.id in period.overrides) parts.push('這期改過');
  if (it.tag !== null) parts.push(data.settings.tags[it.tag]);
  if (it.cut > 0) parts.push(`對帳時少留 ${formatAmount(it.cut)}`);
  const raw = data.items.find((x) => x.id === it.id);
  if (raw && raw.endedAfterPeriodId) parts.push('下期起不再出現');
  return parts.join('，');
}

function pageHtml(ctx) {
  const data = ctx.getData();
  const v = currentView(data, ctx.today);
  const p = v.period;
  const month = monthOf(p ? p.startDate : ctx.today);
  const row = (it, child) => {
    const note = itemNote(it, p, data, ctx.today);
    return `<button class="row tall ${child ? 'child' : ''}" data-action="item" data-id="${it.id}"><span>${escapeHtml(it.name)}${note ? `<span class="under">${escapeHtml(note)}</span>` : ''}</span><span class="n">${formatAmount(it.cycle === 'yearly' ? it.amount : it.reserved)} ›</span></button>`;
  };
  const plan = v.items.filter((i) => i.group === 'plan' && i.cycle !== 'yearly');
  const subs = v.items.filter((i) => i.group === 'sub' && i.cycle !== 'yearly');
  const yearly = yearlyPlan(data, v, ctx.today);
  const perDay = dailyPerDay(v);
  const insts = data.installments.filter((i) => !isInstallmentFinished(i, month));
  const group = (key, name, count, note, total, children, add) => `
    <button class="row tall" data-action="toggle" data-key="${key}" aria-expanded="${open[key]}"><span>${name}<span class="under">${count} 項${count ? note : ''}</span></span><span class="n">${formatAmount(total)} ${open[key] ? '⌃' : '⌄'}</span></button>
    ${open[key] ? `${children}<button class="row child green" data-action="${add}" data-group="sub">＋ 新增${name}</button>` : ''}`;
  return `
  <div class="page">
    <div class="top"><h1>計畫</h1><button class="link" data-action="settings">備份與設定</button></div>
    <div class="grid2" style="margin-top:8px">
      <button class="card" data-action="salary" style="padding:10px 14px;color:inherit;text-align:left"><span class="sub">${p ? '這期薪水' : '平常的薪水'}</span><br><span class="n strong" style="font-size:20px">${formatAmount(v.salary)}</span></button>
      ${p ? `<button class="card" data-action="payday" style="padding:10px 14px;color:inherit;text-align:left"><span class="sub">下次領薪</span><br><span class="n strong" style="font-size:20px">${dateLabel(p.nextPayDate)}</span></button>`
        : '<div class="card" style="padding:10px 14px"><span class="sub">還沒開始第一期</span><br><span class="hint">填好後，到首頁按「薪水進來」</span></div>'}
    </div>
    <div class="list-head"><span>每期先留起來</span>${money(v.reservedTotal)}</div>
    <div class="list">
      ${plan.map((i) => row(i)).join('')}
      ${group('inst', '分期', insts.length, '，自動算已付', v.installmentsTotal, insts.map((i) => {
        const k = v.installments.find((x) => x.id === i.id);
        return `<button class="row tall child" data-action="inst" data-id="${i.id}"><span>${escapeHtml(i.name)}<span class="under">${k ? `第 ${k.k} 期，共 ${i.periods} 期` : `${i.firstMonth} 開始，共 ${i.periods} 期`}${(i.tag ?? null) === null ? '' : `，${escapeHtml(data.settings.tags[i.tag])}`}</span></span><span class="n">${formatAmount(installmentAmount(i, month))} ›</span></button>`;
      }).join(''), 'inst')}
      ${group('sub', '訂閱', subs.length, '', subs.reduce((s, i) => s + i.reserved, 0), subs.map((i) => row(i, true)).join(''), 'add')}
    </div>
    <button class="link green" data-action="add" data-group="plan" style="font-size:16px">＋ 新增項目</button>
    ${v.cutDaily > 0 ? `<div class="row dim" style="border-top:1px solid var(--border)"><span>對帳時從日常少留</span>${money(v.cutDaily)}</div>` : ''}
    <div class="row" style="border-top:1px solid var(--border);border-bottom:0"><span>剩下的是日常</span><span style="text-align:right">${money(v.daily, `strong ${v.daily < 0 ? 'red' : 'green'}`)}<span class="under" id="per-day" style="font-size:13px${perDay < 0 ? ';color:var(--red)' : ''}">每天約 ${money(perDay)}</span></span></div>
    ${v.daily < 0 ? '<p class="hint" style="margin-top:0">先留的錢比薪水多，不夠的會用到存款。</p>' : ''}
    ${yearly.items.length ? `
    <div class="list-head"><span>每年要繳的</span>${money(yearly.total)}</div>
    <div class="list" id="yearly">${yearly.items.map((i) => row(i)).join('')}</div>
    <p class="sub">不會先留，繳的時候從存款付</p>` : ''}
    <button class="row" data-action="trip" role="switch" aria-checked="${!!activeTrip(data)}" style="border-bottom:0"><span>出差中 <span class="sub">暫停每天的額度</span></span><span class="switch ${activeTrip(data) ? 'on' : ''}"></span></button>
  </div>`;
}

// ───────────── 這期薪水、下次領薪日 ─────────────

function openSalary(ctx, after) {
  const data = ctx.getData();
  const p = data.periods[data.periods.length - 1];
  const f = { salary: String((p ? p.salary : data.settings.usualSalary) || ''), extraTo: p ? p.extraTo : 'savings' };
  const extra = () => (p && p.usualSalary ? (parseAmount(f.salary) || 0) - p.usualSalary : 0);
  const extraHtml = () => (extra() > 0 ? `<div class="field"><span>比平常多 ${money(extra())}，放哪裡？</span><div class="grid2">${chips('extraTo', [['savings', '存款'], ['daily', '日常']], f.extraTo)}</div></div>` : '');
  openSheet({
    title: p ? '這期薪水' : '平常的薪水',
    html: () => `
      <label class="field"><span>${p ? '實際入帳' : '每次大約多少'}</span>${amountInput('salary', f.salary)}</label>
      <div id="extra">${extraHtml()}</div>
      <p class="hint">${p ? '只改這一期。平常的薪水在「備份與設定」改。' : '之後按「薪水進來」時會先帶入這個數字。'}</p>
      <button class="btn primary" data-action="save" style="margin-top:20px">儲存</button>`,
    onInput: (input, sheet) => { f.salary = input.value = digits(input.value); sheet.el.querySelector('#extra').innerHTML = extraHtml(); },
    onClick: (btn, sheet) => {
      if (btn.dataset.pick) { f.extraTo = btn.dataset.v; sheet.draw(); return; }
      const n = parseAmount(f.salary);
      if (n === null) { toast('請填薪水金額', 'error'); return; }
      ctx.commit((d) => { if (p) Object.assign(p, { salary: n, extraTo: f.extraTo }); else d.settings.usualSalary = n; });
      sheet.close();
      after();
    },
  });
}

function openPayDate(ctx, after) {
  const data = ctx.getData();
  const p = data.periods[data.periods.length - 1];
  let date = p.nextPayDate;
  const min = addDays(p.startDate, 1);
  openSheet({
    title: '下次領薪日',
    html: () => `
      <div class="field"><span>哪一天</span>${dateBox('date', date, { min, label: '下次領薪日' })}</div>
      <p class="hint">遇到假日會提早，記得改。</p>
      <button class="btn primary" data-action="save" style="margin-top:12px">儲存</button>
      <button class="btn small" data-action="early" style="margin-top:12px">薪水已經進來了，開始新的一期</button>`,
    onChange: (input, sheet) => { if (isValidDate(input.value)) date = input.value; sheet.draw(); },
    onClick: (btn, sheet) => {
      if (btn.dataset.action === 'early') { sheet.close(); ctx.go('payday'); return; }
      if (date < min) { toast(`要晚於這期的開始日（${shortDate(p.startDate)}）`, 'error'); return; }
      ctx.commit(() => { p.nextPayDate = date; });
      sheet.close();
      after();
    },
  });
}

// ───────────── 編輯項目、訂閱 ─────────────

function openItem(ctx, id, newGroup, after) {
  const data = ctx.getData();
  const index = data.periods.length - 1;
  const period = data.periods[index] || null;
  const item = id ? data.items.find((i) => i.id === id) : null;
  const group = item ? item.group : newGroup;
  const isSub = group === 'sub';
  const hasOverride = !!item && item.cycle !== 'yearly' && !!period && id in period.overrides;
  // 每期的項目顯示這期的金額；每年的項目一律填全年金額
  const shown = !item ? '' : (hasOverride ? period.overrides[id] : item.amount);
  const f = {
    name: item ? item.name : '', amount: item ? String(shown) : '',
    cycle: item ? item.cycle : 'period', dueMonth: (item && item.dueMonth) || Number(ctx.today.slice(5, 7)),
    remind: !!item && item.settleRemind === true, tag: (item && item.tag) ?? null,
    // 每期的訂閱預設自動扣款（每年的訂閱改成每期時也是）
    mode: isSub && (!item || item.cycle === 'yearly') ? 'auto' : (item ? item.mode : 'single'),
  };
  const amount = () => parseAmount(f.amount || '0');
  const settleOk = () => canSettle({ group, cycle: f.cycle, mode: f.mode });
  const amountChanged = () => !!item && amount() !== shown;
  // 只有改每期項目的金額，才分「只改這期」和「以後都改」
  const twoWays = () => amountChanged() && !!period && f.cycle === item.cycle && f.cycle === 'period';

  // 把表單套到資料上。scope：'this' 只改這期、'always' 以後都改
  function apply(d, scope) {
    const p = d.periods[index];
    let it = d.items.find((i) => i.id === id);
    if (!it) {
      const order = d.items.filter((i) => i.group === group).reduce((m, i) => Math.max(m, i.order + 1), 0);
      it = { id: newId(), group, amount: 0, oncePeriodId: null, order, endedAfterPeriodId: null };
      d.items.push(it);
    }
    it.name = f.name.trim();
    setTag(it, f.tag);
    const wasAuto = it.mode === 'auto';
    it.mode = f.cycle === 'yearly' && f.mode === 'auto' ? 'single' : f.mode;   // 每年的項目不適用自動扣款
    if (p && item && wasAuto !== (it.mode === 'auto')) delete p.cuts[id];   // 換成（或換掉）自動扣款，這期對帳時少留的就不算了
    if (f.cycle !== it.cycle) it.oncePeriodId = f.cycle === 'once' && p ? p.id : null;
    const cycleChanged = !!item && f.cycle !== item.cycle;
    it.cycle = f.cycle;
    it.dueMonth = f.cycle === 'yearly' ? f.dueMonth : null;
    if (settleOk()) it.settleRemind = f.remind;
    if (item && !cycleChanged && !amountChanged()) return;
    if (scope === 'this') {
      p.overrides[id] = amount();
      if (p.overrides[id] === itemBase(it)) delete p.overrides[id];
    } else {
      it.amount = amount();
      if (p && item) delete p.overrides[id];
      if (p && cycleChanged) delete p.cuts[id];   // 換了週期，這期對帳時少留的就不算了
    }
  }

  // 即時顯示每天的額度從多少變多少
  function effectHtml() {
    const now = currentView(data, ctx.today);
    const copy = JSON.parse(JSON.stringify(data));
    apply(copy, twoWays() ? 'this' : 'always');
    const next = currentView(copy, ctx.today);
    if (now.daily === next.daily && item) return '';
    const text = amountChanged() ? `從 ${formatAmount(shown)} 改成 ${formatAmount(amount())}，` : '';
    const perDay = period && now.daysLeft > 0 && !activeTrip(data);
    const [a, b] = perDay ? [now.quota, next.quota] : [now.daily, next.daily];
    return `<div class="between"><span class="muted">${text}${perDay ? '每天能花' : '日常'}</span><span class="n"><span class="muted">${formatAmount(a)} → </span><span class="strong ${b < a ? 'amber' : 'green'}">${formatAmount(b)}</span></span></div>`;
  }

  const buttonsHtml = () => (twoWays()
    ? '<div class="grid2"><button class="btn primary" data-action="this" style="font-size:16px">只改這期</button><button class="btn outline" data-action="always" style="font-size:16px">以後都改</button></div>'
    : '<button class="btn primary" data-action="always">儲存</button>');

  function extraHtml() {
    if (!item) return '';
    const out = [];
    const cur = currentView(data, ctx.today).items.find((i) => i.id === id);
    if (hasOverride) out.push(`<p class="hint">平常每期留 ${formatAmount(itemBase(item))}，只有這期留 ${formatAmount(period.overrides[id])}。</p><button class="btn small" data-action="restore">恢復平常的金額</button>`);
    if (period && item.mode !== 'single' && cur && !cur.auto && cur.remaining > 0 && cur.paid + cur.reserved > 0) {
      out.push(`<button class="btn small" data-action="release" style="margin-top:8px">這期用不到了，剩下的 ${formatAmount(cur.remaining)} 回到日常</button>`);
    }
    if (period && item.settleRemind && canSettle(item) && (period.settleSkipped || []).includes(id)) {
      out.push('<button class="btn small" data-action="unskip" style="margin-top:8px">這期按過「這期不用」，恢復結算提醒</button>');
    }
    // 每年的項目依繳費月份排列，不用調整順序
    if (item.cycle !== 'yearly') out.push('<div class="grid2" style="margin-top:8px"><button class="btn small" data-action="move" data-dir="-1">↑ 往上移</button><button class="btn small" data-action="move" data-dir="1">↓ 往下移</button></div>');
    if (period && hasEntriesIn(data, id, index)) {
      if (item.cycle === 'once') out.push('<p class="hint" style="text-align:center">這期已經有記帳，不能刪除。下一期就會消失。</p>');
      else if (item.endedAfterPeriodId) out.push('<button class="link green center" data-action="unend">下期照常出現</button>');
      else out.push('<p class="hint" style="margin-bottom:0;text-align:center">這期已經有記帳，不能刪除。</p><button class="link red center" data-action="end">下期起不再出現</button>');
    } else out.push(`<button class="link red center" data-action="delete">刪除這個${isSub ? '訂閱' : '項目'}</button>`);
    return out.join('');
  }

  openSheet({
    title: item ? item.name : `新增${isSub ? '訂閱' : '項目'}`,
    html: () => `
      <label class="field" style="margin-top:8px"><span>名稱</span><input class="input" type="text" data-f="name" value="${escapeHtml(f.name)}" autocomplete="off" maxlength="20"></label>
      <label class="field"><span>${f.cycle === 'yearly' ? '全年金額' : '金額'}</span>${amountInput('amount', f.amount)}</label>
      <div class="field"><span>多久一次</span><div class="${isSub ? 'grid2' : 'grid3'}">${chips('cycle', [['period', '每期'], ['yearly', '每年'], ...(isSub ? [] : [['once', '只有這期']])], f.cycle)}</div></div>
      ${f.cycle === 'yearly' ? `<label class="field"><span>哪個月繳</span><select class="input" data-f="dueMonth">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${f.dueMonth === i + 1 ? 'selected' : ''}>${i + 1} 月</option>`).join('')}</select></label><p class="sub">不會先留，繳的時候從存款付</p>` : ''}
      ${f.cycle === 'yearly' ? '' : `<div class="field"><span>怎麼付</span><div class="grid2">${chips('mode', Object.entries(MODE), f.mode)}</div></div>${f.mode === 'auto' ? '<p class="sub">只先留錢，不用記帳，跟分期一樣</p>' : ''}`}
      ${tagField(data.settings.tags, f.tag)}
      ${settleOk() ? `<button class="row" data-action="remind" role="switch" aria-checked="${f.remind}" style="margin-top:12px;border-bottom:0"><span>領薪前提醒我結算</span><span class="switch ${f.remind ? 'on' : ''}"></span></button>` : ''}
      <div id="effect" style="min-height:24px;margin:20px 0 16px;padding-top:14px;border-top:1px solid var(--border);font-size:15px">${effectHtml()}</div>
      <div id="buttons">${buttonsHtml()}</div>
      <div style="margin-top:12px">${extraHtml()}</div>`,
    onInput: (input, sheet) => {
      if (input.dataset.f === 'amount') input.value = digits(input.value, 7);
      if (input.dataset.f === 'dueMonth' || input.dataset.f === 'tag') return;
      f[input.dataset.f] = input.value;
      sheet.el.querySelector('#effect').innerHTML = effectHtml();
      sheet.el.querySelector('#buttons').innerHTML = buttonsHtml();
    },
    onChange: (input) => { if (input.dataset.f === 'dueMonth') f.dueMonth = Number(input.value); else if (input.dataset.f === 'tag') f.tag = readTag(input.value); },
    onClick: (btn, sheet) => {
      const { action, pick, v } = btn.dataset;
      if (pick) { f[pick] = v; sheet.draw(); return; }
      if (action === 'remind') { f.remind = !f.remind; sheet.draw(); return; }
      if (action === 'this' || action === 'always') {
        if (!f.name.trim()) { toast('請填名稱', 'error'); return; }
        ctx.commit((d) => apply(d, action));
      } else if (action === 'unskip') {
        ctx.commit(() => { period.settleSkipped = period.settleSkipped.filter((x) => x !== id); });
      } else if (action === 'restore') {
        ctx.commit(() => { delete period.overrides[id]; });
      } else if (action === 'release') {
        const cur = currentView(data, ctx.today).items.find((i) => i.id === id);
        ctx.commit(() => { period.overrides[id] = releaseAmount(cur); });
        toast(`剩下的 ${formatAmount(cur.remaining)} 回到日常`);
      } else if (action === 'end') {
        ctx.commit(() => { item.endedAfterPeriodId = period.id; });
      } else if (action === 'unend') {
        ctx.commit(() => { item.endedAfterPeriodId = null; });
      } else if (action === 'delete') {
        if (!confirm(`刪除「${item.name}」？${period && item.cycle !== 'yearly' ? '這期先留的錢會回到日常。' : ''}`)) return;
        ctx.commit((d) => {
          d.periods = keepDeletedTag(d.periods, 'items', item);
          d.items = d.items.filter((i) => i.id !== id);
          if (period) { delete period.overrides[id]; delete period.cuts[id]; }
        });
      } else if (action === 'move') {
        moveInList(ctx, currentView(data, ctx.today).items.filter((i) => i.group === group && i.cycle !== 'yearly').map((i) => i.id), id, Number(btn.dataset.dir));
        after();
        return;
      }
      sheet.close();
      after();
    },
  });
}

// 調整順序：依目前看得到的順序交換，再把所有項目重新編號
function moveInList(ctx, visible, id, dir) {
  const i = visible.indexOf(id);
  const j = i + dir;
  if (j < 0 || j >= visible.length) { toast(dir < 0 ? '已經在最上面' : '已經在最下面'); return; }
  ctx.commit((d) => {
    const a = d.items.find((x) => x.id === id);
    const b = d.items.find((x) => x.id === visible[j]);
    [a.order, b.order] = [b.order, a.order];
  });
  toast(dir < 0 ? '已往上移' : '已往下移');
}

// ───────────── 分期 ─────────────

function openInstallment(ctx, id, after) {
  const data = ctx.getData();
  const p = data.periods[data.periods.length - 1];
  const inst = id ? data.installments.find((i) => i.id === id) : null;
  const f = inst ? { name: inst.name, per: String(inst.amountPerPeriod), periods: String(inst.periods), firstMonth: inst.firstMonth, overrides: { ...inst.overrides }, tag: inst.tag ?? null }
    : { name: '', per: '', periods: '', firstMonth: monthOf(p ? p.startDate : ctx.today), overrides: {}, tag: null };
  const monthsHtml = () => {
    const n = Math.min(parseAmount(f.periods) || 0, 120);
    return Array.from({ length: n }, (_, i) => addMonths(f.firstMonth, i))
      .map((m, i) => `<label class="card-row"><span>${m} <span class="sub">第 ${i + 1} 期</span></span><input type="text" inputmode="numeric" data-month="${m}" value="${m in f.overrides ? f.overrides[m] : ''}" placeholder="${escapeHtml(f.per || '0')}"></label>`).join('');
  };
  openSheet({
    title: inst ? inst.name : '新增分期',
    html: () => `
      <p class="hint">分期只先留錢，不用記帳，因為信用卡會自動入帳。</p>
      <label class="field"><span>名稱</span><input class="input" type="text" data-f="name" value="${escapeHtml(f.name)}" autocomplete="off" maxlength="20"></label>
      <div class="grid2"><label class="field"><span>每期金額</span>${amountInput('per', f.per)}</label><label class="field"><span>總期數</span>${amountInput('periods', f.periods)}</label></div>
      <label class="field"><span>第一期月份</span><input class="input n" type="month" data-f="firstMonth" value="${f.firstMonth}"></label>
      ${tagField(data.settings.tags, f.tag)}
      <details style="margin-top:8px"><summary>某個月金額不一樣</summary>${monthsHtml() || '<p class="hint">先填總期數。</p>'}</details>
      <button class="btn primary" data-action="save" style="margin-top:16px">儲存</button>
      ${inst ? '<button class="link red center" data-action="delete" style="margin-top:8px">刪除這筆分期</button>' : ''}`,
    onInput: (input) => {
      const { f: key, month } = input.dataset;
      if (key === 'tag') return;
      if (month) {
        input.value = digits(input.value, 7);
        if (input.value === '') delete f.overrides[month]; else f.overrides[month] = Number(input.value);
      } else {
        if (key === 'per') input.value = digits(input.value, 7);
        if (key === 'periods') input.value = digits(input.value, 3);
        f[key] = input.value;
      }
    },
    // 期數、第一期月份改了，下面的月份清單跟著變
    onChange: (input, sheet) => {
      if (input.dataset.f === 'tag') { f.tag = readTag(input.value); return; }
      if (input.dataset.month || input.dataset.f === 'name') return;
      const box = sheet.el.querySelector('details');
      if (/^\d{4}-\d{2}$/.test(f.firstMonth)) box.innerHTML = `<summary>某個月金額不一樣</summary>${monthsHtml()}`;
    },
    onClick: (btn, sheet) => {
      if (btn.dataset.action === 'delete') {
        if (!confirm(`刪除分期「${inst.name}」？這期先留的錢會回到日常。`)) return;
        ctx.commit((d) => { d.periods = keepDeletedTag(d.periods, 'installments', inst); d.installments = d.installments.filter((i) => i.id !== id); });
      } else {
        const per = parseAmount(f.per);
        const n = parseAmount(f.periods);
        if (!f.name.trim() || per === null || !n || !/^\d{4}-(0[1-9]|1[0-2])$/.test(f.firstMonth)) { toast('名稱、每期金額、總期數、第一期月份都要填', 'error'); return; }
        const last = addMonths(f.firstMonth, n - 1);
        const overrides = Object.fromEntries(Object.entries(f.overrides).filter(([m]) => m >= f.firstMonth && m <= last));
        const values = { name: f.name.trim(), amountPerPeriod: per, periods: n, firstMonth: f.firstMonth, overrides };
        ctx.commit((d) => { const x = inst || { id: newId() }; Object.assign(x, values); setTag(x, f.tag); if (!inst) d.installments.push(x); });
        if (isInstallmentFinished({ ...values }, monthOf(p ? p.startDate : ctx.today))) toast('這筆分期已經繳完，不會顯示');
      }
      sheet.close();
      after();
    },
  });
}
