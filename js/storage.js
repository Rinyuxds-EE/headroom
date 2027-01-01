// Headroom v3 儲存模組：讀寫 localStorage、判斷舊版資料、備份匯入匯出（SPEC 第 5 節、3.8）
// 所有讀寫都包在 try/catch 裡；資料損壞時不覆蓋；讀到舊版資料時只讀不寫。

export const STORAGE_KEY = 'headroom:data';
export const BEFORE_IMPORT_KEY = 'headroom:beforeImport';
export const CORRUPTED_PREFIX = 'headroom:corrupted:';
export const LAST_CHOICE_KEY = 'headroom:lastChoice';
export const DATA_VERSION = 3;
export const BACKUP_FILE_NAME = 'headroom-backup.json';

function defaultStore() {
  return window.localStorage;
}

// ───────────── id ─────────────

// crypto.randomUUID 只能在 https 或 localhost 使用，區網 IP 測試時用備用做法
export function newId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ───────────── 預設資料（SPEC 3.2、3.6） ─────────────

export function createDefaultData() {
  const item = (name, mode, order, extra = {}) => ({
    id: newId(), group: 'plan', name, amount: 0, cycle: 'period', dueMonth: null, oncePeriodId: null, mode, order, endedAfterPeriodId: null, ...extra,
  });
  return {
    version: DATA_VERSION,
    settings: {
      usualSalary: 0,
      payDay: 5,
      billDay: 7,
      tags: ['吃喝', '交通', '購物', '日用', '娛樂', '其他'],
      cards: ['中信 LINE Pay', '國泰 CUBE', '台新玫瑰', '富邦 Costco'].map((name, order) => ({ id: newId(), name, order })),
      lastBackupAt: null,
      subsAutoPay: true,   // 每期的訂閱已經轉成自動扣款（見 upgradeSubs）
    },
    items: [
      item('孝親', 'rest', 0),
      item('學貸', 'single', 1),
      item('投資', 'single', 2),
      item('約會', 'multi', 3),
      item('家庭支出', 'single', 4),
      item('保險費', 'single', 5, { cycle: 'yearly', dueMonth: 11 }),
    ],
    installments: [],
    periods: [],
    trips: [],
    entries: [],
  };
}

// ───────────── 格式檢查 ─────────────

