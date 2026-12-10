// 班機選取。
import { Flight } from '../types';
import { SimContext } from './types';
import { emitSound } from './radio';

export function selectFlight(ctx: SimContext, flightId: string | null): void {
  if (flightId && !ctx.state.flights.some((f) => f.id === flightId && f.phase !== 'COMPLETED')) {
    return;
  }
  ctx.state.selectedFlightId = flightId;
  emitSound(ctx, 'click');
}

export function getSelectedFlight(ctx: SimContext): Flight | null {
  if (!ctx.state.selectedFlightId) return null;
  return ctx.state.flights.find((f) => f.id === ctx.state.selectedFlightId && f.phase !== 'COMPLETED') ?? null;
}
