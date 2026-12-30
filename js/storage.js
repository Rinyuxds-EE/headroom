// Headroom v2 儲存模組：讀寫 localStorage、v1 搬移、備份匯入匯出（SPEC 第 5、6 節、3.8）
// 所有讀寫都包在 try/catch 裡；資料損壞或搬移失敗時，絕不覆蓋原本的資料。

import { itemMonthly } from './calc.js';

export const STORAGE_KEY = 'headroom:data';
export const V1_BACKUP_KEY = 'headroom:v1backup';
export const BEFORE_IMPORT_KEY = 'headroom:beforeImport';
export const CORRUPTED_PREFIX = 'headroom:corrupted:';
export const DATE_MODE_KEY = 'headroom:dateMode';
export const DATA_VERSION = 2;

function defaultStore() {
  return window.localStorage;
}

// ───────────── id ─────────────

// crypto.randomUUID 只能在 https 或 localhost 使用，區網 IP 測試時用備用做法
export function newId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ───────────── 預設資料 ─────────────

// 第一次開啟 App 時的資料
export function createDefaultData() {
  return {
    version: DATA_VERSION,
    settings: {
      defaultSalary: 0,
      checkDay: 7,
      familyMeal: 0,
      dateBudget: 0,
      payback: null,
      lastBackupAt: null,
    },
    fixedExpenses: ['孝親', '學貸', '投資'].map((name, i) => ({
      id: newId(), name, amount: 0, cycle: 'monthly', dueMonth: null, order: i,
    })),
    subscriptions: [],
    installments: [],
    periods: [],
    trips: [],
    entries: [],
    legacy: null,
  };
}

// ───────────── 格式檢查 ─────────────

const isInt = (v) => Number.isSafeInteger(v);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isMonth = (v) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const isDateStr = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function planItemProblem(f, label) {
  if (!isObject(f) || typeof f.name !== 'string' || !isInt(f.amount)) return `${label}項目格式錯誤`;
  if (f.cycle !== 'monthly' && f.cycle !== 'yearly') return `${label}週期格式錯誤`;
  return null;
}

function installmentProblem(inst) {
  if (!isObject(inst) || !isInt(inst.amountPerPeriod) || !isInt(inst.periods) || !isMonth(inst.firstMonth)) {
    return '分期項目格式錯誤';
  }
  return null;
}

// v2 格式檢查；正確回傳 null，錯誤回傳說明
export function validateV2(data) {
  if (!isObject(data)) return '資料不是物件';
  if (data.version !== 2) return `不是 v2 資料（version = ${data.version}）`;
  const s = data.settings;
  if (!isObject(s)) return '缺少 settings';
  for (const key of ['defaultSalary', 'familyMeal', 'dateBudget']) {
    if (!isInt(s[key])) return `settings.${key} 不是整數`;
  }
  if (!isInt(s.checkDay) || s.checkDay < 1 || s.checkDay > 28) return 'settings.checkDay 要是 1–28';
  if (s.payback !== null && !isInt(s.payback)) return 'settings.payback 格式錯誤';
  for (const [key, label] of [['fixedExpenses', '固定支出'], ['subscriptions', '會員訂閱']]) {
    if (!Array.isArray(data[key])) return `${key} 不是陣列`;
    for (const f of data[key]) {
      const p = planItemProblem(f, label);
      if (p) return p;
    }
  }
  if (!Array.isArray(data.installments)) return 'installments 不是陣列';
  for (const inst of data.installments) {
    const p = installmentProblem(inst);
    if (p) return p;
  }
  if (!Array.isArray(data.periods)) return 'periods 不是陣列';
  for (const p of data.periods) {
    if (!isObject(p) || !isMonth(p.salaryMonth) || !isDateStr(p.checkDate) || !isDateStr(p.nextCheckDate)
      || typeof p.checkAt !== 'string' || !isObject(p.check) || !Array.isArray(p.extraIncome)) {
      return '對帳紀錄格式錯誤';
    }
  }
  if (!Array.isArray(data.trips)) return 'trips 不是陣列';
  for (const t of data.trips) {
    if (!isObject(t) || !isDateStr(t.startDate) || (t.endDate !== null && !isDateStr(t.endDate))) return '出差紀錄格式錯誤';
  }
  if (!Array.isArray(data.entries)) return 'entries 不是陣列';
  for (const e of data.entries) {
    if (!isObject(e) || !isDateStr(e.date) || !isInt(e.amount) || typeof e.isDate !== 'boolean') return '記帳記錄格式錯誤';
  }
  if (data.legacy !== null && !isObject(data.legacy)) return 'legacy 格式錯誤';
  return null;
}

