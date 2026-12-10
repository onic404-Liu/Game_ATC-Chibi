// 機門與跑道資源：機門指派、機門點選改派、跑道占用判斷。
import { AIRLINES, findGroundPath, GATE_AIRLINE, GATE_ORDER } from '../map';
import { Flight, GateId } from '../types';
import { SimContext } from './types';
import { selectFlight, getSelectedFlight } from './selection';
import { pushExchange, emitSound } from './radio';
import { spokenCallsign, spokenDigits } from './phraseology';

export function clickGatePill(ctx: SimContext, gateId: GateId): void {
  const gate = ctx.state.gates[gateId];
  if (gate.occupiedBy) {
    selectFlight(ctx, gate.occupiedBy);
    return;
  }
  const sel = getSelectedFlight(ctx);
  if (!sel) return;

  const canAssignGate =
    sel.isArrival &&
    (sel.phase === 'HOLDING' ||
      sel.phase === 'APPROACH' ||
      sel.phase === 'FINAL' ||
      sel.phase === 'LANDING_ROLL' ||
      sel.phase === 'TAXI_IN');
  if (!canAssignGate) return;

  // Release previous reservation
  if (sel.assignedGate && ctx.state.gates[sel.assignedGate].reservedBy === sel.id) {
    ctx.state.gates[sel.assignedGate].reservedBy = null;
  }
  sel.assignedGate = gateId;
  gate.reservedBy = sel.id;
  sel.isColorMatched = GATE_AIRLINE[gateId] === sel.airline;

  // If currently taxiing in, recalculate ground path cleanly
  if (sel.phase === 'TAXI_IN' && sel.currentTaxiNode) {
    const path = findGroundPath(sel.currentTaxiNode, gateId);
    sel.taxiPath = path.slice(1);
  }

  emitSound(ctx, 'click');
  const cs = spokenCallsign(sel.callsign);
  const gateNo = spokenDigits(gateId.replace('G', ''));
  pushExchange(ctx, {
    sender: 'GND',
    callsign: sel.callsign,
    tower: {
      text: `[GND] ${sel.callsign}，改派停靠 ${gateId}。`,
      spoken: `${cs}, taxi to gate ${gateNo}.`,
    },
    pilot: {
      text: `[${sel.callsign}] 復誦：停靠 ${gateId}。`,
      spoken: `Gate ${gateNo}, ${cs}.`,
    },
    action: `${sel.callsign} 改往 ${gateId}${sel.isColorMatched ? '（同色門）' : ''}`,
    tone: sel.isColorMatched ? 'success' : 'info',
  });
}

export function assignBestGate(ctx: SimContext, f: Flight): void {
  const home = AIRLINES[f.airline].homeGate;
  const canUse = (gid: GateId) => {
    const g = ctx.state.gates[gid];
    return g.occupiedBy === null && (g.reservedBy === null || g.reservedBy === f.id);
  };

  let chosen: GateId | null = null;
  if (canUse(home)) {
    chosen = home;
  } else {
    for (const gid of GATE_ORDER) {
      if (canUse(gid)) {
        chosen = gid;
        break;
      }
    }
    if (!chosen) {
      for (const gid of GATE_ORDER) {
        if (ctx.state.gates[gid].occupiedBy === null) {
          chosen = gid;
          break;
        }
      }
    }
  }

  if (f.assignedGate && ctx.state.gates[f.assignedGate].reservedBy === f.id) {
    ctx.state.gates[f.assignedGate].reservedBy = null;
  }
  f.assignedGate = chosen;
  if (chosen) {
    ctx.state.gates[chosen].reservedBy = f.id;
    f.isColorMatched = GATE_AIRLINE[chosen] === f.airline;
  }
}

export function hasGateOrOpening(ctx: SimContext, excludeFlightId: string): boolean {
  return GATE_ORDER.some((gid) => {
    const g = ctx.state.gates[gid];
    return g.occupiedBy === null || g.occupiedBy === excludeFlightId;
  });
}

export function isRunwayOccupied(ctx: SimContext, excludeFlightId: string): boolean {
  return ctx.state.flights.some(
    (f) => f.id !== excludeFlightId && (f.phase === 'LANDING_ROLL' || f.phase === 'TAKEOFF_ROLL' || f.vacatingRunway === true)
  );
}
