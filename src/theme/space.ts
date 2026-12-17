// ?theme=space：太空港戰時版。只換畫面、用語與關卡，遊戲核心規則與原版共用；原版不受影響。
import { STAGE_LIST, STAGES } from '../game/stages';
import { installTextTheme } from './spaceText';
import { SPACE_STAGE_1, SPACE_STAGE_2 } from './spaceStages';

export const isSpaceTheme: boolean =
  new URLSearchParams(location.search).get('theme') === 'space' || (window as unknown as { __FORCE_THEME?: string }).__FORCE_THEME === 'space';

/** 換掉選關清單（就地改陣列，其他模組拿到的是同一個陣列），並開啟整頁文字換皮。要在建立遊戲之前呼叫。 */
export function installSpaceTheme(app: HTMLElement): void {
  document.documentElement.classList.add('theme-space');
  STAGES.splice(0, STAGES.length, SPACE_STAGE_1, SPACE_STAGE_2);
  STAGE_LIST.splice(0, STAGE_LIST.length, SPACE_STAGE_1, SPACE_STAGE_2);
  installTextTheme(app);
}