const isInt = (v) => Number.isSafeInteger(v);
const isAmount = (v) => isInt(v) && v >= 0;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string';
const isDate = (v) => isText(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isMonth = (v) => isText(v) && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const isTag = (v) => v === undefined || v === null || (isInt(v) && v >= 0 && v <= 5);   // 計畫項目、分期的分類，選填
const isDay = (v) => isInt(v) && v >= 1 && v <= 28;
const isAmountMap = (v) => isObject(v) && Object.values(v).every(isAmount);
const isCardRow = (c) => isObject(c) && isText(c.name) && (c.amount === null || isAmount(c.amount));

// v3 格式檢查；正確回傳 null，錯誤回傳說明
export function validateV3(data) {
  if (!isObject(data)) return '資料不是物件';
  if (data.version !== DATA_VERSION) return `不是 v3 資料（version = ${data.version}）`;
  const s = data.settings;
  if (!isObject(s) || !isAmount(s.usualSalary) || !isDay(s.payDay) || !isDay(s.billDay)) return '設定格式錯誤';
  if (!Array.isArray(s.tags) || s.tags.length !== 6 || !s.tags.every(isText)) return '日常分類格式錯誤';
  if (!Array.isArray(s.cards) || !s.cards.every((c) => isObject(c) && isText(c.id) && isText(c.name) && isInt(c.order))) return '信用卡格式錯誤';
  for (const key of ['items', 'installments', 'periods', 'trips', 'entries']) {
    if (!Array.isArray(data[key])) return `${key} 不是陣列`;
  }
  // v9 的資料可能有結算連結（settleUrl），現在用不到，不檢查
  const itemOk = (i) => isObject(i) && isText(i.id) && isText(i.name) && isAmount(i.amount) && ['plan', 'sub'].includes(i.group)
    && ['period', 'yearly', 'once'].includes(i.cycle) && ['single', 'multi', 'rest', 'auto'].includes(i.mode)
    && (i.settleRemind === undefined || typeof i.settleRemind === 'boolean') && isTag(i.tag);
  if (!data.items.every(itemOk)) return '計畫項目格式錯誤';
  if (!data.installments.every((i) => isObject(i) && isText(i.id) && isText(i.name) && isAmount(i.amountPerPeriod) && isInt(i.periods)
    && isMonth(i.firstMonth) && isAmountMap(i.overrides) && isTag(i.tag))) return '分期格式錯誤';
  if (!data.periods.every((p) => isObject(p) && isText(p.id) && isDate(p.startDate) && isDate(p.nextPayDate) && p.startDate < p.nextPayDate
    && isAmount(p.salary) && isAmountMap(p.overrides) && isAmountMap(p.cuts) && Array.isArray(p.checks)
    && (p.settleSkipped === undefined || (Array.isArray(p.settleSkipped) && p.settleSkipped.every(isText)))
    && p.checks.every((c) => isObject(c) && isDate(c.date) && isInt(c.actual) && Array.isArray(c.cards) && c.cards.every(isCardRow))
    && (p.checkDraft === null || (isObject(p.checkDraft) && Array.isArray(p.checkDraft.cards) && p.checkDraft.cards.every(isCardRow)))
    && (p.snapshot === null || (isObject(p.snapshot) && isObject(p.snapshot.plan) && Array.isArray(p.snapshot.plan.items))))) return '期的格式錯誤';
  if (!data.trips.every((t) => isObject(t) && isDate(t.startDate) && (t.endDate === null || isDate(t.endDate)))) return '出差格式錯誤';
  if (!data.entries.every((e) => isObject(e) && isText(e.id) && isDate(e.date) && isAmount(e.amount) && ['daily', 'item', 'savings'].includes(e.source))) return '記帳格式錯誤';
  return null;
}

// ───────────── 訂閱轉成自動扣款（version 仍是 3，只轉一次） ─────────────

// 自動扣款推出之前的資料：每期的訂閱改成自動扣款，並記下已經轉過，之後使用者自己改掉的不會再被改回來。
// 不改原本的物件；每年的訂閱、其他項目、已經結束的期都不動
function upgradeSubs(data) {
  if (data.settings.subsAutoPay === true) return data;
  return {
    ...data,
    settings: { ...data.settings, subsAutoPay: true },
    items: data.items.map((i) => (i.group === 'sub' && i.cycle === 'period' ? { ...i, mode: 'auto' } : i)),
  };
}

// ───────────── 讀取 ─────────────

// 讀取資料（只讀，不寫入任何東西），回傳其中一種：
//   { status: 'ok', data }            正常
//   { status: 'new', data }           第一次使用
//   { status: 'old', raw }            舊版資料（version 不是 3），要先問使用者
//   { status: 'corrupt', raw, error } 資料損壞
//   { status: 'unavailable', error }  無法存取 localStorage
export function loadData(store) {
  let raw;
  try {
    raw = (store || defaultStore()).getItem(STORAGE_KEY);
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
  if (!isObject(parsed)) return { status: 'corrupt', raw, error: '資料不是物件' };
  if (parsed.version !== DATA_VERSION) return { status: 'old', raw };
  const problem = validateV3(parsed);
  return problem ? { status: 'corrupt', raw, error: problem } : { status: 'ok', data: upgradeSubs(parsed) };
}

// ───────────── 寫入 ─────────────

function write(key, text, store) {
  try {
    (store || defaultStore()).setItem(key, text);
    return true;
  } catch (err) {
    return false;
  }
}

export const saveData = (data, store) => write(STORAGE_KEY, JSON.stringify(data), store);
export const preserveCorrupted = (raw, store, now = new Date()) => write(CORRUPTED_PREFIX + now.toISOString(), raw, store);
// 匯入前先把目前的資料另存一份（只保留最近一次）
export const stashBeforeImport = (data, store) => write(BEFORE_IMPORT_KEY, JSON.stringify(data), store);

// 刪除所有 headroom: 開頭的項目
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

// ───────────── 上次記帳的選擇（偏好，不是預算資料，SPEC 3.3） ─────────────

// { source, daily: 分類索引, savings: 分類索引, item: 項目 id }
export function readLastChoice(store) {
  const empty = { source: 'daily', daily: 0, savings: 0, item: null };
  try {
    const saved = JSON.parse((store || defaultStore()).getItem(LAST_CHOICE_KEY));
    return isObject(saved) ? { ...empty, ...saved } : empty;
  } catch (err) {
    return empty;
  }
}

export const writeLastChoice = (choice, store) => write(LAST_CHOICE_KEY, JSON.stringify(choice), store);

// ───────────── 備份 ─────────────

// 檔案裡的 lastBackupAt 就是這次備份的時間
export function serializeBackup(data, nowIso) {
  return JSON.stringify({ ...data, settings: { ...data.settings, lastBackupAt: nowIso } }, null, 2);
}

// 讀取備份檔，只接受 v3。回傳 { ok: true, data } 或 { ok: false, error }
export function parseBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: '這不是 Headroom 的備份檔（JSON 格式錯誤）' };
  }
  if (isObject(parsed) && (parsed.version === 1 || parsed.version === 2)) return { ok: false, error: '這是舊版備份，v3 不能匯入' };
  const problem = validateV3(parsed);
  return problem ? { ok: false, error: `備份檔格式不正確：${problem}` } : { ok: true, data: upgradeSubs(parsed) };
}
