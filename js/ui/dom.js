// 畫面共用小工具：跳脫文字、提示訊息、複製、日期框、從下方滑出的面板

import { shortDate, weekdayLabel, formatAmount } from '../calc.js';

// 把文字轉成可以安全放進 HTML 的形式
export function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 金額（等寬字體）
export const money = (n, cls = '') => `<span class="n ${cls}">${formatAmount(n)}</span>`;

// "2027-01-05" → "1/5（二）"
export const dateLabel = (date) => `${shortDate(date)}（${weekdayLabel(date)}）`;

// 只留數字，最多 max 位；空字串回傳空字串
export const digits = (text, max = 9) => text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, max);

// 畫面下方短暫顯示一則訊息
let toastTimer = null;
export function toast(message, type = '') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.className = `toast ${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// 複製文字到剪貼簿；成功回傳 true
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    area.remove();
    return ok;
  }
}

// 日期框：顯示「1/5（二）」，點了打開 iPhone 的日期選單
export function dateBox(field, value, { min = '', max = '', label = '' } = {}) {
  return `<span class="datebox n">${dateLabel(value)}<input type="date" data-f="${field}" value="${value}" min="${min}" max="${max}" aria-label="${label}"></span>`;
}

// 一排單選按鈕。options：[[值, 文字], …]
export function chips(field, options, value, cls = '') {
  return options.map(([v, text]) => `<button type="button" class="chip ${cls}" data-pick="${field}" data-v="${escapeHtml(v)}" aria-pressed="${String(v) === String(value)}">${escapeHtml(text)}</button>`).join('');
}

// 金額輸入框（叫出數字鍵盤）
export function amountInput(field, value, placeholder = '0', cls = '') {
  return `<input class="input n ${cls}" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" data-f="${field}"
    value="${value === null || value === undefined ? '' : value}" placeholder="${escapeHtml(placeholder)}">`;
}

// 從下方滑出的面板
//   title、closeLabel、html()：每次重畫都會呼叫
//   onClick(btn, sheet)、onInput(input, sheet)、onChange(input, sheet)、onClose()
let openCount = 0;
export function openSheet(options) {
  const backdrop = document.createElement('div');
  backdrop.className = 'backdrop';
  const el = document.createElement('div');
  el.className = 'sheet';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', options.title);
  document.body.append(backdrop, el);
  openCount += 1;
  document.body.classList.add('locked');

  let closed = false;
  const sheet = {
    el,
    draw() {
      const scroll = el.scrollTop;
      el.innerHTML = `<div class="top"><h2>${escapeHtml(options.title)}</h2><button class="link" data-action="sheet-close">${options.closeLabel || '取消'}</button></div>${options.html()}`;
      el.scrollTop = scroll;
    },
    close() {
      if (closed) return;
      closed = true;
      backdrop.classList.remove('open');
      el.classList.remove('open');
      openCount -= 1;
      if (openCount === 0 && !document.querySelector('.screen')) document.body.classList.remove('locked');
      setTimeout(() => { backdrop.remove(); el.remove(); }, 250);
      if (options.onClose) options.onClose();
    },
  };
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action], [data-pick]');
    if (!btn) return;
    if (btn.dataset.action === 'sheet-close') sheet.close();
    else if (options.onClick) options.onClick(btn, sheet);
  });
  for (const [type, fn] of [['input', options.onInput], ['change', options.onChange]]) {
    if (fn) el.addEventListener(type, (e) => fn(e.target, sheet));
  }
  blurOnEnter(el);
  backdrop.addEventListener('click', () => sheet.close());
  sheet.draw();
  el.getBoundingClientRect();   // 先套用起始位置，滑入動畫才會播放
  backdrop.classList.add('open');
  el.classList.add('open');
  return sheet;
}

// 在輸入框按 Enter（iPhone 鍵盤的「完成」）就收起鍵盤
export function blurOnEnter(el) {
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
}
