export type AirlineCode = 'CRN' | 'BLU' | 'GRN' | 'RBW';
export type AircraftModel = 'DH8B' | 'B737' | 'B777';
export type SpecialTag = 'NONE' | 'VIP' | 'SOS' | 'DMG' | 'SCRAMBLE';
export type RunwayId = '09' | '27';
export type GateId = 'G1' | 'G2' | 'G3' | 'G4';
export type SpeedMode = 'SLOW' | 'NORMAL' | 'FAST';
export type CatMood = 'normal' | 'happy' | 'alert' | 'victory';
export type StressSource =
  | 'FORCED_GO_AROUND'
  | 'VOLUNTARY_GO_AROUND'
  | 'WAIT_HOLDING'
  | 'WAIT_READY_DEP'
  | 'WAIT_HOLD_SHORT'
  | 'WAIT_TAXI_ASSIGN'
  | 'TAILWIND_ABORT';

export type FlightPhase =
  | 'RADAR_INBOUND'
  | 'HOLDING'
  | 'APPROACH'
  | 'FINAL'
  | 'GO_AROUND'
  | 'LANDING_ROLL'
  | 'TAXI_IN'
  | 'TAXI_WAIT'
  | 'TURNAROUND'
  | 'READY_DEP'
  | 'PUSHBACK'
  | 'TAXI_OUT'
  | 'HOLD_SHORT'
  | 'LINE_UP'
  | 'TAKEOFF_ROLL'
  | 'CLIMB_OUT'
  | 'COMPLETED';

export interface Vec2 {
  x: number;
  y: number;
}

export interface AirlineInfo {
  code: AirlineCode;
  nameZh: string;
  color: string;
  lightBg: string;
  darkBorder: string;
  homeGate: GateId;
}

export interface ModelSpec {
  code: AircraftModel;
  nameZh: string;
  speedMult: number;
  rollDuration: number;
  turnaroundDuration: number;
  scoreBonus: number;
  scale: number;
}

export interface GateState {
  id: GateId;
  airline: AirlineCode;
  color: string;
  label: string;
  pos: Vec2;
  taxiNode: string;
  occupiedBy: string | null;
  reservedBy: string | null;
  /** 整修關閉：不能指派、不會有班機停。 */
  closed?: boolean;
}

export interface Flight {
  id: string;
  callsign: string;
  airline: AirlineCode;
  model: AircraftModel;
  special: SpecialTag;
  phase: FlightPhase;
  isArrival: boolean;

  // World position & visuals
  pos: Vec2;
  heading: number; // radians, 0 = right (East/090)
  altitude: number; // 0 (ground) .. 1 (cruise)
  bankAngle: number; // visual roll tilt
  speedMode: SpeedMode;
  blinkTimer: number;
  moodTimer: number;
  visualMood: 'normal' | 'happy' | 'sweat';

  // Path & routing
  assignedRunway: RunwayId;
  assignedGate: GateId | null;
  waypoints: Vec2[];
  exitEtaSec: number | null; // 預約中：距離經過離場點還有幾秒
  pendingRunway: RunwayId | null; // 盤旋中已核准、等經過離場點才離場進場的跑道
  taxiPath: string[];
  /** 玩家改過的滑行路線（班機還沒落地時暫存；落地後交給 taxiPath）。null＝走預設最短路線。 */
  gateRoute: string[] | null;
  /** 地面連續被擋住不動的秒數（迎面對頭卡住時用來讓路機掉頭）。 */
  holdSec: number;
  /** 玩家下了「待機」：地面滑行班機原地停住（不算互等，不參與死鎖處理），直到解除或超時自動解除。 */
  standby?: boolean;
  /** 已待機的秒數（超過上限自動解除，避免玩家忘記而堵住滑行道）。 */
  standbySec?: number;
  taxiTargetNode: string | null;
  currentTaxiNode: string | null;
  holdingAngle: number; // parameter along holding racetrack [0..1]
  radarTimer: number; // seconds left before entering main canvas
  radarAngle: number; // polar angle on Sector Radar

  // Timers & state
  phaseTimer: number;
  phaseDuration: number;
  waitTimer: number;
  reactionPaid?: { land?: boolean; takeoff?: boolean }; // 每種關鍵指令只算一次反應加成
  turnaroundTotal: number;
  isColorMatched: boolean;
  isHoldingGround: boolean;
  /** 這一格把地面前進距離壓得最小的班機 id（死鎖偵測用；沒人擋＝未設或 null）。 */
  groundBlockerId?: string | null;
  statusText: string;
  hasRequestedAlert: boolean;
  /** 順風起飛：滾行進度（0~1）到這裡就中止起飛；沒有值＝這次起飛正常。 */
  takeoffAbortAt?: number;
  /** 中止起飛的煞車過程（TAKEOFF_ROLL 階段內的子狀態）。 */
  abortRoll?: { from: Vec2; dir: Vec2; v: number; s: number; exit: string; exitS: number };
  /** 中止起飛後正在讓出跑道（離開跑道中心線前，跑道仍視為佔用）。 */
  vacatingRunway?: boolean;
  /** 順風降落：落地滾行時間被拉長的倍數。 */
  rollStretch?: number;
  /** 目前對地速度（px/s）：各階段用它做加減速，銜接時直接繼承。 */
  holdOff?: Vec2;
  gspeed?: number;
  /** 滾行（落地／起飛）起點與已走距離。 */
  rollFrom?: Vec2;
  rollS?: number;
  /** 落地滾行：觸地速度與出口速度（px/s）。 */
  rollV0?: number;
  rollVE?: number;
}

