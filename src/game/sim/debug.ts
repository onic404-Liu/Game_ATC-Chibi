// 調校面板用的除錯／測試功能。
import { GROUND_NODES, islandToWorld, sampleHoldingRacetrack } from '../map';
import { AircraftModel, Flight, SpecialTag } from '../types';
import { SimContext } from './types';
import { nextNumId } from './ids';
import { getModelLiveSpec } from './modelSpec';
import { pushRadio, emitSound } from './radio';
import { addPopup, setCat } from './effects';
import { findFreeHoldingAngle } from './separation';

export function debugSpawnHolding(ctx: SimContext, model: AircraftModel, special: SpecialTag = 'NONE'): void {
  const airlines: Array<'CRN' | 'BLU' | 'GRN' | 'RBW'> = ['CRN', 'BLU', 'GRN', 'RBW'];
  const numId = nextNumId();
  const airline = airlines[numId % airlines.length];
  const holdingFlights = ctx.state.flights.filter((f) => f.phase === 'HOLDING');
  let bestAngle = (numId * 0.27) % 1;
  let bestSpacing = -1;
  for (let i = 0; i < 12; i++) {
    const candidate = (i / 12 + 0.05) % 1;
    let minDiff = 1;
    for (const hf of holdingFlights) {
      const diff = Math.abs(candidate - hf.holdingAngle);
      minDiff = Math.min(minDiff, diff, 1 - diff);
    }
    if (minDiff > bestSpacing) {
      bestSpacing = minDiff;
      bestAngle = candidate;
    }
  }
  const slot = findFreeHoldingAngle(ctx, { id: '' } as Flight, bestAngle);
  if (slot === null) return; // 盤旋圈已滿
  bestAngle = slot;
  const sample = sampleHoldingRacetrack(bestAngle);
  const callsign = `${airline}${700 + (numId % 290)}`;
  const spec = getModelLiveSpec(ctx.tuning, model);
  const flight: Flight = {
    id: `dbg_${numId}`,
    callsign,
    airline,
    model,
    special,
    phase: 'HOLDING',
    isArrival: true,
    pos: { ...sample.pos },
    heading: sample.heading,
    altitude: 1,
    bankAngle: 0,
    speedMode: 'NORMAL',
    blinkTimer: 1.5,
    moodTimer: 0,
    visualMood: 'normal',
    assignedRunway: ctx.state.wind.recommendedRunway,
    assignedGate: null,
    waypoints: [],
    pendingRunway: null,
    exitEtaSec: null,
    taxiPath: [],
    gateRoute: null,
    holdSec: 0,
    taxiTargetNode: null,
    currentTaxiNode: null,
    holdingAngle: bestAngle,
    radarTimer: 0,
    radarAngle: bestAngle * Math.PI * 2,
    phaseTimer: 0,
    phaseDuration: 0,
    waitTimer: 0,
    turnaroundTotal: spec.turnaroundSec,
    isColorMatched: true,
    isHoldingGround: false,
    statusText: '空中盤旋 請求進場',
    hasRequestedAlert: true,
  };
  ctx.state.flights.push(flight);
  ctx.state.selectedFlightId = flight.id;
  emitSound(ctx, 'newFlight');
  pushRadio(ctx, 
    'TEST',
    `[TEST] 已加入 ${model} 測試機 ${callsign} 至盤旋區，可立即觀察速度與尺寸！`,
    '',
    'info'
  );
}

