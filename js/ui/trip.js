// 出差（SPEC 3.6）：開始、我回來了、取消這次出差

import { tripStatus, shortDate, isValidDate } from '../calc.js';
import { newId } from '../storage.js';
import { toast, openSheet } from './dom.js';

// 計畫頁的「出差中」開關：依目前狀態打開對應的面板
export function openTripSheet(ctx, after) {
  const data = ctx.getData();
  if (data.periods.length === 0) {
    toast('做完第一次對帳後才能開始出差');
    return;
  }
  const state = tripStatus(data).state;
  if (state === 'none') openStartSheet(ctx, after);
  else if (state === 'active') openActiveSheet(ctx, after);
  else openReturnedSheet(ctx, after);
}

// 開始出差：選出發日（預設今天，可以改成今天以前、本期之內）
function openStartSheet(ctx, after) {
  const period = ctx.getData().periods[ctx.getData().periods.length - 1];
  const min = period.checkDate;
  let date = ctx.today;
  openSheet({
    title: '開始出差',
    html: () => `
      <p class="muted">出差中不顯示可以花的錢。仍然可以記帳，但只供查看，不影響任何計算。</p>
      <label class="field"><span class="field-label">出發日</span>
        <input class="input n" type="date" data-f="start" value="${date}" min="${min}" max="${ctx.today}"></label>
      <p class="field-error" id="trip-err" hidden></p>
      <button class="btn btn-primary" data-action="start" style="margin-top:20px">開始出差</button>`,
    onChange: (input) => { if (input.dataset.f === 'start') date = input.value; },
    onClick: (btn, sheet) => {
      if (btn.dataset.action !== 'start') return;
      date = sheet.el.querySelector('[data-f="start"]').value;
      const err = sheet.el.querySelector('#trip-err');
      let problem = null;
      if (!isValidDate(date)) problem = '日期格式不正確';
      else if (date > ctx.today) problem = '出發日不能是未來';
      else if (date < min) problem = `出發日要在這一期之內（${shortDate(min)} 以後）`;
      if (problem) { err.textContent = problem; err.hidden = false; return; }
      ctx.commit((d) => {
        d.trips.push({ id: newId(), startDate: date, endDate: null });
        d.periods[d.periods.length - 1].paused = true;
      });
      toast('出差中，回來後按「我回來了」');
      sheet.close();
    },
    onClose: after,
  });
}

// 出差中：我回來了、取消這次出差
function openActiveSheet(ctx, after) {
  const trip = tripStatus(ctx.getData()).trip;
  openSheet({
    title: '出差中',
    html: () => `
      <p class="muted">${shortDate(trip.startDate)} 出發。</p>
      <button class="btn" data-action="back" style="margin-top:12px">我回來了</button>
      <button class="btn btn-danger" data-action="cancel" style="margin-top:12px">取消這次出差</button>
      <p class="hint">誤按時才取消：取消後恢復原本的計算，出差期間記的帳照常計算。</p>`,
    onClick: (btn, sheet) => {
      if (btn.dataset.action === 'back') {
        sheet.close();
        openReturnSheet(ctx, after);
      } else if (btn.dataset.action === 'cancel') {
        if (cancelTrip(ctx)) sheet.close();
      }
    },
    onClose: after,
  });
}

// 回來了、還沒對帳
function openReturnedSheet(ctx, after) {
  const trip = tripStatus(ctx.getData()).trip;
  openSheet({
    title: '出差回來了',
    html: () => `
      <p class="muted">${trip ? `${shortDate(trip.startDate)} 出發，${shortDate(trip.endDate)} 回來。` : ''}做一次對帳就會重新開始算。</p>
      <button class="btn btn-primary" data-action="check" style="margin-top:12px">去對帳</button>
      <button class="btn btn-danger" data-action="cancel" style="margin-top:12px">取消這次出差</button>`,
    onClick: (btn, sheet) => {
      if (btn.dataset.action === 'check') {
        sheet.close();
        ctx.go('check');
      } else if (btn.dataset.action === 'cancel') {
        if (cancelTrip(ctx)) sheet.close();
      }
    },
    onClose: after,
  });
}

// 我回來了：確認回來日期（預設今天）
export function openReturnSheet(ctx, after) {
  const trip = tripStatus(ctx.getData()).trip;
  if (!trip) return;
  let date = ctx.today;
  openSheet({
    title: '我回來了',
    html: () => `
      <label class="field"><span class="field-label">回來日期</span>
        <input class="input n" type="date" data-f="end" value="${date}" min="${trip.startDate}" max="${ctx.today}"></label>
      <p class="field-error" id="trip-err" hidden></p>
      <p class="hint">回來後做一次對帳，才會重新開始算。對帳前首頁不顯示可以花的錢。</p>
      <button class="btn btn-primary" data-action="confirm" style="margin-top:20px">確認回來</button>`,
    onChange: (input) => { if (input.dataset.f === 'end') date = input.value; },
    onClick: (btn, sheet) => {
      if (btn.dataset.action !== 'confirm') return;
      date = sheet.el.querySelector('[data-f="end"]').value;
      const err = sheet.el.querySelector('#trip-err');
      let problem = null;
      if (!isValidDate(date)) problem = '日期格式不正確';
      else if (date > ctx.today) problem = '回來日期不能是未來';
      else if (date < trip.startDate) problem = '回來日期不能早於出發日';
      if (problem) { err.textContent = problem; err.hidden = false; return; }
      ctx.commit((d) => { d.trips[d.trips.length - 1].endDate = date; });
      toast('歡迎回來，做一次對帳重新開始');
      sheet.close();
    },
    onClose: after,
  });
}

// 取消這次出差（給誤按時使用）
function cancelTrip(ctx) {
  if (!confirm('取消這次出差？出差期間記的帳會照常計算。')) return false;
  ctx.commit((d) => {
    d.trips.pop();
    d.periods[d.periods.length - 1].paused = false;
  });
  toast('已取消出差');
  return true;
}
