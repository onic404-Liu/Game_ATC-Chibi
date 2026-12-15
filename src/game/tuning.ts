export type TuningCategory = 'speed' | 'flight' | 'models' | 'ground' | 'messages' | 'balance';

export interface GameTuning {
  // 1. Speed & Tempo
  baseTimeScale: number;
  speedPreset2: number;
  speedPreset3: number;
  waveTempoMult: number;
  arrivalCountMult: number;
  stageDurationSec: number;

  // 2. Airborne Flight & Takeoff/Landing Acceleration
  holdingSpeedPx: number;
  inboundSpeed: number;
  sosHoldingSpeedMult: number;
  approachSpeed: number;
  climbOutSpeed: number;
  goAroundSpeed: number;
  speedCmdFastMult: number;
  speedCmdSlowMult: number;
  airTurnRate: number;
  takeoffRollSpeedMult: number;
  takeoffAccelPower: number;
  takeoffLiftoffAt: number;
  landingRollSpeedMult: number;
  landingDecelPower: number;

  // 3. Aircraft Models (Small DH8B / Medium B737 / Large B777)
  dh8bAirSpeedMult: number;
  dh8bTaxiSpeedMult: number;
  dh8bRollSec: number;
  dh8bTurnaroundSec: number;
  dh8bVisualScale: number;

  b737AirSpeedMult: number;
  b737TaxiSpeedMult: number;
  b737RollSec: number;
  b737TurnaroundSec: number;
  b737VisualScale: number;

  b777AirSpeedMult: number;
  b777TaxiSpeedMult: number;
  b777RollSec: number;
  b777TurnaroundSec: number;
  b777VisualScale: number;

  // 4. Ground Taxi & Operations
  taxiSpeed: number;
  groundTurnRate: number;
  pushbackSec: number;
  groundYieldDistPx: number;
  colorMatchTurnaroundMult: number;

  // 5. Messages & Prompts Persistence
  catMessageDurationMult: number;
  popupDurationSec: number;
  popupRiseSpeed: number;
  radioHoldSec: number;
  planeMoodSec: number;
  radioSpeechRate: number;
  radioCooldownSec: number;
  messagesUseRealTime: boolean;

  // 6. Safety, Stress, Scoring & Controls
  airSeparationPx: number;
  holdingGapPx: number;
  approachGapPx: number;
  finalCheckDistPx: number;
  thunderRadiusPx: number;
  thunderDurationSec: number;
  holdingPatienceSec: number;
  sosPatienceSec: number;
  groundPatienceSec: number;
  taxiAssignPatienceSec: number;
  waitStressRateMult: number;
  voluntaryGoAroundStress: number;
  forcedGoAroundStress: number;
  headwindStressRelief: number;
  colorMatchStressRelief: number;
  sosStressRelief: number;
  colorMatchBonusPts: number;
  headwindLandingBonusPts: number;
  headwindTakeoffBonusPts: number;
  comboStepBonus: number;
  reactionBonusMaxPts: number;
  reactionWindowFrac: number;
  maxCombo: number;
  vipScoreMult: number;
  clickHitRadiusPx: number;
  islandZoomScale: number;

  // 風與順風後果
  windTurnDegPerSec: number;
  windChangeKtPerSec: number;
  tailwindLockKt: number;
  tailwindAbortStartKt: number;
  tailwindAbortPerKt: number;
  tailwindAbortMaxChance: number;
  takeoffAbortStopSec: number;
  takeoffAbortStress: number;
  tailwindLandingRollPerKt: number;
  tailwindGoAroundStartKt: number;
  tailwindGoAroundPerKt: number;
}

