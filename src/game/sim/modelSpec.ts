// 機型即時規格：依調校面板目前的數值換算。
import { AIRCRAFT_MODELS } from '../map';
import { GameTuning } from '../tuning';
import { AircraftModel } from '../types';

export interface ModelLiveSpec {
  airSpeedMult: number;
  taxiSpeedMult: number;
  rollSec: number;
  turnaroundSec: number;
  scoreBonus: number;
}

export function getModelLiveSpec(tuning: GameTuning, model: AircraftModel): ModelLiveSpec {
  const scoreBonus = AIRCRAFT_MODELS[model].scoreBonus;
  if (model === 'DH8B') {
    return {
      airSpeedMult: tuning.dh8bAirSpeedMult,
      taxiSpeedMult: tuning.dh8bTaxiSpeedMult,
      rollSec: tuning.dh8bRollSec,
      turnaroundSec: tuning.dh8bTurnaroundSec,
      scoreBonus,
    };
  }
  if (model === 'B777') {
    return {
      airSpeedMult: tuning.b777AirSpeedMult,
      taxiSpeedMult: tuning.b777TaxiSpeedMult,
      rollSec: tuning.b777RollSec,
      turnaroundSec: tuning.b777TurnaroundSec,
      scoreBonus,
    };
  }
  return {
    airSpeedMult: tuning.b737AirSpeedMult,
    taxiSpeedMult: tuning.b737TaxiSpeedMult,
    rollSec: tuning.b737RollSec,
    turnaroundSec: tuning.b737TurnaroundSec,
    scoreBonus,
  };
}
