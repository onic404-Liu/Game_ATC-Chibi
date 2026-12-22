// 禁止超車：盤旋、進場、地面滑行的前後間距與排序。
// 後機的前進量一律被「前機位置 − 最小間距」夾住，所以任何速度指令或機型差異都無法讓後機越過前機。
import { buildApproachPath, distance, GATE_SPUR_NODES, GROUND_NODES, HOLD_EXITS, HOLD_EXIT_T, sampleHoldingRacetrack } from '../map';
import { Flight, RunwayId, Vec2 } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { AIR_ACCEL, AIR_DECEL, approachSpeed } from './kinematics';
import { isPriorityArrival } from './special';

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

export function holdParamAt(arc: number): number {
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
  const sosBoost = f.pendingRunway !== null && isPriorityArrival(f) ? t.sosHoldingSpeedMult : 1;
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
  let vSafe = Math.min(v, allowedArc / dt); // 硬上限：絕不穿過前機間距
  // 剛離場的進場機、剛併入的飛入／重飛機比盤旋機慢：後面的盤旋機照跟車規則跟在後面（速度不超過前機加上煞得住的速度），不可追上去重疊
  const hx = Math.cos(f.heading);
  const hy = Math.sin(f.heading);
  for (const o of ctx.state.flights) {
    if ((o.phase !== 'APPROACH' && o.phase !== 'GO_AROUND' && o.phase !== 'RADAR_INBOUND') || o.id === f.id) continue;
    const dx = o.pos.x - f.pos.x;
    const dy = o.pos.y - f.pos.y;
    const d = Math.hypot(dx, dy);
    if (d > AIR_MIN_SEP + 60 || dx * hx + dy * hy <= 0) continue; // 只管在我前方的
    // 只管同向的（在我前面同一條路上走得比較慢）；迎面或交叉的由飛入／重飛機自己讓，否則兩邊互等會卡死
    if (Math.abs(Math.atan2(Math.sin(o.heading - f.heading), Math.cos(o.heading - f.heading))) > 1.0) continue;
    const cap = Math.sqrt(2 * AIR_DECEL * 0.6 * Math.max(0, d - AIR_MIN_SEP)) + (o.gspeed ?? 0) * 0.9;
    vSafe = Math.min(vSafe, cap);
  }
  f.gspeed = vSafe;
  const nextT = holdParamAt(holdArcAt(f.holdingAngle) + vSafe * dt);
  if (airHardBlocked(ctx, f, sampleHoldingRacetrack(nextT).pos)) {
    f.gspeed = 0;
    f.holdSec = (f.holdSec ?? 0) + dt; // 互卡計時：超過 8 秒 airHardBlocked 就放行，不會永遠互相擋住
    return f.holdingAngle;
  }
  f.holdSec = Math.max(0, (f.holdSec ?? 0) - dt * 0.5);
  return nextT;
}