// v1 格式檢查（跟 v1 的規則一樣，SPEC_v1 第 5 節）
export function validateV1(data) {
  if (!isObject(data)) return '資料不是物件';
  if (data.version !== 1) return `不是 v1 資料（version = ${data.version}）`;
  const s = data.settings;
  if (!isObject(s) || !isInt(s.defaultSalary) || !isInt(s.dailyLiving) || !isMonth(s.startMonth)) return 'v1 settings 格式錯誤';
  if (!Array.isArray(data.fixedExpenses)) return 'v1 fixedExpenses 不是陣列';
  for (const f of data.fixedExpenses) {
    const p = planItemProblem(f, '固定支出');
    if (p) return p;
  }
  if (data.subscriptions !== undefined) {
    if (!Array.isArray(data.subscriptions)) return 'v1 subscriptions 不是陣列';
    for (const f of data.subscriptions) {
      const p = planItemProblem(f, '會員訂閱');
      if (p) return p;
    }
  }
  if (!Array.isArray(data.installments)) return 'v1 installments 不是陣列';
  for (const inst of data.installments) {
    const p = installmentProblem(inst);
    if (p) return p;
  }
  if (!Array.isArray(data.categories)) return 'v1 categories 不是陣列';
  if (!isObject(data.months)) return 'v1 months 不是物件';
  if (!Array.isArray(data.entries)) return 'v1 entries 不是陣列';
  for (const e of data.entries) {
    if (!isObject(e) || typeof e.date !== 'string' || !isInt(e.amount)) return 'v1 記帳記錄格式錯誤';
  }
  return null;
}

// ───────────── v1 → v2 搬移（SPEC 第 6 節） ─────────────

const copy = (v) => JSON.parse(JSON.stringify(v));

// 把 v1 資料轉成 v2（純轉換，不讀寫 localStorage）
export function migrateV1(v1, nowIso) {
  const fixedAll = copy(v1.fixedExpenses || []);
  // 名稱包含「約會」的固定支出：移出固定支出，金額（年繳用每月攤提）加總成約會預算
  const dateItems = fixedAll.filter((f) => f.name.includes('約會'));
  const fixedExpenses = fixedAll
    .filter((f) => !f.name.includes('約會'))
    .sort((a, b) => a.order - b.order)
    .map((f, i) => ({ ...f, order: i }));
  const dateBudget = dateItems.reduce((sum, f) => sum + itemMonthly(f), 0);

  return {
    version: DATA_VERSION,
    settings: {
      defaultSalary: v1.settings.defaultSalary,
      checkDay: 7,
      familyMeal: 0,
      dateBudget,
      payback: null,
      lastBackupAt: v1.settings.lastBackupAt ?? null,
    },
    fixedExpenses,
    subscriptions: copy(v1.subscriptions || []),
    installments: copy(v1.installments || []),
    periods: [],
    trips: [],
    entries: [],
    legacy: {
      migratedAt: nowIso,
      noticePending: true,          // 第一次打開顯示一次性的升級說明
      dailyLiving: v1.settings.dailyLiving,
      startMonth: v1.settings.startMonth,
      categories: copy(v1.categories || []),
      months: copy(v1.months || {}),
      entries: copy(v1.entries || []),
      movedToDateBudget: dateItems,   // 移到約會預算的原固定支出項目
      original: copy(v1),             // 完整的 v1 資料，供「匯出舊版資料」使用，確保不會少任何東西
    },
  };
}

