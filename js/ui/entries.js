// 明細（SPEC 3.5，設計圖 3）

import { periodView, breakdown, groupByDay, periodEnd, periodIndexOf, shortDate, weekdayLabel, formatAmount } from '../calc.js';
import { donutSvg, colorOf } from '../donut.js';
import { escapeHtml, money, chips, toast } from './dom.js';

const view = { index: null, mode: 'daily', focus: null };   // index = null 是目前這一期
const openTags = new Set();   // 圖例展開了哪些分類

// 從首頁「已經付了」點過來：切到那一筆所在的期，並標示出來
export function focusEntry(id) {
  view.index = null;
  view.focus = id;
}

export function renderEntries(el, ctx) {
  const data = ctx.getData();
  const last = data.periods.length - 1;
  if (last < 0) {
    el.innerHTML = '<div class="page"><div class="top"><h1>明細</h1></div><p class="empty">開始第一期後才有記帳。</p></div>';
    return;
  }
  if (view.focus) {
    const entry = data.entries.find((e) => e.id === view.focus);
    if (entry) view.index = periodIndexOf(entry.date, data.periods);
  }
  if (view.index !== null && view.index >= last) view.index = null;
  const index = () => (view.index === null ? last : view.index);
  const draw = () => { el.innerHTML = pageHtml(data, index(), last, ctx.today); };

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action], [data-pick]');
    if (!btn) return;
    if (btn.dataset.pick) { view.mode = btn.dataset.v; draw(); return; }
    const { action, id } = btn.dataset;
    if (action === 'tag') {
      const tag = Number(btn.dataset.tag);
      if (!openTags.delete(tag)) openTags.add(tag);
      draw();
      el.querySelector(`[data-action="tag"][data-tag="${tag}"]`).focus({ preventScroll: true });
      return;
    }
    if (action === 'edit') { ctx.openAdd({ entry: data.entries.find((x) => x.id === id) }); return; }
    const next = index() + (action === 'prev' ? -1 : 1);
    if (next < 0) toast('已經是第一期');
    else if (next > last) toast('已經是目前這一期');
    else { view.index = next === last ? null : next; draw(); }
  });
  draw();
  if (view.focus) {
    const row = el.querySelector(`[data-id="${CSS.escape(view.focus)}"]`);
    view.focus = null;
    if (row) { row.classList.add('flash'); row.scrollIntoView({ block: 'center' }); }
  }
}

function pageHtml(data, index, last, today) {
  const v = periodView(data, index, today);
  const { tags } = data.settings;
  const b = breakdown(v, tags, view.mode);
  const itemOf = (id) => v.items.find((i) => i.id === id);
  // 一筆記帳的名稱和來源
  const describe = (e) => {
    if (e.source === 'item') {
      const it = itemOf(e.itemId);
      return { name: it.name, from: it.group === 'sub' ? '訂閱' : it.name };
    }
    const tag = tags[e.tag] ?? '';
    return { name: tag, from: e.source === 'savings' ? '存款' : tag };
  };
  const row = (e) => {
    const { name, from } = describe(e);
    return `<button class="row" data-action="edit" data-id="${e.id}" style="border-bottom:0"><span style="flex:1">${escapeHtml(e.note || name)}</span>${!e.note && from === name ? '' : `<span class="sub">${escapeHtml(from)}</span>`}<span class="n" style="min-width:56px;text-align:right">${formatAmount(e.amount)}</span></button>`;
  };
  // 圖例的一列；「全部」的分類可以點開看組成
  const legend = (p) => {
    const cells = (mark) => `<i style="background:${colorOf(p.colorIndex)}"></i><span class="name">${escapeHtml(p.name)}${mark}</span><span class="n muted">${p.percent}%</span><span class="n amt">${formatAmount(p.amount)}</span>`;
    if (!p.items) return `<div>${cells('')}</div>`;
    const on = openTags.has(p.tag);
    return `<button data-action="tag" data-tag="${p.tag}" aria-expanded="${on}">${cells(` <span class="muted">${on ? '⌃' : '⌄'}</span>`)}</button>${on ? p.items.map((x) => `<div class="sub part"><span class="name">${escapeHtml(x.name)}</span><span class="n amt">${formatAmount(x.amount)}</span></div>`).join('') : ''}`;
  };
  return `
  <div class="page">
    <div class="top"><h1>明細</h1><div class="period-nav"><button data-action="prev" aria-label="上一期" aria-disabled="${index === 0}">‹</button><span class="n">${shortDate(v.period.startDate)}–${shortDate(periodEnd(v.period))}</span><button data-action="next" aria-label="下一期" aria-disabled="${index === last}">›</button></div></div>
    <div class="grid2" style="margin-top:8px">${chips('mode', [['daily', '只看日常'], ['all', '全部']], view.mode)}</div>
    ${b.total === 0 ? '<p class="empty">這期還沒有花費</p>' : `
    <div class="donut ${view.mode === 'all' ? 'top-align' : ''}">
      <div class="donut-ring">${donutSvg(b.parts, `花費比率：${b.parts.map((p) => `${escapeHtml(p.name)} ${p.percent}%`).join('、')}`)}<div><span class="sub">花了</span><span class="n strong" style="font-size:20px">${formatAmount(b.total)}</span></div></div>
      <div class="legend">${b.parts.map(legend).join('')}</div>
    </div>`}
    ${groupByDay(v.entries).map((g) => `<div class="list-head" style="margin-top:12px;font-size:13px;border-bottom:1px solid var(--border)"><span>${g.date === today ? '今天' : `週${weekdayLabel(g.date)}`} ${shortDate(g.date)}</span>${money(g.total)}</div>${g.entries.map(row).join('')}`).join('')}
  </div>`;
}
