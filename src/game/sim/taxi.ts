// 地面滑行（含禮讓）與著陸滾行起點的衝突判斷。
import { distance, GROUND_NODES, lerpAngle } from '../map';
import { Flight } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { emitSound } from './radio';
import { addSmoke } from './effects';
import { awardLandingScore } from './scoring';
import { hasGateOrOpening, isRunwayOccupied } from './airportResources';
import { triggerGoAround } from './goAround';

export function stepGroundTaxi(ctx: SimContext, f: Flight, dt: number, isPriorityInbound: boolean): void {
  const nextNodeId = f.taxiPath[0];
  if (!nextNodeId) return;
  const nextNode = GROUND_NODES[nextNodeId];
  if (!nextNode) {
    f.taxiPath.shift();
    return;
  }

  // Automatic yielding check (TAXI_IN always has priority over TAXI_OUT)
  const blocked = ctx.state.flights.some((other) => {
    if (other.id === f.id) return false;
    if (other.phase !== 'TAXI_IN' && other.phase !== 'TAXI_OUT' && other.phase !== 'PUSHBACK') return false;
    if (isPriorityInbound && other.phase !== 'TAXI_IN') return false; // TAXI_IN never yields to TAXI_OUT

    const distToOther = distance(f.pos, other.pos);
    const otherDistToNext = distance(other.pos, nextNode.pos);
    return distToOther < ctx.tuning.groundYieldDistPx && otherDistToNext < distance(f.pos, nextNode.pos);
  });

  if (blocked) {
    f.isHoldingGround = true;
    return;
  }
  f.isHoldingGround = false;

  const dx = nextNode.pos.x - f.pos.x;
  const dy = nextNode.pos.y - f.pos.y;
  const dist = Math.hypot(dx, dy);
  const taxiSpeed = ctx.tuning.taxiSpeed * getModelLiveSpec(ctx.tuning, f.model).taxiSpeedMult;
  f.heading = lerpAngle(f.heading, Math.atan2(dy, dx), Math.min(1, dt * ctx.tuning.groundTurnRate));

  const stepDist = taxiSpeed * dt;
  if (dist <= stepDist + 2) {
    f.pos = { ...nextNode.pos };
    f.currentTaxiNode = nextNodeId;
    f.taxiPath.shift();
  } else {
    f.pos.x += (dx / dist) * stepDist;
    f.pos.y += (dy / dist) * stepDist;
  }
}

export function beginLandingRoll(ctx: SimContext, f: Flight): void {
  // Final conflict checks at touchdown!
  if (isRunwayOccupied(ctx, f.id)) {
    triggerGoAround(ctx, f.id, false, '跑道尚未淨空');
    return;
  }
  if (!hasGateOrOpening(ctx, f.id)) {
    triggerGoAround(ctx, f.id, false, '停機坪 4 門已滿');
    return;
  }

  const spec = getModelLiveSpec(ctx.tuning, f.model);
  f.phase = 'LANDING_ROLL';
  f.phaseTimer = 0;
  f.phaseDuration = Math.max(0.25, spec.rollSec / ctx.tuning.landingRollSpeedMult);
  f.altitude = 0;
  f.bankAngle = 0;
  f.statusText = '安全著陸 減速脫離跑道';

  for (let i = 0; i < 5; i++) {
    addSmoke(ctx, f.pos.x + (Math.random() - 0.5) * 14, f.pos.y + 8, '#f0f7ff');
  }
  emitSound(ctx, 'touchdown');
  awardLandingScore(ctx, f);
}
