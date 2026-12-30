// 計畫頁（SPEC 3.2）：每一列都可以點開修改，輸入完自動儲存，立刻影響本期

import {
  formatAmount, parseAmount, itemsTotal, yearlyMonthly, installmentIndex, installmentAmount,
  isInstallmentFinished, periodPlan, periodCanSpend, draftPlan, currentDebt, tripStatus, zeroMonth,
  monthOf, addMonths,
} from '../calc.js';
import { newId } from '../storage.js';
import { escapeHtml, toast, openSheet, amountInputHtml } from './dom.js';
import { openTripSheet } from './trip.js';

// ───────────── 共用 ─────────────

// 讀金額；不合法時恢復原值並提示，回傳 null
export function readAmount(input, current) {
  const n = parseAmount(input.value);
  if (n === null) {
    input.value = current === null || current === undefined ? '' : String(current);
    toast('請輸入 0 以上的整數', 'error');
    return null;
  }
  input.value = String(n);
  return n;
}

function readName(input, current) {
  const name = input.value.trim();
  if (!name) {
    input.value = current;
    toast('名稱不能是空白', 'error');
    return null;
  }
  return name;
}

// 目前這一期的薪水月份（還沒對帳時用今天的月份）
function currentSalaryMonth(data, today) {
  const p = data.periods[data.periods.length - 1];
  return p ? p.salaryMonth : monthOf(today);
}

// 計畫頁要顯示的數字
function planNumbers(data, today) {
  const index = data.periods.length - 1;
  if (index < 0) {
    const plan = draftPlan(data, today);
    return { plan, canSpend: plan.pool, payback: 0, debt: 0, salaryMonth: monthOf(today) };
  }
  const plan = periodPlan(data, index);
  const cs = periodCanSpend(data, index);
  return { plan, canSpend: cs.canSpend, payback: cs.payback, debt: currentDebt(data), salaryMonth: data.periods[index].salaryMonth };
}

function installmentSummary(data, salaryMonth) {
  const active = data.installments.filter((inst) => !isInstallmentFinished(inst, salaryMonth));
  if (active.length === 0) return '沒有分期';
  if (active.length === 1) {
    const k = installmentIndex(active[0], salaryMonth);
    return k ? `1 項，第 ${k} 期，共 ${active[0].periods} 期` : `1 項，${Number(active[0].firstMonth.slice(5))} 月開始`;
  }
  return `${active.length} 項`;
}

// ───────────── 頁面 ─────────────

export function renderPlan(root, ctx) {
  const el = document.createElement('div');
  root.replaceChildren(el);
  const draw = () => { el.innerHTML = pageHtml(ctx); };

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const after = draw;
    switch (btn.dataset.action) {
      case 'settings': ctx.go('settings'); break;
      case 'income': openIncomeSheet(ctx, after); break;
      case 'fixed': openItemsSheet(ctx, 'fixedExpenses', after); break;
      case 'subs': openItemsSheet(ctx, 'subscriptions', after); break;
      case 'inst': openInstallmentsSheet(ctx, after); break;
      case 'meal': openSingleAmountSheet(ctx, 'familyMeal', after); break;
      case 'date': openSingleAmountSheet(ctx, 'dateBudget', after); break;
      case 'payback': ctx.go('debt'); break;
      case 'trip': openTripSheet(ctx, after); break;
      default: break;
    }
  });
  draw();
}

