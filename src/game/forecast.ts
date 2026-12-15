// 風向與跑道運用預報：把關卡腳本裡「還沒發生」的事件往前推演，算出未來一段時間的跑道狀態與事件預告。
// 純函式、不改動模擬狀態；時間單位和 HUD 倒數計時相同（模擬秒）。
import { RunwayId } from './types';
import { StageDef } from './stageTypes';
import { GameState } from './types';
import { GameTuning } from './tuning';
import { fmtWindDeg, pickRecommendedRunway, tailwindKt } from './sim/wind';

/** 預報往後看多久（模擬秒）。 */
export const FORECAST_HORIZON_SEC = 120;
/** 推演步長（模擬秒）。 */
const STEP_SEC = 0.5;

/** 跑道在某一段時間的狀態：逆風推薦／可用／順風（少用）／強風關閉。 */
export type RunwayForecastState = 'rec' | 'ok' | 'tail' | 'locked';
export type ForecastLevel = 'notice' | 'caution' | 'warning';

export interface ForecastSegment {
  fromSec: number;
  toSec: number;
  state: RunwayForecastState;
}

export interface ForecastItem {
  /** 距離現在多少模擬秒會發生。 */
  inSec: number;
  level: ForecastLevel;
  text: string;
}

export interface ThunderSegment {
  fromSec: number;
  toSec: number;
}

export interface Forecast {
  horizonSec: number;
  runways: Record<RunwayId, ForecastSegment[]>;
  thunder: ThunderSegment[];
  items: ForecastItem[];
}

type WindSim = { dir: number; kt: number; tDir: number; tKt: number; rec: RunwayId; locked: RunwayId | null };

function runwayState(w: WindSim, r: RunwayId, lockKt: number): RunwayForecastState {
  const wl = { directionDeg: w.dir, speedKt: w.kt };
  if (tailwindKt(wl, r) >= lockKt) return 'locked';
  if (w.rec === r) return 'rec';
  return tailwindKt(wl, r) >= 1 ? 'tail' : 'ok';
}

function push(list: ForecastSegment[], t0: number, t1: number, state: RunwayForecastState): void {
  const last = list[list.length - 1];
  if (last && last.state === state) last.toSec = t1;
  else list.push({ fromSec: t0, toSec: t1, state });
}

export function computeForecast(
  stage: StageDef,
  state: GameState,
  tuning: GameTuning,
  horizonSec = FORECAST_HORIZON_SEC
): Forecast {
  const tempo = Math.max(0.1, tuning.waveTempoMult);
  const now = state.elapsedTime;
  const pending = stage.events
    .filter((e) => !state.triggeredEvents[e.id])
    .map((e) => ({ ev: e, at: e.atElapsedSec / tempo - now }))
    .filter((p) => p.at <= horizonSec)
    .sort((a, b) => a.at - b.at);

  const w = state.wind;
  const sim: WindSim = {
    dir: w.directionDeg,
    kt: w.speedKt,
    tDir: w.targetDeg,
    tKt: w.targetKt,
    rec: w.recommendedRunway,
    locked: w.lockedRunway,
  };
  const out: Forecast = { horizonSec, runways: { '09': [], '27': [] }, thunder: [], items: [] };

  // 雷雨雲：目前正在下，或腳本中還沒到的開始事件
  let stormFrom: number | null = state.thundercloud.active ? 0 : null;
  let stormTimerEnd = state.thundercloud.active ? state.thundercloud.timer : Infinity;
  if (state.thundercloud.active) {
    out.items.push({ inSec: 0, level: 'warning', text: '雷雨雲擋住 27 進場區' });
  }

  let ei = 0;
  for (let t = 0; t < horizonSec; t += STEP_SEC) {
    while (ei < pending.length && pending[ei].at <= t) {
      const { ev, at } = pending[ei++];
      const when = Math.max(0, at);
      if (ev.kind === 'WIND_WARNING') {
        out.items.push({ inSec: when, level: 'notice', text: 'ATIS 預告：風向即將轉變' });
      } else if (ev.kind === 'WIND_SHIFT' && ev.windDeg !== undefined && ev.windKt !== undefined) {
        sim.tDir = ev.windDeg;
        sim.tKt = ev.windKt;
        out.items.push({
          inSec: when,
          level: 'caution',
          text: `風轉向 ${fmtWindDeg(ev.windDeg)}°，${Math.round(ev.windKt)} 節`,
        });
      } else if (ev.kind === 'THUNDERCLOUD_START') {
        stormFrom = when;
        stormTimerEnd = when + tuning.thunderDurationSec;
        out.items.push({ inSec: when, level: 'caution', text: '雷雨雲將出現（擋 27 進場）' });
      } else if (ev.kind === 'THUNDERCLOUD_END' && stormFrom !== null) {
        stormTimerEnd = Math.min(stormTimerEnd, when);
      }
    }

    // 風往目標慢慢變（和 updateWind 一樣的速率）
    const dDeg = sim.tDir - sim.dir;
    const stepDeg = tuning.windTurnDegPerSec * STEP_SEC;
    sim.dir = Math.abs(dDeg) <= stepDeg ? sim.tDir : sim.dir + Math.sign(dDeg) * stepDeg;
    const dKt = sim.tKt - sim.kt;
    const stepKt = tuning.windChangeKtPerSec * STEP_SEC;
    sim.kt = Math.abs(dKt) <= stepKt ? sim.tKt : sim.kt + Math.sign(dKt) * stepKt;

    const wl = { directionDeg: sim.dir, speedKt: sim.kt };
    const rec = pickRecommendedRunway(wl, sim.rec);
    if (rec !== sim.rec) {
      sim.rec = rec;
      out.items.push({
        inSec: t,
        level: 'caution',
        text: `推薦換 RWY ${rec}（${rec === '09' ? '27' : '09'} 順風）`,
      });
    }
    const locked: RunwayId | null =
      tailwindKt(wl, '09') >= tuning.tailwindLockKt ? '09' : tailwindKt(wl, '27') >= tuning.tailwindLockKt ? '27' : null;
    if (locked !== sim.locked) {
      if (locked) {
        out.items.push({
          inSec: t,
          level: 'warning',
          text: `RWY ${locked} 順風 ${Math.round(tailwindKt(wl, locked))} 節，將暫停使用`,
        });
      } else if (sim.locked) {
        out.items.push({ inSec: t, level: 'notice', text: `RWY ${sim.locked} 風勢減弱，恢復使用` });
      }
      sim.locked = locked;
    }

    for (const r of ['09', '27'] as const) {
      push(out.runways[r], t, Math.min(horizonSec, t + STEP_SEC), runwayState(sim, r, tuning.tailwindLockKt));
    }
    if (stormFrom !== null && t + STEP_SEC >= stormTimerEnd) {
      out.thunder.push({ fromSec: stormFrom, toSec: stormTimerEnd });
      out.items.push({ inSec: stormTimerEnd, level: 'notice', text: '雷雨雲散去，27 進場恢復' });
      stormFrom = null;
      stormTimerEnd = Infinity;
    }
  }
  if (stormFrom !== null) out.thunder.push({ fromSec: stormFrom, toSec: Math.min(stormTimerEnd, horizonSec) });

  out.items.sort((a, b) => a.inSec - b.inSec);
  return out;
}
