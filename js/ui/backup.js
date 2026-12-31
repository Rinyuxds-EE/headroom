// 備份匯出、匯入、匯出舊版資料、清除所有資料（SPEC 3.8；做法跟 v1 的 3.9、3.10 一樣）

import { BACKUP_FILE_NAME, serializeBackup, parseBackup } from '../storage.js';
import { toast } from './dom.js';

const jsonFile = (text, name) => new File([text], name, { type: 'application/json' });

// 用分享選單交出檔案，不支援就下載。回傳 'shared'、'downloaded'、'cancelled'、'failed'
// 呼叫前不能有 await（iOS 只允許在使用者點擊的當下叫出分享選單）
// strict = true：分享選單被擋下時不改用下載（清除資料時用，避免「看起來下載了、其實沒存到」）
async function deliverFile(file, strict) {
  let canShare = false;
  try {
    canShare = !!navigator.share && !!navigator.canShare && navigator.canShare({ files: [file] });
  } catch (err) {
    canShare = false;
  }
  if (canShare) {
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

const MESSAGE = { shared: '已匯出', downloaded: '已下載檔案', cancelled: '已取消匯出', failed: '匯出失敗' };

// 匯出備份：檔名固定；取消不算備份
export async function exportBackup(ctx, strict = false) {
  const nowIso = ctx.nowIso();
  const status = await deliverFile(jsonFile(serializeBackup(ctx.getData(), nowIso), BACKUP_FILE_NAME), strict);
  if (status === 'shared' || status === 'downloaded') {
    ctx.commit((d) => { d.settings.lastBackupAt = nowIso; });
    ctx.refresh();
  }
  toast(MESSAGE[status], status === 'failed' ? 'error' : '');
  return status;
}

// 升級畫面的「先匯出舊資料」：原封不動交出原始字串。檔名跟 v3 的備份分開，不會互相覆蓋
export async function exportOldData(raw) {
  const status = await deliverFile(jsonFile(raw, 'headroom-old-data.json'), false);
  toast(MESSAGE[status], status === 'failed' ? 'error' : '');
}

// 匯入備份：只接受 v3
export async function importBackup(ctx, file) {
  let text;
  try {
    text = await file.text();
  } catch (err) {
    alert('讀取檔案失敗');
    return;
  }
  const r = parseBackup(text);
  if (!r.ok) { alert(r.error); return; }
  const at = r.data.settings.lastBackupAt;
  if (!confirm(`匯入「${file.name}」？\n\n備份時間：${at ? new Date(at).toLocaleString('zh-TW') : '不明'}\n記帳：${r.data.entries.length} 筆\n\n目前的資料會被覆蓋（App 會先另存一份目前的資料）。`)) return;
  if (ctx.importData(r.data)) toast('已匯入備份');
}

// 清除所有資料：確認兩次（第二次要輸入「清除」）→ 自動匯出備份 → 備份成功才清除
export async function clearAllWithBackup(ctx) {
  if (!confirm('確定要清除所有資料嗎？\n\n計畫、記帳、對帳紀錄、設定都會刪除，回到第一次開啟 App 的狀態。\n清除前會先自動匯出一份備份。')) return;
  const word = prompt('這個動作無法復原。\n請輸入「清除」兩個字確認：');
  if (word === null) return;
  if (word.trim() !== '清除') { alert('輸入的不是「清除」，沒有清除任何資料。'); return; }
  const status = await exportBackup(ctx, true);
  if (status === 'cancelled') alert('備份已取消，為了保護資料，沒有清除。');
  else if (status === 'failed') alert('自動備份沒有成功，為了保護資料，沒有清除。請先用「匯出備份」存一份，再試一次。');
  else if (ctx.resetAll()) toast('已清除所有資料');
}
