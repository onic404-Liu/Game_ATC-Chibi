// 資料條的「下一步」提示：用白話說明這架班機現在卡在誰身上、接下來要做什麼。
import { gateWithShape } from './map';
import { Flight } from './types';
import { SimContext } from './sim/types';
import { isRunwayOccupied } from './sim/airportResources';
import { isRunwayLocked, tailwindKt } from './sim/wind';

/** you＝輪到玩家操作；wait＝在等別的條件；auto＝系統自動處理，不用管。 */
export type NextStepKind = 'you' | 'wait' | 'auto';

export interface NextStep {
  kind: NextStepKind;
  text: string;
}

export function nextStepFor(ctx: SimContext, f: Flight): NextStep {
  const rec = ctx.state.wind.recommendedRunway;
  switch (f.phase) {
    case 'RADAR_INBOUND':
      return { kind: 'auto', text: '雷達接近中，進入空域後會開始盤旋' };
    case 'HOLDING':
      if (f.pendingRunway) {
        return { kind: 'wait', text: `已預約 RWY ${f.pendingRunway}：繞到旗子離場點就進場` };
      }
      return { kind: 'you', text: `等你核准進場（逆風 RWY ${rec} 最好）` };
    case 'APPROACH':
      return { kind: 'wait', text: `進場 RWY ${f.assignedRunway} 中，等對準跑道` };
    case 'FINAL':
      return { kind: 'wait', text: `最後進場，跑道淨空才會落地` };
    case 'GO_AROUND':
      return { kind: 'wait', text: '重飛中，回盤旋區後再放行' };
    case 'LANDING_ROLL':
      return { kind: 'wait', text: f.assignedGate ? `落地滾行，之後滑向 ${gateWithShape(f.assignedGate)}` : '落地滾行，脫離跑道後要指定機門' };
    case 'TAXI_IN':
      return f.assignedGate
        ? { kind: 'auto', text: `自動滑向 ${gateWithShape(f.assignedGate)}` }
        : { kind: 'you', text: '快滑到等待點了，準備指定機門' };
    case 'TAXI_WAIT':
      return { kind: 'you', text: '等你指定機門（同色門整備減半）' };
    case 'TURNAROUND':
      return { kind: 'wait', text: '地勤整備中，完成後可後推滑行' };
    case 'READY_DEP':
      return { kind: 'you', text: `等你後推滑行（逆風 RWY ${rec} 最好）` };
    case 'PUSHBACK':
      return { kind: 'auto', text: '後推中，接著自動滑向跑道頭' };
    case 'TAXI_OUT':
      return { kind: 'auto', text: `自動滑向 RWY ${f.assignedRunway} 等待線` };
    case 'HOLD_SHORT': {
      if (isRunwayLocked(ctx, f.assignedRunway)) {
        return { kind: 'you', text: `RWY ${f.assignedRunway} 強風順風封鎖，請改道` };
      }
      if (isRunwayOccupied(ctx, f.id)) return { kind: 'wait', text: '等跑道淨空' };
      const tw = Math.round(tailwindKt(ctx.state.wind, f.assignedRunway));
      return { kind: 'you', text: tw >= 1 && rec !== f.assignedRunway ? `等你核准起飛（順風 ${tw} 節有中止風險）` : '跑道淨空，等你核准起飛' };
    }
    case 'TAKEOFF_ROLL':
      return { kind: 'auto', text: '起飛滾行中' };
    case 'CLIMB_OUT':
      return { kind: 'auto', text: '爬升離場，即將離開空域' };
    default:
      return { kind: 'auto', text: '' };
  }
}

/** 資料條右下角：停機位>跑道（原作手冊的寫法）。尚未指定機門以「—」表示。 */
export function stripRoute(f: Flight): string {
  return `${f.assignedGate ? gateWithShape(f.assignedGate) : '—'}>${stripRunway(f)}`;
}

/**
 * 資料條上的跑道：只顯示管制員已經決定的跑道。班機剛進雷達、還在盤旋沒放行，
 * 或在機門等待起飛還沒下令時，assignedRunway 只是生成當下的預設值，風向一轉就過時，所以顯示「—」。
 */
export function stripRunway(f: Flight): string {
  if (f.phase === 'RADAR_INBOUND') return '—';
  if (f.phase === 'HOLDING') return f.pendingRunway ?? '—';
  if (f.phase === 'READY_DEP') return '—';
  return f.assignedRunway;
}
