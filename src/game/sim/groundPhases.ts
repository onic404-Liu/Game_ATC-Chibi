// 地面階段：著陸滾行、滑入、整備、後推、滑出、跑道頭待命、起飛滾行。
import { distance, findGroundPath, GATE_AIRLINE, GATE_PARK_HEADING, GATE_TO_TAXI_NODE, GROUND_NODES, islandToWorld, planGroundRoute, RUNWAY_EXIT_WAIT_NODE, RUNWAY_HEADING_09, RUNWAY_HEADING_27 } from '../map';
import { Flight, GateId, RunwayId, Vec2 } from '../types';
import { SimContext, PhaseEnv } from './types';
import { pushRadio, pushExchange, emitSound, hasPendingCommand } from './radio';
import { spokenCallsign, spokenRunway } from './phraseology';
import { addPopup, addSmoke, setCat } from './effects';
import { awardTakeoffScore, addScore, raiseStress, relieveStress, stepWaitStress } from './scoring';
import { fmtWindDeg, isRunwayLocked, tailwindKt } from './wind';
import { stepGroundTaxi } from './taxi';
import {
  ABORT_DECEL,
  ABORT_EXIT_SPEED,
  angleDiff,
  approachSpeed,
  followCurve,
  LINEUP_AHEAD_PX,
  RUNWAY_CORNER_PX,
  RUNWAY_CORNER_SPEED,
  sampleCornerCurve,
  LINEUP_SPEED,
  TAXI_DECEL,
  turnToward,
} from './kinematics';
import { gateRouteFor } from './gateRoute';
import { groundPatienceFor, isScramble, REPAIR_TURNAROUND_MULT } from './special';

function incrementCallsign(callsign: string): string {
  const match = /^([A-Z]+)(\d+)$/.exec(callsign);
  if (!match) return `${callsign}D`;
  const num = parseInt(match[2], 10) + 1;
  return `${match[1]}${num}`;
}

export function stepLandingRoll(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  f.phaseTimer += dt;
  const endNodeId = f.assignedRunway === '09' ? 'RWY_C3' : 'RWY_C2';
  const nodePos = GROUND_NODES[endNodeId].pos;
  const from = f.rollFrom ?? f.pos;
  const L0 = Math.max(1, distance(from, nodePos));
  const dirX = (nodePos.x - from.x) / L0;
  const dirY = (nodePos.y - from.y) / L0;
  // 滾行提早 K 結束，接一段圓弧轉進出口連接道（不在節點上原地轉彎）
  const K = Math.min(RUNWAY_CORNER_PX, L0 * 0.5);
  const endPos = { x: nodePos.x - dirX * K, y: nodePos.y - dirY * K };
  const L = Math.max(1, L0 - K);
  const s0 = f.rollS ?? 0;
  const rem = L - s0;

  // 出口滑行道還有前一架飛機沒讓開：在跑道末端前停下等待（跑道繼續視為佔用），不疊在前機上
  const exit = GROUND_NODES[endNodeId].pos;
  const exitBusy = ctx.state.flights.some(
    (o) =>
      o.id !== f.id &&
      (o.phase === 'TAXI_IN' || o.phase === 'TAXI_WAIT' || o.phase === 'TAXI_OUT' || o.phase === 'PUSHBACK') &&
      Math.hypot(o.pos.x - exit.x, o.pos.y - exit.y) < ctx.tuning.groundYieldDistPx
  );
  // 出口連接道的等待點已經停了一架等指示的班機：連接道排不下第二架，後機留在跑道末端
  const waitNode = RUNWAY_EXIT_WAIT_NODE[f.assignedRunway];
  const waitSlotTaken = ctx.state.flights.some((o) => o.id !== f.id && o.phase === 'TAXI_WAIT' && o.currentTaxiNode === waitNode);
  const blocked = exitBusy || waitSlotTaken;

  // 速度：觸地速度等減速到出口速度（走完 90% 跑道），之後維持；被堵住就在跑道末端剛好煞停
  const v0 = f.rollV0 ?? 60;
  const vE = f.rollVE ?? 50;
  const a = Math.max(1, (v0 * v0 - vE * vE) / (2 * 0.9 * L));
  let vt = Math.sqrt(Math.max(vE * vE, v0 * v0 - 2 * a * s0));
  if (blocked) vt = Math.min(vt, Math.sqrt(2 * TAXI_DECEL * Math.max(0, rem - 0.5)));
  const v = approachSpeed(f.gspeed ?? v0, vt, 80, 400, dt);
  f.gspeed = v;
  const s = Math.min(L, s0 + v * dt);
  f.rollS = s;
  f.pos = { x: from.x + dirX * s, y: from.y + dirY * s };
  f.heading = turnToward(f.heading, f.assignedRunway === '09' ? RUNWAY_HEADING_09 : RUNWAY_HEADING_27, 2, dt);
  f.altitude = 0;
  f.bankAngle = 0;

  if (!blocked && L - s <= 0.5) {
    // 脫離跑道：已被指定機門就一路滑過去；沒有就先滑到出口連接道的等待點，等玩家指示。速度直接繼承，不停頓。
    const gateRoute = f.assignedGate ? gateRouteFor(f, f.assignedGate) : null;
    f.pos = { ...endPos };
    f.currentTaxiNode = endNodeId;
    f.phase = 'TAXI_IN';
    const nextId = (f.assignedGate ? gateRoute?.nodes ?? planGroundRoute(waitNode, f.assignedGate) : [waitNode]).find((id) => id !== endNodeId) ?? waitNode;
    const np = GROUND_NODES[nextId].pos;
    const cl = Math.max(1, distance(nodePos, np));
    const exitPt = { x: nodePos.x + ((np.x - nodePos.x) / cl) * K, y: nodePos.y + ((np.y - nodePos.y) / cl) * K };
    f.waypoints = sampleCornerCurve(endPos, nodePos, exitPt, 8);
    if (f.assignedGate) {
      f.taxiPath = gateRoute?.nodes ?? planGroundRoute(waitNode, f.assignedGate);
      f.gateRoute = null;
      f.taxiTargetNode = f.assignedGate;
      f.statusText = `滑行前往 ${f.assignedGate}`;
    } else {
      f.taxiPath = [waitNode];
      f.taxiTargetNode = waitNode;
      f.statusText = '脫離跑道，等待滑行指示';
    }
  }
}

