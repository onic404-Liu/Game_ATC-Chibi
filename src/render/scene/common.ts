// 場景共用：描邊色、字型、常用路徑／雲朵輔助函式。
import { islandToWorld } from '../../game/map';
import { Vec2 } from '../../game/types';

export const OUTLINE = '#2a221d';

export const FONT = '"Fredoka", "Noto Sans TC", sans-serif';

export const TAU = Math.PI * 2;

// ---------- deterministic decoration layout ----------

export const islandRect = (u0: number, v0: number, u1: number, v1: number): Vec2[] => [
  islandToWorld(u0, v0),
  islandToWorld(u1, v0),
  islandToWorld(u1, v1),
  islandToWorld(u0, v1),
];

export function polyPath(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

export function puffs(ctx: CanvasRenderingContext2D, circles: [number, number, number][]): void {
  ctx.beginPath();
  for (const [x, y, r] of circles) {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
  }
}

/** Filled blob of circles with a single outer outline (stroke underneath, fill on top). */
export function outlinedPuffs(ctx: CanvasRenderingContext2D, circles: [number, number, number][], fill: string | CanvasGradient, lineWidth: number): void {
  ctx.save();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = lineWidth * 2;
  puffs(ctx, circles);
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

// ---------- sky & sea ----------
