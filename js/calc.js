// Headroom v2 計算模組（SPEC 第 4 節）
// 全部是純函式：只看傳進來的參數，不碰畫面、不碰 localStorage、不自己讀現在時間。
// 金額一律整數；年繳攤提用 round，其餘除法一律 floor。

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

// 金額加千分位，例如 -1500 → "-1,500"
export function formatAmount(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// ───────────── 4.1 本期要先留的錢 ─────────────

// 年繳攤提：round(金額 ÷ 12)
export function yearlyMonthly(amount) {
  return Math.round(amount / 12);
}

// 固定支出或會員訂閱的一項，每期扣多少
export function itemMonthly(item) {
  return item.cycle === 'yearly' ? yearlyMonthly(item.amount) : item.amount;
}

// 固定支出或會員訂閱的合計
export function itemsTotal(items) {
  return (items || []).reduce((sum, item) => sum + itemMonthly(item), 0);
}

// 這個薪水月份要繳全額的年繳項目（首頁提醒用）
export function yearlyDue(items, salaryMonth) {
  const mon = Number(salaryMonth.slice(5, 7));
  return (items || []).filter((item) => item.cycle === 'yearly' && item.dueMonth === mon);
}

// 分期在這個薪水月份是第幾期（從 1 開始）；不在期間內回傳 null
export function installmentIndex(inst, salaryMonth) {
  const k = monthDiff(inst.firstMonth, salaryMonth) + 1;
  return k >= 1 && k <= inst.periods ? k : null;
}

// 分期在這個薪水月份扣多少（有個別調整就用調整後的）
export function installmentAmount(inst, salaryMonth) {
  if (installmentIndex(inst, salaryMonth) === null) return 0;
  const overrides = inst.overrides || {};
  return salaryMonth in overrides ? overrides[salaryMonth] : inst.amountPerPeriod;
}

// 分期到了這個薪水月份是否已經繳完
export function isInstallmentFinished(inst, salaryMonth) {
  return monthDiff(inst.firstMonth, salaryMonth) >= inst.periods;
}

// 分期合計
export function installmentsTotal(installments, salaryMonth) {
  return (installments || []).reduce((sum, inst) => sum + installmentAmount(inst, salaryMonth), 0);
}

// 一期的計畫（SPEC 4.1、4.2）
// input：{ salary, extraIncome: [{amount}], fixedExpenses, subscriptions, installments, familyMeal, salaryMonth }
export function calcPlan(input) {
  const salary = input.salary;
  const extra = (input.extraIncome || []).reduce((sum, x) => sum + x.amount, 0);
  const fixed = itemsTotal(input.fixedExpenses);
  const subscriptions = itemsTotal(input.subscriptions);
  const installments = installmentsTotal(input.installments, input.salaryMonth);
  const meal = input.familyMeal;
  // 薪水自由池：不含額外收入（額外收入全額加進可以花，不按天數打折，見 SPEC 4.2）
  const salaryPool = salary - fixed - subscriptions - installments - meal;
  return {
    salary,
    extra,
    income: salary + extra,
    fixed,
    subscriptions,
    installments,
    meal,
    salaryPool,
    pool: salaryPool + extra,   // 4.1 的「自由池」
  };
}

// ───────────── 4.2 對帳 ─────────────

// 薪水月份的預定對帳日和下次對帳日
export function checkDates(salaryMonth, checkDay) {
  return {
    scheduled: `${salaryMonth}-${pad2(checkDay)}`,
    next: `${addMonths(salaryMonth, 1)}-${pad2(checkDay)}`,
  };
}

// 勾選「已經轉出去」的項目要加回多少（年繳加回本期扣的 round(金額 ÷ 12)，分期加回該薪水月份的金額）
export function paidAddBack(paidIds, { fixedExpenses, subscriptions, installments, salaryMonth }) {
  const ids = new Set(paidIds || []);
  let sum = 0;
  for (const item of [...(fixedExpenses || []), ...(subscriptions || [])]) {
    if (ids.has(item.id)) sum += itemMonthly(item);
  }
  for (const inst of installments || []) {
    if (ids.has(inst.id)) sum += installmentAmount(inst, salaryMonth);
  }
  return sum;
}

// 對帳日比預定對帳日晚超過 3 天時，會員訂閱和分期也列進「已經付掉或刷掉的」
export function isLateCheck(salaryMonth, checkDay, checkDate) {
  return daysBetween(checkDates(salaryMonth, checkDay).scheduled, checkDate) > 3;
}

// 對帳計算
// input：{ plan（calcPlan 的結果）, salaryMonth, checkDay, checkDate, bank, bill, paidAmount }
export function calcCheck(input) {
  const { scheduled, next } = checkDates(input.salaryMonth, input.checkDay);
  const N = daysBetween(scheduled, next);
  const D = daysBetween(input.checkDate, next);
  if (D < 1) return { ok: false, N, D, next };

  const k = Math.min(D, N);
  const { plan } = input;
  const periodPool = Math.floor((plan.salaryPool * k) / N);
  const periodMeal = Math.floor((plan.meal * k) / N);

  const have = input.bank + input.paidAmount - input.bill;
  const target = plan.salary - (plan.salaryPool - periodPool) - (plan.meal - periodMeal);
  return {
    ok: true,
    N,
    D,
    k,
    next,
    periodPool,
    periodMeal,
    have,
    target,
    debt: Math.max(0, target - have),
    saved: Math.max(0, have - target),
  };
}

// 本期補回 = min(每期補回, 預支)；每期補回沒設定過（null）= 預支全額
export function paybackFor(debt, paybackSetting) {
  if (debt <= 0) return 0;
  return paybackSetting == null ? debt : Math.min(paybackSetting, debt);
}

// 這一期可以花多少（計畫改了立刻影響本期，所以用現在的計畫重算）
// input：{ plan, N, D, debt, paybackSetting }
export function calcCanSpend(input) {
  const k = Math.min(input.D, input.N);
  const periodPool = Math.floor((input.plan.salaryPool * k) / input.N);
  const payback = paybackFor(input.debt, input.paybackSetting);
  return {
    periodPool,
    extra: input.plan.extra,
    payback,
    canSpend: periodPool + input.plan.extra - payback,
  };
}

// 每期補回的 − ／ ＋：每次 500，最少 500，最多等於預支
export function stepPayback(current, debt, direction) {
  if (debt <= 0) return null;
  const now = current == null ? debt : Math.min(current, debt);
  const next = now + 500 * direction;
  return Math.max(Math.min(500, debt), Math.min(debt, next));
}

// 照目前速度幾月歸零：本期薪水月份 + ceil(預支 ÷ 每期補回) 個月
export function zeroMonth(salaryMonth, debt, payback) {
  if (debt <= 0 || payback <= 0) return null;
  return addMonths(salaryMonth, Math.ceil(debt / payback));
}

// ───────────── 薪水月份 ─────────────

// 對帳頁薪水月份的預設值（SPEC 3.5）
// 今天的月份；今天早於 5 號而且上個月還沒對帳，就用上個月；已經用過的月份往後找第一個沒用過的
// usedMonths：已經對過帳的薪水月份；reuseMonth：出差回來可以再用一次的月份（沒有就是 null）
export function defaultSalaryMonth(today, usedMonths, reuseMonth = null) {
  const used = new Set(usedMonths);
  const thisMonth = monthOf(today);
  const prev = addMonths(thisMonth, -1);
  let month = Number(today.slice(8, 10)) < 5 && !used.has(prev) ? prev : thisMonth;
  while (used.has(month) && month !== reuseMonth) month = addMonths(month, 1);
  return month;
}

// 這個薪水月份能不能拿來對帳（用過的不行，出差回來重開一期的那個月除外）
export function canUseSalaryMonth(month, usedMonths, reuseMonth = null) {
  return month === reuseMonth || !usedMonths.includes(month);
}

// ───────────── 記帳屬於哪一期 ─────────────

// 記帳是不是在這次對帳之後：日期晚於對帳日，或同一天但在對帳完成之後才記的
function isAfterCheck(entry, period) {
  if (entry.date > period.checkDate) return true;
  if (entry.date < period.checkDate) return false;
  return Date.parse(entry.createdAt) >= Date.parse(period.checkAt);
}

// 記帳屬於第幾期（periods 依時間排序）；在第一期之前回傳 -1
export function periodIndexOf(entry, periods) {
  for (let i = periods.length - 1; i >= 0; i -= 1) {
    if (isAfterCheck(entry, periods[i])) return i;
  }
  return -1;
}

// 某一期的所有記帳
export function entriesOfPeriod(entries, periods, index) {
  return entries.filter((e) => periodIndexOf(e, periods) === index);
}

// 記帳日期檢查（SPEC 3.1）：不能是未來，也不能早於第一期的對帳日；可以用回傳 null
export function entryDateProblem(date, today, firstCheckDate) {
  if (!isValidDate(date)) return '日期格式不正確';
  if (date > today) return '日期不能是未來的日子';
  if (firstCheckDate && date < firstCheckDate) return `日期不能早於第一次對帳（${shortDate(firstCheckDate)}）`;
  return null;
}

// ───────────── 4.3 每天能花多少 ─────────────

// 每天能花多少，同時算「有約會」和「沒約會」兩種
// input：{ canSpend, today, checkDate, nextCheckDate, entries（這一期的記帳）, dateBudget }
export function calcDaily(input) {
  const { canSpend, today, checkDate, nextCheckDate, entries, dateBudget } = input;
  const D = daysBetween(checkDate, nextCheckDate);
  const isCheckDay = today === checkDate;
  const overdue = today > nextCheckDate;
  const remaining = isCheckDay ? D : daysBetween(today, nextCheckDate) + 1;

  const hasDateEntry = entries.some((e) => e.isDate);
  const dateOption = dateBudget > 0 && !hasDateEntry;   // 「有約會」只在這時存在
  const spent = entries.reduce((s, e) => s + e.amount, 0);
  const todaySpent = entries.filter((e) => e.date === today && !e.isDate).reduce((s, e) => s + e.amount, 0);
  const left = canSpend - spent;

  const variant = (reserve) => {
    if (overdue || remaining < 1) {
      return { reserve, quota: 0, todayCan: 0, tomorrow: null, lastDay: false, shortfall: 0, leftAfterReserve: left - reserve };
    }
    const quota = Math.max(0, Math.floor((left + todaySpent - reserve) / remaining));
    let tomorrow = null;
    if (isCheckDay) {
      // 對帳當天：新的一期從明天開始，共 D 天，所以除以 D（SPEC 4.3，決定於 2026-12-30）
      tomorrow = Math.max(0, Math.floor((left - reserve) / D));
    } else if (remaining > 1) {
      tomorrow = Math.max(0, Math.floor((left - reserve) / (remaining - 1)));
    }
    const shortfall = reserve > 0 && left - reserve < 0 ? reserve - left : 0;
    return {
      reserve,
      quota,
      // 約會預算不夠時，今天還能花顯示 0（SPEC 4.3）
      todayCan: shortfall > 0 ? 0 : quota - todaySpent,
      tomorrow,
      lastDay: !isCheckDay && remaining === 1,
      shortfall,
      leftAfterReserve: left - reserve,
    };
  };

  return {
    D,
    remaining,
    isCheckDay,
    overdue,
    // 已過天數（包含今天）÷ D，首頁圓環的白線用；對帳當天新的一期還沒開始，算 0
    elapsedRatio: isCheckDay ? 0 : Math.min(1, Math.max(0, (D - remaining + 1) / D)),
    spent,
    todaySpent,
    left,
    hasDateEntry,
    dateOption,
    noDate: variant(0),
    withDate: dateOption ? variant(dateBudget) : null,
  };
}

// 首頁中間的狀態（SPEC 4.3 的表格，依序判斷，符合就停）
// input：{ hasPeriod, tripState: 'none'|'active'|'returned', daily, withDateSelected }
export function homeState(input) {
  if (!input.hasPeriod) return 'first';
  if (input.tripState !== 'none') return input.tripState === 'active' ? 'trip' : 'returned';
  const d = input.daily;
  if (d.overdue) return 'overdue';
  if (d.left < 0) return 'broke';
  const v = input.withDateSelected && d.withDate ? d.withDate : d.noDate;
  if (v.todayCan < 0) return 'over';
  if (d.isCheckDay) return 'checkday';
  return 'normal';
}

// 記一筆時的即時預覽（SPEC 3.1）：把這筆加進去重算
// 回傳 { kind: 'ok'|'over'|'broke', value, base, next }；日期不是今天時不用呼叫
export function previewEntry(daily, input, amount, isDate, withDateSelected) {
  const extra = { date: input.today, amount, isDate, createdAt: '' };
  const after = calcDaily({ ...input, entries: [...input.entries, extra] });
  const pick = (d) => (withDateSelected && d.withDate ? d.withDate : d.noDate);
  const before = pick(daily);
  const now = pick(after);
  if (after.left < 0) return { kind: 'broke', value: -after.left };
  if (now.todayCan < 0) return { kind: 'over', value: -now.todayCan, base: before.tomorrow, next: now.tomorrow };
  return { kind: 'ok', value: now.todayCan };
}

// ───────────── 4.4 圓環 ─────────────

// 圓環各段的比例：已花（灰）→ 還剩（綠）→ 留給約會（粉紅，最多畫到還剩的金額）
// 可以花 ≤ 0 或還剩 < 0 時整圈紅色
export function ringParts(canSpend, spent, reserve) {
  if (canSpend <= 0 || spent > canSpend) return { red: true };
  const left = canSpend - spent;
  const pink = Math.min(Math.max(reserve, 0), left);
  return {
    red: false,
    spent: spent / canSpend,
    green: (left - pink) / canSpend,
    pink: pink / canSpend,
  };
}

// ───────────── 3.7 預支頁 ─────────────

// 跟上次對帳比較（net = 預支 − 存下；正數是預支）
// 回傳 { text, good }；第一次對帳回傳 null
export function compareCheck(prevNet, net) {
  if (prevNet == null) return null;
  if (net <= 0 && prevNet > 0) return { text: `上次預支 ${formatAmount(prevNet)}`, good: true };
  if (net > 0 && prevNet <= 0) return { text: prevNet < 0 ? `上次存下 ${formatAmount(-prevNet)}` : '上次沒有預支', good: false };
  const diff = prevNet - net;   // 正數 = 變好
  if (diff === 0) return { text: '跟上次一樣', good: true };
  if (net > 0) return { text: `比上次${diff > 0 ? '少' : '多'} ${formatAmount(Math.abs(diff))}`, good: diff > 0 };
  return { text: `比上次${diff > 0 ? '多存' : '少存'} ${formatAmount(Math.abs(diff))}`, good: diff > 0 };
}

// 預支長條圖（有預支時）：過去最多 5 個月的實際結果、沒對帳的月份灰色、之後虛線預計到歸零，總共最多 11 根
// checks：[{ salaryMonth, net }]（依時間排序，同一個月有兩次時用後面那次）
export function debtBars(checks, currentMonth, debt, payback) {
  const byMonth = new Map();
  for (const c of checks) byMonth.set(c.salaryMonth, c.net);
  const first = checks.length ? checks.reduce((m, c) => (c.salaryMonth < m ? c.salaryMonth : m), currentMonth) : currentMonth;
  const bars = [];
  const startPast = monthDiff(first, currentMonth) > 4 ? addMonths(currentMonth, -4) : first;
  for (let m = startPast; m <= currentMonth; m = addMonths(m, 1)) {
    bars.push(byMonth.has(m)
      ? { month: m, kind: 'actual', value: Math.max(0, byMonth.get(m)) }
      : { month: m, kind: 'none', value: 0 });
  }
  if (debt > 0 && payback > 0) {
    for (let i = 1; bars.length < 11; i += 1) {
      const value = Math.max(0, debt - payback * i);
      bars.push({ month: addMonths(currentMonth, i), kind: 'plan', value });
      if (value === 0) break;
    }
  }
  return bars;
}

// 沒有預支時的長條圖：最近最多 7 次對帳，往上是存下、往下是預支
export function savedBars(checks) {
  const byMonth = new Map();
  for (const c of checks) byMonth.set(c.salaryMonth, c.net);
  return [...byMonth.entries()].slice(-7).map(([month, net]) => ({ month, net }));
}

// ───────────── 明細 ─────────────

// 依日期分組並算當日小計，日期由新到舊；同一天後記的在前
export function groupByDay(entries) {
  const sorted = [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return (a.createdAt || '') < (b.createdAt || '') ? 1 : -1;
  });
  const groups = [];
  for (const e of sorted) {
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

// ───────────── 提醒 ─────────────

const BACKUP_REMIND_MS = 30 * 24 * 60 * 60 * 1000;

// 超過 30 天沒備份；從來沒備份過的話，有記帳或對帳才提醒
export function backupReminderDue(lastBackupAt, nowMs, hasData) {
  if (!lastBackupAt) return hasData;
  const last = Date.parse(lastBackupAt);
  if (Number.isNaN(last)) return true;
  return nowMs - last > BACKUP_REMIND_MS;
}

// ───────────── 從整份資料推算（畫面用，仍然是純函式） ─────────────

// 已經對過帳的薪水月份
export function usedSalaryMonths(data) {
  return data.periods.map((p) => p.salaryMonth);
}

// 出差狀態：'none'、'active'（出差中）、'returned'（回來了、還沒對帳）
export function tripStatus(data) {
  const period = data.periods[data.periods.length - 1];
  if (!period || !period.paused) return { state: 'none', trip: null };
  const trip = data.trips[data.trips.length - 1] || null;
  if (trip && trip.endDate === null) return { state: 'active', trip };
  return { state: 'returned', trip };
}

// 出差回來可以再用一次的薪水月份（SPEC 3.6）
export function reuseSalaryMonth(data) {
  const period = data.periods[data.periods.length - 1];
  return tripStatus(data).state === 'returned' ? period.salaryMonth : null;
}

// 這一期的薪水（null = 用預設薪水）
export function periodSalary(data, period) {
  return period.salary == null ? data.settings.defaultSalary : period.salary;
}

// 某一期的計畫：過去的期用結束時存的快照（4.5），目前這一期用現在的計畫
export function periodPlan(data, index) {
  const period = data.periods[index];
  const isCurrent = index === data.periods.length - 1;
  if (!isCurrent && period.plan) return period.plan;
  return calcPlan({
    salary: periodSalary(data, period),
    extraIncome: period.extraIncome,
    fixedExpenses: data.fixedExpenses,
    subscriptions: data.subscriptions,
    installments: data.installments,
    familyMeal: data.settings.familyMeal,
    salaryMonth: period.salaryMonth,
  });
}

// 還沒對過帳時的計畫（計畫頁用）：預設薪水、今天的月份
export function draftPlan(data, today) {
  return calcPlan({
    salary: data.settings.defaultSalary,
    extraIncome: [],
    fixedExpenses: data.fixedExpenses,
    subscriptions: data.subscriptions,
    installments: data.installments,
    familyMeal: data.settings.familyMeal,
    salaryMonth: monthOf(today),
  });
}

// 某一期的「可以花」和補回
export function periodCanSpend(data, index) {
  const period = data.periods[index];
  const isCurrent = index === data.periods.length - 1;
  if (!isCurrent && period.plan) {
    return { canSpend: period.plan.canSpend, payback: period.plan.payback, periodPool: null, extra: period.plan.extra };
  }
  return calcCanSpend({
    plan: periodPlan(data, index),
    N: period.check.N,
    D: period.check.D,
    debt: period.check.debt,
    paybackSetting: data.settings.payback,
  });
}

// 結束一期時存的計畫快照（4.5）
export function planSnapshot(data, index) {
  const plan = periodPlan(data, index);
  const cs = periodCanSpend(data, index);
  return {
    salary: plan.salary,
    extra: plan.extra,
    income: plan.income,
    fixed: plan.fixed,
    subscriptions: plan.subscriptions,
    installments: plan.installments,
    meal: plan.meal,
    payback: cs.payback,
    canSpend: cs.canSpend,
  };
}

// 目前的預支和存下（最近一次對帳的結果）
export function currentDebt(data) {
  const period = data.periods[data.periods.length - 1];
  return period ? period.check.debt : 0;
}

// 某一期起訖日：對帳隔天到下次對帳日
export function periodRange(period) {
  return { start: addDays(period.checkDate, 1), end: period.nextCheckDate };
}

// 這趟出差自己記的合計（出發日到回來日，還沒回來就到今天）
export function tripTotal(entries, trip, today) {
  if (!trip) return 0;
  const end = trip.endDate || today;
  return entries.filter((e) => e.date >= trip.startDate && e.date <= end).reduce((s, e) => s + e.amount, 0);
}

// 首頁要顯示的所有東西（SPEC 4.3、3.3、3.5、3.6）
// withDateSelected：使用者選「有約會」（true）或「沒約會」（false）
export function homeView(data, today, withDateSelected, nowMs) {
  const periods = data.periods;
  const hasData = data.entries.length > 0 || periods.length > 0;
  const base = { today, backupDue: backupReminderDue(data.settings.lastBackupAt, nowMs, hasData) };
  if (periods.length === 0) {
    const plan = draftPlan(data, today);
    return { ...base, state: 'first', salary: data.settings.defaultSalary, fixed: plan.fixed, planDone: data.settings.defaultSalary > 0 };
  }

  const index = periods.length - 1;
  const period = periods[index];
  const trip = tripStatus(data);
  const entries = entriesOfPeriod(data.entries, periods, index);
  const { canSpend } = periodCanSpend(data, index);
  const daily = calcDaily({
    canSpend, today, checkDate: period.checkDate, nextCheckDate: period.nextCheckDate, entries, dateBudget: data.settings.dateBudget,
  });
  const withDate = withDateSelected && daily.dateOption;
  const v = withDate ? daily.withDate : daily.noDate;
  const state = homeState({ hasPeriod: true, tripState: trip.state, daily, withDateSelected: withDate });

  const debt = period.check.debt;
  const cs = periodCanSpend(data, index);
  const todayEntries = data.entries.filter((e) => e.date === today && periodIndexOf(e, periods) === index);
  const dueItems = [...yearlyDue(data.fixedExpenses, period.salaryMonth), ...yearlyDue(data.subscriptions, period.salaryMonth)];

  return {
    ...base,
    state,
    period,
    index,
    trip: trip.trip,
    tripTotal: tripTotal(data.entries, trip.trip, today),
    canSpend,
    daily,
    withDate,
    v,
    ring: ringParts(canSpend, daily.spent, withDate ? data.settings.dateBudget : 0),
    debt,
    payback: cs.payback,
    zeroMonth: zeroMonth(period.salaryMonth, debt, cs.payback),
    todayEntries,
    dueItems,
    // 到了預計對帳日（還沒過）提醒；出差中不提醒（SPEC 3.5、3.6）
    checkReminder: trip.state === 'none' && today === period.nextCheckDate,
  };
}

// 預支頁「這期每天可花 X，有約會 Y」：整期平均（可以花 ÷ D）
export function periodDailyAverage(canSpend, D, dateBudget = 0) {
  return Math.floor((canSpend - dateBudget) / D);
}