export const DEFAULT_TUNING: Readonly<GameTuning> = {
  // 1. Speed & Tempo
  baseTimeScale: 0.35,
  speedPreset2: 2.0,
  speedPreset3: 3.0,
  waveTempoMult: 1.0,
  arrivalCountMult: 1.0,
  stageDurationSec: 210,

  // 2. Airborne Flight & Takeoff/Landing Acceleration
  holdingSpeedPx: 38,
  inboundSpeed: 82,
  sosHoldingSpeedMult: 1.3,
  approachSpeed: 30,
  climbOutSpeed: 50,
  goAroundSpeed: 40,
  speedCmdFastMult: 1.5,
  speedCmdSlowMult: 0.54,
  airTurnRate: 3.9,
  takeoffRollSpeedMult: 0.65,
  takeoffAccelPower: 2.7,
  takeoffLiftoffAt: 0.4,
  landingRollSpeedMult: 0.55,
  landingDecelPower: 2.4,

  // 3. Aircraft Models (Small / Medium / Large)
  dh8bAirSpeedMult: 0.78,
  dh8bTaxiSpeedMult: 1.0,
  dh8bRollSec: 2.3,
  dh8bTurnaroundSec: 10,
  dh8bVisualScale: 0.88,

  b737AirSpeedMult: 1.0,
  b737TaxiSpeedMult: 1.0,
  b737RollSec: 2.9,
  b737TurnaroundSec: 12,
  b737VisualScale: 1.0,

  b777AirSpeedMult: 1.24,
  b777TaxiSpeedMult: 1.0,
  b777RollSec: 3.6,
  b777TurnaroundSec: 14,
  b777VisualScale: 1.18,

  // 4. Ground Taxi & Operations
  taxiSpeed: 26,
  groundTurnRate: 6,
  pushbackSec: 3,
  groundYieldDistPx: 48,
  colorMatchTurnaroundMult: 0.85,

  // 5. Messages & Prompts Persistence
  catMessageDurationMult: 1.0,
  popupDurationSec: 1.8,
  popupRiseSpeed: 26,
  radioHoldSec: 8.0,
  planeMoodSec: 3.5,
  radioSpeechRate: 1.12,
  radioCooldownSec: 2.4,
  messagesUseRealTime: false,

  // 6. Safety, Stress, Scoring & Controls
  airSeparationPx: 52,
  holdingGapPx: 56,
  approachGapPx: 70,
  finalCheckDistPx: 82,
  thunderRadiusPx: 95,
  thunderDurationSec: 21,
  holdingPatienceSec: 30,
  sosPatienceSec: 18,
  groundPatienceSec: 29,
  taxiAssignPatienceSec: 15,
  waitStressRateMult: 1.0,
  voluntaryGoAroundStress: 8,
  forcedGoAroundStress: 20,
  headwindStressRelief: 3,
  colorMatchStressRelief: 5,
  sosStressRelief: 12,
  colorMatchBonusPts: 120,
  headwindLandingBonusPts: 50,
  headwindTakeoffBonusPts: 60,
  comboStepBonus: 0.15,
  reactionBonusMaxPts: 40,
  reactionWindowFrac: 0.4,
  maxCombo: 8,
  vipScoreMult: 2.0,
  clickHitRadiusPx: 42,
  islandZoomScale: 1.24,

  windTurnDegPerSec: 12,
  windChangeKtPerSec: 2,
  tailwindLockKt: 15,
  tailwindAbortStartKt: 3,
  tailwindAbortPerKt: 0.05,
  tailwindAbortMaxChance: 0.8,
  takeoffAbortStopSec: 2.4,
  takeoffAbortStress: 8,
  tailwindLandingRollPerKt: 0.1,
  tailwindGoAroundStartKt: 10,
  tailwindGoAroundPerKt: 0.15,
};

export const TUNING_CATEGORIES: ReadonlyArray<{ id: TuningCategory; label: string }> = [
  { id: 'speed', label: '⚡ 速度節奏' },
  { id: 'flight', label: '✈️ 飛行起降' },
  { id: 'models', label: '🛩️ 大中小機' },
  { id: 'ground', label: '🛞 地面滑行' },
  { id: 'messages', label: '💬 訊息維持' },
  { id: 'balance', label: '⚖️ 壓力計分' },
];

type NumericTuningKeys = {
  [K in keyof GameTuning]: GameTuning[K] extends number ? K : never;
}[keyof GameTuning];

type BooleanTuningKeys = {
  [K in keyof GameTuning]: GameTuning[K] extends boolean ? K : never;
}[keyof GameTuning];

