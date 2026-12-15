// 負責席位：關卡可以只讓玩家管地面＋塔台，空中進場由系統自動處理（見 autoApproach）。
import { Flight, FlightPhase } from '../types';
import { Seat } from '../stageTypes';
import { SimContext } from './types';
import { clearToApproach } from './clearances';
import { isCommandPending } from './radio';
import { isRunwayLocked } from './wind';

export function seatOfPhase(phase: FlightPhase): Seat {
  switch (phase) {
    case 'RADAR_INBOUND':
    case 'HOLDING':
    case 'APPROACH':
    case 'FINAL':
    case 'GO_AROUND':
      return 'APPROACH';
    case 'HOLD_SHORT':
    case 'LINE_UP':
    case 'TAKEOFF_ROLL':
    case 'CLIMB_OUT':
      return 'TOWER';
    default:
      return 'GROUND';
  }
}

/** 這班機目前歸系統自動處理（玩家不負責它所在的席位）。 */
export function isAutoFlight(ctx: { stage: { playerSeats?: Seat[] } }, f: Flight): boolean {
  const seats = ctx.stage.playerSeats;
  return !!seats && !seats.includes(seatOfPhase(f.phase));
}

/**
 * 進場席位自動化：盤旋中的班機依序放行進場，規則與玩家一樣——選逆風跑道（被封鎖就換另一條）、
 * 空中一次只放一架、機門不夠不放、跑道上有人待命或起飛滾行時不放。
 * 一次只放一架，走跟玩家按鈕完全相同的 clearToApproach（含無線電對話）。
 */
export function runAutoApproach(ctx: SimContext): void {
  const seats = ctx.stage.playerSeats;
  if (!seats || seats.includes('APPROACH')) return;
  const flights = ctx.state.flights;
  // 空中一次只放一架（前一架離開跑道才放下一架）；地面已落地還沒停好的班機也要有機門可停
  const airborne = flights.filter((f) => f.isArrival && (f.phase === 'APPROACH' || f.phase === 'FINAL' || f.phase === 'LANDING_ROLL' || (f.phase === 'HOLDING' && f.pendingRunway)));
  if (airborne.length > 0) return;
  const taxiing = flights.filter((f) => f.isArrival && (f.phase === 'TAXI_IN' || f.phase === 'TAXI_WAIT')).length;
  const openGates = Object.values(ctx.state.gates).filter((g) => !g.closed && g.occupiedBy === null).length;
  if (taxiing >= openGates) return;
  if (ctx.state.pendingCommands.some((c) => c.key.startsWith('approach:'))) return; // 上一道放行還在復誦
  if (flights.some((f) => f.phase === 'LINE_UP' || f.phase === 'TAKEOFF_ROLL')) return;
  const next = flights.find((f) => f.phase === 'HOLDING' && !f.pendingRunway && !isCommandPending(ctx, f.id, 'approach:09') && !isCommandPending(ctx, f.id, 'approach:27'));
  if (!next) return;
  const rec = ctx.state.wind.recommendedRunway;
  const runway = !isRunwayLocked(ctx, rec) ? rec : rec === '09' ? '27' : '09';
  if (isRunwayLocked(ctx, runway)) return;
  clearToApproach(ctx, next.id, runway);
}