export interface FloatingPopup {
  id: number;
  pos: Vec2;
  text: string;
  color: string;
  age: number;
  duration: number;
}

export interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  duration: number;
  color: string;
}

/** tower=塔台指令、pilot=機師復誦/呼叫、event=發生了什麼（動作開始、著陸等）。 */
export type RadioRole = 'tower' | 'pilot' | 'event';

export interface RadioMessage {
  id: number;
  sender: string;
  /** 中文字幕。 */
  text: string;
  /** 英文語音內容（ICAO 風格），空字串代表不發聲。 */
  spokenText: string;
  tone: 'info' | 'success' | 'warn';
  role: RadioRole;
  /** 發生時的模擬時間（秒）。 */
  time: number;
  /** 同一組「指令→復誦→動作」共用的編號，單獨訊息為 0。 */
  exchangeId: number;
}

/** 尚未到播報時間的無線電訊息（復誦、動作開始）。due 為模擬時間（秒）。 */
export interface QueuedRadio {
  due: number;
  sender: string;
  text: string;
  spokenText: string;
  tone: RadioMessage['tone'];
  role: RadioRole;
  exchangeId: number;
}

/** 已下達、機師還在復誦的指令：復誦結束（due）時才執行 apply，飛機這時才開始動作。 */
export interface PendingCommand {
  due: number;
  flightId: string;
  callsign: string;
  /** 去重鍵：同機同鍵的指令復誦中時，再下一次會被忽略。 */
  key: string;
  exchangeId: number;
  tone: RadioMessage['tone'];
  /** 執行指令；回傳「動作開始」紀錄，情況已變而無法執行則回傳 null。 */
  apply: () => string | null;
}

export interface ThundercloudState {
  active: boolean;
  pos: Vec2;
  radius: number;
  affectedRunway: RunwayId;
  timer: number;
  flashTimer: number;
}

export interface WindState {
  directionDeg: number; // 風「吹來的方向」（羅盤角，可為小數）。90 = 東風，朝東起降的 RWY 09 就是逆風。
  speedKt: number;
  targetDeg: number; // 風向轉變的目標角度；directionDeg 以固定角速度慢慢轉過去
  targetKt: number; // 風速目標，speedKt 以固定速率靠近
  /** 由風向與跑道方向算出的逆風跑道（不再寫死）。轉風時由 updateWind 更新。 */
  recommendedRunway: RunwayId;
  /** 因順風過強而暫停使用的跑道。 */
  lockedRunway: RunwayId | null;
}

export interface GameStats {
  landings: number;
  takeoffs: number;
  goArounds: number;
  colorMatches: number;
  headwindOps: number;
  maxCombo: number;
  quickClearances: number; // 拿到反應加成的次數（只加分，不影響準點評等）
  reactionPts: number;
}

/** 一次壓力增加事件：HUD 依此做畫面回饋，結算回顧依此列出時間線。 */
export interface StressEvent {
  at: number; // 發生時刻（elapsed seconds）
  amount: number; // 增加的壓力百分點（>0）
  source: StressSource;
  callsign?: string; // 造成壓力的班機
  detail?: string; // 補充原因，例如重飛原因「跑道佔用中」
}

export interface DelayedFlight {
  callsign: string;
  source: StressSource;
  at: number; // 第一次誤點的時刻（elapsed seconds）
  detail?: string;
}

export interface ReportState {
  stressLog: StressEvent[];
  stressAdded: Record<StressSource, number>;
  stressRelieved: number;
  peakStress: number;
  peakStressAt: number; // elapsed seconds
  forcedGoAroundReasons: Record<string, number>;
  /** 誤點班機：第一次因等太久／重飛／中止起飛而加壓力的班機（準點率的依據）。 */
  delayedFlights: Record<string, DelayedFlight>;
  /** 到目前為止出現過的班機 id（準點率的分母）。 */
  seenFlights: Record<string, true>;
  tailwindOps: number;
  takeoffAborts: number;
}

export interface GameState {
  stageTimeRemaining: number; // counts down from stage.duration
  elapsedTime: number;
  score: number;
  combo: number;
  stress: number; // 0..100
  isPaused: boolean;
  simSpeed: 0.5 | 1 | 2 | 3;
  isVictory: boolean;
  selectedFlightId: string | null;
  wind: WindState;
  gates: Record<GateId, GateState>;
  flights: Flight[];
  popups: FloatingPopup[];
  smokes: SmokePuff[];
  thundercloud: ThundercloudState;
  radioLog: RadioMessage[];
  radioQueue: QueuedRadio[];
  pendingCommands: PendingCommand[];
  radioAge: number;
  catMood: CatMood;
  catMessage: string;
  catMessageTimer: number;
  stats: GameStats;
  triggeredEvents: Record<string, boolean>;
  report: ReportState;
  /** 可重現的隨機種子狀態（mulberry32）：中止起飛、順風重飛等機率判定專用。 */
  rngState: number;
}

export interface CommandAction {
  slot: 0 | 1 | 2 | 3 | 4;
  label: string;
  subLabel: string;
  variant: 'green' | 'red' | 'blue' | 'slate' | 'gold' | 'disabled';
  enabled: boolean;
  badge?: string;
  /** 因通話中（復誦未完）而鎖住。 */
  radioLocked?: boolean;
  /** 滑鼠停在這個指令上時，在地圖預覽滑行到該機門的路線。 */
  previewGate?: GateId;
  onExecute: () => void;
}
