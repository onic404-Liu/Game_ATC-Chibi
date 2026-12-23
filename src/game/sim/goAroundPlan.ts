// 重飛航線規劃：拉起後先直飛一小段，再用大半徑圓弧＋直線（Dubins）一次規劃到盤旋區下緣外側航道，
// 機頭連續、轉彎半徑固定，不掉頭、不繞圈，也不會邊飛邊追著移動的目標亂拐彎。
import { RUNWAY_HEADING_09, RUNWAY_HEADING_27, sampleHoldingRacetrack } from '../map';
import { Flight, Vec2 } from '../types';
import { angleDiff } from './kinematics';
import { Pose, sampleDubins, shortestDubins } from './dubins';
import { HOLD_LAP_PX, holdArcAt, holdingLapPerSec } from './separation';
import { SimContext } from './types';

/** 重飛拉起後先沿機頭直飛的距離（px）。 */
export const GO_AROUND_STRAIGHT_PX = 80;
/** 重飛轉彎半徑（px）：比空中最小轉彎半徑 55 寬鬆，看起來是平穩大弧。 */
export const GO_AROUND_TURN_RADIUS = 90;
/** 外圈大彎途中重飛的轉彎半徑（px）：略大於空中最小轉彎半徑 55。 */
export const GO_AROUND_OUTER_TURN_RADIUS = 60;
const SAMPLE_STEP = 6;
const CANDIDATES = 100; // 盤旋跑道上的候選併入點數（約每 20px 一個）
/** 朝東的重飛機要先往右上方飛出這麼遠，才轉大彎回來（不是拉起就掉頭）。 */
const EAST_LEAD_PX = 300;
const WEST_LEAD_PX = 100;
const CRUISE_PX = 55; // 預估重飛航速，用來推算抵達時盤旋班機的位置
const HOLD_CENTER = { x: 540, y: 184 };
const HOLD_STRAIGHT = 434; // 盤旋橢圓直線段的一半長（與 map.ts 的 HOLD_H 相同）
const HOLD_RADIUS = 36;
const SCREEN = { minX: -40, maxX: 1240, maxY: 540 };

export interface GoAroundPlan {
  /** 依序飛過的航點（密集取樣）。 */
  waypoints: Vec2[];
  /** 併入的盤旋跑道位置參數。 */
  holdingAngle: number;
  totalTurn: number;
}

/** 航線上有幾個點會穿進盤旋橢圓內部（兩條盤旋道之間）或飛出螢幕範圍。 */
function violation(pts: Vec2[]): number {
  let bad = 0;
  pts.forEach((p, i) => {
    if (i > pts.length - 14) return; // 結尾本來就貼近盤旋道
    const dx = Math.max(0, Math.abs(p.x - HOLD_CENTER.x) - HOLD_STRAIGHT);
    if (i >= 12 && Math.hypot(dx, p.y - HOLD_CENTER.y) < HOLD_RADIUS - 12) bad++;
    if (p.x < SCREEN.minX || p.x > SCREEN.maxX || p.y > SCREEN.maxY) bad++;
  });
  return bad;
}

/** 抵達時（約 etaSec 秒後）這個併入點的前後各 minGap 內有沒有盤旋班機。 */
function slotTaken(ctx: SimContext, f: Flight, param: number, etaSec: number): boolean {
  const minGap = ctx.tuning.holdingGapPx;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || o.phase !== 'HOLDING') continue;
    const arc = holdArcAt(o.holdingAngle) + holdingLapPerSec(ctx, o) * HOLD_LAP_PX * etaSec;
    const g = (((arc - holdArcAt(param)) % HOLD_LAP_PX) + HOLD_LAP_PX) % HOLD_LAP_PX;
    if (g < minGap || HOLD_LAP_PX - g < minGap) return true;
  }
  return false;
}

/** 從班機目前的位置與機頭規劃重飛航線（拉起直飛段 + 大弧併入盤旋跑道）。 */
export function planGoAroundPath(ctx: SimContext, f: Flight): GoAroundPlan {
  const dirX = Math.cos(f.heading);
  const dirY = Math.sin(f.heading);
  // 在最後進場上拉起才先直飛一段、用寬鬆的大弧；還在外圈繞大彎的班機機頭本來就沒對著跑道，直接從目前姿態接弧，
  // 半徑收緊到接近盤旋道兩端的小半圓（太大的弧會多繞近一整圈），航速轉得過去
  const onFinalLeg = f.phase === 'FINAL' || (f.assignedRunway !== null && Math.abs(angleDiff(f.heading, f.assignedRunway === '09' ? RUNWAY_HEADING_09 : RUNWAY_HEADING_27)) < 0.25);
  const turnRadius = onFinalLeg ? GO_AROUND_TURN_RADIUS : GO_AROUND_OUTER_TURN_RADIUS;
  const straightPx = onFinalLeg ? GO_AROUND_STRAIGHT_PX : 0;
  const straight: Vec2[] = [];
  for (let d = SAMPLE_STEP; d <= straightPx; d += SAMPLE_STEP) straight.push({ x: f.pos.x + dirX * d, y: f.pos.y + dirY * d });
  const start: Pose = { x: f.pos.x + dirX * straightPx, y: f.pos.y + dirY * straightPx, heading: f.heading };

  const eastward = dirX > 0.5;
  const lead = eastward ? EAST_LEAD_PX : dirX < -0.5 ? WEST_LEAD_PX : 0;
  const pick = (needLead: boolean, needFree: boolean) => {
    let best: { pts: Vec2[]; param: number; cost: number; turn: number } | null = null;
    for (let k = 0; k < CANDIDATES; k++) {
      const param = k / CANDIDATES;
      const lane = sampleHoldingRacetrack(param);
      if (needLead && lead > 0 && (eastward ? lane.pos.x < start.x + lead : lane.pos.x > start.x - lead)) continue;
      const path = shortestDubins(start, { x: lane.pos.x, y: lane.pos.y, heading: lane.heading }, turnRadius, 0.5);
      if (!path) continue;
      if (needFree && slotTaken(ctx, f, param, path.length / CRUISE_PX + straightPx / CRUISE_PX)) continue;
      const pts = sampleDubins(start, path, SAMPLE_STEP);
      const cost = path.length + 0.5 * turnRadius * path.totalTurn + violation(pts) * SAMPLE_STEP * 6;
      if (!best || cost < best.cost) best = { pts, param, cost, turn: path.totalTurn };
    }
    return best;
  };
  const best = pick(true, true) ?? pick(false, true) ?? pick(false, false);
  if (!best) return { waypoints: straight, holdingAngle: f.holdingAngle, totalTurn: 0 };
  return { waypoints: [...straight, ...best.pts], holdingAngle: best.param, totalTurn: best.turn };
}
