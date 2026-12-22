// 地面滑行（含禮讓）與著陸滾行起點的衝突判斷。
import { distance, edgeSpeedMult, findGroundPath, GROUND_NODES } from '../map';
import { Flight } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { emitSound, pushRadio } from './radio';
import { spokenCallsign } from './phraseology';
import { addSmoke } from './effects';
import { awardLandingScore } from './scoring';
import { hasGateOrOpening, runwayOccupancy } from './airportResources';
import { triggerGoAround } from './goAround';
import { groundBlockage, headOnWinner, yieldsTo } from './separation';
import { landingGoAroundChance, landingRollStretch } from './wind';
import { nextRandom } from './rng';
import {
  advanceAlongHeading,
  angleDiff,
  approachSpeed,
  LANDING_EXIT_SPEED,
  TAXI_ACCEL,
  TAXI_DECEL,
  TAXI_CORNER_CAPTURE,
  TAXI_CORNER_MIN_ANGLE,
  TAXI_CORNER_SPEED,
  TAXI_CORNER_TANGENT,
  TAXI_NODE_CAPTURE,
  TAXI_MIN_TURN_RADIUS,
  TAXI_PIVOT_RATE,
  TAXI_SLOW_TURN_ERR,
  TAXI_TURN_RATE,
  TAXI_TURN_SPEED,
  TOUCHDOWN_SPEED,
  turnToward,
} from './kinematics';

/** 玩家叫停的班機最多待機這麼久（模擬秒），時間到自動繼續滑行，免得忘了解除而堵住滑行道。 */
export const STANDBY_MAX_SEC = 25;

/** 迎面對頭卡住這麼久，讓路的一方就掉頭退到剛經過的節點，改走另一條滑行道。 */
const TURN_AROUND_AFTER_SEC = 2;
/** 互等超過這麼久才算死鎖（讓正常的禮讓有時間自己解開）。 */
const DEADLOCK_AFTER_SEC = 4;
/** 目標方向和機頭差超過這個角度（近乎掉頭）就先原地轉過來再走：飛機只沿機頭前進，邊走邊掉頭會畫出大弧、開出道路外。 */
const PIVOT_ERR = 2.3;

const GROUND_PHASES = new Set(['TAXI_IN', 'TAXI_OUT', 'PUSHBACK', 'LANDING_ROLL', 'LINE_UP', 'HOLD_SHORT']);
/** 周圍這麼近內有別的地面班機就不用圓角。 */
const CORNER_CLEAR_PX = 60;

interface Detour {
  path: string[];
  /** true＝先掉頭退回剛經過的節點；false＝還沒進入對向那一段，直接從下一個節點改走別條路。 */
  reverse: boolean;
}

const edgeKey = (a: string, b: string): string => `${a}>${b}`;
const edgeKeys = (a: string, b: string): Set<string> => new Set([edgeKey(a, b), edgeKey(b, a)]);
const validPath = (alt: string[], dest: string): boolean => alt[alt.length - 1] === dest && alt.every((id, i) => i === 0 || GROUND_NODES[alt[i - 1]].neighbors.includes(id));

/**
 * 讓路改道：依序嘗試
 *  1. 退回剛經過的節點、改走不經過原下一節點的路；
 *  2. 退回剛經過的節點、改走不經過「這一段」的路（單線死巷如 C1↔HOLD_09，節點得從另一側的並行道 B 進入）；
 *  3. 還在跑道上（出口、中止起飛返回）沒法掉頭：從下一個節點起繞開對向那一段，改走並行道；
 *  4. 滑入機別無他路：退回剛經過的節點，讓對方先過去再重新進來。
 */
function detourFor(f: Flight): Detour | null {
  const prev = f.currentTaxiNode;
  const next = f.taxiPath[0];
  const dest = f.phase === 'TAXI_IN' ? f.assignedGate : f.taxiTargetNode;
  if (!prev || !next || !dest) return null;
  if (GROUND_NODES[prev]?.kind === 'runway') {
    const after = f.taxiPath[1];
    if (!after || next === dest) return null;
    const alt = findGroundPath(next, dest, false, new Set(), edgeKeys(next, after));
    return validPath(alt, dest) ? { path: alt, reverse: false } : null;
  }
  const viaOther = findGroundPath(prev, dest, false, new Set([next]));
  if (validPath(viaOther, dest)) return { path: viaOther, reverse: true };
  const viaSide = findGroundPath(prev, dest, false, new Set(), edgeKeys(prev, next));
  if (validPath(viaSide, dest) && viaSide.length > 1) return { path: viaSide, reverse: true };
  return f.phase === 'TAXI_IN' && GROUND_NODES[prev]?.kind !== 'gate' ? { path: [prev, ...f.taxiPath], reverse: true } : null;
}