function pageHtml(ctx) {
  const data = ctx.getData();
  const { plan, canSpend, payback, debt, salaryMonth } = planNumbers(data, ctx.today);
  const trip = tripStatus(data).state;
  const zm = zeroMonth(salaryMonth, debt, payback);
  const subNames = data.fixedExpenses.slice().sort((a, b) => a.order - b.order).map((f) => f.name).join('、');
  const hasYearlySub = data.subscriptions.some((s) => s.cycle === 'yearly');

  const segments = [
    [plan.fixed, 'var(--c-fixed)'], [plan.subscriptions, 'var(--c-sub)'], [plan.installments, 'var(--c-inst)'],
    [plan.meal, 'var(--c-meal)'], [payback, 'var(--amber)'], [Math.max(0, canSpend), 'var(--green)'],
  ].filter(([v]) => v > 0);

  const row = (action, color, name, sub, amount, gray = false) => `
    <button class="row-btn tall" data-action="${action}">
      <span class="swatch" style="background:${color}"></span>
      <span class="grow">${escapeHtml(name)}<span class="sub">${escapeHtml(sub)}</span></span>
      <span class="n" style="color:${gray ? 'var(--text-secondary)' : 'var(--text)'}">${gray ? '' : (amount > 0 ? '−' : '')}${formatAmount(amount)} ›</span>
    </button>`;

  return `
  <div class="page">
    <div class="top"><h1>這一期的計畫</h1><button class="link" data-action="settings">備份與設定</button></div>
    <div style="margin-top:16px">
      <div class="label">先留下該付的，剩下可以花</div>
      <div class="n ${canSpend < 0 ? 'red' : 'green'}" style="font-size:40px;line-height:1.2;font-weight:600">${formatAmount(canSpend)}</div>
      <div class="alloc" role="img" aria-label="收入 ${formatAmount(plan.income)} 的分配">
        ${segments.map(([v, c]) => `<div style="flex:${v} 1 0;background:${c}"></div>`).join('')}
      </div>
      ${data.periods.length === 0 ? '<p class="hint" style="margin-top:8px">還沒做第一次對帳，先用預設薪水估算。</p>' : ''}
    </div>
    <div style="margin-top:16px">
      <button class="row-btn" data-action="income"><span>收入</span><span class="n">${formatAmount(plan.income)} ›</span></button>
      ${row('fixed', 'var(--c-fixed)', '固定支出', subNames || '沒有項目', plan.fixed)}
      ${row('subs', 'var(--c-sub)', '會員訂閱', data.subscriptions.length ? `${data.subscriptions.length} 項${hasYearlySub ? '，年繳按月攤' : ''}` : '沒有訂閱', plan.subscriptions)}
      ${row('inst', 'var(--c-inst)', '分期', installmentSummary(data, salaryMonth), plan.installments)}
      ${row('meal', 'var(--c-meal)', '家裡餐費', '先留一筆，照 Google Sheet 結清', plan.meal)}
      ${debt > 0 ? row('payback', 'var(--amber)', '補回預支', zm ? `預計 ${Number(zm.slice(5))} 月歸零` : '', payback) : ''}
      ${row('date', 'var(--pink)', '約會', data.settings.dateBudget > 0 ? '有約會才用，先不扣' : '設 0 就不使用約會功能', data.settings.dateBudget, true)}
    </div>
    <button class="row-btn" data-action="trip" style="border-bottom:0;min-height:64px">
      <span>出差中<span class="sub">不算可花的錢，只留記帳</span></span>
      <span class="switch ${trip !== 'none' ? 'on' : ''}" aria-hidden="true"></span>
    </button>
  </div>`;
}

// ───────────── 收入 ─────────────

