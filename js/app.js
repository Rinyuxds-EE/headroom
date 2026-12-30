// Headroom v2 進入點：啟動流程（含 v1 搬移）、畫面切換

import { toDateString } from './calc.js';
import {
  loadData, saveData, preserveCorrupted, createDefaultData, stashBeforeImport, clearAllData,
  readDateMode, writeDateMode, STORAGE_KEY, V1_BACKUP_KEY,
} from './storage.js';
import { escapeHtml, toast, copyText } from './ui/dom.js';
import { renderHome } from './ui/home.js';
import { renderEntries } from './ui/entries.js';
import { renderDebt } from './ui/debt.js';
import { renderPlan } from './ui/plan.js';
import { renderCheck } from './ui/check.js';
import { renderSettings } from './ui/settings.js';
import { openAdd } from './ui/add.js';

const app = document.getElementById('app');
const state = { data: null, today: null };

function nowToday() {
  return toDateString(new Date());
}

function save() {
  if (!saveData(state.data)) toast('儲存失敗，請確認手機儲存空間', 'error');
}

// 修改資料並立刻存檔
function commit(mutator) {
  mutator(state.data);
  save();
  return true;
}

const TABS = [
  { key: 'home', label: '首頁' },
  { key: 'entries', label: '明細' },
  { key: 'add', label: '＋' },
  { key: 'debt', label: '預支' },
  { key: 'plan', label: '計畫' },
];
// 沒有底部選單的全畫面頁
const FULL_PAGES = ['check', 'check-edit', 'settings'];

const ctx = {
  getData: () => state.data,
  commit,
  get today() { return state.today; },
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
  refresh: () => renderPage(true),
  go: (route) => {
    if (location.hash === `#${route}`) renderPage();
    else location.hash = route;
  },
  openAdd: (entry) => openAdd(ctx, entry),
  // 這一期選「有約會」還是「沒約會」（偏好，存在 headroom:dateMode）
  dateMode: (periodId) => readDateMode(periodId),
  setDateMode: (periodId, withDate) => writeDateMode(periodId, withDate),
  replaceData,
  resetAll,
};

// 匯入備份：先另存目前的資料，再換成備份的資料
function replaceData(newData) {
  if (!stashBeforeImport(state.data) && !confirm('無法先另存目前的資料（儲存空間可能不足）。仍要匯入並覆蓋嗎？')) return false;
  state.data = newData;
  if (!saveData(state.data)) {
    toast('儲存失敗，請確認手機儲存空間', 'error');
    return false;
  }
  ctx.go('home');
  return true;
}

// 清除所有資料：刪掉所有 headroom: 開頭的項目，回到第一次開啟的狀態
function resetAll() {
  if (!clearAllData()) {
    toast('清除失敗', 'error');
    return false;
  }
  state.data = createDefaultData();
  save();
  ctx.go('home');
  return true;
}

// ───────────── 畫面 ─────────────

function currentRoute() {
  const key = location.hash.replace('#', '');
  return [...TABS.map((t) => t.key), ...FULL_PAGES].includes(key) && key !== 'add' ? key : 'home';
}

function renderShell() {
  app.innerHTML = `
    <main id="page"></main>
    <nav class="tabbar" id="tabbar">
      ${TABS.map((t) => (t.key === 'add'
        ? '<button class="fab" data-action="add" aria-label="記一筆">＋</button>'
        : `<a class="tab" href="#${t.key}" data-tab="${t.key}">${t.label}</a>`)).join('')}
    </nav>`;
  app.querySelector('.fab').addEventListener('click', () => {
    if (state.data.periods.length === 0) {
      toast('做完第一次對帳才開始記帳');
      return;
    }
    openAdd(ctx, null);
  });
  window.addEventListener('hashchange', () => renderPage());
  // 從背景切回前景時，換日了就重畫（今天的日期、剩餘天數會變）
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.data) return;
    const today = nowToday();
    if (today !== state.today) {
      state.today = today;
      renderPage(true);
    }
  });
  renderPage();
}

