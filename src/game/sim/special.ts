// 特殊班機標籤的共用規則：緊急程度、耐心秒數、標籤文字。
// SOS＝低燃料（緊急補給）、DMG＝受損返航（緊急維修）、SCRAMBLE＝停在機門的緊急升空。
import { Flight } from '../types';
import { GameTuning } from '../tuning';

/** 空中優先進場：低燃料與受損班機都比一般班機沒耐心，安全落地可大幅減壓。 */
export function isPriorityArrival(f: Pick<Flight, 'special'>): boolean {
  return f.special === 'SOS' || f.special === 'DMG';
}

/** 緊急升空：放行得越慢壓力越大，耐心只有一般地面班機的一小半。 */
export function isScramble(f: Pick<Flight, 'special'>): boolean {
  return f.special === 'SCRAMBLE';
}

export function holdingPatienceFor(t: GameTuning, f: Pick<Flight, 'special'>): number {
  return isPriorityArrival(f) ? t.sosPatienceSec : t.holdingPatienceSec;
}

export function groundPatienceFor(t: GameTuning, f: Pick<Flight, 'special'>): number {
  return isScramble(f) ? Math.max(6, Math.round(t.sosPatienceSec * 0.6)) : t.groundPatienceSec;
}

/** 受損班機要維修，整備時間拉長成這個倍率。 */
export const REPAIR_TURNAROUND_MULT = 1.6;

/** 呼號前的小記號（資料條與畫面標籤共用）。 */
export function specialMark(s: Flight['special']): string {
  return s === 'VIP' ? '★' : s === 'SOS' ? '⚠' : s === 'DMG' ? '🔧' : s === 'SCRAMBLE' ? '⚡' : '';
}
