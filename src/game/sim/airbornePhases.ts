// 空中階段：雷達接近、盤旋、進場／五邊、重飛爬升、離場爬升。
import { isAutoFlight } from './seats';
import { planGoAroundPath } from './goAroundPlan';
import { buildApproachPath, CLIMB_OUT_TARGET, buildApproachWaypoints, distance, HOLD_EXITS, sampleHoldingRacetrack, sampleOuterLane } from '../map';
import { Flight, RunwayId, Vec2 } from '../types';
import { SimContext, PhaseEnv } from './types';
import { stepWaitStress } from './scoring';
import { gateShortageReason } from './airportResources';
import { pushRadio, hasPendingCommand } from './radio';
import { isRunwayLocked, landingRollStretch } from './wind';
import { spokenCallsign, spokenRunway } from './phraseology';
import { beginLandingRoll } from './taxi';
import {
  advanceHolding,
  approachAllowedStep,
  approachSlotBlocked,
  holdExitEtaSec,
  holdingLapPerSec,
  findFreeHoldingAngle,
  holdArcAt,
  HOLD_LAP_PX,
  passedHoldExit,
  airYieldFactor,
  airHardBlocked,
  AIR_HARD_SEP,
  routeRemaining,
} from './separation';
import {
  advanceAlongHeading,
  AIR_ACCEL,
  AIR_DECEL,
  airTurnRate,
  angleDiff,
  approachSpeed,
  FINAL_RAMP_PX,
  TOUCHDOWN_SPEED,
  turnToward,
  AIR_MIN_TURN_RADIUS,
} from './kinematics';

/** 新班機從螢幕外飛進來，一邊飛一邊找盤旋跑道上的空位併入（不會憑空出現在盤旋區）。 */
/** 機門滿、無法放行進場時，盤旋耐心計時的走速比例。 */
const GATE_BLOCKED_WAIT_RATE = 0.4;

export function stepRadarInbound(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  const merge = flyTowardHold(ctx, f, env, ctx.tuning.inboundSpeed);
  f.radarTimer = Math.max(0, merge.etaSec);
  if (!merge.joined) return;
  f.phase = 'HOLDING';
  f.statusText = '空中盤旋 請求進場';
  f.hasRequestedAlert = true;
  f.waitTimer = 0;
  if (!ctx.state.selectedFlightId && !isAutoFlight(ctx, f)) {
    ctx.state.selectedFlightId = f.id;
  }
  void dt;
}

export function stepHolding(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  // SOS 已預約離場：盤旋加速，更快到離場點（緊急班機優先離場）
  const lapPerSec = holdingLapPerSec(ctx, f);
  const prevT = f.holdingAngle;
  // 後機不得追過前機：到最小間距就跟著前機的速度走
  f.holdingAngle = advanceHolding(ctx, f, lapPerSec * HOLD_LAP_PX, dt);
  const sample = sampleHoldingRacetrack(f.holdingAngle);
  const prevH = f.heading;
  f.pos = { ...sample.pos };
  if (f.holdOff) {
    // 重飛併入時的殘差位移，指數衰減，避免併入當格瞬移
    f.pos.x += f.holdOff.x;
    f.pos.y += f.holdOff.y;
    const k = Math.exp(-3 * dt);
    f.holdOff.x *= k;
    f.holdOff.y *= k;
    if (Math.hypot(f.holdOff.x, f.holdOff.y) < 0.05) f.holdOff = undefined;
  }
  f.heading = turnToward(f.heading, sample.heading, 3, dt);
  f.bankAngle = Math.max(-0.32, Math.min(0.32, (f.heading - prevH) * 5));
  f.altitude = 1;

  if (f.pendingRunway) {
    if (passedHoldExit(prevT, f.holdingAngle, f.pendingRunway) && departHolding(ctx, f, f.pendingRunway)) return;
    if (f.pendingRunway === null) return; // 預約因跑道封鎖被取消：下一格起照一般盤旋處理
    f.exitEtaSec = holdExitEtaSec(ctx, f);
    f.statusText = `已核准 RWY ${f.pendingRunway}，約 ${Math.ceil(f.exitEtaSec)} 秒後離場`;
    return; // 預約後耐心計時暫停：飛機正照程序離場，不是被晾著
  }
  f.exitEtaSec = null;

  // 復誦中：玩家已回應，不算晾著。機門滿放行不了時，等待是機場容量造成的，耐心計時只走 40%。
  if (!hasPendingCommand(ctx, f.id)) f.waitTimer += gateShortageReason(ctx, f.id) ? dt * GATE_BLOCKED_WAIT_RATE : dt;
  const patience = f.special === 'SOS' ? ctx.tuning.sosPatienceSec : ctx.tuning.holdingPatienceSec;
  if (f.waitTimer > patience) {
    f.visualMood = 'sweat';
    stepWaitStress(ctx, f, dt, patience, f.special === 'SOS' ? 1.5 : 0.75, 'WAIT_HOLDING');
  }
}