export function stepTaxiIn(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt, spec } = env;
  if (f.waypoints.length > 0) followCurve(f, RUNWAY_CORNER_SPEED, dt);
  else stepGroundTaxi(ctx, f, dt);
  if (f.waypoints.length === 0 && f.taxiPath.length === 0 && f.assignedGate === null) {
    // 走到等待點仍沒有機門：停下來等指示
    f.phase = 'TAXI_WAIT';
    f.waitTimer = 0;
    f.isHoldingGround = false;
    f.standby = false;
    f.statusText = '等待滑行指示：請指定停機門';
    emitSound(ctx, 'newFlight');
    pushRadio(
      ctx,
      'GND',
      `[GND] ${f.callsign} 已脫離跑道，請求滑行指示。`,
      `Island ground, ${spokenCallsign(f.callsign)}, runway vacated, request taxi instructions.`,
      'info',
      'pilot'
    );
    if (!ctx.state.triggeredEvents.taxiWaitHint && !(ctx.state.catMood === 'alert' && ctx.state.catMessageTimer > 0)) {
      ctx.state.triggeredEvents.taxiWaitHint = true;
      setCat(ctx, 'normal', `${f.callsign} 已脫離跑道，停在滑行道等你下指令：點右側機門，或選「滑行至 Gx」。`, 6);
    }
    return;
  }
  if (f.waypoints.length === 0 && f.taxiPath.length === 0) {
    const gateId = (f.taxiTargetNode as GateId) ?? 'G1';
    const gate = ctx.state.gates[gateId];
    gate.occupiedBy = f.id;
    if (gate.reservedBy === f.id) gate.reservedBy = null;
    f.assignedGate = gateId;
    f.currentTaxiNode = gateId;
    f.isColorMatched = GATE_AIRLINE[gateId] === f.airline;
    f.turnaroundTotal = f.isColorMatched
      ? Math.max(1, Math.round(spec.turnaroundSec * ctx.tuning.colorMatchTurnaroundMult))
      : spec.turnaroundSec;
    if (f.special === 'DMG') f.turnaroundTotal = Math.round(f.turnaroundTotal * REPAIR_TURNAROUND_MULT);
    f.phase = 'TURNAROUND';
    f.phaseTimer = 0;
    f.phaseDuration = f.turnaroundTotal;
    f.gspeed = 0;
    f.isHoldingGround = false;
    f.standby = false;
    f.statusText =
      f.special === 'DMG'
        ? `緊急維修中 (${f.turnaroundTotal}s)`
        : f.isColorMatched
        ? `★同色快速整備 (${f.turnaroundTotal}s)`
        : `地勤整備中 (${f.turnaroundTotal}s)`;

    if (f.isColorMatched) {
      const matchBonus = Math.round(
        ctx.tuning.colorMatchBonusPts * (f.special === 'VIP' ? ctx.tuning.vipScoreMult : 1)
      );
      addScore(ctx, matchBonus);
      ctx.state.stats.colorMatches++;
      relieveStress(ctx, ctx.tuning.colorMatchStressRelief);
      f.visualMood = 'happy';
      f.moodTimer = ctx.tuning.planeMoodSec;
      addPopup(ctx, f.pos, `★同色停靠 +${matchBonus}!`, '#ffd24d');
      emitSound(ctx, 'colorMatch');
      if (ctx.state.combo >= 4) {
        setCat(ctx, 'victory', `完美連鎖！COMBO x${ctx.state.combo} 太強啦！`, 4.5);
      }
    }
  }
}

