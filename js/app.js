// Headroom v3 進入點：啟動流程（含舊版資料的升級畫面）、畫面切換

import { toDateString } from './calc.js';
import { loadData, saveData, preserveCorrupted, createDefaultData, stashBeforeImport, clearAllData } from './storage.js';
import { escapeHtml, toast, copyText } from './ui/dom.js';
import { renderHome } from './ui/home.js';
import { renderEntries, focusEntry } from './ui/entries.js';
import { renderPlan } from './ui/plan.js';
import { renderPayday } from './ui/payday.js';
import { renderCheck, renderCheckForm, renderFill } from './ui/check.js';
import { renderSettings } from './ui/settings.js';
import { exportOldData } from './ui/backup.js';
import { openAdd } from './ui/add.js';

const app = document.getElementById('app');
const state = { data: null, today: null };

const nowToday = () => toDateString(new Date());

const TABS = [['home', '首頁'], ['entries', '明細'], ['add', '＋'], ['check', '對帳'], ['plan', '計畫']];
const PAGES = {
  home: renderHome, entries: renderEntries, check: renderCheck, plan: renderPlan,
  // 沒有底部選單的整頁
  payday: renderPayday, 'check-form': renderCheckForm, fill: renderFill, settings: renderSettings,
};
const isTab = (route) => TABS.some(([key]) => key === route);

function save() {
  if (saveData(state.data)) return true;
  toast('儲存失敗，請確認手機儲存空間', 'error');
  return false;
}

const ctx = {
  getData: () => state.data,
  // 直接修改資料，改完立刻存檔
  commit: (mutate) => { mutate(state.data); return save(); },
  // 換成計算好的新資料（calc.js 的函式不會改原本的，會回傳新的）
  replace: (data) => { state.data = data; return save(); },
  get today() { return state.today; },
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
  refresh: () => render(true),
  go: (route) => {
    if (location.hash === `#${route}`) render();
    else location.hash = route;
  },
  // 記一筆。options：{ entry } 編輯；{ itemId, amount, date } 從首頁的一列、提醒帶入
  openAdd: (options = {}) => {
    if (state.data.periods.length === 0) {
      toast('先按「薪水進來」，開始第一期');
      return;
    }
    openAdd(ctx, options);
  },
  showEntry: (id) => { focusEntry(id); ctx.go('entries'); },
  // 匯入備份：先另存目前的資料
  importData: (data) => {
    if (!stashBeforeImport(state.data) && !confirm('無法先另存目前的資料（儲存空間可能不足）。仍要匯入並覆蓋嗎？')) return false;
    const before = state.data;
    state.data = data;
    if (!save()) { state.data = before; return false; }
    ctx.go('home');
    return true;
  },
  resetAll: () => {
    if (!clearAllData()) { toast('清除失敗', 'error'); return false; }
    state.data = createDefaultData();
    save();
    ctx.go('home');
    return true;
  },
};

// ───────────── 畫面 ─────────────

const currentRoute = () => {
  const key = location.hash.slice(1);
  return key in PAGES ? key : 'home';
};

function render(keepScroll = false) {
  state.today = nowToday();
  const route = currentRoute();
  const tabbar = document.getElementById('tabbar');
  tabbar.hidden = !isTab(route);
  tabbar.querySelectorAll('.tab').forEach((el) => {
    const on = el.dataset.tab === route;
    el.classList.toggle('active', on);
    if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
  });
  const y = window.scrollY;
  const el = document.createElement('div');
  document.getElementById('page').replaceChildren(el);
  window.scrollTo(0, 0);
  PAGES[route](el, ctx);
  if (keepScroll) window.scrollTo(0, y);
}