/** 經過離場點：與同跑道前機間距足夠就從離場點離場進場，否則多繞一圈。成功離場回傳 true。 */
function departHolding(ctx: SimContext, f: Flight, runway: RunwayId): boolean {
  const cs = spokenCallsign(f.callsign);
  if (isRunwayLocked(ctx, runway)) {
    // 預約後風變強、這條跑道順風過大而暫停使用：取消預約，留在盤旋等塔台重新指定
    f.pendingRunway = null;
    f.exitEtaSec = null;
    f.statusText = `RWY ${runway} 順風過大暫停使用，請重新指定跑道`;
    pushRadio(
      ctx,
      'APP',
      `[APP] ${f.callsign}，跑道 ${runway} 暫停使用，取消進場許可，繼續盤旋。`,
      `${cs}, runway ${spokenRunway(runway)} closed, cancel approach clearance, continue holding.`,
      'warn'
    );
    return false;
  }
  if (approachSlotBlocked(ctx, f, runway)) {
    f.statusText = `RWY ${runway} 前機太近，多繞一圈`;
    pushRadio(
      ctx,
      'APP',
      `[APP] ${f.callsign} 前方進場班機間距不足，多繞一圈再離場。`,
      `${cs}, traffic ahead, continue holding, one more orbit.`,
      'warn'
    );
    return false;
  }
  f.pos = { ...HOLD_EXITS[runway].pos }; // 本格位移只差不到 1px，沿離場點出去，不用瞬移
  f.assignedRunway = runway;
  f.pendingRunway = null;
  f.exitEtaSec = null;
  f.waypoints = buildApproachPath(runway); // 直線＋圓弧的連續路徑，預覽線也畫這一份
  f.phase = 'APPROACH';
  f.gspeed = holdingLapPerSec(ctx, f) * HOLD_LAP_PX;
  f.waitTimer = 0;
  f.statusText = `離開盤旋，進場 RWY ${runway} 中`;
  pushRadio(
    ctx,
    f.callsign,
    `[${f.callsign}] 經過離場點，離開盤旋，進場 RWY ${runway}。`,
    `Leaving the hold, inbound runway ${spokenRunway(runway)}, ${cs}.`,
    'info',
    'pilot'
  );
  return true;
}

/** 前視距離（px）：太大會切弧、太小會抖；路徑取樣間隔約 6px，轉彎半徑 ≥ 22px。 */
const PATH_LOOKAHEAD = 9;

function finalLegLength(runway: RunwayId | null): number {
  const plan = buildApproachWaypoints(runway ?? '09');
  return distance(plan.finalStart, plan.touchdown);
}

