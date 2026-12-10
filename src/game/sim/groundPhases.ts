// 地面階段：著陸滾行、滑入、整備、後推、滑出、跑道頭待命、起飛滾行。
import { distance, findGroundPath, GATE_AIRLINE, GATE_TO_TAXI_NODE, GROUND_NODES, islandToWorld, planGroundRoute, RUNWAY_EXIT_WAIT_NODE, RUNWAY_HEADING_09, RUNWAY_HEADING_27 } from '../map';
import { Flight, GateId } from '../types';
import { SimContext, PhaseEnv } from './types';
import { pushRadio, pushExchange, emitSound } from './radio';
import { spokenCallsign, spokenRunway } from './phraseology';
import { addPopup, addSmoke, setCat } from './effects';
import { awardTakeoffScore, addScore, raiseStress, relieveStress, stepWaitStress } from './scoring';
import { fmtWindDeg, isRunwayLocked, tailwindKt } from './wind';
import { stepGroundTaxi } from './taxi';
import { gateRouteFor } from './gateRoute';

function incrementCallsign(callsign: string): string {
  const match = /^([A-Z]+)(\d+)$/.exec(callsign);
  if (!match) return `${callsign}D`;
  const num = parseInt(match[2], 10) + 1;
  return `${match[1]}${num}`;
}

export function stepLandingRoll(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  f.phaseTimer += dt;
  const t = Math.min(1, f.phaseTimer / f.phaseDuration);
  const ease = 1 - Math.pow(1 - t, ctx.tuning.landingDecelPower); // decelerating roll
  const startPos = f.assignedRunway === '09' ? islandToWorld(0.16, 0.27) : islandToWorld(0.84, 0.27);
  const endNodeId = f.assignedRunway === '09' ? 'RWY_C3' : 'RWY_C2';
  const endPos = GROUND_NODES[endNodeId].pos;
  f.pos = {
    x: startPos.x + (endPos.x - startPos.x) * ease,
    y: startPos.y + (endPos.y - startPos.y) * ease,
  };
  f.heading = f.assignedRunway === '09' ? RUNWAY_HEADING_09 : RUNWAY_HEADING_27;
  f.altitude = 0;
  f.bankAngle = 0;

  if (t >= 1) {
    // 出口滑行道還有前一架飛機沒讓開：停在跑道末端等待（跑道繼續視為佔用），不疊在前機上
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
    if (exitBusy || waitSlotTaken) return;
    // 脫離跑道：已被指定機門就一路滑過去；沒有就先滑到出口連接道的等待點，等玩家指示
    const gateRoute = f.assignedGate ? gateRouteFor(f, f.assignedGate) : null;
    f.currentTaxiNode = endNodeId;
    f.phase = 'TAXI_IN';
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
  stepGroundTaxi(ctx, f, dt);
  if (f.taxiPath.length === 0 && f.assignedGate === null) {
    // 走到等待點仍沒有機門：停下來等指示
    f.phase = 'TAXI_WAIT';
    f.waitTimer = 0;
    f.isHoldingGround = false;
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
      setCat(ctx, 'normal', `${f.callsign} 已脫離跑道，停在滑行道等你下指令：點右側機門，或選「滑行至 Gx」。同色門整備時間減半喔！`, 6);
    }
    return;
  }
  if (f.taxiPath.length === 0) {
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
    f.phase = 'TURNAROUND';
    f.phaseTimer = 0;
    f.phaseDuration = f.turnaroundTotal;
    f.heading = -Math.PI / 2;
    f.isHoldingGround = false;
    f.statusText = f.isColorMatched ? `★同色快速整備 (${f.turnaroundTotal}s)` : `地勤整備中 (${f.turnaroundTotal}s)`;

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
        setCat(ctx, 'victory', `完美連鎖！COMBO x${ctx.state.combo} ＋ 同色門雙倍分太強啦！`, 4.5);
      }
    }
  }
}

export function stepTaxiWait(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  f.waitTimer += env.dt;
  if (f.waitTimer > ctx.tuning.taxiAssignPatienceSec) f.visualMood = 'sweat';
  stepWaitStress(ctx, f, env.dt, ctx.tuning.taxiAssignPatienceSec, 0.7, 'WAIT_TAXI_ASSIGN');
}

