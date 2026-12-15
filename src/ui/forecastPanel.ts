// 風向與跑道預報視窗：顯示未來一段時間兩條跑道的狀態條，以及接下來的事件預告（倒數用 HUD 同一個時鐘）。
import { computeForecast, Forecast, ForecastLevel, ForecastSegment, RunwayForecastState } from '../game/forecast';
import { GameState } from '../game/types';
import { StageDef } from '../game/stageTypes';
import { GameTuning } from '../game/tuning';
import { RunwayId } from '../game/types';

const MAX_ITEMS = 3;
const STATE_LABEL: Record<RunwayForecastState, string> = {
  rec: '逆風・推薦',
  ok: '可用',
  tail: '順風',
  locked: '關閉',
};
const LEVEL_ICON: Record<ForecastLevel, string> = { notice: 'ℹ️', caution: '⚠️', warning: '⛔' };

function fmtIn(sec: number): string {
  if (sec < 1) return '現在';
  const s = Math.ceil(sec);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} 秒`;
}

function barHtml(segs: ForecastSegment[], horizon: number): string {
  return segs
    .map(
      (s) =>
        `<i class="fc-seg fc-${s.state}" style="width:${(((s.toSec - s.fromSec) / horizon) * 100).toFixed(2)}%"></i>`
    )
    .join('');
}

function thunderHtml(f: Forecast): string {
  return f.thunder
    .map(
      (t) =>
        `<i class="fc-storm" style="left:${((t.fromSec / f.horizonSec) * 100).toFixed(2)}%;width:${(((t.toSec - t.fromSec) / f.horizonSec) * 100).toFixed(2)}%"></i>`
    )
    .join('');
}

export function renderForecast(root: HTMLElement, stage: StageDef, state: GameState, tuning: GameTuning): void {
  const f = computeForecast(stage, state, tuning);
  const nowState = (r: RunwayId): string => STATE_LABEL[f.runways[r][0]?.state ?? 'ok'];
  const rows = (['09', '27'] as const)
    .map(
      (r) =>
        `<div class="fc-row"><span class="fc-name">${r}</span>` +
        `<span class="fc-bar">${barHtml(f.runways[r], f.horizonSec)}${r === '27' ? thunderHtml(f) : ''}</span>` +
        `<span class="fc-now">${nowState(r)}</span></div>`
    )
    .join('');
  const items = f.items.slice(0, MAX_ITEMS);
  const list = items.length
    ? items
        .map(
          (it) =>
            `<li class="fc-${it.level}"><span class="fc-t">${fmtIn(it.inSec)}</span> ${LEVEL_ICON[it.level]} ${it.text}</li>`
        )
        .join('')
    : '<li class="fc-quiet">未來 2 分鐘風向與跑道沒有變化</li>';
  const html =
    `<div class="fc-title">預報 · 未來 ${Math.round(f.horizonSec / 60)} 分鐘</div>` +
    rows +
    `<ul class="fc-list">${list}</ul>`;
  if (root.dataset.sig !== html) {
    root.dataset.sig = html;
    root.innerHTML = html;
  }
}
