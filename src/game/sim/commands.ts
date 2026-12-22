// 右下角指令面板：依班機階段列出可用指令。
import { AIRLINES, GATE_AIRLINE, GATE_ORDER, gateWithShape } from '../map';
import { CommandAction, Flight, RunwayId } from '../types';
import { SimContext } from './types';
import { assignGate, describeOccupancy, gateShortageReason, isGateAvailableFor, hasQueueBehind, landingConflictSoon, runwayOccupancy } from './airportResources';
import { hasPendingCommand, isTakeoffClearancePending } from './radio';
import { holdExitEtaSec, pushbackBlocked } from './separation';
import { clearToApproach, toggleStandby, setFlightSpeed, clearPushback, rerouteHoldShort, clearTakeoff, lineUpAndWait } from './clearances';
import { isAutoFlight } from './seats';
import { triggerGoAround } from './goAround';
import { STANDBY_MAX_SEC } from './taxi';
import { isRunwayLocked, tailwindKt, takeoffAbortChance } from './wind';

type RunwayOp = 'approach' | 'push' | 'takeoff';

/** 離場排隊上限：滑行道只有一條，排太多會堵住落地班機脫離跑道（跑道被占用、起飛放行不了，互相卡死）。 */
const DEPARTURE_QUEUE_MAX = 3;

/** 依風況決定某條跑道按鈕的說明文字與外觀：逆風、順風警告、強風封鎖。 */
function runwayNote(ctx: SimContext, runway: RunwayId, op: RunwayOp): { sub: string; variant: CommandAction['variant']; locked: boolean; tailwind: boolean } {
  const tw = Math.round(tailwindKt(ctx.state.wind, runway));
  if (isRunwayLocked(ctx, runway)) {
    return { sub: `⛔ 強風順風 ${tw} 節，暫停使用`, variant: 'disabled', locked: true, tailwind: true };
  }
  if (ctx.state.wind.recommendedRunway === runway) {
    const sub = op === 'approach' ? '★逆風獎勵' : op === 'push' ? '★逆風推薦 (騰空機門)' : '★逆風起飛加分！';
    return { sub, variant: 'green', locked: false, tailwind: false };
  }
  if (tw < 1) {
    return { sub: '側風，沒有逆風加成', variant: 'slate', locked: false, tailwind: false };
  }
  if (op === 'takeoff') {
    const pct = Math.round(takeoffAbortChance(ctx, runway) * 100);
    return { sub: pct > 0 ? `⚠ 順風 ${tw} 節！可能中止起飛 (${pct}%)` : `⚠ 順風 ${tw} 節`, variant: 'red', locked: false, tailwind: true };
  }
  const sub = op === 'approach' ? `⚠ 順風 ${tw} 節（滾行長）` : `⚠ 順風 ${tw} 節，起飛可能中止`;
  return { sub, variant: 'red', locked: false, tailwind: true };
}

/** 通話中（指令還在復誦）整排按鈕與快捷鍵都鎖住，復誦說完才解鎖。 */
export function getContextCommands(ctx: SimContext, flight: Flight | null): CommandAction[] {
  if (flight && isAutoFlight(ctx, flight)) return buildBaseCommands(ctx, null); // 防呆：自動席位的班機不接受指令
  const cmds = buildContextCommands(ctx, flight);
  if (!flight || !hasPendingCommand(ctx, flight.id)) return cmds;
  return cmds.map((c) => ({
    ...c,
    enabled: false,
    radioLocked: true,
    subLabel: '📻 通話中…',
    onExecute: () => {},
  }));
}

/** 地面滑行中的班機多一個「待機」按鈕（快捷鍵 5）：叫停讓行，再按一次繼續。 */
function buildContextCommands(ctx: SimContext, flight: Flight | null): CommandAction[] {
  const cmds = buildBaseCommands(ctx, flight);
  if (flight && (flight.phase === 'TAXI_IN' || flight.phase === 'TAXI_OUT')) {
    cmds.push({
      slot: 4,
      label: flight.standby ? '繼續滑行' : '待機（原地停住）',
      subLabel: flight.standby ? '解除待機，繼續前往目的地' : `讓其他班機先過；最多 ${STANDBY_MAX_SEC} 秒自動繼續`,
      variant: flight.standby ? 'green' : 'slate',
      enabled: true,
      onExecute: () => toggleStandby(ctx, flight.id),
    });
  }
  return cmds;
}