export interface NumericFieldMeta<K extends keyof GameTuning = NumericTuningKeys> {
  kind: 'number';
  key: K;
  category: TuningCategory;
  label: string;
  section?: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

export interface BooleanFieldMeta<K extends keyof GameTuning = BooleanTuningKeys> {
  kind: 'boolean';
  key: K;
  category: TuningCategory;
  label: string;
  section?: string;
}

export type TuningFieldMeta<K extends keyof GameTuning = keyof GameTuning> =
  | NumericFieldMeta<Extract<K, NumericTuningKeys>>
  | BooleanFieldMeta<Extract<K, BooleanTuningKeys>>;

export const TUNING_FIELDS: ReadonlyArray<TuningFieldMeta> = [
  // 1. speed
  { kind: 'number', key: 'baseTimeScale', category: 'speed', label: '全局基礎遊戲速度', section: '遊戲節奏與關卡時間', min: 0.2, max: 3.0, step: 0.05, unit: 'x' },
  { kind: 'number', key: 'speedPreset2', category: 'speed', label: '倍速鈕第 2 段倍率 (原 2x)', min: 1.1, max: 4.0, step: 0.1, unit: 'x' },
  { kind: 'number', key: 'speedPreset3', category: 'speed', label: '倍速鈕第 3 段倍率 (原 3x)', min: 1.5, max: 6.0, step: 0.1, unit: 'x' },
  { kind: 'number', key: 'waveTempoMult', category: 'speed', label: '班機與氣象事件登場節奏', min: 0.4, max: 2.5, step: 0.05, unit: 'x' },
  { kind: 'number', key: 'arrivalCountMult', category: 'speed', label: '到場班機數量倍率（1=關卡原設定）', min: 0.3, max: 2.5, step: 0.1, unit: 'x' },
  { kind: 'number', key: 'stageDurationSec', category: 'speed', label: '關卡總時長', min: 60, max: 600, step: 10, unit: '秒' },

  // 2. flight
  { kind: 'number', key: 'holdingSpeedPx', category: 'flight', label: '空中盤旋速度', section: '空中飛行速度', min: 15, max: 120, step: 1, unit: 'px/秒' },
  { kind: 'number', key: 'inboundSpeed', category: 'flight', label: '新班機飛入速度', min: 15, max: 120, step: 1, unit: 'px/秒' },
  { kind: 'number', key: 'sosHoldingSpeedMult', category: 'flight', label: 'SOS 已預約離場時的盤旋加速倍率（優先離場）', min: 1.0, max: 2.0, step: 0.05, unit: 'x' },
  { kind: 'number', key: 'approachSpeed', category: 'flight', label: '進場與五邊基礎航速', min: 10, max: 240, step: 5, unit: 'px/s' },
  { kind: 'number', key: 'climbOutSpeed', category: 'flight', label: '起飛爬升離場航速', min: 15, max: 320, step: 5, unit: 'px/s' },
  { kind: 'number', key: 'goAroundSpeed', category: 'flight', label: '重飛拉起航速', min: 15, max: 260, step: 5, unit: 'px/s' },
  { kind: 'number', key: 'speedCmdFastMult', category: 'flight', label: '指令「加速」航速倍率', min: 1.05, max: 2.2, step: 0.03, unit: 'x' },
  { kind: 'number', key: 'speedCmdSlowMult', category: 'flight', label: '指令「減速」航速倍率', min: 0.3, max: 0.95, step: 0.03, unit: 'x' },
  { kind: 'number', key: 'airTurnRate', category: 'flight', label: '空中轉彎靈敏度', min: 1.5, max: 14.0, step: 0.2, unit: 'rad/s' },
  { kind: 'number', key: 'takeoffRollSpeedMult', category: 'flight', label: '起飛滾行推進速度倍率', section: '起飛加速度與著陸減速', min: 0.3, max: 3.0, step: 0.05, unit: 'x' },
  { kind: 'number', key: 'takeoffAccelPower', category: 'flight', label: '起飛加速度曲線 (1=等速, >2=強加速)', min: 1.0, max: 3.8, step: 0.1, unit: '指數' },
  { kind: 'number', key: 'takeoffLiftoffAt', category: 'flight', label: '起飛拉起離地位置比例', min: 0.4, max: 0.95, step: 0.02, unit: '比例' },
  { kind: 'number', key: 'landingRollSpeedMult', category: 'flight', label: '著陸滑跑脫離速度倍率', min: 0.3, max: 3.0, step: 0.05, unit: 'x' },
  { kind: 'number', key: 'landingDecelPower', category: 'flight', label: '著陸煞車減速曲線', min: 1.0, max: 3.8, step: 0.1, unit: '指數' },

  // 3. models
  { kind: 'number', key: 'dh8bAirSpeedMult', category: 'models', label: '小型機 (DH8B) 飛行速度倍率', section: '小型螺旋槳機 (DH8B)', min: 0.35, max: 1.8, step: 0.02, unit: 'x' },
  { kind: 'number', key: 'dh8bTaxiSpeedMult', category: 'models', label: '小型機 (DH8B) 地面滑行倍率', min: 0.4, max: 2.0, step: 0.05, unit: 'x' },
  { kind: 'number', key: 'dh8bRollSec', category: 'models', label: '小型機 (DH8B) 起降滾行秒數', min: 0.8, max: 8.0, step: 0.1, unit: '秒' },
  { kind: 'number', key: 'dh8bTurnaroundSec', category: 'models', label: '小型機 (DH8B) 地勤整備秒數', min: 2, max: 40, step: 1, unit: '秒' },
  { kind: 'number', key: 'dh8bVisualScale', category: 'models', label: '小型機 (DH8B) 畫面尺寸比例', min: 0.5, max: 1.6, step: 0.02, unit: 'x' },

  { kind: 'number', key: 'b737AirSpeedMult', category: 'models', label: '中型機 (B737) 飛行速度倍率', section: '中型噴射客機 (B737)', min: 0.4, max: 2.0, step: 0.02, unit: 'x' },
  { kind: 'number', key: 'b737TaxiSpeedMult', category: 'models', label: '中型機 (B737) 地面滑行倍率', min: 0.4, max: 2.0, step: 0.05, unit: 'x' },
  { kind: 'number', key: 'b737RollSec', category: 'models', label: '中型機 (B737) 起降滾行秒數', min: 0.8, max: 8.0, step: 0.1, unit: '秒' },
  { kind: 'number', key: 'b737TurnaroundSec', category: 'models', label: '中型機 (B737) 地勤整備秒數', min: 2, max: 40, step: 1, unit: '秒' },
  { kind: 'number', key: 'b737VisualScale', category: 'models', label: '中型機 (B737) 畫面尺寸比例', min: 0.5, max: 1.6, step: 0.02, unit: 'x' },

  { kind: 'number', key: 'b777AirSpeedMult', category: 'models', label: '大型機 (B777) 飛行速度倍率', section: '大型廣體客機 (B777)', min: 0.4, max: 2.2, step: 0.02, unit: 'x' },
  { kind: 'number', key: 'b777TaxiSpeedMult', category: 'models', label: '大型機 (B777) 地面滑行倍率', min: 0.4, max: 2.0, step: 0.05, unit: 'x' },
  { kind: 'number', key: 'b777RollSec', category: 'models', label: '大型機 (B777) 起降滾行秒數', min: 0.8, max: 8.0, step: 0.1, unit: '秒' },
  { kind: 'number', key: 'b777TurnaroundSec', category: 'models', label: '大型機 (B777) 地勤整備秒數', min: 2, max: 40, step: 1, unit: '秒' },
  { kind: 'number', key: 'b777VisualScale', category: 'models', label: '大型機 (B777) 畫面尺寸比例', min: 0.5, max: 1.8, step: 0.02, unit: 'x' },

  // 4. ground
  { kind: 'number', key: 'taxiSpeed', category: 'ground', label: '地面滑行基礎速度', section: '滑行道與停機門控制', min: 20, max: 180, step: 2, unit: 'px/s' },
  { kind: 'number', key: 'groundTurnRate', category: 'ground', label: '地面滑行轉彎速度', min: 3, max: 25, step: 1, unit: 'rad/s' },
  { kind: 'number', key: 'pushbackSec', category: 'ground', label: '停機門後推秒數', min: 0.3, max: 5.0, step: 0.1, unit: '秒' },
  { kind: 'number', key: 'groundYieldDistPx', category: 'ground', label: '滑行道自動禮讓間距', min: 20, max: 100, step: 2, unit: 'px' },
  { kind: 'number', key: 'colorMatchTurnaroundMult', category: 'ground', label: '同色機門快速整備倍率', min: 0.15, max: 1.0, step: 0.05, unit: 'x' },

  // 5. messages
  { kind: 'number', key: 'catMessageDurationMult', category: 'messages', label: '貓咪教官對話與表情維持倍率', section: '訊息停留時間與播報節奏', min: 0.25, max: 3.5, step: 0.05, unit: 'x' },
  { kind: 'number', key: 'popupDurationSec', category: 'messages', label: '畫面浮動得分／警告維持秒數', min: 0.4, max: 6.0, step: 0.1, unit: '秒' },
  { kind: 'number', key: 'popupRiseSpeed', category: 'messages', label: '畫面浮動文字上飄速度', min: 0, max: 80, step: 2, unit: 'px/s' },
  { kind: 'number', key: 'radioHoldSec', category: 'messages', label: 'RADIO LIVE 高亮維持秒數', min: 1.5, max: 30.0, step: 0.5, unit: '秒' },
  { kind: 'number', key: 'planeMoodSec', category: 'messages', label: '飛機頭頂星星／冷汗維持秒數', min: 0.8, max: 10.0, step: 0.2, unit: '秒' },
  { kind: 'number', key: 'radioSpeechRate', category: 'messages', label: '英語無線電語音語速', min: 0.65, max: 1.8, step: 0.03, unit: 'x' },
  { kind: 'number', key: 'radioCooldownSec', category: 'messages', label: '英語語音播報最短間隔', min: 0.3, max: 10.0, step: 0.1, unit: '秒' },
  { kind: 'boolean', key: 'messagesUseRealTime', category: 'messages', label: '倍速快轉時訊息維持原速秒數' },


  // 6. balance
  { kind: 'number', key: 'airSeparationPx', category: 'balance', label: '空中進場防撞安全間距', section: '防撞與氣象安全判定', min: 16, max: 120, step: 2, unit: 'px' },
  { kind: 'number', key: 'holdingGapPx', category: 'balance', label: '盤旋最小前後間距（後機不得超車）', min: 30, max: 120, step: 2, unit: 'px' },
  { kind: 'number', key: 'approachGapPx', category: 'balance', label: '進場最小前後間距（同跑道，沿航線量）', min: 30, max: 160, step: 2, unit: 'px' },
  { kind: 'number', key: 'finalCheckDistPx', category: 'balance', label: '五邊落地前淨空檢查距離', min: 30, max: 160, step: 2, unit: 'px' },
  { kind: 'number', key: 'thunderRadiusPx', category: 'balance', label: '雷雨雲警戒範圍半徑', min: 30, max: 170, step: 5, unit: 'px' },
  { kind: 'number', key: 'thunderDurationSec', category: 'balance', label: '雷雨雲持續秒數', min: 5, max: 60, step: 1, unit: '秒' },

  { kind: 'number', key: 'holdingPatienceSec', category: 'balance', label: '一般班機盤旋耐心秒數', section: '等待耐心與塔台壓力', min: 6, max: 90, step: 1, unit: '秒' },
  { kind: 'number', key: 'sosPatienceSec', category: 'balance', label: 'SOS 緊急班機盤旋耐心秒數', min: 4, max: 60, step: 1, unit: '秒' },
  { kind: 'number', key: 'groundPatienceSec', category: 'balance', label: '地面待命後推／起飛耐心秒數', min: 6, max: 90, step: 1, unit: '秒' },
  { kind: 'number', key: 'taxiAssignPatienceSec', category: 'balance', label: '落地後等待指定機門耐心秒數', min: 4, max: 60, step: 1, unit: '秒' },
  { kind: 'number', key: 'waitStressRateMult', category: 'balance', label: '超時等待壓力累積倍率', min: 0.0, max: 3.0, step: 0.1, unit: 'x' },
  { kind: 'number', key: 'voluntaryGoAroundStress', category: 'balance', label: '主動指令重飛增加壓力', min: 0, max: 35, step: 1, unit: '%' },
  { kind: 'number', key: 'forcedGoAroundStress', category: 'balance', label: '自動強制重飛增加壓力', min: 0, max: 50, step: 1, unit: '%' },
  { kind: 'number', key: 'headwindStressRelief', category: 'balance', label: '逆風起降減壓幅度', min: 0, max: 15, step: 1, unit: '%' },
  { kind: 'number', key: 'colorMatchStressRelief', category: 'balance', label: '同色機門停靠減壓幅度', min: 0, max: 20, step: 1, unit: '%' },
  { kind: 'number', key: 'sosStressRelief', category: 'balance', label: 'SOS 安全降落減壓幅度', min: 0, max: 40, step: 1, unit: '%' },

  { kind: 'number', key: 'windTurnDegPerSec', category: 'balance', label: '風向轉動速度', section: '風向與順風後果', min: 2, max: 60, step: 1, unit: '度/秒' },
  { kind: 'number', key: 'windChangeKtPerSec', category: 'balance', label: '風速變化速度', min: 0.5, max: 10, step: 0.5, unit: '節/秒' },
  { kind: 'number', key: 'tailwindLockKt', category: 'balance', label: '順風超過此值：該跑道暫停使用', min: 6, max: 40, step: 1, unit: '節' },
  { kind: 'number', key: 'tailwindAbortStartKt', category: 'balance', label: '順風超過此值才可能中止起飛', min: 0, max: 15, step: 1, unit: '節' },
  { kind: 'number', key: 'tailwindAbortPerKt', category: 'balance', label: '中止起飛機率：每多 1 節順風', min: 0, max: 0.2, step: 0.01, unit: '機率' },
  { kind: 'number', key: 'tailwindAbortMaxChance', category: 'balance', label: '中止起飛機率上限', min: 0, max: 1, step: 0.05, unit: '機率' },
  { kind: 'number', key: 'takeoffAbortStopSec', category: 'balance', label: '中止起飛煞停所需時間', min: 0.5, max: 8, step: 0.1, unit: '秒' },
  { kind: 'number', key: 'takeoffAbortStress', category: 'balance', label: '中止起飛增加壓力', min: 0, max: 30, step: 1, unit: '%' },
  { kind: 'number', key: 'tailwindLandingRollPerKt', category: 'balance', label: '順風降落滾行時間：每節加長', min: 0, max: 0.3, step: 0.01, unit: '倍率' },
  { kind: 'number', key: 'tailwindGoAroundStartKt', category: 'balance', label: '順風超過此值落地才可能被迫重飛', min: 0, max: 30, step: 1, unit: '節' },
  { kind: 'number', key: 'tailwindGoAroundPerKt', category: 'balance', label: '順風重飛機率：每多 1 節', min: 0, max: 0.5, step: 0.01, unit: '機率' },

  { kind: 'number', key: 'colorMatchBonusPts', category: 'balance', label: '同色機門獎勵分數', section: '計分倍率與操控鏡頭', min: 0, max: 500, step: 10, unit: '分' },
  { kind: 'number', key: 'headwindLandingBonusPts', category: 'balance', label: '逆風降落額外加分', min: 0, max: 300, step: 10, unit: '分' },
  { kind: 'number', key: 'headwindTakeoffBonusPts', category: 'balance', label: '逆風起飛額外加分', min: 0, max: 300, step: 10, unit: '分' },
  { kind: 'number', key: 'reactionBonusMaxPts', category: 'balance', label: '關鍵指令反應加成（最高分）', min: 0, max: 200, step: 5, unit: '分' },
  { kind: 'number', key: 'reactionWindowFrac', category: 'balance', label: '反應加成時限（占耐心秒數比例）', min: 0.1, max: 1, step: 0.05, unit: '倍' },
  { kind: 'number', key: 'comboStepBonus', category: 'balance', label: '每層 Combo 分數加成', min: 0.0, max: 0.5, step: 0.01, unit: '倍率' },
  { kind: 'number', key: 'maxCombo', category: 'balance', label: 'Combo 倍率上限', min: 1, max: 20, step: 1, unit: 'x' },
  { kind: 'number', key: 'vipScoreMult', category: 'balance', label: 'VIP 專機得分倍率', min: 1.0, max: 5.0, step: 0.5, unit: 'x' },
  { kind: 'number', key: 'clickHitRadiusPx', category: 'balance', label: '點選飛機感應半徑', min: 20, max: 85, step: 2, unit: 'px' },
  { kind: 'number', key: 'islandZoomScale', category: 'balance', label: '海島近景縮放倍率', min: 1.05, max: 1.8, step: 0.02, unit: 'x' },
];

export const FIELD_BY_KEY: Record<keyof GameTuning, TuningFieldMeta> = Object.fromEntries(
  TUNING_FIELDS.map((f) => [f.key, f])
) as Record<keyof GameTuning, TuningFieldMeta>;

const STORAGE_KEY = 'atc_chibi_tuning_v1';

export function getStepDecimals(step: number): number {
  const str = String(step);
  const dotIdx = str.indexOf('.');
  return dotIdx === -1 ? 0 : str.length - dotIdx - 1;
}

export function normalizeTuningValue<K extends keyof GameTuning>(
  key: K,
  raw: unknown
): GameTuning[K] {
  const meta = FIELD_BY_KEY[key];
  if (meta.kind === 'boolean') {
    return (typeof raw === 'boolean' ? raw : DEFAULT_TUNING[key]) as GameTuning[K];
  }
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    return DEFAULT_TUNING[key];
  }
  const clamped = Math.max(meta.min, Math.min(meta.max, num));
  const decimals = getStepDecimals(meta.step);
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(clamped * factor) / factor;
  return rounded as GameTuning[K];
}

