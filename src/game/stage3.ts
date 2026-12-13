import { arrival, StageDef, StageScriptEvent, SpawnSpec } from './stageTypes';

// 第 3 關：轉風與雷雨。風向會轉、順風跑道會變、雷雨雲會擋進場、還有 VIP 與低油量緊急班機。
const SPAWNS: SpawnSpec[] = [
  arrival('s3_grn408', 1.5, 'GRN408', 'GRN', 'DH8B', -2.55),
  arrival('s3_crn214', 24, 'CRN214', 'CRN', 'B737', -1.9),
  arrival('s3_rbw502', 46, 'RBW502', 'RBW', 'DH8B', -0.7),
  arrival('s3_blu319', 70, 'BLU319', 'BLU', 'B737', 0.4),
  arrival('s3_blu770', 100, 'BLU770', 'BLU', 'B777', 0.65),
  arrival('s3_crn888', 142, 'CRN888', 'CRN', 'B777', -0.3, 'VIP'),
  arrival('s3_rbw911', 162, 'RBW911', 'RBW', 'B737', -2.4, 'SOS'),
  arrival('s3_blu808', 188, 'BLU808', 'BLU', 'B737', 0.5),
];

const EVENTS: StageScriptEvent[] = [
  {
    id: 'ev_wave1_start',
    atElapsedSec: 0,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '今天風向不穩，隨時會轉！隨時看右上角風向牌，哪一條跑道逆風就用哪一條。',
  },
  {
    id: 'ev_wind_warn',
    atElapsedSec: 65,
    kind: 'WIND_WARNING',
    catMood: 'alert',
    catMessage: '風向快要換邊了！看右上角風向牌，箭頭會慢慢轉。等風轉到從西邊吹來，逆風的跑道就會變成 RWY 27，先想好要把飛機導向哪一條喔。',
    radioText: '[ATIS] 注意！海島風向即將於 7 秒後開始轉向 270°，風速增強到 12 節。',
    spokenText: 'Attention all aircraft, wind shift to 270 expected.',
  },
  {
    id: 'ev_wind_shift',
    atElapsedSec: 72,
    kind: 'WIND_SHIFT',
    windDeg: 270,
    windKt: 12,
    catMood: 'alert',
    catMessage: '風開始轉向 270° 了，風向牌的箭頭正在慢慢轉。轉過頭之後 RWY 09 會變順風：起飛可能中止、降落滾行變長！等推薦跑道換成 RWY 27 再改用它。',
    radioText: '[ATIS] 風向開始轉向 270°，12 節。轉向期間請留意推薦跑道更新。',
    spokenText: 'Wind shifting to 270 at 12 knots.',
  },
  {
    id: 'ev_wave2_speed',
    atElapsedSec: 90,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '快慢機同時登場！大型機 B777 追上螺旋槳 DH8B 時，善用「加速／減速」拉開安全距離！',
  },
  {
    id: 'ev_wave3_vip',
    atElapsedSec: 141,
    kind: 'WAVE_BANNER',
    catMood: 'happy',
    catMessage: '最終尖峰！金色「CRN888 VIP 專機」登場，停進金色 G1 停機坪可拿超狂雙倍分數！',
    radioText: '[APP] CRN888 VIP 專機進入區域雷達，請求優先進場！',
    spokenText: 'Crown 888 VIP inbound, requesting approach.',
  },
  {
    id: 'ev_thunder_start',
    atElapsedSec: 152,
    kind: 'THUNDERCLOUD_START',
    catMood: 'alert',
    catMessage: '⚡ 雷雨雲擋住 RWY 27 的進場路線，飛機不能穿過去降落。改走 RWY 09 要吃順風（落地滾行變長、起飛可能中止），也可以讓班機盤旋，約 20 秒後雲會散開，你來選！',
    radioText: '[METEO] 警報！跑道 27 東側進場區出現雷雨胞，請改用 RWY 09（順風）或盤旋待命！',
    spokenText: 'Weather alert, thunderstorm blocking runway 27 approach.',
  },
  {
    id: 'ev_sos_arrival',
    atElapsedSec: 163,
    kind: 'WAVE_BANNER',
    catMood: 'alert',
    catMessage: '⚠ RBW911 低油量緊急班機！請優先引導落地，安全著陸可大幅舒緩塔台壓力！',
    radioText: '[MAYDAY] RBW911 低油量緊急宣告！請求優先進場著陸！',
    spokenText: 'Pan pan, Rainbow 911 low fuel, requesting priority landing.',
  },
  {
    id: 'ev_thunder_end',
    atElapsedSec: 173,
    kind: 'THUNDERCLOUD_END',
    catMood: 'happy',
    catMessage: '放晴了！RWY 27 可以再用，把握最後時間衝刺 S 級高分吧！',
    radioText: '[METEO] 跑道 27 雷雨胞已消散，進場路線恢復正常運作。',
    spokenText: 'Weather clear, runway 27 approach reopened.',
  },
  {
    id: 'ev_gust',
    atElapsedSec: 182,
    kind: 'WIND_SHIFT',
    windDeg: 270,
    windKt: 20,
    catMood: 'alert',
    catMessage: '強陣風來了！風速衝到 20 節，RWY 09 的順風太強，馬上就會暫時關閉，全部改用 RWY 27。',
    radioText: '[ATIS] 強陣風 270° 20 節！',
    spokenText: 'Gusty winds, 270 at 20 knots.',
  },
];


export const STAGE_3: StageDef = {
  id: 3,
  title: 'Stage 3',
  blurb: '風向轉換、雷雨雲擋路，還有 VIP 與低油量緊急班機。看風向選跑道。',
  mechanics: ['轉風與跑道切換', '雷雨雲', 'VIP／緊急班機'],
  duration: 270,
  spawns: SPAWNS,
  events: EVENTS,
};