function startApp(data, mustSave) {
  state.data = data;
  if (mustSave) save();
  app.innerHTML = `
    <main id="page"></main>
    <nav class="tabbar" id="tabbar">${TABS.map(([key, label]) => (key === 'add'
      ? '<button class="fab" aria-label="記一筆">＋</button>'
      : `<a class="tab" href="#${key}" data-tab="${key}">${label}</a>`)).join('')}</nav>`;
  app.querySelector('.fab').addEventListener('click', () => ctx.openAdd());
  window.addEventListener('hashchange', () => render());
  // 從背景切回來時換日了，就重畫（正在輸入時不打斷，下次換頁會更新）
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || nowToday() === state.today) return;
    state.today = nowToday();
    if (isTab(currentRoute()) && !document.querySelector('.screen, .sheet')) render(true);
  });
  render();
}

// ───────────── 升級、錯誤畫面 ─────────────

function messagePage(title, html, actions) {
  app.innerHTML = `<div class="page full"><div class="top"><h1>${title}</h1></div>${html}</div>`;
  app.querySelectorAll('[data-action]').forEach((btn) => btn.addEventListener('click', () => actions[btn.dataset.action]()));
}

// 舊版資料：使用者按下「刪除並開始」之前，不動任何資料（SPEC 第 5 節）
function showUpgrade(raw) {
  messagePage('Headroom v3', `
    <div class="big word" style="margin-top:32px">v3 會重新開始，<br>舊資料會刪除</div>
    <p class="muted" style="margin-top:16px">v3 是重新設計，不能沿用舊版的設定和記帳。</p>
    <p class="muted">想留著舊資料的話，先匯出一份存到「檔案」。舊資料不能匯入 v3，只能留作紀錄。</p>
    <p class="muted">按下「刪除並開始」之前，手機上的舊資料都不會變。</p>
    <div class="bottom">
      <button class="btn" data-action="export">先匯出舊資料</button>
      <button class="btn danger" data-action="start" style="margin-top:12px">刪除並開始</button>
    </div>`, {
    export: () => exportOldData(raw),
    start: () => {
      if (!confirm('確定刪除手機上所有舊的 Headroom 資料？刪除後無法復原。')) return;
      if (!clearAllData()) { toast('刪除失敗，請再試一次', 'error'); return; }
      history.replaceState(null, '', '#home');
      startApp(createDefaultData(), true);
    },
  });
}

// 資料損壞：不覆蓋，讓使用者先複製或另存
function showCorrupt(raw, error) {
  messagePage('資料無法讀取', `
    <p>儲存的資料損壞了，App 沒有覆蓋它。可以先複製原始資料，或另存一份後重新開始。</p>
    <p class="hint">原因：${escapeHtml(error)}</p>
    <textarea class="input n" readonly style="height:160px;padding:12px;font-size:16px">${escapeHtml(raw)}</textarea>
    <div class="bottom">
      <button class="btn" data-action="copy">複製原始資料</button>
      <button class="btn" data-action="restart" style="margin-top:12px">另存舊資料後重新開始</button>
    </div>`, {
    copy: async () => toast((await copyText(raw)) ? '已複製' : '複製失敗，請手動選取上面的文字'),
    restart: () => {
      if (!confirm('舊資料會另存一份在手機裡，然後用空白資料重新開始。確定嗎？')) return;
      if (!preserveCorrupted(raw)) { alert('另存舊資料失敗，為了保護資料，沒有重新開始。請先用「複製原始資料」保存。'); return; }
      startApp(createDefaultData(), true);
    },
  });
}

function start() {
  const r = loadData();
  if (r.status === 'old') showUpgrade(r.raw);
  else if (r.status === 'corrupt') showCorrupt(r.raw, r.error);
  else if (r.status === 'unavailable') messagePage('無法存取儲存空間', `<p>這個瀏覽器不允許 App 儲存資料（例如正在使用私密瀏覽）。請改用一般模式開啟。</p><p class="hint">${escapeHtml(r.error)}</p>`, {});
  else startApp(r.data, r.status === 'new');
}

// 註冊 Service Worker（只有 https 或 localhost 才能用）
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) toast('已下載新版本，下次開啟 App 時生效');
  });
  navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

start();
registerServiceWorker();