function buildBaseCommands(ctx: SimContext, flight: Flight | null): CommandAction[] {
  if (!flight) {
    return [
      { slot: 0, label: '請選擇班機', subLabel: '點擊飛機或右側資料條', variant: 'disabled', enabled: false, onExecute: () => {} },
      { slot: 1, label: '起飛 / 進場', subLabel: '等待指派中', variant: 'disabled', enabled: false, onExecute: () => {} },
      { slot: 2, label: '速度調整', subLabel: '空中可調整節奏', variant: 'disabled', enabled: false, onExecute: () => {} },
      { slot: 3, label: '自動重飛保護', subLabel: '衝突時安全拉起', variant: 'disabled', enabled: false, onExecute: () => {} },
    ];
  }

  const rec = ctx.state.wind.recommendedRunway;

  // Arrivals in Holding：放行＝預約，飛機繼續盤旋，經過離場點才離場進場
  if (flight.phase === 'HOLDING') {
    const runwayCmd = (slot: 0 | 1 | 2 | 3, runway: RunwayId): CommandAction => {
      const reserved = flight.pendingRunway === runway;
      const other = flight.pendingRunway !== null && !reserved;
      const eta = Math.ceil(flight.exitEtaSec ?? holdExitEtaSec(ctx, flight));
      const note = runwayNote(ctx, runway, 'approach');
      const shortage = reserved ? null : gateShortageReason(ctx, flight.id);
      const sub = note.locked
        ? note.sub
        : shortage
        ? `⚠ ${shortage}，先推出一架再放行`
        : reserved
        ? `已預約・約 ${eta} 秒後離場`
        : other
        ? '改選：取代目前預約'
        : note.tailwind
        ? `${note.sub}・過離場點進場`
        : rec === runway
        ? '★逆風獎勵・過離場點進場'
        : '側風・過離場點進場';
      return {
        slot,
        label: `進場 RWY ${runway}`,
        subLabel: sub,
        variant: note.locked || shortage ? 'disabled' : reserved ? 'blue' : note.tailwind ? 'red' : rec === runway ? 'green' : 'slate',
        enabled: !reserved && !note.locked && !shortage,
        badge: rec === runway ? '★推薦' : undefined,
        onExecute: () => clearToApproach(ctx, flight.id, runway),
      };
    };
    return [
      runwayCmd(0, '09'),
      runwayCmd(1, '27'),
      {
        slot: 2,
        label: '加速飛行',
        subLabel: flight.speedMode === 'FAST' ? '目前：加速中' : 'Speed Up',
        variant: 'blue',
        enabled: flight.speedMode !== 'FAST',
        onExecute: () => setFlightSpeed(ctx, flight.id, flight.speedMode === 'SLOW' ? 'NORMAL' : 'FAST'),
      },
      {
        slot: 3,
        label: '減速盤旋',
        subLabel: flight.speedMode === 'SLOW' ? '目前：減速中' : 'Slow Down',
        variant: 'slate',
        enabled: flight.speedMode !== 'SLOW',
        onExecute: () => setFlightSpeed(ctx, flight.id, flight.speedMode === 'FAST' ? 'NORMAL' : 'SLOW'),
      },
    ];
  }

  // Arrivals on Approach / Final
  if (flight.phase === 'APPROACH' || flight.phase === 'FINAL') {
    const otherRwy: RunwayId = flight.assignedRunway === '09' ? '27' : '09';
    const otherNote = runwayNote(ctx, otherRwy, 'approach');
    return [
      {
        slot: 0,
        label: '緊急重飛',
        subLabel: `安全拉回盤旋 (+${ctx.tuning.voluntaryGoAroundStress}%壓力)`,
        variant: 'red',
        enabled: true,
        onExecute: () => triggerGoAround(ctx, flight.id, true, '塔台主動指令重飛'),
      },
      {
        slot: 1,
        label: `改降 RWY ${otherRwy}`,
        subLabel: otherNote.locked ? otherNote.sub : otherNote.tailwind ? `須先重飛→再放行・${otherNote.sub}` : '須先重飛→回盤旋→再放行',
        variant: otherNote.locked ? 'disabled' : otherNote.tailwind ? 'red' : rec === otherRwy ? 'green' : 'slate',
        enabled: flight.phase === 'APPROACH' && !otherNote.locked,
        onExecute: () => clearToApproach(ctx, flight.id, otherRwy),
      },
      {
        slot: 2,
        label: '加速進場',
        subLabel: flight.speedMode === 'FAST' ? '目前：加速中' : 'Speed Up',
        variant: 'blue',
        enabled: flight.speedMode !== 'FAST',
        onExecute: () => setFlightSpeed(ctx, flight.id, flight.speedMode === 'SLOW' ? 'NORMAL' : 'FAST'),
      },
      {
        slot: 3,
        label: '減速拉距',
        subLabel: flight.speedMode === 'SLOW' ? '目前：減速中' : 'Slow Down',
        variant: 'slate',
        enabled: flight.speedMode !== 'SLOW',
        onExecute: () => setFlightSpeed(ctx, flight.id, flight.speedMode === 'FAST' ? 'NORMAL' : 'SLOW'),
      },
    ];
  }

  // Departures ready at gate
  if (flight.phase === 'READY_DEP') {
    const queueFull = ctx.state.flights.filter((o) => o.phase === 'PUSHBACK' || o.phase === 'TAXI_OUT' || o.phase === 'HOLD_SHORT' || o.phase === 'LINE_UP').length >= DEPARTURE_QUEUE_MAX;
    const pbBlocked = queueFull || pushbackBlocked(ctx, flight);
    const pushBtn = (slot: 0 | 1, runway: RunwayId): CommandAction => {
      const note = runwayNote(ctx, runway, 'push');
      const off = pbBlocked || note.locked;
      return {
        slot,
        label: `後推滑行 RWY ${runway}`,
        subLabel: note.locked ? note.sub : queueFull ? '⚠ 離場排隊已滿，等前面起飛' : pbBlocked ? '⚠ 滑行道有機，稍候' : note.sub,
        variant: off ? 'disabled' : note.variant,
        enabled: !off,
        badge: rec === runway ? '★推薦' : undefined,
        onExecute: () => clearPushback(ctx, flight.id, runway),
      };
    };
    return [
      pushBtn(0, '09'),
      pushBtn(1, '27'),
      {
        slot: 2,
        label: '原地整備完成',
        subLabel: `停泊於 ${flight.assignedGate ?? '停機坪'}`,
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
      {
        slot: 3,
        label: '等待推機',
        subLabel: '推出即釋放機門',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
    ];
  }

  // Departures holding short at runway threshold
  if (flight.phase === 'HOLD_SHORT') {
    const otherRwy: RunwayId = flight.assignedRunway === '09' ? '27' : '09';
    const busy = runwayOccupancy(ctx, flight.id);
    const rwyBusy = busy !== null || isTakeoffClearancePending(ctx, flight.id);
    const myNote = runwayNote(ctx, flight.assignedRunway, 'takeoff');
    const otherNote = runwayNote(ctx, otherRwy, 'push');
    const queued = hasQueueBehind(ctx, flight);
    // 進場機已接近跑頭：進跑道待命會被拒絕；直接放行起飛雖可行，但會讓它被迫重飛。
    const arriving = landingConflictSoon(ctx, flight.id);
    const busyText = busy ? `⚠ ${describeOccupancy(busy)}` : '⚠ 另一架正在獲准進跑道';
    const lineUpOff = myNote.locked || rwyBusy || arriving !== null;
    return [
      {
        slot: 0,
        label: `進跑道待命 RWY ${flight.assignedRunway}`,
        subLabel: myNote.locked
          ? myNote.sub
          : rwyBusy
          ? busyText
          : arriving
          ? `⚠ ${arriving.callsign} 快到跑頭，先讓它落地`
          : 'Line up and wait：上跑道對正，再等放行',
        variant: lineUpOff ? 'disabled' : 'green',
        enabled: !lineUpOff,
        onExecute: () => {
          lineUpAndWait(ctx, flight.id);
        },
      },
      {
        slot: 1,
        label: `改道滑往 RWY ${otherRwy}`,
        subLabel: otherNote.locked ? otherNote.sub : queued ? '後方有班機排隊，無法掉頭' : rec === otherRwy ? '★切換逆風跑道' : otherNote.tailwind ? '改走另一端（順風）' : '改走另一端',
        variant: otherNote.locked || queued ? 'disabled' : rec === otherRwy ? 'blue' : 'slate',
        enabled: !otherNote.locked && !queued,
        onExecute: () => rerouteHoldShort(ctx, flight.id, otherRwy),
      },
      {
        slot: 2,
        label: `核准起飛 RWY ${flight.assignedRunway}`,
        subLabel: myNote.locked
          ? myNote.sub
          : rwyBusy
          ? busyText
          : myNote.tailwind
          ? myNote.sub
          : arriving
          ? '⚠ 進場機接近，放行會使其重飛'
          : rec === flight.assignedRunway
          ? '★逆風起飛加分！（不待命直接滾行）'
          : '直接放行，不先進跑道待命',
        variant: myNote.locked || rwyBusy ? 'disabled' : myNote.tailwind || arriving ? 'red' : 'green',
        enabled: !rwyBusy && !myNote.locked,
        badge: rec === flight.assignedRunway ? '★逆風' : undefined,
        onExecute: () => clearTakeoff(ctx, flight.id),
      },
      {
        slot: 3,
        label: '地面自動禮讓',
        subLabel: '無對撞卡死風險',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
    ];
  }

  // 已在跑道上待命：等塔台核准起飛。跑道此刻是它的，進場機逼近會被迫重飛，所以別讓它久等。
  if (flight.phase === 'LINE_UP') {
    const myNote = runwayNote(ctx, flight.assignedRunway, 'takeoff');
    const busy = runwayOccupancy(ctx, flight.id);
    const arriving = landingConflictSoon(ctx, flight.id);
    const aligning = flight.waypoints.length > 0;
    const pending = isTakeoffClearancePending(ctx, flight.id);
    const off = busy !== null || pending;
    return [
      {
        slot: 0,
        label: `核准起飛 RWY ${flight.assignedRunway}`,
        subLabel: busy
          ? `⚠ ${describeOccupancy(busy)}`
          : aligning
          ? '對正跑道中，可直接放行'
          : arriving
          ? `⚠ ${arriving.callsign} 逼近跑頭，趕快放行`
          : myNote.tailwind
          ? myNote.sub
          : rec === flight.assignedRunway
          ? '★逆風起飛加分！'
          : '跑道淨空 可放行',
        variant: off ? 'disabled' : myNote.tailwind || arriving ? 'red' : 'green',
        enabled: !off,
        badge: rec === flight.assignedRunway ? '★逆風' : undefined,
        onExecute: () => clearTakeoff(ctx, flight.id),
      },
      {
        slot: 1,
        label: '跑道上待命',
        subLabel: '它占著跑道，進場機會被迫重飛',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
      {
        slot: 2,
        label: '速度狀態',
        subLabel: '待命中',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
      {
        slot: 3,
        label: '點擊別架班機',
        subLabel: '切換下達下一道指令',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
    ];
  }

  // 落地後：指定停機門（1~4 對應 G1~G4），滑鼠停在指令上會在地圖預覽路線
  if (flight.isArrival && (flight.phase === 'LANDING_ROLL' || flight.phase === 'TAXI_IN' || flight.phase === 'TAXI_WAIT')) {
    return gateCommands(ctx, flight);
  }

  // Transitional / automatic states (TURNAROUND, TAXI_IN, TAXI_OUT, ROLLING, RADAR)
  return [
    {
      slot: 0,
      label: flight.phase === 'TURNAROUND' ? '地勤整備中' : '自動執行中',
      subLabel: flight.statusText,
      variant: 'disabled',
      enabled: false,
      onExecute: () => {},
    },
    {
      slot: 1,
      label: flight.assignedGate ? `目標機門 ${flight.assignedGate}` : `跑道 RWY ${flight.assignedRunway}`,
      subLabel: '標準作業',
      variant: 'disabled',
      enabled: false,
      onExecute: () => {},
    },
    {
      slot: 2,
      label: '速度狀態',
      subLabel: flight.speedMode === 'FAST' ? '加速' : flight.speedMode === 'SLOW' ? '減速' : '標準航速',
      variant: 'disabled',
      enabled: false,
      onExecute: () => {},
    },
    {
      slot: 3,
      label: '點擊別架班機',
      subLabel: '切換下達下一道指令',
      variant: 'disabled',
      enabled: false,
      onExecute: () => {},
    },
  ];
}

function gateCommands(ctx: SimContext, flight: Flight): CommandAction[] {
  return GATE_ORDER.map((gid, i): CommandAction => {
    const gate = ctx.state.gates[gid];
    const isCurrent = flight.assignedGate === gid && gate.reservedBy === flight.id;
    const available = isGateAvailableFor(ctx, gid, flight.id);
    const holder = ctx.state.flights.find((o) => o.id === (gate.occupiedBy ?? gate.reservedBy));
    const subLabel = gate.closed
      ? '整修關閉'
      : isCurrent
      ? '目前目標'
      : !available
      ? `${holder?.callsign ?? '他機'} ${gate.occupiedBy ? '停靠中' : '預約中'}`
      : `${AIRLINES[GATE_AIRLINE[gid]].nameZh}門`;
    return {
      slot: i as 0 | 1 | 2 | 3,
      label: `滑行至 ${gateWithShape(gid)}`,
      subLabel,
      variant: isCurrent ? 'gold' : !available ? 'disabled' : 'blue',
      enabled: available && !isCurrent,
      previewGate: gid,
      onExecute: () => assignGate(ctx, flight.id, gid),
    };
  });
}
