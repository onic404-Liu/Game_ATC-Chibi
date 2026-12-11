// 機門與跑道資源：機門指派、機門點選改派、跑道占用判斷。
import { AIRLINES, GATE_AIRLINE, GATE_ORDER, GROUND_NODES } from '../map';
import { gateRouteFor } from './gateRoute';
import { Flight, GateId } from '../types';
import { SimContext } from './types';
import { selectFlight, getSelectedFlight } from './selection';
import { pushExchange, emitSound, isCommandPending } from './radio';
import { spokenCallsign, spokenDigits } from './phraseology';
import { laneSpoken, laneZh, rerouteAtFork, routeLanes } from './routeEdit';
import { setCat } from './effects';

/** 機門此刻能不能指派給這架班機：沒有停著別架、也沒被別架預約。 */
export function isGateAvailableFor(ctx: SimContext, gateId: GateId, flightId: string): boolean {
  const g = ctx.state.gates[gateId];
  return !g.closed && g.occupiedBy === null && (g.reservedBy === null || g.reservedBy === flightId);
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

/**
 * 玩家指定停機門：復誦結束後才預約機門，若班機已在滑行道上就開始（或改道）滑往該門。
 * 復誦期間機門被別人占走就不執行。
 */
export function assignGate(ctx: SimContext, flightId: string, gateId: GateId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || !f.isArrival || !GATE_ASSIGNABLE_PHASES.has(f.phase)) return;
  if (!isGateAvailableFor(ctx, gateId, f.id)) return;
  if (f.assignedGate === gateId && ctx.state.gates[gateId].reservedBy === f.id) return;
  if (isCommandPending(ctx, f.id, `gate:${gateId}`)) return;

  const hadGate = f.assignedGate !== null;
  emitSound(ctx, 'click');
  const cs = spokenCallsign(f.callsign);
  const gateNo = spokenDigits(gateId.replace('G', ''));
  const sender = f.phase === 'TAXI_IN' || f.phase === 'LANDING_ROLL' ? 'GND' : 'APP';
  const after = f.phase === 'TAXI_IN' || f.phase === 'TAXI_WAIT' || f.phase === 'LANDING_ROLL' ? '' : '落地後';
  const lanes = routeLanes(gateRouteFor(f, gateId)?.nodes ?? []);
  const viaZh = lanes.length ? `經由 ${laneZh(lanes)} 滑行道` : '';
  const viaEn = lanes.length ? ` via ${laneSpoken(lanes)}` : '';
  const colorMatched = GATE_AIRLINE[gateId] === f.airline;
  pushExchange(
    ctx,
    {
      sender,
      callsign: f.callsign,
      tower: {
        text: `[${sender}] ${f.callsign}，${hadGate ? '改派，' : ''}${after}${viaZh}滑行至 ${gateId}。`,
        spoken: `${cs}, ${after ? 'after landing, ' : ''}taxi to gate ${gateNo}${viaEn}.`,
      },
      pilot: {
        text: `[${f.callsign}] 復誦：${after}${viaZh}滑行至 ${gateId}。`,
        spoken: `${after ? 'After landing, ' : ''}taxi to gate ${gateNo}${viaEn}, ${cs}.`,
      },
      tone: colorMatched ? 'success' : 'info',
    },
    {
      flightId: f.id,
      key: `gate:${gateId}`,
      apply: () => {
        if (!GATE_ASSIGNABLE_PHASES.has(f.phase) || !isGateAvailableFor(ctx, gateId, f.id)) return null;
        if (f.assignedGate && ctx.state.gates[f.assignedGate].reservedBy === f.id) {
          ctx.state.gates[f.assignedGate].reservedBy = null;
        }
        f.assignedGate = gateId;
        f.gateRoute = null;
        ctx.state.gates[gateId].reservedBy = f.id;
        f.isColorMatched = colorMatched;

        if (f.phase === 'TAXI_IN' || f.phase === 'TAXI_WAIT') {
          const route = gateRouteFor(f, gateId);
          if (route) {
            f.taxiPath = route.nodes;
            f.taxiTargetNode = gateId;
          }
          f.phase = 'TAXI_IN';
          f.waitTimer = 0;
          f.statusText = `滑行前往 ${gateId}`;
        }
        return `${f.callsign} ${f.phase === 'TAXI_IN' || f.phase === 'LANDING_ROLL' ? '' : '落地後'}滑往 ${gateId}${colorMatched ? '（同色門）' : ''}`;
      },
    }
  );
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

/**
 * 玩家改路線：在分岔點 forkNode 改走 altNode，之後接最短路線到機門。
 * 只能改還沒走過的分岔點；路線不碰跑道、不經過別的機門，機門前路口也只通到自己的門。
 */
export function rerouteTaxi(ctx: SimContext, flightId: string, forkNode: string, altNode: string): boolean {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  const gate = f?.assignedGate;
  if (!f || !gate) return false;
  const next = planReroute(f, gate, forkNode, altNode);
  if (!next) return false;
  const key = `route:${forkNode}>${altNode}`;
  if (isCommandPending(ctx, f.id, key)) return true;

  emitSound(ctx, 'click');
  const lanes = routeLanes(next);
  const cs = spokenCallsign(f.callsign);
  const gateNo = spokenDigits(gate.replace('G', ''));
  const fromPlane = f.phase === 'TAXI_IN' || f.phase === 'TAXI_WAIT';
  const sender = fromPlane ? 'GND' : 'APP';
  const viaZh = lanes.length ? `經由 ${laneZh(lanes)} 滑行道` : '';
  const viaEn = lanes.length ? ` via ${laneSpoken(lanes)}` : '';
  pushExchange(
    ctx,
    {
      sender,
      callsign: f.callsign,
      tower: {
        text: `[${sender}] ${f.callsign}，改${fromPlane ? '' : '落地後'}${viaZh || '走另一條路'}滑行至 ${gate}。`,
        spoken: `${cs}, ${fromPlane ? '' : 'after landing, '}amended routing, taxi to gate ${gateNo}${viaEn}.`,
      },
      pilot: {
        text: `[${f.callsign}] 復誦：${fromPlane ? '' : '落地後'}${viaZh || '改走另一條路'}滑行至 ${gate}。`,
        spoken: `${fromPlane ? '' : 'After landing, '}taxi to gate ${gateNo}${viaEn}, ${cs}.`,
      },
      tone: 'info',
    },
    {
      flightId: f.id,
      key,
      apply: () => {
        // 復誦期間班機可能已經滑過分岔點或換了機門：重算一次，不行就不執行
        if (f.assignedGate !== gate) return null;
        const route = planReroute(f, gate, forkNode, altNode);
        if (!route) return null;
        if (f.phase === 'TAXI_IN' || f.phase === 'TAXI_WAIT') {
          f.taxiPath = route;
          f.taxiTargetNode = gate;
          if (f.phase === 'TAXI_WAIT') {
            f.phase = 'TAXI_IN';
            f.waitTimer = 0;
            f.statusText = `滑行前往 ${gate}`;
          }
        } else {
          f.gateRoute = route;
        }
        return `${f.callsign} 改走新路線前往 ${gate}`;
      },
    }
  );
  if (!ctx.state.triggeredEvents.rerouteHint && !(ctx.state.catMood === 'alert' && ctx.state.catMessageTimer > 0)) {
    ctx.state.triggeredEvents.rerouteHint = true;
    setCat(ctx, 'normal', `改走${lanes.includes('B') ? ' B 機坪道' : ' A 主滑行道'}囉！B 道繞遠一些，但避開主滑行道的排隊；要小心機門前後推的飛機。`, 6);
  }
  return true;
}

/** 算出在分岔點 forkNode 改走 altNode 之後的新路線（不改動班機）；不能改回傳 null。 */
function planReroute(f: Flight, gate: GateId, forkNode: string, altNode: string): string[] | null {
  const cur = gateRouteFor(f, gate);
  if (!cur) return null;
  const idx = cur.nodes.indexOf(forkNode);
  if (idx < 0 || cur.nodes[idx + 1] === altNode) return null;
  return rerouteAtFork(cur.nodes, idx, altNode, gate, idx === 0 ? cur.prev : null);
}

/**
 * 等待線是單線死巷（C1↔HOLD_09、C4↔HOLD_27）：後面已經有班機開進來排隊時，
 * 前面的班機改道掉頭會和它迎面卡死，所以得先放行起飛。
 */
export function hasQueueBehind(ctx: SimContext, f: Flight): boolean {
  const hold = f.currentTaxiNode ?? (f.assignedRunway === '09' ? 'HOLD_09' : 'HOLD_27');
  return ctx.state.flights.some(
    (o) => o.id !== f.id && (o.phase === 'TAXI_OUT' || o.phase === 'PUSHBACK') && o.taxiTargetNode === hold
  );
}