function turnAroundForOncoming(f: Flight): void {
  const d = detourFor(f);
  if (!d) return;
  const next = f.taxiPath[0];
  f.taxiPath = d.path;
  if (d.reverse) f.currentTaxiNode = next; // 現在走的是 next→prev 這一段（反方向）
  f.holdSec = 0;
}

/** 從 f 出發沿「被誰擋住」往下追，繞回 f 就是互等死鎖，回傳整圈的班機；不是環就回傳 null。 */
function waitCycle(ctx: SimContext, f: Flight): Flight[] | null {
  const chain = [f];
  let cur = f;
  for (let i = 0; i < 8; i++) {
    const b = cur.groundBlockerId ? ctx.state.flights.find((o) => o.id === cur.groundBlockerId) : undefined;
    if (!b || !b.isHoldingGround) return null;
    if (b === f) return chain;
    if (chain.includes(b)) return null;
    chain.push(b);
    cur = b;
  }
  return null;
}

/**
 * 互等死鎖（A 等 B、B 等 A，或更長的圈）：不管幾何上算不算「迎面」，圈裡優先權最低、而且有路可退的那一架退回剛經過的節點改道。
 * 其餘班機各自等自己的前車，這一架讓開後整圈就鬆開。
 */
function resolveWaitCycle(ctx: SimContext, f: Flight): void {
  const cycle = waitCycle(ctx, f);
  if (!cycle) return;
  const actor = cycle.sort((a, b) => (yieldsTo(a, b) ? -1 : 1)).find((m) => m.holdSec > DEADLOCK_AFTER_SEC && detourFor(m));
  if (actor === f) turnAroundForOncoming(f);
}

/** 結束待機。auto＝時間到自動繼續（有無線電通報）。 */
export function endStandby(ctx: SimContext, f: Flight, auto: boolean): void {
  f.standby = false;
  f.standbySec = 0;
  f.statusText = f.phase === 'TAXI_OUT' ? `滑向 RWY ${f.assignedRunway} 等待線` : f.assignedGate ? `滑行前往 ${f.assignedGate}` : '繼續滑行';
  if (auto) {
    pushRadio(
      ctx,
      'GND',
      `[GND] ${f.callsign} 待機時間到，自動繼續滑行。`,
      `${spokenCallsign(f.callsign)}, continue taxi.`,
      'info'
    );
  }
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
  const taxiSpeed = ctx.tuning.taxiSpeed * getModelLiveSpec(ctx.tuning, f.model).taxiSpeedMult * edgeSpeedMult(f.currentTaxiNode, nextNodeId);
  // 轉角圓角：快到轉角（切線長內）就改瞄出彎那一段上的切點，機頭沿圓弧慢慢轉過去，不在節點上原地打轉
  const corner = cornerAhead(ctx, f, nextNode.pos);
  const cornering = corner !== null && dist <= corner.tangent;
  const aim = cornering ? { x: nextNode.pos.x + Math.cos(corner.outBearing) * corner.tangent, y: nextNode.pos.y + Math.sin(corner.outBearing) * corner.tangent } : nextNode.pos;
  const bearing = Math.atan2(aim.y - f.pos.y, aim.x - f.pos.x);
  const err = Math.abs(angleDiff(f.heading, bearing));

  // 目標速度：急轉彎要慢下來；最後一個節點要剛好停住；前車間距內要煞到停（都有減速上限，不會瞬間停）
  let want = taxiSpeed;
  if (corner) want = Math.min(want, TAXI_CORNER_SPEED + 1.5 * Math.max(0, dist - corner.tangent));
  else if (err > TAXI_SLOW_TURN_ERR) want = Math.min(want, Math.max(4, Math.min(TAXI_TURN_SPEED, dist * TAXI_TURN_RATE * 0.5)));
  // 到路徑終點要剛好停住：用沿剩餘路徑的距離規劃減速，才來得及（最後一段太短時要提前煞車）
  let toEnd = dist;
  for (let i = 1; i < f.taxiPath.length; i++) {
    const a = GROUND_NODES[f.taxiPath[i - 1]];
    const b = GROUND_NODES[f.taxiPath[i]];
    if (a && b) toEnd += distance(a.pos, b.pos);
  }
  want = Math.min(want, Math.max(4, Math.sqrt(2 * 0.4 * TAXI_DECEL * toEnd)));
  if (err > PIVOT_ERR) want = 0;
  if (f.standby) {
    f.standbySec = (f.standbySec ?? 0) + dt;
    if (f.standbySec > STANDBY_MAX_SEC) {
      endStandby(ctx, f, true);
    } else {
      want = 0;
      f.statusText = `原地待機（${Math.max(0, Math.ceil(STANDBY_MAX_SEC - f.standbySec))} 秒後自動繼續）`;
    }
  }
  const { allowed: room, blocker } = groundBlockage(ctx, f, Infinity); // 到前車間距邊界還有多遠、是誰擋著
  f.groundBlockerId = blocker?.id ?? null;
  const vcap = Number.isFinite(room) ? Math.sqrt(2 * TAXI_DECEL * Math.max(0, room)) : Infinity;
  const blocked = vcap < taxiSpeed * 0.2;
  // 待機中的班機是玩家刻意停的：不算被擋住，不掉頭、不參與死鎖處理（後面的班機照常禮讓它）
  f.isHoldingGround = blocked && !f.standby;
  f.holdSec = f.isHoldingGround ? f.holdSec + dt : 0;
  if (f.standby) {
    // 不處理迎面與互等
  } else if (f.holdSec > TURN_AROUND_AFTER_SEC && headOnWinner(ctx, f)) turnAroundForOncoming(f);
  else if (f.holdSec > DEADLOCK_AFTER_SEC) resolveWaitCycle(ctx, f);

  let v = approachSpeed(f.gspeed ?? 0, Math.min(want, vcap), TAXI_ACCEL, TAXI_DECEL, dt);
  if (v > vcap) v = vcap;
  f.gspeed = v;
  // 航向有角速度上限（≈ 速度 ÷ 最小轉彎半徑），位置只沿機頭方向前進（不倒退、不橫滑）。近乎掉頭只能原地旋轉，但要慢慢轉
  const turnRate = err > PIVOT_ERR ? TAXI_PIVOT_RATE : corner ? Math.min(TAXI_TURN_RATE, Math.max(0.6, v / TAXI_MIN_TURN_RADIUS)) : TAXI_TURN_RATE;
  f.heading = turnToward(f.heading, bearing, turnRate, dt);
  advanceAlongHeading(f.pos, f.heading, v * dt);

  const reach = isFinal ? Math.max(0.6, v * dt) : Math.max(corner ? TAXI_CORNER_CAPTURE : TAXI_NODE_CAPTURE, v * dt);
  if (distance(f.pos, nextNode.pos) <= reach) {
    if (isFinal) f.pos = { ...nextNode.pos };
    f.currentTaxiNode = nextNodeId;
    f.taxiPath.shift();
  }
}

