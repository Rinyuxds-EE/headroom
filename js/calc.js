// Headroom v3 計算模組（SPEC 第 4 節）
// 全部是純函式：只看傳進來的參數，不碰畫面、不碰 localStorage、不自己讀現在時間。
// 金額一律整數，除法一律 floor（比率用四捨五入）。每年的項目不先留錢，繳的時候從存款付。

// ───────────── 日期工具 ─────────────

function pad2(n) {
  return String(n).padStart(2, '0');
}

// "YYYY-MM-DD" → 從 1970-01-01 起算的第幾天（用 UTC 算，避免時區和日光節約時間的影響）
function dayNumber(date) {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

// 兩個日期相差幾天（to − from）
export function daysBetween(from, to) {
  return dayNumber(to) - dayNumber(from);
}

// 日期加減天數
export function addDays(date, n) {
  const t = new Date((dayNumber(date) + n) * 86400000);
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

// 月份加減，例如 addMonths("2026-12", 1) → "2027-01"
export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  return `${ny}-${pad2(total - ny * 12 + 1)}`;
}

// 兩個月份相差幾個月（to − from）
export function monthDiff(from, to) {
  const [ay, am] = from.split('-').map(Number);
  const [by, bm] = to.split('-').map(Number);
  return (by * 12 + bm) - (ay * 12 + am);
}

// "YYYY-MM-DD" → "YYYY-MM"
export function monthOf(date) {
  return date.slice(0, 7);
}

// Date 物件 → 當地日期 "YYYY-MM-DD"（不用 toISOString，那是 UTC，台灣早上 8 點前會變成前一天）
export function toDateString(dateObj) {
  return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
}

// 星期幾，例如 "2027-01-12" → "二"
export function weekdayLabel(date) {
  const t = new Date(dayNumber(date) * 86400000);
  return '日一二三四五六'[t.getUTCDay()];
}

// "2027-01-12" → "1/12"
export function shortDate(date) {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}

// 檢查日期字串是不是真的存在，例如 2027-02-30 不存在
export function isValidDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  return addDays(date, 0) === date;
}

// ───────────── 金額 ─────────────