export function stepApproach(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt, spec, speedFactor } = env;
  // 路徑是密集取樣的圓弧＋直線：丟掉已經貼近的點，追前方約 PATH_LOOKAHEAD 的點（pure pursuit），軌跡就貼著圓弧
  while (f.waypoints.length > 1) {
    const d = distance(f.pos, f.waypoints[0]);
    if (d < PATH_LOOKAHEAD) { f.waypoints.shift(); continue; }
    // 目標點落在轉彎圓內側、機頭又沒對著它：怎麼轉都到不了，會原地繞圈（曾卡死 120 秒），直接丟掉換下一點
    const err = Math.abs(angleDiff(f.heading, Math.atan2(f.waypoints[0].y - f.pos.y, f.waypoints[0].x - f.pos.x)));
    if (d < AIR_MIN_TURN_RADIUS * 2.2 && err > 0.9) { f.waypoints.shift(); continue; }
    break;
  }
  const target = f.waypoints[0];
  if (!target) {
    f.rollFrom = { ...f.pos };
    beginLandingRoll(ctx, f);
    return;
  }
  const isLast = f.waypoints.length === 1;
  const cruise = ctx.tuning.approachSpeed * spec.airSpeedMult * speedFactor;
  const remaining = routeRemaining(f.pos, f.waypoints);
  // 最後一段（五邊）逐步加速到觸地速度，讓落地滾行的起始速度和進場速度連續
  let want = cruise;
  if (remaining <= FINAL_RAMP_PX) {
    const tdSpeed = TOUCHDOWN_SPEED / landingRollStretch(ctx, f.assignedRunway);
    const ramp = Math.max(0, Math.min(1, 1 - remaining / FINAL_RAMP_PX));
    want = cruise + (Math.max(cruise, tdSpeed) - cruise) * ramp;
  }
  want *= airYieldFactor(ctx, f);
  let v = f.gspeed ?? want;
  const cap = approachAllowedStep(ctx, f, Infinity); // 後機速度受前機約束（距離）
  // 依剩餘空間規劃煞車曲線，後機是「漸漸減速跟車」而不是瞬間停住；最後仍夾住距離，保證不超車
  const vBrake = Number.isFinite(cap) ? Math.sqrt(2 * AIR_DECEL * 0.6 * Math.max(0, cap - 14)) + 12 : Infinity;
  v = approachSpeed(v, Math.min(want, vBrake), AIR_ACCEL, AIR_DECEL, dt);
  if (cap < v * dt) v = cap / dt;
  f.gspeed = v;

  // 航向有角速度上限，位置只沿機頭方向前進
  const prevH = f.heading;
  f.heading = turnToward(f.heading, Math.atan2(target.y - f.pos.y, target.x - f.pos.x), airTurnRate(v), dt);
  f.bankAngle = Math.max(-0.35, Math.min(0.35, angleDiff(prevH, f.heading) * 4));
  stepFree(ctx, f, v, dt);

  if (isLast && distance(f.pos, target) <= Math.max(1.5, v * dt * 1.5)) {
    f.waypoints.shift();
    f.rollFrom = { ...f.pos };
    beginLandingRoll(ctx, f);
    return; // 落地或被迫重飛：高度交給下一階段
  }
  if (f.phase === 'APPROACH' && remaining <= finalLegLength(f.assignedRunway)) {
    f.phase = 'FINAL';
    f.statusText = `五邊最後進場 RWY ${f.assignedRunway}`;
  }

  // 高度依「沿航線剩餘距離」下降，航線折返時也不會爬升
  if (f.phase === 'APPROACH' || f.phase === 'FINAL') {
    const wantAlt = Math.max(0.06, routeRemaining(f.pos, f.waypoints) / 240);
    f.altitude = Math.min(f.altitude, Math.max(wantAlt, f.altitude - 0.25 * dt)); // 下降率有上限，離開盤旋高度時不會一格掉下去
  }
}

/** 重飛／飛入併回盤旋時的最小轉彎半徑（px）：比一般空中轉彎大，弧線才平緩。 */
const MERGE_TURN_RADIUS = 55;
/** 重飛航線取樣點的捕獲半徑（px）：點距 6px，看前方約 2 個點。 */
const GO_AROUND_CAPTURE = 12;
/** 離下一個航點超過這個距離（偏離航線）就重新規劃重飛航線。 */
const GO_AROUND_REPLAN_PX = 45;
/** 最後一個點（併入盤旋跑道）要踩準：離跑道上的併入點不到這個距離才算到。 */
const GO_AROUND_LAST_CAPTURE = 3;
const MERGE_CHASE_PX = 110;
/** 新班機從螢幕外飛入時，併入點在航道起點等著，貼近到這個距離才跟著盤旋前進，這樣在航道端點就併入，不會一路追到盤旋區中段。 */
const ENTRY_CHASE_PX = 35;

/** 併回盤旋的位置：盤旋圈有空位就是跑道上的點，沒空位就沿外側備用航道繞。 */
/** 併入點只在預定位置前方這一段找空位：太遠的空位在盤旋圈另一側（逆向），飛過去要掉頭穿過盤旋航道。找不到就先沿外圈繞。 */
const MERGE_WINDOW_PX = 420;

/**
 * 我已經貼近盤旋跑道時，併入點不可在我前方：要併入前方的空位就得從前面那架旁邊穿過去（超車）。
 * 前方的空位要等我繞外圈、從後面再接近。離盤旋跑道還遠（>110px）時不限制。
 */
