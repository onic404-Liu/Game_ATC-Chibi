/** 低多邊形版的精簡文案：資料條提示語縮成一行，避免斷行與孤字。 */
export function compactStep(text: string): string {
  return text
    .replace(/^等你(.+?)（逆風 (RWY \d\d) 最好）$/, '$1（推薦 $2）')
    .replace(/^等你/, '')
    .replace(/，等你核准起飛$/, '・核准起飛');
}

export function compactStatus(text: string): string {
  return text
    .replace('整備完成 請求放行起飛', '請求起飛')
    .replace(/^空中盤旋 請求進場$/, '盤旋 請求進場')
    .replace(/跑道上待命，等你核准起飛$/, '跑道待命');
}

/** 指令按鈕副標：去掉冗長的重複說明。 */
export function compactSub(text: string): string {
  return text.replace(/・過離場點進場$/, '').replace(/（滾行長）/, '');
}
