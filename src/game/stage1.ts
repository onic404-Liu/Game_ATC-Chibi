import { arrival, StageDef, StageScriptEvent, SpawnSpec } from './stageTypes';

export type { SpawnSpec, StageDef, StageScriptEvent } from './stageTypes';

const STAGE_1_DURATION = 210; // 3:30
const STAGE_1_TARGETS: [number, number, number] = [600, 1400, 2200];

// 第 1 關：風向固定、只有一般班機。學會「核准進場 → 指定機門 → 後推 → 核准起飛」這條基本流程，
// 同時在場最多約 6 架。轉風、雷雨、特殊班機留到後面的關卡。
const STAGE_1_SPAWNS: SpawnSpec[] = [
  arrival('w1_grn408', 1.5, 'GRN408', 'GRN', 'DH8B', -2.55),
  arrival('w1_crn214', 32, 'CRN214', 'CRN', 'B737', -1.9),
  arrival('w1_rbw502', 64, 'RBW502', 'RBW', 'DH8B', -0.7),
  arrival('w1_blu319', 96, 'BLU319', 'BLU', 'B737', 0.4),
  arrival('w2_grn601', 130, 'GRN601', 'GRN', 'DH8B', 0.2),
  arrival('w2_blu770', 162, 'BLU770', 'BLU', 'B777', 0.65),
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
    id: 'ev_wave2_speed',
    atElapsedSec: 90,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '快慢機同時在場時，大型機追上螺旋槳機就用「加速／減速」拉開安全距離。不急，慢慢來！',
  },
  {
    id: 'ev_wave3_final',
    atElapsedSec: 162,
    kind: 'WAVE_BANNER',
    catMood: 'happy',
    catMessage: '最後一班 BLU770 是大型機 B777！停進藍色 G2 整備最快，做完這班就大功告成。',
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
