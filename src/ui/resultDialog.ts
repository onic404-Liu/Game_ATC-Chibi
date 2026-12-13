// 結算視窗：準點評等、附加分、統計與本局回顧。
import { computePunctuality, Rank } from '../game/punctuality';
import { buildReview } from '../game/review';
import { StageDef } from '../game/stage1';
import { STAGES } from '../game/stages';
import { GameState } from '../game/types';

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** 填好並打開結算視窗，回傳本局評等。catSrcFor 依評等給貓咪立繪網址。 */
export function showResultDialog(dialog: HTMLDialogElement, st: GameState, stage: StageDef, catSrcFor: (rank: Rank) => string): Rank {
  const pun = computePunctuality(st);
  const stars = byId('result-stars');

  byId<HTMLImageElement>('result-cat').src = catSrcFor(pun.rank);
  byId('result-dialog-title').textContent = `🎉 ${stage.title} 執勤結束！`;
  stars.textContent = '';
  const badge = document.createElement('span');
  badge.className = `result-rank rank-${pun.rank}`;
  badge.textContent = pun.rank;
  stars.appendChild(badge);
  stars.setAttribute('aria-label', `準點評等 ${pun.rank}`);

  const nextStage = STAGES[STAGES.findIndex((x) => x.id === stage.id) + 1];
  byId('btn-next-stage').hidden = !nextStage;
  byId('result-trophy').hidden = pun.rank === 'C';
  byId('result-seal').hidden = pun.rank !== 'S';

  const pct = Math.round(pun.ratio * 100);
  byId('result-subtitle').textContent =
    pun.late === 0
      ? `全部 ${pun.total} 班都準點，準點率 100%！附加分 ${st.score.toLocaleString()}。`
      : `${pun.total} 班裡有 ${pun.onTime} 班準點，準點率 ${pct}%。附加分 ${st.score.toLocaleString()}。`;

  const review = buildReview(st);
  byId('result-stats').innerHTML = `
    <div>成功降落：<strong>${st.stats.landings} 架</strong></div>
    <div>安全起飛：<strong>${st.stats.takeoffs} 架</strong></div>
    <div>★同色門配對：<strong>${st.stats.colorMatches} 次</strong></div>
    <div>★逆風操作：<strong>${st.stats.headwindOps} 次</strong></div>
    <div>最高連段：<strong>x${st.stats.maxCombo}</strong></div>
    <div>自動重飛：<strong>${st.stats.goArounds} 次</strong></div>
    <h2 class="result-review-title">本局回顧</h2>
    ${review.rows.map((r) => `<div>${r.label}：<strong>${r.value}</strong></div>`).join('')}
    <p class="result-advice">💡 ${review.advice}</p>
  `;

  dialog.showModal();
  // 「再挑戰」按鈕有 autofocus，會把很長的結算視窗捲到最底，一打開就看不到標題與得分；強制回到最上面
  dialog.scrollTop = 0;
  requestAnimationFrame(() => {
    dialog.scrollTop = 0;
  });
  return pun.rank;
}
