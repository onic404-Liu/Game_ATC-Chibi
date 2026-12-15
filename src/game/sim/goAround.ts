// 重飛與空中安全檢查：雷雨雲、跑道佔用、機門不足、間距不足。
import { distance, GROUND_NODES, holdBottomParamAtX, holdTopParamAtX } from '../map';
import { Flight } from '../types';
import { SimContext } from './types';
import { pushExchange, emitSound, isCommandPending } from './radio';
import { spokenCallsign } from './phraseology';
import { addPopup, setCat } from './effects';
import { raiseStress } from './scoring';
import { hasGateOrOpening, runwayOccupancy } from './airportResources';

/** 貓咪解說：為什麼要重飛、下次怎麼避免（無線電只記發生了什麼）。 */
const GO_AROUND_WHY: Record<string, string> = {
  '遇雷雨雲遮蔽': '雷雨雲裡亂流和閃電都危險，不能穿過去降落。看到雲在進場路線上，就先讓班機盤旋或改用另一條跑道。',
  '跑道佔用中': '跑道上還有飛機沒清出去，後機不能降落！下次等前機離開跑道再放行，或讓後機多盤旋一下。',
  '停機坪無空位': '降落後沒有空機門可以停，會堵在地面。先推出停好的班機騰出機門，再放行降落。',
  '順風過大，落地距離不足': '順風太大，飛機被風推著跑，剩下的跑道不夠煞停，所以只好重飛。風大又順風時，改用逆風那條跑道降落就沒這個問題。',
  '空中安全間距不足': '兩架飛機靠太近了，後面那架要拉起來拉開距離。進場時可以讓後機減速，拉出安全間距。',
};

/** 重飛原因的英文念法（機師/塔台通報用）。 */
const REASON_SPOKEN: Record<string, string> = {
  '遇雷雨雲遮蔽': 'weather ahead',
  '跑道佔用中': 'runway occupied',
  '跑道上有班機待命': 'aircraft on the runway',
  '停機坪無空位': 'no gate available',
  '順風過大，落地距離不足': 'tailwind too strong',
  '空中安全間距不足': 'traffic separation',
  '改降另一條跑道': 'changing runway',
};

/** 重飛先沿機頭方向直線爬升的距離（px），之後以平緩的弧線轉向盤旋跑道上邊（朝東）。 */
const GO_AROUND_STRAIGHT_PX = 60;

/**
 * 重飛。塔台主動下令（voluntary）要等機師復誦完才拉起；
 * 系統判定的強制重飛（跑道佔用、間距不足等）是機師自己發現危險，先喊話再立刻拉起（機師有權自行重飛），塔台隨後回覆收到。
 */
export function triggerGoAround(ctx: SimContext, flightId: string, voluntary: boolean, reason: string): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f) return;
  if (f.phase !== 'APPROACH' && f.phase !== 'FINAL') return;

  const cs = spokenCallsign(f.callsign);
  const why = REASON_SPOKEN[reason];
  const exchange = voluntary
    ? {
        sender: 'TWR',
        callsign: f.callsign,
        tower: {
          text: `[TWR] ${f.callsign}，重飛！${reason === '塔台主動指令重飛' ? '' : reason + '。'}`,
          spoken: `${cs}, go around${why ? `, ${why}` : ''}!`,
        },
        pilot: {
          text: `[${f.callsign}] 復誦：重飛。`,
          spoken: `Going around, ${cs}.`,
        },
        tone: 'warn' as const,
      }
    : {
        // 機師自己發現危險（跑道佔用、間距不足…）：先喊「重飛」並立刻拉起，塔台再回覆收到
        sender: 'TWR',
        callsign: f.callsign,
        pilotFirst: true,
        pilot: {
          text: `[${f.callsign}] 重飛！${reason}。`,
          spoken: `${cs}, going around${why ? `, ${why}` : ''}!`,
        },
        tower: {
          text: `[TWR] ${f.callsign}，收到，重飛，爬升後回盤旋區。`,
          spoken: `${cs}, roger, climb and rejoin the hold.`,
        },
        tone: 'warn' as const,
      };
  const action = `${f.callsign} 拉起爬升，回到盤旋區`;

  if (!voluntary) {
    executeGoAround(ctx, f, false, reason);
    pushExchange(ctx, { ...exchange, action });
    return;
  }
  if (isCommandPending(ctx, f.id, 'goaround')) return;
  pushExchange(ctx, exchange, {
    flightId: f.id,
    key: 'goaround',
    apply: () => {
      if (f.phase !== 'APPROACH' && f.phase !== 'FINAL') return null;
      executeGoAround(ctx, f, true, reason);
      return action;
    },
  });
}

function executeGoAround(ctx: SimContext, f: Flight, voluntary: boolean, reason: string): void {
  f.phase = 'GO_AROUND';
  f.phaseTimer = 0;
  f.visualMood = 'sweat';
  f.moodTimer = ctx.tuning.planeMoodSec * 1.25;
  // 重飛航線：先沿機頭方向直線爬升一小段，再以平緩的大半徑弧線往右上方轉，併回盤旋跑道上邊（朝東）。
  // 併入點選在機身東邊遠處，航線的仰角平緩，不會垂直往上拉。
  f.waypoints = [{ x: f.pos.x + Math.cos(f.heading) * GO_AROUND_STRAIGHT_PX, y: f.pos.y + Math.sin(f.heading) * GO_AROUND_STRAIGHT_PX }];
  f.pendingRunway = null;
  f.holdingAngle = Math.cos(f.heading) > 0 ? holdTopParamAtX(f.pos.x + 40) : holdBottomParamAtX(f.pos.x - 40);
  f.phaseTimer = 0;
  f.statusText = '重飛拉起中！';

  if (voluntary) {
    raiseStress(ctx, 'VOLUNTARY_GO_AROUND', ctx.tuning.voluntaryGoAroundStress, { flight: f });
  } else {
    ctx.state.combo = 1;
    raiseStress(ctx, 'FORCED_GO_AROUND', ctx.tuning.forcedGoAroundStress, { flight: f, detail: reason });
    ctx.state.stats.goArounds++;
    const reasons = ctx.state.report.forcedGoAroundReasons;
    reasons[reason] = (reasons[reason] ?? 0) + 1;
    setCat(ctx, 'alert', GO_AROUND_WHY[reason] ?? `${reason}，不能硬降，所以塔台自動叫它重飛。`, 6);
  }

  addPopup(ctx, f.pos, voluntary ? '主動重飛!' : '重飛! GO AROUND!', '#ff5b5b');
  emitSound(ctx, 'goAround');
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
      const busy = runwayOccupancy(ctx, f.id);
      if (busy) {
        triggerGoAround(ctx, f.id, false, busy.use === 'lineup' ? '跑道上有班機待命' : '跑道佔用中');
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
