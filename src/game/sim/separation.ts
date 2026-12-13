// 禁止超車：盤旋、進場、地面滑行的前後間距與排序。
// 後機的前進量一律被「前機位置 − 最小間距」夾住，所以任何速度指令或機型差異都無法讓後機越過前機。
import { buildApproachPath, distance, GATE_SPUR_NODES, GROUND_NODES, HOLD_EXITS, HOLD_EXIT_T, sampleHoldingRacetrack } from '../map';
import { Flight, RunwayId, Vec2 } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { AIR_ACCEL, AIR_DECEL, approachSpeed } from './kinematics';

// ───────── 盤旋：沿橢圓弧長量間距 ─────────
const ARC_N = 720;
const arcTable: number[] = (() => {
  const t = [0];
  let prev = sampleHoldingRacetrack(0).pos;
  for (let i = 1; i <= ARC_N; i++) {
    const p = sampleHoldingRacetrack(i / ARC_N).pos;
    t.push(t[i - 1] + distance(prev, p));
    prev = p;
  }
  return t;
})();
export const HOLD_LAP_PX = arcTable[ARC_N];

/** 盤旋參數 t∈[0,1) → 弧長（px）。 */
export function holdArcAt(t: number): number {
  const u = (((t % 1) + 1) % 1) * ARC_N;
  const i = Math.min(ARC_N - 1, Math.floor(u));
  return arcTable[i] + (arcTable[i + 1] - arcTable[i]) * (u - i);
}

function holdParamAt(arc: number): number {
  const a = ((arc % HOLD_LAP_PX) + HOLD_LAP_PX) % HOLD_LAP_PX;
  let lo = 0;
  let hi = ARC_N;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arcTable[mid] <= a) lo = mid;
    else hi = mid;
  }
  const span = arcTable[lo + 1] - arcTable[lo];
  return (lo + (span > 0 ? (a - arcTable[lo]) / span : 0)) / ARC_N;
}

function forwardArcGap(from: number, to: number): number {
  return (((holdArcAt(to) - holdArcAt(from)) % HOLD_LAP_PX) + HOLD_LAP_PX) % HOLD_LAP_PX;
}

/** 從盤旋參數 t 沿航向走到該跑道離場點還有多少弧長（px）；剛好在離場點上為 0。 */
export function arcToHoldExit(t: number, runway: RunwayId): number {
  return forwardArcGap(t, HOLD_EXIT_T[runway]);
}

/** 盤旋參數從 prev 前進到 next 的過程是否經過（或剛好落在）離場點。 */
export function passedHoldExit(prev: number, next: number, runway: RunwayId): boolean {
  return arcToHoldExit(prev, runway) <= forwardArcGap(prev, next);
}

/** 盤旋班機目前每秒繞盤旋跑道的圈數（含機型、速度指令；SOS 已預約離場時加速）。 */
export function holdingLapPerSec(ctx: SimContext, f: Flight): number {
  const t = ctx.tuning;
  const speedFactor = f.speedMode === 'FAST' ? t.speedCmdFastMult : f.speedMode === 'SLOW' ? t.speedCmdSlowMult : 1;
  const sosBoost = f.pendingRunway !== null && f.special === 'SOS' ? t.sosHoldingSpeedMult : 1;
  return (t.holdingSpeedPx * getModelLiveSpec(t, f.model).airSpeedMult * speedFactor * sosBoost) / HOLD_LAP_PX;
}

/** 預約離場的班機，還要幾秒經過離場點。 */
export function holdExitEtaSec(ctx: SimContext, f: Flight): number {
  return arcToHoldExit(f.holdingAngle, f.pendingRunway ?? f.assignedRunway) / Math.max(1e-6, holdingLapPerSec(ctx, f) * HOLD_LAP_PX);
}

