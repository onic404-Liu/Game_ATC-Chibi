/** 開發／測試模式：網址加 ?dev 才開啟（參數調校面板、不會失敗開關、全關卡解鎖）。正式版玩家看不到這些。 */
export const DEV_MODE = new URLSearchParams(window.location.search).has('dev');

/** 網址 ?stage=2 直接開始指定關卡，略過標題畫面（測試用，也方便分享連結）。 */
export function stageFromUrl(): number | null {
  const v = new URLSearchParams(window.location.search).get('stage');
  const n = v ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) ? n : null;
}
