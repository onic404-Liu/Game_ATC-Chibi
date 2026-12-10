// 計分與壓力：降落／起飛得分、連鎖、壓力增減與報告統計。
import { Flight, StressSource } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { pushRadio, emitSound } from './radio';
import { spokenCallsign, spokenRunway } from './phraseology';
import { addPopup, setCat } from './effects';

export function awardLandingScore(ctx: SimContext, f: Flight): void {
  const spec = getModelLiveSpec(ctx.tuning, f.model);
  const isHeadwind = f.assignedRunway === ctx.state.wind.recommendedRunway;
  const mult = 1 + (ctx.state.combo - 1) * ctx.tuning.comboStepBonus;
  let pts = spec.scoreBonus + (isHeadwind ? ctx.tuning.headwindLandingBonusPts : 0);
  if (f.special === 'VIP') pts *= ctx.tuning.vipScoreMult;
  pts = Math.round(pts * mult);

  addScore(ctx, pts);
  ctx.state.stats.landings++;
  if (!isHeadwind) ctx.state.report.tailwindOps++;

  if (isHeadwind) {
    ctx.state.combo = Math.min(ctx.tuning.maxCombo, ctx.state.combo + 1);
    ctx.state.stats.headwindOps++;
    ctx.state.stats.maxCombo = Math.max(ctx.state.stats.maxCombo, ctx.state.combo);
    addStress(ctx, -ctx.tuning.headwindStressRelief);
    if (ctx.state.combo >= 2) emitSound(ctx, 'combo');
  }

  if (f.special === 'SOS') {
    addStress(ctx, -ctx.tuning.sosStressRelief);
    setCat(ctx, 'happy', `太神了！緊急班機 ${f.callsign} 安全降落，壓力大幅下降！`, 5);
  } else if (f.special === 'VIP' && ctx.state.combo >= 4) {
    setCat(ctx, 'victory', `VIP 專機 ${f.callsign} 完美落地！COMBO x${ctx.state.combo} 超讚！`, 4.5);
  }

  f.visualMood = 'happy';
  f.moodTimer = ctx.tuning.planeMoodSec;
  const label = isHeadwind ? `+${pts} ★逆風 x${ctx.state.combo}` : `+${pts} 著陸`;
  addPopup(ctx, f.pos, label, isHeadwind ? '#ffe04d' : '#7ef7b4');
  pushRadio(ctx, 'TWR', `[TWR] ${f.callsign} 已著陸 RWY ${f.assignedRunway}，歡迎回到海島。`, `${spokenCallsign(f.callsign)}, runway ${spokenRunway(f.assignedRunway)}, welcome. Taxi to gate.`, 'success', 'tower');
}

export function awardTakeoffScore(ctx: SimContext, f: Flight): void {
  const spec = getModelLiveSpec(ctx.tuning, f.model);
  const isHeadwind = f.assignedRunway === ctx.state.wind.recommendedRunway;
  const mult = 1 + (ctx.state.combo - 1) * ctx.tuning.comboStepBonus;
  let pts = spec.scoreBonus + 20 + (isHeadwind ? ctx.tuning.headwindTakeoffBonusPts : 0);
  if (f.special === 'VIP') pts *= ctx.tuning.vipScoreMult;
  pts = Math.round(pts * mult);

  addScore(ctx, pts);
  ctx.state.stats.takeoffs++;
  if (!isHeadwind) ctx.state.report.tailwindOps++;

  if (isHeadwind) {
    ctx.state.combo = Math.min(ctx.tuning.maxCombo, ctx.state.combo + 1);
    ctx.state.stats.headwindOps++;
    ctx.state.stats.maxCombo = Math.max(ctx.state.stats.maxCombo, ctx.state.combo);
    addStress(ctx, -ctx.tuning.headwindStressRelief);
    if (ctx.state.combo >= 2) {
      emitSound(ctx, 'combo');
      setCat(ctx, 
        ctx.state.combo >= 4 ? 'victory' : 'happy',
        `漂亮起飛！COMBO x${ctx.state.combo} 達成！繼續保持順暢節奏！`,
        4
      );
    }
  }

  f.visualMood = 'happy';
  f.moodTimer = ctx.tuning.planeMoodSec;
  const label = isHeadwind ? `+${pts} ★起飛 x${ctx.state.combo}` : `+${pts} 起飛`;
  addPopup(ctx, f.pos, label, '#ffe04d');
}

export function addScore(ctx: SimContext, pts: number): void {
  ctx.state.score += pts;
}

export function addStress(ctx: SimContext, delta: number, source?: StressSource): void {
  const report = ctx.state.report;
  if (delta > 0 && source) report.stressAdded[source] += delta;
  else if (delta < 0) report.stressRelieved -= delta;
  ctx.state.stress = Math.max(0, Math.min(100, ctx.state.stress + delta));
  if (ctx.state.stress > report.peakStress) {
    report.peakStress = ctx.state.stress;
    report.peakStressAt = ctx.state.elapsedTime;
  }
}
