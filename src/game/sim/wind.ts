// 風與跑道：由風向角度與跑道方向算出逆風／順風分量，進而決定推薦跑道、順風後果與強風封鎖。
import { RunwayId } from '../types';
import { SimContext } from './types';
import { pushRadio, emitSound } from './radio';
import { setCat } from './effects';
import { spokenRunway, spokenWind } from './phraseology';

/** 跑道朝向的羅盤角（RWY 09 朝東＝090°）。 */
const RUNWAY_HEADING_DEG: Record<RunwayId, number> = { '09': 90, '27': 270 };

export function otherRunway(r: RunwayId): RunwayId {
  return r === '09' ? '27' : '09';
}

/** 羅盤角顯示成 001~360 三位數。 */
export function fmtWindDeg(deg: number): string {
  return String(((Math.round(deg) + 359) % 360 + 360) % 360 + 1).padStart(3, '0');
}

interface WindLike {
  directionDeg: number;
  speedKt: number;
}

/** 沿跑道的逆風分量（節）：正＝逆風，負＝順風。風從跑道正前方吹來時等於全部風速。 */
export function headwindKt(w: WindLike, runway: RunwayId): number {
  const rad = ((w.directionDeg - RUNWAY_HEADING_DEG[runway]) * Math.PI) / 180;
  return w.speedKt * Math.cos(rad);
}

/** 順風分量（節，≥0）。 */
export function tailwindKt(w: WindLike, runway: RunwayId): number {
  return Math.max(0, -headwindKt(w, runway));
}

/** 逆風較大的那條跑道；兩邊差不多（側風）時維持原本的，避免推薦在中間來回跳。 */
export function pickRecommendedRunway(w: WindLike, current: RunwayId): RunwayId {
  const h = headwindKt(w, '09');
  if (h >= 1) return '09';
  if (h <= -1) return '27';
  return current;
}

export function isRunwayLocked(ctx: SimContext, runway: RunwayId): boolean {
  return tailwindKt(ctx.state.wind, runway) >= ctx.tuning.tailwindLockKt;
}

/** 順風起飛中止機率（0~1）。 */
export function takeoffAbortChance(ctx: SimContext, runway: RunwayId): number {
  const t = ctx.tuning;
  const over = tailwindKt(ctx.state.wind, runway) - t.tailwindAbortStartKt;
  return Math.min(t.tailwindAbortMaxChance, Math.max(0, over * t.tailwindAbortPerKt));
}

/** 順風降落時落地滾行時間的拉長倍數（≥1，最多 2 倍）。 */
export function landingRollStretch(ctx: SimContext, runway: RunwayId): number {
  return Math.min(2, 1 + tailwindKt(ctx.state.wind, runway) * ctx.tuning.tailwindLandingRollPerKt);
}

/** 順風太大時落地距離不足、被迫重飛的機率（0~1）。 */
export function landingGoAroundChance(ctx: SimContext, runway: RunwayId): number {
  const t = ctx.tuning;
  const over = tailwindKt(ctx.state.wind, runway) - t.tailwindGoAroundStartKt;
  return Math.min(0.8, Math.max(0, over * t.tailwindGoAroundPerKt));
}

/** 每格：風向／風速朝目標慢慢變化，推薦跑道與封鎖狀態跟著實際風向走，變化時提示。 */
export function updateWind(ctx: SimContext, dt: number): void {
  const w = ctx.state.wind;
  const t = ctx.tuning;

  const dDeg = w.targetDeg - w.directionDeg;
  const stepDeg = t.windTurnDegPerSec * dt;
  w.directionDeg = Math.abs(dDeg) <= stepDeg ? w.targetDeg : w.directionDeg + Math.sign(dDeg) * stepDeg;
  const dKt = w.targetKt - w.speedKt;
  const stepKt = t.windChangeKtPerSec * dt;
  w.speedKt = Math.abs(dKt) <= stepKt ? w.targetKt : w.speedKt + Math.sign(dKt) * stepKt;

  const rec = pickRecommendedRunway(w, w.recommendedRunway);
  if (rec !== w.recommendedRunway) {
    w.recommendedRunway = rec;
    announceRecommendation(ctx, rec);
  }

  const locked = isRunwayLocked(ctx, '09') ? '09' : isRunwayLocked(ctx, '27') ? '27' : null;
  if (locked !== w.lockedRunway) {
    const prev = w.lockedRunway;
    w.lockedRunway = locked;
    announceLock(ctx, locked, prev);
  }
}

/** 播報用的風：風向還在轉的時候報「轉向的目標」，風向牌最後停下的數字才會和播報一致。 */
export function announcedWindDeg(w: { directionDeg: number; targetDeg: number }): number {
  return w.targetDeg;
}

function windText(ctx: SimContext): string {
  const w = ctx.state.wind;
  return `${fmtWindDeg(announcedWindDeg(w))}° ${Math.round(w.targetKt)} 節`;
}

function announceRecommendation(ctx: SimContext, rec: RunwayId): void {
  const w = ctx.state.wind;
  const other = otherRunway(rec);
  const tw = Math.round(tailwindKt({ directionDeg: w.targetDeg, speedKt: w.targetKt }, other));
  emitSound(ctx, 'windShift');
  pushRadio(
    ctx,
    'ATIS',
    `[ATIS] 風向轉為 ${windText(ctx)}，建議使用跑道 ${rec}（逆風）；跑道 ${other} 變成順風 ${tw} 節。`,
    `${spokenWind(Math.round(announcedWindDeg(w) / 10) * 10, Math.round(w.targetKt))}, runway ${spokenRunway(rec)} in use.`,
    'warn'
  );
  setCat(
    ctx,
    'alert',
    `風正轉向 ${fmtWindDeg(announcedWindDeg(w))}°！迎著風的是 RWY ${rec}（逆風）。RWY ${other} 變成順風：起飛可能中止、降落滾行更長，盡量改用 RWY ${rec}。`,
    7.5
  );
}

function announceLock(ctx: SimContext, locked: RunwayId | null, prev: RunwayId | null): void {
  const w = ctx.state.wind;
  if (locked) {
    const tw = Math.round(tailwindKt(w, locked));
    pushRadio(
      ctx,
      'ATIS',
      `[ATIS] 強風！跑道 ${locked} 順風 ${tw} 節超過上限，暫停使用。`,
      `Runway ${spokenRunway(locked)} closed, tailwind exceeds limits.`,
      'warn'
    );
    setCat(
      ctx,
      'alert',
      `風太強了！RWY ${locked} 的順風達 ${tw} 節，飛機會來不及起飛或煞不住，所以這條跑道暫時關閉，全部改用 RWY ${otherRunway(locked)}。`,
      7.5
    );
  } else if (prev) {
    pushRadio(
      ctx,
      'ATIS',
      `[ATIS] 風勢減弱，跑道 ${prev} 恢復使用。`,
      `Runway ${spokenRunway(prev)} reopened.`,
      'info'
    );
  }
}
