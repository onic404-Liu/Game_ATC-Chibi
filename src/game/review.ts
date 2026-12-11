import { STRESS_INFO } from './stressInfo';
import { GameState, StressSource } from './types';
import { computePunctuality } from './punctuality';

export interface ReviewRow {
  label: string;
  value: string;
}

export interface Review {
  rows: ReviewRow[];
  advice: string;
}

export function buildReview(state: GameState): Review {
  const { report } = state;
  const rows: ReviewRow[] = [];

  for (const d of computePunctuality(state).lateFlights) {
    rows.push({ label: `誤點班機：${d.callsign}（${STRESS_INFO[d.source].short}）`, value: formatClock(d.at) });
  }

  const sources = (Object.keys(report.stressAdded) as StressSource[])
    .filter((k) => report.stressAdded[k] >= 0.5)
    .sort((a, b) => report.stressAdded[b] - report.stressAdded[a]);

  for (const k of sources) {
    rows.push({ label: `壓力來源：${STRESS_INFO[k].label}`, value: `+${Math.round(report.stressAdded[k])}%` });
  }
  if (report.stressRelieved >= 0.5) {
    rows.push({ label: '壓力舒緩（逆風、同色門、緊急機）', value: `-${Math.round(report.stressRelieved)}%` });
  }
  // 壓力事件時間線：只列幅度最大的幾筆（等待類每 5 秒一筆，全列太長），依時間排序。
  const notable = [...report.stressLog].sort((a, b) => b.amount - a.amount).slice(0, 8).sort((a, b) => a.at - b.at);
  for (const e of notable) {
    const who = e.callsign ? ` ${e.callsign}` : '';
    const why = e.detail ? `（${e.detail}）` : '';
    rows.push({ label: `${formatClock(e.at)}${who} ${STRESS_INFO[e.source].short}${why}`, value: `+${Math.round(e.amount)}%` });
  }
  rows.push({ label: '壓力最高點', value: `${Math.round(report.peakStress)}%（${formatClock(report.peakStressAt)}）` });

  for (const [reason, n] of Object.entries(report.forcedGoAroundReasons).sort((a, b) => b[1] - a[1])) {
    rows.push({ label: `重飛原因：${reason}`, value: `${n} 次` });
  }
  if (report.takeoffAborts > 0) {
    rows.push({ label: '順風起飛中止（占用跑道、壓力上升）', value: `${report.takeoffAborts} 次` });
  }
  if (report.tailwindOps > 0) {
    rows.push({ label: '順風起降（沒有逆風加分、不加連段）', value: `${report.tailwindOps} 次` });
  }

  return { rows, advice: pickAdvice(sources, report.tailwindOps) };
}

function pickAdvice(sources: StressSource[], tailwindOps: number): string {
  if (sources.length > 0) return STRESS_INFO[sources[0]].advice;
  if (tailwindOps > 0) return '看風向牌，選逆風跑道起降可多拿加分並累積連段；順風起飛還可能中止、降落可能被迫重飛。';
  return '全部準點！試著用逆風跑道與同色門配對，把連段與附加分拚高。';
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
