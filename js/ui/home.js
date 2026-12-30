// 首頁（SPEC 4.3 的狀態表、3.3 約會、3.5 提醒、3.6 出差、3.9 第一次使用）

import { formatAmount, homeView, shortDate, weekdayLabel } from '../calc.js';
import { ringSvg, dashedRingSvg } from '../donut.js';
import { escapeHtml, toast } from './dom.js';
import { openReturnSheet, openTripSheet } from './trip.js';

export function renderHome(root, ctx) {
  const el = document.createElement('div');
  root.replaceChildren(el);
  const draw = () => { el.innerHTML = pageHtml(ctx); };

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const data = ctx.getData();
    const period = data.periods[data.periods.length - 1];
    switch (btn.dataset.action) {
      case 'with-date': ctx.setDateMode(period.id, true); draw(); break;
      case 'no-date': ctx.setDateMode(period.id, false); draw(); break;
      case 'plan': ctx.go('plan'); break;
      case 'check': ctx.go('check'); break;
      case 'entries': ctx.go('entries'); break;
      case 'debt': ctx.go('debt'); break;
      case 'settings': ctx.go('settings'); break;
      case 'back': openReturnSheet(ctx, draw); break;
      case 'trip': openTripSheet(ctx, draw); break;
      case 'trip-check': toast('回來後再對帳'); break;
      case 'notice-ok':
        ctx.commit((d) => { d.legacy.noticePending = false; });
        draw();
        break;
      case 'notice-plan':
        ctx.commit((d) => { d.legacy.noticePending = false; });
        ctx.go('plan');
        break;
      default: break;
    }
  });
  draw();
}

function headerDate(today) {
  return `${Number(today.slice(5, 7))} 月 ${Number(today.slice(8, 10))} 日 星期${weekdayLabel(today)}`;
}

// 一次性的升級說明（SPEC 第 6 節第 4 步）
function migrationNotice(data) {
  if (!data.legacy || !data.legacy.noticePending) return '';
  return `
    <div class="card" style="margin-top:12px;border-color:var(--green)">
      <div style="font-weight:600">已升級到新版</div>
      <p class="muted" style="margin:6px 0 12px">固定支出、訂閱、分期都保留；約會移到計畫頁的「約會」；舊的記帳在明細裡可以查看。請到計畫頁檢查一下，並填上家裡餐費。</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="btn btn-small" data-action="notice-ok">知道了</button>
        <button class="btn btn-small btn-primary" data-action="notice-plan">去計畫頁檢查</button>
      </div>
    </div>`;
}