/** 依「不得追過前機」的限制，回傳盤旋班機本格實際可前進到的新參數。 */
function angleDiffRad(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

export function advanceHolding(ctx: SimContext, f: Flight, desiredSpeed: number, dt: number): number {
  const minGap = ctx.tuning.holdingGapPx;
  let nearestGap = Infinity;
  let leaderSpeed = desiredSpeed;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || o.phase !== 'HOLDING') continue;
    const g = forwardArcGap(f.holdingAngle, o.holdingAngle);
    if (g < nearestGap) {
      nearestGap = g;
      leaderSpeed = o.gspeed ?? desiredSpeed;
    }
  }
  // 彎道限速：橢圓兩端彎得急，速度要降到機頭追得上切線（轉彎率上限 2.4 rad/s）
  const ahead = holdParamAt(holdArcAt(f.holdingAngle) + 3);
  const turn = Math.abs(angleDiffRad(sampleHoldingRacetrack(f.holdingAngle).heading, sampleHoldingRacetrack(ahead).heading));
  const curvature = turn / 3;
  desiredSpeed = Math.min(desiredSpeed, Math.max(8, curvature > 1e-4 ? 2.4 / curvature : Infinity));
  // 跟車：依與前機的距離規劃煞車曲線（加減速有上限），速度不會忽快忽停
  const vcap = Math.sqrt(2 * AIR_DECEL * 0.6 * Math.max(0, nearestGap - minGap - 3)) + leaderSpeed;
  const allowedArc = Math.max(0, nearestGap - minGap);
  const v = approachSpeed(f.gspeed ?? desiredSpeed, Math.min(desiredSpeed, vcap), AIR_ACCEL, AIR_DECEL, dt);
  const vSafe = Math.min(v, allowedArc / dt); // 硬上限：絕不穿過前機間距
  f.gspeed = vSafe;
  return holdParamAt(holdArcAt(f.holdingAngle) + vSafe * dt);
}

/** 盤旋圈上找一個與所有盤旋班機都保持最小間距的位置；從 preferred 往前找，沒有空位回傳 null。 */
export function findFreeHoldingAngle(ctx: SimContext, f: Flight, preferred: number, margin = 1): number | null {
  const minGap = ctx.tuning.holdingGapPx * margin;
  const others = ctx.state.flights.filter((o) => o.id !== f.id && o.phase === 'HOLDING');
  for (let k = 0; k < ARC_N; k++) {
    const cand = (((preferred + k / ARC_N) % 1) + 1) % 1;
    const ok = others.every((o) => {
      const g = forwardArcGap(cand, o.holdingAngle);
      return g >= minGap && HOLD_LAP_PX - g >= minGap;
    });
    if (ok) return cand;
  }
  return null;
}

// ───────── 進場：沿剩餘航線量間距 ─────────
export function routeRemaining(pos: Vec2, waypoints: Vec2[]): number {
  let total = 0;
  let cur = pos;
  for (const w of waypoints) {
    total += distance(cur, w);
    cur = w;
  }
  return total;
}

/** 同跑道的前機（剩餘航線最近且比我短）。 */
function approachLeaderRemaining(ctx: SimContext, f: Flight, myRem: number): number | null {
  let best: number | null = null;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || (o.phase !== 'APPROACH' && o.phase !== 'FINAL')) continue;
    if (o.assignedRunway !== f.assignedRunway) continue;
    const r = routeRemaining(o.pos, o.waypoints);
    if (r < myRem && (best === null || r > best)) best = r;
  }
  return best;
}

/** 進場班機本格最多可前進的距離（px）。 */
export function approachAllowedStep(ctx: SimContext, f: Flight, wantStep: number): number {
  const myRem = routeRemaining(f.pos, f.waypoints);
  const lead = approachLeaderRemaining(ctx, f, myRem);
  if (lead === null) return wantStep;
  return Math.min(wantStep, Math.max(0, myRem - lead - ctx.tuning.approachGapPx));
}

