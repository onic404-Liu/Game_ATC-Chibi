// 地面滑行（含禮讓）與著陸滾行起點的衝突判斷。
import { edgeSpeedMult, findGroundPath, GROUND_NODES, lerpAngle } from '../map';
import { Flight } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { emitSound } from './radio';
import { addSmoke } from './effects';
import { awardLandingScore } from './scoring';
import { hasGateOrOpening, isRunwayOccupied } from './airportResources';
import { triggerGoAround } from './goAround';
import { groundAllowedStep, headOnWinner } from './separation';
import { landingGoAroundChance, landingRollStretch } from './wind';
import { nextRandom } from './rng';

/** 迎面對頭卡住這麼久，讓路的一方就掉頭退到剛經過的節點，改走另一條滑行道。 */
const TURN_AROUND_AFTER_SEC = 2;

function turnAroundForOncoming(f: Flight): void {
  const prev = f.currentTaxiNode;
  const next = f.taxiPath[0];
  const dest = f.phase === 'TAXI_IN' ? f.assignedGate : f.taxiTargetNode;
  if (!prev || !next || !dest || GROUND_NODES[prev]?.kind === 'runway') return;
  const alt = findGroundPath(prev, dest, false, new Set([next]));
  const ok = alt[alt.length - 1] === dest && alt.every((id, i) => i === 0 || GROUND_NODES[alt[i - 1]].neighbors.includes(id));
  if (!ok) return;
  f.taxiPath = alt;
  f.currentTaxiNode = next; // 現在走的是 next→prev 這一段（反方向）
  f.holdSec = 0;
}

export function stepGroundTaxi(ctx: SimContext, f: Flight, dt: number): void {
  const nextNodeId = f.taxiPath[0];
  if (!nextNodeId) return;
  const nextNode = GROUND_NODES[nextNodeId];
  if (!nextNode) {
    f.taxiPath.shift();
    return;
  }

  const dx = nextNode.pos.x - f.pos.x;
  const dy = nextNode.pos.y - f.pos.y;
  const dist = Math.hypot(dx, dy);
  const taxiSpeed = ctx.tuning.taxiSpeed * getModelLiveSpec(ctx.tuning, f.model).taxiSpeedMult * edgeSpeedMult(f.currentTaxiNode, nextNodeId);
  f.heading = lerpAngle(f.heading, Math.atan2(dy, dx), Math.min(1, dt * ctx.tuning.groundTurnRate));

  // 沿自己的滑行路線保持與前車的間距：不排隊超車，落地滑入對向來車優先
  const wantStep = taxiSpeed * dt;
  const cap = groundAllowedStep(ctx, f, Infinity);
  const stepDist = Math.min(wantStep, cap);
  f.isHoldingGround = stepDist < wantStep * 0.2;
  f.holdSec = f.isHoldingGround ? f.holdSec + dt : 0;
  if (f.holdSec > TURN_AROUND_AFTER_SEC && headOnWinner(ctx, f)) turnAroundForOncoming(f);
  if (stepDist <= 0) return;
  if (dist <= stepDist + Math.min(2, cap - stepDist)) {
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

  // 順風太大：落地距離不足，被迫重飛（機率隨順風增加；種子可重現）
  const goAroundChance = landingGoAroundChance(ctx, f.assignedRunway);
  if (goAroundChance > 0 && nextRandom(ctx) < goAroundChance) {
    triggerGoAround(ctx, f.id, false, '順風過大，落地距離不足');
    return;
  }

  const spec = getModelLiveSpec(ctx.tuning, f.model);
  f.phase = 'LANDING_ROLL';
  f.phaseTimer = 0;
  // 順風落地滾行時間變長，跑道被占用得更久
  f.rollStretch = landingRollStretch(ctx, f.assignedRunway);
  f.phaseDuration = Math.max(0.25, (spec.rollSec / ctx.tuning.landingRollSpeedMult) * f.rollStretch);
  f.altitude = 0;
  f.bankAngle = 0;
  f.statusText = '安全著陸 減速脫離跑道';

  for (let i = 0; i < 5; i++) {
    addSmoke(ctx, f.pos.x + (Math.random() - 0.5) * 14, f.pos.y + 8, '#f0f7ff');
  }
  emitSound(ctx, 'touchdown');
  awardLandingScore(ctx, f);
}
