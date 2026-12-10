// 空中階段：雷達接近、盤旋、進場／五邊、重飛爬升、離場爬升。
import { distance, lerpAngle, sampleHoldingRacetrack } from '../map';
import { Flight } from '../types';
import { SimContext, PhaseEnv } from './types';
import { addStress } from './scoring';
import { assignBestGate } from './airportResources';
import { beginLandingRoll } from './taxi';
import { advanceHolding, approachAllowedStep, findFreeHoldingAngle } from './separation';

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
    assignBestGate(ctx, f);
    if (!ctx.state.selectedFlightId) {
      ctx.state.selectedFlightId = f.id;
    }
  }
}

export function stepHolding(ctx: SimContext, f: Flight, env: PhaseEnv): void {
  const { dt, spec, speedFactor } = env;
  // 後機不得追過前機：到最小間距就跟著前機的速度走
  f.holdingAngle = advanceHolding(
    ctx,
    f,
    (f.holdingAngle + dt * ctx.tuning.holdingOrbitSpeed * spec.airSpeedMult * speedFactor) % 1
  );
  const sample = sampleHoldingRacetrack(f.holdingAngle);
  const prevH = f.heading;
  f.pos = { ...sample.pos };
  f.heading = lerpAngle(f.heading, sample.heading, Math.min(1, dt * 8));
  f.bankAngle = Math.max(-0.32, Math.min(0.32, (f.heading - prevH) * 5));
  f.altitude = 1;

  f.waitTimer += dt;
  const patience = f.special === 'SOS' ? ctx.tuning.sosPatienceSec : ctx.tuning.holdingPatienceSec;
  if (f.waitTimer > patience) {
    f.visualMood = 'sweat';
    addStress(ctx, (f.special === 'SOS' ? 1.5 : 0.75) * ctx.tuning.waitStressRateMult * dt, 'WAIT_HOLDING');
  }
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
  const target = f.waypoints[0] ?? sampleHoldingRacetrack(f.holdingAngle).pos;
  const dx = target.x - f.pos.x;
  const dy = target.y - f.pos.y;
  const dist = Math.hypot(dx, dy);
  f.heading = lerpAngle(f.heading, Math.atan2(dy, dx), Math.min(1, dt * 6));
  f.altitude = Math.min(1, f.altitude + dt * 0.7);
  const stepDist = ctx.tuning.goAroundSpeed * dt;
  if (dist <= stepDist + 10) {
    const slot = findFreeHoldingAngle(ctx, f, f.holdingAngle);
    if (slot === null) return; // 盤旋圈沒有空位：先在原地等
    f.holdingAngle = slot;
    f.phase = 'HOLDING';
    f.waitTimer = 0;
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
