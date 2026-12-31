// 對帳頁、填對帳、調整計畫（SPEC 3.6，設計圖 7、8、9）

import {
  currentView, makeDraft, syncDraft, checkResult, checkVerdict, finishCheck, cutRows, stepCut, checkSeries, compareChecks, yearlyPlan,
  activeTrip, shortDate, formatAmount,
} from '../calc.js';
import { newId } from '../storage.js';
import { savingsChart } from '../donut.js';
import { escapeHtml, money, digits, openSheet, toast, blurOnEnter } from './dom.js';
import { openCards } from './settings.js';

const currentPeriod = (data) => data.periods[data.periods.length - 1];
const verdictHtml = (diff) => { const r = checkVerdict(diff); return `<span class="${r.kind === 'short' ? 'amber' : 'green'}">${r.text}</span>`; };
const needHtml = (need, diff) => `<div class="muted" style="margin-top:4px;font-size:15px">這期計畫還要用 ${money(need)}，${verdictHtml(diff)}</div>`;

// ───────────── 對帳頁 ─────────────

export function renderCheck(el, ctx) {
  const data = ctx.getData();
  const period = currentPeriod(data);
  if (!period) {
    el.innerHTML = '<div class="page"><div class="top"><h1>對帳</h1></div><p class="empty">開始第一期後，信用卡帳單出來就可以對帳。</p></div>';
    return;
  }
  const checks = data.periods.flatMap((p) => p.checks).reverse();   // 新的在前
  let selected = null;
  const draw = () => {
    const top = `<div class="top"><h1>對帳</h1><button class="link green" data-action="start">${period.checkDraft ? '繼續對帳' : '開始對帳'}</button></div>`;
    if (!checks.length) {
      el.innerHTML = `<div class="page">${top}<p class="muted" style="margin-top:16px">主帳戶減掉卡費，看看實際還有多少。</p><p class="muted">只是參考，不用對到剛好，也不用找出差在哪裡。</p><button class="btn primary" data-action="start" style="margin-top:16px">${period.checkDraft ? '繼續對帳' : '開始對帳'}</button></div>`;
      return;
    }
    const c = checks[0];
    const points = checkSeries(data);
    const more = compareChecks(data);
    const shown = selected === null ? null : points[selected];
    const latest = { bank: c.bank, actual: c.actual };
    const now = shown || latest;
    const yearly = yearlyPlan(data, currentView(data, ctx.today), ctx.today).next12;
    const val = (n) => (n === null ? '沒有對帳' : formatAmount(n));
    el.innerHTML = `
    <div class="page">${top}
      <div class="muted" style="margin-top:12px;font-size:15px">${shortDate(c.date)} 對帳，實際還有</div>
      <div class="n big mid ${c.actual < 0 ? 'red' : 'green'}">${formatAmount(c.actual)}</div>
      ${needHtml(c.need, c.diff)}
      ${yearly > 0 ? `<div class="sub" style="margin-top:6px">接下來 12 個月要繳年費 ${money(yearly)}</div>` : ''}
      <div class="between" style="margin-top:28px"><span>帳戶存款</span>${more === null ? '' : `<span class="${more < 0 ? 'amber' : 'green'}" style="font-size:14px">${more === 0 ? '跟上期一樣' : `比上期${more > 0 ? '多' : '少'} ${money(Math.abs(more))}`}</span>`}</div>
      ${savingsChart(points, selected)}
      <div class="key">${shown ? `<span class="muted">${shown.label}</span>` : ''}<span><i style="background:var(--muted)"></i>主帳戶 <span class="n">${val(now.bank)}</span></span><span><i style="background:var(--green)"></i>實際還有 <span class="n">${val(now.actual)}</span></span></div>
      <details><summary>用表格看</summary><table><thead><tr><th>期</th><th>主帳戶</th><th>實際還有</th></tr></thead><tbody>${[...points].reverse().map((p) => `<tr><td>${shortDate(p.startDate)} 起</td><td class="n">${val(p.bank)}</td><td class="n">${val(p.actual)}</td></tr>`).join('')}</tbody></table></details>
      <div class="list" style="margin-top:20px">${checks.map((x, i) => `<button class="row" data-action="detail" data-i="${i}"><span class="muted n">${shortDate(x.date)}</span><span class="n">${formatAmount(x.actual)} ›</span></button>`).join('')}</div>
    </div>`;
  };
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const i = Number(btn.dataset.i);
    if (btn.dataset.action === 'start') ctx.go('check-form');
    else if (btn.dataset.action === 'point') { selected = selected === i ? null : i; draw(); } else openDetail(checks[i]);
  });
  draw();
}