function renderPage(keepScroll = false) {
  state.today = nowToday();
  const route = currentRoute();
  const tabbar = document.getElementById('tabbar');
  tabbar.hidden = FULL_PAGES.includes(route);
  tabbar.querySelectorAll('.tab').forEach((el) => el.classList.toggle('active', el.dataset.tab === route));

  const page = document.getElementById('page');
  const scrollY = window.scrollY;
  if (route === 'entries') renderEntries(page, ctx);
  else if (route === 'debt') renderDebt(page, ctx);
  else if (route === 'plan') renderPlan(page, ctx);
  else if (route === 'check') renderCheck(page, ctx, false);
  else if (route === 'check-edit') renderCheck(page, ctx, true);
  else if (route === 'settings') renderSettings(page, ctx);
  else renderHome(page, ctx);
  window.scrollTo(0, keepScroll ? scrollY : 0);
}

// ───────────── 錯誤畫面 ─────────────

function renderMessage(title, html) {
  app.innerHTML = `
    <div class="page no-tabbar">
      <div class="top"><h1 class="red">${escapeHtml(title)}</h1></div>
      <div class="card" style="margin-top:12px">${html}</div>
    </div>`;
}

// 搬移失敗：什麼都沒改，讓使用者可以複製舊資料
function renderMigrationFailed(error) {
  let raw = null;
  try {
    raw = window.localStorage.getItem(V1_BACKUP_KEY) || window.localStorage.getItem(STORAGE_KEY);
  } catch (err) {
    raw = null;
  }
  renderMessage('升級沒有完成', `
    <p>升級到新版時出了問題。<b>你的舊資料沒有被改動</b>，仍然完整保存在手機裡。</p>
    <p class="hint">原因：${escapeHtml(error)}</p>
    <p class="hint">可以先複製舊資料保存起來（貼到備忘錄），再重新打開 App 試一次。</p>
    ${raw ? '<button class="btn" data-action="copy" style="margin-top:12px">複製舊資料</button>' : ''}`);
  const btn = app.querySelector('[data-action="copy"]');
  if (btn) {
    btn.addEventListener('click', async () => {
      const ok = await copyText(raw);
      toast(ok ? '已複製' : '複製失敗', ok ? 'info' : 'error');
    });
  }
}

// 資料損壞：不覆蓋，讓使用者先複製或另存（跟 v1 第 5 節一樣）
function renderCorrupt(raw, error) {
  renderMessage('資料無法讀取', `
    <p>儲存的資料損壞了，App 沒有覆蓋它。你可以先複製原始資料保存，或另存一份後重新開始。</p>
    <p class="hint">原因：${escapeHtml(error)}</p>
    <textarea class="input n" readonly style="height:120px;font-size:12px;padding:8px">${escapeHtml(raw)}</textarea>
    <div style="display:grid;gap:8px;margin-top:12px">
      <button class="btn" data-action="copy">複製原始資料</button>
      <button class="btn btn-danger" data-action="restart">另存舊資料後重新開始</button>
    </div>`);
  app.querySelector('[data-action="copy"]').addEventListener('click', async () => {
    const ok = await copyText(raw);
    toast(ok ? '已複製' : '複製失敗，請手動選取上面的文字', ok ? 'info' : 'error');
  });
  app.querySelector('[data-action="restart"]').addEventListener('click', () => {
    if (!confirm('舊資料會另存一份在手機裡，然後用空白資料重新開始。確定嗎？')) return;
    if (!preserveCorrupted(raw)) {
      alert('另存舊資料失敗，為了保護資料，沒有重新開始。請先用「複製原始資料」保存。');
      return;
    }
    startWith(createDefaultData(), true);
  });
}

// ───────────── 啟動 ─────────────

function startWith(data, mustSave) {
  state.data = data;
  if (mustSave) save();
  renderShell();
}

function start() {
  const result = loadData();
  if (result.status === 'unavailable') {
    renderMessage('無法存取儲存空間', `<p>這個瀏覽器不允許 App 儲存資料（例如正在使用私密瀏覽）。請改用一般模式開啟。</p>
      <p class="hint">${escapeHtml(result.error)}</p>`);
  } else if (result.status === 'corrupt') {
    renderCorrupt(result.raw, result.error);
  } else if (result.status === 'migrationFailed') {
    renderMigrationFailed(result.error);
  } else {
    startWith(result.data, result.status === 'new');
  }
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
