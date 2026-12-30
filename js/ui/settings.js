// 備份與設定頁（SPEC 3.8）

import { backupReminderDue } from '../calc.js';
import { escapeHtml } from './dom.js';
import { exportBackup, importBackupFile, exportLegacy, clearAllWithBackup } from './backup.js';

export function renderSettings(root, ctx) {
  const el = document.createElement('div');
  root.replaceChildren(el);
  const draw = () => { el.innerHTML = pageHtml(ctx); };

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    switch (btn.dataset.action) {
      case 'back': ctx.go('plan'); break;
      case 'export': exportBackup(ctx); break;
      case 'legacy': exportLegacy(ctx); break;
      case 'clear': clearAllWithBackup(ctx); break;
      default: break;
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.dataset.f === 'checkDay') {
      const day = Number(e.target.value);
      ctx.commit((d) => { d.settings.checkDay = day; });
      draw();
    } else if (e.target.dataset.f === 'import') {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) importBackupFile(ctx, file);
    }
  });
  draw();
}

function pageHtml(ctx) {
  const data = ctx.getData();
  const s = data.settings;
  const hasData = data.entries.length > 0 || data.periods.length > 0;
  const due = backupReminderDue(s.lastBackupAt, ctx.nowMs(), hasData);

  return `
  <div class="page no-tabbar">
    <div class="top"><h1>備份與設定</h1><button class="link" data-action="back">返回</button></div>

    <div class="card" style="margin-top:16px">
      <label class="field" style="margin-top:0"><span class="field-label">大約每月幾號對帳</span>
        <select class="input" data-f="checkDay">
          ${Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === s.checkDay ? 'selected' : ''}>${d} 號</option>`).join('')}
        </select></label>
      <p class="hint">用來算每一期的天數和對帳提醒，不用管信用卡的實際結帳日。改了之後，從下一次對帳開始生效。</p>
    </div>

    <div class="card" style="margin-top:16px">
      <div style="font-weight:600">備份</div>
      <p>上次備份：<span class="n">${s.lastBackupAt ? escapeHtml(new Date(s.lastBackupAt).toLocaleString('zh-TW')) : '從未備份'}</span></p>
      ${due ? `<div class="notice">${s.lastBackupAt ? '已經超過 30 天沒備份了' : '還沒備份過'}，建議現在匯出一份。</div>` : ''}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
        <button class="btn btn-small" data-action="export">匯出備份</button>
        <label class="btn btn-small" style="position:relative">匯入備份
          <input type="file" accept=".json,application/json" data-f="import" style="position:absolute;inset:0;opacity:0;width:100%"></label>
      </div>
      <p class="hint">匯出時選「儲存到檔案」→ iCloud 雲碟，每次存到同一個資料夾。檔名固定是 headroom-backup.json，出現「已有同名項目」時選「取代」，就只會留最新的一份。匯入會覆蓋目前的資料，舊版（v1）的備份也可以匯入。</p>
    </div>

    <div class="card" style="margin-top:16px">
      <div style="font-weight:600">哪些不用記</div>
      <ul class="muted" style="margin:8px 0 0;padding-left:20px;line-height:1.6">
        <li>家庭 Google Sheet 裡已經有的：姐姐代買的餐、替家人代墊的錢</li>
        <li>固定支出、會員訂閱、分期（計畫頁已經先扣）</li>
        <li>繳信用卡費（刷卡當下已經記過）</li>
      </ul>
    </div>

    ${data.legacy ? `
      <div class="card" style="margin-top:16px">
        <div style="font-weight:600">舊版資料</div>
        <p class="muted">升級前的資料（舊的記帳、類別、每月快照）都完整保存著。舊的記帳可以在明細頁最前面查看。</p>
        <button class="btn btn-small" data-action="legacy" style="width:100%">匯出舊版資料</button>
      </div>` : ''}

    <div class="card" style="margin-top:16px;border-color:var(--red)">
      <div class="red" style="font-weight:600">清除所有資料</div>
      <p class="hint">刪除所有設定、對帳和記帳，回到第一次開啟 App 的狀態。清除前會自動先匯出一份備份。</p>
      <button class="btn" data-action="clear" style="background:var(--red);border-color:var(--red);color:#fff">清除所有資料</button>
    </div>
  </div>`;
}
