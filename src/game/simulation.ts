import { runAutoApproach } from './sim/seats';
import { StageDef } from './stage1';
import { DEFAULT_TUNING, GameTuning } from './tuning';
import { AircraftModel, CommandAction, Flight, GateId, GameState, SpecialTag } from './types';
import { getContextCommands } from './sim/commands';
import { clickGatePill, rerouteTaxi } from './sim/airportResources';
import { debugSpawnHolding, debugSpawnTakeoffReady, setupPracticeScenario, debugToggleThundercloud, debugTriggerMessageTest } from './sim/debug';
import { updateEffects, setCat } from './sim/effects';
import { updateFlight } from './sim/flightUpdate';
import { checkAirborneSafety } from './sim/goAround';
import { createFreshState } from './sim/initialState';
import { applyTuningChange } from './sim/liveTuning';
import { emitSound } from './sim/radio';
import { getSelectedFlight, selectFlight } from './sim/selection';
import { processStageScript } from './sim/stageScript';
import { updateWind } from './sim/wind';
import { SimCallbacks, SimContext } from './sim/types';

export type { SimCallbacks, SoundCue } from './sim/types';

/**
 * 塔台模擬器外觀：持有狀態與調校值，逐格推進時間；各項規則實作在 ./sim/ 底下的模組。
 */
export class AtcSimulation implements SimContext {
  public state: GameState;
  public stage: StageDef;
  public tuning: GameTuning;
  public readonly callbacks: SimCallbacks;

  private readonly fixedSeed: number | undefined;

  /** seed：指定後每次重開都用同一個隨機種子（測試用）；不指定則每局隨機。 */
  constructor(stage: StageDef, callbacks: SimCallbacks = {}, initialTuning: GameTuning = DEFAULT_TUNING, seed?: number) {
    this.stage = stage;
    this.callbacks = callbacks;
    this.tuning = { ...initialTuning };
    this.fixedSeed = seed;
    this.state = this.freshState();
  }

  private nextSeed(): number {
    return this.fixedSeed ?? Math.floor(Math.random() * 0x100000000);
  }

  private freshState(): GameState {
    const state = createFreshState(this.tuning, this.nextSeed());
    // 調校面板沒動過時間長度，就用關卡自己的長度
    if (this.stage.endless) state.stageTimeRemaining = Infinity;
    else if (this.tuning.stageDurationSec === DEFAULT_TUNING.stageDurationSec) state.stageTimeRemaining = this.stage.duration;
    for (const g of this.stage.closedGates ?? []) state.gates[g].closed = true;
    return state;
  }

  public reset(): void {
    this.state = this.freshState();
  }

  /** 換關並重新開局。 */
  public setStage(stage: StageDef): void {
    this.stage = stage;
    this.reset();
  }

  public getSpeedTierMultiplier(): number {
    if (this.state.simSpeed === 0.5) return 0.5;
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
    if (this.state.isVictory) return;
    this.state.isPaused = !this.state.isPaused;
    emitSound(this, 'click');
  }

  public cycleSimSpeed(): void {
    const order: Array<0.5 | 1 | 2 | 3> = [1, 2, 3, 0.5];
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

  /** 玩家在分岔點 forkNode 改走 altNode（拖拉路線）。 */
  public rerouteTaxi(flightId: string, forkNode: string, altNode: string): boolean {
    return rerouteTaxi(this, flightId, forkNode, altNode);
  }

  public getContextCommands(flight: Flight | null): CommandAction[] {
    return getContextCommands(this, flight);
  }

  public step(rawDt: number): void {
    if (this.state.isPaused || this.state.isVictory) return;

    const rawClamped = Math.min(rawDt, 0.05);
    const dt = rawClamped * this.getEffectiveTimeScale();
    const msgDt = this.tuning.messagesUseRealTime ? rawClamped : dt;
    this.state.elapsedTime += dt;
    this.state.stageTimeRemaining = Math.max(0, this.state.stageTimeRemaining - dt);

    // 1. Trigger scripted Stage 1 events & spawns
    processStageScript(this, dt);

    // 1b. 玩家不負責進場席位的關卡：系統自動放行進場
    runAutoApproach(this);

    // 2. Rotate wind toward target; recommended runway follows the actual wind angle
    updateWind(this, dt);

    // 3. Update active flights
    for (const f of this.state.flights) {
      if (f.phase === 'COMPLETED') continue;
      updateFlight(this, f, dt, msgDt);
    }

    // 4. Airborne spacing & final conflict checks
    checkAirborneSafety(this);

    // 5. Update popups, smoke particles & cat timer
    updateEffects(this, dt, msgDt);

    // 6. 時間到就結算。壓力只是畫面提示，滿了也不會失敗；成績看準點率（見 punctuality.ts）
    for (const f of this.state.flights) this.state.report.seenFlights[f.id] = true;
    if (!this.stage.endless && this.state.stageTimeRemaining <= 0) {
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

  /** 新手引導／測試用：加入盤旋中的 BLU205 與跑道頭待命的 RBW301。 */
  public setupPracticeScenario(): void {
    setupPracticeScenario(this);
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
