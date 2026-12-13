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
  const escape = (t: string): string => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string);
  // 準點率堆疊條：綠色＝準點，其他顏色＝各類原因扣掉的部分
  const lateTotal = review.categories.reduce((n, c) => n + c.lossPct, 0);
  const segs = [
    `<span class="rv-seg rv-ontime" style="width:${Math.max(0, 100 - lateTotal)}%"></span>`,
    ...review.categories.filter((c) => c.lossPct > 0).map((c) => `<span class="rv-seg" style="width:${c.lossPct}%;background:${c.color}"></span>`),
  ].join('');
  // 各類原因的長條：長度＝準點率被扣掉的百分點（最少留一點寬度讓 0 也看得到軌道）
  const maxLoss = Math.max(20, ...review.categories.map((c) => c.lossPct));
  const bars = review.categories
    .map((c) => {
      const w = Math.round((c.lossPct / maxLoss) * 100);
      const note = c.lateCount > 0 ? `-${c.lossPct}%（${c.lateCount} 班誤點）` : c.stressPct > 0 ? '沒有誤點' : '沒有扣分';
      const stress = c.stressPct > 0 ? `<span class="rv-stress">壓力 +${c.stressPct}%</span>` : '';
      return `<div class="rv-row"><span class="rv-label"><i style="background:${c.color}"></i>${escape(c.label)}</span><span class="rv-track"><span class="rv-fill" style="width:${w}%;background:${c.color}"></span></span><span class="rv-val">${note}${stress}</span></div>`;
    })
    .join('');
  byId('result-stats').innerHTML = `
    <div class="rv-chart" role="img" aria-label="準點率 ${review.onTimePct}%，扣分：${review.categories.filter((c) => c.lossPct > 0).map((c) => `${c.label} ${c.lossPct}%`).join('、') || '無'}">
      <div class="rv-head"><strong>準點 ${review.onTimePct}%</strong><span>${review.onTime} / ${review.total} 班</span></div>
      <div class="rv-stack">${segs}</div>
      <h2 class="result-review-title">準點率被扣在哪裡</h2>
      ${bars}
    </div>
    <div class="rv-mini">
      <span>降落 <strong>${st.stats.landings}</strong></span>
      <span>起飛 <strong>${st.stats.takeoffs}</strong></span>
      <span>★同色門 <strong>${st.stats.colorMatches}</strong></span>
      <span>★逆風 <strong>${st.stats.headwindOps}</strong></span>
      <span>最高連段 <strong>x${st.stats.maxCombo}</strong></span>
      <span>壓力最高 <strong>${review.peakStress}%</strong></span>
    </div>
    <p class="result-advice">💡 ${escape(review.advice)}</p>
  `;

  dialog.showModal();
  // 「再挑戰」按鈕有 autofocus，會把很長的結算視窗捲到最底，一打開就看不到標題與得分；強制回到最上面
  dialog.scrollTop = 0;
  requestAnimationFrame(() => {
    dialog.scrollTop = 0;
  });
  return pun.rank;
}
