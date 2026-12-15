// 關卡清單與通關進度（存在 localStorage，只記在這台瀏覽器）。
import { betterRank, Rank } from './punctuality';
import { STAGE_1, StageDef } from './stage1';
import { STAGE_2 } from './stage2';
import { STAGE_3 } from './stage3';
import { STAGE_INTRO } from './stageIntro';
import { STAGE_SANDBOX } from './stageSandbox';

export const STAGES: StageDef[] = [STAGE_1, STAGE_2, STAGE_3];

/** 選關畫面順序：入門關（獨立、不擋後面關卡）→ 三關 → 自由練習。 */
export const STAGE_LIST: StageDef[] = [STAGE_INTRO, ...STAGES, STAGE_SANDBOX];

const KEY = 'atc-chibi-progress-v2';

export interface StageRecord {
  /** 最佳準點評等。 */
  rank: Rank;
}

type Progress = Record<number, StageRecord>;

export function loadProgress(): Progress {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Progress;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** 撐完全程就算通關（不會失敗），記下最佳評等。 */
export function recordResult(stageId: number, rank: Rank): void {
  const all = loadProgress();
  all[stageId] = { rank: betterRank(all[stageId]?.rank, rank) };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // 私密模式或空間不足：進度只在這次有效
  }
}

/** 入門關與第一關永遠開放；之後每關要先通過前一關（或開發模式全開）。 */
export function isStageUnlocked(stage: StageDef, progress: Progress, unlockAll: boolean): boolean {
  if (unlockAll || stage.id === STAGE_INTRO.id || stage.id === STAGES[0].id) return true;
  const idx = STAGES.findIndex((s) => s.id === stage.id);
  return idx > 0 && !!progress[STAGES[idx - 1].id];
}
