import { STRESS_INFO } from './stressInfo';
import { GameState, StressSource } from './types';
import { computePunctuality } from './punctuality';

/** 結算圖表的一個類別：幾班因為這個原因誤點、準點率被扣掉幾個百分點。 */
export interface ReviewCategory {
  key: 'HOLDING' | 'GO_AROUND' | 'GROUND_WAIT' | 'TAILWIND_ABORT';
  /** 大概的原因，例如「盤旋太久」。 */
  label: string;
  /** 圖表顏色（和準點率堆疊條共用）。 */
  color: string;
  lateCount: number;
  /** 準點率被扣掉的百分點（0~100，已四捨五入）。 */
  lossPct: number;
  /** 這個類別總共加了多少壓力（%）。 */
  stressPct: number;
}

export interface Review {
  total: number;
  onTime: number;
  onTimePct: number;
  categories: ReviewCategory[];
  peakStress: number;
  advice: string;
}

const CATEGORY_DEFS: Array<Pick<ReviewCategory, 'key' | 'label' | 'color'> & { sources: StressSource[] }> = [
  { key: 'HOLDING', label: '盤旋太久', color: '#4aa3ff', sources: ['WAIT_HOLDING'] },
  { key: 'GO_AROUND', label: '重飛', color: '#ff6b5e', sources: ['FORCED_GO_AROUND', 'VOLUNTARY_GO_AROUND'] },
  { key: 'GROUND_WAIT', label: '地面等太久', color: '#ffb23f', sources: ['WAIT_READY_DEP', 'WAIT_HOLD_SHORT', 'WAIT_TAXI_ASSIGN'] },
  { key: 'TAILWIND_ABORT', label: '順風中止起飛', color: '#a77bff', sources: ['TAILWIND_ABORT'] },
];

/** 結算回顧：只列大類（盤旋太久、重飛…）各扣了多少，不逐班逐筆列。 */
export function buildReview(state: GameState): Review {
  const pun = computePunctuality(state);
  const { report } = state;
  const categories: ReviewCategory[] = CATEGORY_DEFS.map((def) => {
    const lateCount = pun.lateFlights.filter((d) => def.sources.includes(d.source)).length;
    const stressPct = def.sources.reduce((sum, s) => sum + report.stressAdded[s], 0);
    return {
      key: def.key,
      label: def.label,
      color: def.color,
      lateCount,
      lossPct: pun.total === 0 ? 0 : Math.round((lateCount / pun.total) * 100),
      stressPct: Math.round(stressPct),
    };
  });

  // 建議：針對扣最多（準點率、壓力）的那一類
  const worst = [...categories].sort((a, b) => b.lateCount - a.lateCount || b.stressPct - a.stressPct)[0];
  const worstSource = worst && (worst.lateCount > 0 || worst.stressPct > 0) ? CATEGORY_DEFS.find((d) => d.key === worst.key)!.sources[0] : null;
  const advice = worstSource
    ? STRESS_INFO[worstSource].advice
    : state.report.tailwindOps > 0
    ? '看風向牌，選逆風跑道起降可多拿加分並累積連段；順風起飛還可能中止、降落可能被迫重飛。'
    : '全部準點！試著用逆風跑道與同色門配對，把連段與附加分拚高。';

  return {
    total: pun.total,
    onTime: pun.onTime,
    onTimePct: Math.round(pun.ratio * 100),
    categories,
    peakStress: Math.round(report.peakStress),
    advice,
  };
}
