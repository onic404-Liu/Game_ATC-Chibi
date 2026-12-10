// 即時調校：數值改變時同步修正進行中的班機。
import { GameTuning } from '../tuning';
import { getModelLiveSpec } from './modelSpec';
import { SimContext } from './types';

/** 調校面板改值時，把新數值即時套用到進行中的班機與計時器。 */
export function applyTuningChange(ctx: SimContext, next: GameTuning): void {
  const prev = ctx.tuning;
  ctx.tuning = { ...next };

  if (next.stageDurationSec !== prev.stageDurationSec) {
    ctx.state.stageTimeRemaining = Math.max(
      0,
      Math.min(next.stageDurationSec, ctx.state.stageTimeRemaining + (next.stageDurationSec - prev.stageDurationSec))
    );
  }
  ctx.state.targetScore = next.targetScore3Star;
  ctx.state.thundercloud.radius = next.thunderRadiusPx;

  for (const f of ctx.state.flights) {
    const spec = getModelLiveSpec(ctx.tuning, f.model);
    if (f.phase === 'TURNAROUND') {
      const ratio = f.phaseDuration > 0 ? f.phaseTimer / f.phaseDuration : 0;
      const newTotal = f.isColorMatched
        ? Math.max(1, Math.round(spec.turnaroundSec * next.colorMatchTurnaroundMult))
        : spec.turnaroundSec;
      f.turnaroundTotal = newTotal;
      f.phaseDuration = newTotal;
      f.phaseTimer = Math.min(newTotal, ratio * newTotal);
      f.statusText = f.isColorMatched ? `★同色快速整備 (${newTotal}s)` : `地勤整備中 (${newTotal}s)`;
    } else if (f.phase === 'TAKEOFF_ROLL') {
      const ratio = f.phaseDuration > 0 ? f.phaseTimer / f.phaseDuration : 0;
      const newDur = Math.max(0.25, spec.rollSec / next.takeoffRollSpeedMult);
      f.phaseDuration = newDur;
      f.phaseTimer = Math.min(newDur, ratio * newDur);
    } else if (f.phase === 'LANDING_ROLL') {
      const ratio = f.phaseDuration > 0 ? f.phaseTimer / f.phaseDuration : 0;
      const newDur = Math.max(0.25, (spec.rollSec / next.landingRollSpeedMult) * (f.rollStretch ?? 1));
      f.phaseDuration = newDur;
      f.phaseTimer = Math.min(newDur, ratio * newDur);
    } else if (f.phase === 'PUSHBACK') {
      const ratio = f.phaseDuration > 0 ? f.phaseTimer / f.phaseDuration : 0;
      const newDur = Math.max(0.2, next.pushbackSec);
      f.phaseDuration = newDur;
      f.phaseTimer = Math.min(newDur, ratio * newDur);
    } else if (f.phase === 'RADAR_INBOUND' && next.radarInboundSec !== prev.radarInboundSec) {
      const ratio = prev.radarInboundSec > 0 ? f.radarTimer / prev.radarInboundSec : 1;
      f.radarTimer = Math.max(0.1, ratio * next.radarInboundSec);
      f.phaseDuration = next.radarInboundSec;
    }
  }

  for (const p of ctx.state.popups) {
    p.duration = next.popupDurationSec;
  }

  if (ctx.state.catMessageTimer > 0 && ctx.state.catMessageTimer < 900 && prev.catMessageDurationMult > 0) {
    ctx.state.catMessageTimer *= next.catMessageDurationMult / prev.catMessageDurationMult;
  }
}