export function debugSpawnTakeoffReady(ctx: SimContext, model: AircraftModel = 'B737'): void {
  const rec = ctx.state.wind.recommendedRunway;
  const holdNodeId = rec === '09' ? 'HOLD_09' : 'HOLD_27';
  const existing = ctx.state.flights.find(
    (f) => f.phase === 'HOLD_SHORT' && f.assignedRunway === rec
  );
  if (existing) {
    ctx.state.selectedFlightId = existing.id;
    emitSound(ctx, 'click');
    pushRadio(ctx, 
      'TEST',
      `[TEST] 已選取跑道頭待命機 ${existing.callsign}，直接按 1 即可測試起飛加速度！`,
      '',
      'info'
    );
    return;
  }

  // 跑道頭被滑行中的飛機佔著時不疊上去
  const holdPos = GROUND_NODES[holdNodeId].pos;
  if (ctx.state.flights.some((f) => Math.hypot(f.pos.x - holdPos.x, f.pos.y - holdPos.y) < 30 && f.phase !== 'COMPLETED' && !f.isArrival)) return;

  const airlines: Array<'CRN' | 'BLU' | 'GRN' | 'RBW'> = ['CRN', 'BLU', 'GRN', 'RBW'];
  const numId = nextNumId();
  const airline = airlines[numId % airlines.length];
  const callsign = `${airline}${810 + (numId % 180)}`;
  const spec = getModelLiveSpec(ctx.tuning, model);
  const flight: Flight = {
    id: `dbg_to_${numId}`,
    callsign,
    airline,
    model,
    special: 'NONE',
    phase: 'HOLD_SHORT',
    isArrival: false,
    pos: { ...GROUND_NODES[holdNodeId].pos },
    heading: -Math.PI / 2,
    altitude: 0,
    bankAngle: 0,
    speedMode: 'NORMAL',
    blinkTimer: 1.8,
    moodTimer: 0,
    visualMood: 'normal',
    assignedRunway: rec,
    assignedGate: null,
    waypoints: [],
    pendingRunway: null,
    exitEtaSec: null,
    taxiPath: [],
    gateRoute: null,
    holdSec: 0,
    taxiTargetNode: null,
    currentTaxiNode: holdNodeId,
    holdingAngle: 0,
    radarTimer: 0,
    radarAngle: 0,
    phaseTimer: 0,
    phaseDuration: 0,
    waitTimer: 0,
    turnaroundTotal: spec.turnaroundSec,
    isColorMatched: false,
    isHoldingGround: false,
    statusText: `RWY ${rec} 跑道頭待命`,
    hasRequestedAlert: true,
  };
  ctx.state.flights.push(flight);
  ctx.state.selectedFlightId = flight.id;
  emitSound(ctx, 'newFlight');
  pushRadio(ctx, 
    'TEST',
    `[TEST] ${callsign} 已就位於 RWY ${rec} 跑道頭，按 1（核准起飛）可立即測試起飛加速度！`,
    '',
    'success'
  );
}

export function debugTriggerMessageTest(ctx: SimContext): void {
  const center = islandToWorld(0.5, 0.35);
  addPopup(ctx, center, '★ 訊息維持速度測試 +240!', '#ffe04d');
  setCat(ctx, 'happy', '測試訊息維持時間！調整滑桿可立即觀察對話、浮動字卡與無線電停留秒數喔！', 5);
  pushRadio(ctx, 
    'TEST',
    '[TEST] 無線電訊息維持測試中！調整「RADIO LIVE 高亮維持秒數」可觀察變淡時機。',
    'Test radio message duration.',
    'success'
  );
  emitSound(ctx, 'colorMatch');
}

export function debugToggleThundercloud(ctx: SimContext): void {
  const next = !ctx.state.thundercloud.active;
  ctx.state.thundercloud.active = next;
  if (next) {
    ctx.state.thundercloud.timer = ctx.tuning.thunderDurationSec;
    ctx.state.thundercloud.radius = ctx.tuning.thunderRadiusPx;
    setCat(ctx, 'alert', '⚡ 測試雷雨雲已開啟！可即時調整雷雨半徑與持續秒數。', 5);
    emitSound(ctx, 'goAround');
  } else {
    setCat(ctx, 'happy', '☀️ 測試雷雨雲已關閉！', 3);
    emitSound(ctx, 'click');
  }
}

/**
 * 新手引導的練習盤面：空中盤旋一架 BLU205 等進場、RWY 09 等待線一架 RBW301 等起飛。
 * 正式開局不會有這兩架（開場空域淨空、跑道上沒有人），所以只給引導和測試腳本用。
 */
export function setupPracticeScenario(ctx: SimContext): void {
  const before = new Set(ctx.state.flights.map((f) => f.id));
  debugSpawnHolding(ctx, 'B737');
  const arr = ctx.state.flights.find((f) => !before.has(f.id) && f.phase === 'HOLDING');
  if (arr) {
    arr.id = 'init_blu205';
    arr.callsign = 'BLU205';
    arr.airline = 'BLU';
    arr.assignedRunway = '09';
    ctx.state.selectedFlightId = arr.id;
  }
  const had = new Set(ctx.state.flights.map((f) => f.id));
  const wind = ctx.state.wind.recommendedRunway;
  ctx.state.wind.recommendedRunway = '09';
  debugSpawnTakeoffReady(ctx, 'B737');
  ctx.state.wind.recommendedRunway = wind;
  const dep = ctx.state.flights.find((f) => !had.has(f.id) && f.phase === 'HOLD_SHORT');
  if (dep) {
    dep.id = 'init_rbw301';
    dep.callsign = 'RBW301';
    dep.airline = 'RBW';
    ctx.state.selectedFlightId = arr ? arr.id : dep.id;
  }
  // 測試機的「TEST」無線電訊息不留在紀錄裡
  ctx.state.radioLog = ctx.state.radioLog.filter((m) => m.sender !== 'TEST');
}
