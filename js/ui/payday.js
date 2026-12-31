// 薪水進來：開始新的一期（SPEC 3.1，設計圖 6）

import { closingRest, closingSettle, startPeriod, startDateProblem, defaultNextPayDate, currentView, parseAmount, addDays, isValidDate, formatAmount } from '../calc.js';
import { newId } from '../storage.js';
import { escapeHtml, money, dateBox, chips, amountInput, digits, toast, blurOnEnter } from './dom.js';

export function renderPayday(el, ctx) {
  const data = ctx.getData();
  const usual = data.settings.usualSalary;
  const last = data.periods[data.periods.length - 1] || null;
  const f = { salary: usual ? String(usual) : '', extraTo: 'savings', start: ctx.today, next: defaultNextPayDate(ctx.today, data.settings.payDay), nextEdited: false, rest: {}, settle: {} };

  const problem = () => startDateProblem(f.start, ctx.today, data.periods) || (f.next <= f.start ? '下次領薪日要晚於入帳日' : null);
  const canClose = () => !!last && !startDateProblem(f.start, ctx.today, data.periods);
  const settle = () => (canClose() ? closingSettle(data, f.start) : []);
  // 要填結算金額的項目，不再另外問「匯了嗎」
  const rest = () => { const ids = settle().map((s) => s.id); return canClose() ? closingRest(data, f.start).filter((r) => !ids.includes(r.id)) : []; };
  const input = (id) => ({
    id, salary: parseAmount(f.salary || '0') || 0, extraTo: f.extraTo, startDate: f.start, nextPayDate: f.next,
    rest: Object.fromEntries(rest().map((r) => [r.id, f.rest[r.id] || 'paid'])),
    settle: Object.fromEntries(settle().map((s) => [s.id, parseAmount(f.settle[s.id] || '0') || 0])), makeId: newId, nowIso: ctx.nowIso(),
  });

  // 比平常多：問放哪裡（還沒設定平常的薪水時不問）
  const extraHtml = () => {
    const more = usual ? (parseAmount(f.salary || '0') || 0) - usual : 0;
    return more > 0 ? `<div class="muted" style="margin-top:14px;font-size:15px">比平常多 ${money(more)}，放哪裡？</div><div class="grid2" style="margin-top:8px">${chips('extraTo', [['savings', '存款'], ['daily', '日常']], f.extraTo)}</div>` : '';
  };
  const resultHtml = () => {
    if (problem()) return `<p class="error">${problem()}</p>`;
    const v = currentView(startPeriod(data, input('preview')), f.start);
    const perDay = Math.floor(v.daily / v.totalDays);
    return `<div class="between"><span class="muted">這期 <span class="n">${v.totalDays}</span> 天，${v.daily < 0 ? '日常不夠' : '每天能花'}</span><span class="n strong ${v.daily < 0 ? 'red' : 'green'}" style="font-size:28px">${formatAmount(v.daily < 0 ? -v.daily : perDay)}</span></div>`;
  };
  const draw = () => {
    el.innerHTML = `
    <div class="page full">
      <div class="top"><h1>薪水進來</h1><button class="link" data-action="cancel">取消</button></div>
      <label class="field"><span style="color:var(--text);font-size:16px">這次入帳的薪水</span>${amountInput('salary', f.salary)}<span class="hint" style="margin:8px 0 0;font-size:14px">只填這次領到的，不是戶頭總額</span></label>
      <div id="extra">${extraHtml()}</div>
      <div class="grid2" style="margin-top:24px">
        <div>哪天進來<div style="margin-top:8px">${dateBox('start', f.start, { min: last ? addDays(last.startDate, 1) : '', max: ctx.today, label: '哪天進來' })}</div></div>
        <div>下次領薪日<div style="margin-top:8px">${dateBox('next', f.next, { min: addDays(f.start, 1), label: '下次領薪日' })}</div></div>
      </div>
      <p class="hint">遇到假日會提早，記得改。</p>
      ${rest().map((r) => `<div class="card" style="margin-top:16px"><div>上一期${escapeHtml(r.name)}還剩 ${money(r.remaining)}，匯了嗎？</div><div class="grid2" style="margin-top:12px">${chips(`rest:${r.id}`, [['paid', '匯了，記上一期'], ['keep', '沒匯，留存款']], f.rest[r.id] || 'paid')}</div></div>`).join('')}
      ${settle().map((s) => `<label class="card" style="display:block;margin-top:16px"><span>上一期${escapeHtml(s.name)}結算多少？</span><span class="hint" style="display:block;margin:4px 0 10px">記在上一期最後一天。還沒結算可以留空</span>${amountInput(`settle:${s.id}`, f.settle[s.id] || '', '可以不填')}</label>`).join('')}
      <div class="bottom"><div id="result">${resultHtml()}</div><button class="btn primary" data-action="start" style="margin-top:14px">開始新的一期</button></div>
    </div>`;
  };

  blurOnEnter(el);
  el.addEventListener('input', (e) => {
    const key = e.target.dataset.f || '';
    if (key.startsWith('settle:')) { f.settle[key.slice(7)] = e.target.value = digits(e.target.value, 7); return; }
    if (key !== 'salary') return;
    f.salary = e.target.value = digits(e.target.value);
    el.querySelector('#extra').innerHTML = extraHtml();
    el.querySelector('#result').innerHTML = resultHtml();
  });
  el.addEventListener('change', (e) => {
    const { f: key } = e.target.dataset;
    if ((key !== 'start' && key !== 'next') || !isValidDate(e.target.value)) return;
    f[key] = e.target.value;
    if (key === 'next') f.nextEdited = true;
    else if (!f.nextEdited) f.next = defaultNextPayDate(f.start, data.settings.payDay);
    draw();
  });
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action], [data-pick]');
    if (!btn) return;
    const { action, pick, v } = btn.dataset;
    if (pick) {
      if (pick === 'extraTo') f.extraTo = v; else f.rest[pick.slice(5)] = v;
      draw();
    } else if (action === 'cancel') ctx.go('home');
    else if (action === 'start') {
      if (problem()) { toast(problem(), 'error'); return; }
      if (!f.salary) { toast('請填這次入帳的薪水', 'error'); return; }
      ctx.replace(startPeriod(data, input(newId())));
      toast('新的一期開始了');
      ctx.go('home');
    }
  });
  draw();
}
