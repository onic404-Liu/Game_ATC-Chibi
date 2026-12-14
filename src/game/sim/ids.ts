// 全域遞增流水號（浮動字卡、無線電紀錄、除錯班機共用）。
let nextIdCounter = 1;

export function nextNumId(): number {
  return nextIdCounter++;
}

/** 測試用：讓每個隨機種子從同一個流水號開始，結果才能單獨重現（班機 id 影響讓路時誰先走）。 */
export function resetNumIdsForTest(): void {
  nextIdCounter = 1;
}
