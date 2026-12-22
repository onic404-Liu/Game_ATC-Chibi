// 資料條的「下一步」提示：用白話說明這架班機現在卡在誰身上、接下來要做什麼。
import { gateWithShape } from './map';
import { Flight } from './types';
import { SimContext } from './sim/types';
import { describeOccupancy, gateShortageReason, landingConflictSoon, runwayOccupancy } from './sim/airportResources';
import { isRunwayLocked, tailwindKt } from './sim/wind';
import { hasPendingCommand } from './sim/radio';
import { groundPatienceFor, holdingPatienceFor } from './sim/special';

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
      {
        const shortage = gateShortageReason(ctx, f.id);
        if (shortage) return { kind: 'wait', text: `${shortage}：先推出一架班機，才能放行進場` };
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
      if (f.standby) return { kind: 'you', text: '待機中：按 5 解除，繼續滑行' };
      return f.assignedGate
        ? { kind: 'auto', text: `自動滑向 ${gateWithShape(f.assignedGate)}` }
        : { kind: 'you', text: '快滑到等待點了，準備指定機門' };
    case 'TAXI_WAIT':
      return { kind: 'you', text: '等你指定機門' };
    case 'TURNAROUND':
      return { kind: 'wait', text: '地勤整備中，完成後可後推滑行' };
    case 'READY_DEP':
      return { kind: 'you', text: `等你後推滑行（逆風 RWY ${rec} 最好）` };
    case 'PUSHBACK':
      return { kind: 'auto', text: '後推中，接著自動滑向跑道頭' };
    case 'TAXI_OUT':
      if (f.standby) return { kind: 'you', text: '待機中：按 5 解除，繼續滑行' };
      return { kind: 'auto', text: `自動滑向 RWY ${f.assignedRunway} 等待線` };
    case 'HOLD_SHORT': {
      if (isRunwayLocked(ctx, f.assignedRunway)) {
        return { kind: 'you', text: `RWY ${f.assignedRunway} 強風順風封鎖，請改道` };
      }
      const busy = runwayOccupancy(ctx, f.id);
      if (busy) return { kind: 'wait', text: `等跑道淨空（${describeOccupancy(busy)}）` };
      const arriving = landingConflictSoon(ctx, f.id);
      if (arriving) return { kind: 'wait', text: `${arriving.callsign} 快到跑頭，等它落地再進跑道` };
      const tw = Math.round(tailwindKt(ctx.state.wind, f.assignedRunway));
      return { kind: 'you', text: tw >= 1 && rec !== f.assignedRunway ? `跑道淨空：叫它進跑道待命（順風 ${tw} 節有中止風險）` : '跑道淨空：叫它進跑道待命，或直接核准起飛' };
    }
    case 'LINE_UP': {
      const busy = runwayOccupancy(ctx, f.id);
      if (busy) return { kind: 'wait', text: `等跑道淨空（${describeOccupancy(busy)}）` };
      const arriving = landingConflictSoon(ctx, f.id);
      if (arriving) return { kind: 'you', text: `${arriving.callsign} 快到了！趕快核准起飛，否則它要重飛` };
      return { kind: 'you', text: '已在跑道上待命，等你核准起飛' };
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

/** 三級通知：info＝通知（藍）、caution＝注意（橘）、warning＝警告（紅）。HUD 提示、資料條時限共用。 */
export type NoticeLevel = 'info' | 'caution' | 'warning';

/** 剩餘不到這麼多秒就從 info 升為 caution。 */
export const STRIP_CAUTION_SEC = 10;

export interface StripTimer {
  /** 還剩幾秒（延誤後為 0）。 */
  remainingSec: number;
  /** 延誤了幾秒（未延誤為 0）。 */
  lateSec: number;
  level: NoticeLevel;
  /** 復誦中：計時暫停。 */
  paused: boolean;
}

/**
 * 資料條時限：等玩家下令的階段，耐心值（調校面板可調）減掉已等待秒數。
 * 超過耐心值＝延誤（紅），與壓力脈衝、準點評等用同一個 waitTimer，所以數字不會與規則脫節。
 * 不需要玩家下令的階段回傳 null。
 */
export function stripTimer(ctx: SimContext, f: Flight): StripTimer | null {
  const t = ctx.tuning;
  let patience: number;
  switch (f.phase) {
    case 'HOLDING':
      if (f.pendingRunway) return null; // 已預約放行：耐心計時暫停
      patience = holdingPatienceFor(t, f);
      break;
    case 'TAXI_WAIT':
      patience = t.taxiAssignPatienceSec;
      break;
    case 'READY_DEP':
    case 'HOLD_SHORT':
    case 'LINE_UP':
      patience = groundPatienceFor(t, f);
      break;
    default:
      return null;
  }
  const left = patience - f.waitTimer;
  const lateSec = Math.max(0, -left);
  const remainingSec = Math.max(0, left);
  const level: NoticeLevel = lateSec > 0 ? 'warning' : remainingSec <= STRIP_CAUTION_SEC ? 'caution' : 'info';
  return { remainingSec, lateSec, level, paused: hasPendingCommand(ctx, f.id) };
}
