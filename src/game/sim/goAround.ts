// 重飛與空中安全檢查：雷雨雲、跑道佔用、機門不足、間距不足。
import { distance, GROUND_NODES } from '../map';
import { SimContext } from './types';
import { pushRadio, emitSound } from './radio';
import { addPopup, setCat } from './effects';
import { addStress } from './scoring';
import { hasGateOrOpening, isRunwayOccupied } from './airportResources';

export function triggerGoAround(ctx: SimContext, flightId: string, voluntary: boolean, reason: string): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f) return;
  if (f.phase !== 'APPROACH' && f.phase !== 'FINAL') return;

  f.phase = 'GO_AROUND';
  f.visualMood = 'sweat';
  f.moodTimer = ctx.tuning.planeMoodSec * 1.25;
  f.waypoints = [
    {
      x: f.pos.x + Math.cos(f.heading) * 140,
      y: Math.max(165, f.pos.y - 65),
    },
  ];
  f.statusText = '重飛拉起中！';

  if (voluntary) {
    addStress(ctx, ctx.tuning.voluntaryGoAroundStress, 'VOLUNTARY_GO_AROUND');
  } else {
    ctx.state.combo = 1;
    addStress(ctx, ctx.tuning.forcedGoAroundStress, 'FORCED_GO_AROUND');
    ctx.state.stats.goArounds++;
    const reasons = ctx.state.report.forcedGoAroundReasons;
    reasons[reason] = (reasons[reason] ?? 0) + 1;
    setCat(ctx, 'alert', `哎呀！${f.callsign} ${reason}，已自動安全重飛！注意跑道淨空與間距喔！`, 6);
  }

  addPopup(ctx, f.pos, voluntary ? '主動重飛!' : '重飛! GO AROUND!', '#ff5b5b');
  emitSound(ctx, 'goAround');
  pushRadio(ctx, 
    'TWR',
    `[TWR] ${f.callsign} ${reason}，執行重飛爬升回盤旋區！`,
    `${f.callsign}, going around!`,
    'warn'
  );
}

export function checkAirborneSafety(ctx: SimContext): void {
  const activeFinal = ctx.state.flights.filter((f) => f.phase === 'FINAL' || f.phase === 'APPROACH');

  // 1. Thundercloud hazard
  if (ctx.state.thundercloud.active) {
    for (const f of activeFinal) {
      if (distance(f.pos, ctx.state.thundercloud.pos) < ctx.state.thundercloud.radius * 0.72) {
        triggerGoAround(ctx, f.id, false, '遇雷雨雲遮蔽');
        return;
      }
    }
  }

  // 2. Final approach preview conflict (early warning Go-Around just before touchdown)
  for (const f of activeFinal) {
    if (f.phase !== 'FINAL') continue;
    const threshold = GROUND_NODES[f.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
    const distTh = distance(f.pos, threshold);
    if (distTh < ctx.tuning.finalCheckDistPx) {
      if (isRunwayOccupied(ctx, f.id)) {
        triggerGoAround(ctx, f.id, false, '跑道佔用中');
        return;
      }
      if (!hasGateOrOpening(ctx, f.id)) {
        triggerGoAround(ctx, f.id, false, '停機坪無空位');
        return;
      }
    }
  }

  // 3. Airborne separation on approach/final
  for (let i = 0; i < activeFinal.length; i++) {
    for (let j = i + 1; j < activeFinal.length; j++) {
      const a = activeFinal[i];
      const b = activeFinal[j];
      if (distance(a.pos, b.pos) < ctx.tuning.airSeparationPx) {
        // Send trailing plane around
        const thresholdA = GROUND_NODES[a.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
        const thresholdB = GROUND_NODES[b.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
        const trailing = distance(a.pos, thresholdA) > distance(b.pos, thresholdB) ? a : b;
        triggerGoAround(ctx, trailing.id, false, '空中安全間距不足');
        return;
      }
    }
  }
}
