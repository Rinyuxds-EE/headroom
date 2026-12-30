// 明細頁（SPEC 7、3.3、第 6 節）：用 ‹ › 切換期，標題顯示起訖日；第一期之前可以看「舊版記帳」（只能看）

import {
  formatAmount, groupByDay, entriesOfPeriod, periodCanSpend, periodRange, shortDate, weekdayLabel, monthOf,
} from '../calc.js';
import { escapeHtml, toast } from './dom.js';

// 切換分頁再回來時保留看的期；null = 目前這一期，'legacy' = 舊版記帳
const view = { index: null };

export function renderEntries(root, ctx) {
  const el = document.createElement('div');
  root.replaceChildren(el);
  const draw = () => { el.innerHTML = pageHtml(ctx); };

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const data = ctx.getData();
    const last = data.periods.length - 1;
    const cur = view.index === null ? last : view.index;
    if (btn.dataset.action === 'prev') {
      if (cur === 'legacy') return;
      if (cur > 0) view.index = cur - 1;
      else if (data.legacy && data.legacy.entries.length) view.index = 'legacy';
      else { toast('已經是第一期'); return; }
      draw();
    } else if (btn.dataset.action === 'next') {
      if (cur === 'legacy') view.index = data.periods.length ? 0 : 'legacy';
      else if (cur < last) view.index = cur + 1 === last ? null : cur + 1;
      else { toast('已經是這一期'); return; }
      draw();
    } else if (btn.dataset.action === 'edit') {
      const entry = data.entries.find((x) => x.id === btn.dataset.id);
      if (entry) ctx.openAdd(entry);
    }
  });
  draw();
}

function dayLabel(date, today) {
  if (date === today) return `今天 ${shortDate(date)}`;
  return `週${weekdayLabel(date)} ${shortDate(date)}`;
}

function entryNote(e) {
  if (e.note) return escapeHtml(e.note);
  return e.isDate ? '約會' : '<span class="faint">沒有備註</span>';
}

function pageHtml(ctx) {
  const data = ctx.getData();
  const last = data.periods.length - 1;
  const hasLegacy = !!(data.legacy && data.legacy.entries.length);
  if (view.index !== null && view.index !== 'legacy' && view.index > last) view.index = null;
  if (view.index === 'legacy' && !hasLegacy) view.index = null;

  if (last < 0 && !hasLegacy) {
    return `<div class="page"><div class="top"><h1>明細</h1></div>
      <p class="empty">做完第一次對帳才開始記帳。</p></div>`;
  }
  if (view.index === 'legacy' || last < 0) return legacyHtml(data, last >= 0);

  const index = view.index === null ? last : view.index;
  const period = data.periods[index];
  const range = periodRange(period);
  const entries = entriesOfPeriod(data.entries, data.periods, index);
  const spent = entries.reduce((s, e) => s + e.amount, 0);
  const canSpend = periodCanSpend(data, index).canSpend;
  const canPrev = index > 0 || hasLegacy;
  const groups = groupByDay(entries);

  return `
  <div class="page">
    <div class="top"><h1>明細</h1>
      <div class="period-nav">
        <button data-action="prev" aria-label="上一期" aria-disabled="${!canPrev}">‹</button>
        <span class="n">${shortDate(range.start)}–${shortDate(range.end)}</span>
        <button data-action="next" aria-label="下一期" aria-disabled="${index === last}">›</button>
      </div>
    </div>
    <div class="sum-head">
      <div><div class="label">這期已花</div><div class="n" style="font-size:32px;font-weight:600;margin-top:2px">${formatAmount(spent)}</div></div>
      <div style="text-align:right"><div class="label">這期可花</div><div class="n muted" style="font-size:20px;margin-top:2px">${formatAmount(canSpend)}</div></div>
    </div>
    ${groups.length === 0 ? '<p class="empty">這期還沒有記帳，按下面的＋記一筆。</p>' : groups.map((g) => `
      <div class="day">
        <div class="day-head"><span>${dayLabel(g.date, ctx.today)}</span><span class="n">${formatAmount(g.total)}</span></div>
        ${g.entries.map((e) => `
          <button class="entry" data-action="edit" data-id="${escapeHtml(e.id)}">
            <span class="note">${e.isDate ? '<span class="pink-dot" aria-label="約會"></span>' : ''}${entryNote(e)}</span>
            <span class="n">${formatAmount(e.amount)}</span>
          </button>`).join('')}
      </div>`).join('')}
  </div>`;
}

// 舊版記帳（只能看，不能改）：依月份分組，顯示日期、備註、金額、舊類別名稱
function legacyHtml(data, hasPeriods) {
  const legacy = data.legacy;
  const catName = (e) => {
    if (e.kind === 'living') return '生活費';
    if (e.kind === 'flex') return '彈性';
    const c = legacy.categories.find((x) => x.id === e.categoryId);
    return c ? c.name : '未知類別';
  };
  const byMonth = new Map();
  [...legacy.entries]
    .sort((a, b) => (a.date === b.date ? ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1) : (a.date < b.date ? 1 : -1)))
    .forEach((e) => {
      const m = monthOf(e.date);
      if (!byMonth.has(m)) byMonth.set(m, []);
      byMonth.get(m).push(e);
    });
  const total = legacy.entries.reduce((s, e) => s + e.amount, 0);

  return `
  <div class="page">
    <div class="top"><h1>明細</h1>
      <div class="period-nav">
        <button data-action="prev" aria-label="上一期" aria-disabled="true">‹</button>
        <span>舊版記帳</span>
        <button data-action="next" aria-label="下一期" aria-disabled="${!hasPeriods}">›</button>
      </div>
    </div>
    <div class="sum-head">
      <div><div class="label">舊版記帳合計（${legacy.entries.length} 筆）</div><div class="n" style="font-size:32px;font-weight:600;margin-top:2px">${formatAmount(total)}</div></div>
    </div>
    <p class="hint" style="margin-top:-8px">升級前記的帳，只能看、不能改，也不參與任何計算。</p>
    ${[...byMonth.entries()].map(([m, list]) => `
      <div class="day">
        <div class="day-head"><span>${Number(m.slice(0, 4))} 年 ${Number(m.slice(5))} 月</span><span class="n">${formatAmount(list.reduce((s, e) => s + e.amount, 0))}</span></div>
        ${list.map((e) => `
          <div class="entry readonly">
            <span class="note"><span class="n faint">${shortDate(e.date)}</span>${e.note ? escapeHtml(e.note) : ''}<span class="faint">${escapeHtml(catName(e))}</span></span>
            <span class="n">${formatAmount(e.amount)}</span>
          </div>`).join('')}
      </div>`).join('')}
  </div>`;
}