export function formatFieldValue(meta: TuningFieldMeta, val: GameTuning[keyof GameTuning]): string {
  if (meta.kind === 'boolean') {
    return val ? '開啟' : '關閉';
  }
  const decimals = getStepDecimals(meta.step);
  const num = Number(val);
  return decimals > 0 ? num.toFixed(decimals) : String(Math.round(num));
}

export function isTuningFieldModified(tuning: GameTuning, key: keyof GameTuning): boolean {
  const cur = tuning[key];
  const def = DEFAULT_TUNING[key];
  if (typeof cur === 'boolean' || typeof def === 'boolean') {
    return cur !== def;
  }
  return Math.abs(cur - def) > 1e-5;
}

export function getModifiedKeys(tuning: GameTuning): Array<keyof GameTuning> {
  return TUNING_FIELDS.filter((f) => isTuningFieldModified(tuning, f.key)).map((f) => f.key);
}

export function loadTuning(): GameTuning {
  const out: GameTuning = { ...DEFAULT_TUNING };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return out;
    for (const meta of TUNING_FIELDS) {
      if (meta.key in parsed) {
        (out as unknown as Record<string, unknown>)[meta.key] = normalizeTuningValue(meta.key, parsed[meta.key]);
      }
    }
  } catch {
    // Ignore invalid storage entries or restricted environments
  }
  return out;
}

