// 單一班機每格更新：視覺計時後，依飛行階段分派給對應的階段處理函式。
import { Flight } from '../types';
import { getModelLiveSpec } from './modelSpec';
import { SimContext } from './types';
import { stepApproach, stepClimbOut, stepGoAround, stepHolding, stepRadarInbound } from './airbornePhases';
import {
  stepHoldShort,
  stepLineUp,
  stepLandingRoll,
  stepPushback,
  stepReadyDeparture,
  stepTakeoffRoll,
  stepTaxiIn,
  stepTaxiOut,
  stepTaxiWait,
  stepTurnaround,
} from './groundPhases';

export function updateFlight(ctx: SimContext, f: Flight, dt: number, msgDt: number): void {
  // Visual blink & mood decay
  f.blinkTimer -= dt;
  if (f.blinkTimer < -0.15) f.blinkTimer = 2.4 + Math.random() * 2.5;
  if (f.moodTimer > 0) {
    f.moodTimer -= msgDt;
    if (f.moodTimer <= 0) f.visualMood = 'normal';
  }

  const spec = getModelLiveSpec(ctx.tuning, f.model);
  const speedFactor =
    f.speedMode === 'FAST'
      ? ctx.tuning.speedCmdFastMult
      : f.speedMode === 'SLOW'
      ? ctx.tuning.speedCmdSlowMult
      : 1.0;
  const env = { dt, spec, speedFactor };

  switch (f.phase) {
    case 'RADAR_INBOUND':
      return stepRadarInbound(ctx, f, env);
    case 'HOLDING':
      return stepHolding(ctx, f, env);
    case 'APPROACH':
    case 'FINAL':
      return stepApproach(ctx, f, env);
    case 'GO_AROUND':
      return stepGoAround(ctx, f, env);
    case 'LANDING_ROLL':
      return stepLandingRoll(ctx, f, env);
    case 'TAXI_IN':
      return stepTaxiIn(ctx, f, env);
    case 'TAXI_WAIT':
      return stepTaxiWait(ctx, f, env);
    case 'TURNAROUND':
      return stepTurnaround(ctx, f, env);
    case 'READY_DEP':
      return stepReadyDeparture(ctx, f, env);
    case 'PUSHBACK':
      return stepPushback(ctx, f, env);
    case 'TAXI_OUT':
      return stepTaxiOut(ctx, f, env);
    case 'HOLD_SHORT':
      return stepHoldShort(ctx, f, env);
    case 'LINE_UP':
      return stepLineUp(ctx, f, env);
    case 'TAKEOFF_ROLL':
      return stepTakeoffRoll(ctx, f, env);
    case 'CLIMB_OUT':
      return stepClimbOut(ctx, f, env);
  }
}