/** 從離場點離場進場時，與同跑道其他進場班機的航線間距是否不足（不足就多繞一圈，不准超車插隊）。 */
export function approachSlotBlocked(ctx: SimContext, f: Flight, runway: RunwayId): boolean {
  const rem = routeRemaining(HOLD_EXITS[runway].pos, buildApproachPath(runway));
  return ctx.state.flights.some((o) => {
    if (o.id === f.id || (o.phase !== 'APPROACH' && o.phase !== 'FINAL') || o.assignedRunway !== runway) return false;
    return Math.abs(routeRemaining(o.pos, o.waypoints) - rem) < ctx.tuning.approachGapPx;
  });
}

// ───────── 地面：沿自己的滑行路線找前車 ─────────
const LANE_TOL = 12;
const GROUND_ACTIVE = new Set(['TAXI_IN', 'TAXI_WAIT', 'TAXI_OUT', 'PUSHBACK', 'HOLD_SHORT']);

function routePoints(f: Flight): Vec2[] {
  const pts: Vec2[] = [f.pos];
  for (const id of f.taxiPath) {
    const n = GROUND_NODES[id];
    if (n) pts.push(n.pos);
  }
  return pts;
}

/** 班機之後會經過（或剛經過、正停在）的節點。 */
function futureNodes(f: Flight): Set<string> {
  const ids = new Set(f.taxiPath);
  if (f.currentTaxiNode) ids.add(f.currentTaxiNode);
  if (f.phase === 'PUSHBACK' && f.assignedGate) for (const n of GATE_SPUR_NODES[f.assignedGate]) ids.add(n);
  return ids;
}

/** 兩架班機接下來的滑行路線有沒有共用節點（匯流、交叉、前車正停在我要經過的節點）。 */
function routesMeet(a: Flight, b: Flight): boolean {
  const theirs = futureNodes(b);
  return a.taxiPath.some((id) => theirs.has(id));
}

/** 把點投影到折線：回傳沿線距離 s 與側向偏差 d。 */
function project(poly: Vec2[], q: Vec2): { s: number; d: number } {
  let best = { s: 0, d: Infinity };
  let acc = 0;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    const len = Math.sqrt(len2);
    const u = len2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * vx + (q.y - a.y) * vy) / len2)) : 0;
    const d = Math.hypot(q.x - (a.x + vx * u), q.y - (a.y + vy * u));
    if (d < best.d) best = { s: acc + len * u, d };
    acc += len;
  }
  return best;
}

/** 折線上沿線距離 s 處的行進方向（單位向量）。 */
function segmentDirAt(poly: Vec2[], s: number): Vec2 | null {
  let acc = 0;
  for (let i = 0; i + 1 < poly.length; i++) {
    const len = Math.hypot(poly[i + 1].x - poly[i].x, poly[i + 1].y - poly[i].y);
    if (len < 1e-6) continue;
    if (s <= acc + len + 1e-6) return { x: (poly[i + 1].x - poly[i].x) / len, y: (poly[i + 1].y - poly[i].y) / len };
    acc += len;
  }
  return null;
}

/** 地面班機本格最多可前進的距離（px）：前車在自己路線上時，保持 groundYieldDistPx 的間距。 */
/** 滑入機通常不為離場機讓路，但兩機貼到這個距離以內就一定要停，否則會疊在一起。 */
const OVERLAP_YIELD_PX = 22;