function pageHtml(ctx) {
  const data = ctx.getData();
  const withDateSelected = data.periods.length ? ctx.dateMode(data.periods[data.periods.length - 1].id) : true;
  const h = homeView(data, ctx.today, withDateSelected, ctx.nowMs());

  const backup = h.backupDue
    ? `<button class="notice" data-action="settings" style="width:100%;text-align:left;cursor:pointer">${data.settings.lastBackupAt ? '已經超過 30 天沒備份' : '還沒備份過'}，到設定匯出備份 ›</button>` : '';

  if (h.state === 'first') return firstHtml(ctx, h, data, backup);
  if (h.state === 'trip' || h.state === 'returned') return tripHtml(ctx, h, backup, data);

  const d = h.daily;
  const v = h.v;
  let side = `這期還有 <span class="n">${d.remaining}</span> 天`;
  if (h.state === 'checkday') side = '明天開始新的一期';
  if (h.state === 'overdue') side = '已過對帳日';

  // 圓環中間
  let center;
  if (h.state === 'overdue') {
    center = `<div class="label-15">該對帳了</div>
      <div class="n big small ${d.left < 0 ? 'red' : ''}">${formatAmount(d.left)}</div>
      <div class="hint">這期還剩</div>`;
  } else if (h.state === 'broke') {
    center = `<div class="label-15">這期超支</div><div class="n big ${String(-d.left).length > 4 ? 'mid' : ''} red">${formatAmount(-d.left)}</div>
      <div class="hint">等於又預支下一期的薪水</div>`;
  } else if (h.state === 'over') {
    center = `<div class="label-15">今天超過</div><div class="n big ${String(-v.todayCan).length > 4 ? 'mid' : ''} red">${formatAmount(-v.todayCan)}</div>
      <div class="hint">額度 <span class="n">${formatAmount(v.quota)}</span>，已花 <span class="n">${formatAmount(d.todaySpent)}</span></div>`;
  } else if (h.state === 'checkday') {
    center = `<div class="label-15">明天起每天能花</div><div class="n big ${String(v.tomorrow).length > 4 ? 'mid' : ''} green">${formatAmount(v.tomorrow)}</div>
      <div class="hint">新的一期共 <span class="n">${d.D}</span> 天</div>`;
  } else {
    center = `<div class="label-15">今天還能花</div><div class="n big ${String(v.todayCan).length > 4 ? 'mid' : ''} green">${formatAmount(v.todayCan)}</div>
      <div class="hint">額度 <span class="n">${formatAmount(v.quota)}</span>，已花 <span class="n">${formatAmount(d.todaySpent)}</span></div>`;
  }
  const ringLabel = h.ring.red ? '這期可花的錢已經用完' : `這期可花的錢用了 ${Math.round(h.ring.spent * 100)}%，日期過了 ${Math.round(d.elapsedRatio * 100)}%`;

  // 有約會／沒約會（只在約會預算 > 0、這期還沒有約會記帳時，SPEC 3.3）
  const dayValue = (variant) => (h.state === 'checkday' ? variant.tomorrow : variant.todayCan);
  const datePick = d.dateOption && h.state !== 'overdue' ? `
    <div class="date-pick">
      <button class="with" data-action="with-date" aria-pressed="${h.withDate}"><span>有約會</span><span class="n">${formatAmount(Math.max(0, dayValue(d.withDate)))}</span></button>
      <button class="without" data-action="no-date" aria-pressed="${!h.withDate}"><span>沒約會</span><span class="n">${formatAmount(dayValue(d.noDate))}</span></button>
    </div>` : '';

  const leftValue = h.withDate ? v.leftAfterReserve : d.left;
  let rightBlock;
  if (h.state === 'overdue') {
    rightBlock = '<div><div class="label">對帳後重新開始算</div><button class="btn btn-small btn-primary" data-action="check" style="margin-top:6px;width:100%">去對帳</button></div>';
  } else if (h.state === 'checkday') {
    rightBlock = `<div><div class="label">新的一期（到 ${shortDate(h.period.nextCheckDate)}）</div><div class="n">${d.D} 天</div></div>`;
  } else if (v.lastDay) {
    rightBlock = '<div><div class="label">今天不再花，明天起每天</div><div style="font-size:17px;font-weight:600;margin-top:6px">這期最後一天</div></div>';
  } else {
    rightBlock = `<div><div class="label">今天不再花，明天起每天</div><div class="n">${formatAmount(v.tomorrow ?? 0)}</div></div>`;
  }

  const notes = h.todayEntries.map((e) => e.note || (e.isDate ? '約會' : '')).filter(Boolean);
  const reminders = [
    ...h.dueItems.map((f) => `<div class="notice">這期要繳 ${escapeHtml(f.name)} <span class="n">${formatAmount(f.amount)}</span>（已按月攤提）</div>`),
    h.checkReminder ? '<button class="notice" data-action="check" style="width:100%;text-align:left;cursor:pointer">帳單出來後可以對帳了 ›</button>' : '',
    backup,
  ].join('');

  return `
  <div class="page">
    <div class="top home-head"><div class="date">${headerDate(ctx.today)}</div><div class="side">${side}</div></div>
    ${migrationNotice(data)}
    <div class="ring-wrap">${ringSvg(h.ring, d.elapsedRatio, ringLabel)}<div class="ring-center">${center}</div></div>
    ${datePick}
    ${v.shortfall > 0 && h.state !== 'overdue' ? `<p class="red" style="margin:10px 0 0;font-size:15px">約會預算不夠，差 <span class="n">${formatAmount(v.shortfall)}</span></p>` : ''}
    <div class="two-nums">
      <div><div class="label">${h.withDate ? '扣掉約會，這期還剩' : '這期還剩'}</div><div class="n ${leftValue < 0 ? 'red' : ''}">${formatAmount(leftValue)}</div></div>
      ${rightBlock}
    </div>
    <button class="today-link" data-action="entries" style="width:100%;background:transparent;border-left:0;border-right:0;border-bottom:0;color:var(--text);padding:0;cursor:pointer">
      <span>${h.todayEntries.length ? `今天記了 ${h.todayEntries.length} 筆` : '今天還沒記帳'}</span>
      <span class="muted">${escapeHtml(notes.slice(0, 3).join('、'))} ›</span>
    </button>
    ${h.debt > 0 ? `
      <button class="card debt-card" data-action="debt" style="width:100%;text-align:left;color:var(--text);cursor:pointer">
        <div class="head"><span style="font-size:15px">已預支 <span class="n amber" style="font-weight:600">${formatAmount(h.debt)}</span></span>
          <span class="hint">${h.zeroMonth ? `預計 ${Number(h.zeroMonth.slice(5))} 月歸零` : ''} ›</span></div>
        <div class="bar" aria-hidden="true"><div style="width:${Math.min(100, Math.round((h.payback / h.debt) * 100))}%"></div></div>
        <div class="hint" style="margin-top:6px">這期補回 <span class="n">${formatAmount(h.payback)}</span></div>
      </button>` : ''}
    ${reminders}
  </div>`;
}

