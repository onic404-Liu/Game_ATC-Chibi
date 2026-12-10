// 玩家拖拉改滑行路線：純函式。路線＝節點 id 清單；分岔點＝路線中途的滑行道節點，還有別的路可走。
import { edgeSpeedMult, findGroundPath, GROUND_NODES } from '../map';
import { Flight, GateId, Vec2 } from '../types';

export interface ForkPoint {
  /** 在路線清單中的位置。 */
  index: number;
  node: string;
  /** 可選的下一個節點（含目前路線已經走的那個），固定順序；至少 2 個才算分岔。 */
  options: string[];
}

const isTaxiNode = (id: string): boolean => {
  const k = GROUND_NODES[id]?.kind;
  return k === 'taxiway';
};

export function routeLength(route: string[], from: Vec2 | null = null): number {
  let len = 0;
  let prev: Vec2 | null = from;
  for (const id of route) {
    const p = GROUND_NODES[id]?.pos;
    if (!p) continue;
    if (prev) len += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return len;
}

/** 估計滑行秒數（B 道限速）；from 為班機目前位置，prev 為班機剛經過的節點。 */
export function routeSeconds(route: string[], baseSpeed: number, from: Vec2 | null = null, prev: string | null = null): number {
  let sec = 0;
  let pos: Vec2 | null = from;
  let last: string | null = prev;
  for (const id of route) {
    const p = GROUND_NODES[id]?.pos;
    if (!p) continue;
    if (pos) sec += Math.hypot(p.x - pos.x, p.y - pos.y) / (baseSpeed * edgeSpeedMult(last, id));
    pos = p;
    last = id;
  }
  return sec;
}

/** 檢查路線每一步都是相鄰節點、不經過跑道（終點除外）、終點是指定機門、且不重複走同一節點。 */
export function isValidGateRoute(route: string[], gate: GateId): boolean {
  if (route.length < 2 || route[route.length - 1] !== gate) return false;
  if (new Set(route).size !== route.length) return false;
  for (let i = 0; i < route.length; i++) {
    const n = GROUND_NODES[route[i]];
    if (!n) return false;
    if (i > 0 && !GROUND_NODES[route[i - 1]].neighbors.includes(route[i])) return false;
    if (n.kind === 'runway') return false;
    if (n.kind === 'gate' && i !== route.length - 1) return false;
  }
  return true;
}

/**
 * 在路線的第 index 個節點改走 alt：保留之前的路線，之後依最短距離接到機門，且不走回頭路。
 * prev 是路線第一個節點之前班機剛經過的節點（班機在地面時才有）。
 */
export function rerouteAtFork(route: string[], index: number, alt: string, gate: GateId, prev: string | null): string[] | null {
  if (index < 0 || index >= route.length - 1) return null;
  const node = route[index];
  const before = index > 0 ? route[index - 1] : prev;
  if (!GROUND_NODES[node].neighbors.includes(alt) || alt === before || !isTaxiNode(alt)) return null;
  const prefix = route.slice(0, index + 1);
  if (prefix.includes(alt)) return null;
  const blocked = new Set<string>(prefix);
  if (before) blocked.add(before);
  const tail = findGroundPath(alt, gate, false, blocked);
  const next = [...prefix, ...tail];
  return isValidGateRoute(next, gate) ? next : null;
}

/** 路線上所有真正能換路的分岔點。prev 為 null 時（路線第一個節點是起點）不考慮第 0 個節點。 */
export function forkPoints(route: string[], gate: GateId, prev: string | null): ForkPoint[] {
  const out: ForkPoint[] = [];
  for (let i = prev ? 0 : 1; i < route.length - 2; i++) {
    const node = route[i];
    if (!isTaxiNode(node)) continue;
    const before = i > 0 ? route[i - 1] : prev;
    const options = GROUND_NODES[node].neighbors.filter(
      (n) => n !== before && isTaxiNode(n) && (n === route[i + 1] || rerouteAtFork(route, i, n, gate, prev) !== null)
    );
    if (options.length >= 2) out.push({ index: i, node, options });
  }
  return out;
}

/** 點一下分岔點：換到下一個可走的分支（依固定順序輪流）。 */
export function nextForkOption(fork: ForkPoint, route: string[]): string {
  const cur = fork.options.indexOf(route[fork.index + 1]);
  return fork.options[(cur + 1) % fork.options.length];
}

/** 拖曳分岔點：選出方向最接近拖曳向量的分支。 */
export function forkOptionByDirection(fork: ForkPoint, drag: Vec2): string | null {
  const len = Math.hypot(drag.x, drag.y);
  if (len < 1e-6) return null;
  const from = GROUND_NODES[fork.node].pos;
  let best: string | null = null;
  let bestCos = -Infinity;
  for (const o of fork.options) {
    const p = GROUND_NODES[o].pos;
    const dx = p.x - from.x;
    const dy = p.y - from.y;
    const cos = (dx * drag.x + dy * drag.y) / (Math.hypot(dx, dy) * len);
    if (cos > bestCos) {
      bestCos = cos;
      best = o;
    }
  }
  return best;
}

export type TaxiLane = 'A' | 'B';

const laneOf = (id: string): TaxiLane | null => (/^B_/.test(id) ? 'B' : /^(C\d|TX_G\d|X\d)$/.test(id) ? 'A' : null);

/** 路線經過哪些平行滑行道（依先後）：不計機門前最後一個路口，免得每條路都被算成 B。 */
export function routeLanes(route: string[]): TaxiLane[] {
  const lanes: TaxiLane[] = [];
  for (const id of route.slice(0, Math.max(0, route.length - 2))) {
    const l = laneOf(id);
    if (l && lanes[lanes.length - 1] !== l) lanes.push(l);
  }
  return lanes;
}

const SPOKEN_LANE: Record<TaxiLane, string> = { A: 'alpha', B: 'bravo' };
export const laneSpoken = (lanes: TaxiLane[]): string => lanes.map((l) => SPOKEN_LANE[l]).join(', ');
export const laneZh = (lanes: TaxiLane[]): string => lanes.join('、');

/** 目前路線上，除了自己以外正在地面活動且就在路線附近的班機數（給「擁擠程度」提示）。 */
export function trafficOnRoute(flights: Flight[], selfId: string, route: string[], radius = 22): number {
  const pts = route.map((id) => GROUND_NODES[id]?.pos).filter(Boolean) as Vec2[];
  let n = 0;
  for (const o of flights) {
    if (o.id === selfId) continue;
    if (!['TAXI_IN', 'TAXI_WAIT', 'TAXI_OUT', 'PUSHBACK', 'HOLD_SHORT'].includes(o.phase)) continue;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const l2 = vx * vx + vy * vy || 1;
      const u = Math.max(0, Math.min(1, ((o.pos.x - a.x) * vx + (o.pos.y - a.y) * vy) / l2));
      if (Math.hypot(o.pos.x - (a.x + vx * u), o.pos.y - (a.y + vy * u)) <= radius) {
        n++;
        break;
      }
    }
  }
  return n;
}
