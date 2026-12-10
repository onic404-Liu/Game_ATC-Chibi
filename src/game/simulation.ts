import { StageDef } from './stage1';
import { DEFAULT_TUNING, GameTuning } from './tuning';
import { AircraftModel, CommandAction, Flight, GateId, GameState, SpecialTag } from './types';
import { getContextCommands } from './sim/commands';
import { clickGatePill } from './sim/airportResources';
import { debugSpawnHolding, debugSpawnTakeoffReady, debugToggleThundercloud, debugTriggerMessageTest } from './sim/debug';
import { updateEffects, setCat } from './sim/effects';
import { updateFlight } from './sim/flightUpdate';
import { checkAirborneSafety } from './sim/goAround';
import { createFreshState } from './sim/initialState';
import { applyTuningChange } from './sim/liveTuning';
import { emitSound } from './sim/radio';
import { getSelectedFlight, selectFlight } from './sim/selection';
import { processStageScript } from './sim/stageScript';
import { SimCallbacks, SimContext } from './sim/types';

export type { SimCallbacks, SoundCue } from './sim/types';

/**
 * 塔台模擬器外觀：持有狀態與調校值，逐格推進時間；各項規則實作在 ./sim/ 底下的模組。
 */
export class AtcSimulation implements SimContext {
  public state: GameState;
  public readonly stage: StageDef;
  public tuning: GameTuning;
  public readonly callbacks: SimCallbacks;

  constructor(stage: StageDef, callbacks: SimCallbacks = {}, initialTuning: GameTuning = DEFAULT_TUNING) {
    this.stage = stage;
    this.callbacks = callbacks;
    this.tuning = { ...initialTuning };
    this.state = createFreshState(this.tuning);
  }

  public reset(): void {
    this.state = createFreshState(this.tuning);
  }

  public getSpeedTierMultiplier(): number {
    if (this.state.simSpeed === 2) return this.tuning.speedPreset2;
    if (this.state.simSpeed === 3) return this.tuning.speedPreset3;
    return 1;
  }

  public getEffectiveTimeScale(): number {
    return this.getSpeedTierMultiplier() * this.tuning.baseTimeScale;
  }

  public setTuning(next: GameTuning): void {
    applyTuningChange(this, next);
  }

  public selectFlight(flightId: string | null): void {
    selectFlight(this, flightId);
  }

  public togglePause(): void {
    if (this.state.isGameOver || this.state.isVictory) return;
    this.state.isPaused = !this.state.isPaused;
    emitSound(this, 'click');
  }

  public cycleSimSpeed(): void {
    const order: Array<1 | 2 | 3> = [1, 2, 3];
    const next = order[(order.indexOf(this.state.simSpeed) + 1) % order.length];
    this.state.simSpeed = next;
    emitSound(this, 'click');
  }

  public getSelectedFlight(): Flight | null {
    return getSelectedFlight(this);
  }

  public clickGatePill(gateId: GateId): void {
    clickGatePill(this, gateId);
  }

  public getContextCommands(flight: Flight | null): CommandAction[] {
    return getContextCommands(this, flight);
  }

  public step(rawDt: number): void {
    if (this.state.isPaused || this.state.isGameOver || this.state.isVictory) return;

    const rawClamped = Math.min(rawDt, 0.05);
    const dt = rawClamped * this.getEffectiveTimeScale();
    const msgDt = this.tuning.messagesUseRealTime ? rawClamped : dt;
    this.state.elapsedTime += dt;
    this.state.stageTimeRemaining = Math.max(0, this.state.stageTimeRemaining - dt);

    // 1. Trigger scripted Stage 1 events & spawns
    processStageScript(this, dt);

    // 2. Smoothly rotate wind toward target
    const windDiff = this.state.wind.targetDeg - this.state.wind.directionDeg;
    if (Math.abs(windDiff) > 0.5) {
      this.state.wind.directionDeg = Math.round(this.state.wind.directionDeg + windDiff * Math.min(1, dt * 1.8));
    }

    // 3. Update active flights
    for (const f of this.state.flights) {
      if (f.phase === 'COMPLETED') continue;
      updateFlight(this, f, dt, msgDt);
    }

    // 4. Airborne spacing & final conflict checks
    checkAirborneSafety(this);

    // 5. Update popups, smoke particles & cat timer
    updateEffects(this, dt, msgDt);

    // 6. Check victory / failure
    if (this.tuning.noFail && this.state.stress >= 100) {
      this.state.stress = 99;
    }
    if (this.state.stress >= 100) {
      this.state.stress = 100;
      this.state.isGameOver = true;
      setCat(this, 'alert', '塔台壓力爆表了！別灰心，抓緊推機節奏再挑戰一次吧！', 999);
      emitSound(this, 'gameOver');
    } else if (this.state.stageTimeRemaining <= 0) {
      this.state.isVictory = true;
      setCat(this, 'victory', '太棒了！你成功守護了海島機場的每一趟航程！', 999);
      emitSound(this, 'victory');
    }

    // Cleanup old completed flights after leaving screen
    this.state.flights = this.state.flights.filter((f) => f.phase !== 'COMPLETED');
  }

  public debugSpawnHolding(model: AircraftModel, special: SpecialTag = 'NONE'): void {
    debugSpawnHolding(this, model, special);
  }

  public debugSpawnTakeoffReady(model: AircraftModel = 'B737'): void {
    debugSpawnTakeoffReady(this, model);
  }

  public debugTriggerMessageTest(): void {
    debugTriggerMessageTest(this);
  }

  public debugToggleThundercloud(): void {
    debugToggleThundercloud(this);
  }
}
