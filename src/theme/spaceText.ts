// 太空港戰時版的用語換皮：遊戲邏輯與提示文字沿用原版，顯示時把機場用語換成太空港用語。
// 畫布文字直接呼叫 spaceify；DOM 文字由 installTextTheme 的 MutationObserver 即時換。
const PAIRS: [string, string][] = [
  // 品牌與場景
  ['Q版海島航管', 'Q版星港戰管'],
  ['貓咪教官塔台手冊', '貓咪艦長艦橋手冊'],
  ['貓咪教官', '貓咪艦長'],
  ['海島塔台', '星港艦橋'],
  ['歡迎回到海島', '歡迎回到星港'],
  ['海島', '星港'],
  ['航管', '戰管'],
  ['飛航資料條', '艦艇資料條'],
  ['塔台', '艦橋'],
  ['空域', '星域'],
  // 風 → 離子流
  ['風向牌', '流向牌'],
  ['海風穩定', '離子流穩定'],
  ['海風', '離子流'],
  ['風向', '流向'],
  ['逆風', '逆流'],
  ['順風', '順流'],
  ['側風', '側流'],
  ['強風', '強流'],
  ['陣風', '離子暴'],
  ['風速', '流速'],
  ['轉風', '轉流'],
  ['風轉', '流轉'],
  ['雷雨雲', '離子風暴'],
  ['雷雨胞', '離子風暴'],
  ['雷雨', '離子風暴'],
  // 設施
  ['跑道頭', '甲板端'],
  ['跑道', '甲板'],
  ['RWY', 'DECK'],
  ['停機門', '停泊位'],
  ['機門', '泊位'],
  ['停機坪', '機庫坪'],
  ['航廈', '機庫'],
  ['機場', '星港'],
  ['滑行道', '甲板通道'],
  ['地勤', '工程隊'],
  // 動作
  ['離場點', '離軌點'],
  ['離場', '離軌'],
  ['盤旋', '環軌'],
  ['重飛', '重進場'],
  ['進場', '進港'],
  ['降落', '著艦'],
  ['著陸', '著艦'],
  ['落地', '著艦'],
  ['起飛', '出擊'],
  ['後推', '牽出'],
  ['滑行', '滑移'],
  // 艦艇
  ['班機', '艦艇'],
  ['飛機', '艦艇'],
  ['機師', '艦長'],
  ['機型', '艦型'],
  ['小型螺旋槳', '戰鬥機'],
  ['中型客機', '巡防艦'],
  ['大型廣體機', '戰艦'],
  ['DH8B', '戰機'],
  ['B737', '巡防艦'],
  ['B777', '戰艦'],
  ['航空', '艦隊'],
  ['VIP 專機', '指揮旗艦'],
  ['VIP專機', '指揮旗艦'],
  ['專機', '旗艦'],
  ['低油量', '低燃料'],
];

const SORTED = [...PAIRS].sort((a, b) => b[0].length - a[0].length);
const MAP = new Map(SORTED);
const RE = new RegExp(SORTED.map(([k]) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');

export function spaceify(text: string): string {
  return text.replace(RE, (m) => MAP.get(m) ?? m);
}

function convertNode(n: Node): void {
  if (n.nodeType === Node.TEXT_NODE) {
    const v = n.nodeValue ?? '';
    const out = spaceify(v);
    if (out !== v) n.nodeValue = out;
    return;
  }
  if (n.nodeType !== Node.ELEMENT_NODE) return;
  const el = n as Element;
  if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
  for (const attr of ['title', 'aria-label']) {
    const v = el.getAttribute(attr);
    if (v) {
      const out = spaceify(v);
      if (out !== v) el.setAttribute(attr, out);
    }
  }
  el.childNodes.forEach(convertNode);
}

/** 整頁文字換皮，之後新加入或更新的文字也會即時換（資料條、無線電、貓咪對話等每格都在重畫）。 */
export function installTextTheme(root: HTMLElement): void {
  document.title = spaceify(document.title).replace('ATC-Chibi', 'ATC-Chibi Space');
  convertNode(root);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') convertNode(r.target);
      else if (r.type === 'attributes') convertNode(r.target);
      else r.addedNodes.forEach(convertNode);
    }
  }).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label'] });
}