function openIncomeSheet(ctx, after) {
  const data = () => ctx.getData();
  const period = () => data().periods[data().periods.length - 1] || null;
  openSheet({
    title: '收入',
    html: () => {
      const d = data();
      const p = period();
      return `
        <label class="field"><span class="field-label">預設薪水</span>
          ${amountInputHtml('data-field="defaultSalary"', d.settings.defaultSalary)}</label>
        ${p ? `
          <label class="field"><span class="field-label">這一期的薪水<small>${Number(p.salaryMonth.slice(5))} 月薪水，留空 = 預設</small></span>
            ${amountInputHtml('data-field="periodSalary"', p.salary, `預設 ${formatAmount(d.settings.defaultSalary)}`)}</label>
          <div class="field"><span class="field-label">這一期的額外收入</span>
            ${p.extraIncome.length === 0 ? '<p class="hint">沒有額外收入。</p>' : ''}
            ${p.extraIncome.map((x) => `
              <div class="item">
                <div class="grid2">
                  <input class="input small" type="text" data-field="extraName" data-id="${escapeHtml(x.id)}" value="${escapeHtml(x.name)}" aria-label="名稱">
                  <input class="input small n" type="text" inputmode="numeric" pattern="[0-9]*" data-field="extraAmount" data-id="${escapeHtml(x.id)}" value="${x.amount}" aria-label="金額">
                </div>
                <div class="actions"><button class="btn btn-small btn-danger" data-action="deleteExtra" data-id="${escapeHtml(x.id)}">刪除</button></div>
              </div>`).join('')}
            <button class="btn btn-small" data-action="addExtra" style="width:100%;margin-top:8px">＋ 新增額外收入</button>
            <p class="hint">額外收入整筆加進這一期可以花的錢（不按天數打折），不會改變已經存好的預支。</p>
          </div>` : '<p class="hint" style="margin-top:16px">做完第一次對帳後，可以設定這一期的薪水和額外收入。</p>'}`;
    },
    onChange: (input, sheet) => {
      const d = data();
      const p = period();
      const field = input.dataset.field;
      if (field === 'defaultSalary') {
        const n = readAmount(input, d.settings.defaultSalary);
        if (n === null) return;
        ctx.commit((x) => { x.settings.defaultSalary = n; });
      } else if (field === 'periodSalary' && p) {
        if (input.value.trim() === '') {
          ctx.commit(() => { p.salary = null; });
        } else {
          const n = readAmount(input, p.salary);
          if (n === null) return;
          ctx.commit(() => { p.salary = n; });
        }
      } else if ((field === 'extraName' || field === 'extraAmount') && p) {
        const item = p.extraIncome.find((x) => x.id === input.dataset.id);
        if (!item) return;
        if (field === 'extraName') {
          const name = readName(input, item.name);
          if (name === null) return;
          ctx.commit(() => { item.name = name; });
        } else {
          const n = readAmount(input, item.amount);
          if (n === null) return;
          ctx.commit(() => { item.amount = n; });
        }
      }
      sheet.rerender();
      after();
    },
    onClick: (btn, sheet) => {
      const p = period();
      if (!p) return;
      if (btn.dataset.action === 'addExtra') {
        ctx.commit(() => { p.extraIncome.push({ id: newId(), name: '額外收入', amount: 0 }); });
      } else if (btn.dataset.action === 'deleteExtra') {
        const item = p.extraIncome.find((x) => x.id === btn.dataset.id);
        if (!item || !confirm(`刪除額外收入「${item.name}」？`)) return;
        ctx.commit(() => { p.extraIncome = p.extraIncome.filter((x) => x.id !== item.id); });
      }
      sheet.rerender();
      after();
    },
    onClose: after,
  });
}

// ───────────── 固定支出、會員訂閱 ─────────────

const LIST_TITLE = { fixedExpenses: '固定支出', subscriptions: '會員訂閱' };

