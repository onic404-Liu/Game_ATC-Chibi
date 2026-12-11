// 關卡清單與通關進度（存在 localStorage，只記在這台瀏覽器）。
import { STAGE_1, StageDef } from './stage1';
import { STAGE_2 } from './stage2';
import { STAGE_3 } from './stage3';

export const STAGES: StageDef[] = [STAGE_1, STAGE_2, STAGE_3];

const KEY = 'atc-chibi-progress-v1';

export interface StageRecord {
  /** 最高星數（0~3）。 */
  stars: number;
  cleared: boolean;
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

export function recordResult(stageId: number, stars: number, cleared: boolean): void {
  const all = loadProgress();
  const prev = all[stageId] ?? { stars: 0, cleared: false };
  all[stageId] = { stars: Math.max(prev.stars, stars), cleared: prev.cleared || cleared };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // 私密模式或空間不足：進度只在這次有效
  }
}

/** 第一關永遠開放；之後每關要先通過前一關（或開發模式全開）。 */
export function isStageUnlocked(stage: StageDef, progress: Progress, unlockAll: boolean): boolean {
  if (unlockAll || stage.id === STAGES[0].id) return true;
  const idx = STAGES.findIndex((s) => s.id === stage.id);
  return idx > 0 && !!progress[STAGES[idx - 1].id]?.cleared;
}
