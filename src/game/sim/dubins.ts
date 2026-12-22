// Dubins 最短路徑：已知起點姿態（位置＋機頭）與終點姿態、最小轉彎半徑，
// 回傳由「圓弧－直線－圓弧」組成的最短平滑航線（機頭連續、半徑不小於 rho，不會原地掉頭）。
// 重飛併回盤旋用它先規劃整條航線，飛機沿著航線飛，不再邊飛邊追著目標點亂拐彎。
import { Vec2 } from '../types';

export interface Pose {
  x: number;
  y: number;
  heading: number;
}

type Seg = 'L' | 'S' | 'R';

export interface DubinsPath {
  segs: Seg[];
  /** 各段長度（已乘半徑）：弧段是弧長，直線段是長度。 */
  lens: number[];
  length: number;
  /** 所有弧段轉過的角度總和（弧度，取絕對值）。 */
  totalTurn: number;
  rho: number;
}

const TWO_PI = Math.PI * 2;
const mod2pi = (a: number): number => ((a % TWO_PI) + TWO_PI) % TWO_PI;

/** 六種組合都試，回傳最短（可附帶「轉彎量」加權）。無解時回傳 null。 */
export function shortestDubins(from: Pose, to: Pose, rho: number, turnWeight = 0): DubinsPath | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy) / rho;
  const theta = mod2pi(Math.atan2(dy, dx));
  const a = mod2pi(from.heading - theta);
  const b = mod2pi(to.heading - theta);
  const sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
  const cab = Math.cos(a - b);
  const cands: { segs: Seg[]; t: number; p: number; q: number }[] = [];
  const add = (segs: Seg[], t: number, p: number, q: number): void => {
    if ([t, p, q].every((v) => Number.isFinite(v))) cands.push({ segs, t, p, q });
  };
  {
    const p2 = 2 + d * d - 2 * cab + 2 * d * (sa - sb);
    if (p2 >= 0) { const tmp = Math.atan2(cb - ca, d + sa - sb); add(['L', 'S', 'L'], mod2pi(-a + tmp), Math.sqrt(p2), mod2pi(b - tmp)); }
  }
  {
    const p2 = 2 + d * d - 2 * cab + 2 * d * (sb - sa);
    if (p2 >= 0) { const tmp = Math.atan2(ca - cb, d - sa + sb); add(['R', 'S', 'R'], mod2pi(a - tmp), Math.sqrt(p2), mod2pi(-b + tmp)); }
  }
  {
    const p2 = -2 + d * d + 2 * cab + 2 * d * (sa + sb);
    if (p2 >= 0) { const p = Math.sqrt(p2); const tmp = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, p); add(['L', 'S', 'R'], mod2pi(-a + tmp), p, mod2pi(-mod2pi(b) + tmp)); }
  }
  {
    const p2 = d * d - 2 + 2 * cab - 2 * d * (sa + sb);
    if (p2 >= 0) { const p = Math.sqrt(p2); const tmp = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, p); add(['R', 'S', 'L'], mod2pi(a - tmp), p, mod2pi(b - tmp)); }
  }
  {
    const tmp = (6 - d * d + 2 * cab + 2 * d * (sa - sb)) / 8;
    if (Math.abs(tmp) <= 1) { const p = mod2pi(TWO_PI - Math.acos(tmp)); const t = mod2pi(a - Math.atan2(ca - cb, d - sa + sb) + mod2pi(p / 2)); add(['R', 'L', 'R'], t, p, mod2pi(a - b - t + mod2pi(p))); }
  }
  {
    const tmp = (6 - d * d + 2 * cab + 2 * d * (-sa + sb)) / 8;
    if (Math.abs(tmp) <= 1) { const p = mod2pi(TWO_PI - Math.acos(tmp)); const t = mod2pi(-a - Math.atan2(ca - cb, d + sa - sb) + p / 2); add(['L', 'R', 'L'], t, p, mod2pi(mod2pi(b) - a - t + mod2pi(p))); }
  }
  let best: DubinsPath | null = null;
  let bestCost = Infinity;
  for (const c of cands) {
    const lens = [c.t * rho, c.p * rho, c.q * rho];
    const length = lens[0] + lens[1] + lens[2];
    const totalTurn = c.segs.reduce((s, g, i) => s + (g === 'S' ? 0 : lens[i] / rho), 0);
    const cost = length + turnWeight * rho * totalTurn;
    if (cost < bestCost) { bestCost = cost; best = { segs: c.segs, lens, length, totalTurn, rho }; }
  }
  return best;
}

/** 沿航線每隔 step 像素取一點（不含起點、含終點）。 */
export function sampleDubins(from: Pose, path: DubinsPath, step = 6): Vec2[] {
  const pts: Vec2[] = [];
  let x = from.x, y = from.y, h = from.heading;
  path.segs.forEach((g, i) => {
    const len = path.lens[i];
    const n = Math.max(1, Math.ceil(len / step));
    const ds = len / n;
    for (let k = 0; k < n; k++) {
      if (g === 'S') {
        x += Math.cos(h) * ds;
        y += Math.sin(h) * ds;
      } else {
        const dh = (g === 'L' ? 1 : -1) * (ds / path.rho);
        // Dubins 公式採標準方向：L 讓機頭角度增加
        x += Math.cos(h + dh / 2) * ds;
        y += Math.sin(h + dh / 2) * ds;
        h += dh;
      }
      pts.push({ x, y });
    }
  });
  return pts;
}