function openItemsSheet(ctx, list, after) {
  const items = () => ctx.getData()[list];
  openSheet({
    title: LIST_TITLE[list],
    html: () => {
      const sorted = items().slice().sort((a, b) => a.order - b.order);
      return `
        ${sorted.length === 0 ? '<p class="hint">還沒有項目。</p>' : ''}
        ${sorted.map((item, i) => `
          <div class="item">
            <div class="grid2">
              <input class="input small" type="text" data-field="itemName" data-id="${escapeHtml(item.id)}" value="${escapeHtml(item.name)}" aria-label="名稱">
              <input class="input small n" type="text" inputmode="numeric" pattern="[0-9]*" data-field="itemAmount" data-id="${escapeHtml(item.id)}" value="${item.amount}" aria-label="金額">
            </div>
            <div class="grid2">
              <select class="input small" data-field="itemCycle" data-id="${escapeHtml(item.id)}" aria-label="週期">
                <option value="monthly" ${item.cycle === 'monthly' ? 'selected' : ''}>每月</option>
                <option value="yearly" ${item.cycle === 'yearly' ? 'selected' : ''}>每年</option>
              </select>
              ${item.cycle === 'yearly' ? `
                <select class="input small" data-field="itemDue" data-id="${escapeHtml(item.id)}" aria-label="繳費月份">
                  ${Array.from({ length: 12 }, (_, k) => k + 1).map((m) => `<option value="${m}" ${item.dueMonth === m ? 'selected' : ''}>${m} 月繳</option>`).join('')}
                </select>` : '<span></span>'}
            </div>
            ${item.cycle === 'yearly' ? `<p class="hint">每期扣 ${formatAmount(yearlyMonthly(item.amount))}（全額 ${formatAmount(item.amount)}，按月攤提）</p>` : ''}
            <div class="actions">
              <button class="btn btn-small icon-btn" data-action="moveItem" data-dir="-1" data-id="${escapeHtml(item.id)}" aria-label="上移" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button class="btn btn-small icon-btn" data-action="moveItem" data-dir="1" data-id="${escapeHtml(item.id)}" aria-label="下移" ${i === sorted.length - 1 ? 'disabled' : ''}>↓</button>
              <button class="btn btn-small btn-danger" data-action="deleteItem" data-id="${escapeHtml(item.id)}">刪除</button>
            </div>
          </div>`).join('')}
        <button class="btn btn-small" data-action="addItem" style="width:100%;margin-top:8px">＋ 新增${LIST_TITLE[list]}</button>
        <p class="hint">每期合計 <span class="n">${formatAmount(itemsTotal(items()))}</span></p>`;
    },
    onChange: (input, sheet) => {
      const item = items().find((x) => x.id === input.dataset.id);
      if (!item) return;
      const field = input.dataset.field;
      if (field === 'itemName') {
        const name = readName(input, item.name);
        if (name === null) return;
        ctx.commit(() => { item.name = name; });
      } else if (field === 'itemAmount') {
        const n = readAmount(input, item.amount);
        if (n === null) return;
        ctx.commit(() => { item.amount = n; });
      } else if (field === 'itemCycle') {
        const cycle = input.value === 'yearly' ? 'yearly' : 'monthly';
        ctx.commit(() => { item.cycle = cycle; item.dueMonth = cycle === 'yearly' ? (item.dueMonth || 1) : null; });
      } else if (field === 'itemDue') {
        const due = Number(input.value);
        ctx.commit(() => { item.dueMonth = due; });
      }
      sheet.rerender();
      after();
    },
    onClick: (btn, sheet) => {
      const action = btn.dataset.action;
      if (action === 'addItem') {
        const maxOrder = items().reduce((m, f) => Math.max(m, f.order), -1);
        const id = newId();
        ctx.commit((d) => { d[list].push({ id, name: list === 'subscriptions' ? '新訂閱' : '新項目', amount: 0, cycle: 'monthly', dueMonth: null, order: maxOrder + 1 }); });
        sheet.rerender();
        const input = sheet.el.querySelector(`[data-field="itemName"][data-id="${CSS.escape(id)}"]`);
        if (input) { input.focus(); input.select(); }
      } else if (action === 'moveItem') {
        const sorted = items().slice().sort((a, b) => a.order - b.order);
        const i = sorted.findIndex((x) => x.id === btn.dataset.id);
        const j = i + Number(btn.dataset.dir);
        if (i < 0 || j < 0 || j >= sorted.length) return;
        [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
        ctx.commit(() => { sorted.forEach((f, k) => { f.order = k; }); });
        sheet.rerender();
      } else if (action === 'deleteItem') {
        const item = items().find((x) => x.id === btn.dataset.id);
        if (!item || !confirm(`刪除${LIST_TITLE[list]}「${item.name}」？`)) return;
        ctx.commit((d) => { d[list] = d[list].filter((x) => x.id !== item.id); });
        sheet.rerender();
      }
      after();
    },
    onClose: after,
  });
}

// ───────────── 家裡餐費、約會 ─────────────

const SINGLE = {
  familyMeal: { title: '家裡餐費', hint: '每期先留多少，用來跟姐姐結清（照家庭 Google Sheet）。' },
  dateBudget: { title: '約會', hint: '有約會時預計花多少。平常不扣，首頁可以選「有約會」先保留。設 0 就不使用約會功能。' },
};

function openSingleAmountSheet(ctx, key, after) {
  openSheet({
    title: SINGLE[key].title,
    html: () => `
      <label class="field"><span class="field-label">金額</span>${amountInputHtml(`data-field="${key}"`, ctx.getData().settings[key])}</label>
      <p class="hint">${SINGLE[key].hint}</p>`,
    onChange: (input, sheet) => {
      const n = readAmount(input, ctx.getData().settings[key]);
      if (n === null) return;
      ctx.commit((d) => { d.settings[key] = n; });
      sheet.rerender();
      after();
    },
    onClose: after,
  });
}

// ───────────── 分期（SPEC 3.4） ─────────────

function openInstallmentsSheet(ctx, after) {
  const month = () => currentSalaryMonth(ctx.getData(), ctx.today);
  openSheet({
    title: '分期',
    html: () => {
      const active = ctx.getData().installments.filter((inst) => !isInstallmentFinished(inst, month()));
      return `
        ${active.length === 0 ? '<p class="hint">沒有還沒繳完的分期。</p>' : ''}
        ${active.map((inst) => {
          const k = installmentIndex(inst, month());
          return `
            <button class="row-btn" data-action="editInst" data-id="${escapeHtml(inst.id)}">
              <span class="grow">${escapeHtml(inst.name)}<span class="sub">${k ? `第 ${k} 期，共 ${inst.periods} 期` : `${inst.firstMonth} 開始，共 ${inst.periods} 期`}</span></span>
              <span class="n">${formatAmount(k ? installmentAmount(inst, month()) : inst.amountPerPeriod)} ›</span>
            </button>`;
        }).join('')}
        <button class="btn btn-small" data-action="addInst" style="width:100%;margin-top:12px">＋ 新增分期</button>`;
    },
    onClick: (btn, sheet) => {
      if (btn.dataset.action === 'addInst') {
        openInstallmentAdd(ctx, null, () => { sheet.rerender(); after(); });
      } else if (btn.dataset.action === 'editInst') {
        openInstallmentEdit(ctx, btn.dataset.id, () => { sheet.rerender(); after(); });
      }
    },
    onClose: after,
  });
}

// 新增分期（計畫頁和「記一筆 → 這筆是分期」共用）。total：帶入的總額
export function openInstallmentAdd(ctx, total, onSaved) {
  const form = {
    total: total || '',
    periods: '',
    per: '',
    perEdited: false,
    name: '',
    firstMonth: currentSalaryMonth(ctx.getData(), ctx.today),
  };
  const autoPer = () => {
    const t = parseAmount(form.total);
    const n = parseAmount(form.periods);
    if (!form.perEdited && t && n) form.per = String(Math.round(t / n));
  };
  let saved = false;
  openSheet({
    title: '新增分期',
    html: () => `
      <label class="field"><span class="field-label">總額</span>${amountInputHtml('data-f="total"', form.total)}</label>
      <label class="field"><span class="field-label">期數</span>${amountInputHtml('data-f="periods"', form.periods, '例如 6')}</label>
      <label class="field"><span class="field-label">每期金額<small>自動算 round(總額 ÷ 期數)，可以改</small></span>${amountInputHtml('data-f="per"', form.per)}</label>
      <label class="field"><span class="field-label">名稱</span><input class="input" type="text" data-f="name" value="${escapeHtml(form.name)}" placeholder="例如：手機"></label>
      <label class="field"><span class="field-label">第一期月份</span><input class="input n" type="month" data-f="firstMonth" value="${form.firstMonth}"></label>
      <button class="btn btn-primary" data-action="saveInst" style="margin-top:20px">儲存分期</button>`,
    onChange: (input, sheet) => {
      const f = input.dataset.f;
      if (!f) return;
      form[f] = input.value.trim();
      if (f === 'per') form.perEdited = form.per !== '';
      if (f === 'total' || f === 'periods') autoPer();
      sheet.rerender();
    },
    onClick: (btn, sheet) => {
      if (btn.dataset.action !== 'saveInst') return;
      // 先把還沒觸發 change 的欄位讀進來
      sheet.el.querySelectorAll('[data-f]').forEach((i) => { form[i.dataset.f] = i.value.trim(); });
      autoPer();
      const periods = parseAmount(form.periods);
      const per = parseAmount(form.per);
      if (!periods || periods < 1) { toast('期數至少 1 期', 'error'); return; }
      if (per === null) { toast('每期金額要是 0 以上的整數', 'error'); return; }
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(form.firstMonth)) { toast('第一期月份格式是 YYYY-MM', 'error'); return; }
      const name = form.name || '分期';
      ctx.commit((d) => {
        d.installments.push({ id: newId(), name, amountPerPeriod: per, periods, firstMonth: form.firstMonth, overrides: {} });
      });
      saved = true;
      toast('已新增分期');
      sheet.close();
    },
    onClose: () => { if (onSaved) onSaved(saved); },
  });
}