// 使用者輸入的文字 → 0 以上的整數（可以有千分位逗號）；不合法回傳 null
export function parseAmount(text) {
  const s = String(text).trim().replace(/,/g, '');
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

// 金額加千分位，例如 -1500 → "−1,500"
export function formatAmount(n) {
  return String(n).replace('-', '−').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const sumBy = (list, fn) => list.reduce((s, x) => s + fn(x), 0);

// 某個月的第 day 天；那個月沒有這一天就用月底
function dayInMonth(month, day) {
  const last = daysBetween(`${month}-01`, `${addMonths(month, 1)}-01`);
  return `${month}-${pad2(Math.min(day, last))}`;
}

// 下次領薪日的預設值：入帳日的下個月、大約幾號領薪（SPEC 3.1；不計算假日）
export function defaultNextPayDate(startDate, payDay) {
  return dayInMonth(addMonths(monthOf(startDate), 1), payDay);
}

// ───────────── 期 ─────────────

// 日期屬於第幾期：開始日 ≤ 日期的最後一期；早於第一期回傳 -1
export function periodIndexOf(date, periods) {
  for (let i = periods.length - 1; i >= 0; i -= 1) {
    if (date >= periods[i].startDate) return i;
  }
  return -1;
}

// 這一期最後一天 = 下次領薪日的前一天
export function periodEnd(period) {
  return addDays(period.nextPayDate, -1);
}

// 這期薪水（4.1）：比平常多而且選「存款」時用平常的薪水。
// 平常的薪水用這期開始時記下的，之後在設定裡改不會影響這一期。
export function periodSalary(period) {
  const usual = period.usualSalary || 0;
  return period.extraTo === 'savings' && usual > 0 && period.salary > usual ? usual : period.salary;
}

// 這期出差天數：出發日算出差，回來日算在家；還沒回來就算到今天（包含今天）
export function awayDays(trips, period, today) {
  return sumBy(trips || [], (t) => {
    const from = t.startDate > period.startDate ? t.startDate : period.startDate;
    let to = t.endDate === null ? addDays(today, 1) : t.endDate;
    if (to > period.nextPayDate) to = period.nextPayDate;
    return Math.max(0, daysBetween(from, to));
  });
}

// 目前進行中的出差（還沒回來）；沒有就是 null
export function activeTrip(data) {
  return data.trips.find((t) => t.endDate === null) || null;
}

// ───────────── 計畫項目、分期 ─────────────

// 平常每期要留的錢。每年的項目不先留，繳的時候從存款付
export function itemBase(item) {
  return item.cycle === 'yearly' ? 0 : item.amount;
}

// 自動扣款：只先留錢、不用記帳，做法跟分期一樣。每年的項目不適用
export function isAutoPay(item) {
  return item.mode === 'auto' && item.cycle !== 'yearly';
}

// 項目在第 index 期要不要留錢（只有這期、下期起不再出現）
export function isItemActive(item, periods, index) {
  const period = periods[index] || null;
  if (item.cycle === 'once') {
    // 還沒開始第一期時先建立的「只有這期」，算第一期的
    if (item.oncePeriodId === null) return index <= 0;
    return !!period && item.oncePeriodId === period.id;
  }
  if (item.endedAfterPeriodId) {
    const last = periods.findIndex((p) => p.id === item.endedAfterPeriodId);
    return index <= last;
  }
  return true;
}

// 分期在這個月是第幾期（從 1 開始）；不在期間內回傳 null
export function installmentIndex(inst, month) {
  const k = monthDiff(inst.firstMonth, month) + 1;
  return k >= 1 && k <= inst.periods ? k : null;
}

// 分期在這個月要留多少（有個別月份調整就用調整後的）
export function installmentAmount(inst, month) {
  if (installmentIndex(inst, month) === null) return 0;
  const overrides = inst.overrides || {};
  return month in overrides ? overrides[month] : inst.amountPerPeriod;
}

export function isInstallmentFinished(inst, month) {
  return monthDiff(inst.firstMonth, month) >= inst.periods;
}

const byOrder = (a, b) => (a.group === b.group ? a.order - b.order : (a.group === 'plan' ? -1 : 1));

// 第 index 期的計畫（還沒有記帳）。index = -1 是還沒開始第一期時的草稿
function livePlan(data, index, today) {
  const period = data.periods[index] || null;
  const overrides = period ? period.overrides : {};
  const cuts = period ? period.cuts : {};
  const items = data.items
    .filter((it) => isItemActive(it, data.periods, index))
    .sort(byOrder)
    .map((it) => ({
      id: it.id, group: it.group, name: it.name, amount: it.amount, cycle: it.cycle, dueMonth: it.dueMonth, mode: it.mode,
      // 每年的項目不先留錢，以前設過的「只改這期」「調整計畫」都不算
      reserved: it.cycle !== 'yearly' && it.id in overrides ? overrides[it.id] : itemBase(it),
      cut: it.cycle === 'yearly' || isAutoPay(it) ? 0 : cuts[it.id] || 0,
    }));
  const month = monthOf(period ? period.startDate : today);
  const installments = data.installments
    .map((inst) => ({ id: inst.id, name: inst.name, amount: installmentAmount(inst, month), k: installmentIndex(inst, month), periods: inst.periods }))
    .filter((inst) => inst.k !== null);
  const salary = period ? periodSalary(period) : data.settings.usualSalary;
  const reservedTotal = sumBy(items, (i) => i.reserved) + sumBy(installments, (i) => i.amount);
  const cutDaily = cuts.daily || 0;
  return { salary, items, installments, reservedTotal, cutDaily, daily: salary - reservedTotal - cutDaily };
}

// ───────────── 一期的完整計算（4.1、4.2） ─────────────

// 項目、分期的分類（0–5，沒有就是 null）。過去的期也用現在的分類；已經刪除的用刪除時記在快照裡的
function tagOf(list, x) {
  const now = list.find((i) => i.id === x.id) || x;
  return now.tag ?? null;
}

// 刪除項目或分期之前，把它的分類記進過去各期的快照。key 是 'items' 或 'installments'；回傳新的 periods
export function keepDeletedTag(periods, key, x) {
  if ((x.tag ?? null) === null) return periods;
  return periods.map((p) => (!p.snapshot ? p : {
    ...p, snapshot: { ...p.snapshot, plan: { ...p.snapshot.plan, [key]: p.snapshot.plan[key].map((i) => (i.id === x.id ? { ...i, tag: x.tag } : i)) } },
  }));
}

// 過去的期（有快照）用快照的計畫，目前這一期用現在的計畫。
export function periodView(data, index, today) {
  const period = data.periods[index] || null;
  const snap = period && period.snapshot;
  const plan = snap ? clone(snap.plan) : livePlan(data, index, today);
  const entries = period ? data.entries.filter((e) => periodIndexOf(e.date, data.periods) === index) : [];

  // 有記帳、但這一期的計畫裡沒有的項目（例如晚按「薪水進來」時移到新的一期）：留 0，全部算超過
  for (const e of entries) {
    if (e.source === 'item' && !plan.items.some((i) => i.id === e.itemId)) {
      const it = data.items.find((i) => i.id === e.itemId);
      plan.items.push({
        id: e.itemId, group: it ? it.group : 'plan', name: it ? it.name : '已刪除的項目', amount: 0,
        cycle: 'period', dueMonth: null, mode: 'single', reserved: 0, cut: 0,
      });
    }
  }

  // 每個項目：依日期、建立時間累加，超過「項目可用」的部分照那一筆選的日常或存款算
  const overByEntry = {};
  let overDaily = 0;
  const items = plan.items.map((it) => {
    const available = Math.max(0, it.reserved - it.cut);
    // 每年的項目全部從存款付。改版前結束的期，快照裡有留錢，照當時的算法
    const savingsOnly = it.cycle === 'yearly' && it.reserved === 0;
    const auto = isAutoPay(it);
    const own = entries.filter((e) => e.source === 'item' && e.itemId === it.id).sort(compareEntries);
    let paid = 0;
    let over = 0;
    for (const e of own) {
      const before = Math.max(0, paid - available);
      paid += e.amount;
      const part = Math.max(0, paid - available) - before;
      if (part > 0) {
        overByEntry[e.id] = part;
        over += part;
        if (e.overTo !== 'savings' && !savingsOnly) overDaily += part;
      }
    }
    // 自動扣款整期都算全額；改成自動扣款之前記的帳會保留，但不會再扣一次
    const remaining = auto ? available : Math.max(0, available - paid);
    // 一次付清：有任何一筆就算已付；分次用、期末付剩下的：用完才算；自動扣款不用付
    const done = auto ? false : it.mode === 'single' ? own.length > 0 : own.length > 0 && remaining === 0;
    return {
      ...it, tag: tagOf(data.items, it), savingsOnly, auto, available, paid, over, remaining, done,
      needLeft: it.mode === 'single' && own.length > 0 ? 0 : remaining,   // 對帳「這期還要用」用
      spent: auto ? available + over : paid,   // 明細圓環用：自動扣款用計畫金額，不管有沒有記帳
      entryIds: own.map((e) => e.id),
    };
  });

  const totalDays = period ? daysBetween(period.startDate, period.nextPayDate) : 0;
  const away = period ? (snap ? snap.awayDays : awayDays(data.trips, period, today)) : 0;
  const homeDays = totalDays - away;
  const dailyAvailable = period ? Math.floor((plan.daily * homeDays) / totalDays) : plan.daily;
  const dailyEntries = entries.filter((e) => e.source === 'daily');
  const dailySpent = sumBy(dailyEntries, (e) => e.amount);
  const todaySpent = sumBy(dailyEntries.filter((e) => e.date === today), (e) => e.amount);
  const dailyLeft = dailyAvailable - dailySpent - overDaily;
  const daysLeft = period ? daysBetween(today, period.nextPayDate) : 0;   // 包含今天，不含領薪日
  const quota = daysLeft > 0 ? Math.max(0, Math.floor((dailyLeft + todaySpent) / daysLeft)) : 0;
  const installmentsTotal = sumBy(plan.installments, (i) => i.amount);

  return {
    index, period, ...plan, items, installments: plan.installments.map((i) => ({ ...i, tag: tagOf(data.installments, i) })), installmentsTotal, entries, overByEntry,
    totalDays, awayDays: away, homeDays, dailyAvailable, dailySpent, overDaily, dailyLeft,
    todaySpent, daysLeft, quota, todayCan: quota - todaySpent,
    tomorrow: daysLeft > 1 ? Math.max(0, Math.floor(dailyLeft / (daysLeft - 1))) : null,   // null = 這期最後一天
    lastDay: daysLeft === 1,
    waitingSalary: !!period && today >= period.nextPayDate,
    need: Math.max(0, dailyLeft) + sumBy(items, (i) => i.needLeft) + installmentsTotal,     // 4.3 這期還要用
  };
}

function compareEntries(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return (a.createdAt || '') < (b.createdAt || '') ? -1 : 1;
}

// 目前這一期
export function currentView(data, today) {
  return periodView(data, data.periods.length - 1, today);
}

// 結束一期時存的快照（3.9）：薪水、計畫、日常、出差天數
export function buildSnapshot(data, index) {
  const period = data.periods[index];
  const end = periodEnd(period);
  return {
    plan: livePlan(data, index, end),
    actualSalary: period.salary,
    awayDays: awayDays(data.trips, period, end),
  };
}

// ───────────── 3.1 薪水進來 ─────────────

// 上一期「期末付剩下的」還剩多少（假設新的一期從 startDate 開始）
export function closingRest(data, startDate) {
  const index = data.periods.length - 1;
  if (index < 0) return [];
  const d = clone(data);
  d.periods[index].nextPayDate = startDate;
  d.entries = d.entries.filter((e) => e.date < startDate);
  return periodView(d, index, addDays(startDate, -1)).items
    .filter((i) => i.mode === 'rest' && i.remaining > 0)
    .map((i) => ({ id: i.id, name: i.name, remaining: i.remaining }));
}

// ───────────── 4.6 結算提醒 ─────────────

// 可以開「領薪前提醒我結算」的項目：每期、只有這期的計畫項目（訂閱、每年、自動扣款不適用）
export function canSettle(item) {
  return item.group === 'plan' && item.cycle !== 'yearly' && !isAutoPay(item);
}

// 從哪天開始提醒：下次領薪日前 3 天、下次領薪日那個月的 1 號，取較晚的
export function settleStart(nextPayDate) {
  const before = addDays(nextPayDate, -3);
  const first = `${monthOf(nextPayDate)}-01`;
  return before > first ? before : first;
}

// 從哪天開始的記帳算處理完：就是提醒開始那天。領薪日是 1 號時，提醒從領薪日才開始，
// 但記帳會帶入前一天（這期最後一天），所以前一天的也要算
function settledFrom(payDate) {
  const [start, last] = [settleStart(payDate), addDays(payDate, -1)];
  return start < last ? start : last;
}

// 目前這一期開了提醒、還沒處理的項目：from（含）之後有記帳就算處理完；這期按過「這期不用」的不算
function pendingSettle(data, from) {
  const index = data.periods.length - 1;
  const skipped = data.periods[index].settleSkipped || [];
  return data.items
    .filter((i) => i.settleRemind === true && canSettle(i) && isItemActive(i, data.periods, index) && !skipped.includes(i.id)
      && !data.entries.some((e) => e.source === 'item' && e.itemId === i.id && e.date >= from))
    .sort(byOrder)
    .map((i) => ({ id: i.id, name: i.name }));
}

// 首頁的結算提醒；不用提醒時是 null
// month：這一期開始日的月份
// date：記帳預設的日期。到了領薪日還沒開始新的一期時，是這期最後一天（不然會跑到新的一期）；其他是今天
export function settleReminder(data, today) {
  const period = data.periods[data.periods.length - 1];
  if (!period) return null;
  const items = today >= settleStart(period.nextPayDate) ? pendingSettle(data, settledFrom(period.nextPayDate)) : [];
  if (!items.length) return null;
  return { month: Number(period.startDate.slice(5, 7)), items, date: today >= period.nextPayDate ? periodEnd(period) : today };
}

// 「薪水進來」時還沒處理的結算（假設新的一期從 startDate 開始）。提早領薪時，開始日也跟著提早
export function closingSettle(data, startDate) {
  const period = data.periods[data.periods.length - 1];
  if (!period) return [];
  const [a, b] = [settledFrom(period.nextPayDate), settledFrom(startDate)];
  return pendingSettle(data, a < b ? a : b);
}

// 開始日的檢查：不能是未來，要晚於上一期的開始日；可以用回傳 null
export function startDateProblem(date, today, periods) {
  if (!isValidDate(date)) return '日期格式不正確';
  if (date > today) return '不能選未來的日子';
  const last = periods[periods.length - 1];
  if (last && date <= last.startDate) return `要晚於上一期的開始日（${shortDate(last.startDate)}）`;
  return null;
}

// 開始新的一期，回傳新的資料（不改原本的）
// input：{ id, salary, extraTo, startDate, nextPayDate, rest: { itemId: 'paid' | 'keep' }, settle: { itemId: 金額 }, makeId, nowIso }
export function startPeriod(data, input) {
  const rest = closingRest(data, input.startDate);
  const settle = closingSettle(data, input.startDate);
  const d = clone(data);
  const prevIndex = d.periods.length - 1;
  if (!d.settings.usualSalary) d.settings.usualSalary = input.salary;
  if (prevIndex >= 0) {
    const prev = d.periods[prevIndex];
    prev.nextPayDate = input.startDate;      // 實際領薪日，兩期之間不會有空隙或重疊
    prev.checkDraft = null;
    for (const r of rest) {
      if ((input.rest || {})[r.id] !== 'paid') continue;
      d.entries.push({
        id: input.makeId(), amount: r.remaining, date: addDays(input.startDate, -1), note: '', createdAt: input.nowIso,
        source: 'item', itemId: r.id, tag: null, overTo: 'daily',
      });
    }
    // 上一期的結算：有填金額才記，日期是上一期最後一天
    for (const s of settle) {
      const amount = (input.settle || {})[s.id];
      if (!amount) continue;
      d.entries.push({
        id: input.makeId(), amount, date: addDays(input.startDate, -1), note: '', createdAt: input.nowIso,
        source: 'item', itemId: s.id, tag: null, overTo: 'daily',
      });
    }
    prev.snapshot = buildSnapshot(d, prevIndex);
  } else {
    d.items.forEach((it) => { if (it.cycle === 'once' && it.oncePeriodId === null) it.oncePeriodId = input.id; });
  }
  d.periods.push({
    id: input.id, startDate: input.startDate, nextPayDate: input.nextPayDate,
    salary: input.salary, usualSalary: d.settings.usualSalary, extraTo: input.extraTo,
    overrides: {}, cuts: {}, checkDraft: null, checks: [], checkReminderHidden: false, snapshot: null,
  });
  return d;
}

// ───────────── 3.2 計畫 ─────────────

// 項目在目前這一期有沒有記帳
export function hasEntriesIn(data, itemId, index) {
  return data.entries.some((e) => e.source === 'item' && e.itemId === itemId && periodIndexOf(e.date, data.periods) === index);
}

// 「這期用不到了」：這期改成已經用掉的金額（調整計畫時少留的要加回去，不然用掉的會變成超過）
export function releaseAmount(viewItem) {
  return Math.min(viewItem.paid, viewItem.available) + viewItem.cut;
}

// ───────────── 3.3 記帳 ─────────────

// 記帳日期檢查；可以用回傳 null
export function entryDateProblem(date, today, periods) {
  if (!isValidDate(date)) return '日期格式不正確';
  if (date > today) return '日期不能是未來的日子';
  if (periods.length && date < periods[0].startDate) return `日期不能早於第一期的開始日（${shortDate(periods[0].startDate)}）`;
  return null;
}

// 記一筆的即時預覽：把這筆加進去（編輯時先拿掉原本那筆）重算
// 回傳 { index, before, after, item, over }；over 是這筆讓項目多超過、要問從哪裡付的金額（每年的項目不問，是 0）
export function previewEntry(data, today, entry, editingId = null) {
  const index = periodIndexOf(entry.date, data.periods);
  const base = { ...data, entries: data.entries.filter((e) => e.id !== editingId) };
  const next = { ...data, entries: [...base.entries, entry] };
  const before = periodView(base, index, today);
  const after = periodView(next, index, today);
  const find = (view) => view.items.find((i) => i.id === entry.itemId) || null;
  const item = entry.source === 'item' ? find(after) : null;
  const was = entry.source === 'item' ? find(before) : null;
  return { index, before, after, item, over: item && !item.savingsOnly ? item.over - (was ? was.over : 0) : 0 };
}

// 超過時預設從哪裡付：每年一次的項目預設存款，其他預設日常
export function defaultOverTo(item) {
  return item && item.cycle === 'yearly' ? 'savings' : 'daily';
}

// ───────────── 3.4 首頁 ─────────────

// 還沒付、已經付了的清單
export function homeLists(view) {
  const unpaid = view.items.filter((i) => !i.auto && !i.done && i.remaining > 0);   // 每年的項目不先留錢，不會在這裡
  const paid = view.items.filter((i) => i.done);
  const unpaidSubs = unpaid.filter((i) => i.group === 'sub');
  return {
    unpaidPlan: unpaid.filter((i) => i.group === 'plan'),
    unpaidSubs,
    unpaidTotal: sumBy(unpaid, (i) => i.remaining),
    subsRemaining: sumBy(unpaidSubs, (i) => i.remaining),
    paidPlan: paid.filter((i) => i.group === 'plan' || i.cycle === 'yearly'),
    paidSubs: unpaidSubs.length === 0 ? paid.filter((i) => i.group === 'sub' && i.cycle !== 'yearly') : [],   // 訂閱全部付完才移到「已經付了」
  };
}

// 每年的項目下次什麼時候繳（SPEC 4.5）：只看月份和記帳，跟期無關
// 回傳 { nextMonth: "YYYY-MM", remind }。繳費月份 1 號往前 60 天起有任何一筆記帳就算付過；
// 前 7 天開始提醒，付過就停；一直沒付的話，到繳費月份的下個月底停止，改看下一年
export function yearlyDue(data, item, today) {
  const paidSince = (date) => data.entries.some((e) => e.source === 'item' && e.itemId === item.id && e.date >= date);
  const year = Number(today.slice(0, 4));
  let month;
  // 從去年看起（例如 12 月繳，1 月還在提醒）；今年已經付過、連明年的也提前付了，就是後年
  for (let y = year - 1; y <= year + 2; y += 1) {
    month = `${y}-${pad2(item.dueMonth)}`;
    const first = `${month}-01`;
    const stopped = today >= `${addMonths(month, 2)}-01`;
    if (!stopped && !paidSince(addDays(first, -60))) return { nextMonth: month, remind: today >= addDays(first, -7) };
  }
  return { nextMonth: month, remind: false };
}

// 每年要繳的（計畫頁、首頁提醒、對帳頁）：依下次繳費月份由近到遠
// total：一年合計，每一項算一次。next12：接下來 12 個月要繳的，只算下次繳費在 12 個月內的
// 「下期起不再出現」的不算，除非正在提醒。due：首頁要提醒的（還沒開始第一期時沒有）
export function yearlyPlan(data, view, today) {
  const items = view.items.filter((i) => i.cycle === 'yearly')
    .map((i) => ({ ...i, ...yearlyDue(data, i, today) }))
    .sort((a, b) => monthDiff(b.nextMonth, a.nextMonth));
  const ending = (i) => { const raw = data.items.find((x) => x.id === i.id); return !!raw && !!raw.endedAfterPeriodId; };
  const counted = items.filter((i) => i.remind || !ending(i));
  const limit = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;   // 明年的今天
  return {
    items,
    total: sumBy(counted, (i) => i.amount),
    next12: sumBy(counted.filter((i) => `${i.nextMonth}-01` <= limit), (i) => i.amount),
    due: view.period ? items.filter((i) => i.remind && i.amount > 0) : [],
  };
}

// 下次繳費的月份怎麼寫：今年（或已經過了）只寫月份，明年加「明年」
export function dueMonthLabel(nextMonth, today) {
  const diff = Number(nextMonth.slice(0, 4)) - Number(today.slice(0, 4));
  return `${diff <= 0 ? '' : (diff === 1 ? '明年 ' : `${nextMonth.slice(0, 4)} 年 `)}${Number(nextMonth.slice(5))} 月`;
}

// 計畫頁「每天約 X」：日常 ÷ 這期總天數；還沒開始第一期用 30 天
export function dailyPerDay(view) {
  return Math.floor(view.daily / (view.totalDays || 30));
}

// 首頁中間數字的狀態，依序判斷，符合就停
export function homeState(data, view) {
  if (data.periods.length === 0) return 'first';
  if (view.waitingSalary) return 'payday';
  if (activeTrip(data)) return 'trip';
  if (view.dailyLeft < 0) return 'broke';
  if (view.todayCan < 0) return 'over';
  return 'normal';
}

// 日常長條：剩下的錢的比例、剩下天數的比例（白線）。出差過的期只看在家的天數
export function dailyBar(view) {
  const clamp = (v) => Math.min(1, Math.max(0, v));
  return {
    money: view.dailyAvailable > 0 ? clamp(view.dailyLeft / view.dailyAvailable) : 0,
    days: view.homeDays > 0 ? clamp(view.daysLeft / view.homeDays) : 0,
  };
}

// 這一期的大約出帳日：開始日（含）之後第一個「大約幾號」
export function billDate(period, billDay) {
  const month = monthOf(period.startDate);
  const d = dayInMonth(month, billDay);
  return d >= period.startDate ? d : dayInMonth(addMonths(month, 1), billDay);
}

const BACKUP_REMIND_MS = 30 * 24 * 60 * 60 * 1000;

// 超過 30 天沒備份；從來沒備份過的話，有記帳才提醒
export function backupReminderDue(lastBackupAt, nowMs, hasEntries) {
  if (!lastBackupAt) return hasEntries;
  const last = Date.parse(lastBackupAt);
  return Number.isNaN(last) || nowMs - last > BACKUP_REMIND_MS;
}

// 首頁的提醒
export function homeReminders(data, view, today, nowMs) {
  const period = view.period;
  return {
    settle: settleReminder(data, today),
    yearly: yearlyPlan(data, view, today).due,
    rest: period && today === periodEnd(period) ? view.items.filter((i) => i.mode === 'rest' && i.remaining > 0) : [],
    check: !!period && period.checks.length === 0 && !period.checkReminderHidden && today >= billDate(period, data.settings.billDay),
    backup: backupReminderDue(data.settings.lastBackupAt, nowMs, data.entries.length > 0),
  };
}

// ───────────── 3.5 明細 ─────────────

// 圓環的顏色編號：0–5 是六個分類，後面 10 個給不分類的（訂閱、分期、存款、各個項目）。實際的顏色在 donut.js
export const TAG_COLORS = 6;
export const OTHER_COLORS = 10;

// 不分類的各塊要用的顏色編號：照固定順序，先用自己的，被用掉了才換還沒用的；全部用完才重複
function pickColors(others) {
  const used = new Set();
  return others.map((p) => {
    let c = p.want % OTHER_COLORS;
    for (let n = 0; used.has(c) && n < OTHER_COLORS; n += 1) c = (c + 1) % OTHER_COLORS;
    used.add(c);
    return { ...p, colorIndex: TAG_COLORS + c };
  });
}

// 顏色不夠而重複時，把跟前一塊同色的換掉（圓環頭尾相連，最後一塊也要跟第一塊比）。分類的顏色不會重複，不會被換
function separate(parts) {
  const out = parts.map((p) => ({ ...p }));
  const n = out.length;
  for (let i = 1; i < n; i += 1) {
    const near = [out[i - 1].colorIndex, out[(i + 1) % n].colorIndex];
    const clash = out[i].colorIndex === near[0] || (i === n - 1 && out[i].colorIndex === near[1]);
    for (let c = 0; clash && c < OTHER_COLORS; c += 1) {
      if (!near.includes(TAG_COLORS + c)) { out[i].colorIndex = TAG_COLORS + c; break; }
    }
  }
  return out;
}

// 圓環的分塊，由大到小。mode = 'daily' 只看日常的六個分類；'all' 依分類合併（SPEC 3.5）
// 每塊：{ name, amount, colorIndex, ratio, percent }；'all' 的分類另外有 tag（0–5）和組成 items：[{ name, amount }]
export function breakdown(view, tags, mode) {
  const daily = tags.map((name, i) => ({
    name, colorIndex: i, amount: sumBy(view.entries.filter((e) => e.source === 'daily' && e.tag === i), (e) => e.amount),
  }));
  let parts = daily;
  if (mode !== 'daily') {
    // 項目用 spent：已經包含超過的部分，不管差額從哪裡付；日常的記帳不含這些，所以不會重複
    const plan = [
      ...view.items.map((i) => ({ name: i.name, amount: i.spent, tag: i.tag, group: i.group })),
      ...view.installments.map((i) => ({ name: i.name, amount: i.amount, tag: i.tag, group: 'inst' })),
    ];
    const tagged = daily.map((d, tag) => {
      const own = plan.filter((p) => p.tag === tag && p.amount > 0).sort((a, b) => b.amount - a.amount);
      const items = [{ name: '日常', amount: d.amount }, ...own.map((p) => ({ name: p.name, amount: p.amount }))].filter((p) => p.amount > 0);
      return { ...d, tag, items, amount: sumBy(items, (p) => p.amount) };
    });
    const free = (group) => plan.filter((p) => p.tag === null && p.group === group);
    const others = [
      { name: '訂閱', want: 0, amount: sumBy(free('sub'), (p) => p.amount) },
      { name: '分期', want: 1, amount: sumBy(free('inst'), (p) => p.amount) },
      { name: '存款', want: 2, amount: sumBy(view.entries.filter((e) => e.source === 'savings'), (e) => e.amount) },
      ...plan.filter((p) => p.group === 'plan').map((p, i) => ({ ...p, want: 3 + i })).filter((p) => p.tag === null)
        .map((p) => ({ name: p.name, want: p.want, amount: p.amount })),
    ].filter((p) => p.amount > 0);
    // 金額一樣時，項目排在訂閱、分期、存款前面
    const colored = pickColors(others).sort((a, b) => (b.want > 2) - (a.want > 2));
    parts = [...tagged, ...colored.map(({ want, ...p }) => p)];
  }
  const total = sumBy(parts, (p) => p.amount);
  return {
    total,
    parts: separate(parts.filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount))
      .map((p) => ({ ...p, ratio: p.amount / total, percent: Math.round((p.amount / total) * 100) })),
  };
}

// 依日期分組並算小計，日期由新到舊；同一天後記的在前
export function groupByDay(entries) {
  const groups = [];
  for (const e of [...entries].sort((a, b) => -compareEntries(a, b))) {
    const last = groups[groups.length - 1];
    if (last && last.date === e.date) {
      last.entries.push(e);
      last.total += e.amount;
    } else {
      groups.push({ date: e.date, total: e.amount, entries: [e] });
    }
  }
  return groups;
}

// ───────────── 3.6、4.3 對帳 ─────────────

// 開始對帳的草稿：帶入這期上次對帳的內容；信用卡以目前的清單為準
export function makeDraft(cards, lastCheck) {
  const from = lastCheck ? { cards: lastCheck.cards, after: lastCheck.after, bank: lastCheck.bank } : { cards: [], after: null, bank: null };
  return syncDraft(clone(from), cards);
}

// 信用卡清單改了（新增、改名、刪除、排序）之後，草稿跟著改，已經填的金額保留
export function syncDraft(draft, cards) {
  return {
    after: draft.after,
    bank: draft.bank,
    cards: [...cards].sort((a, b) => a.order - b.order).map((c) => {
      const old = draft.cards.find((x) => x.cardId === c.id);
      return old ? { ...old, name: c.name } : { cardId: c.id, name: c.name, amount: null, none: false, paid: false };
    }),
  };
}

// 對帳結果。need 是「這期還要用」
export function checkResult(draft, need) {
  const cardTotal = sumBy(draft.cards, (c) => (c.none || c.paid || c.amount === null ? 0 : c.amount)) + (draft.after || 0);
  const pending = draft.cards.filter((c) => c.amount === null && !c.none).length;
  if (draft.bank === null) return { cardTotal, pending, need, actual: null, diff: null };
  const actual = draft.bank - cardTotal;
  return { cardTotal, pending, need, actual, diff: actual - need };
}

// 差額的說法：夠用、差不多、少 Y
export function checkVerdict(diff) {
  if (diff >= 0) return { kind: 'enough', text: '夠用' };
  if (diff > -1000) return { kind: 'close', text: '差不多' };
  return { kind: 'short', text: `少 ${formatAmount(-diff)}` };
}

// 完成對帳：存下輸入和當時的結果，清掉草稿。回傳新的資料
export function finishCheck(data, draft, today, id) {
  const d = clone(data);
  const period = d.periods[d.periods.length - 1];
  const r = checkResult(draft, currentView(d, today).need);
  if (r.actual === null) return d;
  period.checks.push({
    id, date: today, cards: clone(draft.cards), after: draft.after || 0, bank: draft.bank,
    cardTotal: r.cardTotal, actual: r.actual, need: r.need, diff: r.diff,
  });
  period.checkDraft = null;
  return d;
}

// 調整計畫可以動的列：這期還有剩的項目（學貸、分期、自動扣款除外）和日常；已經調過的一定列出來
export function cutRows(data, today) {
  const view = currentView(data, today);
  const base = clone(data);
  base.periods[base.periods.length - 1].cuts = {};
  const full = currentView(base, today);
  const rows = view.items
    .filter((i) => i.cut > 0 || (i.needLeft > 0 && !i.auto && !i.name.includes('學貸')))
    .map((i) => ({ key: i.id, name: i.name, cut: i.cut, from: full.items.find((x) => x.id === i.id).remaining, to: i.remaining }));
  rows.push({ key: 'daily', name: '日常', cut: view.cutDaily, from: full.dailyLeft, to: view.dailyLeft });
  return rows;
}

// 按一次 ＋（dir = 1）或 −（dir = -1）：每次 1,000，最後一次補剩下的零頭。回傳新的「少留」金額
export function stepCut(data, today, key, dir, actual) {
  const view = currentView(data, today);
  const row = cutRows(data, today).find((r) => r.key === key);
  if (!row) return 0;
  if (dir < 0) return Math.max(0, row.cut - 1000);
  const gap = Math.max(0, view.need - actual);
  return row.cut + Math.min(1000, Math.max(0, row.to), gap);
}

// 圖表：最近 12 期，每期用最後一次對帳；沒對帳的期是 null
export function checkSeries(data) {
  return data.periods.slice(-12).map((p) => {
    const c = p.checks[p.checks.length - 1];
    return { label: `${Number(p.startDate.slice(5, 7))} 月`, startDate: p.startDate, bank: c ? c.bank : null, actual: c ? c.actual : null };
  });
}

// 最近一次對帳跟上一個有對帳的期比較；沒有可以比的回傳 null
export function compareChecks(data) {
  const checked = data.periods.filter((p) => p.checks.length > 0).map((p) => p.checks[p.checks.length - 1].actual);
  return checked.length < 2 ? null : checked[checked.length - 1] - checked[checked.length - 2];
}

// ───────────── 3.7 出差 ─────────────

// 出差日期改變後，過去的期的出差天數跟著更新（出差可能跨過領薪日）
function refreshAway(d) {
  d.periods.forEach((p) => { if (p.snapshot) p.snapshot.awayDays = awayDays(d.trips, p, periodEnd(p)); });
  return d;
}

export function endTrip(data, endDate) {
  const d = clone(data);
  activeTrip(d).endDate = endDate;
  return refreshAway(d);
}

export function cancelTrip(data) {
  const d = clone(data);
  d.trips = d.trips.filter((t) => t.endDate !== null);
  return refreshAway(d);
}
