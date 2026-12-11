// 準點率與評等：成績的主體。班機「誤點」＝等超過耐心（盤旋、等指定機門、等推出、等放行）、
// 被迫重飛或順風中止起飛。沒有誤點的班機算準點。連段與分數只是附加分，不影響評等。
import { DelayedFlight, GameState } from './types';

export type Rank = 'S' | 'A' | 'B' | 'C';

/** 準點率門檻（0~1）：達到才拿到該評等。 */
export const RANK_THRESHOLDS: Array<{ rank: Rank; min: number }> = [
  { rank: 'S', min: 0.85 },
  { rank: 'A', min: 0.7 },
  { rank: 'B', min: 0.5 },
  { rank: 'C', min: 0 },
];

export interface Punctuality {
  total: number;
  late: number;
  onTime: number;
  ratio: number;
  rank: Rank;
  lateFlights: DelayedFlight[];
}

export function rankFor(ratio: number): Rank {
  return (RANK_THRESHOLDS.find((t) => ratio >= t.min) ?? RANK_THRESHOLDS[RANK_THRESHOLDS.length - 1]).rank;
}

export function computePunctuality(state: Pick<GameState, 'report'>): Punctuality {
  const { seenFlights, delayedFlights } = state.report;
  const total = Object.keys(seenFlights).length;
  const lateFlights = Object.values(delayedFlights).sort((a, b) => a.at - b.at);
  const late = Math.min(total, lateFlights.length);
  const onTime = total - late;
  const ratio = total === 0 ? 1 : onTime / total;
  return { total, late, onTime, ratio, rank: rankFor(ratio), lateFlights };
}

const RANK_ORDER: Rank[] = ['C', 'B', 'A', 'S'];

/** 兩個評等取較好的。 */
export function betterRank(a: Rank | undefined, b: Rank): Rank {
  if (!a) return b;
  return RANK_ORDER.indexOf(a) >= RANK_ORDER.indexOf(b) ? a : b;
}