/** 盤旋圈上找一個與所有盤旋班機都保持最小間距的位置；從 preferred 往前找，沒有空位回傳 null。 */
export function findFreeHoldingAngle(ctx: SimContext, f: Flight, preferred: number, margin = 1, maxArcPx = HOLD_LAP_PX): number | null {
  const minGap = ctx.tuning.holdingGapPx * margin;
  const steps = Math.min(ARC_N, Math.ceil((ARC_N * maxArcPx) / HOLD_LAP_PX));
  const others = ctx.state.flights.filter((o) => o.id !== f.id && o.phase === 'HOLDING');
  for (let k = 0; k < steps; k++) {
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

/** 對方的行進方向和我的路線在 s 處同向。 */
function sameDirection(poly: Vec2[], s: number, o: Flight): boolean {
  const mv = segmentDirAt(poly, s);
  const next = o.taxiPath[0] ? GROUND_NODES[o.taxiPath[0]] : null;
  if (!mv || !next) return false;
  const vx = next.pos.x - o.pos.x;
  const vy = next.pos.y - o.pos.y;
  const vl = Math.hypot(vx, vy);
  return vl > 1e-6 && (mv.x * vx + mv.y * vy) / vl > 0.3;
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

// ───────── 地面：緊密路口群（C2/TX_G2/WAIT_C2 這類節點間距比機身還小的路口） ─────────
/** 節點間距在這個距離內的非跑道節點視為同一個路口群。 */
const JUNCTION_LINK_PX = 32;
/** 班機離路口群任一節點這麼近就算已經在路口裡。 */
const JUNCTION_INSIDE_PX = 16;
/** 讓路的班機要停在離自己下一節點這麼遠的地方（路口群外，留半個機身）。 */
const JUNCTION_STOP_PX = 34;

const JUNCTION_OF: Record<string, string[]> = (() => {
  const ids = Object.keys(GROUND_NODES).filter((id) => GROUND_NODES[id].kind !== 'runway' && GROUND_NODES[id].kind !== 'gate');
  const group = new Map<string, string[]>();
  for (const id of ids) group.set(id, [id]);
  for (const a of ids) for (const b of ids) {
    if (a >= b || distance(GROUND_NODES[a].pos, GROUND_NODES[b].pos) > JUNCTION_LINK_PX) continue;
    const merged = [...new Set([...group.get(a)!, ...group.get(b)!])];
    for (const m of merged) group.set(m, merged);
  }
  const out: Record<string, string[]> = {};
  for (const [id, g] of group) if (g.length > 1) out[id] = g;
  return out;
})();

function nearestJunctionDist(pos: Vec2, nodes: string[]): number {
  return Math.min(...nodes.map((id) => distance(pos, GROUND_NODES[id].pos)));
}

/**
 * 緊密路口群的先來後到：兩架班機要進同一個路口群時，已經在裡面的先走；都還在外面就比誰離自己的下一節點近，一樣近比讓路優先權。
 * 幾何式的「誰比較靠近節點」在節點只差幾 px 時會來回翻轉，兩架一起衝進去疊在一起；這裡的先後次序一旦決定就不會翻（後到者停在群外，先到者離開前不動）。
 * 回傳我必須讓對方時可以前進的距離；不用讓就回傳 null。
 */
function junctionRoom(f: Flight, o: Flight): number | null {
  const next = f.taxiPath[0];
  const group = next ? JUNCTION_OF[next] : undefined;
  if (!group) return null;
  // 剛脫離跑道的班機不能停在跑道上等（跑道被佔著，起飛的班機就出不去，整個滑行道會互相等成死結）
  if (f.currentTaxiNode && GROUND_NODES[f.currentTaxiNode]?.kind === 'runway') return null;
  if (nearestJunctionDist(f.pos, group) <= JUNCTION_INSIDE_PX) return null;
  const onext = o.taxiPath[0];
  const oInside = nearestJunctionDist(o.pos, group) <= JUNCTION_INSIDE_PX;
  if (!oInside && !(onext && JUNCTION_OF[onext] === group)) return null;
  const df = distance(f.pos, GROUND_NODES[next].pos);
  if (!oInside) {
    const od = distance(o.pos, GROUND_NODES[onext].pos);
    if (od > df + 2 || (Math.abs(od - df) <= 2 && !yieldsTo(f, o))) return null;
  }
  return Math.max(0, df - JUNCTION_STOP_PX);
}

export function groundAllowedStep(ctx: SimContext, f: Flight, wantStep: number): number {
  return groundBlockage(ctx, f, wantStep).allowed;
}

/** 地面本格最多可前進的距離，以及把距離壓得最小的那架班機（沒人擋＝null）；死鎖偵測靠「誰在等誰」。 */
export function groundBlockage(ctx: SimContext, f: Flight, wantStep: number): { allowed: number; blocker: Flight | null } {
  // 煞車要距離：把本機目前速度的煞停距離加進間距（有減速上限的物理，不能再瞬間停住）
  const gv = f.gspeed ?? 0;
  const minGap = ctx.tuning.groundYieldDistPx + (gv * gv) / (2 * 220) + 2;
  const poly = routePoints(f);
  let allowed = wantStep;
  const nextId = f.taxiPath[0];
  const nn = nextId ? GROUND_NODES[nextId] : null;
  let blockedNearby: Flight | null = null;
  let blocker: Flight | null = null;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || !GROUND_ACTIVE.has(o.phase)) continue;

    const { s, d } = project(poly, o.pos);
    // 路口群的先後：停在群外等先到的班機（同向的前車由下面的跟車規則管，不用在群外停下來等它清空）
    const jr = junctionRoom(f, o);
    if (jr !== null && !(d <= LANE_TOL && s > 1e-6 && sameDirection(poly, s, o))) {
      if (jr < allowed) blocker = o;
      allowed = Math.min(allowed, jr);
    }
    if (d > LANE_TOL || s <= 1e-6) {
      // 停在出口連接道等指示的班機只擋自己路線上的後車，不擋平行滑行道上路過的飛機
      if (o.phase === 'TAXI_WAIT') continue;
      // 我已經在對方的路線前方（對方是跟在我後面的後車，例如從連接道匯入我後面）：不用禮讓，該停的是對方
      const theirPoly = routePoints(o);
      const me = project(theirPoly, f.pos);
      if (me.d <= LANE_TOL && me.s > 1e-6) {
        // 我在對方路線的前方：多半是對方跟在我後面（同向，該停的是對方）；但如果我的下一節點是對方剛離開的節點，
        // 或對方經過我的下一節點後要走到我剛離開的節點，就是迎面而來。兩邊都以為該停的是對方就會對撞，讓路優先權低的那一方要在間距外停下
        const mineNext = f.taxiPath[0];
        const after = mineNext ? o.taxiPath[o.taxiPath.indexOf(mineNext) + 1] : undefined;
        const opposed = mineNext !== undefined && (mineNext === o.currentTaxiNode || (o.taxiPath.includes(mineNext) && after !== undefined && after === f.currentTaxiNode));
        if (!opposed || !yieldsTo(f, o)) continue;
        const room = Math.max(0, distance(f.pos, o.pos) - minGap);
        if (room < allowed) blocker = o;
        allowed = Math.min(allowed, room);
        continue;
      }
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
        if (!(mutual && f.id < o.id)) blockedNearby = o;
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
      // 但匯流之後我要走的下一節點正是對方剛離開的節點，兩機在匯流點之後走同一段路的相反方向，那還是對頭
      const afterMerge = f.taxiPath[f.taxiPath.indexOf(o.taxiPath[0]) + 1];
      const opposedAfterMerge = afterMerge !== undefined && afterMerge === o.currentTaxiNode;
      if (mergeS > 1e-6 && !opposedAfterMerge && distance(o.pos, nextNode!.pos) <= LANE_TOL * 2) {
        if (mergeS <= s - mergeS + 1e-6) continue;
      } else {
        const mineInbound = f.phase === 'TAXI_IN';
        const theirInbound = o.phase === 'TAXI_IN';
        // 優先權者照開，但對方已經停在我前方（沒地方讓）就不能撞上去，同樣停在間距外，等讓路機掉頭
        // 對方原地不動（例如正在原地轉向）也算「停在前方」，優先權者不可硬開進去，否則會疊在同一點互卡
        if (!o.isHoldingGround && (o.gspeed ?? 0) > STOPPED_SPEED && (mineInbound !== theirInbound ? mineInbound : f.id < o.id)) continue;
      }
    }
    const room = Math.max(0, s - minGap);
    if (room < allowed) blocker = o;
    allowed = Math.min(allowed, room);
  }
  return blockedNearby ? { allowed: 0, blocker: blockedNearby } : { allowed, blocker };
}

/** 後推前確認滑行道淨空：機門接滑行道的路口附近沒有滑行中的飛機（含即將抵達）。 */
export function pushbackBlocked(ctx: SimContext, f: Flight): boolean {
  if (!f.assignedGate) return false;
  const junctions = GATE_SPUR_NODES[f.assignedGate].map((id) => GROUND_NODES[id].pos);
  const clearR = ctx.tuning.groundYieldDistPx + 24 + ctx.tuning.taxiSpeed * 1.1; // 後推要幾秒，滑入機照滑行速度走：多留一段提前量
  return ctx.state.flights.some((o) => {
    if (o.id === f.id) return false;
    // 在出口連接道等指示的班機隨時會收到滑行許可衝進路口：離路口太近就先別後推
    if (o.phase === 'TAXI_WAIT') return junctions.some((junction) => distance(o.pos, junction) < clearR);
    if (o.phase !== 'TAXI_IN' && o.phase !== 'TAXI_OUT' && o.phase !== 'PUSHBACK') return false;
    const poly = routePoints(o);
    return junctions.some((junction) => {
      if (distance(o.pos, junction) < clearR) return true;
      const { s, d } = project(poly, junction);
      return d <= LANE_TOL && s <= clearR;
    });
  });
}

/** 讓路優先權：落地滑入優先，其餘以 id 小者優先。a 比 b 更該讓就回傳 true。 */
export function yieldsTo(a: Flight, b: Flight): boolean {
  const aIn = a.phase === 'TAXI_IN';
  const bIn = b.phase === 'TAXI_IN';
  return aIn !== bIn ? !aIn : a.id > b.id;
}

const losesHeadOn = yieldsTo;
/** 地速低於這個值就當作停住。 */
const STOPPED_SPEED = 3;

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
const AIR_YIELD_PHASES = new Set(['HOLDING', 'RADAR_INBOUND', 'APPROACH', 'FINAL', 'GO_AROUND', 'CLIMB_OUT']);
const YIELD_NEAR = 18;
const YIELD_FAR = 44;
/** 硬性保護：任兩架空中班機這一格之後不可靠近到這個距離以內（最後一道防線，正常情況由減速避讓處理）。 */
export const AIR_HARD_SEP = 20;

/** 這架飛機移到 next 之後，會不會比 AIR_HARD_SEP 更靠近別的空中班機（而且是在靠近中）。 */
export function airHardBlocked(ctx: SimContext, f: Flight, next: Vec2): boolean {
  // 互卡超過 8 秒：寧可慢慢錯開也不要永遠停在空中。先放寬 1.5px（以 18.5px 擦過去），40 秒還擠不開才完全放行
  const stalled = f.holdSec ?? 0;
  // 例外：飛入中的新班機不放行——前面等跑道的進場機不會因為它而更慢，等到對方走開即可（不會形成互等）
  if (stalled > 40 && f.phase !== 'RADAR_INBOUND') return false;
  const hardSep = stalled > 8 ? AIR_HARD_SEP - 1.5 : AIR_HARD_SEP;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || !AIR_YIELD_PHASES.has(o.phase)) continue;
    // 進場／五邊的飛機有自己的間距規則；重飛機剛離地時跟它們貼得近是正常的，這裡只擋「進場機 vs 盤旋機」與盤旋圈上的互撞
    const onFinalLeg = (p: string): boolean => p === 'APPROACH' || p === 'FINAL';
    const joining = (p: string): boolean => p === 'HOLDING' || p === 'RADAR_INBOUND'; // 飛入中的新班機也要讓開正在進場的班機
    if ((onFinalLeg(o.phase) && !joining(f.phase)) || (onFinalLeg(f.phase) && !joining(o.phase))) continue;
    const dNext = Math.hypot(o.pos.x - next.x, o.pos.y - next.y);
    if (dNext >= hardSep) continue;
    // 已經貼在一起的：只要這一步讓距離變大就放行，否則永遠分不開
    if (dNext < Math.hypot(o.pos.x - f.pos.x, o.pos.y - f.pos.y) - 1e-6) return true;
  }
  return false;
}

