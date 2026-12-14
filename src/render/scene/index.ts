/**
 * 島嶼機場場景：天空、海面、島嶼、機場地面、航廈、塔台與植栽，以及雷雨雲特效。
 * 全部以程式繪製；位置與遊戲的地面節點圖一致，因此不影響玩法。
 * 依圖層拆成多個模組，這裡只負責對外匯出給 canvasRenderer。
 */
export { drawBackdrop, drawLandClouds } from './backdrop';
export { drawIsland } from './island';
export { drawAirfield } from './airfield';
export { drawTerminal } from './terminal';
export { drawTowersAndFlora } from './flora';
export { drawThundercloud } from './weather';
