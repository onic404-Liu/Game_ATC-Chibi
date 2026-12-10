import { GameState, StressSource } from './types';

const SOURCE_LABEL: Record<StressSource, string> = {
  FORCED_GO_AROUND: '被動重飛（跑道占用、間距不足等）',
  VOLUNTARY_GO_AROUND: '主動重飛',
  WAIT_HOLDING: '空中盤旋等太久',
  WAIT_READY_DEP: '整備完成後等太久沒推出',
  WAIT_HOLD_SHORT: '跑道頭等太久沒放行起飛',
  WAIT_TAXI_ASSIGN: '落地後等太久沒指定停機門',
};

const SOURCE_ADVICE: Record<StressSource, string> = {
  FORCED_GO_AROUND: '進場前先確認跑道已淨空、前後班機間距足夠，必要時先減速拉距。',
  VOLUNTARY_GO_AROUND: '主動重飛會加壓力，盡量在放行進場前就判斷好順序。',
  WAIT_HOLDING: '盤旋超過約 30 秒壓力就會上升，優先放行等最久的班機進場。',
  WAIT_READY_DEP: '整備完成的班機請盡快推出，同時也會騰出機門。',
  WAIT_HOLD_SHORT: '等待點的班機超過約 28 秒會加壓，跑道淨空就放行起飛。',
  WAIT_TAXI_ASSIGN: '落地的班機會停在滑行道等你指定停機門，超過約 15 秒會加壓，記得盡快點機門或用指令選單。',
};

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

  const sources = (Object.keys(report.stressAdded) as StressSource[])
    .filter((k) => report.stressAdded[k] >= 0.5)
    .sort((a, b) => report.stressAdded[b] - report.stressAdded[a]);

  for (const k of sources) {
    rows.push({ label: `壓力來源：${SOURCE_LABEL[k]}`, value: `+${Math.round(report.stressAdded[k])}%` });
  }
  if (report.stressRelieved >= 0.5) {
    rows.push({ label: '壓力舒緩（逆風、同色門、緊急機）', value: `-${Math.round(report.stressRelieved)}%` });
  }
  rows.push({ label: '壓力最高點', value: `${Math.round(report.peakStress)}%（${formatClock(report.peakStressAt)}）` });

  for (const [reason, n] of Object.entries(report.forcedGoAroundReasons).sort((a, b) => b[1] - a[1])) {
    rows.push({ label: `重飛原因：${reason}`, value: `${n} 次` });
  }
  if (report.tailwindOps > 0) {
    rows.push({ label: '順風起降（沒有逆風加分、不加連段）', value: `${report.tailwindOps} 次` });
  }

  return { rows, advice: pickAdvice(sources, report.tailwindOps) };
}

function pickAdvice(sources: StressSource[], tailwindOps: number): string {
  if (sources.length > 0) return SOURCE_ADVICE[sources[0]];
  if (tailwindOps > 0) return '看風向牌，選逆風跑道起降可多拿加分並累積連段。';
  return '壓力控制得很好，試著提高連段與同色門配對來拚更高分。';
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