function slotAheadOfMe(f: Flight, slot: number): boolean {
  let best = Infinity;
  let bestT = 0;
  for (let i = 0; i < 120; i++) {
    const t = i / 120;
    const d = distance(f.pos, sampleHoldingRacetrack(t).pos);
    if (d < best) { best = d; bestT = t; }
  }
  if (best > 110) return false;
  const ahead = ((holdArcAt(slot) - holdArcAt(bestT)) % HOLD_LAP_PX + HOLD_LAP_PX) % HOLD_LAP_PX;
  // 前方的空位不能要（要超車）；緊貼在我側邊或後面太近的空位也不能要：轉彎半徑不夠，會衝過頭穿過盤旋航道
  return (ahead > 40 && ahead < HOLD_LAP_PX / 2) || ahead > HOLD_LAP_PX - 90;
}

/**
 * 重飛機迎面互飛（兩架機頭幾乎相反）：只靠減速會雙雙停在 20px 外、等互卡計時到了再貼著穿過彼此。
 * id 較大的一架提早向右偏一個角度，錯開側向距離再通過。
 */
function headOnAvoidBias(ctx: SimContext, f: Flight): number {
  if (f.phase !== 'GO_AROUND') return 0;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || o.phase !== 'GO_AROUND' || f.id < o.id) continue;
    const dx = o.pos.x - f.pos.x;
    const dy = o.pos.y - f.pos.y;
    const d = Math.hypot(dx, dy);
    if (d > 90 || d < 1e-6) continue;
    if (Math.abs(angleDiff(f.heading, o.heading)) < 2.4) continue;
    if (Math.abs(angleDiff(f.heading, Math.atan2(dy, dx))) > 0.6) continue;
    return 0.9;
  }
  return 0;
}

/**
 * 併入盤旋的班機（重飛、新飛入）和盤旋機貼在 18~20px 互相擋住時：盤旋機沿固定軌道走、不會讓，
 * 所以由併入的班機先往遠離對方的方向退開，拉出距離後盤旋機自然走開，不必卡到互卡逃生（會以不到 18px 擦過去）。
 */
const BACK_OFF_AFTER_SEC = 3;
const BACK_OFF_SPEED = 14;
/** 回傳 true＝這一格已由退開動作處理（本格不再前進）。 */
function backOffFromHolder(ctx: SimContext, f: Flight, dt: number, blocked: boolean): boolean {
  if ((f.holdSec ?? 0) < BACK_OFF_AFTER_SEC) return false;
  let near: Flight | null = null;
  let nearD = AIR_HARD_SEP + 6;
  for (const o of ctx.state.flights) {
    if (o.id === f.id || o.phase !== 'HOLDING') continue;
    const d = distance(f.pos, o.pos);
    if (d < nearD) { near = o; nearD = d; }
  }
  if (!near) return false;
  const away = Math.atan2(f.pos.y - near.pos.y, f.pos.x - near.pos.x);
  const toward = Math.atan2(near.pos.y - f.pos.y, near.pos.x - f.pos.x);
  // 機頭沒對著盤旋機（不是它擋著我）就不用退
  if (!blocked && Math.abs(angleDiff(f.heading, toward)) > 1.2) return false;
  f.heading = turnToward(f.heading, away, airTurnRate(BACK_OFF_SPEED), dt);
  if (Math.abs(angleDiff(f.heading, away)) < 0.5) {
    f.gspeed = BACK_OFF_SPEED;
    advanceAlongHeading(f.pos, f.heading, BACK_OFF_SPEED * dt);
  } else {
    f.gspeed = 0;
  }
  return true;
}

/** 沿機頭前進一格；但若這一步會讓我比 AIR_HARD_SEP 更靠近別的空中班機，就原地不動（速度歸零）。 */
function stepFree(ctx: SimContext, f: Flight, v: number, dt: number): void {
  const next = { x: f.pos.x + Math.cos(f.heading) * v * dt, y: f.pos.y + Math.sin(f.heading) * v * dt };
  const blocked = airHardBlocked(ctx, f, next);
  if ((f.phase === 'GO_AROUND' || f.phase === 'RADAR_INBOUND') && backOffFromHolder(ctx, f, dt, blocked)) return;
  if (blocked) {
    f.gspeed = 0;
    if (f.phase === 'GO_AROUND') f.holdSec = (f.holdSec ?? 0) + dt; // 重飛機被硬性間距擋住那一格也要計時（呼叫端用步進前速度算，這格不會累計），否則停在盤旋航道旁永遠等不到放行
    return;
  }
  advanceAlongHeading(f.pos, f.heading, v * dt);
}

