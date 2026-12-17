// 太空港戰時版的關卡（只在 ?theme=space 時使用）。
import { arrival, StageDef, StageScriptEvent, SpawnSpec } from '../game/stageTypes';

const S1_SPAWNS: SpawnSpec[] = [
  arrival('sp1_grn408', 1.5, 'GRN408', 'GRN', 'DH8B', -2.55),
  arrival('sp1_crn214', 26, 'CRN214', 'CRN', 'B737', -1.9),
  arrival('sp1_blu319', 52, 'BLU319', 'BLU', 'B737', 0.4, 'DMG'),
  arrival('sp1_rbw502', 78, 'RBW502', 'RBW', 'DH8B', -0.7),
  arrival('sp1_blu770', 104, 'BLU770', 'BLU', 'B777', 0.65),
  arrival('sp1_rbw911', 134, 'RBW911', 'RBW', 'B737', -2.4, 'SOS'),
  arrival('sp1_crn320', 160, 'CRN320', 'CRN', 'DH8B', 0.5),
];

const S1_EVENTS: StageScriptEvent[] = [
  {
    id: 'sp1_open',
    atElapsedSec: 0,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '艦長！星港戰時管制開始。艦艇從外太空返航，先在環軌待命，你一艘一艘放行進港；停泊位整備完再出擊。',
  },
  {
    id: 'sp1_dmg_warn',
    atElapsedSec: 51,
    kind: 'WAVE_BANNER',
    catMood: 'alert',
    catMessage: '🔧 BLU319 戰損返航！船體受損要緊急維修：優先讓它著艦，進泊位後維修時間比較長，修好還有加分。',
    radioText: '[MAYDAY] BLU319 戰損！引擎受創，請求優先著艦進入維修泊位！',
    spokenText: 'Mayday, Blue 319, battle damage, requesting priority landing.',
  },
  {
    id: 'sp1_scramble',
    atElapsedSec: 96,
    kind: 'SCRAMBLE',
    catMood: 'alert',
    catMessage: '⚡ 敵襲警報！泊位上的艦艇要緊急升空：盡快核准後推、進甲板、放行出擊，越快壓力減越多、還有額外加分！',
    radioText: '[BRIDGE] 緊急升空！敵艦接近星港，泊位艦艇立刻出擊！',
    spokenText: 'Scramble scramble scramble. Enemy contact, launch immediately.',
  },
  {
    id: 'sp1_sos',
    atElapsedSec: 134,
    kind: 'WAVE_BANNER',
    catMood: 'alert',
    catMessage: '⚠ RBW911 燃料見底！緊急補給：請優先引導著艦，安全落地會大幅舒緩壓力。',
    radioText: '[MAYDAY] RBW911 燃料即將耗盡！請求優先進港補給！',
    spokenText: 'Pan pan, Rainbow 911, fuel critical, requesting priority.',
  },
];

const S2_SPAWNS: SpawnSpec[] = [
  arrival('sp2_grn408', 1.5, 'GRN408', 'GRN', 'DH8B', -2.55),
  arrival('sp2_crn214', 24, 'CRN214', 'CRN', 'B737', -1.9),
  arrival('sp2_blu319', 46, 'BLU319', 'BLU', 'B737', 0.4, 'DMG'),
  arrival('sp2_grn611', 70, 'GRN611', 'GRN', 'B737', -2.2, 'DMG'),
  arrival('sp2_blu770', 100, 'BLU770', 'BLU', 'B777', 0.65),
  arrival('sp2_crn888', 142, 'CRN888', 'CRN', 'B777', -0.3, 'VIP'),
  arrival('sp2_rbw911', 162, 'RBW911', 'RBW', 'B737', -2.4, 'SOS'),
];