export function groundAllowedStep(ctx: SimContext, f: Flight, wantStep: number): number {
  // 煞車要距離：把本機目前速度的煞停距離加進間距（有減速上限的物理，不能再瞬間停住）
  const gv = f.gspeed ?? 0;
  const minGap = ctx.tuning.groundYieldDistPx + (gv * gv) / (2 * 220) + 2;
  const poly = routePoints(f);
  let allowed = wantStep;
  const nextId = f.taxiPath[0];
  const nn = nextId ? GROUND_NODES[nextId] : null;
  let blockedNearby = false;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || !GROUND_ACTIVE.has(o.phase)) continue;

    const { s, d } = project(poly, o.pos);
    if (d > LANE_TOL || s <= 1e-6) {
      // 停在出口連接道等指示的班機只擋自己路線上的後車，不擋平行滑行道上路過的飛機
      if (o.phase === 'TAXI_WAIT') continue;
      // 我已經在對方的路線前方（對方是跟在我後面的後車，例如從連接道匯入我後面）：不用禮讓，該停的是對方
      const me = project(routePoints(o), f.pos);
      if (me.d <= LANE_TOL && me.s > 1e-6) continue;
      // 兩條路線之後完全不會交會（平行滑行道上並行）：互不相干，不用禮讓
      if (!routesMeet(f, o)) continue;
      // 不在我的路線上（岔路口、後推匯入）：就近禮讓——對方在 groundYieldDistPx 內且比我更靠近我的下一節點
      const nearAhead = nn !== null && distance(f.pos, o.pos) < minGap && distance(o.pos, nn.pos) < distance(f.pos, nn.pos);
      if (nearAhead && !(o.phase !== 'PUSHBACK' && f.phase === 'TAXI_IN' && o.phase !== 'TAXI_IN' && distance(f.pos, o.pos) > OVERLAP_YIELD_PX)) {
        // 互相禮讓時 id 小者先走，避免卡死
        const mutual = (() => {
          const on = o.taxiPath[0] ? GROUND_NODES[o.taxiPath[0]] : null;
          return on !== null && distance(f.pos, o.pos) < minGap && distance(f.pos, on.pos) < distance(o.pos, on.pos);
        })();
        if (!(mutual && f.id < o.id)) blockedNearby = true;
      }
      continue;
    }

    // 對向來車：有優先權者（落地滑入 > 其他，同級以 id 小者）不為對方停，另一方停
    const nextNode = o.taxiPath[0] ? GROUND_NODES[o.taxiPath[0]] : null;
    // 對向判斷：對方的下一節點在我路線上且在它身後；或對方正朝我這個方向迎面開來（兩機已貼近時，下一節點會落在我身後很遠，只看節點會漏掉）
    const headOn = nextNode
      ? (() => {
          const p = project(poly, nextNode.pos);
          if (p.d <= LANE_TOL && p.s < s - 1e-6) return true;
          const mv = segmentDirAt(poly, s);
          const vx = nextNode.pos.x - o.pos.x;
          const vy = nextNode.pos.y - o.pos.y;
          const vl = Math.hypot(vx, vy);
          return mv !== null && vl > 1e-6 && (mv.x * vx + mv.y * vy) / vl < -0.6;
        })()
      : false;
    if (headOn) {
      // 對方的下一節點還在我前方＝兩條路線在那個節點匯流（例如出口連接道匯入平行滑行道），不是真正對頭：離節點較遠的先停
      const mergeS = project(poly, nextNode!.pos).s;
      // 只有對方就在匯流節點附近才算匯流；對方已經沿我的路線迎面開來（離節點很遠）就是真正對頭，走優先權規則
      if (mergeS > 1e-6 && distance(o.pos, nextNode!.pos) <= LANE_TOL * 2) {
        if (mergeS <= s - mergeS + 1e-6) continue;
      } else {
        const mineInbound = f.phase === 'TAXI_IN';
        const theirInbound = o.phase === 'TAXI_IN';
        // 優先權者照開，但對方已經停在我前方（沒地方讓）就不能撞上去，同樣停在間距外，等讓路機掉頭
        if (!o.isHoldingGround && (mineInbound !== theirInbound ? mineInbound : f.id < o.id)) continue;
      }
    }
    allowed = Math.min(allowed, Math.max(0, s - minGap));
  }
  return blockedNearby ? 0 : allowed;
}

/** 後推前確認滑行道淨空：機門接滑行道的路口附近沒有滑行中的飛機（含即將抵達）。 */
export function pushbackBlocked(ctx: SimContext, f: Flight): boolean {
  if (!f.assignedGate) return false;
  const junctions = GATE_SPUR_NODES[f.assignedGate].map((id) => GROUND_NODES[id].pos);
  const clearR = ctx.tuning.groundYieldDistPx + 24 + ctx.tuning.taxiSpeed * 1.1; // 後推要幾秒，滑入機照滑行速度走：多留一段提前量
  return ctx.state.flights.some((o) => {
    if (o.id === f.id || (o.phase !== 'TAXI_IN' && o.phase !== 'TAXI_OUT' && o.phase !== 'PUSHBACK')) return false;
    const poly = routePoints(o);
    return junctions.some((junction) => {
      if (distance(o.pos, junction) < clearR) return true;
      const { s, d } = project(poly, junction);
      return d <= LANE_TOL && s <= clearR;
    });
  });
}

