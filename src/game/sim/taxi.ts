// 地面滑行（含禮讓）與著陸滾行起點的衝突判斷。
import { distance, edgeSpeedMult, findGroundPath, GROUND_NODES } from '../map';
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
import {
  advanceAlongHeading,
  angleDiff,
  approachSpeed,
  LANDING_EXIT_SPEED,
  TAXI_ACCEL,
  TAXI_DECEL,
  TAXI_NODE_CAPTURE,
  TAXI_SLOW_TURN_ERR,
  TAXI_TURN_RATE,
  TAXI_TURN_SPEED,
  TOUCHDOWN_SPEED,
  turnToward,
} from './kinematics';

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

  const isFinal = f.taxiPath.length === 1;
  const dist = distance(f.pos, nextNode.pos);
  const bearing = Math.atan2(nextNode.pos.y - f.pos.y, nextNode.pos.x - f.pos.x);
  const err = Math.abs(angleDiff(f.heading, bearing));
  const taxiSpeed = ctx.tuning.taxiSpeed * getModelLiveSpec(ctx.tuning, f.model).taxiSpeedMult * edgeSpeedMult(f.currentTaxiNode, nextNodeId);

  // 目標速度：急轉彎要慢下來；最後一個節點要剛好停住；前車間距內要煞到停（都有減速上限，不會瞬間停）
  let want = taxiSpeed;
  if (err > TAXI_SLOW_TURN_ERR) want = Math.min(want, Math.max(4, Math.min(TAXI_TURN_SPEED, dist * TAXI_TURN_RATE * 0.5)));
  // 到路徑終點要剛好停住：用沿剩餘路徑的距離規劃減速，才來得及（最後一段太短時要提前煞車）
  let toEnd = dist;
  for (let i = 1; i < f.taxiPath.length; i++) {
    const a = GROUND_NODES[f.taxiPath[i - 1]];
    const b = GROUND_NODES[f.taxiPath[i]];
    if (a && b) toEnd += distance(a.pos, b.pos);
  }
  want = Math.min(want, Math.max(4, Math.sqrt(2 * 0.4 * TAXI_DECEL * toEnd)));
  const room = groundAllowedStep(ctx, f, Infinity); // 到前車間距邊界還有多遠
  const vcap = Number.isFinite(room) ? Math.sqrt(2 * TAXI_DECEL * Math.max(0, room)) : Infinity;
  const blocked = vcap < taxiSpeed * 0.2;
  f.isHoldingGround = blocked;
  f.holdSec = blocked ? f.holdSec + dt : 0;
  if (f.holdSec > TURN_AROUND_AFTER_SEC && headOnWinner(ctx, f)) turnAroundForOncoming(f);

  let v = approachSpeed(f.gspeed ?? 0, Math.min(want, vcap), TAXI_ACCEL, TAXI_DECEL, dt);
  if (v > vcap) v = vcap;
  f.gspeed = v;
  // 航向有角速度上限，位置只沿機頭方向前進（不倒退、不橫滑）
  f.heading = turnToward(f.heading, bearing, TAXI_TURN_RATE, dt);
  advanceAlongHeading(f.pos, f.heading, v * dt);

  const reach = isFinal ? Math.max(0.6, v * dt) : Math.max(TAXI_NODE_CAPTURE, v * dt);
  if (distance(f.pos, nextNode.pos) <= reach) {
    if (isFinal) f.pos = { ...nextNode.pos };
    f.currentTaxiNode = nextNodeId;
    f.taxiPath.shift();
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
  // 順風落地滾行拉長：觸地速度較低（五邊最後已依同一個倍數減速），跑道被占用得更久
  f.rollStretch = landingRollStretch(ctx, f.assignedRunway);
  f.rollFrom = { ...f.pos };
  f.rollS = 0;
  f.rollV0 = Math.max(f.gspeed ?? TOUCHDOWN_SPEED / f.rollStretch, 30);
  f.rollVE = Math.min(LANDING_EXIT_SPEED / f.rollStretch, f.rollV0 * 0.85);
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