/** 空中任兩架班機的最小淨距（世界像素）：機身約 30px 寬，小於這個就會在畫面上疊在一起。 */
export const AIR_MIN_SEP = 30;
const PREDICT_SEC = [0.5, 1, 1.5, 2, 2.5, 3];
const YIELD_CONE = 1.3; // 機頭前方左右各約 75°

/** 速度倍率（0.25~1）：機頭前方錐形範圍內有別的空中班機，就依距離減速，讓前機先走。 */
export function airYieldFactor(ctx: SimContext, f: Flight): number {
  let factor = 1;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || !AIR_YIELD_PHASES.has(o.phase)) continue;
    if (o.phase === 'HOLDING' && (f.phase !== 'GO_AROUND' || (o.gspeed ?? 0) < 2)) continue; // 盤旋機之間另有間距規則；進場機有自己的航線
    const dx = o.pos.x - f.pos.x;
    const dy = o.pos.y - f.pos.y;
    const d = Math.hypot(dx, dy);
    if (d >= YIELD_FAR || d < 1e-6) continue;
    let rel = Math.atan2(dy, dx) - f.heading;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const sameWay = Math.abs(Math.atan2(Math.sin(o.heading - f.heading), Math.cos(o.heading - f.heading))) < 1.2;
    if (Math.abs(rel) > YIELD_CONE) {
      // 已經貼在一起並排（機頭方向的前後差很小）：不在錐形內，但仍要有人讓。比較靠前的先走，一樣前後就 id 大者讓
      const p = dx * Math.cos(f.heading) + dy * Math.sin(f.heading);
      if (!(sameWay && d < YIELD_NEAR && (p > 0.5 || (Math.abs(p) <= 0.5 && f.id > o.id)))) continue;
    }
    // 兩架同向、互相覺得對方在自己前面（斜向並行）：只有「更靠後」的那架讓，不然兩架一起停住互等
    if (sameWay) {
      const pf = dx * Math.cos(f.heading) + dy * Math.sin(f.heading);
      const po = -dx * Math.cos(o.heading) - dy * Math.sin(o.heading);
      if (po > pf + 1 || (Math.abs(po - pf) <= 1 && f.id < o.id)) continue;
    }
    // 對方也正在讓我（我在它的錐形前方且它比我更靠近它自己的目標）時，id 小者先走，避免互等
    // 同向跟在後面時可以完全停住（前機一定會走）；對向或交叉時留一點速度，避免兩架互相等到死
    // 對向或交叉：id 大者完全停下，id 小者留一點速度先走（不會兩架互等到死），但貼得太近時也要停
    const floor = sameWay || f.id > o.id ? 0 : 0.1;
    let f1 = Math.max(floor, (d - YIELD_NEAR) / (YIELD_FAR - YIELD_NEAR));
    // 同向跟車：照煞車曲線限速（前機速度＋能在剩餘距離內煞停的速度），加減速有上限所以不能等貼近了才踩煞車
    if (sameWay) f1 = Math.min(f1 + 0.0, Math.max(0, (Math.sqrt(2 * AIR_DECEL * 0.5 * Math.max(0, d - YIELD_NEAR)) + (o.gspeed ?? 0)) / 50));
    factor = Math.min(factor, f1);
  }
  factor = Math.min(factor, holderConflictFactor(ctx, f));
  // 互等逃生：停住超過一段時間（id 小者 2 秒、大者 6 秒）就以慢速繼續走，否則兩架迎面互相讓路會永遠卡住
  const stalled = f.holdSec ?? 0;
  if (factor < 0.3 && stalled > 2 + 4 * hash01(f.id)) return 0.3;
  return factor;
}