function holdMergeTarget(ctx: SimContext, f: Flight): { pos: Vec2; heading: number; onOval: boolean } {
  const slot = findFreeHoldingAngle(ctx, f, f.holdingAngle, f.phaseTimer > 15 ? 1.2 : 1.6, MERGE_WINDOW_PX + f.phaseTimer * 60);
  // 外側航道繞太久（>45s）還沒有「不超車」的空位：放寬到任何空位，避免永遠繞圈併不進去
  if (slot !== null && (f.phaseTimer > 45 || !slotAheadOfMe(f, slot))) {
    f.holdingAngle = slot;
    return { ...sampleHoldingRacetrack(slot), onOval: true };
  }
  return { ...sampleOuterLane(f.holdingAngle), onOval: false };
}

/**
 * 限轉彎率地飛向盤旋跑道上的併入點：航向有角速度上限、位置只沿機頭前進，所以只會畫平順的弧線，
 * 不會掉頭、倒飛或直角拐彎。貼近併入點且機頭與切線方向差不多才算併入（位置只修正 1~2px）。
 * f.holdingAngle 是「想併入的位置」，會隨盤旋跑道上的班機一起前進。
 */
function flyTowardHold(ctx: SimContext, f: Flight, env: PhaseEnv, cruise: number): { joined: boolean; etaSec: number } {
  const { dt } = env;
  f.phaseTimer += dt;
  // 併入點先停在盤旋跑道上等著，飛機接近（約 MERGE_CHASE_PX）後才跟著盤旋的班機一起前進，從後方平順追上
  if (distance(f.pos, sampleHoldingRacetrack(f.holdingAngle).pos) < (f.phase === 'RADAR_INBOUND' ? ENTRY_CHASE_PX : MERGE_CHASE_PX)) {
    f.holdingAngle = (f.holdingAngle + (dt * ctx.tuning.holdingSpeedPx) / HOLD_LAP_PX) % 1;
  }
  const merge = holdMergeTarget(ctx, f);
  const dist = distance(f.pos, merge.pos);
  const orbitPxPerSec = ctx.tuning.holdingSpeedPx;
  const want = Math.min(Math.max(cruise, orbitPxPerSec * 1.5), Math.max(orbitPxPerSec * 1.25, 12 + 1.2 * dist)) * airYieldFactor(ctx, f);
  const v = approachSpeed(f.gspeed ?? want, want, AIR_ACCEL, AIR_DECEL, dt);
  f.gspeed = v;
  f.holdSec = v < 3 ? (f.holdSec ?? 0) + dt : Math.max(0, (f.holdSec ?? 0) - dt * 0.25); // 慢慢消退：剛脫困不要立刻又被擋
  const prevH = f.heading;
  f.heading = turnToward(f.heading, Math.atan2(merge.pos.y - f.pos.y, merge.pos.x - f.pos.x) + headOnAvoidBias(ctx, f), Math.min(airTurnRate(v), (f.phase === 'GO_AROUND' ? Math.max(v, 12) : v) / MERGE_TURN_RADIUS), dt);
  f.bankAngle = Math.max(-0.35, Math.min(0.35, angleDiff(prevH, f.heading) * 4));
  stepFree(ctx, f, v, dt);
  f.altitude = Math.min(1, f.altitude + dt * 0.7);

  const remain = distance(f.pos, merge.pos);
  const eta = remain / Math.max(10, v);
  const aligned = Math.abs(angleDiff(f.heading, merge.heading)) < 0.45;
  const relaxed = f.phaseTimer > 20;
  const joined = merge.onOval && ((remain <= 4 && aligned) || (relaxed && remain <= 12 && Math.abs(angleDiff(f.heading, merge.heading)) < 0.9));
  if (joined) joinHold(f);
  return { joined, etaSec: eta };
}

function joinHold(f: Flight): void {
  f.phase = 'HOLDING';
  f.waitTimer = 0;
  f.pendingRunway = null;
  f.altitude = 1;
  const at = sampleHoldingRacetrack(f.holdingAngle).pos;
  f.holdOff = { x: f.pos.x - at.x, y: f.pos.y - at.y };
}

