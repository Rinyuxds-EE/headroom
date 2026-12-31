// 首頁（SPEC 3.4，設計圖 1）

import { currentView, homeState, homeLists, homeReminders, dailyBar, activeTrip, periodEnd, shortDate, weekdayLabel, formatAmount } from '../calc.js';
import { escapeHtml, money, toast } from './dom.js';
import { openTrip } from './trip.js';

let subsOpen = false;

export function renderHome(el, ctx) {
  const draw = () => { el.innerHTML = pageHtml(ctx); };
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, id, amount, to, date } = btn.dataset;
    if (action === 'go') ctx.go(to);
    else if (action === 'pay') ctx.openAdd({ itemId: id, amount: Number(amount) || null, date: date || null });
    else if (action === 'show') ctx.showEntry(id);
    else if (action === 'subs') { subsOpen = !subsOpen; draw(); } else if (action === 'trip') openTrip(ctx, draw);
    else if (action === 'skip-settle') {
      ctx.commit((d) => { const p = d.periods[d.periods.length - 1]; p.settleSkipped = [...(p.settleSkipped || []), id]; });
      draw();
      toast('這期不提醒了。要恢復，到計畫頁點這個項目');
    } else if (action === 'hide-check') {
      ctx.commit((d) => { d.periods[d.periods.length - 1].checkReminderHidden = true; });
      draw();
    }
  });
  draw();
}

function pageHtml(ctx) {
  const data = ctx.getData();
  const [, m, d] = ctx.today.split('-').map(Number);
  const date = `${m} 月 ${d} 日 星期${weekdayLabel(ctx.today)}`;
  if (data.periods.length === 0) return firstHtml(data, date);

  const v = currentView(data, ctx.today);
  const state = homeState(data, v);
  const bar = dailyBar(v);
  const spent = `今天花了 ${money(v.todaySpent)}，${v.lastDay ? '這期最後一天' : `明天起每天 ${money(v.tomorrow)}`}`;
  const main = {
    payday: () => `<div class="big word" style="margin-top:16px">薪水進來了嗎？</div><p class="hint">按下後開始新的一期，每天的額度會重新算。</p><button class="btn primary" data-action="go" data-to="payday">薪水進來了</button>`,
    trip: () => `<div class="big word" style="margin-top:16px">出差中</div><p class="hint">${shortDate(activeTrip(data).startDate)} 出發。領薪、對帳、記帳照常。</p><button class="btn" data-action="trip">我回來了</button>`,
    broke: () => `<div class="muted" style="margin-top:12px;font-size:15px">日常超支</div><div class="n big red">${formatAmount(-v.dailyLeft)}</div><div class="hint">會用到存款</div>`,
    over: () => `<div class="muted" style="margin-top:12px;font-size:15px">今天超過</div><div class="n big red">${formatAmount(-v.todayCan)}</div><div class="hint">${spent}</div>`,
    normal: () => `<div class="muted" style="margin-top:12px;font-size:15px">今天還能花</div><div class="n big green">${formatAmount(v.todayCan)}</div><div class="hint">${spent}</div>`,
  }[state]();

  return `
  <div class="page">
    <div class="top"><h1>${date}</h1>${v.daysLeft > 0 ? `<span class="muted" style="font-size:15px">離領薪 ${money(v.daysLeft)} 天</span>` : ''}</div>
    ${remindersHtml(homeReminders(data, v, ctx.today, ctx.nowMs()), data)}
    ${main}
    <div class="between" style="margin-top:20px"><span>日常還剩</span>${money(v.dailyLeft, `strong ${v.dailyLeft < 0 ? 'red' : ''}`)}</div>
    <div class="bar" role="img" aria-label="日常還剩 ${Math.round(bar.money * 100)}%，日子還剩 ${Math.round(bar.days * 100)}%"><div style="width:${(bar.money * 100).toFixed(1)}%"></div>${state === 'payday' || state === 'trip' ? '' : `<i style="left:calc(${(bar.days * 100).toFixed(1)}% - 1px)"></i>`}</div>
    ${listsHtml(homeLists(v), v)}
  </div>`;
}

