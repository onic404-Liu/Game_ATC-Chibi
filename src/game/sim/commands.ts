// 右下角指令面板：依班機階段列出可用指令。
import { AIRLINES, GATE_AIRLINE, GATE_ORDER } from '../map';
import { CommandAction, Flight, RunwayId } from '../types';
import { SimContext } from './types';
import { assignGate, isGateAvailableFor, isRunwayOccupied } from './airportResources';
import { approachSlotBlocked, pushbackBlocked } from './separation';
import { clearToApproach, setFlightSpeed, clearPushback, rerouteHoldShort, clearTakeoff } from './clearances';
import { triggerGoAround } from './goAround';

export function getContextCommands(ctx: SimContext, flight: Flight | null): CommandAction[] {
  if (!flight) {
    return [
      { slot: 0, label: '請選擇班機', subLabel: '點擊飛機或右側資料條', variant: 'disabled', enabled: false, onExecute: () => {} },
      { slot: 1, label: '起飛 / 進場', subLabel: '等待指派中', variant: 'disabled', enabled: false, onExecute: () => {} },
      { slot: 2, label: '速度調整', subLabel: '空中可調整節奏', variant: 'disabled', enabled: false, onExecute: () => {} },
      { slot: 3, label: '自動重飛保護', subLabel: '衝突時安全拉起', variant: 'disabled', enabled: false, onExecute: () => {} },
    ];
  }

  const rec = ctx.state.wind.recommendedRunway;

  // Arrivals in Holding
  if (flight.phase === 'HOLDING') {
    const blocked09 = approachSlotBlocked(ctx, flight, '09');
    const blocked27 = approachSlotBlocked(ctx, flight, '27');
    return [
      {
        slot: 0,
        label: '進場 RWY 09',
        subLabel: blocked09 ? '⚠ 前機間距不足' : rec === '09' ? '★逆風獎勵' : '(順風)',
        variant: blocked09 ? 'disabled' : rec === '09' ? 'green' : 'red',
        enabled: !blocked09,
        badge: rec === '09' ? '★推薦' : undefined,
        onExecute: () => clearToApproach(ctx, flight.id, '09'),
      },
      {
        slot: 1,
        label: '進場 RWY 27',
        subLabel: blocked27 ? '⚠ 前機間距不足' : rec === '27' ? '★逆風獎勵' : '(順風)',
        variant: blocked27 ? 'disabled' : rec === '27' ? 'green' : 'red',
        enabled: !blocked27,
        badge: rec === '27' ? '★推薦' : undefined,
        onExecute: () => clearToApproach(ctx, flight.id, '27'),
      },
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
    const otherBlocked = flight.phase === 'APPROACH' && approachSlotBlocked(ctx, flight, otherRwy);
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
        subLabel: otherBlocked ? '⚠ 前機間距不足' : rec === otherRwy ? '★切回逆風跑道' : '改降另一端',
        variant: otherBlocked ? 'disabled' : rec === otherRwy ? 'green' : 'slate',
        enabled: flight.phase === 'APPROACH' && !otherBlocked,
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
    const pbBlocked = pushbackBlocked(ctx, flight);
    return [
      {
        slot: 0,
        label: '後推滑行 RWY 09',
        subLabel: pbBlocked ? '⚠ 滑行道有機，稍候' : rec === '09' ? '★逆風推薦 (騰空機門)' : '順風滑行 (騰空機門)',
        variant: pbBlocked ? 'disabled' : rec === '09' ? 'green' : 'red',
        enabled: !pbBlocked,
        badge: rec === '09' ? '★推薦' : undefined,
        onExecute: () => clearPushback(ctx, flight.id, '09'),
      },
      {
        slot: 1,
        label: '後推滑行 RWY 27',
        subLabel: pbBlocked ? '⚠ 滑行道有機，稍候' : rec === '27' ? '★逆風推薦 (騰空機門)' : '順風滑行 (騰空機門)',
        variant: pbBlocked ? 'disabled' : rec === '27' ? 'green' : 'red',
        enabled: !pbBlocked,
        badge: rec === '27' ? '★推薦' : undefined,
        onExecute: () => clearPushback(ctx, flight.id, '27'),
      },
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
        subLabel: '推出即釋放同色機門',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
    ];
  }

  // Departures holding short at runway threshold
  if (flight.phase === 'HOLD_SHORT') {
    const otherRwy: RunwayId = flight.assignedRunway === '09' ? '27' : '09';
    const rwyBusy = isRunwayOccupied(ctx, flight.id);
    return [
      {
        slot: 0,
        label: `核准起飛 RWY ${flight.assignedRunway}`,
        subLabel: rwyBusy
          ? '⚠ 跑道佔用中！稍候放行'
          : rec === flight.assignedRunway
          ? '★逆風起飛加分！'
          : '跑道淨空 可放行',
        variant: rwyBusy ? 'red' : 'green',
        enabled: !rwyBusy,
        badge: rec === flight.assignedRunway ? '★逆風' : undefined,
        onExecute: () => clearTakeoff(ctx, flight.id),
      },
      {
        slot: 1,
        label: `改道滑往 RWY ${otherRwy}`,
        subLabel: rec === otherRwy ? '★切換逆風跑道' : '改走另一端',
        variant: rec === otherRwy ? 'blue' : 'slate',
        enabled: true,
        onExecute: () => rerouteHoldShort(ctx, flight.id, otherRwy),
      },
      {
        slot: 2,
        label: '跑道頭待命',
        subLabel: '等待塔台放行',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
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
      subLabel: flight.isColorMatched ? '★同色門雙倍分' : '標準作業',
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
    const matched = GATE_AIRLINE[gid] === flight.airline;
    const subLabel = isCurrent
      ? '目前目標'
      : !available
      ? `${holder?.callsign ?? '他機'} ${gate.occupiedBy ? '停靠中' : '預約中'}`
      : matched
      ? '★同色門（整備減半）'
      : `${AIRLINES[GATE_AIRLINE[gid]].nameZh}門`;
    return {
      slot: i as 0 | 1 | 2 | 3,
      label: `滑行至 ${gid}`,
      subLabel,
      variant: isCurrent ? 'gold' : !available ? 'disabled' : matched ? 'green' : 'blue',
      enabled: available && !isCurrent,
      previewGate: gid,
      onExecute: () => assignGate(ctx, flight.id, gid),
    };
  });
}
