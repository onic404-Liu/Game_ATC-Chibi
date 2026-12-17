import { AircraftModel, AirlineCode, GateId, SpecialTag } from './types';

export interface SpawnSpec {
  id: string;
  atElapsedSec: number;
  callsign: string;
  airline: AirlineCode;
  model: AircraftModel;
  special: SpecialTag;
  radarAngle: number; // position angle on Sector Radar
  waveLabel?: string;
}

export interface StageScriptEvent {
  atElapsedSec: number;
  id: string;
  kind: 'WIND_WARNING' | 'WIND_SHIFT' | 'THUNDERCLOUD_START' | 'THUNDERCLOUD_END' | 'WAVE_BANNER' | 'SCRAMBLE';
  catMessage?: string;
  catMood?: 'normal' | 'happy' | 'alert';
  radioText?: string;
  spokenText?: string;
  windDeg?: number;
  windKt?: number;
}

/** 管制席位：進場（空中盤旋與進場）、塔台（跑道待命與起飛）、地面（機門、滑行、後推）。 */
export type Seat = 'APPROACH' | 'TOWER' | 'GROUND';

export interface StageDef {
  id: number;
  title: string;
  /** 選關畫面的一行說明。 */
  blurb: string;
  /** 本關新增的機制（選關卡片上的標籤）。 */
  mechanics: string[];
  /**
   * 玩家負責的席位。沒寫＝全部（現有關卡）。沒列入的席位由系統自動處理：
   * 該席位的班機半透明、不能點選、不能下指令（入門關只管地面＋塔台）。
   */
  playerSeats?: Seat[];
  /** 本關關閉（維修中）的機門。 */
  closedGates?: GateId[];
  /** 無限時練習關：沒有時間限制、不結算，班機持續到場（間隔受「到場班機數量倍率」調整）。 */
  endless?: boolean;
  duration: number;
  spawns: SpawnSpec[];
  events: StageScriptEvent[];
}

/** 組一筆到場班機。 */
export function arrival(
  id: string,
  atElapsedSec: number,
  callsign: string,
  airline: AirlineCode,
  model: AircraftModel,
  radarAngle: number,
  special: SpecialTag = 'NONE'
): SpawnSpec {
  return { id, atElapsedSec, callsign, airline, model, special, radarAngle };
}

let scaleCache: { src: SpawnSpec[]; mult: number; out: SpawnSpec[] } | null = null;

/**
 * 依「到場班機數量倍率」調整班機清單（調校面板用）：保持原本的登場時間範圍，
 * 少於 1 倍就均勻抽掉幾班，多於 1 倍就在時間軸上均勻補幾班（複製鄰近班機、呼號數字順延）。
 */
export function scaleSpawns(spawns: SpawnSpec[], mult: number): SpawnSpec[] {
  if (Math.abs(mult - 1) < 1e-6 || spawns.length < 2) return spawns;
  if (scaleCache && scaleCache.src === spawns && scaleCache.mult === mult) return scaleCache.out;
  const n = Math.max(1, Math.round(spawns.length * mult));
  const out: SpawnSpec[] = [];
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : (i * (spawns.length - 1)) / (n - 1);
    const lo = Math.floor(u);
    const hi = Math.min(spawns.length - 1, lo + 1);
    const src = spawns[Math.round(u)];
    const at = spawns[lo].atElapsedSec + (spawns[hi].atElapsedSec - spawns[lo].atElapsedSec) * (u - lo);
    const dup = Math.round(u) !== u || i >= spawns.length;
    const num = parseInt(src.callsign.replace(/\D/g, ''), 10);
    out.push({
      ...src,
      id: `${src.id}#${i}`,
      atElapsedSec: at,
      callsign: dup && Number.isFinite(num) ? `${src.airline}${(num + 7 * (i + 1)) % 900 + 100}` : src.callsign,
      special: dup ? 'NONE' : src.special,
    });
  }
  scaleCache = { src: spawns, mult, out };
  return out;
}