export function stepTaxiWait(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  if (!hasPendingCommand(ctx, f.id)) f.waitTimer += env.dt;
  if (f.waitTimer > ctx.tuning.taxiAssignPatienceSec) f.visualMood = 'sweat';
  stepWaitStress(ctx, f, env.dt, ctx.tuning.taxiAssignPatienceSec, 0.7, 'WAIT_TAXI_ASSIGN');
}

export function stepTurnaround(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  f.phaseTimer += dt;
  // 停在機門：機頭朝向航廈（右下角）
  f.heading = turnToward(f.heading, GATE_PARK_HEADING, 1.5, dt);
  if (f.phaseTimer >= f.phaseDuration) {
    if (f.special === 'DMG') {
      // 維修完成：受損班機修好了，加分並解除「受損」標籤（之後以一般班機出擊）
      addScore(ctx, 150);
      addPopup(ctx, f.pos, '🔧 維修完成 +150', '#7ef7b4');
      f.special = 'NONE';
    }
    f.phase = 'READY_DEP';
    f.isArrival = false;
    f.callsign = incrementCallsign(f.callsign);
    f.waitTimer = 0;
    f.statusText = '整備完成 請求放行起飛';
    emitSound(ctx, 'newFlight');
    pushRadio(ctx, 
      'DEL',
      `[DEL] ${f.callsign} 整備完成，停在 ${f.assignedGate}，請求後推。`,
      `Island ground, ${spokenCallsign(f.callsign)}, ready for pushback.`,
      'info',
      'pilot'
    );
  }
}

export function stepReadyDeparture(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  if (!hasPendingCommand(ctx, f.id)) f.waitTimer += dt;
  const patience = groundPatienceFor(ctx.tuning, f);
  if (f.waitTimer > patience) {
    f.visualMood = 'sweat';
    stepWaitStress(ctx, f, dt, patience, isScramble(f) ? 1.4 : 0.65, 'WAIT_READY_DEP');
  }
}

/** 後推進度超過這個比例才開始把機頭轉向滑行方向。 */
const PUSHBACK_TURN_FROM = 0.6;

export function stepPushback(_ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  f.phaseTimer += dt;
  const gateId = f.assignedGate ?? 'G1';
  const startPos = GROUND_NODES[gateId].pos;
  const txPos = GROUND_NODES[GATE_TO_TAXI_NODE[gateId]].pos;
  const t = Math.min(1, f.phaseTimer / f.phaseDuration);
  const e = (1 - Math.cos(Math.PI * t)) / 2; // 拖車平順起步、平順停下
  f.pos = {
    x: startPos.x + (txPos.x - startPos.x) * e,
    y: startPos.y + (txPos.y - startPos.y) * e,
  };
  // 拖車把飛機「倒退」推出機門：機尾朝後，前 60% 機頭一直朝向航廈不掉頭；
  // 快推到滑行道時拖車才開始把機頭轉向滑行方向（跟推完的時間重疊，不多花時間），對準了才放手開始滑行
  f.gspeed = 0;
  const targetHold = f.assignedRunway === '09' ? 'HOLD_09' : 'HOLD_27';
  const path = findGroundPath(GATE_TO_TAXI_NODE[gateId], targetHold).slice(1);
  const nextPos = GROUND_NODES[path[0]]?.pos;
  const want = nextPos ? Math.atan2(nextPos.y - txPos.y, nextPos.x - txPos.x) : GATE_PARK_HEADING;
  f.heading = turnToward(f.heading, t < PUSHBACK_TURN_FROM ? GATE_PARK_HEADING : want, 1.5, dt);
  if (t < 1 || Math.abs(angleDiff(f.heading, want)) > 0.35) return;
  f.currentTaxiNode = GATE_TO_TAXI_NODE[gateId];
  f.taxiPath = path;
  f.taxiTargetNode = targetHold;
  f.phase = 'TAXI_OUT';
  f.statusText = `自動滑行至 RWY ${f.assignedRunway}`;
}

