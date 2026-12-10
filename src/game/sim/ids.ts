// 全域遞增流水號（浮動字卡、無線電紀錄、除錯班機共用）。
let nextIdCounter = 1;

export function nextNumId(): number {
  return nextIdCounter++;
}
