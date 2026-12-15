import { arrival, StageDef, StageScriptEvent, SpawnSpec } from './stageTypes';

const INTRO_DURATION = 240;

// 入門關：只管「地面」與「塔台」兩個席位。空中盤旋與進場由系統自動放行（半透明、點不到），
// 玩家專心學：落地後指定機門 → 整備完後後推滑行 → 跑道頭進跑道待命 → 核准起飛。
// 風向固定、只有一般班機，開場就有兩架停在機門整備，讓玩家先練後推與起飛。
const INTRO_SPAWNS: SpawnSpec[] = [
  arrival('i_grn408', 15, 'GRN408', 'GRN', 'DH8B', -2.2),
  arrival('i_crn214', 65, 'CRN214', 'CRN', 'B737', -1.5),
  arrival('i_rbw502', 115, 'RBW502', 'RBW', 'DH8B', -0.6),
];

const INTRO_EVENTS: StageScriptEvent[] = [
  {
    id: 'ev_intro_start',
    atElapsedSec: 0,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '歡迎來到入門關！這一關你只負責「地面」和「塔台」：空中的班機由進場管制自動處理（半透明、不用管）。先看機門停著的飛機，整備好就叫它後推滑行！',
  },
  {
    id: 'ev_intro_tower',
    atElapsedSec: 20,
    kind: 'WAVE_BANNER',
    catMood: 'normal',
    catMessage: '飛機滑到跑道頭等待線後，由塔台（你）叫它「進跑道待命」，確認跑道淨空再「核准起飛」。落地的班機正在逼近時要先讓它降落。',
  },
  {
    id: 'ev_intro_ground',
    atElapsedSec: 50,
    kind: 'WAVE_BANNER',
    catMood: 'happy',
    catMessage: '有班機落地了！脫離跑道後由地面席位（你）指定機門。停進同色的機門整備最快，記得選騰空的門喔。',
  },
];

export const STAGE_INTRO: StageDef = {
  id: 0,
  title: '入門關',
  blurb: '只管地面與塔台，空中進場自動處理。先學會指定機門、後推滑行、進跑道待命與核准起飛。',
  mechanics: ['地面席位', '塔台席位', '進場自動'],
  playerSeats: ['GROUND', 'TOWER'],
  duration: INTRO_DURATION,
  spawns: INTRO_SPAWNS,
  events: INTRO_EVENTS,
};
