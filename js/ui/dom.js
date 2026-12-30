// 畫面共用小工具：跳脫文字、提示訊息、複製、從下方滑出的編輯面板

// 把文字轉成可以安全放進 HTML 的形式
export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 畫面下方短暫顯示一則訊息；type 是 'info' 或 'error'
let toastTimer = null;
export function toast(message, type = 'info') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.className = `toast toast-${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// 複製文字到剪貼簿；成功回傳 true
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    // 改用舊方法
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (err) {
    ok = false;
  }
  area.remove();
  return ok;
}

// 從下方滑出的編輯面板
// options：
//   title：標題
//   html()：回傳面板內容的 HTML（每次重畫都會呼叫）
//   onClick(btn, sheet)：點了有 data-action 的元素
//   onChange(input, sheet)：輸入欄位變更（離開欄位或按完成時，輸入完自動儲存）
//   onClose()：關閉後呼叫
// 回傳 { el, rerender(), close() }
let openCount = 0;
export function openSheet(options) {
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  const el = document.createElement('div');
  el.className = 'sheet';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', options.title);
  document.body.append(backdrop, el);
  openCount += 1;
  document.body.classList.add('sheet-open');

  let closed = false;
  const sheet = {
    el,
    rerender() {
      const scroll = el.scrollTop;
      el.innerHTML = `
        <div class="top"><h2>${escapeHtml(options.title)}</h2>
          <button class="link green" data-action="sheet-close">完成</button></div>
        <div class="sheet-body">${options.html()}</div>`;
      el.scrollTop = scroll;
    },
    close() {
      if (closed) return;
      closed = true;
      backdrop.classList.remove('open');
      el.classList.remove('open');
      openCount -= 1;
      if (openCount <= 0) document.body.classList.remove('sheet-open');
      setTimeout(() => { backdrop.remove(); el.remove(); }, 250);
      if (options.onClose) options.onClose();
    },
  };

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || !el.contains(btn)) return;
    if (btn.dataset.action === 'sheet-close') {
      sheet.close();
      return;
    }
    if (options.onClick) options.onClick(btn, sheet);
  });
  el.addEventListener('change', (e) => {
    if (options.onChange) options.onChange(e.target, sheet);
  });
  // 在輸入框按 Enter（iPhone 鍵盤的「完成」）就離開欄位，觸發儲存
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
  });
  backdrop.addEventListener('click', () => sheet.close());

  sheet.rerender();
  requestAnimationFrame(() => {
    backdrop.classList.add('open');
    el.classList.add('open');
  });
  return sheet;
}

// 金額輸入框（叫出數字鍵盤）
export function amountInputHtml(attrs, value, placeholder = '') {
  return `<input class="input n" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off"
    ${attrs} value="${value === null || value === undefined ? '' : value}" placeholder="${escapeHtml(placeholder)}">`;
}
