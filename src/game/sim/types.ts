// 模擬核心共用型別。
import { StageDef } from '../stage1';
import { GameTuning } from '../tuning';
import { GameState, RadioRole, StressEvent } from '../types';
import { ModelLiveSpec } from './modelSpec';

export type SoundCue =
  | 'click'
  | 'newFlight'
  | 'combo'
  | 'colorMatch'
  | 'takeoff'
  | 'touchdown'
  | 'windShift'
  | 'goAround'
  | 'victory'
  | 'gameOver';

export interface SimCallbacks {
  onSound?: (cue: SoundCue) => void;
  /** 壓力增加時觸發（每次事件一次），供 HUD 做畫面回饋。 */
  onStress?: (e: StressEvent) => void;
  onRelief?: (amount: number) => void;
  onRadioSpeak?: (text: string, role: RadioRole) => void;
}

/** 各模組函式操作的模擬器上下文（由 AtcSimulation 實作；reset 時 state 會被整個換掉，所以一律經由 ctx 讀取）。 */
export interface SimContext {
  state: GameState;
  readonly stage: StageDef;
  tuning: GameTuning;
  readonly callbacks: SimCallbacks;
}

/** 單一班機每一格更新時的共用環境。 */
export interface PhaseEnv {
  dt: number;
  spec: ModelLiveSpec;
  speedFactor: number;
}
