// 空中階段：雷達接近、盤旋、進場／五邊、重飛爬升、離場爬升。
import { buildApproachWaypoints, distance, HOLD_EXIT, lerpAngle, sampleHoldingRacetrack } from '../map';
import { Flight, RunwayId, Vec2 } from '../types';
import { SimContext, PhaseEnv } from './types';
import { stepWaitStress } from './scoring';
import { pushRadio } from './radio';
import { isRunwayLocked } from './wind';
import { spokenCallsign, spokenRunway } from './phraseology';
import { beginLandingRoll } from './taxi';
import {
  advanceHolding,
  approachAllowedStep,
  approachSlotBlocked,
  holdExitEtaSec,
  holdingLapPerSec,
  findFreeHoldingAngle,
  HOLD_LAP_PX,
  passedHoldExit,
} from './separation';

export function stepRadarInbound(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  f.radarTimer -= dt;
  if (f.radarTimer <= 0) {
    // 盤旋圈上要有不擠到前後機的空位才進入
    const slot = findFreeHoldingAngle(ctx, f, f.holdingAngle);
    if (slot === null) return;
    f.holdingAngle = slot;
    f.phase = 'HOLDING';
    const sample = sampleHoldingRacetrack(f.holdingAngle);
    f.pos = { ...sample.pos };
    f.heading = sample.heading;
    f.statusText = '空中盤旋 請求進場';
    f.hasRequestedAlert = true;
    if (!ctx.state.selectedFlightId) {
      ctx.state.selectedFlightId = f.id;
    }
  }
}

export function stepHolding(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  // SOS 已預約離場：盤旋加速，更快到離場點（緊急班機優先離場）
  const lapPerSec = holdingLapPerSec(ctx, f);
  const prevT = f.holdingAngle;
  // 後機不得追過前機：到最小間距就跟著前機的速度走
  f.holdingAngle = advanceHolding(ctx, f, (prevT + dt * lapPerSec) % 1);
  const sample = sampleHoldingRacetrack(f.holdingAngle);
  const prevH = f.heading;
  f.pos = { ...sample.pos };
  f.heading = lerpAngle(f.heading, sample.heading, Math.min(1, dt * 8));
  f.bankAngle = Math.max(-0.32, Math.min(0.32, (f.heading - prevH) * 5));
  f.altitude = 1;

  if (f.pendingRunway) {
    if (passedHoldExit(prevT, f.holdingAngle) && departHolding(ctx, f, f.pendingRunway)) return;
    if (f.pendingRunway === null) return; // 預約因跑道封鎖被取消：下一格起照一般盤旋處理
    f.exitEtaSec = holdExitEtaSec(ctx, f);
    f.statusText = `已核准 RWY ${f.pendingRunway}，約 ${Math.ceil(f.exitEtaSec)} 秒後離場`;
    return; // 預約後耐心計時暫停：飛機正照程序離場，不是被晾著
  }
  f.exitEtaSec = null;

  f.waitTimer += dt;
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
  const plan = buildApproachWaypoints(runway);
  f.pos = { ...HOLD_EXIT.pos }; // 本格位移只差不到 1px，沿離場點出去，不用瞬移
  f.assignedRunway = runway;
  f.pendingRunway = null;
  f.exitEtaSec = null;
  f.waypoints = [...plan.approach, plan.touchdown];
  f.phase = 'APPROACH';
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

export function stepApproach(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt, spec, speedFactor } = env;
  const target = f.waypoints[0];
  if (!target) {
    beginLandingRoll(ctx, f);
    return;
  }
  const airSpeed = ctx.tuning.approachSpeed * spec.airSpeedMult * speedFactor;
  const dx = target.x - f.pos.x;
  const dy = target.y - f.pos.y;
  const dist = Math.hypot(dx, dy);
  const desiredH = Math.atan2(dy, dx);
  const prevH = f.heading;
  f.heading = lerpAngle(f.heading, desiredH, Math.min(1, dt * ctx.tuning.airTurnRate));
  f.bankAngle = Math.max(-0.35, Math.min(0.35, (f.heading - prevH) * 4));

  const wantStep = airSpeed * dt;
  const cap = approachAllowedStep(ctx, f, Infinity); // 後機速度受前機約束
  const stepDist = Math.min(wantStep, cap);
  const snapSlack = Math.min(6, cap - stepDist);
  if (dist <= stepDist + snapSlack) {
    f.pos = { ...target };
    f.waypoints.shift();
    if (f.waypoints.length === 1) {
      f.phase = 'FINAL';
      f.statusText = `五邊最後進場 RWY ${f.assignedRunway}`;
    } else if (f.waypoints.length === 0) {
      beginLandingRoll(ctx, f);
    }
  } else {
    f.pos.x += (dx / dist) * stepDist;
    f.pos.y += (dy / dist) * stepDist;
  }

  // Smooth altitude descent
  const touchPt = f.waypoints[f.waypoints.length - 1] ?? target;
  const distToTouch = distance(f.pos, touchPt);
  f.altitude = Math.max(0.06, Math.min(1, distToTouch / 240));
}

export function stepGoAround(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt } = env;
  // 先沿拉起點爬升，再沿固定路徑併回盤旋橢圓；併入點是橢圓上的點，到達時位置本來就貼在橢圓上，不會瞬移。
  const climb = f.waypoints[0];
  let target: Vec2;
  if (climb) {
    target = climb;
  } else {
    f.holdingAngle = (f.holdingAngle + dt * ctx.tuning.holdingOrbitSpeed) % 1; // 併入點隨橢圓上的班機一起前進
    const slot = findFreeHoldingAngle(ctx, f, f.holdingAngle);
    if (slot === null) return; // 盤旋圈沒有空位：先在原地等
    f.holdingAngle = slot;
    target = sampleHoldingRacetrack(slot).pos;
  }
  const dx = target.x - f.pos.x;
  const dy = target.y - f.pos.y;
  const dist = Math.hypot(dx, dy);
  f.heading = lerpAngle(f.heading, Math.atan2(dy, dx), Math.min(1, dt * 6));
  f.altitude = Math.min(1, f.altitude + dt * 0.7);
  const orbitPxPerSec = ctx.tuning.holdingOrbitSpeed * HOLD_LAP_PX;
  const stepDist = Math.max(ctx.tuning.goAroundSpeed, orbitPxPerSec * 1.5) * dt;
  if (dist <= stepDist + 0.5) {
    f.pos = { ...target };
    if (climb) {
      f.waypoints.shift();
      return;
    }
    f.phase = 'HOLDING';
    f.waitTimer = 0;
    f.pendingRunway = null;
    f.statusText = '重飛返回盤旋區';
  } else {
    f.pos.x += (dx / dist) * stepDist;
    f.pos.y += (dy / dist) * stepDist;
  }
}

export function stepClimbOut(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt, spec } = env;
  f.phaseTimer += dt;
  const climbSpeed = ctx.tuning.climbOutSpeed * spec.airSpeedMult;
  f.pos.x += Math.cos(f.heading) * climbSpeed * dt;
  f.pos.y += Math.sin(f.heading) * climbSpeed * dt - 22 * dt;
  f.altitude = Math.min(1.2, f.altitude + dt * 0.45);
  if (f.pos.x < -80 || f.pos.x > 1280 || f.pos.y < -60) {
    f.phase = 'COMPLETED';
    if (ctx.state.selectedFlightId === f.id) {
      ctx.state.selectedFlightId = null;
    }
  }
}
