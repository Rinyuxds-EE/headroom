// 對帳頁（SPEC 3.5、4.2）
// 新的對帳：結束上一期（存計畫快照），開始新的一期
// 重新編輯：只能改最近一次對帳的數字，不改變開始時間和薪水月份

import {
  formatAmount, parseAmount, calcPlan, calcCheck, paidAddBack, isLateCheck, itemMonthly, installmentAmount,
  defaultSalaryMonth, canUseSalaryMonth, usedSalaryMonths, reuseSalaryMonth, tripStatus, planSnapshot,
  compareCheck, addMonths, monthOf, periodSalary, checkDates,
} from '../calc.js';
import { newId } from '../storage.js';
import { escapeHtml, toast, openSheet, amountInputHtml } from './dom.js';
import { readAmount } from './plan.js';

export function renderCheck(root, ctx, editMode) {
  const data = ctx.getData();
  const el = document.createElement('div');
  root.replaceChildren(el);

  const last = data.periods[data.periods.length - 1] || null;
  if (editMode && !last) { ctx.go('check'); return; }
  if (!editMode && tripStatus(data).state === 'active') {
    el.innerHTML = `
      <div class="page no-tabbar">
        <div class="top"><h1>對帳</h1><button class="link" data-action="later">返回</button></div>
        <p class="muted" style="margin-top:24px">出差中不能對帳。回來後按「我回來了」，再來對帳。</p>
      </div>`;
    el.querySelector('[data-action="later"]').addEventListener('click', () => ctx.go('home'));
    return;
  }

  // 表單狀態
  const reuse = reuseSalaryMonth(data);
  const used = usedSalaryMonths(data);
  const form = editMode
    ? {
      salaryMonth: last.salaryMonth,
      salary: periodSalary(data, last),
      bank: String(last.check.bank),
      bill: String(last.check.bill),
      paid: new Set(last.check.paidIds),
    }
    : {
      salaryMonth: defaultSalaryMonth(ctx.today, used, reuse),
      salary: data.settings.defaultSalary,
      bank: '',
      bill: '',
      paid: new Set(),
    };
  const checkDate = editMode ? last.checkDate : ctx.today;
  const prevPeriod = editMode ? data.periods[data.periods.length - 2] : last;
  const prevNet = prevPeriod ? prevPeriod.check.debt - prevPeriod.check.saved : null;

  // 「已經轉出去」可以勾的項目；晚超過 3 天時，訂閱和分期也列進來
  const paidOptions = () => {
    const fixed = data.fixedExpenses.slice().sort((a, b) => a.order - b.order).map((f) => ({ id: f.id, name: f.name, amount: itemMonthly(f) }));
    if (!isLateCheck(form.salaryMonth, data.settings.checkDay, checkDate)) return { late: false, items: fixed };
    const subs = data.subscriptions.slice().sort((a, b) => a.order - b.order).map((f) => ({ id: f.id, name: f.name, amount: itemMonthly(f) }));
    const inst = data.installments.filter((i) => installmentAmount(i, form.salaryMonth) > 0)
      .map((i) => ({ id: i.id, name: i.name, amount: installmentAmount(i, form.salaryMonth) }));
    return { late: true, items: [...fixed, ...subs, ...inst] };
  };

  const compute = () => {
    const plan = calcPlan({
      salary: form.salary,
      extraIncome: editMode ? last.extraIncome : [],
      fixedExpenses: data.fixedExpenses,
      subscriptions: data.subscriptions,
      installments: data.installments,
      familyMeal: data.settings.familyMeal,
      salaryMonth: form.salaryMonth,
    });
    const ids = paidOptions().items.map((x) => x.id).filter((id) => form.paid.has(id));
    const paidAmount = paidAddBack(ids, { fixedExpenses: data.fixedExpenses, subscriptions: data.subscriptions, installments: data.installments, salaryMonth: form.salaryMonth });
    const bank = parseAmount(form.bank);
    const bill = form.bill.trim() === '' ? 0 : parseAmount(form.bill);
    const r = calcCheck({ plan, salaryMonth: form.salaryMonth, checkDay: data.settings.checkDay, checkDate, bank: bank ?? 0, bill: bill ?? 0, paidAmount });
    return { r, ids, paidAmount, bank, bill, plan };
  };

  const resultHtml = () => {
    const { r, bank } = compute();
    if (!r.ok) {
      return `<div class="label-15 red">這個薪水月份的下次對帳日（${r.next}）已經過了，請改選下一個月份。</div>`;
    }
    if (bank === null) return '<div class="label-15">填戶頭餘額後，這裡會算出結果。</div>';
    const net = r.debt - r.saved;
    const cmp = compareCheck(prevNet, net);
    return `
      <div class="label-15">${r.debt > 0 ? '已預支' : '沒有預支，存下'}</div>
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:4px;gap:12px">
        <span class="n big ${r.debt > 0 ? 'amber' : 'green'}">${formatAmount(r.debt > 0 ? r.debt : r.saved)}</span>
        ${cmp ? `<span style="font-size:15px;color:${cmp.good ? 'var(--green)' : 'var(--red)'}">${escapeHtml(cmp.text)}</span>` : ''}
      </div>
      <div class="hint n">手上 ${formatAmount(r.have)}／該有 ${formatAmount(r.target)}</div>`;
  };

  const draw = () => {
    const opts = paidOptions();
    el.innerHTML = `
      <div class="page no-tabbar check">
        <div class="top"><h1>${editMode ? '重新編輯對帳' : '對帳'}</h1><button class="link" data-action="later">${editMode ? '取消' : '晚點再說'}</button></div>
        <div class="label-15" style="line-height:1.5;margin-top:4px">${editMode
          ? '只能修改打錯的數字，不會改變這一期開始的時間。'
          : '薪水進來、帳單也出來後，挑一天填。<br>先照 Google Sheet 跟姐姐結清，再填餘額。'}</div>
        <button class="row-btn" data-action="salary" style="margin-top:16px">
          <span>${Number(form.salaryMonth.slice(5))} 月薪水<span class="sub">${form.salaryMonth}</span></span>
          <span class="n">${formatAmount(form.salary)} ›</span>
        </button>
        <label class="field" style="margin-top:24px"><span class="field-label">戶頭餘額</span>
          ${amountInputHtml('data-f="bank"', form.bank)}</label>
        <label class="field" style="margin-top:24px"><span class="field-label">剛出的帳單金額<small>出帳後又刷的也加進來</small></span>
          ${amountInputHtml('data-f="bill"', form.bill, '0')}</label>
        <div class="field" style="margin-top:24px">
          <span class="field-label">${opts.late ? '已經付掉或刷掉的' : '領薪後已經轉出去的'}<small>不在上面的餘額裡了</small></span>
          ${opts.items.length === 0 ? '<p class="hint">沒有固定支出。</p>' : `<div class="chips">
            ${opts.items.map((x) => `<button class="chip" data-action="paid" data-id="${escapeHtml(x.id)}" aria-pressed="${form.paid.has(x.id)}">${escapeHtml(x.name)}</button>`).join('')}
          </div>`}
        </div>
        <div class="result" id="check-result">${resultHtml()}</div>
        <button class="btn btn-primary" data-action="done">完成</button>
      </div>`;
  };

  const updateResult = () => {
    const box = el.querySelector('#check-result');
    if (box) box.innerHTML = resultHtml();
  };

  el.addEventListener('input', (e) => {
    const f = e.target.dataset.f;
    if (f === 'bank' || f === 'bill') {
      e.target.value = e.target.value.replace(/[^\d]/g, '').slice(0, 7);
      form[f] = e.target.value;
      updateResult();
    }
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
  });

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'later') {
      ctx.go(editMode ? 'debt' : 'home');
    } else if (action === 'paid') {
      const id = btn.dataset.id;
      if (form.paid.has(id)) form.paid.delete(id); else form.paid.add(id);
      btn.setAttribute('aria-pressed', String(form.paid.has(id)));
      updateResult();
    } else if (action === 'salary') {
      openSalarySheet();
    } else if (action === 'done') {
      finish();
    }
  });

  // 薪水月份和這次的實際薪水
  function openSalarySheet() {
    const thisMonth = monthOf(ctx.today);
    const months = [];
    for (let i = -3; i <= 1; i += 1) {
      const m = addMonths(thisMonth, i);
      if (canUseSalaryMonth(m, used, reuse) || m === form.salaryMonth) months.push(m);
    }
    openSheet({
      title: '這次的薪水',
      html: () => `
        <label class="field"><span class="field-label">實際薪水</span>${amountInputHtml('data-f="salary"', form.salary)}</label>
        <div class="field"><span class="field-label">薪水月份</span>
          ${editMode ? `<p class="muted">${form.salaryMonth}（重新編輯時不能改）</p>` : `<div class="chips">
            ${months.map((m) => `<button class="chip" data-action="month" data-m="${m}" aria-pressed="${m === form.salaryMonth}">${Number(m.slice(5))} 月</button>`).join('')}
          </div>
          <p class="hint">已經對過帳的月份不能再選${reuse ? '（出差回來時，同一個月份可以再開一期）' : ''}。預計下次對帳日：${checkDates(form.salaryMonth, data.settings.checkDay).next}</p>`}
        </div>`,
      onChange: (input, sheet) => {
        if (input.dataset.f !== 'salary') return;
        const n = readAmount(input, form.salary);
        if (n === null) return;
        form.salary = n;
        sheet.rerender();
      },
      onClick: (b, sheet) => {
        if (b.dataset.action !== 'month') return;
        form.salaryMonth = b.dataset.m;
        sheet.rerender();
      },
      onClose: () => {
        // 薪水月份改了，勾選清單可能不同（晚對帳時會加入訂閱和分期）
        const keep = new Set(paidOptions().items.map((x) => x.id));
        form.paid = new Set([...form.paid].filter((id) => keep.has(id)));
        draw();
      },
    });
  }

  function finish() {
    const { r, ids, paidAmount, bank, bill } = compute();
    if (bank === null) { toast('請填戶頭餘額', 'error'); return; }
    if (bill === null) { toast('帳單金額要是 0 以上的整數', 'error'); return; }
    if (!r.ok) { toast('這個薪水月份的對帳日已經過了，請改選下一個月份', 'error'); return; }
    if (!editMode && !canUseSalaryMonth(form.salaryMonth, used, reuse)) { toast('這個薪水月份已經對過帳了', 'error'); return; }

    const check = { bank, bill, paidIds: ids, paidAmount, have: r.have, target: r.target, debt: r.debt, saved: r.saved, N: r.N, D: r.D };
    const salary = form.salary === data.settings.defaultSalary ? null : form.salary;

    if (editMode) {
      ctx.commit((d) => {
        const p = d.periods[d.periods.length - 1];
        p.salary = salary;
        p.check = check;
        if (r.debt === 0) d.settings.payback = null;
      });
      toast('已更新對帳');
    } else {
      ctx.commit((d) => {
        // 結束上一期：存下當時的計畫（4.5）
        if (d.periods.length > 0) {
          const idx = d.periods.length - 1;
          d.periods[idx].plan = planSnapshot(d, idx);
        }
        d.periods.push({
          id: newId(),
          salaryMonth: form.salaryMonth,
          checkAt: ctx.nowIso(),
          checkDate,
          nextCheckDate: r.next,
          salary,
          extraIncome: [],
          check,
          paused: false,
          plan: null,
        });
        // 預支歸零時，每期補回重設為全額
        if (r.debt === 0) d.settings.payback = null;
      });
      toast('對帳完成，新的一期明天開始');
    }
    ctx.go('debt');
  }

  draw();
}
