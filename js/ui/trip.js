// 出差（SPEC 3.7）：開始、我回來了（補記還沒付的項目）、取消

import { activeTrip, endTrip, cancelTrip, currentView, homeLists, yearlyPlan, entryDateProblem, defaultOverTo, isValidDate, shortDate } from '../calc.js';
import { newId } from '../storage.js';
import { escapeHtml, money, dateBox, openSheet, toast } from './dom.js';

// 計畫頁的開關、首頁的「我回來了」都從這裡進來
export function openTrip(ctx, after) {
  if (ctx.getData().periods.length === 0) toast('先按「薪水進來」，開始第一期');
  else if (activeTrip(ctx.getData())) openReturn(ctx, after);
  else openStart(ctx, after);
}

function openStart(ctx, after) {
  const { periods, trips } = ctx.getData();
  const min = periods[periods.length - 1].startDate;
  let start = ctx.today;
  openSheet({
    title: '開始出差',
    html: () => `
      <p class="hint">出差時日常只給在家的天數，沒用到的變成存款。領薪、對帳、記帳照常。</p>
      <div class="field"><span>哪天出發（出發當天算出差）</span>${dateBox('start', start, { min, max: ctx.today, label: '哪天出發' })}</div>
      <button class="btn primary" data-action="start" style="margin-top:20px">開始出差</button>`,
    onChange: (input, sheet) => { if (isValidDate(input.value)) start = input.value; sheet.draw(); },
    onClick: (btn, sheet) => {
      const last = trips[trips.length - 1];
      let problem = null;
      if (start > ctx.today) problem = '出發日不能是未來';
      else if (start < min) problem = `出發日要在這一期之內（${shortDate(min)} 之後）`;
      else if (last && start < last.endDate) problem = `上次出差 ${shortDate(last.endDate)} 才回來`;
      if (problem) { toast(problem, 'error'); return; }
      ctx.commit((d) => { d.trips.push({ id: newId(), startDate: start, endDate: null }); });
      sheet.close();
      after();
    },
  });
}

function openReturn(ctx, after) {
  const trip = activeTrip(ctx.getData());
  const view = currentView(ctx.getData(), ctx.today);
  const lists = homeLists(view);
  // 還沒付的項目，加上正在提醒的每年項目（全額）
  const unpaid = [...lists.unpaidPlan, ...lists.unpaidSubs].map((i) => ({ ...i, shown: i.remaining }))
    .concat(yearlyPlan(ctx.getData(), view, ctx.today).due.map((i) => ({ ...i, shown: i.amount })));
  const f = { end: ctx.today, date: ctx.today, checked: new Set() };
  openSheet({
    title: '我回來了',
    html: () => `
      <div class="field"><span>哪天回來（回來當天算在家）</span>${dateBox('end', f.end, { min: trip.startDate, max: ctx.today, label: '哪天回來' })}</div>
      ${unpaid.length ? `
        <div class="list-head"><span>出差時已經付掉的，勾起來補記</span></div>
        <div class="list">${unpaid.map((i) => `<button class="row" data-action="check" data-id="${i.id}" role="checkbox" aria-checked="${f.checked.has(i.id)}"><span><span class="${f.checked.has(i.id) ? 'green' : 'muted'}" style="display:inline-block;width:26px">${f.checked.has(i.id) ? '✓' : '○'}</span>${escapeHtml(i.name)}</span>${money(i.shown)}</button>`).join('')}</div>
        ${f.checked.size ? `<div class="field"><span>補記的日期</span>${dateBox('date', f.date, { min: ctx.getData().periods[0].startDate, max: ctx.today, label: '補記的日期' })}</div>` : ''}` : ''}
      <button class="btn primary" data-action="done" style="margin-top:20px">${f.checked.size ? `回來了，補記 ${f.checked.size} 筆` : '回來了'}</button>
      <button class="link center" data-action="cancel" style="margin-top:8px">取消這次出差（誤按時用）</button>`,
    onChange: (input, sheet) => { if (isValidDate(input.value)) f[input.dataset.f] = input.value; sheet.draw(); },
    onClick: (btn, sheet) => {
      const { action, id } = btn.dataset;
      if (action === 'check') {
        if (f.checked.has(id)) f.checked.delete(id); else f.checked.add(id);
        sheet.draw();
        return;
      }
      if (action === 'cancel') {
        if (!confirm('取消這次出差？每天的額度會恢復成沒出差的樣子，記帳不受影響。')) return;
        ctx.replace(cancelTrip(ctx.getData()));
      } else {
        const problem = f.end < trip.startDate || f.end > ctx.today ? '回來的日期要在出發日到今天之間'
          : (f.checked.size ? entryDateProblem(f.date, ctx.today, ctx.getData().periods) : null);
        if (problem) { toast(problem, 'error'); return; }
        const next = endTrip(ctx.getData(), f.end);
        unpaid.filter((i) => f.checked.has(i.id)).forEach((i) => {
          next.entries.push({ id: newId(), amount: i.shown, date: f.date, note: '', createdAt: ctx.nowIso(), source: 'item', itemId: i.id, tag: null, overTo: defaultOverTo(i) });
        });
        ctx.replace(next);
      }
      sheet.close();
      after();
    },
  });
}
