// 機門與跑道資源：機門指派、機門點選改派、跑道占用判斷。
import { AIRLINES, GATE_AIRLINE, GATE_ORDER, GROUND_NODES } from '../map';
import { gateRouteFor } from './gateRoute';
import { Flight, GateId } from '../types';
import { SimContext } from './types';
import { selectFlight, getSelectedFlight } from './selection';
import { pushExchange, emitSound } from './radio';
import { spokenCallsign, spokenDigits } from './phraseology';

/** 機門此刻能不能指派給這架班機：沒有停著別架、也沒被別架預約。 */
export function isGateAvailableFor(ctx: SimContext, gateId: GateId, flightId: string): boolean {
  const g = ctx.state.gates[gateId];
  return g.occupiedBy === null && (g.reservedBy === null || g.reservedBy === flightId);
}

const GATE_ASSIGNABLE_PHASES = new Set(['HOLDING', 'APPROACH', 'FINAL', 'GO_AROUND', 'LANDING_ROLL', 'TAXI_IN', 'TAXI_WAIT']);

export function clickGatePill(ctx: SimContext, gateId: GateId): void {
  const gate = ctx.state.gates[gateId];
  if (gate.occupiedBy) {
    selectFlight(ctx, gate.occupiedBy);
    return;
  }
  const sel = getSelectedFlight(ctx);
  if (!sel) return;
  assignGate(ctx, sel.id, gateId);
}

/** 玩家指定停機門：預約機門，若班機已在滑行道上就立刻開始（或改道）滑往該門。 */
export function assignGate(ctx: SimContext, flightId: string, gateId: GateId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || !f.isArrival || !GATE_ASSIGNABLE_PHASES.has(f.phase)) return;
  if (!isGateAvailableFor(ctx, gateId, f.id)) return;
  if (f.assignedGate === gateId && ctx.state.gates[gateId].reservedBy === f.id) return;

  const hadGate = f.assignedGate !== null;
  if (f.assignedGate && ctx.state.gates[f.assignedGate].reservedBy === f.id) {
    ctx.state.gates[f.assignedGate].reservedBy = null;
  }
  f.assignedGate = gateId;
  ctx.state.gates[gateId].reservedBy = f.id;
  f.isColorMatched = GATE_AIRLINE[gateId] === f.airline;

  const onGround = f.phase === 'TAXI_IN' || f.phase === 'TAXI_WAIT';
  if (onGround) {
    const route = gateRouteFor(f, gateId);
    if (route) {
      f.taxiPath = route.nodes;
      f.taxiTargetNode = gateId;
    }
    f.phase = 'TAXI_IN';
    f.waitTimer = 0;
    f.statusText = `滑行前往 ${gateId}`;
  }

  emitSound(ctx, 'click');
  const cs = spokenCallsign(f.callsign);
  const gateNo = spokenDigits(gateId.replace('G', ''));
  const sender = f.phase === 'TAXI_IN' || f.phase === 'LANDING_ROLL' ? 'GND' : 'APP';
  const after = onGround || f.phase === 'LANDING_ROLL' ? '' : '落地後';
  pushExchange(ctx, {
    sender,
    callsign: f.callsign,
    tower: {
      text: `[${sender}] ${f.callsign}，${hadGate ? '改派，' : ''}${after}滑行至 ${gateId}。`,
      spoken: `${cs}, ${after ? 'after landing, ' : ''}taxi to gate ${gateNo}.`,
    },
    pilot: {
      text: `[${f.callsign}] 復誦：${after}滑行至 ${gateId}。`,
      spoken: `${after ? 'After landing, ' : ''}taxi to gate ${gateNo}, ${cs}.`,
    },
    action: `${f.callsign} ${after}滑往 ${gateId}${f.isColorMatched ? '（同色門）' : ''}`,
    tone: f.isColorMatched ? 'success' : 'info',
  });
}

/** 建議機門（同色門優先、其次第一個空門）。只給測試／除錯用，遊戲本身不再自動指派。 */
export function suggestGate(ctx: SimContext, f: Flight): GateId | null {
  const home = AIRLINES[f.airline].homeGate;
  if (isGateAvailableFor(ctx, home, f.id)) return home;
  return GATE_ORDER.find((gid) => isGateAvailableFor(ctx, gid, f.id)) ?? null;
}

/** 落地後還需要機門、但尚未被指定的班機（落地滾行中、滑出跑道、等待指示）。 */
function needsGate(o: Flight): boolean {
  return o.isArrival && o.assignedGate === null && (o.phase === 'LANDING_ROLL' || o.phase === 'TAXI_IN' || o.phase === 'TAXI_WAIT');
}

/** 著陸前確認：自己已預約的機門，或空門（沒人停、沒人預約）多過其他尚未指定機門的落地班機。 */
export function hasGateOrOpening(ctx: SimContext, excludeFlightId: string): boolean {
  const me = ctx.state.flights.find((f) => f.id === excludeFlightId);
  if (me?.assignedGate && ctx.state.gates[me.assignedGate].occupiedBy === null) return true;
  const unclaimed = GATE_ORDER.filter((gid) => isGateAvailableFor(ctx, gid, excludeFlightId)).length;
  const waiting = ctx.state.flights.filter((o) => o.id !== excludeFlightId && needsGate(o)).length;
  return unclaimed > waiting;
}

export function isRunwayOccupied(ctx: SimContext, excludeFlightId: string): boolean {
  return ctx.state.flights.some(
    (f) =>
      f.id !== excludeFlightId &&
      (f.phase === 'LANDING_ROLL' ||
        f.phase === 'TAKEOFF_ROLL' ||
        // 剛脫離跑道、卡在出口排隊還沒離開跑道節點的班機
        (f.phase === 'TAXI_IN' && f.isHoldingGround && f.currentTaxiNode !== null && GROUND_NODES[f.currentTaxiNode]?.kind === 'runway') ||
        // 中止起飛後正在脫離跑道
        f.vacatingRunway === true)
  );
}
