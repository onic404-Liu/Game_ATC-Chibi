// 塔台放行指令的執行：進場許可、速度、後推、改道、起飛許可。
import { buildApproachWaypoints, findGroundPath, GATE_TO_TAXI_NODE } from '../map';
import { RunwayId, SpeedMode } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { pushRadio, emitSound } from './radio';
import { assignBestGate, isRunwayOccupied } from './airportResources';

export function clearToApproach(ctx: SimContext, flightId: string, runway: RunwayId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || (f.phase !== 'HOLDING' && f.phase !== 'APPROACH')) return;

  f.assignedRunway = runway;
  const plan = buildApproachWaypoints(f.pos, runway);
  f.waypoints = [...plan.approach, plan.touchdown];
  f.phase = 'APPROACH';
  f.waitTimer = 0;
  f.statusText = `進場 RWY ${runway} 中`;

  // Reserve best gate ahead of time if not manually overridden
  if (!f.assignedGate || (ctx.state.gates[f.assignedGate].occupiedBy && ctx.state.gates[f.assignedGate].reservedBy !== f.id)) {
    assignBestGate(ctx, f);
  }

  const isHeadwind = runway === ctx.state.wind.recommendedRunway;
  emitSound(ctx, 'click');
  pushRadio(ctx, 
    'APP',
    `[APP] ${f.callsign} 核准進場跑道 ${runway} (${isHeadwind ? '逆風' : '順風'})。`,
    `${f.callsign}, cleared approach runway ${runway}.`,
    isHeadwind ? 'success' : 'info'
  );
}

export function setFlightSpeed(ctx: SimContext, flightId: string, speedMode: SpeedMode): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f) return;
  f.speedMode = speedMode;
  emitSound(ctx, 'click');
  const txt = speedMode === 'FAST' ? '加速保持間距' : speedMode === 'SLOW' ? '減速拉開距離' : '恢復標準航速';
  pushRadio(ctx, 'APP', `[APP] ${f.callsign} ${txt}。`, `${f.callsign}, ${speedMode.toLowerCase()} speed.`, 'info');
}

export function clearPushback(ctx: SimContext, flightId: string, runway: RunwayId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || f.phase !== 'READY_DEP') return;

  // Immediately free gate for arriving color-matched aircraft!
  if (f.assignedGate) {
    const gate = ctx.state.gates[f.assignedGate];
    if (gate.occupiedBy === f.id) gate.occupiedBy = null;
    if (gate.reservedBy === f.id) gate.reservedBy = null;
  }

  f.assignedRunway = runway;
  f.phase = 'PUSHBACK';
  f.phaseTimer = 0;
  f.phaseDuration = ctx.tuning.pushbackSec;
  f.waitTimer = 0;
  f.statusText = `後推前往 RWY ${runway}`;
  const taxiStart = f.assignedGate ? GATE_TO_TAXI_NODE[f.assignedGate] : 'TX_G1';
  const targetHold = runway === '09' ? 'HOLD_09' : 'HOLD_27';
  f.taxiPath = findGroundPath(taxiStart, targetHold);
  f.taxiTargetNode = targetHold;

  emitSound(ctx, 'click');
  pushRadio(ctx, 
    'GND',
    `[GND] ${f.callsign} 核准後推，滑行前往跑道 ${runway} 待命。`,
    `${f.callsign}, pushback approved, taxi to runway ${runway}.`,
    'info'
  );
}

export function rerouteHoldShort(ctx: SimContext, flightId: string, runway: RunwayId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || f.phase !== 'HOLD_SHORT' || f.assignedRunway === runway) return;

  f.assignedRunway = runway;
  const startNode = f.currentTaxiNode ?? 'HOLD_09';
  const targetHold = runway === '09' ? 'HOLD_09' : 'HOLD_27';
  f.taxiPath = findGroundPath(startNode, targetHold).slice(1);
  f.taxiTargetNode = targetHold;
  f.phase = 'TAXI_OUT';
  f.statusText = `改道滑往 RWY ${runway}`;

  emitSound(ctx, 'click');
  pushRadio(ctx, 'GND', `[GND] ${f.callsign} 改道滑行至跑道 ${runway}。`, `${f.callsign}, taxi to runway ${runway}.`, 'info');
}

export function clearTakeoff(ctx: SimContext, flightId: string): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || f.phase !== 'HOLD_SHORT') return;
  if (isRunwayOccupied(ctx, f.id)) return;

  const spec = getModelLiveSpec(ctx.tuning, f.model);
  f.phase = 'TAKEOFF_ROLL';
  f.phaseTimer = 0;
  f.phaseDuration = Math.max(0.25, spec.rollSec / ctx.tuning.takeoffRollSpeedMult);
  f.waitTimer = 0;
  f.statusText = `RWY ${f.assignedRunway} 滾行起飛中！`;

  const isHeadwind = f.assignedRunway === ctx.state.wind.recommendedRunway;
  emitSound(ctx, 'takeoff');
  pushRadio(ctx, 
    'TWR',
    `[TWR] ${f.callsign} 跑道 ${f.assignedRunway} 風向 ${String(ctx.state.wind.directionDeg).padStart(3, '0')}° ${ctx.state.wind.speedKt} 節，核准起飛！`,
    `${f.callsign}, runway ${f.assignedRunway}, cleared for takeoff.`,
    isHeadwind ? 'success' : 'info'
  );
}
