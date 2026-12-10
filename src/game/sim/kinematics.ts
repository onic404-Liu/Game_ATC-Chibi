// 共用運動學：航向有角速度上限、位置只沿機頭方向前進，速度有加減速上限。
// 所有「飛機朝目標移動」的階段都用這裡，避免位置直接朝目標移動、機頭慢慢追而造成倒飛／橫滑／瞬移。
import { Vec2 } from '../types';

export function angleDiff(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** 機頭朝 target 轉，每格最多轉 maxRate*dt 弧度。 */
export function turnToward(heading: number, target: number, maxRate: number, dt: number): number {
  const d = angleDiff(heading, target);
  const lim = maxRate * dt;
  return heading + Math.max(-lim, Math.min(lim, d));
}

/** 速度朝 want 靠近，加速上限 accel、減速上限 decel（px/s²）。 */
export function approachSpeed(v: number, want: number, accel: number, decel: number, dt: number): number {
  const d = want - v;
  return v + Math.max(-decel * dt, Math.min(accel * dt, d));
}

/** 沿機頭方向前進 dist。 */
export function advanceAlongHeading(pos: Vec2, heading: number, dist: number): void {
  pos.x += Math.cos(heading) * dist;
  pos.y += Math.sin(heading) * dist;
}

// ───── 空中 ─────
/** 空中最小轉彎半徑（px）：角速度 ≈ 速度 / 半徑。 */
export const AIR_MIN_TURN_RADIUS = 18;
export const AIR_MIN_TURN_RATE = 1.0;
/** 一般航點的捕獲半徑（px）：進入範圍就算通過，轉向下一個航點，不用精準踩點。 */
export const AIR_WAYPOINT_CAPTURE = 24;
export const AIR_ACCEL = 40;
export const AIR_DECEL = 60;
/** 觸地速度（px/s）與五邊最後這段距離內的加速區（進場速度平順接上落地滾行速度）。 */
export const TOUCHDOWN_SPEED = 90;
export const FINAL_RAMP_PX = 110;

export function airTurnRate(speed: number): number {
  return Math.max(AIR_MIN_TURN_RATE, speed / AIR_MIN_TURN_RADIUS);
}

// ───── 地面 ─────
export const TAXI_ACCEL = 140;
export const TAXI_DECEL = 220;
export const TAXI_TURN_RATE = 4;
/** 航向和目標方向差超過這個角度就慢下來轉彎。 */
export const TAXI_SLOW_TURN_ERR = 0.35;
export const TAXI_TURN_SPEED = 18;
/** 中途節點的捕獲半徑（px）：切角通過，不用精準踩點。最後一個節點才精準停。 */
export const TAXI_NODE_CAPTURE = 5;
export const LANDING_EXIT_SPEED = 62;
export const LINEUP_SPEED = 22;
export const LINEUP_AHEAD_PX = 36;
export const ABORT_DECEL = 100;
export const ABORT_EXIT_SPEED = 25;