// 檢查搬移前後筆數和金額合計一致；一致回傳 null
export function migrationProblem(v1, v2) {
  const sum = (list) => list.reduce((s, x) => s + x.amount, 0);
  const v1Entries = v1.entries || [];
  const legacyEntries = (v2.legacy && v2.legacy.entries) || [];
  if (legacyEntries.length !== v1Entries.length) return '舊記帳筆數不一致';
  if (sum(legacyEntries) !== sum(v1Entries)) return '舊記帳金額合計不一致';
  const fixedBack = v2.fixedExpenses.length + v2.legacy.movedToDateBudget.length;
  if (fixedBack !== v1.fixedExpenses.length) return '固定支出筆數不一致';
  if (sum(v2.fixedExpenses) + sum(v2.legacy.movedToDateBudget) !== sum(v1.fixedExpenses)) return '固定支出金額不一致';
  if (v2.subscriptions.length !== (v1.subscriptions || []).length) return '會員訂閱筆數不一致';
  if (sum(v2.subscriptions) !== sum(v1.subscriptions || [])) return '會員訂閱金額不一致';
  if (v2.installments.length !== v1.installments.length) return '分期筆數不一致';
  if (JSON.stringify(v2.installments) !== JSON.stringify(v1.installments)) return '分期內容不一致';
  if (v2.legacy.categories.length !== v1.categories.length) return '舊類別筆數不一致';
  if (Object.keys(v2.legacy.months).length !== Object.keys(v1.months).length) return '舊月份資料筆數不一致';
  if (v2.settings.defaultSalary !== v1.settings.defaultSalary) return '預設薪水不一致';
  return validateV2(v2);
}

// ───────────── 讀取 ─────────────

// 讀取資料，回傳其中一種：
//   { status: 'ok', data }                 正常（v2）
//   { status: 'new', data }                第一次使用（尚未儲存）
//   { status: 'migrated', data }           剛從 v1 搬移完成（已寫入並讀回檢查）
//   { status: 'migrationFailed', error }   搬移失敗，什麼都沒改
//   { status: 'corrupt', raw, error }      資料損壞，raw 是原始字串
//   { status: 'unavailable', error }       無法存取 localStorage
export function loadData(store, nowIso = new Date().toISOString()) {
  const s = store || null;
  let raw;
  try {
    raw = (s || defaultStore()).getItem(STORAGE_KEY);
  } catch (err) {
    return { status: 'unavailable', error: String((err && err.message) || err) };
  }
  if (raw === null) return { status: 'new', data: createDefaultData() };

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { status: 'corrupt', raw, error: `JSON 格式錯誤：${err.message}` };
  }

  if (parsed && parsed.version === 1) {
    const problem = validateV1(parsed);
    if (problem) return { status: 'corrupt', raw, error: problem };
    return migrateStored(raw, parsed, s || defaultStore(), nowIso);
  }

  const problem = validateV2(parsed);
  if (problem) return { status: 'corrupt', raw, error: problem };
  return { status: 'ok', data: parsed };
}

// 把 localStorage 裡的 v1 資料搬到 v2（SPEC 第 6 節的 1～3 步）
function migrateStored(raw, v1, store, nowIso) {
  // 1. 先把原始字串完整存到 headroom:v1backup；已經有就不覆蓋；存失敗就停止
  try {
    if (store.getItem(V1_BACKUP_KEY) === null) store.setItem(V1_BACKUP_KEY, raw);
    if (store.getItem(V1_BACKUP_KEY) === null) throw new Error('備份沒有寫進去');
  } catch (err) {
    return { status: 'migrationFailed', error: `無法先備份舊資料（${(err && err.message) || err}），沒有改動任何資料。` };
  }

  // 2. 轉換並檢查
  const v2 = migrateV1(v1, nowIso);
  const problem = migrationProblem(v1, v2);
  if (problem) return { status: 'migrationFailed', error: `轉換檢查失敗：${problem}。沒有改動任何資料。` };

  // 3. 寫入後再讀回來檢查一次；失敗就把原始資料寫回去
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(v2));
    const back = JSON.parse(store.getItem(STORAGE_KEY));
    const backProblem = migrationProblem(v1, back);
    if (backProblem) throw new Error(backProblem);
    return { status: 'migrated', data: back };
  } catch (err) {
    try {
      store.setItem(STORAGE_KEY, raw);
    } catch (restoreErr) {
      // 寫回失敗時，舊資料仍完整保存在 headroom:v1backup
    }
    return { status: 'migrationFailed', error: `寫入新資料後檢查失敗（${(err && err.message) || err}），已還原舊資料。` };
  }
}