function remindersHtml(r, data) {
  const out = r.settle ? [settleHtml(r.settle)] : [];
  r.yearly.forEach((i) => out.push(`<div class="notice"><button data-action="pay" data-id="${i.id}" data-amount="${i.amount}">${Number(i.nextMonth.slice(5))} 月要繳${escapeHtml(i.name)} ${money(i.amount)}，從存款付 ›</button></div>`));
  r.rest.forEach((i) => out.push(`<div class="notice"><button data-action="pay" data-id="${i.id}" data-amount="${i.remaining}">${escapeHtml(i.name)}還剩 ${money(i.remaining)}，今天匯 ›</button></div>`));
  if (r.check) out.push('<div class="notice"><button data-action="go" data-to="check-form">帳單出來了，可以對帳 ›</button><button class="close" data-action="hide-check" aria-label="這期不再提醒">✕</button></div>');
  if (r.backup) out.push(`<div class="notice"><button data-action="go" data-to="settings">${data.settings.lastBackupAt ? '超過 30 天沒備份了' : '還沒備份過'}，去匯出一份 ›</button></div>`);
  return out.join('');
}

// 結算提醒（SPEC 4.6）：點項目 = 記一筆；連結不同時，按鈕加上項目名稱才分得出來
function settleHtml(s) {
  return `<div class="notice settle"><div class="settle-title">該結算 ${s.month} 月了</div>
    ${s.items.map((i) => `<div class="settle-row"><button data-action="pay" data-id="${i.id}" data-date="${s.date || ''}">${escapeHtml(i.name)} ›</button><button class="skip" data-action="skip-settle" data-id="${i.id}" aria-label="${escapeHtml(i.name)}這期不用">這期不用</button></div>`).join('')}
    ${s.links.map((l) => `<a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">打開結算表${s.links.length > 1 ? `（${escapeHtml(l.name)}）` : ''}</a>`).join('')}</div>`;
}

// 先留起來還沒付、已經付了。點一列 = 記帳；點已經付的 = 看那一筆
function listsHtml(l, v) {
  const row = (i, child) => {
    let note = '';
    if (i.mode === 'multi') note = `共 ${formatAmount(i.available)}`;
    if (i.mode === 'rest') note = `${shortDate(periodEnd(v.period))} 匯剩下的`;
    return `<button class="row ${child ? 'child' : ''}" data-action="pay" data-id="${i.id}" data-amount="${i.mode === 'multi' ? '' : i.remaining}"><span>${escapeHtml(i.name)} <span class="sub">${note}</span></span>${money(i.remaining)}</button>`;
  };
  const paidRow = (name, amount, entryId) => `<button class="row dim" data-action="show" data-id="${entryId}"><span><span class="green" style="margin-right:8px">✓</span>${escapeHtml(name)}</span>${money(amount)}</button>`;
  const unpaid = l.unpaidPlan.map((i) => row(i)).join('') + (l.unpaidSubs.length ? `
    <button class="row" data-action="subs" aria-expanded="${subsOpen}"><span>訂閱 <span class="sub">還有 ${l.unpaidSubs.length} 項</span></span><span class="n">${formatAmount(l.subsRemaining)} ${subsOpen ? '⌃' : '⌄'}</span></button>
    ${subsOpen ? l.unpaidSubs.map((i) => row(i, true)).join('') : ''}` : '');
  const lastId = (list) => list[list.length - 1];
  const paid = l.paidPlan.map((i) => paidRow(i.name, i.paid, lastId(i.entryIds))).join('')
    + (l.paidSubs.length ? paidRow('訂閱', l.paidSubs.reduce((s, i) => s + i.paid, 0), lastId(l.paidSubs.flatMap((i) => i.entryIds))) : '');
  return `
    ${unpaid ? `<div class="list-head"><span>先留起來，還沒付</span>${money(l.unpaidTotal)}</div><div class="list">${unpaid}</div>` : ''}
    ${paid ? `<div class="list-head"><span>已經付了</span></div><div class="list">${paid}</div>` : ''}`;
}

// 第一次使用：先填計畫 → 薪水進來
function firstHtml(data, date) {
  const planned = data.settings.usualSalary > 0 || data.items.some((i) => i.amount > 0) || data.installments.length > 0;
  return `
  <div class="page">
    <div class="top"><h1>${date}</h1></div>
    <div class="big word" style="margin-top:16px">開始使用</div>
    <p class="hint">計畫只負責先留錢，付錢就記帳。</p>
    <div style="margin-top:16px;border-top:1px solid var(--border)">
      <button class="step" data-action="go" data-to="plan"><i class="${planned ? 'done' : ''}">${planned ? '✓' : '1'}</i><span>先填計畫<br><span class="hint">平常的薪水，和每期要先留起來的錢</span></span></button>
      <button class="step" data-action="go" data-to="payday"><i>2</i><span>薪水進來<br><span class="hint">填實際入帳的金額和日期，開始第一期</span></span></button>
    </div>
  </div>`;
}