/** 離開跑道中心線超過這個距離就算脫離跑道。 */
const RUNWAY_CLEAR_PX = 22;

/** 到跑道中心線（RWY_09_TH—RWY_27_TH 線段）的垂直距離。跑道在畫面上是斜的，不能只比 y。 */
function distanceToRunwayLine(p: { x: number; y: number }): number {
  const a = GROUND_NODES.RWY_09_TH.pos;
  const b = GROUND_NODES.RWY_27_TH.pos;
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / (abx * abx + aby * aby)));
  return Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u));
}

/**
 * 滑往等待線途中，目標跑道被強風順風封鎖：地面管制自動改派到另一端的等待線。
 * 不然它會一路排進封鎖跑道的死巷（C1↔HOLD_09 單線），和要改道出來的班機迎面互等。
 */
function redirectFromLockedRunway(ctx: SimContext, f: Flight): void {
  const locked = f.assignedRunway;
  const other = locked === '09' ? '27' : '09';
  if (!isRunwayLocked(ctx, locked) || isRunwayLocked(ctx, other)) return;
  const prev = f.currentTaxiNode;
  const next = f.taxiPath[0];
  if (!prev || !next || GROUND_NODES[prev]?.kind === 'runway' || GROUND_NODES[next]?.kind === 'runway') return;
  const hold = other === '09' ? 'HOLD_09' : 'HOLD_27';
  let path = findGroundPath(next, hold);
  let reverse = false;
  if (path[1] === prev) {
    // 前方是死巷（等待線），要掉頭：現在就沿原路退回，改走另一條路
    path = findGroundPath(prev, hold, false, new Set([next]));
    reverse = true;
  }
  if (path[path.length - 1] !== hold) return;
  f.taxiPath = path;
  if (reverse) f.currentTaxiNode = next; // 現在走的是 next→prev 這一段（反方向）
  f.assignedRunway = other;
  f.taxiTargetNode = hold;
  f.holdSec = 0;
  f.statusText = `RWY ${locked} 強風封鎖，改滑往 RWY ${other}`;
  pushRadio(
    ctx,
    'GND',
    `[GND] ${f.callsign}，跑道 ${locked} 順風太強封鎖，改滑往跑道 ${other} 等待線。`,
    `${spokenCallsign(f.callsign)}, runway ${spokenRunway(locked)} closed, taxi to holding point runway ${spokenRunway(other)}.`,
    'info'
  );
}

export function stepTaxiOut(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  redirectFromLockedRunway(ctx, f);
  stepGroundTaxi(ctx, f, dt);
  if (f.vacatingRunway && distanceToRunwayLine(f.pos) > RUNWAY_CLEAR_PX) {
    f.vacatingRunway = false; // 機尾離開跑道，後面的班機可以起降了
  }
  if (f.taxiPath.length === 0) {
    f.phase = 'HOLD_SHORT';
    f.isHoldingGround = false;
    f.standby = false;
    f.gspeed = 0;
    f.waitTimer = 0;
    f.statusText = `RWY ${f.assignedRunway} 跑道頭待命`;
    emitSound(ctx, 'newFlight');
    pushRadio(ctx, 
      'TWR',
      `[TWR] ${f.callsign} 已停在跑道 ${f.assignedRunway} 等待線，請求起飛。`,
      `${spokenCallsign(f.callsign)}, holding short runway ${spokenRunway(f.assignedRunway)}.`,
      'info',
      'pilot'
    );
  }
}