// 過去的紀錄：只能看
function openDetail(c) {
  const line = (name, value) => `<div class="row"><span>${name}</span>${value}</div>`;
  openSheet({
    title: `${c.date.replaceAll('-', '/')} 對帳`,
    closeLabel: '關閉',
    html: () => `<div class="list" style="margin-top:8px">
      ${c.cards.map((x) => line(`${escapeHtml(x.name)} <span class="sub">${x.none ? '這期沒刷' : (x.amount === null ? '沒填' : (x.paid ? '已扣款' : ''))}</span>`, x.amount === null ? '<span class="muted">—</span>' : money(x.amount))).join('')}
      ${line('出帳後又刷的', money(c.after))}${line('卡費合計', money(c.cardTotal))}${line('主帳戶餘額', money(c.bank))}${line('實際還有', money(c.actual, 'strong'))}
    </div>${needHtml(c.need, c.diff)}`,
  });
}

// ───────────── 填對帳（草稿，改了就自動存） ─────────────

const loadDraft = (data) => {
  const p = currentPeriod(data);
  return p.checkDraft ? syncDraft(p.checkDraft, data.settings.cards) : makeDraft(data.settings.cards, p.checks[p.checks.length - 1]);
};

export function renderCheckForm(el, ctx) {
  if (!currentPeriod(ctx.getData())) { ctx.go('check'); return; }
  let draft = loadDraft(ctx.getData());
  const store = () => ctx.commit((d) => { currentPeriod(d).checkDraft = draft; });
  const result = () => checkResult(draft, currentView(ctx.getData(), ctx.today).need);
  const value = (n) => (n === null ? '' : n);
  const tagHtml = (c, i) => {
    const filled = c.amount !== null;
    const on = filled ? c.paid : c.none;
    return `<button data-action="tag" data-i="${i}" aria-pressed="${on}">${on ? '✓ ' : ''}${filled ? '已扣款' : '這期沒刷'}</button>`;
  };
  const resultHtml = (r) => {
    if (r.actual === null) return '<p class="hint" style="margin-top:22px">填了主帳戶餘額，就會算出實際還有多少。</p>';
    return `<div class="muted" style="margin-top:22px;font-size:15px">實際還有${r.pending ? `<span class="amber">（暫時，還有 ${r.pending} 張沒填）</span>` : ''}</div>
      <div class="n big mid ${r.actual < 0 ? 'red' : 'green'}">${formatAmount(r.actual)}</div>${needHtml(r.need, r.diff)}`;
  };
  // 差 1,000 以上，或這期已經調過，才出現「調整計畫」；不按也能完成
  const canAdjust = (r) => r.actual !== null && (r.diff <= -1000 || Object.values(currentPeriod(ctx.getData()).cuts).some((n) => n > 0));
  const bottomHtml = (r) => `${canAdjust(r) ? '<button class="link center" data-action="fill">調整計畫</button>' : ''}<button class="btn primary" data-action="done" ${r.actual === null ? 'disabled' : ''}>完成</button>`;
  const live = () => {
    const r = result();
    el.querySelector('#sum').textContent = formatAmount(r.cardTotal);
    el.querySelector('#result').innerHTML = resultHtml(r);
    el.querySelector('.bottom').innerHTML = bottomHtml(r);
  };
  const draw = () => {
    const r = result();
    el.innerHTML = `
    <div class="page full">
      <div class="top"><h1>對帳</h1><button class="link" data-action="later">先存著</button></div>
      <div class="list-head" style="margin-top:8px"><span>這次的帳單，出來一張填一張</span><span class="n" id="sum">${formatAmount(r.cardTotal)}</span></div>
      <div class="list">${draft.cards.map((c, i) => `<div class="card-row"><span>${escapeHtml(c.name)}</span><span data-tag="${i}">${tagHtml(c, i)}</span><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" data-card="${i}" value="${value(c.amount)}" placeholder="還沒填" aria-label="${escapeHtml(c.name)}帳單金額"></div>`).join('')}</div>
      <button class="link green" data-action="cards">＋ 新增信用卡</button>
      <div class="list">
        <label class="card-row"><span>出帳後又刷的 <span class="sub">選填</span></span><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" data-f="after" value="${value(draft.after)}"></label>
        <label class="card-row"><span>主帳戶餘額<br><span class="sub">填戶頭現在的總餘額</span></span><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" data-f="bank" value="${value(draft.bank)}"></label>
      </div>
      <div id="result">${resultHtml(r)}</div>
      <div class="bottom">${bottomHtml(r)}</div>
    </div>`;
  };

  blurOnEnter(el);
  el.addEventListener('input', (e) => {
    const { card, f } = e.target.dataset;
    e.target.value = digits(e.target.value);
    const n = e.target.value === '' ? null : Number(e.target.value);
    if (card !== undefined) {
      const c = draft.cards[card];
      c.amount = n;
      if (n === null) c.paid = false; else c.none = false;
      el.querySelector(`[data-tag="${card}"]`).innerHTML = tagHtml(c, card);
    } else draft[f] = n;
    store();
    live();
  });
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, i } = btn.dataset;
    if (action === 'tag') {
      const c = draft.cards[i];
      if (c.amount === null) c.none = !c.none; else c.paid = !c.paid;
      store();
      draw();
    } else if (action === 'cards') {
      openCards(ctx, () => { draft = syncDraft(draft, ctx.getData().settings.cards); if (currentPeriod(ctx.getData()).checkDraft) store(); draw(); });
    } else if (action === 'later') ctx.go('check');
    else if (action === 'fill') { store(); ctx.go('fill'); } else if (action === 'done') {
      ctx.replace(finishCheck(ctx.getData(), draft, ctx.today, newId()));
      toast('對帳完成');
      ctx.go('check');
    }
  });
  draw();
}

// ───────────── 調整計畫（可以不用） ─────────────

export function renderFill(el, ctx) {
  const period = currentPeriod(ctx.getData());
  if (!period || !period.checkDraft || period.checkDraft.bank === null) { ctx.go('check-form'); return; }
  const draft = loadDraft(ctx.getData());
  const trial = JSON.parse(JSON.stringify(ctx.getData()));   // 按「完成」才存，按「返回」就不改
  const { cuts } = currentPeriod(trial);

  const draw = () => {
    const v = currentView(trial, ctx.today);
    const r = checkResult(draft, v.need);
    const short = Math.max(0, -r.diff);
    const showDay = v.daysLeft > 0 && !activeTrip(trial);
    el.innerHTML = `
    <div class="page full">
      <div class="top"><h1>調整計畫</h1><button class="link" data-action="back">返回</button></div>
      <div class="muted" style="margin-top:16px">${short ? '比計畫少' : '補平了'}</div>
      <div class="n big mid ${short ? 'amber' : 'green'}" style="font-size:64px">${formatAmount(short)}</div>
      <p class="hint" style="min-height:40px">${short ? '選幾項這期少用一點。不補也可以。' : '這期照計畫花，就不會用到下次的薪水。'}</p>
      <div class="list">${cutRows(trial, ctx.today).map((x) => `
        <div class="row" style="min-height:76px"><span><span style="font-size:17px">${escapeHtml(x.name)}</span><br><span class="n hint">${formatAmount(x.from)} → ${formatAmount(x.to)}</span></span>
          <span class="stepper"><button data-action="step" data-key="${x.key}" data-dir="-1" aria-label="${escapeHtml(x.name)}少調 1,000" ${x.cut === 0 ? 'disabled' : ''}>−</button><span class="n">${formatAmount(x.cut)}</span><button data-action="step" data-key="${x.key}" data-dir="1" aria-label="${escapeHtml(x.name)}多調 1,000" ${short === 0 || x.to <= 0 ? 'disabled' : ''}>＋</button></span></div>`).join('')}</div>
      <div class="bottom sticky">
        ${showDay ? `<div class="between" style="margin-bottom:14px"><span class="muted">調整後每天能花</span><span class="n strong green" style="font-size:28px">${formatAmount(v.quota)}</span></div>` : ''}
        <button class="btn primary" data-action="done">完成</button>
      </div>
    </div>`;
  };
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, key, dir } = btn.dataset;
    if (action === 'back') ctx.go('check-form');
    else if (action === 'step') {
      const n = stepCut(trial, ctx.today, key, Number(dir), checkResult(draft, 0).actual);
      if (n > 0) cuts[key] = n; else delete cuts[key];
      draw();
    } else if (action === 'done') {
      ctx.replace(finishCheck(trial, draft, ctx.today, newId()));
      toast('對帳完成');
      ctx.go('check');
    }
  });
  draw();
}
