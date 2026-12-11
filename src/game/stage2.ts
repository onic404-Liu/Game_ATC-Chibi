import { arrival, StageDef, StageScriptEvent, SpawnSpec } from './stageTypes';

// 第 2 關：窄門＋盤旋。G3、G4 整修關閉，只剩 G1、G2 兩個機門；班機兩架兩架一起到，
// 要靠盤旋區排隊、一架一架放行，並安排好誰先佔哪個機門。風向仍然固定。
const SPAWNS: SpawnSpec[] = [
  arrival('s2_crn301', 1.5, 'CRN301', 'CRN', 'B737', -2.2),
  arrival('s2_blu412', 9, 'BLU412', 'BLU', 'DH8B', -1.4),
  arrival('s2_grn233', 52, 'GRN233', 'GRN', 'DH8B', -0.6),
  arrival('s2_rbw618', 60, 'RBW618', 'RBW', 'B737', 0.3),
  arrival('s2_crn725', 104, 'CRN725', 'CRN', 'B737', 0.9),
  arrival('s2_blu530', 112, 'BLU530', 'BLU', 'B777', -0.3),
  arrival('s2_grn840', 156, 'GRN840', 'GRN', 'DH8B', 1.5),
  arrival('s2_rbw107', 164, 'RBW107', 'RBW', 'DH8B', 2.4),
];

const EVENTS: StageScriptEvent[] = [
  {
    id: 's2_open',
    atElapsedSec: 0,
    kind: 'WAVE_BANNER',
    catMood: 'alert',
    catMessage: '今天 G3、G4 機門整修關閉，只剩 G1、G2！班機要輪流用，沒有同色門也沒關係，先讓它停得下來。',
  },
  {
    id: 's2_hold_tip',
    atElapsedSec: 50,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '兩架一起到的時候，先放一架進場，另一架留在盤旋區繞圈等。核准後它會繞到旗子（離場點）才離開，不用急。',
  },
  {
    id: 's2_gate_tip',
    atElapsedSec: 102,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '機門滿了，後面落地的飛機會停在滑行道等。整備完的班機趕快後推起飛，才有空位給下一架。',
  },
];

export const STAGE_2: StageDef = {
  id: 2,
  title: 'Stage 2',
  blurb: '兩個機門整修關閉，班機兩架兩架一起到。學會盤旋排隊與機門輪替。',
  mechanics: ['窄門：只剩 G1、G2', '盤旋排隊'],
  closedGates: ['G3', 'G4'],
  duration: 210,
  targets: [600, 1400, 2200],
  spawns: SPAWNS,
  events: EVENTS,
};