/** 由班機 id 決定的 0~1 固定值，用來讓互等的兩架不在同一刻同時放行。 */
function hash01(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return (h % 100) / 100;
}

/**
 * 盤旋機沿固定軌道走、不會讓路，所以由飛入／重飛／爬升／進場的班機自己避開：
 * 預測未來 3 秒，若我照目前機頭與速度飛、會在某一刻和某架盤旋機（同一時刻的預測位置）靠近到 AIR_MIN_SEP 以內，就先減速等它過去。
 */
function holderConflictFactor(ctx: SimContext, f: Flight): number {
  if (f.phase === 'HOLDING' || f.phase === 'APPROACH' || f.phase === 'FINAL') return 1; // 進場機離開盤旋圈後的航線由後面的盤旋機讓
  const v = Math.max(f.gspeed ?? 0, 12);
  const hx = Math.cos(f.heading);
  const hy = Math.sin(f.heading);
  let factor = 1;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || o.phase !== 'HOLDING' || (o.gspeed ?? 0) < 2) continue; // 停住的盤旋機是在等我（互等會卡死），我照走
    const dx = o.pos.x - f.pos.x;
    const dy = o.pos.y - f.pos.y;
    if (Math.hypot(dx, dy) > 160) continue;
    // 後方或側後方的盤旋機是它該讓我（或與我同向前進），我停下來反而會被追撞
    let rel = Math.atan2(dy, dx) - f.heading;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    if (Math.abs(rel) > YIELD_CONE) continue;
    const arc0 = holdArcAt(o.holdingAngle);
    // 併入點兩側的盤旋機（前後鄰居）本來就在併入點附近，不然永遠併不進去
    const slotGap = Math.abs(((arc0 - holdArcAt(f.holdingAngle)) % HOLD_LAP_PX + HOLD_LAP_PX * 1.5) % HOLD_LAP_PX - HOLD_LAP_PX / 2);
    if (slotGap < ctx.tuning.holdingGapPx * 1.3) continue;
    const ov = o.gspeed ?? 0;
    for (const t of PREDICT_SEC) {
      const hp = sampleHoldingRacetrack(holdParamAt(arc0 + ov * t)).pos;
      const mx = f.pos.x + hx * v * t;
      const my = f.pos.y + hy * v * t;
      const d = Math.hypot(hp.x - mx, hp.y - my);
      if (d < AIR_MIN_SEP) {
        // 越近的時刻越急：1 秒內會撞就幾乎停住，3 秒後才會撞只需輕輕減速
        factor = Math.min(factor, Math.max(0, (t - 0.5) / 3));
        break;
      }
    }
  }
  return factor;
}
