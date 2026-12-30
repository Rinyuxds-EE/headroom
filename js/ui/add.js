// 記一筆／編輯記帳（SPEC 3.1，設計圖 2）
// App 內的數字鍵盤、即時顯示記完後的結果、這筆是約會、這筆是分期

import {
  formatAmount, entryDateProblem, addDays, shortDate, calcDaily, previewEntry, periodCanSpend,
  entriesOfPeriod, tripStatus, periodIndexOf,
} from '../calc.js';
import { newId } from '../storage.js';
import { escapeHtml, toast } from './dom.js';
import { openInstallmentAdd } from './plan.js';

let isOpen = false;

export function openAdd(ctx, entry) {
  if (isOpen) return;
  const data = ctx.getData();
  if (data.periods.length === 0) {
    toast('做完第一次對帳才開始記帳');
    return;
  }
  isOpen = true;
  const isEdit = !!entry;
  const firstCheckDate = data.periods[0].checkDate;
  const form = {
    amount: isEdit ? String(entry.amount) : '',
    date: isEdit ? entry.date : ctx.today,
    note: isEdit ? entry.note : '',
    isDate: isEdit ? entry.isDate : false,
  };

  const screen = document.createElement('div');
  screen.className = 'screen';
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-label', isEdit ? '編輯記帳' : '記一筆');
  document.body.appendChild(screen);
  document.body.classList.add('sheet-open');

  const close = () => {
    isOpen = false;
    screen.remove();
    if (!document.querySelector('.sheet')) document.body.classList.remove('sheet-open');
    ctx.refresh();
  };

  // 即時預覽（SPEC 3.1）：日期是今天、不是出差、這期還沒過對帳日時才顯示
  const previewHtml = () => {
    const d = ctx.getData();
    const index = d.periods.length - 1;
    const period = d.periods[index];
    if (form.date !== ctx.today || tripStatus(d).state !== 'none' || ctx.today > period.nextCheckDate) return '';
    if (isEdit && periodIndexOf(entry, d.periods) !== index) return '';
    const entries = entriesOfPeriod(d.entries, d.periods, index).filter((e) => !isEdit || e.id !== entry.id);
    const input = {
      canSpend: periodCanSpend(d, index).canSpend,
      today: ctx.today,
      checkDate: period.checkDate,
      nextCheckDate: period.nextCheckDate,
      entries,
      dateBudget: d.settings.dateBudget,
    };
    const daily = calcDaily(input);
    const p = previewEntry(daily, input, Number(form.amount || 0), form.isDate, ctx.dateMode(period.id));
    if (p.kind === 'broke') {
      return `<span class="red">這期會超支 <span class="n" style="font-weight:600">${formatAmount(p.value)}</span></span><br>
        <span class="muted">等於又預支下一期的薪水</span>`;
    }
    if (p.kind === 'over') {
      return `<span class="red">今天會超過 <span class="n" style="font-weight:600">${formatAmount(p.value)}</span></span><br>
        <span class="muted">${p.base === null || p.next === null ? '這期最後一天'
          : `明天起每天從 <span class="n">${formatAmount(p.base)}</span> 變成 <span class="n">${formatAmount(p.next)}</span>`}</span>`;
    }
    return `<span class="muted">記完後，今天還能花 <span class="n green" style="font-weight:600">${formatAmount(p.value)}</span></span>`;
  };

  const showDateToggle = () => ctx.getData().settings.dateBudget > 0 || form.isDate;
  const yesterday = addDays(ctx.today, -1);
  const dateChoice = () => (form.date === ctx.today ? 'today' : form.date === yesterday ? 'yesterday' : 'pick');

  const draw = () => {
    const choice = dateChoice();
    screen.innerHTML = `
      <div class="add">
        <div class="top"><h1>${isEdit ? '編輯記帳' : '記一筆'}</h1><button class="link" data-action="cancel">取消</button></div>
        <div class="amount n" id="add-amount">${formatAmount(Number(form.amount || 0))}</div>
        <div class="preview" id="add-preview">${previewHtml()}</div>
        <div class="chips" style="margin-top:16px">
          <button class="chip" data-action="today" aria-pressed="${choice === 'today'}">今天</button>
          <button class="chip" data-action="yesterday" aria-pressed="${choice === 'yesterday'}" ${yesterday < firstCheckDate ? 'disabled' : ''}>昨天</button>
          <label class="chip" style="position:relative;display:flex;align-items:center;justify-content:center" aria-pressed="${choice === 'pick'}">
            ${choice === 'pick' ? shortDate(form.date) : '選日期'}
            <input type="date" data-f="date" value="${form.date}" min="${firstCheckDate}" max="${ctx.today}"
              aria-label="選日期" style="position:absolute;inset:0;opacity:0;width:100%;height:100%;font-size:16px">
          </label>
        </div>
        <p class="field-error" id="add-date-err" hidden></p>
        <label class="note-row"><span class="muted">備註</span>
          <input type="text" data-f="note" value="${escapeHtml(form.note)}" placeholder="可以不填" autocomplete="off"></label>
        ${isEdit ? '' : '<button class="opt" data-action="installment"><span>這筆是分期</span><span class="muted">填期數 ›</span></button>'}
        ${showDateToggle() ? `<button class="opt" data-action="toggle-date" aria-pressed="${form.isDate}"><span>這筆是約會</span>
          <span class="switch pink ${form.isDate ? 'on' : ''}" aria-hidden="true"></span></button>` : ''}
        <div class="keypad">
          ${['1', '2', '3', '4', '5', '6', '7', '8', '9', '清除', '0', '⌫'].map((k) => `<button class="n" data-key="${k}" aria-label="${k === '⌫' ? '刪除一位' : k}">${k}</button>`).join('')}
        </div>
        <button class="btn btn-primary" data-action="save" style="margin-top:12px">儲存</button>
        ${isEdit ? '<button class="btn btn-danger" data-action="delete" style="margin-top:12px">刪除這筆</button>' : ''}
      </div>`;
    checkDate();
  };

  const updateLive = () => {
    screen.querySelector('#add-amount').textContent = formatAmount(Number(form.amount || 0));
    screen.querySelector('#add-preview').innerHTML = previewHtml();
  };

  // 日期不符合規則時，在日期下方顯示原因
  function checkDate() {
    const problem = entryDateProblem(form.date, ctx.today, firstCheckDate);
    const err = screen.querySelector('#add-date-err');
    if (err) {
      err.textContent = problem || '';
      err.hidden = !problem;
    }
    return !problem;
  }

  screen.addEventListener('click', (e) => {
    const key = e.target.closest('[data-key]');
    if (key) {
      const k = key.dataset.key;
      if (k === '清除') form.amount = '';
      else if (k === '⌫') form.amount = form.amount.slice(0, -1);
      else if (form.amount.length < 7) form.amount = (form.amount + k).replace(/^0+/, '');
      updateLive();
      return;
    }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    switch (btn.dataset.action) {
      case 'cancel': close(); break;
      case 'today': form.date = ctx.today; draw(); break;
      case 'yesterday': form.date = yesterday; draw(); break;
      case 'toggle-date': form.isDate = !form.isDate; draw(); break;
      case 'installment':
        openInstallmentAdd(ctx, form.amount, (saved) => {
          // 存成分期後，不會另外產生一筆記帳
          if (saved) close();
        });
        break;
      case 'save': save(); break;
      case 'delete':
        if (!confirm('刪除這筆記帳？')) return;
        ctx.commit((d) => { d.entries = d.entries.filter((x) => x.id !== entry.id); });
        toast('已刪除');
        close();
        break;
      default: break;
    }
  });
  screen.addEventListener('change', (e) => {
    if (e.target.dataset.f === 'date' && e.target.value) {
      form.date = e.target.value;
      draw();
    }
  });
  screen.addEventListener('input', (e) => {
    if (e.target.dataset.f === 'note') form.note = e.target.value;
  });
  screen.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
    if (e.key === 'Escape') close();
  });

  function save() {
    const amount = Number(form.amount || 0);
    if (amount < 1) { toast('金額至少 1 元', 'error'); return; }
    if (!checkDate()) return;
    const fields = { date: form.date, amount, isDate: form.isDate, note: form.note.trim() };
    if (isEdit) {
      ctx.commit((d) => {
        const target = d.entries.find((x) => x.id === entry.id);
        if (target) Object.assign(target, fields);
      });
      toast('已更新');
    } else {
      ctx.commit((d) => { d.entries.push({ id: newId(), ...fields, createdAt: ctx.nowIso() }); });
      toast('已記一筆');
    }
    close();
  }

  draw();
}