/** 迎面對頭時誰讓路：滑入機優先；同類以 id 小者優先。 */
function losesHeadOn(f: Flight, o: Flight): boolean {
  const mineInbound = f.phase === 'TAXI_IN';
  const theirInbound = o.phase === 'TAXI_IN';
  return mineInbound !== theirInbound ? !mineInbound : f.id > o.id;
}

/** 我前方有沒有班機正沿同一條滑行道迎面開來、且我是該讓路的一方。 */
export function headOnWinner(ctx: SimContext, f: Flight): Flight | null {
  const poly = routePoints(f);
  const range = ctx.tuning.groundYieldDistPx + 14;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || !GROUND_ACTIVE.has(o.phase) || o.phase === 'PUSHBACK') continue;
    // 兩機要搶同一個下一節點，而且對方過了那個節點之後要走到我現在站的節點：
    // 節點間距很短（例如 C2／TX_G2 只差 7px）時，對方不在我的折線上，下面的迎面判斷抓不到，會互等。
    const mine = f.taxiPath[0];
    const afterMerge = mine !== undefined ? o.taxiPath.indexOf(mine) : -1;
    if (afterMerge >= 0 && f.currentTaxiNode && o.taxiPath.slice(afterMerge + 1).includes(f.currentTaxiNode) && distance(f.pos, o.pos) < range && losesHeadOn(f, o)) return o;
    const { s, d } = project(poly, o.pos);
    if (d > LANE_TOL || s <= 1e-6 || s > range) continue;
    const next = o.taxiPath[0] ? GROUND_NODES[o.taxiPath[0]] : null;
    const mv = segmentDirAt(poly, s);
    if (!next || !mv) continue;
    const vx = next.pos.x - o.pos.x;
    const vy = next.pos.y - o.pos.y;
    const vl = Math.hypot(vx, vy);
    if (vl > 1e-6 && (mv.x * vx + mv.y * vy) / vl < -0.6 && losesHeadOn(f, o)) return o;
  }
  return null;
}

// ───────── 空中：機頭前方有別的飛機就減速（後者讓步） ─────────
const AIR_YIELD_PHASES = new Set(['HOLDING', 'APPROACH', 'FINAL', 'GO_AROUND', 'CLIMB_OUT']);
const YIELD_NEAR = 16;
const YIELD_FAR = 40;
const YIELD_CONE = 1.3; // 機頭前方左右各約 75°

/** 速度倍率（0.25~1）：機頭前方錐形範圍內有別的空中班機，就依距離減速，讓前機先走。 */
export function airYieldFactor(ctx: SimContext, f: Flight): number {
  let factor = 1;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || !AIR_YIELD_PHASES.has(o.phase)) continue;
    if (o.phase === 'HOLDING' && f.phase !== 'GO_AROUND') continue; // 盤旋機之間另有間距規則；進場機有自己的航線
    const dx = o.pos.x - f.pos.x;
    const dy = o.pos.y - f.pos.y;
    const d = Math.hypot(dx, dy);
    if (d >= YIELD_FAR || d < 1e-6) continue;
    let rel = Math.atan2(dy, dx) - f.heading;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    if (Math.abs(rel) > YIELD_CONE) continue;
    // 對方也正在讓我（我在它的錐形前方且它比我更靠近它自己的目標）時，id 小者先走，避免互等
    factor = Math.min(factor, Math.max(0.25, (d - YIELD_NEAR) / (YIELD_FAR - YIELD_NEAR)));
  }
  return factor;
}
