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
/** 滑行道轉角圓角：轉角前這麼遠（切線長，px）就開始沿圓弧轉，轉角速度 = 速度 ÷ 圓弧半徑，不再原地打轉。 */
export const TAXI_CORNER_TANGENT = 14;
/** 過圓角的速度（px/s）。 */
export const TAXI_CORNER_SPEED = 16;
/** 有圓角的節點：飛機進到這個半徑內就算通過（圓弧內側切過節點約 6px）。 */
export const TAXI_CORNER_CAPTURE = 7.5;
/** 滑行中修正航向時的最小轉彎半徑（px）：角速度上限 = 速度 ÷ 半徑。 */
export const TAXI_MIN_TURN_RADIUS = 12;
/** 轉角小於這個角度就當直線走（不用圓角）。 */
export const TAXI_CORNER_MIN_ANGLE = 0.15;
/** 近乎掉頭（路線反向）時原地旋轉的角速度（rad/s）。放慢會讓迎面讓路的既有繞環死結在 G1/G4 支線復發，所以維持原速。 */
export const TAXI_PIVOT_RATE = 4;
/** 中途節點的捕獲半徑（px）：切角通過，不用精準踩點。最後一個節點才精準停。 */
export const TAXI_NODE_CAPTURE = 5;
export const LANDING_EXIT_SPEED = 62;
export const LINEUP_SPEED = 22;
export const LINEUP_AHEAD_PX = 36;
export const ABORT_DECEL = 100;
export const ABORT_EXIT_SPEED = 25;

/** 二次貝茲曲線取樣（不含起點 a，含終點 b）：control 是轉角頂點，曲線在 a→control 相切進入、control→b 相切離開。 */
export function sampleCornerCurve(a: Vec2, control: Vec2, b: Vec2, n: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    pts.push({ x: u * u * a.x + 2 * u * t * control.x + t * t * b.x, y: u * u * a.y + 2 * u * t * control.y + t * t * b.y });
  }
  return pts;
}

/** 沿一串曲線取樣點前進（機頭有轉彎率上限、速度有加減速上限）。回傳 true 表示曲線走完。 */
export function followCurve(f: { pos: Vec2; heading: number; gspeed?: number; waypoints: Vec2[] }, wantSpeed: number, dt: number): boolean {
  const tgt = f.waypoints[0];
  if (!tgt) return true;
  const v = approachSpeed(f.gspeed ?? 0, wantSpeed, TAXI_ACCEL, TAXI_DECEL, dt);
  f.gspeed = v;
  f.heading = turnToward(f.heading, Math.atan2(tgt.y - f.pos.y, tgt.x - f.pos.x), TAXI_TURN_RATE, dt);
  advanceAlongHeading(f.pos, f.heading, v * dt);
  const last = f.waypoints.length === 1;
  if (Math.hypot(tgt.x - f.pos.x, tgt.y - f.pos.y) <= Math.max(last ? 0.6 : 4, v * dt)) {
    if (last) f.pos = { x: tgt.x, y: tgt.y };
    f.waypoints.shift();
  }
  return f.waypoints.length === 0;
}

/** 進出跑道圓弧的彎前／彎後直線長度（px）與取樣數。 */
export const RUNWAY_CORNER_PX = 22;
export const RUNWAY_CORNER_SPEED = 26;

/** 轉角圓弧：在 corner 前後各 k px 處切入／切出，只削掉轉角尖端，其餘仍走在原本的滑行道／跑道上。含起點 P1，不含 a。 */
export function filletCorner(a: Vec2, corner: Vec2, b: Vec2, k: number, n: number): Vec2[] {
  const ua = { x: a.x - corner.x, y: a.y - corner.y };
  const ub = { x: b.x - corner.x, y: b.y - corner.y };
  const la = Math.max(1, Math.hypot(ua.x, ua.y));
  const lb = Math.max(1, Math.hypot(ub.x, ub.y));
  const kk = Math.min(k, la * 0.6, lb * 0.6);
  const p1 = { x: corner.x + (ua.x / la) * kk, y: corner.y + (ua.y / la) * kk };
  const p2 = { x: corner.x + (ub.x / lb) * kk, y: corner.y + (ub.y / lb) * kk };
  return [p1, ...sampleCornerCurve(p1, corner, p2, n)];
}
