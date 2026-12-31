// 備份與設定（SPEC 3.8）、信用卡清單（對帳頁也會用到）

import { backupReminderDue, parseAmount } from '../calc.js';
import { newId } from '../storage.js';
import { escapeHtml, amountInput, digits, openSheet, toast, blurOnEnter } from './dom.js';
import { exportBackup, importBackup, clearAllWithBackup } from './backup.js';

export function renderSettings(el, ctx) {
  const draw = () => { el.innerHTML = pageHtml(ctx); };
  blurOnEnter(el);
  el.addEventListener('input', (e) => { if (e.target.dataset.f === 'usualSalary') e.target.value = digits(e.target.value); });
  // 輸入完自動儲存
  el.addEventListener('change', (e) => {
    const { f, tag } = e.target.dataset;
    const s = ctx.getData().settings;
    if (f === 'import') {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) importBackup(ctx, file);
    } else if (f === 'usualSalary') ctx.commit(() => { s.usualSalary = parseAmount(e.target.value || '0') || 0; });
    else if (f) ctx.commit(() => { s[f] = Number(e.target.value); });
    else if (tag !== undefined) {
      const name = e.target.value.trim();
      if (!name) { e.target.value = s.tags[tag]; toast('分類名稱不能空白', 'error'); return; }
      ctx.commit(() => { s.tags[tag] = name; });
    }
  });
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action } = btn.dataset;
    if (action === 'back') ctx.go('plan');
    else if (action === 'cards') openCards(ctx, draw);
    else if (action === 'export') exportBackup(ctx);
    else if (action === 'clear') clearAllWithBackup(ctx);
  });
  draw();
}

function pageHtml(ctx) {
  const data = ctx.getData();
  const s = data.settings;
  const days = (field, value) => `<select class="input" data-f="${field}">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${i + 1 === value ? 'selected' : ''}>${i + 1} 號</option>`).join('')}</select>`;
  const title = (t) => `<div class="list-head" style="margin-top:32px;color:var(--text);font-size:16px;font-weight:600;border-bottom:1px solid var(--border)">${t}</div>`;
  return `
  <div class="page full">
    <div class="top"><h1>備份與設定</h1><button class="link" data-action="back">返回</button></div>
    <label class="field" style="margin-top:8px"><span>平常的薪水（從下一期開始用）</span>${amountInput('usualSalary', s.usualSalary || '')}</label>
    <div class="grid2"><label class="field"><span>大約幾號領薪</span>${days('payDay', s.payDay)}</label><label class="field"><span>大約幾號出帳</span>${days('billDay', s.billDay)}</label></div>

    ${title('備份')}
    <p>上次備份：${s.lastBackupAt ? `<span class="n">${escapeHtml(new Date(s.lastBackupAt).toLocaleString('zh-TW'))}</span>` : '還沒備份過'}</p>
    ${backupReminderDue(s.lastBackupAt, ctx.nowMs(), data.entries.length > 0) ? '<p class="amber">超過 30 天沒備份，建議現在匯出一份。</p>' : ''}
    <div class="grid2">
      <button class="btn small" data-action="export">匯出備份</button>
      <label class="btn small" style="position:relative">匯入備份<input type="file" accept=".json,application/json" data-f="import" aria-label="匯入備份" style="position:absolute;inset:0;width:100%;opacity:0"></label>
    </div>
    <p class="hint">匯出時選「儲存到檔案」→ iCloud 雲碟，每次存到同一個資料夾。出現同名的檔案時選「取代」，就只會留最新的一份。</p>

    ${title('信用卡')}
    <button class="row" data-action="cards"><span>${s.cards.length ? escapeHtml([...s.cards].sort((a, b) => a.order - b.order).map((c) => c.name).join('、')) : '還沒有信用卡'}</span><span class="muted">›</span></button>

    ${title('日常分類')}
    <p class="hint">只是標籤，沒有各自的預算。改名後，以前的記帳也會用新名稱。</p>
    <div class="grid2">${s.tags.map((t, i) => `<input class="input small" type="text" data-tag="${i}" value="${escapeHtml(t)}" maxlength="8" aria-label="第 ${i + 1} 個分類">`).join('')}</div>

    ${title('怎麼記帳')}
    <ul class="muted" style="margin:12px 0 0;padding-left:20px;font-size:15px;line-height:1.7">
      <li>付錢就記，選從哪裡付</li>
      <li>沒有這次約會就不會花的錢，選約會</li>
      <li>領現金不用記，花掉才記</li>
      <li>家裡的 Google Sheet 結清時記一筆家庭支出，Sheet 裡的每一餐不用記</li>
      <li>分期、自動扣款的項目和繳卡費不用記</li>
    </ul>

    ${title('清除所有資料')}
    <p class="hint">計畫、記帳、對帳紀錄、設定都會刪除，回到第一次開啟的狀態。清除前會先自動匯出一份備份。</p>
    <button class="btn danger small" data-action="clear">清除所有資料</button>
  </div>`;
}

// 信用卡清單：新增、改名、刪除、排序。過去的對帳紀錄不受影響
export function openCards(ctx, after) {
  const { settings } = ctx.getData();
  const sorted = () => [...settings.cards].sort((a, b) => a.order - b.order);
  openSheet({
    title: '信用卡',
    closeLabel: '完成',
    html: () => `
      ${sorted().map((c, i, all) => `<div style="display:flex;gap:6px;margin-top:8px"><input class="input small" type="text" data-id="${c.id}" value="${escapeHtml(c.name)}" maxlength="20" aria-label="信用卡名稱"><span class="stepper"><button data-action="up" data-id="${c.id}" aria-label="往上移" ${i === 0 ? 'disabled' : ''}>↑</button><button data-action="down" data-id="${c.id}" aria-label="往下移" ${i === all.length - 1 ? 'disabled' : ''}>↓</button><button class="red" data-action="delete" data-id="${c.id}" aria-label="刪除${escapeHtml(c.name)}">✕</button></span></div>`).join('')}
      <button class="link green" data-action="add" style="margin-top:8px">＋ 新增信用卡</button>
      <p class="hint">改名或刪除不會影響過去的對帳紀錄。</p>`,
    onChange: (input, sheet) => {
      const card = settings.cards.find((c) => c.id === input.dataset.id);
      const name = input.value.trim();
      if (name) ctx.commit(() => { card.name = name; }); else { toast('名稱不能空白', 'error'); sheet.draw(); }
    },
    onClick: (btn, sheet) => {
      const { action, id } = btn.dataset;
      const list = sorted();
      const i = list.findIndex((c) => c.id === id);
      if (action === 'add') list.push({ id: newId(), name: '新的信用卡', order: 0 });
      else if (action === 'delete') { if (!confirm(`刪除「${list[i].name}」？`)) return; list.splice(i, 1); } else {
        const j = i + (action === 'up' ? -1 : 1);
        [list[i], list[j]] = [list[j], list[i]];
      }
      ctx.commit(() => { settings.cards = list; list.forEach((c, k) => { c.order = k; }); });
      sheet.draw();
      if (action === 'add') { const inputs = sheet.el.querySelectorAll('input'); inputs[inputs.length - 1].focus(); inputs[inputs.length - 1].select(); }
    },
    onClose: after,
  });
}
