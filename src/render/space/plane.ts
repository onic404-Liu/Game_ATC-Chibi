// 太空港的地面平面：沿用原版島嶼的 (u,v) 座標，把整座港畫在同一片斜角平面上，
// 這樣跑道／滑行道／機門的位置與遊戲邏輯（GROUND_NODES）完全對得上。
import { islandToWorld } from '../../game/map';
import { Vec2 } from '../../game/types';

export const P = (u: number, v: number): Vec2 => islandToWorld(u, v);

export function polyPath(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

/** 平面上的長方形（u0..u1, v0..v1）。 */
export function rectPts(u0: number, v0: number, u1: number, v1: number): Vec2[] {
  return [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
}

/** 平面上以 (u,v) 為中心的「圓」：u 向半徑 ru、v 向半徑 rv（皆為 u,v 單位）。 */
export function planeCircle(u: number, v: number, ru: number, rv: number, n = 24): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push(P(u + Math.cos(a) * ru, v + Math.sin(a) * rv));
  }
  return out;
}

/** 平面上的正六邊形停泊位。 */
export function planeHex(u: number, v: number, ru: number, rv: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    out.push(P(u + Math.cos(a) * ru, v + Math.sin(a) * rv));
  }
  return out;
}

/** 把 (u,v) 多邊形往下「擠出」一個厚度（畫面 y 方向）。 */
export function extrudeSides(ctx: CanvasRenderingContext2D, pts: Vec2[], depth: number, fill: string): void {
  ctx.fillStyle = fill;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    // 只畫朝下（朝觀眾）的側面
    if (b.x - a.x > 0 || (b.x === a.x && b.y > a.y)) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x, b.y + depth);
      ctx.lineTo(a.x, a.y + depth);
      ctx.closePath();
      ctx.fill();
    }
  }
}
