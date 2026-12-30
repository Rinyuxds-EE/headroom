// 預支頁（SPEC 3.7）：有預支時看歸零進度、調整每期補回；沒有預支時看存下

import {
  formatAmount, currentDebt, periodCanSpend, zeroMonth, stepPayback, debtBars, savedBars, shortDate,
  tripStatus, entriesOfPeriod, periodDailyAverage,
} from '../calc.js';
import { escapeHtml, toast } from './dom.js';

export function renderDebt(root, ctx) {
  const el = document.createElement('div');
  root.replaceChildren(el);
  const draw = () => { el.innerHTML = pageHtml(ctx); };

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const data = ctx.getData();
    const action = btn.dataset.action;
    if (action === 'check') {
      if (tripStatus(data).state === 'active') { toast('回來後再對帳'); return; }
      ctx.go('check');
    } else if (action === 'edit-check') {
      ctx.go('check-edit');
    } else if (action === 'less' || action === 'more') {
      const debt = currentDebt(data);
      const next = stepPayback(data.settings.payback, debt, action === 'more' ? 1 : -1);
      ctx.commit((d) => { d.settings.payback = next; });
      draw();
    }
  });
  draw();
}

function pageHtml(ctx) {
  const data = ctx.getData();
  const head = `<div class="top"><h1>預支</h1><button class="link green" data-action="check">去對帳</button></div>`;
  if (data.periods.length === 0) {
    return `<div class="page">${head}
      <p class="muted" style="margin-top:24px">還沒對過帳。薪水進來、帳單也出來後，做第一次對帳。</p>
      <button class="btn btn-primary" data-action="check" style="margin-top:16px">去對帳</button></div>`;
  }

  const index = data.periods.length - 1;
  const period = data.periods[index];
  const debt = currentDebt(data);
  const cs = periodCanSpend(data, index);
  const checks = data.periods.map((p) => ({ salaryMonth: p.salaryMonth, net: p.check.debt - p.check.saved }));
  const lastRow = `
    <button class="last-check" data-action="edit-check">
      <span>${shortDate(period.checkDate)} 對帳</span>
      <span class="n">手上 ${formatAmount(period.check.have)}／該有 ${formatAmount(period.check.target)} ›</span>
    </button>`;

  if (debt <= 0) {
    const bars = savedBars(checks);
    const max = Math.max(1, ...bars.map((b) => Math.abs(b.net)));
    const desc = bars.map((b) => `${Number(b.month.slice(5))} 月${b.net > 0 ? `預支 ${formatAmount(b.net)}` : `存下 ${formatAmount(-b.net)}`}`).join('，');
    return `<div class="page">${head}
      <div style="margin-top:16px">
        <div class="label-15">沒有預支，存下</div>
        <div class="n debt-big green">${formatAmount(period.check.saved)}</div>
        <div style="font-size:17px;margin-top:4px">不會算進可以花的錢</div>
      </div>
      <div class="bars" style="grid-template-columns:repeat(7,minmax(0,1fr));gap:10px" role="img" aria-label="${escapeHtml(desc)}">
        ${bars.map((b) => `
          <div class="col">
            <div style="width:100%;height:130px;display:flex;align-items:flex-end;border-bottom:2px solid var(--text-secondary)">
              <div style="width:100%;height:${b.net < 0 ? Math.round((-b.net / max) * 130) : 0}px;background:var(--green)"></div></div>
            <div style="width:100%;height:74px"><div style="height:${b.net > 0 ? Math.round((b.net / max) * 74) : 0}px;background:var(--amber)"></div></div>
            <div class="m">${Number(b.month.slice(5))}</div>
          </div>`).join('')}
      </div>
      <div class="legend"><span><i style="background:var(--green)"></i>存下</span><span><i style="background:var(--amber)"></i>預支</span></div>
      <div style="margin-top:28px">${lastRow}</div>
    </div>`;
  }

  const zm = zeroMonth(period.salaryMonth, debt, cs.payback);
  const bars = debtBars(checks, period.salaryMonth, debt, cs.payback);
  const max = Math.max(1, debt, ...bars.map((b) => b.value));
  const desc = bars.map((b) => `${Number(b.month.slice(5))} 月${b.kind === 'none' ? '沒有對帳' : `${b.kind === 'plan' ? '預計' : '實際'} ${formatAmount(b.value)}`}`).join('，');
  const entries = entriesOfPeriod(data.entries, data.periods, index);
  const showDate = data.settings.dateBudget > 0 && !entries.some((e) => e.isDate);
  const perDay = periodDailyAverage(cs.canSpend, period.check.D);
  const perDayDate = periodDailyAverage(cs.canSpend, period.check.D, data.settings.dateBudget);

  return `<div class="page">${head}
    <div style="margin-top:16px">
      <div class="label-15">還沒領到的薪水，已經先花了</div>
      <div class="n debt-big amber">${formatAmount(debt)}</div>
      <div style="font-size:17px;margin-top:4px">照這個速度，<span class="green" style="font-weight:600">${zm ? `${Number(zm.slice(5))} 月歸零` : '—'}</span></div>
    </div>
    <div class="bars" style="grid-template-columns:repeat(11,minmax(0,1fr))" role="img" aria-label="${escapeHtml(desc)}">
      ${bars.map((b) => {
        const h = b.kind === 'none' ? 160 : Math.round((b.value / max) * 160);
        const style = b.kind === 'actual' ? 'background:var(--amber)'
          : b.kind === 'none' ? 'background:#21262d'
            : (b.value > 0 ? 'border:1px dashed var(--amber);border-top:0' : '');
        return `
          <div class="col">
            <div style="width:100%;height:168px;border-top:2px solid var(--text-secondary)"><div style="height:${h}px;${style}"></div></div>
            <div class="m" style="${b.kind === 'plan' && b.value === 0 ? 'color:var(--green)' : ''}">${Number(b.month.slice(5))}</div>
          </div>`;
      }).join('')}
    </div>
    <div class="legend">
      <span><i style="background:var(--amber)"></i>實際</span>
      <span><i style="border:1px dashed var(--amber)"></i>預計</span>
      <span><i style="background:#30363d"></i>沒有對帳</span>
    </div>
    <div class="card stepper" style="margin-top:28px">
      <div><div class="label">每期補回</div><div class="n" style="font-size:26px;font-weight:600;margin-top:2px">${formatAmount(cs.payback)}</div></div>
      <div style="display:flex;gap:8px">
        <button data-action="less" aria-label="少補 500">−</button>
        <button data-action="more" aria-label="多補 500">＋</button>
      </div>
    </div>
    <div class="label-15" style="margin-top:12px">這期每天可花 <span class="n" style="color:var(--text)">${formatAmount(perDay)}</span>${showDate ? `，有約會 <span class="n" style="color:var(--text)">${formatAmount(perDayDate)}</span>` : ''}</div>
    ${lastRow}
  </div>`;
}