/**
 * 重飛航線（goAroundPlan）的終點就在盤旋跑道上、機頭已與航道同向：直接併入，不再追著會移動的併入點。
 * 併入點在規劃時已預留空位；萬一現在被占了就回到一般併入流程（外側航道繞）。
 */
function tryJoinPlannedGoAround(ctx: SimContext, f: Flight): boolean {
  const lane = sampleHoldingRacetrack(f.holdingAngle);
  if (distance(f.pos, lane.pos) > 8 || Math.abs(angleDiff(f.heading, lane.heading)) > 0.4) return false;
  const free = findFreeHoldingAngle(ctx, f, f.holdingAngle, 1, 1);
  if (free === null) return false;
  joinHold(f);
  return true;
}

export function stepGoAround(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  // 沿規劃好的重飛航線飛（直飛爬升 → 固定半徑大弧 → 盤旋區外側航道）：航向只做限轉彎率的追蹤，不會掉頭或倒飛
  while (f.waypoints.length > 1 && distance(f.pos, f.waypoints[0]) <= GO_AROUND_CAPTURE) f.waypoints.shift();
  // 被前後班機擋住、退開後偏離航線太遠：從目前姿態重新規劃，不然會繞著身後的航點原地打轉（轉彎半徑比距離大，永遠追不到）
  if (f.waypoints.length > 0 && distance(f.pos, f.waypoints[0]) > GO_AROUND_REPLAN_PX) {
    const plan = planGoAroundPath(ctx, f);
    f.waypoints = plan.waypoints;
    f.holdingAngle = plan.holdingAngle;
  }
  const climb = f.waypoints[0];
  if (climb) {
    const want = Math.max(ctx.tuning.goAroundSpeed, ctx.tuning.holdingSpeedPx * 1.5) * airYieldFactor(ctx, f);
    const v = approachSpeed(f.gspeed ?? want, want, AIR_ACCEL, AIR_DECEL, dt);
    f.gspeed = v;
    f.holdSec = v < 3 ? (f.holdSec ?? 0) + dt : Math.max(0, (f.holdSec ?? 0) - dt * 0.25); // 慢慢消退：剛脫困不要立刻又被擋
    const prevH = f.heading;
    f.heading = turnToward(f.heading, Math.atan2(climb.y - f.pos.y, climb.x - f.pos.x) + headOnAvoidBias(ctx, f), Math.min(airTurnRate(v), Math.max(v, 12) / MERGE_TURN_RADIUS), dt);
    f.bankAngle = Math.max(-0.35, Math.min(0.35, angleDiff(prevH, f.heading) * 4));
    stepFree(ctx, f, v, dt);
    f.altitude = Math.min(1, f.altitude + dt * 0.7);
    if (f.waypoints.length === 1 && distance(f.pos, climb) <= GO_AROUND_LAST_CAPTURE) f.waypoints.shift();
    return;
  }
  if (tryJoinPlannedGoAround(ctx, f)) { f.statusText = '重飛返回盤旋區'; return; }
  if (flyTowardHold(ctx, f, env, ctx.tuning.goAroundSpeed).joined) f.statusText = '重飛返回盤旋區';
}

export function stepClimbOut(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt, spec } = env;
  f.phaseTimer += dt;
  const climbSpeed = ctx.tuning.climbOutSpeed * spec.airSpeedMult;
  // 離地速度平順降到爬升速度；機頭朝爬升方向（原本往上飄的 22px/s 併進航向）
  const v = approachSpeed(f.gspeed ?? climbSpeed, climbSpeed, AIR_ACCEL, 70, dt);
  f.gspeed = v;
  // 朝固定離場點飛（航線在盤旋區下方，見 CLIMB_OUT_TARGET），不再邊飛邊往上爬進盤旋區
  const target = CLIMB_OUT_TARGET[f.assignedRunway ?? '09'];
  const want = Math.atan2(target.y - f.pos.y, target.x - f.pos.x);
  f.heading = turnToward(f.heading, want, 1.2, dt);
  advanceAlongHeading(f.pos, f.heading, v * dt);
  f.altitude = Math.min(1.2, f.altitude + dt * 0.45);
  if (f.pos.x < -80 || f.pos.x > 1280 || f.pos.y < -60) {
    f.phase = 'COMPLETED';
    if (ctx.state.selectedFlightId === f.id) {
      ctx.state.selectedFlightId = null;
    }
  }
}