// 第一次使用（SPEC 3.9）
function firstHtml(ctx, h, data, backup) {
  return `
  <div class="page">
    <div class="top home-head"><div class="date">${headerDate(ctx.today)}</div></div>
    ${migrationNotice(data)}
    <div style="margin-top:24px">
      <div style="font-size:22px;font-weight:600">開始使用 Headroom</div>
      <p class="muted" style="margin-top:6px">做完這兩步，就會開始算每天能花多少。</p>
    </div>
    <div class="steps">
      <button class="step" data-action="plan">
        <span class="num ${h.planDone ? 'done' : ''}">${h.planDone ? '✓' : '1'}</span>
        <span style="flex:1">先填計畫<span class="sub hint" style="display:block;margin-top:2px">預設薪水 <span class="n">${formatAmount(h.salary)}</span>，固定支出 <span class="n">${formatAmount(h.fixed)}</span></span></span>
        <span class="muted">›</span>
      </button>
      <button class="step" data-action="check">
        <span class="num">2</span>
        <span style="flex:1">做第一次對帳<span class="sub hint" style="display:block;margin-top:2px">薪水進來、帳單也出來後再做</span></span>
        <span class="muted">›</span>
      </button>
    </div>
    ${backup}
  </div>`;
}

// 出差中、回來還沒對帳（SPEC 3.6，設計圖 7）
function tripHtml(ctx, h, backup, data) {
  const active = h.state === 'trip';
  return `
  <div class="page">
    <div class="top home-head"><div class="date">${headerDate(ctx.today)}</div>
      <div class="side">${h.trip ? (active ? `${shortDate(h.trip.startDate)} 出發` : `${shortDate(h.trip.endDate)} 回來`) : ''}</div></div>
    ${migrationNotice(data)}
    <div class="ring-wrap" style="margin-top:20px">${dashedRingSvg()}
      <div class="ring-center" style="gap:10px">
        <div style="font-size:${active ? 40 : 32}px;font-weight:600">${active ? '出差中' : '回來了'}</div>
        <div class="label-15">${active ? '不算可花的錢' : '做一次對帳重新開始'}</div>
      </div>
    </div>
    <button class="today-link" data-action="entries" style="width:100%;padding:16px 0;margin-top:32px;background:transparent;border-left:0;border-right:0;border-bottom:1px solid var(--border);color:var(--text);cursor:pointer;align-items:baseline">
      <span style="font-size:16px">這趟自己記的</span><span class="n" style="font-size:26px;font-weight:600">${formatAmount(h.tripTotal)} ›</span>
    </button>
    ${active ? `
      <button class="btn" data-action="back" style="margin-top:24px">我回來了</button>
      <p class="label-15" style="margin-top:12px;line-height:1.5">回來後做一次對帳，才會重新開始算。</p>` : `
      <button class="btn btn-primary" data-action="check" style="margin-top:24px">去對帳</button>
      <p class="label-15" style="margin-top:12px;line-height:1.5">回來後隨時可以對帳，不用等下次領薪。</p>
      <button class="link" data-action="trip" style="margin-top:4px">取消這次出差</button>`}
    ${h.dueItems.map((f) => `<div class="notice">這期要繳 ${escapeHtml(f.name)} <span class="n">${formatAmount(f.amount)}</span>（已按月攤提）</div>`).join('')}
    ${backup}
  </div>`;
}
