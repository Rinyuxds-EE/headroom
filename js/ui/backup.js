// 備份匯出、匯入、匯出舊版資料、清除所有資料（SPEC 3.8；做法跟 v1 的 3.9、3.10 一樣）

import { backupFileName, serializeBackup, parseBackup, legacyExportText } from '../storage.js';
import { toast } from './dom.js';

// 用分享選單交出檔案，不支援就下載。回傳 'shared'、'downloaded'、'cancelled'、'failed'
// 呼叫前不能有 await（iOS 只允許在使用者點擊的當下叫出分享選單）
// strict = true：分享選單被擋下時不改用下載（清除資料時用）
async function deliverFile(file, strict) {
  let canShareFile = false;
  if (navigator.canShare && navigator.share) {
    try {
      canShareFile = navigator.canShare({ files: [file] });
    } catch (err) {
      canShareFile = false;
    }
  }
  if (canShareFile) {
    try {
      // 只分享檔案，不加 title／text：iPhone「儲存到檔案」會把它們另外存成「文字」檔
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
      if (strict) return 'failed';
    }
  }
  try {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return 'downloaded';
  } catch (err) {
    return 'failed';
  }
}

// 匯出備份：檔名固定 headroom-backup.json；取消不算備份
export async function exportBackup(ctx, { strict = false } = {}) {
  const nowIso = ctx.nowIso();
  const file = new File([serializeBackup(ctx.getData(), nowIso)], backupFileName(), { type: 'application/json' });
  const status = await deliverFile(file, strict);
  if (status === 'shared' || status === 'downloaded') {
    ctx.commit((d) => { d.settings.lastBackupAt = nowIso; });
    ctx.refresh();
    toast(status === 'shared' ? '已匯出備份' : '已下載備份檔');
  } else if (status === 'cancelled') {
    toast('已取消匯出');
  } else if (!strict) {
    toast('匯出失敗', 'error');
  }
  return status;
}

// 匯出舊版資料（搬移過的才有）
export async function exportLegacy(ctx) {
  const text = legacyExportText(ctx.getData());
  if (!text) { toast('沒有舊版資料'); return; }
  const file = new File([text], 'headroom-v1-data.json', { type: 'application/json' });
  const status = await deliverFile(file, false);
  if (status === 'shared') toast('已匯出舊版資料');
  else if (status === 'downloaded') toast('已下載舊版資料');
  else if (status === 'cancelled') toast('已取消匯出');
  else toast('匯出失敗', 'error');
}

// 匯入備份：同時接受 v1 和 v2；v1 自動轉換
export async function importBackupFile(ctx, file) {
  let text;
  try {
    text = await file.text();
  } catch (err) {
    alert('讀取檔案失敗');
    return;
  }
  const result = parseBackup(text, ctx.nowIso());
  if (!result.ok) {
    alert(result.error);
    return;
  }
  const d = result.data;
  const when = d.settings.lastBackupAt ? new Date(d.settings.lastBackupAt).toLocaleString('zh-TW') : '不明';
  const counts = result.fromV1
    ? `這是舊版的備份，會自動轉換成新版。\n舊的記帳：${d.legacy.entries.length} 筆（只能查看）`
    : `記帳：${d.entries.length} 筆\n對帳：${d.periods.length} 次`;
  const message = `匯入「${file.name}」？\n\n備份時間：${when}\n${counts}\n\n目前的資料會被覆蓋（App 會先另存一份目前的資料）。`;
  if (!confirm(message)) return;
  if (ctx.replaceData(d)) toast('已匯入備份');
}

// 清除所有資料：確認兩次（第二次要輸入「清除」）→ 自動匯出備份 → 備份成功才清除
export async function clearAllWithBackup(ctx) {
  if (!confirm('確定要清除所有資料嗎？\n\n所有設定、對帳、記帳都會刪除，回到第一次開啟 App 的狀態。\n清除前會先自動匯出一份備份。')) return;
  const word = prompt('這個動作無法復原。\n請輸入「清除」兩個字確認：');
  if (word === null) return;
  if (word.trim() !== '清除') {
    alert('輸入的不是「清除」，沒有清除任何資料。');
    return;
  }
  const status = await exportBackup(ctx, { strict: true });
  if (status !== 'shared' && status !== 'downloaded') {
    alert(status === 'cancelled'
      ? '備份已取消，為了保護資料，沒有清除。'
      : '自動備份沒有成功，為了保護資料，沒有清除。請先用「匯出備份」存一份，再試一次。');
    return;
  }
  if (ctx.resetAll()) toast('已清除所有資料');
}