function openInstallmentEdit(ctx, id, after) {
  const inst = () => ctx.getData().installments.find((x) => x.id === id);
  const month = () => currentSalaryMonth(ctx.getData(), ctx.today);
  openSheet({
    title: '編輯分期',
    html: () => {
      const it = inst();
      if (!it) return '<p class="hint">這筆分期已經刪除。</p>';
      const k = installmentIndex(it, month());
      const ov = it.overrides && month() in it.overrides ? it.overrides[month()] : null;
      return `
        <label class="field"><span class="field-label">名稱</span><input class="input" type="text" data-f="name" value="${escapeHtml(it.name)}"></label>
        <label class="field"><span class="field-label">每期金額</span>${amountInputHtml('data-f="amountPerPeriod"', it.amountPerPeriod)}</label>
        <label class="field"><span class="field-label">總期數</span>${amountInputHtml('data-f="periods"', it.periods)}</label>
        <label class="field"><span class="field-label">第一期月份</span><input class="input n" type="month" data-f="firstMonth" value="${it.firstMonth}"></label>
        ${k ? `<label class="field"><span class="field-label">這期（${Number(month().slice(5))} 月）調整金額<small>留空 = ${formatAmount(it.amountPerPeriod)}</small></span>
          ${amountInputHtml('data-f="override"', ov)}</label>
          <p class="hint">第 ${k} 期，共 ${it.periods} 期；最後一期是 ${addMonths(it.firstMonth, it.periods - 1)}。</p>` : ''}
        <button class="btn btn-danger" data-action="deleteInst" style="margin-top:20px">刪除這筆分期</button>`;
    },
    onChange: (input, sheet) => {
      const it = inst();
      if (!it) return;
      const f = input.dataset.f;
      if (f === 'name') {
        const name = readName(input, it.name);
        if (name === null) return;
        ctx.commit(() => { it.name = name; });
      } else if (f === 'amountPerPeriod') {
        const n = readAmount(input, it.amountPerPeriod);
        if (n === null) return;
        ctx.commit(() => { it.amountPerPeriod = n; });
      } else if (f === 'periods') {
        const n = readAmount(input, it.periods);
        if (n === null) return;
        if (n < 1) { input.value = String(it.periods); toast('期數至少 1 期', 'error'); return; }
        ctx.commit(() => { it.periods = n; });
      } else if (f === 'firstMonth') {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.value)) { input.value = it.firstMonth; toast('月份格式是 YYYY-MM', 'error'); return; }
        ctx.commit(() => { it.firstMonth = input.value; });
      } else if (f === 'override') {
        const m = month();
        if (input.value.trim() === '') {
          ctx.commit(() => { if (it.overrides) delete it.overrides[m]; });
        } else {
          const n = readAmount(input, it.overrides ? it.overrides[m] : null);
          if (n === null) return;
          ctx.commit(() => { it.overrides = it.overrides || {}; it.overrides[m] = n; });
        }
      }
      if (isInstallmentFinished(it, month())) toast(`「${it.name}」已經繳完，會從清單隱藏`);
      sheet.rerender();
    },
    onClick: (btn, sheet) => {
      const it = inst();
      if (btn.dataset.action !== 'deleteInst' || !it) return;
      if (!confirm(`刪除分期「${it.name}」？`)) return;
      ctx.commit((d) => { d.installments = d.installments.filter((x) => x.id !== id); });
      sheet.close();
    },
    onClose: after,
  });
}