export function stepHoldShort(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  if (!hasPendingCommand(ctx, f.id)) f.waitTimer += dt;
  const patience = groundPatienceFor(ctx.tuning, f);
  if (f.waitTimer > patience) {
    f.visualMood = 'sweat';
    stepWaitStress(ctx, f, dt, patience, isScramble(f) ? 1.4 : 0.7, 'WAIT_HOLD_SHORT');
  }
}

/** 進跑道待命：沿圓弧滑上跑道、對正，之後停住等塔台放行；等太久和在等待線一樣累積壓力。 */
export function stepLineUp(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  if (f.waypoints.length > 0) {
    followCurve(f, LINEUP_SPEED, dt);
    f.altitude = 0;
    return;
  }
  f.gspeed = 0;
  f.heading = turnToward(f.heading, f.assignedRunway === '09' ? RUNWAY_HEADING_09 : RUNWAY_HEADING_27, 3, dt);
  f.statusText = `RWY ${f.assignedRunway} 跑道上待命，等你核准起飛`;
  if (!hasPendingCommand(ctx, f.id)) f.waitTimer += dt;
  const patience = groundPatienceFor(ctx.tuning, f);
  if (f.waitTimer > patience) {
    f.visualMood = 'sweat';
    stepWaitStress(ctx, f, dt, patience, isScramble(f) ? 1.4 : 0.7, 'WAIT_HOLD_SHORT');
  }
}

/** 起飛滾行的起點（交叉口起飛：從等待線連接道穿過跑道中心線處開始）與抬輪點。 */
export function takeoffRollGeometry(runway: RunwayId): { cross: Vec2; lineUp: Vec2; lift: Vec2 } {
  const crossNode = runway === '09' ? 'RWY_C1' : 'RWY_C4';
  const cross = GROUND_NODES[crossNode].pos;
  const lift = runway === '09' ? islandToWorld(0.78, 0.27) : islandToWorld(0.22, 0.27);
  const len = Math.max(1, distance(cross, lift));
  const lineUp = { x: cross.x + ((lift.x - cross.x) / len) * LINEUP_AHEAD_PX, y: cross.y + ((lift.y - cross.y) / len) * LINEUP_AHEAD_PX };
  return { cross, lineUp, lift };
}

export function stepTakeoffRoll(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  if (f.abortRoll) {
    stepAbortRoll(ctx, f, dt);
    return;
  }

  // 對正跑道：從等待線沿圓弧連續轉入跑道（航向有角速度上限、速度不降到近乎停住），不瞬移不原地迴轉
  if (f.waypoints.length > 0) {
    followCurve(f, LINEUP_SPEED, dt);
    f.altitude = 0;
    return;
  }
  if (!f.rollFrom || f.rollS === undefined) {
    f.rollFrom = { ...f.pos };
    f.rollS = 0;
    f.phaseTimer = 0;
  }

  const { lift } = takeoffRollGeometry(f.assignedRunway);
  const from = f.rollFrom;
  const L = Math.max(1, distance(from, lift));
  const dirX = (lift.x - from.x) / L;
  const dirY = (lift.y - from.y) / L;
  f.phaseTimer += dt;
  const T = Math.max(0.25, f.phaseDuration);
  const t = Math.min(1, f.phaseTimer / T);
  const pow = ctx.tuning.takeoffAccelPower;
  const vAccel = (L * pow * Math.pow(Math.max(t, 1e-3), pow - 1)) / T; // 越滾越快
  const v = Math.max(LINEUP_SPEED, vAccel);
  f.gspeed = v;
  const s = Math.min(L, f.rollS + v * dt);
  f.rollS = s;
  const prog = s / L;
  f.pos = { x: from.x + dirX * s, y: from.y + dirY * s };
  f.heading = turnToward(f.heading, f.assignedRunway === '09' ? RUNWAY_HEADING_09 : RUNWAY_HEADING_27, 3, dt);
  const liftAt = ctx.tuning.takeoffLiftoffAt;
  f.altitude = prog > liftAt ? ((prog - liftAt) / Math.max(0.05, 1 - liftAt)) * 0.4 : 0;

  if (Math.random() < 0.45) {
    addSmoke(ctx, f.pos.x, f.pos.y + 8, '#ffffff');
  }

  // 順風：滾行到一半發現速度不夠，中止起飛
  if (f.takeoffAbortAt !== undefined && prog >= f.takeoffAbortAt) {
    beginTakeoffAbort(ctx, f, { x: dirX, y: dirY });
    return;
  }

  if (prog >= 1 - 1e-6) {
    f.phase = 'CLIMB_OUT';
    f.phaseTimer = 0;
    f.rollFrom = undefined;
    f.rollS = undefined;
    f.statusText = '起飛爬升離場！';
    awardTakeoffScore(ctx, f);
  }
}