export function saveTuning(tuning: GameTuning): void {
  try {
    // 只存和預設值不同的項目：之後預設值調整時，沒動過的項目會跟著新預設
    const changed: Record<string, GameTuning[keyof GameTuning]> = {};
    for (const f of TUNING_FIELDS) if (isTuningFieldModified(tuning, f.key)) changed[f.key] = tuning[f.key];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(changed));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function formatTuningExport(tuning: GameTuning): string {
  const changedFields = TUNING_FIELDS.filter((f) => isTuningFieldModified(tuning, f.key));
  const changedObj: Record<string, GameTuning[keyof GameTuning]> = {};
  for (const f of changedFields) {
    changedObj[f.key] = tuning[f.key];
  }

  const lines: string[] = [];
  lines.push('### ATC-Chibi 遊戲參數調校參考');
  lines.push(`已調整項目：${changedFields.length} 項`);
  lines.push('');

  if (changedFields.length === 0) {
    lines.push('（目前皆為預設值）');
  } else {
    for (const f of changedFields) {
      const defStr = formatFieldValue(f, DEFAULT_TUNING[f.key]);
      const curStr = formatFieldValue(f, tuning[f.key]);
      const unitStr = f.kind === 'number' && f.unit ? ` ${f.unit}` : '';
      lines.push(`- **${f.label}** (\`${f.key}\`): 預設 \`${defStr}\` → **\`${curStr}\`**${unitStr}`);
    }
  }

  lines.push('');
  lines.push('```json');
  lines.push(
    JSON.stringify(
      {
        changed: changedObj,
        all: tuning,
      },
      null,
      2
    )
  );
  lines.push('```');

  return lines.join('\n');
}