const S2_EVENTS: StageScriptEvent[] = [
  {
    id: 'sp2_open',
    atElapsedSec: 0,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '全面戰時！G3 泊位被擊毀暫停使用，離子流隨時會轉向，艦隊輪流回港、也要輪流出擊。',
  },
  {
    id: 'sp2_scramble1',
    atElapsedSec: 30,
    kind: 'SCRAMBLE',
    catMood: 'alert',
    catMessage: '⚡ 緊急升空！泊位上的艦艇立刻出擊迎戰。',
    radioText: '[BRIDGE] 敵襲！泊位艦艇緊急升空！',
    spokenText: 'Scramble scramble scramble.',
  },
  {
    id: 'sp2_wind_warn',
    atElapsedSec: 65,
    kind: 'WIND_WARNING',
    catMood: 'alert',
    catMessage: '離子流快要換邊了！看右上角流向牌，等轉到西邊，逆流的甲板會變成 RWY 27。',
    radioText: '[ATIS] 注意！離子流即將轉向 270°，流速增強到 12。',
    spokenText: 'Attention all ships, ion flow shift to 270 expected.',
  },
  {
    id: 'sp2_wind_shift',
    atElapsedSec: 72,
    kind: 'WIND_SHIFT',
    windDeg: 270,
    windKt: 12,
    catMood: 'alert',
    catMessage: '離子流開始轉向 270°。轉過頭之後 RWY 09 會變順流：出擊可能中止、著艦滑行變長！',
    radioText: '[ATIS] 離子流轉向 270°，12。',
    spokenText: 'Ion flow shifting to 270.',
  },
  {
    id: 'sp2_vip',
    atElapsedSec: 141,
    kind: 'WAVE_BANNER',
    catMood: 'happy',
    catMessage: '指揮旗艦 CRN888 返航！金色描邊的是旗艦，得分加倍，小心安排它的著艦與泊位。',
    radioText: '[APP] CRN888 指揮旗艦進入雷達範圍，請求優先進港。',
    spokenText: 'Crown 888 flagship inbound.',
  },
  {
    id: 'sp2_storm',
    atElapsedSec: 152,
    kind: 'THUNDERCLOUD_START',
    catMood: 'alert',
    catMessage: '⚡ 離子風暴擋住 RWY 27 的進港路線！改走 RWY 09 要吃順流，也可以讓艦艇環軌等風暴散去。',
    radioText: '[METEO] 警報！甲板 27 東側出現離子風暴，請改用 DECK 09 或環軌待命。',
    spokenText: 'Ion storm blocking deck 27 approach.',
  },
  {
    id: 'sp2_scramble2',
    atElapsedSec: 168,
    kind: 'SCRAMBLE',
    catMood: 'alert',
    catMessage: '⚡ 第二波敵襲！再次緊急升空。',
    radioText: '[BRIDGE] 第二波敵襲！緊急升空！',
    spokenText: 'Second wave. Scramble scramble.',
  },
  {
    id: 'sp2_storm_end',
    atElapsedSec: 173,
    kind: 'THUNDERCLOUD_END',
    catMood: 'happy',
    catMessage: '離子風暴散了！RWY 27 可以再用，把握最後時間。',
    radioText: '[METEO] 甲板 27 離子風暴已消散。',
    spokenText: 'Ion storm cleared.',
  },
  {
    id: 'sp2_gust',
    atElapsedSec: 182,
    kind: 'WIND_SHIFT',
    windDeg: 270,
    windKt: 20,
    catMood: 'alert',
    catMessage: '離子暴衝擊！流速衝到 20，RWY 09 的順流太強，暫時關閉，全部改用 RWY 27。',
    radioText: '[ATIS] 離子暴 270° 20！',
    spokenText: 'Ion gusts 270 at 20.',
  },
];

export const SPACE_STAGE_1: StageDef = {
  id: 21,
  title: '星港保衛戰 1',
  blurb: '第一波返航：認識緊急維修、緊急補給與緊急升空。',
  mechanics: ['緊急維修', '緊急補給', '緊急升空'],
  duration: 200,
  spawns: S1_SPAWNS,
  events: S1_EVENTS,
};

export const SPACE_STAGE_2: StageDef = {
  id: 22,
  title: '星港保衛戰 2',
  blurb: '全面戰時：離子流轉向、離子風暴、旗艦返航，加上連續敵襲。',
  mechanics: ['泊位被擊毀', '轉流與風暴', '旗艦／連續敵襲'],
  closedGates: ['G3'],
  duration: 270,
  spawns: S2_SPAWNS,
  events: S2_EVENTS,
};