/** 等待線 holdId 附近有出發班機停著或排隊（它就在出口連接道上，別的飛機穿不過去）。 */
function takeoffHoldBusy(ctx: SimContext, f: Flight, holdId: string): boolean {
  return ctx.state.flights.some(
    (o) =>
      o.id !== f.id &&
      !o.isArrival &&
      o.phase !== 'COMPLETED' &&
      (o.phase === 'HOLD_SHORT' || o.phase === 'TAXI_OUT') &&
      distance(o.pos, GROUND_NODES[holdId].pos) < ctx.tuning.groundYieldDistPx + 10
  );
}

function beginTakeoffAbort(ctx: SimContext, f: Flight, dir: { x: number; y: number }): void {
  const v = f.gspeed ?? 60;
  // 轉向前方最近、來得及減速的出口滑行道（不往後倒退）；等待線那一側已被占用時不走那條短出口
  const hold = f.assignedRunway === '09' ? 'HOLD_09' : 'HOLD_27';
  const holdSideExit = f.assignedRunway === '09' ? 'RWY_C1' : 'RWY_C4';
  // 跑道兩端的出口連接道上各有一個等待線：那裡有班機停著或排隊時，不能從那條出口走（會卡在它前面互等）
  const holdOfExit: Record<string, string> = { RWY_C1: 'HOLD_09', RWY_C4: 'HOLD_27' };
  const holdBusy = (holdId: string): boolean => takeoffHoldBusy(ctx, f, holdId);
  const holdTaken = holdBusy(hold);
  const need = (v * v - ABORT_EXIT_SPEED * ABORT_EXIT_SPEED) / (2 * ABORT_DECEL) + 8;
  const candidates = (relax: boolean) =>
    ['RWY_C1', 'RWY_C2', 'RWY_C3', 'RWY_C4']
      .filter((id) => !(holdTaken && id === holdSideExit))
      .filter((id) => relax || !(holdOfExit[id] && holdBusy(holdOfExit[id])))
      .map((id) => ({ id, s: (GROUND_NODES[id].pos.x - f.pos.x) * dir.x + (GROUND_NODES[id].pos.y - f.pos.y) * dir.y }))
      .filter((e) => e.s > 1)
      .sort((a, b) => a.s - b.s);
  // 前方出口都被等待線班機占著時，寧可走那條（慢慢等）也不能往後倒退
  let ahead = candidates(false);
  if (ahead.length === 0) ahead = candidates(true);
  // 優先走中間出口（C2/C3）：兩端出口的連接道會穿過等待線，後面隨時可能有班機停在那裡
  const interior = ahead.filter((e) => e.id === 'RWY_C2' || e.id === 'RWY_C3');
  const pick =
    interior.find((e) => e.s >= need) ?? ahead.find((e) => e.s >= need) ?? interior[interior.length - 1] ?? ahead[ahead.length - 1] ?? { id: holdSideExit, s: 1 };
  f.abortRoll = { from: { ...f.pos }, dir, v, s: 0, exit: pick.id, exitS: pick.s };
  f.takeoffAbortAt = undefined;
  f.altitude = 0;
  f.visualMood = 'sweat';
  f.moodTimer = ctx.tuning.planeMoodSec * 1.5;
  f.statusText = '順風距離不足！中止起飛，煞車中';
  {
    // 機師自己判斷速度不夠：先喊中止起飛並煞車，塔台隨後回覆
    const cs = spokenCallsign(f.callsign);
    pushExchange(ctx, {
      sender: 'TWR',
      callsign: f.callsign,
      pilotFirst: true,
      pilot: { text: `[${f.callsign}] 中止起飛！順風，速度不夠。`, spoken: `${cs}, rejecting takeoff, tailwind!` },
      tower: { text: `[TWR] ${f.callsign}，收到，中止起飛。`, spoken: `${cs}, roger.` },
      tone: 'warn',
    });
  }

  const tw = Math.round(tailwindKt(ctx.state.wind, f.assignedRunway));
  ctx.state.combo = 1;
  ctx.state.report.takeoffAborts++;
  raiseStress(ctx, 'TAILWIND_ABORT', ctx.tuning.takeoffAbortStress, { flight: f, detail: '順風起飛距離不足，中止起飛' });
  addPopup(ctx, f.pos, '中止起飛! ABORT', '#ff5b5b');
  emitSound(ctx, 'goAround');
  setCat(
    ctx,
    'alert',
    `${f.callsign} 順風 ${tw} 節，滾行到一半速度還不夠，只好中止起飛、煞車減速。順風會把飛機往前推，需要的跑道更長；要讓它走逆風那一端才安全。`,
    7
  );
  pushRadio(
    ctx,
    'TWR',
    `[${f.callsign}] 中止起飛！順風 ${tw} 節，距離不夠，正在煞車。`,
    `${spokenCallsign(f.callsign)}, rejecting takeoff, tailwind, stopping.`,
    'warn',
    'pilot'
  );
}

