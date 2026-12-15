// 班機選取。
import { Flight } from '../types';
import { SimContext } from './types';
import { emitSound } from './radio';
import { isAutoFlight } from './seats';

export function selectFlight(ctx: SimContext, flightId: string | null): void {
  const target = flightId ? ctx.state.flights.find((f) => f.id === flightId && f.phase !== 'COMPLETED') : null;
  if (flightId && (!target || isAutoFlight(ctx, target))) return; // 系統自動處理的班機不能點選
  ctx.state.selectedFlightId = flightId;
  emitSound(ctx, 'click');
}

export function getSelectedFlight(ctx: SimContext): Flight | null {
  if (!ctx.state.selectedFlightId) return null;
  const f = ctx.state.flights.find((x) => x.id === ctx.state.selectedFlightId && x.phase !== 'COMPLETED');
  return f && !isAutoFlight(ctx, f) ? f : null;
}
