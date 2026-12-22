// 機門與跑道資源：機門指派、機門點選改派、跑道占用判斷。
import { AIRLINES, distance, GATE_AIRLINE, GATE_ORDER, GROUND_NODES } from '../map';
import { gateRouteFor } from './gateRoute';
import { holdExitEtaSec } from './separation';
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
      tone: 'info',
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
        return `${f.callsign} ${f.phase === 'TAXI_IN' || f.phase === 'LANDING_ROLL' ? '' : '落地後'}滑往 ${gateId}`;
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

/**
 * 核准進場前的機門預檢：空機門數，要多過「已獲准進場、落地後還要機門」的班機數。
 * 不夠就回傳原因文字（玩家要先推出一架騰出機門），夠就回傳 null。
 * 這是事前警告；真的進最後進場時仍會用 hasGateOrOpening 再確認一次當保險。
 */
const ARRIVAL_LEAD_AFTER_EXIT_SEC = 30;
/** 預留給玩家下後推、飛機退出機門的時間。 */
const GATE_DEPART_MARGIN_SEC = 10;

export function gateShortageReason(ctx: SimContext, flightId: string): string | null {
  const me = ctx.state.flights.find((x) => x.id === flightId);
  // 這班機大約幾秒後會落地、需要機門：盤旋繞到離場點的時間＋進場約 30 秒
  const leadSec = (me ? holdExitEtaSec(ctx, me) : 0) + ARRIVAL_LEAD_AFTER_EXIT_SEC;
  let free = GATE_ORDER.filter((gid) => isGateAvailableFor(ctx, gid, flightId)).length;
  // 停著的班機若在落地前就會整備完、可以後推，這個機門也算「快有空位」（玩家要及時放行後推）
  for (const gid of GATE_ORDER) {
    const g = ctx.state.gates[gid];
    const occ = g.closed || g.reservedBy ? null : ctx.state.flights.find((x) => x.id === g.occupiedBy);
    if (!occ) continue;
    const left = occ.phase === 'TURNAROUND' ? Math.max(0, occ.phaseDuration - occ.phaseTimer) : occ.phase === 'READY_DEP' ? 0 : Infinity;
    if (left <= leadSec - GATE_DEPART_MARGIN_SEC) free++;
  }
  const committed = ctx.state.flights.filter(
    (o) =>
      o.id !== flightId &&
      o.isArrival &&
      o.assignedGate === null &&
      (o.phase === 'APPROACH' || o.phase === 'FINAL' || o.phase === 'GO_AROUND' || (o.phase === 'HOLDING' && o.pendingRunway !== null) || needsGate(o))
  ).length;
  // 剛下令、機師還在復誦（還沒生效）的放行也要算進去
  const pendingApproach = ctx.state.pendingCommands.filter((c) => c.flightId !== flightId && c.key.startsWith('approach:')).length;
  if (free > committed + pendingApproach) return null;
  return free === 0 ? '機門已滿' : '空機門都已有班機要停';
}

export function isRunwayOccupied(ctx: SimContext, excludeFlightId: string): boolean {
  return runwayOccupancy(ctx, excludeFlightId) !== null;
}

export type RunwayUse = 'landing' | 'lineup' | 'takeoff' | 'vacating';

export interface RunwayOccupancy {
  flight: Flight;
  use: RunwayUse;
  /** 預估還要幾秒淨空；進跑道待命的班機要等玩家放行，沒有估計值。 */
  etaSec: number | null;
}

const USE_ZH: Record<RunwayUse, string> = { landing: '落地滾行', lineup: '進跑道待命', takeoff: '起飛滾行', vacating: '脫離跑道' };

/** 跑道此刻被誰占著（跑道只有一條，09／27 是同一個跑道面）。沒人占用回傳 null。 */
export function runwayOccupancy(ctx: { state: { flights: Flight[] } }, excludeFlightId: string): RunwayOccupancy | null {
  for (const f of ctx.state.flights) {
    if (f.id === excludeFlightId) continue;
    const left = Math.max(0, f.phaseDuration - f.phaseTimer);
    if (f.phase === 'LANDING_ROLL') return { flight: f, use: 'landing', etaSec: left };
    if (f.phase === 'LINE_UP') return { flight: f, use: 'lineup', etaSec: null };
    if (f.phase === 'TAKEOFF_ROLL') return { flight: f, use: f.abortRoll || f.vacatingRunway ? 'vacating' : 'takeoff', etaSec: f.abortRoll || f.vacatingRunway ? 4 : left };
    // 剛脫離跑道、卡在出口排隊還沒離開跑道節點的班機
    if (f.phase === 'TAXI_IN' && f.isHoldingGround && f.currentTaxiNode !== null && GROUND_NODES[f.currentTaxiNode]?.kind === 'runway') {
      return { flight: f, use: 'vacating', etaSec: 4 };
    }
    // 中止起飛後正在脫離跑道
    if (f.vacatingRunway === true) return { flight: f, use: 'vacating', etaSec: 4 };
  }
  return null;
}

/** 一句話說明誰占著跑道、還要多久（玩家看得到拒絕的原因）。 */
export function describeOccupancy(o: RunwayOccupancy): string {
  const eta = o.etaSec === null ? '等放行' : `約 ${Math.max(1, Math.ceil(o.etaSec))} 秒淨空`;
  return `${o.flight.callsign} ${USE_ZH[o.use]}，${eta}`;
}

/** 從核准起飛到離地約占用跑道這麼久（秒）：復誦等待＋對正＋滾行。 */
export const RUNWAY_CONFLICT_SEC = 16;

/**
 * 有沒有進場機快到跑頭（來不及讓出跑道就會害它重飛）。
 * 09／27 是同一個跑道面，所以不分方向：任何一架快到跑頭的進場機都算。回傳最近的那一架。
 */
export function landingConflictSoon(ctx: SimContext, excludeFlightId: string): Flight | null {
  let best: Flight | null = null;
  let bestD = Infinity;
  for (const o of ctx.state.flights) {
    if (o.id === excludeFlightId || (o.phase !== 'FINAL' && o.phase !== 'APPROACH')) continue;
    const th = GROUND_NODES[o.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
    const d = distance(o.pos, th);
    if (d < ctx.tuning.finalCheckDistPx + ctx.tuning.approachSpeed * RUNWAY_CONFLICT_SEC && d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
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