export function stepTurnaround(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  f.phaseTimer += dt;
  f.heading = -Math.PI / 2;
  if (f.phaseTimer >= f.phaseDuration) {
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
  f.waitTimer += dt;
  if (f.waitTimer > ctx.tuning.groundPatienceSec) {
    f.visualMood = 'sweat';
    stepWaitStress(ctx, f, dt, ctx.tuning.groundPatienceSec, 0.65, 'WAIT_READY_DEP');
  }
}

export function stepPushback(_ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  f.phaseTimer += dt;
  const gateId = f.assignedGate ?? 'G1';
  const startPos = GROUND_NODES[gateId].pos;
  const txPos = GROUND_NODES[GATE_TO_TAXI_NODE[gateId]].pos;
  const t = Math.min(1, f.phaseTimer / f.phaseDuration);
  f.pos = {
    x: startPos.x + (txPos.x - startPos.x) * t,
    y: startPos.y + (txPos.y - startPos.y) * t,
  };
  f.heading = -Math.PI / 2;
  if (t >= 1) {
    f.currentTaxiNode = GATE_TO_TAXI_NODE[gateId];
    const targetHold = f.assignedRunway === '09' ? 'HOLD_09' : 'HOLD_27';
    f.taxiPath = findGroundPath(f.currentTaxiNode, targetHold).slice(1);
    f.taxiTargetNode = targetHold;
    f.phase = 'TAXI_OUT';
    f.statusText = `自動滑行至 RWY ${f.assignedRunway}`;
  }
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
    f.heading = -Math.PI / 2;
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
  f.waitTimer += dt;
  if (f.waitTimer > ctx.tuning.groundPatienceSec) {
    f.visualMood = 'sweat';
    stepWaitStress(ctx, f, dt, ctx.tuning.groundPatienceSec, 0.7, 'WAIT_HOLD_SHORT');
  }
}

export function stepTakeoffRoll(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  if (f.abortRoll) {
    stepAbortRoll(ctx, f, dt);
    return;
  }
  f.phaseTimer += dt;
  const t = Math.min(1, f.phaseTimer / f.phaseDuration);
  const accel = Math.pow(t, ctx.tuning.takeoffAccelPower); // accelerating takeoff roll
  const startPos = GROUND_NODES[f.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
  const liftPos =
    f.assignedRunway === '09' ? islandToWorld(0.78, 0.27) : islandToWorld(0.22, 0.27);
  f.pos = {
    x: startPos.x + (liftPos.x - startPos.x) * accel,
    y: startPos.y + (liftPos.y - startPos.y) * accel,
  };
  f.heading = f.assignedRunway === '09' ? RUNWAY_HEADING_09 : RUNWAY_HEADING_27;
  const liftAt = ctx.tuning.takeoffLiftoffAt;
  f.altitude = t > liftAt ? ((t - liftAt) / Math.max(0.05, 1 - liftAt)) * 0.4 : 0;

  if (Math.random() < 0.45) {
    addSmoke(ctx, f.pos.x, f.pos.y + 8, '#ffffff');
  }

  // 順風：滾行到一半發現速度不夠，中止起飛
  if (f.takeoffAbortAt !== undefined && t >= f.takeoffAbortAt) {
    beginTakeoffAbort(ctx, f, t, startPos, liftPos);
    return;
  }

  if (t >= 1) {
    f.phase = 'CLIMB_OUT';
    f.phaseTimer = 0;
    f.statusText = '起飛爬升離場！';
    awardTakeoffScore(ctx, f);
  }
}

/** 中止起飛後停在跑道上的停留秒數，才開始脫離跑道。 */
const ABORT_DWELL_SEC = 1.5;

function beginTakeoffAbort(ctx: SimContext, f: Flight, t: number, startPos: { x: number; y: number }, liftPos: { x: number; y: number }): void {
  const pow = ctx.tuning.takeoffAccelPower;
  const len = distance(startPos, liftPos);
  const v0 = (len * pow * Math.pow(Math.max(t, 1e-3), pow - 1)) / f.phaseDuration; // 目前滾行速度 px/s
  f.abortRoll = {
    from: { ...f.pos },
    dir: { x: (liftPos.x - startPos.x) / len, y: (liftPos.y - startPos.y) / len },
    v0,
    elapsed: 0,
    stopSec: Math.max(0.3, ctx.tuning.takeoffAbortStopSec),
  };
  f.takeoffAbortAt = undefined;
  f.altitude = 0;
  f.visualMood = 'sweat';
  f.moodTimer = ctx.tuning.planeMoodSec * 1.5;
  f.statusText = '順風距離不足！中止起飛，煞車中';

  const tw = Math.round(tailwindKt(ctx.state.wind, f.assignedRunway));
  ctx.state.combo = 1;
  ctx.state.report.takeoffAborts++;
  raiseStress(ctx, 'TAILWIND_ABORT', ctx.tuning.takeoffAbortStress, { flight: f, detail: '順風起飛距離不足，中止起飛' });
  addPopup(ctx, f.pos, '中止起飛! ABORT', '#ff5b5b');
  emitSound(ctx, 'goAround');
  setCat(
    ctx,
    'alert',
    `${f.callsign} 順風 ${tw} 節，滾行到一半速度還不夠，只好中止起飛、煞車停下來。順風會把飛機往前推，需要的跑道更長；要讓它走逆風那一端才安全。`,
    7
  );
  pushRadio(
    ctx,
    'TWR',
    `[${f.callsign}] 中止起飛！順風 ${tw} 節，距離不夠，正在煞停。`,
    `${spokenCallsign(f.callsign)}, rejecting takeoff, tailwind, stopping.`,
    'warn',
    'pilot'
  );
}

function stepAbortRoll(ctx: SimContext, f: Flight, dt: number): void {
  const a = f.abortRoll!;
  a.elapsed += dt;
  const braking = Math.min(a.elapsed, a.stopSec);
  const dist = a.v0 * (braking - (braking * braking) / (2 * a.stopSec)); // 等減速：剛好在 stopSec 停下
  f.pos = { x: a.from.x + a.dir.x * dist, y: a.from.y + a.dir.y * dist };
  f.altitude = 0;
  if (a.elapsed < a.stopSec && Math.random() < 0.5) addSmoke(ctx, f.pos.x, f.pos.y + 8, '#d9dde3');
  if (a.elapsed >= a.stopSec) f.statusText = '已煞停，準備脫離跑道';
  if (a.elapsed < a.stopSec + ABORT_DWELL_SEC) return;

  // 轉向最近的出口滑行道，回到原跑道的等待線；脫離跑道前整條跑道仍視為佔用。
  // 等待線上已經有別的班機時，不能走等待線那條短出口（會被前面的班機擋在跑道上互等），
  // 改從另一個出口離開，繞回去排在它後面。
  const hold = f.assignedRunway === '09' ? 'HOLD_09' : 'HOLD_27';
  const holdSideExit = f.assignedRunway === '09' ? 'RWY_C1' : 'RWY_C4';
  const holdTaken = ctx.state.flights.some(
    (o) =>
      o.id !== f.id &&
      !o.isArrival &&
      o.phase !== 'COMPLETED' &&
      (o.phase === 'HOLD_SHORT' || o.phase === 'TAXI_OUT') &&
      distance(o.pos, GROUND_NODES[hold].pos) < ctx.tuning.groundYieldDistPx + 10
  );
  let exit = '';
  for (const id of ['RWY_C1', 'RWY_C2', 'RWY_C3', 'RWY_C4']) {
    if (holdTaken && id === holdSideExit) continue;
    if (!exit || distance(f.pos, GROUND_NODES[id].pos) < distance(f.pos, GROUND_NODES[exit].pos)) exit = id;
  }
  const connector = exit.replace('RWY_', '');
  f.abortRoll = undefined;
  f.vacatingRunway = true;
  f.phase = 'TAXI_OUT';
  f.taxiPath = findGroundPath(exit, hold);
  f.taxiTargetNode = hold;
  f.currentTaxiNode = null;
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
