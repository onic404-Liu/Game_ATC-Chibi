import { StageDef } from './stageTypes';

/** 無限時練習關：不計時、不結算，班機持續到場。搭配調校面板慢慢調參數。 */
export const STAGE_SANDBOX: StageDef = {
  id: 99,
  title: '自由練習',
  blurb: '沒有時間限制、不會失敗。班機持續到場，打開調校面板（T）慢慢調整參數，想練多久都可以。',
  mechanics: ['無限時', '不結算', '調校面板'],
  endless: true,
  duration: Infinity,
  spawns: [],
  events: [
    {
      id: 'sb_open',
      atElapsedSec: 0,
      kind: 'WAVE_BANNER',
      catMood: 'happy',
      catMessage: '自由練習模式！沒有時間限制也不會失敗。按右下角「調校」（或 T 鍵）可調到場數量、速度與滑行速度，按「回選關」離開。',
    },
  ],
};

/** 無限時關卡的基準到場間隔（秒）；實際間隔 = 基準 ÷ 到場班機數量倍率。 */
export const SANDBOX_ARRIVAL_INTERVAL_SEC = 40;
