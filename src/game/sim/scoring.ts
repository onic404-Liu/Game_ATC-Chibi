// 計分與壓力：降落／起飛得分、連鎖、壓力增減與報告統計。
import { Flight, StressEvent, StressSource } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { pushRadio, emitSound } from './radio';
import { spokenCallsign, spokenRunway } from './phraseology';
import { addPopup, setCat } from './effects';
import { isPriorityArrival } from './special';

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
    relieveStress(ctx, ctx.tuning.headwindStressRelief);
    if (ctx.state.combo >= 2) emitSound(ctx, 'combo');
  }

  if (isPriorityArrival(f)) {
    relieveStress(ctx, ctx.tuning.sosStressRelief);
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
    relieveStress(ctx, ctx.tuning.headwindStressRelief);
    if (ctx.state.combo >= 2) {
      emitSound(ctx, 'combo');
      setCat(ctx, 
        ctx.state.combo >= 4 ? 'victory' : 'happy',
        `漂亮起飛！COMBO x${ctx.state.combo} 達成！繼續保持順暢節奏！`,
        4
      );
    }
  }

  if (f.special === 'SCRAMBLE') {
    relieveStress(ctx, ctx.tuning.sosStressRelief);
    addScore(ctx, 150);
    setCat(ctx, 'victory', `緊急升空成功！${f.callsign} 已出擊，額外 +150，壓力大幅下降！`, 5);
    f.special = 'NONE';
  }
  f.visualMood = 'happy';
  f.moodTimer = ctx.tuning.planeMoodSec;
  const label = isHeadwind ? `+${pts} ★起飛 x${ctx.state.combo}` : `+${pts} 起飛`;
  addPopup(ctx, f.pos, label, '#ffe04d');
}

let reactionPopupSeq = 0;

/**
 * 關鍵指令（進場許可、起飛許可）反應加成：班機等得越短，加分越多，線性遞減到 0。
 * 時限 = 該班耐心秒數 x reactionWindowFrac。只加分數，不碰 combo、壓力與準點報告（S/A/B/C 不受影響）。
 * 每班每種指令只算一次，更正許可或重飛後再放行不重複給。
 */
export function awardReactionBonus(ctx: SimContext, f: Flight, kind: 'land' | 'takeoff', waitedSec: number, patienceSec: number): void {
  const paid = (f.reactionPaid ??= {});
  if (paid[kind]) return;
  paid[kind] = true;
  const window = patienceSec * ctx.tuning.reactionWindowFrac;
  if (window <= 0) return;
  const pts = Math.round(ctx.tuning.reactionBonusMaxPts * Math.max(0, 1 - waitedSec / window));
  if (pts <= 0) return;
  addScore(ctx, pts);
  ctx.state.stats.quickClearances++;
  ctx.state.stats.reactionPts += pts;
  // 浮動字卡用負號獨立編號：全域流水號會影響班機 id（地面讓路誰先走），不能因為多一個加分字卡就改變模擬走向。
  ctx.state.popups.push({ id: -(++reactionPopupSeq), pos: { x: f.pos.x, y: f.pos.y - 24 }, text: `+${pts} ⚡反應`, color: '#6fd3ff', age: 0, duration: ctx.tuning.popupDurationSec });
}

export function addScore(ctx: SimContext, pts: number): void {
  ctx.state.score += pts;
}

function trackPeak(ctx: SimContext): void {
  const report = ctx.state.report;
  if (ctx.state.stress > report.peakStress) {
    report.peakStress = ctx.state.stress;
    report.peakStressAt = ctx.state.elapsedTime;
  }
}

/** 壓力增加：記入回顧時間線並通知 HUD。新增失誤類型時，擴充 StressSource 與 stressInfo.ts 即可。 */
export function raiseStress(
  ctx: SimContext,
  source: StressSource,
  amount: number,
  who?: { flight?: Flight; detail?: string }
): void {
  if (amount <= 0) return;
  const { state, callbacks } = ctx;
  state.stress = Math.min(100, state.stress + amount); // 壓力只是提示，滿了也不會失敗
  state.report.stressAdded[source] += amount;
  const event: StressEvent = {
    at: state.elapsedTime,
    amount,
    source,
    callsign: who?.flight?.callsign,
    detail: who?.detail,
  };
  state.report.stressLog.push(event);
  if (who?.flight && !state.report.delayedFlights[who.flight.id]) {
    state.report.delayedFlights[who.flight.id] = { callsign: who.flight.callsign, source, at: state.elapsedTime, detail: who.detail };
  }
  trackPeak(ctx);
  callbacks.onStress?.(event);
}

/** 壓力下降（逆風、同色門、緊急機降落）。 */
export function relieveStress(ctx: SimContext, amount: number): void {
  if (amount <= 0) return;
  ctx.state.report.stressRelieved += amount;
  ctx.state.stress = Math.max(0, ctx.state.stress - amount);
  ctx.callbacks.onRelief?.(amount);
}

/** 等待壓力的脈衝間隔（秒）：超過耐心值後，每隔這麼久加一次壓力，而不是每幀連續累加。 */
export const WAIT_STRESS_PULSE_SEC = 5;

/**
 * 班機等太久的壓力：waitTimer 超過耐心值後每 WAIT_STRESS_PULSE_SEC 加一次
 * （每次 = 原本的每秒速率 x 間隔，總量與連續累加大致相當）。呼叫前 waitTimer 須已加上本幀 dt。
 */
export function stepWaitStress(
  ctx: SimContext,
  f: Flight,
  dt: number,
  patienceSec: number,
  ratePerSec: number,
  source: StressSource
): void {
  // 脈衝落在每段間隔的中點（超時 2.5s、7.5s…），期望總量才與連續累加一致。
  const over = f.waitTimer - patienceSec - WAIT_STRESS_PULSE_SEC / 2;
  if (over < 0) return;
  const prevOver = over - dt;
  const idx = Math.floor(over / WAIT_STRESS_PULSE_SEC);
  const prevIdx = prevOver < 0 ? -1 : Math.floor(prevOver / WAIT_STRESS_PULSE_SEC);
  if (idx <= prevIdx) return;
  raiseStress(ctx, source, (idx - prevIdx) * ratePerSec * ctx.tuning.waitStressRateMult * WAIT_STRESS_PULSE_SEC, { flight: f });
}