interface CornerInfo {
  /** 開始轉彎的距離（離轉角節點，px）。 */
  tangent: number;
  /** 出彎後的行進方向。 */
  outBearing: number;
}

/** 下一個節點是明顯轉角（路徑還有下一段）時，回傳圓角參數；否則 null（照直線走、靠近節點就換下一個）。 */
function cornerAhead(ctx: SimContext, f: Flight, nextPos: { x: number; y: number }): CornerInfo | null {
  // 附近有別的地面班機（正在禮讓、迎面、改道）時一律照一般方式處理：圓角只用在順暢通行的時候，不影響讓路與掉頭判斷
  if (f.holdSec > 0 || f.standby || ctx.state.flights.some((o) => o.id !== f.id && GROUND_PHASES.has(o.phase) && distance(o.pos, f.pos) < CORNER_CLEAR_PX)) return null;
  // 只有已經走在「上一個節點→下一個節點」這一段路上才用圓角；剛掉頭、改道、起步時位置不在這一段上，照一般方式先對準再走

  const afterId = f.taxiPath[1];
  const after = afterId ? GROUND_NODES[afterId] : undefined;
  const prev = f.currentTaxiNode ? GROUND_NODES[f.currentTaxiNode] : undefined;
  if (!after || !prev) return null;
  const ux = nextPos.x - prev.pos.x;
  const uy = nextPos.y - prev.pos.y;
  const len2 = ux * ux + uy * uy || 1;
  const along = ((f.pos.x - prev.pos.x) * ux + (f.pos.y - prev.pos.y) * uy) / len2;
  const lateral = Math.abs((f.pos.x - prev.pos.x) * uy - (f.pos.y - prev.pos.y) * ux) / Math.sqrt(len2);
  if (lateral > 5 || along < -0.05 || along > 1.05) return null;
  const inB = Math.atan2(nextPos.y - prev.pos.y, nextPos.x - prev.pos.x);
  if (Math.abs(angleDiff(f.heading, inB)) > 0.5) return null; // 機頭沒順著這一段走（剛掉頭、改道）：照一般方式先對準
  const outB = Math.atan2(after.pos.y - nextPos.y, after.pos.x - nextPos.x);
  const theta = Math.abs(angleDiff(inB, outB));
  if (theta < TAXI_CORNER_MIN_ANGLE || theta > 2.6) return null;
  const segIn = distance(prev.pos, nextPos);
  const segOut = distance(nextPos, after.pos);
  const tangent = Math.max(TAXI_NODE_CAPTURE, Math.min(TAXI_CORNER_TANGENT, segIn * 0.45, segOut * 0.45));
  return { tangent, outBearing: outB };
}

export function beginLandingRoll(ctx: SimContext, f: Flight): void {
  // Final conflict checks at touchdown!
  const busy = runwayOccupancy(ctx, f.id);
  if (busy) {
    triggerGoAround(ctx, f.id, false, busy.use === 'lineup' ? '跑道上有班機待命' : '跑道尚未淨空');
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