// ───────────── 寫入 ─────────────

export function saveData(data, store) {
  try {
    (store || defaultStore()).setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch (err) {
    return false;
  }
}

export function preserveCorrupted(raw, store, now = new Date()) {
  try {
    (store || defaultStore()).setItem(CORRUPTED_PREFIX + now.toISOString(), raw);
    return true;
  } catch (err) {
    return false;
  }
}

// 刪除所有 headroom: 開頭的項目（清除所有資料，跟 v1 的 3.10 一樣）
export function clearAllData(store) {
  try {
    const s = store || defaultStore();
    const keys = [];
    for (let i = 0; i < s.length; i += 1) {
      const key = s.key(i);
      if (key && key.startsWith('headroom:')) keys.push(key);
    }
    keys.forEach((key) => s.removeItem(key));
    return true;
  } catch (err) {
    return false;
  }
}

// ───────────── 約會選擇（偏好，不是預算資料，SPEC 3.3） ─────────────

// 回傳這一期的選擇：true = 有約會；新的一期（或沒存過）預設有約會
export function readDateMode(periodId, store) {
  try {
    const raw = (store || defaultStore()).getItem(DATE_MODE_KEY);
    if (!raw) return true;
    const saved = JSON.parse(raw);
    return saved && saved.periodId === periodId ? saved.withDate !== false : true;
  } catch (err) {
    return true;
  }
}

export function writeDateMode(periodId, withDate, store) {
  try {
    (store || defaultStore()).setItem(DATE_MODE_KEY, JSON.stringify({ periodId, withDate }));
  } catch (err) {
    // 存不了也沒關係，下次預設有約會
  }
}

// ───────────── 備份（SPEC 3.8，做法跟 v1 的 3.9 一樣） ─────────────

export const BACKUP_FILE_NAME = 'headroom-backup.json';

export function backupFileName() {
  return BACKUP_FILE_NAME;
}

// 檔案裡的 lastBackupAt 就是這次備份的時間
export function serializeBackup(data, nowIso) {
  const c = copy(data);
  c.settings.lastBackupAt = nowIso;
  return JSON.stringify(c, null, 2);
}

// 讀取備份檔：同時接受 v1 和 v2；v1 自動轉換
// 回傳 { ok: true, data, fromV1 } 或 { ok: false, error }
export function parseBackup(text, nowIso = new Date().toISOString()) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: '這不是 Headroom 的備份檔（JSON 格式錯誤）' };
  }
  if (parsed && parsed.version === 1) {
    const problem = validateV1(parsed);
    if (problem) return { ok: false, error: `舊版備份檔格式不正確：${problem}` };
    const v2 = migrateV1(parsed, nowIso);
    const mp = migrationProblem(parsed, v2);
    if (mp) return { ok: false, error: `舊版備份檔轉換失敗：${mp}` };
    return { ok: true, data: v2, fromV1: true };
  }
  const problem = validateV2(parsed);
  if (problem) return { ok: false, error: `備份檔格式不正確：${problem}` };
  return { ok: true, data: parsed, fromV1: false };
}

// 匯入前先把目前的資料另存一份（只保留最近一次）
export function stashBeforeImport(data, store) {
  try {
    (store || defaultStore()).setItem(BEFORE_IMPORT_KEY, JSON.stringify(data));
    return true;
  } catch (err) {
    return false;
  }
}

// 「匯出舊版資料」的內容：優先用搬移時存的原始字串，沒有就用 legacy 裡的完整 v1 資料
export function legacyExportText(data, store) {
  try {
    const raw = (store || defaultStore()).getItem(V1_BACKUP_KEY);
    if (raw) return raw;
  } catch (err) {
    // 讀不到就用下面的
  }
  return data.legacy && data.legacy.original ? JSON.stringify(data.legacy.original, null, 2) : null;
}
