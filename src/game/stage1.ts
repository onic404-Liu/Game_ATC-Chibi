import { AircraftModel, AirlineCode, SpecialTag } from './types';

export interface SpawnSpec {
  id: string;
  atElapsedSec: number;
  callsign: string;
  airline: AirlineCode;
  model: AircraftModel;
  special: SpecialTag;
  radarAngle: number; // position angle on Sector Radar
  waveLabel?: string;
}

export interface StageScriptEvent {
  atElapsedSec: number;
  id: string;
  kind: 'WIND_WARNING' | 'WIND_SHIFT' | 'THUNDERCLOUD_START' | 'THUNDERCLOUD_END' | 'WAVE_BANNER';
  catMessage?: string;
  catMood?: 'normal' | 'happy' | 'alert';
  radioText?: string;
  spokenText?: string;
  windDeg?: number;
  windKt?: number;
}

export interface StageDef {
  id: number;
  title: string;
  /** 選關畫面的一行說明。 */
  blurb: string;
  /** 本關新增的機制（選關卡片上的標籤）。 */
  mechanics: string[];
  duration: number;
  targets: [number, number, number]; // 1 / 2 / 3 star score thresholds
  spawns: SpawnSpec[];
  events: StageScriptEvent[];
}

const STAGE_1_DURATION = 210; // 3:30
const STAGE_1_TARGETS: [number, number, number] = [600, 1400, 2200];

const STAGE_1_SPAWNS: SpawnSpec[] = [
  // Wave 1 (0:00 - 1:10): Steady learning & gate color-matching
  {
    id: 'w1_grn408',
    atElapsedSec: 1.5,
    callsign: 'GRN408',
    airline: 'GRN',
    model: 'DH8B',
    special: 'NONE',
    radarAngle: -2.55,
  },
  {
    id: 'w1_crn214',
    atElapsedSec: 18,
    callsign: 'CRN214',
    airline: 'CRN',
    model: 'B737',
    special: 'NONE',
    radarAngle: -1.9,
  },
  {
    id: 'w1_rbw502',
    atElapsedSec: 36,
    callsign: 'RBW502',
    airline: 'RBW',
    model: 'DH8B',
    special: 'NONE',
    radarAngle: -0.7,
  },
  {
    id: 'w1_blu319',
    atElapsedSec: 52,
    callsign: 'BLU319',
    airline: 'BLU',
    model: 'B737',
    special: 'NONE',
    radarAngle: 0.4,
  },

  // Wave 2 (1:10 - 2:20): Sea breeze flip to RWY 27 + Slow DH8B & Fast B777
  {
    id: 'w2_grn601',
    atElapsedSec: 76,
    callsign: 'GRN601',
    airline: 'GRN',
    model: 'DH8B',
    special: 'NONE',
    radarAngle: 0.2,
  },
  {
    id: 'w2_blu770',
    atElapsedSec: 88,
    callsign: 'BLU770',
    airline: 'BLU',
    model: 'B777',
    special: 'NONE',
    radarAngle: 0.65,
  },
  {
    id: 'w2_crn412',
    atElapsedSec: 108,
    callsign: 'CRN412',
    airline: 'CRN',
    model: 'B737',
    special: 'NONE',
    radarAngle: -0.45,
  },
  {
    id: 'w2_rbw620',
    atElapsedSec: 124,
    callsign: 'RBW620',
    airline: 'RBW',
    model: 'DH8B',
    special: 'NONE',
    radarAngle: 1.15,
  },

  // Wave 3 (2:20 - 3:30): Peak Rush + VIP + Thundercloud + SOS Emergency
  {
    id: 'w3_crn888',
    atElapsedSec: 142,
    callsign: 'CRN888',
    airline: 'CRN',
    model: 'B777',
    special: 'VIP',
    radarAngle: -0.3,
  },
  {
    id: 'w3_rbw911',
    atElapsedSec: 162,
    callsign: 'RBW911',
    airline: 'RBW',
    model: 'B737',
    special: 'SOS',
    radarAngle: -2.4,
  },
  {
    id: 'w3_blu808',
    atElapsedSec: 178,
    callsign: 'BLU808',
    airline: 'BLU',
    model: 'B737',
    special: 'NONE',
    radarAngle: 0.5,
  },
  {
    id: 'w3_grn905',
    atElapsedSec: 192,
    callsign: 'GRN905',
    airline: 'GRN',
    model: 'DH8B',
    special: 'NONE',
    radarAngle: 2.6,
  },
];

const STAGE_1_EVENTS: StageScriptEvent[] = [
  {
    id: 'ev_wave1_start',
    atElapsedSec: 0,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '海風穩定 090°！先讓跑道頭的 RBW301 起飛，再引導 BLU205 進場 RWY 09 拿逆風加分！',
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

export const STAGE_1: StageDef = {
  id: 1,
  title: 'Stage 1',
  blurb: '海風穩定的早晨。學會核准進場、指定機門、核准起飛這條基本流程。',
  mechanics: ['進場與盤旋', '同色停機門', '逆風跑道'],
  duration: STAGE_1_DURATION,
  targets: STAGE_1_TARGETS,
  spawns: STAGE_1_SPAWNS,
  events: STAGE_1_EVENTS,
};