function stepAbortRoll(ctx: SimContext, f: Flight, dt: number): void {
  const a = f.abortRoll!;
  // 一路減速到出口速度（不停頓），剛好在出口滑行道口轉出去；來不及時加大減速
  const rem = a.exitS - a.s;
  const dec = Math.max(ABORT_DECEL, (a.v * a.v - ABORT_EXIT_SPEED * ABORT_EXIT_SPEED) / (2 * Math.max(rem, 1)));
  a.v = Math.max(ABORT_EXIT_SPEED, a.v - dec * dt);
  a.s = Math.min(a.exitS, a.s + a.v * dt);
  f.gspeed = a.v;
  f.pos = { x: a.from.x + a.dir.x * a.s, y: a.from.y + a.dir.y * a.s };
  f.heading = turnToward(f.heading, Math.atan2(a.dir.y, a.dir.x), 3, dt);
  f.altitude = 0;
  if (a.v > ABORT_EXIT_SPEED && Math.random() < 0.5) addSmoke(ctx, f.pos.x, f.pos.y + 8, '#d9dde3');
  if (a.exitS - a.s > 0.3) return;

  // 到出口：轉入滑行道，回到原跑道的等待線；脫離跑道前整條跑道仍視為佔用。
  const hold = f.assignedRunway === '09' ? 'HOLD_09' : 'HOLD_27';
  const exit = a.exit;
  const connector = exit.replace('RWY_', '');
  f.pos = { ...GROUND_NODES[exit].pos };
  f.abortRoll = undefined;
  f.rollFrom = undefined;
  f.rollS = undefined;
  f.vacatingRunway = true;
  f.phase = 'TAXI_OUT';
  // 出口連接道上的等待線被別的班機占著：穿不過去，改沿跑道慢速滑回（先掉頭）到沒被占的出口
  const blockedHold = exit === 'RWY_C1' || exit === 'RWY_C4' ? (exit === 'RWY_C1' ? 'HOLD_09' : 'HOLD_27') : null;
  const viaRunway = blockedHold !== null && blockedHold !== hold && takeoffHoldBusy(ctx, f, blockedHold);
  // 目標等待線已有班機等著：不從它那條連接道進去（會卡在它前面），改繞滑行道排到它後面
  const blocked = new Set<string>();
  if (viaRunway) blocked.add(blockedHold!);
  if (viaRunway || takeoffHoldBusy(ctx, f, hold)) blocked.add(hold === 'HOLD_09' ? 'RWY_C1' : 'RWY_C4');
  f.taxiPath = findGroundPath(exit, hold, viaRunway, blocked).slice(1);
  f.taxiTargetNode = hold;
  f.currentTaxiNode = exit;
  f.waitTimer = 0;
  f.statusText = `中止起飛，經 ${connector} 滑回 RWY ${f.assignedRunway} 等待線`;

  const cs = spokenCallsign(f.callsign);
  pushExchange(ctx, {
    sender: 'TWR',
    callsign: f.callsign,
    tower: {
      text: `[TWR] ${f.callsign}，收到中止起飛，從滑行道 ${connector} 脫離跑道。`,
      spoken: `${cs}, roger, vacate runway via taxiway ${connector}.`,
    },
    pilot: {
      text: `[${f.callsign}] 復誦：從 ${connector} 脫離跑道。`,
      spoken: `Vacating via ${connector}, ${cs}.`,
    },
    action: `${f.callsign} 轉向 ${connector} 離開跑道，風向 ${fmtWindDeg(ctx.state.wind.directionDeg)}°`,
    tone: 'warn',
  });
}
