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
  kind: 'WIND_WARNING' | 'WIND_SHIFT' | 'THUNDERCLOUD_START' | 'THUNDERCLOUD_END' | 'WAVE_BANNER';
  catMessage?: string;
  catMood?: 'normal' | 'happy' | 'alert';
  radioText?: string;
  spokenText?: string;
  windDeg?: number;
  windKt?: number;
}

export interface StageDef {
  id: number;
  title: string;
  /** 選關畫面的一行說明。 */
  blurb: string;
  /** 本關新增的機制（選關卡片上的標籤）。 */
  mechanics: string[];
  /** 本關關閉（維修中）的機門。 */
  closedGates?: GateId[];
  duration: number;
  targets: [number, number, number]; // 1 / 2 / 3 star score thresholds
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
