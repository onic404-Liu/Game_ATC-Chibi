import {
  AIRCRAFT_MODELS,
  AIRLINES,
  buildApproachWaypoints,
  distance,
  findGroundPath,
  GATE_AIRLINE,
  GATE_ORDER,
  GATE_TO_TAXI_NODE,
  GROUND_NODES,
  islandToWorld,
  lerpAngle,
  RUNWAY_HEADING_09,
  RUNWAY_HEADING_27,
  sampleHoldingRacetrack,
} from './map';
import { SpawnSpec, StageDef } from './stage1';
import { DEFAULT_TUNING, GameTuning } from './tuning';
import {
  AircraftModel,
  CatMood,
  CommandAction,
  Flight,
  GateId,
  GateState,
  GameState,
  RunwayId,
  SpecialTag,
  SpeedMode,
  StressSource,
  Vec2,
} from './types';

export type SoundCue =
  | 'click'
  | 'newFlight'
  | 'combo'
  | 'colorMatch'
  | 'takeoff'
  | 'touchdown'
  | 'windShift'
  | 'goAround'
  | 'victory'
  | 'gameOver';

export interface SimCallbacks {
  onSound?: (cue: SoundCue) => void;
  onRadioSpeak?: (text: string) => void;
}

let nextIdCounter = 1;
function nextNumId(): number {
  return nextIdCounter++;
}

function createInitialGates(): Record<GateId, GateState> {
  return {
    G1: {
      id: 'G1',
      airline: 'CRN',
      color: AIRLINES.CRN.color,
      label: 'G1',
      pos: GROUND_NODES.G1.pos,
      taxiNode: 'TX_G1',
      occupiedBy: null,
      reservedBy: null,
    },
    G2: {
      id: 'G2',
      airline: 'BLU',
      color: AIRLINES.BLU.color,
      label: 'G2',
      pos: GROUND_NODES.G2.pos,
      taxiNode: 'TX_G2',
      occupiedBy: null,
      reservedBy: null,
    },
    G3: {
      id: 'G3',
      airline: 'GRN',
      color: AIRLINES.GRN.color,
      label: 'G3',
      pos: GROUND_NODES.G3.pos,
      taxiNode: 'TX_G3',
      occupiedBy: null,
      reservedBy: null,
    },
    G4: {
      id: 'G4',
      airline: 'RBW',
      color: AIRLINES.RBW.color,
      label: 'G4',
      pos: GROUND_NODES.G4.pos,
      taxiNode: 'TX_G4',
      occupiedBy: null,
      reservedBy: null,
    },
  };
}

function incrementCallsign(callsign: string): string {
  const match = /^([A-Z]+)(\d+)$/.exec(callsign);
  if (!match) return `${callsign}D`;
  const num = parseInt(match[2], 10) + 1;
  return `${match[1]}${num}`;
}

export class AtcSimulation {
  public state: GameState;
  public readonly stage: StageDef;
  public tuning: GameTuning;
  private callbacks: SimCallbacks;

  constructor(stage: StageDef, callbacks: SimCallbacks = {}, initialTuning: GameTuning = DEFAULT_TUNING) {
    this.stage = stage;
    this.callbacks = callbacks;
    this.tuning = { ...initialTuning };
    this.state = this.createFreshState();
  }

  public reset(): void {
    this.state = this.createFreshState();
  }

  public getSpeedTierMultiplier(): number {
    if (this.state.simSpeed === 2) return this.tuning.speedPreset2;
    if (this.state.simSpeed === 3) return this.tuning.speedPreset3;
    return 1;
  }

  public getEffectiveTimeScale(): number {
    return this.getSpeedTierMultiplier() * this.tuning.baseTimeScale;
  }

  private getModelLiveSpec(model: AircraftModel): {
    airSpeedMult: number;
    taxiSpeedMult: number;
    rollSec: number;
    turnaroundSec: number;
    scoreBonus: number;
  } {
    const scoreBonus = AIRCRAFT_MODELS[model].scoreBonus;
    if (model === 'DH8B') {
      return {
        airSpeedMult: this.tuning.dh8bAirSpeedMult,
        taxiSpeedMult: this.tuning.dh8bTaxiSpeedMult,
        rollSec: this.tuning.dh8bRollSec,
        turnaroundSec: this.tuning.dh8bTurnaroundSec,
        scoreBonus,
      };
    }
    if (model === 'B777') {
      return {
        airSpeedMult: this.tuning.b777AirSpeedMult,
        taxiSpeedMult: this.tuning.b777TaxiSpeedMult,
        rollSec: this.tuning.b777RollSec,
        turnaroundSec: this.tuning.b777TurnaroundSec,
        scoreBonus,
      };
    }
    return {
      airSpeedMult: this.tuning.b737AirSpeedMult,
      taxiSpeedMult: this.tuning.b737TaxiSpeedMult,
      rollSec: this.tuning.b737RollSec,
      turnaroundSec: this.tuning.b737TurnaroundSec,
      scoreBonus,
    };
  }

  public setTuning(next: GameTuning): void {
    const prev = this.tuning;
    this.tuning = { ...next };

    if (next.stageDurationSec !== prev.stageDurationSec) {
      this.state.stageTimeRemaining = Math.max(
        0,
        Math.min(next.stageDurationSec, this.state.stageTimeRemaining + (next.stageDurationSec - prev.stageDurationSec))
      );
    }
    this.state.targetScore = next.targetScore3Star;
    this.state.thundercloud.radius = next.thunderRadiusPx;

    for (const f of this.state.flights) {
      const spec = this.getModelLiveSpec(f.model);
      if (f.phase === 'TURNAROUND') {
        const ratio = f.phaseDuration > 0 ? f.phaseTimer / f.phaseDuration : 0;
        const newTotal = f.isColorMatched
          ? Math.max(1, Math.round(spec.turnaroundSec * next.colorMatchTurnaroundMult))
          : spec.turnaroundSec;
        f.turnaroundTotal = newTotal;
        f.phaseDuration = newTotal;
        f.phaseTimer = Math.min(newTotal, ratio * newTotal);
        f.statusText = f.isColorMatched ? `★同色快速整備 (${newTotal}s)` : `地勤整備中 (${newTotal}s)`;
      } else if (f.phase === 'TAKEOFF_ROLL') {
        const ratio = f.phaseDuration > 0 ? f.phaseTimer / f.phaseDuration : 0;
        const newDur = Math.max(0.25, spec.rollSec / next.takeoffRollSpeedMult);
        f.phaseDuration = newDur;
        f.phaseTimer = Math.min(newDur, ratio * newDur);
      } else if (f.phase === 'LANDING_ROLL') {
        const ratio = f.phaseDuration > 0 ? f.phaseTimer / f.phaseDuration : 0;
        const newDur = Math.max(0.25, spec.rollSec / next.landingRollSpeedMult);
        f.phaseDuration = newDur;
        f.phaseTimer = Math.min(newDur, ratio * newDur);
      } else if (f.phase === 'PUSHBACK') {
        const ratio = f.phaseDuration > 0 ? f.phaseTimer / f.phaseDuration : 0;
        const newDur = Math.max(0.2, next.pushbackSec);
        f.phaseDuration = newDur;
        f.phaseTimer = Math.min(newDur, ratio * newDur);
      } else if (f.phase === 'RADAR_INBOUND' && next.radarInboundSec !== prev.radarInboundSec) {
        const ratio = prev.radarInboundSec > 0 ? f.radarTimer / prev.radarInboundSec : 1;
        f.radarTimer = Math.max(0.1, ratio * next.radarInboundSec);
        f.phaseDuration = next.radarInboundSec;
      }
    }

    for (const p of this.state.popups) {
      p.duration = next.popupDurationSec;
    }

    if (this.state.catMessageTimer > 0 && this.state.catMessageTimer < 900 && prev.catMessageDurationMult > 0) {
      this.state.catMessageTimer *= next.catMessageDurationMult / prev.catMessageDurationMult;
    }
  }

  private createFreshState(): GameState {
    const gates = createInitialGates();

    // Initial board matches the approved UI preview:
    // 1. CRN102 parked at G1 finishing turnaround -> READY_DEP quickly
    // 2. RBW301 holding short of RWY 09 ready for immediate takeoff
    // 3. BLU205 orbiting in HOLDING (selected!)
    const crn102: Flight = {
      id: 'init_crn102',
      callsign: 'CRN102',
      airline: 'CRN',
      model: 'B737',
      special: 'NONE',
      phase: 'TURNAROUND',
      isArrival: false,
      pos: { ...GROUND_NODES.G1.pos },
      heading: -Math.PI / 2,
      altitude: 0,
      bankAngle: 0,
      speedMode: 'NORMAL',
      blinkTimer: 1.5,
      moodTimer: 0,
      visualMood: 'normal',
      assignedRunway: '09',
      assignedGate: 'G1',
      waypoints: [],
      taxiPath: [],
      taxiTargetNode: null,
      currentTaxiNode: 'G1',
      holdingAngle: 0,
      radarTimer: 0,
      radarAngle: 0,
      phaseTimer: 3.5,
      phaseDuration: 6,
      waitTimer: 0,
      turnaroundTotal: 6,
      isColorMatched: true,
      isHoldingGround: false,
      statusText: '整備即將完成...',
      hasRequestedAlert: false,
    };
    gates.G1.occupiedBy = crn102.id;

    const rbw301: Flight = {
      id: 'init_rbw301',
      callsign: 'RBW301',
      airline: 'RBW',
      model: 'B737',
      special: 'NONE',
      phase: 'HOLD_SHORT',
      isArrival: false,
      pos: { ...GROUND_NODES.HOLD_09.pos },
      heading: -Math.PI / 2,
      altitude: 0,
      bankAngle: 0,
      speedMode: 'NORMAL',
      blinkTimer: 2.3,
      moodTimer: 0,
      visualMood: 'normal',
      assignedRunway: '09',
      assignedGate: null,
      waypoints: [],
      taxiPath: [],
      taxiTargetNode: null,
      currentTaxiNode: 'HOLD_09',
      holdingAngle: 0,
      radarTimer: 0,
      radarAngle: 0,
      phaseTimer: 0,
      phaseDuration: 0,
      waitTimer: 0,
      turnaroundTotal: 12,
      isColorMatched: false,
      isHoldingGround: false,
      statusText: '跑道頭待命 起飛請求',
      hasRequestedAlert: true,
    };

    const holdSample = sampleHoldingRacetrack(0.62);
    const blu205: Flight = {
      id: 'init_blu205',
      callsign: 'BLU205',
      airline: 'BLU',
      model: 'B737',
      special: 'NONE',
      phase: 'HOLDING',
      isArrival: true,
      pos: { ...holdSample.pos },
      heading: holdSample.heading,
      altitude: 1,
      bankAngle: 0,
      speedMode: 'NORMAL',
      blinkTimer: 0.8,
      moodTimer: 0,
      visualMood: 'normal',
      assignedRunway: '09',
      assignedGate: 'G2',
      waypoints: [],
      taxiPath: [],
      taxiTargetNode: null,
      currentTaxiNode: null,
      holdingAngle: 0.62,
      radarTimer: 0,
      radarAngle: -1.3,
      phaseTimer: 0,
      phaseDuration: 0,
      waitTimer: 0,
      turnaroundTotal: 12,
      isColorMatched: true,
      isHoldingGround: false,
      statusText: '空中盤旋 請求進場',
      hasRequestedAlert: true,
    };

    return {
      stageTimeRemaining: this.tuning.stageDurationSec,
      elapsedTime: 0,
      score: 0,
      targetScore: this.tuning.targetScore3Star,
      combo: 1,
      stress: 0,
      isPaused: false,
      simSpeed: 1,
      isGameOver: false,
      isVictory: false,
      selectedFlightId: blu205.id,
      wind: {
        directionDeg: 90,
        speedKt: 8,
        recommendedRunway: '09',
        targetDeg: 90,
      },
      gates,
      flights: [crn102, blu205, rbw301],
      popups: [],
      smokes: [],
      thundercloud: {
        active: false,
        pos: islandToWorld(1.01, 0.25),
        radius: this.tuning.thunderRadiusPx,
        affectedRunway: '27',
        timer: 0,
        flashTimer: 0,
      },
      radioLog: [
        {
          id: nextNumId(),
          sender: 'TWR',
          text: '[TWR] 海島塔台開機！RBW301 已在 RWY 09 跑道頭待命起飛。',
          spokenText: 'Island tower open. Rainbow 301 ready for departure runway 09.',
          tone: 'info',
        },
      ],
      radioAge: 0,
      catMood: 'normal',
      catMessage: '海風穩定 090°！優先讓同色客機停進對應機門拿雙倍分！',
      catMessageTimer: 8 * this.tuning.catMessageDurationMult,
      stats: {
        landings: 0,
        takeoffs: 0,
        goArounds: 0,
        colorMatches: 0,
        headwindOps: 0,
        maxCombo: 1,
      },
      triggeredEvents: {},
      report: {
        stressAdded: {
          FORCED_GO_AROUND: 0,
          VOLUNTARY_GO_AROUND: 0,
          WAIT_HOLDING: 0,
          WAIT_READY_DEP: 0,
          WAIT_HOLD_SHORT: 0,
        },
        stressRelieved: 0,
        peakStress: 0,
        peakStressAt: 0,
        forcedGoAroundReasons: {},
        tailwindOps: 0,
      },
    };
  }

  public selectFlight(flightId: string | null): void {
    if (flightId && !this.state.flights.some((f) => f.id === flightId && f.phase !== 'COMPLETED')) {
      return;
    }
    this.state.selectedFlightId = flightId;
    this.emitSound('click');
  }

  public togglePause(): void {
    if (this.state.isGameOver || this.state.isVictory) return;
    this.state.isPaused = !this.state.isPaused;
    this.emitSound('click');
  }

  public cycleSimSpeed(): void {
    const order: Array<1 | 2 | 3> = [1, 2, 3];
    const next = order[(order.indexOf(this.state.simSpeed) + 1) % order.length];
    this.state.simSpeed = next;
    this.emitSound('click');
  }

  public getSelectedFlight(): Flight | null {
    if (!this.state.selectedFlightId) return null;
    return this.state.flights.find((f) => f.id === this.state.selectedFlightId && f.phase !== 'COMPLETED') ?? null;
  }

  public clickGatePill(gateId: GateId): void {
    const gate = this.state.gates[gateId];
    if (gate.occupiedBy) {
      this.selectFlight(gate.occupiedBy);
      return;
    }
    const sel = this.getSelectedFlight();
    if (!sel) return;

    const canAssignGate =
      sel.isArrival &&
      (sel.phase === 'HOLDING' ||
        sel.phase === 'APPROACH' ||
        sel.phase === 'FINAL' ||
        sel.phase === 'LANDING_ROLL' ||
        sel.phase === 'TAXI_IN');
    if (!canAssignGate) return;

    // Release previous reservation
    if (sel.assignedGate && this.state.gates[sel.assignedGate].reservedBy === sel.id) {
      this.state.gates[sel.assignedGate].reservedBy = null;
    }
    sel.assignedGate = gateId;
    gate.reservedBy = sel.id;
    sel.isColorMatched = GATE_AIRLINE[gateId] === sel.airline;

    // If currently taxiing in, recalculate ground path cleanly
    if (sel.phase === 'TAXI_IN' && sel.currentTaxiNode) {
      const path = findGroundPath(sel.currentTaxiNode, gateId);
      sel.taxiPath = path.slice(1);
    }

    this.emitSound('click');
    this.pushRadio(
      'GND',
      `[GND] ${sel.callsign} 改派停靠 ${gateId}${sel.isColorMatched ? ' (★同色門)' : ''}。`,
      `${sel.callsign}, taxi to gate ${gateId.replace('G', '')}.`,
      sel.isColorMatched ? 'success' : 'info'
    );
  }

  public getContextCommands(flight: Flight | null): CommandAction[] {
    if (!flight) {
      return [
        { slot: 0, label: '請選擇班機', subLabel: '點擊飛機或右側資料條', variant: 'disabled', enabled: false, onExecute: () => {} },
        { slot: 1, label: '起飛 / 進場', subLabel: '等待指派中', variant: 'disabled', enabled: false, onExecute: () => {} },
        { slot: 2, label: '速度調整', subLabel: '空中可調整節奏', variant: 'disabled', enabled: false, onExecute: () => {} },
        { slot: 3, label: '自動重飛保護', subLabel: '衝突時安全拉起', variant: 'disabled', enabled: false, onExecute: () => {} },
      ];
    }

    const rec = this.state.wind.recommendedRunway;

    // Arrivals in Holding
    if (flight.phase === 'HOLDING') {
      return [
        {
          slot: 0,
          label: '進場 RWY 09',
          subLabel: rec === '09' ? '★逆風獎勵' : '(順風)',
          variant: rec === '09' ? 'green' : 'red',
          enabled: true,
          badge: rec === '09' ? '★推薦' : undefined,
          onExecute: () => this.clearToApproach(flight.id, '09'),
        },
        {
          slot: 1,
          label: '進場 RWY 27',
          subLabel: rec === '27' ? '★逆風獎勵' : '(順風)',
          variant: rec === '27' ? 'green' : 'red',
          enabled: true,
          badge: rec === '27' ? '★推薦' : undefined,
          onExecute: () => this.clearToApproach(flight.id, '27'),
        },
        {
          slot: 2,
          label: '加速飛行',
          subLabel: flight.speedMode === 'FAST' ? '目前：加速中' : 'Speed Up',
          variant: 'blue',
          enabled: flight.speedMode !== 'FAST',
          onExecute: () => this.setFlightSpeed(flight.id, flight.speedMode === 'SLOW' ? 'NORMAL' : 'FAST'),
        },
        {
          slot: 3,
          label: '減速盤旋',
          subLabel: flight.speedMode === 'SLOW' ? '目前：減速中' : 'Slow Down',
          variant: 'slate',
          enabled: flight.speedMode !== 'SLOW',
          onExecute: () => this.setFlightSpeed(flight.id, flight.speedMode === 'FAST' ? 'NORMAL' : 'SLOW'),
        },
      ];
    }

    // Arrivals on Approach / Final
    if (flight.phase === 'APPROACH' || flight.phase === 'FINAL') {
      const otherRwy: RunwayId = flight.assignedRunway === '09' ? '27' : '09';
      return [
        {
          slot: 0,
          label: '緊急重飛',
          subLabel: `安全拉回盤旋 (+${this.tuning.voluntaryGoAroundStress}%壓力)`,
          variant: 'red',
          enabled: true,
          onExecute: () => this.triggerGoAround(flight.id, true, '塔台主動指令重飛'),
        },
        {
          slot: 1,
          label: `改降 RWY ${otherRwy}`,
          subLabel: rec === otherRwy ? '★切回逆風跑道' : '改降另一端',
          variant: rec === otherRwy ? 'green' : 'slate',
          enabled: flight.phase === 'APPROACH',
          onExecute: () => this.clearToApproach(flight.id, otherRwy),
        },
        {
          slot: 2,
          label: '加速進場',
          subLabel: flight.speedMode === 'FAST' ? '目前：加速中' : 'Speed Up',
          variant: 'blue',
          enabled: flight.speedMode !== 'FAST',
          onExecute: () => this.setFlightSpeed(flight.id, flight.speedMode === 'SLOW' ? 'NORMAL' : 'FAST'),
        },
        {
          slot: 3,
          label: '減速拉距',
          subLabel: flight.speedMode === 'SLOW' ? '目前：減速中' : 'Slow Down',
          variant: 'slate',
          enabled: flight.speedMode !== 'SLOW',
          onExecute: () => this.setFlightSpeed(flight.id, flight.speedMode === 'FAST' ? 'NORMAL' : 'SLOW'),
        },
      ];
    }

    // Departures ready at gate
    if (flight.phase === 'READY_DEP') {
      return [
        {
          slot: 0,
          label: '後推滑行 RWY 09',
          subLabel: rec === '09' ? '★逆風推薦 (騰空機門)' : '順風滑行 (騰空機門)',
          variant: rec === '09' ? 'green' : 'red',
          enabled: true,
          badge: rec === '09' ? '★推薦' : undefined,
          onExecute: () => this.clearPushback(flight.id, '09'),
        },
        {
          slot: 1,
          label: '後推滑行 RWY 27',
          subLabel: rec === '27' ? '★逆風推薦 (騰空機門)' : '順風滑行 (騰空機門)',
          variant: rec === '27' ? 'green' : 'red',
          enabled: true,
          badge: rec === '27' ? '★推薦' : undefined,
          onExecute: () => this.clearPushback(flight.id, '27'),
        },
        {
          slot: 2,
          label: '原地整備完成',
          subLabel: `停泊於 ${flight.assignedGate ?? '停機坪'}`,
          variant: 'disabled',
          enabled: false,
          onExecute: () => {},
        },
        {
          slot: 3,
          label: '等待推機',
          subLabel: '推出即釋放同色機門',
          variant: 'disabled',
          enabled: false,
          onExecute: () => {},
        },
      ];
    }

    // Departures holding short at runway threshold
    if (flight.phase === 'HOLD_SHORT') {
      const otherRwy: RunwayId = flight.assignedRunway === '09' ? '27' : '09';
      const rwyBusy = this.isRunwayOccupied(flight.id);
      return [
        {
          slot: 0,
          label: `核准起飛 RWY ${flight.assignedRunway}`,
          subLabel: rwyBusy
            ? '⚠ 跑道佔用中！稍候放行'
            : rec === flight.assignedRunway
            ? '★逆風起飛加分！'
            : '跑道淨空 可放行',
          variant: rwyBusy ? 'red' : 'green',
          enabled: !rwyBusy,
          badge: rec === flight.assignedRunway ? '★逆風' : undefined,
          onExecute: () => this.clearTakeoff(flight.id),
        },
        {
          slot: 1,
          label: `改道滑往 RWY ${otherRwy}`,
          subLabel: rec === otherRwy ? '★切換逆風跑道' : '改走另一端',
          variant: rec === otherRwy ? 'blue' : 'slate',
          enabled: true,
          onExecute: () => this.rerouteHoldShort(flight.id, otherRwy),
        },
        {
          slot: 2,
          label: '跑道頭待命',
          subLabel: '等待塔台放行',
          variant: 'disabled',
          enabled: false,
          onExecute: () => {},
        },
        {
          slot: 3,
          label: '地面自動禮讓',
          subLabel: '無對撞卡死風險',
          variant: 'disabled',
          enabled: false,
          onExecute: () => {},
        },
      ];
    }

    // Transitional / automatic states (TURNAROUND, TAXI_IN, TAXI_OUT, ROLLING, RADAR)
    return [
      {
        slot: 0,
        label: flight.phase === 'TURNAROUND' ? '地勤整備中' : '自動執行中',
        subLabel: flight.statusText,
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
      {
        slot: 1,
        label: flight.assignedGate ? `目標機門 ${flight.assignedGate}` : `跑道 RWY ${flight.assignedRunway}`,
        subLabel: flight.isColorMatched ? '★同色門雙倍分' : '標準作業',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
      {
        slot: 2,
        label: '速度狀態',
        subLabel: flight.speedMode === 'FAST' ? '加速' : flight.speedMode === 'SLOW' ? '減速' : '標準航速',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
      {
        slot: 3,
        label: '點擊別架班機',
        subLabel: '切換下達下一道指令',
        variant: 'disabled',
        enabled: false,
        onExecute: () => {},
      },
    ];
  }

  public clearToApproach(flightId: string, runway: RunwayId): void {
    const f = this.state.flights.find((x) => x.id === flightId);
    if (!f || (f.phase !== 'HOLDING' && f.phase !== 'APPROACH')) return;

    f.assignedRunway = runway;
    const plan = buildApproachWaypoints(f.pos, runway);
    f.waypoints = [...plan.approach, plan.touchdown];
    f.phase = 'APPROACH';
    f.waitTimer = 0;
    f.statusText = `進場 RWY ${runway} 中`;

    // Reserve best gate ahead of time if not manually overridden
    if (!f.assignedGate || (this.state.gates[f.assignedGate].occupiedBy && this.state.gates[f.assignedGate].reservedBy !== f.id)) {
      this.assignBestGate(f);
    }

    const isHeadwind = runway === this.state.wind.recommendedRunway;
    this.emitSound('click');
    this.pushRadio(
      'APP',
      `[APP] ${f.callsign} 核准進場跑道 ${runway} (${isHeadwind ? '逆風' : '順風'})。`,
      `${f.callsign}, cleared approach runway ${runway}.`,
      isHeadwind ? 'success' : 'info'
    );
  }

  public setFlightSpeed(flightId: string, speedMode: SpeedMode): void {
    const f = this.state.flights.find((x) => x.id === flightId);
    if (!f) return;
    f.speedMode = speedMode;
    this.emitSound('click');
    const txt = speedMode === 'FAST' ? '加速保持間距' : speedMode === 'SLOW' ? '減速拉開距離' : '恢復標準航速';
    this.pushRadio('APP', `[APP] ${f.callsign} ${txt}。`, `${f.callsign}, ${speedMode.toLowerCase()} speed.`, 'info');
  }

  public clearPushback(flightId: string, runway: RunwayId): void {
    const f = this.state.flights.find((x) => x.id === flightId);
    if (!f || f.phase !== 'READY_DEP') return;

    // Immediately free gate for arriving color-matched aircraft!
    if (f.assignedGate) {
      const gate = this.state.gates[f.assignedGate];
      if (gate.occupiedBy === f.id) gate.occupiedBy = null;
      if (gate.reservedBy === f.id) gate.reservedBy = null;
    }

    f.assignedRunway = runway;
    f.phase = 'PUSHBACK';
    f.phaseTimer = 0;
    f.phaseDuration = this.tuning.pushbackSec;
    f.waitTimer = 0;
    f.statusText = `後推前往 RWY ${runway}`;
    const taxiStart = f.assignedGate ? GATE_TO_TAXI_NODE[f.assignedGate] : 'TX_G1';
    const targetHold = runway === '09' ? 'HOLD_09' : 'HOLD_27';
    f.taxiPath = findGroundPath(taxiStart, targetHold);
    f.taxiTargetNode = targetHold;

    this.emitSound('click');
    this.pushRadio(
      'GND',
      `[GND] ${f.callsign} 核准後推，滑行前往跑道 ${runway} 待命。`,
      `${f.callsign}, pushback approved, taxi to runway ${runway}.`,
      'info'
    );
  }

  public rerouteHoldShort(flightId: string, runway: RunwayId): void {
    const f = this.state.flights.find((x) => x.id === flightId);
    if (!f || f.phase !== 'HOLD_SHORT' || f.assignedRunway === runway) return;

    f.assignedRunway = runway;
    const startNode = f.currentTaxiNode ?? 'HOLD_09';
    const targetHold = runway === '09' ? 'HOLD_09' : 'HOLD_27';
    f.taxiPath = findGroundPath(startNode, targetHold).slice(1);
    f.taxiTargetNode = targetHold;
    f.phase = 'TAXI_OUT';
    f.statusText = `改道滑往 RWY ${runway}`;

    this.emitSound('click');
    this.pushRadio('GND', `[GND] ${f.callsign} 改道滑行至跑道 ${runway}。`, `${f.callsign}, taxi to runway ${runway}.`, 'info');
  }

  public clearTakeoff(flightId: string): void {
    const f = this.state.flights.find((x) => x.id === flightId);
    if (!f || f.phase !== 'HOLD_SHORT') return;
    if (this.isRunwayOccupied(f.id)) return;

    const spec = this.getModelLiveSpec(f.model);
    f.phase = 'TAKEOFF_ROLL';
    f.phaseTimer = 0;
    f.phaseDuration = Math.max(0.25, spec.rollSec / this.tuning.takeoffRollSpeedMult);
    f.waitTimer = 0;
    f.statusText = `RWY ${f.assignedRunway} 滾行起飛中！`;

    const isHeadwind = f.assignedRunway === this.state.wind.recommendedRunway;
    this.emitSound('takeoff');
    this.pushRadio(
      'TWR',
      `[TWR] ${f.callsign} 跑道 ${f.assignedRunway} 風向 ${String(this.state.wind.directionDeg).padStart(3, '0')}° ${this.state.wind.speedKt} 節，核准起飛！`,
      `${f.callsign}, runway ${f.assignedRunway}, cleared for takeoff.`,
      isHeadwind ? 'success' : 'info'
    );
  }

  public triggerGoAround(flightId: string, voluntary: boolean, reason: string): void {
    const f = this.state.flights.find((x) => x.id === flightId);
    if (!f) return;
    if (f.phase !== 'APPROACH' && f.phase !== 'FINAL') return;

    f.phase = 'GO_AROUND';
    f.visualMood = 'sweat';
    f.moodTimer = this.tuning.planeMoodSec * 1.25;
    f.waypoints = [
      {
        x: f.pos.x + Math.cos(f.heading) * 140,
        y: Math.max(165, f.pos.y - 65),
      },
    ];
    f.statusText = '重飛拉起中！';

    if (voluntary) {
      this.addStress(this.tuning.voluntaryGoAroundStress, 'VOLUNTARY_GO_AROUND');
    } else {
      this.state.combo = 1;
      this.addStress(this.tuning.forcedGoAroundStress, 'FORCED_GO_AROUND');
      this.state.stats.goArounds++;
      const reasons = this.state.report.forcedGoAroundReasons;
      reasons[reason] = (reasons[reason] ?? 0) + 1;
      this.setCat('alert', `哎呀！${f.callsign} ${reason}，已自動安全重飛！注意跑道淨空與間距喔！`, 6);
    }

    this.addPopup(f.pos, voluntary ? '主動重飛!' : '重飛! GO AROUND!', '#ff5b5b');
    this.emitSound('goAround');
    this.pushRadio(
      'TWR',
      `[TWR] ${f.callsign} ${reason}，執行重飛爬升回盤旋區！`,
      `${f.callsign}, going around!`,
      'warn'
    );
  }

  public step(rawDt: number): void {
    if (this.state.isPaused || this.state.isGameOver || this.state.isVictory) return;

    const rawClamped = Math.min(rawDt, 0.05);
    const dt = rawClamped * this.getEffectiveTimeScale();
    const msgDt = this.tuning.messagesUseRealTime ? rawClamped : dt;
    this.state.elapsedTime += dt;
    this.state.stageTimeRemaining = Math.max(0, this.state.stageTimeRemaining - dt);

    // 1. Trigger scripted Stage 1 events & spawns
    this.processStageScript(dt);

    // 2. Smoothly rotate wind toward target
    const windDiff = this.state.wind.targetDeg - this.state.wind.directionDeg;
    if (Math.abs(windDiff) > 0.5) {
      this.state.wind.directionDeg = Math.round(this.state.wind.directionDeg + windDiff * Math.min(1, dt * 1.8));
    }

    // 3. Update active flights
    for (const f of this.state.flights) {
      if (f.phase === 'COMPLETED') continue;
      this.updateFlight(f, dt, msgDt);
    }

    // 4. Airborne spacing & final conflict checks
    this.checkAirborneSafety();

    // 5. Update popups, smoke particles & cat timer
    this.updateEffects(dt, msgDt);

    // 6. Check victory / failure
    if (this.tuning.noFail && this.state.stress >= 100) {
      this.state.stress = 99;
    }
    if (this.state.stress >= 100) {
      this.state.stress = 100;
      this.state.isGameOver = true;
      this.setCat('alert', '塔台壓力爆表了！別灰心，抓緊推機節奏再挑戰一次吧！', 999);
      this.emitSound('gameOver');
    } else if (this.state.stageTimeRemaining <= 0) {
      this.state.isVictory = true;
      this.setCat('victory', '太棒了！你成功守護了海島機場的每一趟航程！', 999);
      this.emitSound('victory');
    }

    // Cleanup old completed flights after leaving screen
    this.state.flights = this.state.flights.filter((f) => f.phase !== 'COMPLETED');
  }

  private processStageScript(dt: number): void {
    const tempo = Math.max(0.1, this.tuning.waveTempoMult);
    for (const ev of this.stage.events) {
      if (this.state.triggeredEvents[ev.id]) continue;
      if (this.state.elapsedTime >= ev.atElapsedSec / tempo) {
        this.state.triggeredEvents[ev.id] = true;

        if (ev.kind === 'WIND_SHIFT' && ev.windDeg !== undefined && ev.windKt !== undefined && ev.recommendedRunway) {
          this.state.wind.targetDeg = ev.windDeg;
          this.state.wind.speedKt = ev.windKt;
          this.state.wind.recommendedRunway = ev.recommendedRunway;
          this.emitSound('windShift');
        } else if (ev.kind === 'THUNDERCLOUD_START') {
          this.state.thundercloud.active = true;
          this.state.thundercloud.timer = this.tuning.thunderDurationSec;
          this.state.thundercloud.radius = this.tuning.thunderRadiusPx;
          this.emitSound('goAround');
        } else if (ev.kind === 'THUNDERCLOUD_END') {
          this.state.thundercloud.active = false;
        }

        if (ev.catMessage && ev.catMood) {
          this.setCat(ev.catMood, ev.catMessage, 7.5);
        }
        if (ev.radioText) {
          this.pushRadio('ATIS', ev.radioText, ev.spokenText ?? '', ev.catMood === 'alert' ? 'warn' : 'info');
        }
      }
    }

    if (this.state.thundercloud.active) {
      this.state.thundercloud.timer -= dt;
      this.state.thundercloud.flashTimer += dt;
      this.state.thundercloud.pos.y = islandToWorld(1.01, 0.25).y + Math.sin(this.state.elapsedTime * 1.2) * 14;
      if (this.state.thundercloud.timer <= 0) {
        this.state.thundercloud.active = false;
      }
    }

    for (const sp of this.stage.spawns) {
      if (this.state.triggeredEvents[sp.id]) continue;
      if (this.state.elapsedTime >= sp.atElapsedSec / tempo) {
        this.state.triggeredEvents[sp.id] = true;
        this.spawnArrival(sp);
      }
    }
  }

  private spawnArrival(sp: SpawnSpec): void {
    const holdPos = sampleHoldingRacetrack(0.15);
    const spec = this.getModelLiveSpec(sp.model);
    const flight: Flight = {
      id: sp.id,
      callsign: sp.callsign,
      airline: sp.airline,
      model: sp.model,
      special: sp.special,
      phase: 'RADAR_INBOUND',
      isArrival: true,
      pos: { ...holdPos.pos },
      heading: holdPos.heading,
      altitude: 1,
      bankAngle: 0,
      speedMode: 'NORMAL',
      blinkTimer: Math.random() * 3,
      moodTimer: 0,
      visualMood: 'normal',
      assignedRunway: this.state.wind.recommendedRunway,
      assignedGate: AIRLINES[sp.airline].homeGate,
      waypoints: [],
      taxiPath: [],
      taxiTargetNode: null,
      currentTaxiNode: null,
      holdingAngle: (sp.radarAngle / (Math.PI * 2) + 1) % 1,
      radarTimer: this.tuning.radarInboundSec,
      radarAngle: sp.radarAngle,
      phaseTimer: 0,
      phaseDuration: this.tuning.radarInboundSec,
      waitTimer: 0,
      turnaroundTotal: spec.turnaroundSec,
      isColorMatched: true,
      isHoldingGround: false,
      statusText: '雷達接近中...',
      hasRequestedAlert: false,
    };

    this.state.flights.push(flight);
    this.emitSound('newFlight');
    const tag = sp.special === 'VIP' ? ' ★VIP' : sp.special === 'SOS' ? ' ⚠低油量' : '';
    this.pushRadio(
      'RADAR',
      `[RADAR] ${sp.callsign} (${sp.model}${tag}) 進入區域雷達，預計 ${Math.ceil(this.tuning.radarInboundSec)} 秒後進入盤旋區。`,
      `${sp.callsign} on radar.`,
      sp.special === 'SOS' ? 'warn' : 'info'
    );
  }

  private updateFlight(f: Flight, dt: number, msgDt: number): void {
    // Visual blink & mood decay
    f.blinkTimer -= dt;
    if (f.blinkTimer < -0.15) f.blinkTimer = 2.4 + Math.random() * 2.5;
    if (f.moodTimer > 0) {
      f.moodTimer -= msgDt;
      if (f.moodTimer <= 0) f.visualMood = 'normal';
    }

    const spec = this.getModelLiveSpec(f.model);
    const speedFactor =
      f.speedMode === 'FAST'
        ? this.tuning.speedCmdFastMult
        : f.speedMode === 'SLOW'
        ? this.tuning.speedCmdSlowMult
        : 1.0;

    switch (f.phase) {
      case 'RADAR_INBOUND': {
        f.radarTimer -= dt;
        if (f.radarTimer <= 0) {
          f.phase = 'HOLDING';
          const sample = sampleHoldingRacetrack(f.holdingAngle);
          f.pos = { ...sample.pos };
          f.heading = sample.heading;
          f.statusText = '空中盤旋 請求進場';
          f.hasRequestedAlert = true;
          this.assignBestGate(f);
          if (!this.state.selectedFlightId) {
            this.state.selectedFlightId = f.id;
          }
        }
        break;
      }

      case 'HOLDING': {
        f.holdingAngle = (f.holdingAngle + dt * this.tuning.holdingOrbitSpeed * spec.airSpeedMult * speedFactor) % 1;
        const sample = sampleHoldingRacetrack(f.holdingAngle);
        const prevH = f.heading;
        f.pos = { ...sample.pos };
        f.heading = lerpAngle(f.heading, sample.heading, Math.min(1, dt * 8));
        f.bankAngle = Math.max(-0.32, Math.min(0.32, (f.heading - prevH) * 5));
        f.altitude = 1;

        f.waitTimer += dt;
        const patience = f.special === 'SOS' ? this.tuning.sosPatienceSec : this.tuning.holdingPatienceSec;
        if (f.waitTimer > patience) {
          f.visualMood = 'sweat';
          this.addStress((f.special === 'SOS' ? 1.5 : 0.75) * this.tuning.waitStressRateMult * dt, 'WAIT_HOLDING');
        }
        break;
      }

      case 'APPROACH':
      case 'FINAL': {
        const target = f.waypoints[0];
        if (!target) {
          this.beginLandingRoll(f);
          break;
        }
        const airSpeed = this.tuning.approachSpeed * spec.airSpeedMult * speedFactor;
        const dx = target.x - f.pos.x;
        const dy = target.y - f.pos.y;
        const dist = Math.hypot(dx, dy);
        const desiredH = Math.atan2(dy, dx);
        const prevH = f.heading;
        f.heading = lerpAngle(f.heading, desiredH, Math.min(1, dt * this.tuning.airTurnRate));
        f.bankAngle = Math.max(-0.35, Math.min(0.35, (f.heading - prevH) * 4));

        const stepDist = airSpeed * dt;
        if (dist <= stepDist + 6) {
          f.pos = { ...target };
          f.waypoints.shift();
          if (f.waypoints.length === 1) {
            f.phase = 'FINAL';
            f.statusText = `五邊最後進場 RWY ${f.assignedRunway}`;
          } else if (f.waypoints.length === 0) {
            this.beginLandingRoll(f);
          }
        } else {
          f.pos.x += (dx / dist) * stepDist;
          f.pos.y += (dy / dist) * stepDist;
        }

        // Smooth altitude descent
        const touchPt = f.waypoints[f.waypoints.length - 1] ?? target;
        const distToTouch = distance(f.pos, touchPt);
        f.altitude = Math.max(0.06, Math.min(1, distToTouch / 240));
        break;
      }

      case 'GO_AROUND': {
        const target = f.waypoints[0] ?? sampleHoldingRacetrack(f.holdingAngle).pos;
        const dx = target.x - f.pos.x;
        const dy = target.y - f.pos.y;
        const dist = Math.hypot(dx, dy);
        f.heading = lerpAngle(f.heading, Math.atan2(dy, dx), Math.min(1, dt * 6));
        f.altitude = Math.min(1, f.altitude + dt * 0.7);
        const stepDist = this.tuning.goAroundSpeed * dt;
        if (dist <= stepDist + 10) {
          f.phase = 'HOLDING';
          f.waitTimer = 0;
          f.statusText = '重飛返回盤旋區';
        } else {
          f.pos.x += (dx / dist) * stepDist;
          f.pos.y += (dy / dist) * stepDist;
        }
        break;
      }

      case 'LANDING_ROLL': {
        f.phaseTimer += dt;
        const t = Math.min(1, f.phaseTimer / f.phaseDuration);
        const ease = 1 - Math.pow(1 - t, this.tuning.landingDecelPower); // decelerating roll
        const startPos = f.assignedRunway === '09' ? islandToWorld(0.16, 0.27) : islandToWorld(0.84, 0.27);
        const endNodeId = f.assignedRunway === '09' ? 'RWY_C3' : 'RWY_C2';
        const endPos = GROUND_NODES[endNodeId].pos;
        f.pos = {
          x: startPos.x + (endPos.x - startPos.x) * ease,
          y: startPos.y + (endPos.y - startPos.y) * ease,
        };
        f.heading = f.assignedRunway === '09' ? RUNWAY_HEADING_09 : RUNWAY_HEADING_27;
        f.altitude = 0;
        f.bankAngle = 0;

        if (t >= 1) {
          // Exit runway to taxiway
          this.assignBestGate(f);
          const gateId = f.assignedGate ?? 'G1';
          const exitConnector = f.assignedRunway === '09' ? 'C3' : 'C2';
          f.currentTaxiNode = endNodeId;
          f.taxiPath = [exitConnector, ...findGroundPath(exitConnector, gateId).slice(1)];
          f.taxiTargetNode = gateId;
          f.phase = 'TAXI_IN';
          f.statusText = `滑行前往 ${gateId}`;
        }
        break;
      }

      case 'TAXI_IN': {
        this.stepGroundTaxi(f, dt, true);
        if (f.taxiPath.length === 0) {
          const gateId = (f.taxiTargetNode as GateId) ?? 'G1';
          const gate = this.state.gates[gateId];
          gate.occupiedBy = f.id;
          if (gate.reservedBy === f.id) gate.reservedBy = null;
          f.assignedGate = gateId;
          f.currentTaxiNode = gateId;
          f.isColorMatched = GATE_AIRLINE[gateId] === f.airline;
          f.turnaroundTotal = f.isColorMatched
            ? Math.max(1, Math.round(spec.turnaroundSec * this.tuning.colorMatchTurnaroundMult))
            : spec.turnaroundSec;
          f.phase = 'TURNAROUND';
          f.phaseTimer = 0;
          f.phaseDuration = f.turnaroundTotal;
          f.heading = -Math.PI / 2;
          f.isHoldingGround = false;
          f.statusText = f.isColorMatched ? `★同色快速整備 (${f.turnaroundTotal}s)` : `地勤整備中 (${f.turnaroundTotal}s)`;

          if (f.isColorMatched) {
            const matchBonus = Math.round(
              this.tuning.colorMatchBonusPts * (f.special === 'VIP' ? this.tuning.vipScoreMult : 1)
            );
            this.addScore(matchBonus);
            this.state.stats.colorMatches++;
            this.addStress(-this.tuning.colorMatchStressRelief);
            f.visualMood = 'happy';
            f.moodTimer = this.tuning.planeMoodSec;
            this.addPopup(f.pos, `★同色停靠 +${matchBonus}!`, '#ffd24d');
            this.emitSound('colorMatch');
            if (this.state.combo >= 4) {
              this.setCat('victory', `完美連鎖！COMBO x${this.state.combo} ＋ 同色門雙倍分太強啦！`, 4.5);
            }
          }
        }
        break;
      }

      case 'TURNAROUND': {
        f.phaseTimer += dt;
        f.heading = -Math.PI / 2;
        if (f.phaseTimer >= f.phaseDuration) {
          f.phase = 'READY_DEP';
          f.isArrival = false;
          f.callsign = incrementCallsign(f.callsign);
          f.waitTimer = 0;
          f.statusText = '整備完成 請求放行起飛';
          this.emitSound('newFlight');
          this.pushRadio(
            'DEL',
            `[DEL] ${f.callsign} 登機整備完成，停泊於 ${f.assignedGate} 請求後推滑行。`,
            `${f.callsign} ready for pushback.`,
            'info'
          );
        }
        break;
      }

      case 'READY_DEP': {
        f.waitTimer += dt;
        if (f.waitTimer > this.tuning.groundPatienceSec) {
          f.visualMood = 'sweat';
          this.addStress(0.65 * this.tuning.waitStressRateMult * dt, 'WAIT_READY_DEP');
        }
        break;
      }

      case 'PUSHBACK': {
        f.phaseTimer += dt;
        const gateId = f.assignedGate ?? 'G1';
        const startPos = GROUND_NODES[gateId].pos;
        const txPos = GROUND_NODES[GATE_TO_TAXI_NODE[gateId]].pos;
        const t = Math.min(1, f.phaseTimer / f.phaseDuration);
        f.pos = {
          x: startPos.x + (txPos.x - startPos.x) * t,
          y: startPos.y + (txPos.y - startPos.y) * t,
        };
        f.heading = -Math.PI / 2;
        if (t >= 1) {
          f.currentTaxiNode = GATE_TO_TAXI_NODE[gateId];
          const targetHold = f.assignedRunway === '09' ? 'HOLD_09' : 'HOLD_27';
          f.taxiPath = findGroundPath(f.currentTaxiNode, targetHold).slice(1);
          f.taxiTargetNode = targetHold;
          f.phase = 'TAXI_OUT';
          f.statusText = `自動滑行至 RWY ${f.assignedRunway}`;
        }
        break;
      }

      case 'TAXI_OUT': {
        this.stepGroundTaxi(f, dt, false);
        if (f.taxiPath.length === 0) {
          f.phase = 'HOLD_SHORT';
          f.isHoldingGround = false;
          f.heading = -Math.PI / 2;
          f.waitTimer = 0;
          f.statusText = `RWY ${f.assignedRunway} 跑道頭待命`;
          this.emitSound('newFlight');
          this.pushRadio(
            'TWR',
            `[TWR] ${f.callsign} 已抵達跑道 ${f.assignedRunway} 外等待線，準備起飛！`,
            `${f.callsign} holding short runway ${f.assignedRunway}.`,
            'info'
          );
        }
        break;
      }

      case 'HOLD_SHORT': {
        f.waitTimer += dt;
        if (f.waitTimer > this.tuning.groundPatienceSec) {
          f.visualMood = 'sweat';
          this.addStress(0.7 * this.tuning.waitStressRateMult * dt, 'WAIT_HOLD_SHORT');
        }
        break;
      }

      case 'TAKEOFF_ROLL': {
        f.phaseTimer += dt;
        const t = Math.min(1, f.phaseTimer / f.phaseDuration);
        const accel = Math.pow(t, this.tuning.takeoffAccelPower); // accelerating takeoff roll
        const startPos = GROUND_NODES[f.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
        const liftPos =
          f.assignedRunway === '09' ? islandToWorld(0.78, 0.27) : islandToWorld(0.22, 0.27);
        f.pos = {
          x: startPos.x + (liftPos.x - startPos.x) * accel,
          y: startPos.y + (liftPos.y - startPos.y) * accel,
        };
        f.heading = f.assignedRunway === '09' ? RUNWAY_HEADING_09 : RUNWAY_HEADING_27;
        const liftAt = this.tuning.takeoffLiftoffAt;
        f.altitude = t > liftAt ? ((t - liftAt) / Math.max(0.05, 1 - liftAt)) * 0.4 : 0;

        if (Math.random() < 0.45) {
          this.addSmoke(f.pos.x, f.pos.y + 8, '#ffffff');
        }

        if (t >= 1) {
          f.phase = 'CLIMB_OUT';
          f.phaseTimer = 0;
          f.statusText = '起飛爬升離場！';
          this.awardTakeoffScore(f);
        }
        break;
      }

      case 'CLIMB_OUT': {
        f.phaseTimer += dt;
        const climbSpeed = this.tuning.climbOutSpeed * spec.airSpeedMult;
        f.pos.x += Math.cos(f.heading) * climbSpeed * dt;
        f.pos.y += Math.sin(f.heading) * climbSpeed * dt - 22 * dt;
        f.altitude = Math.min(1.2, f.altitude + dt * 0.45);
        if (f.pos.x < -80 || f.pos.x > 1280 || f.pos.y < -60) {
          f.phase = 'COMPLETED';
          if (this.state.selectedFlightId === f.id) {
            this.state.selectedFlightId = null;
          }
        }
        break;
      }
    }
  }

  private stepGroundTaxi(f: Flight, dt: number, isPriorityInbound: boolean): void {
    const nextNodeId = f.taxiPath[0];
    if (!nextNodeId) return;
    const nextNode = GROUND_NODES[nextNodeId];
    if (!nextNode) {
      f.taxiPath.shift();
      return;
    }

    // Automatic yielding check (TAXI_IN always has priority over TAXI_OUT)
    const blocked = this.state.flights.some((other) => {
      if (other.id === f.id) return false;
      if (other.phase !== 'TAXI_IN' && other.phase !== 'TAXI_OUT' && other.phase !== 'PUSHBACK') return false;
      if (isPriorityInbound && other.phase !== 'TAXI_IN') return false; // TAXI_IN never yields to TAXI_OUT

      const distToOther = distance(f.pos, other.pos);
      const otherDistToNext = distance(other.pos, nextNode.pos);
      return distToOther < this.tuning.groundYieldDistPx && otherDistToNext < distance(f.pos, nextNode.pos);
    });

    if (blocked) {
      f.isHoldingGround = true;
      return;
    }
    f.isHoldingGround = false;

    const dx = nextNode.pos.x - f.pos.x;
    const dy = nextNode.pos.y - f.pos.y;
    const dist = Math.hypot(dx, dy);
    const taxiSpeed = this.tuning.taxiSpeed * this.getModelLiveSpec(f.model).taxiSpeedMult;
    f.heading = lerpAngle(f.heading, Math.atan2(dy, dx), Math.min(1, dt * this.tuning.groundTurnRate));

    const stepDist = taxiSpeed * dt;
    if (dist <= stepDist + 2) {
      f.pos = { ...nextNode.pos };
      f.currentTaxiNode = nextNodeId;
      f.taxiPath.shift();
    } else {
      f.pos.x += (dx / dist) * stepDist;
      f.pos.y += (dy / dist) * stepDist;
    }
  }

  private beginLandingRoll(f: Flight): void {
    // Final conflict checks at touchdown!
    if (this.isRunwayOccupied(f.id)) {
      this.triggerGoAround(f.id, false, '跑道尚未淨空');
      return;
    }
    if (!this.hasGateOrOpening(f.id)) {
      this.triggerGoAround(f.id, false, '停機坪 4 門已滿');
      return;
    }

    const spec = this.getModelLiveSpec(f.model);
    f.phase = 'LANDING_ROLL';
    f.phaseTimer = 0;
    f.phaseDuration = Math.max(0.25, spec.rollSec / this.tuning.landingRollSpeedMult);
    f.altitude = 0;
    f.bankAngle = 0;
    f.statusText = '安全著陸 減速脫離跑道';

    for (let i = 0; i < 5; i++) {
      this.addSmoke(f.pos.x + (Math.random() - 0.5) * 14, f.pos.y + 8, '#f0f7ff');
    }
    this.emitSound('touchdown');
    this.awardLandingScore(f);
  }

  private checkAirborneSafety(): void {
    const activeFinal = this.state.flights.filter((f) => f.phase === 'FINAL' || f.phase === 'APPROACH');

    // 1. Thundercloud hazard
    if (this.state.thundercloud.active) {
      for (const f of activeFinal) {
        if (distance(f.pos, this.state.thundercloud.pos) < this.state.thundercloud.radius * 0.72) {
          this.triggerGoAround(f.id, false, '遇雷雨雲遮蔽');
          return;
        }
      }
    }

    // 2. Final approach preview conflict (early warning Go-Around just before touchdown)
    for (const f of activeFinal) {
      if (f.phase !== 'FINAL') continue;
      const threshold = GROUND_NODES[f.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
      const distTh = distance(f.pos, threshold);
      if (distTh < this.tuning.finalCheckDistPx) {
        if (this.isRunwayOccupied(f.id)) {
          this.triggerGoAround(f.id, false, '跑道佔用中');
          return;
        }
        if (!this.hasGateOrOpening(f.id)) {
          this.triggerGoAround(f.id, false, '停機坪無空位');
          return;
        }
      }
    }

    // 3. Airborne separation on approach/final
    for (let i = 0; i < activeFinal.length; i++) {
      for (let j = i + 1; j < activeFinal.length; j++) {
        const a = activeFinal[i];
        const b = activeFinal[j];
        if (distance(a.pos, b.pos) < this.tuning.airSeparationPx) {
          // Send trailing plane around
          const thresholdA = GROUND_NODES[a.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
          const thresholdB = GROUND_NODES[b.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
          const trailing = distance(a.pos, thresholdA) > distance(b.pos, thresholdB) ? a : b;
          this.triggerGoAround(trailing.id, false, '空中安全間距不足');
          return;
        }
      }
    }
  }

  private awardLandingScore(f: Flight): void {
    const spec = this.getModelLiveSpec(f.model);
    const isHeadwind = f.assignedRunway === this.state.wind.recommendedRunway;
    const mult = 1 + (this.state.combo - 1) * this.tuning.comboStepBonus;
    let pts = spec.scoreBonus + (isHeadwind ? this.tuning.headwindLandingBonusPts : 0);
    if (f.special === 'VIP') pts *= this.tuning.vipScoreMult;
    pts = Math.round(pts * mult);

    this.addScore(pts);
    this.state.stats.landings++;
    if (!isHeadwind) this.state.report.tailwindOps++;

    if (isHeadwind) {
      this.state.combo = Math.min(this.tuning.maxCombo, this.state.combo + 1);
      this.state.stats.headwindOps++;
      this.state.stats.maxCombo = Math.max(this.state.stats.maxCombo, this.state.combo);
      this.addStress(-this.tuning.headwindStressRelief);
      if (this.state.combo >= 2) this.emitSound('combo');
    }

    if (f.special === 'SOS') {
      this.addStress(-this.tuning.sosStressRelief);
      this.setCat('happy', `太神了！緊急班機 ${f.callsign} 安全降落，壓力大幅下降！`, 5);
    } else if (f.special === 'VIP' && this.state.combo >= 4) {
      this.setCat('victory', `VIP 專機 ${f.callsign} 完美落地！COMBO x${this.state.combo} 超讚！`, 4.5);
    }

    f.visualMood = 'happy';
    f.moodTimer = this.tuning.planeMoodSec;
    const label = isHeadwind ? `+${pts} ★逆風 x${this.state.combo}` : `+${pts} 著陸`;
    this.addPopup(f.pos, label, isHeadwind ? '#ffe04d' : '#7ef7b4');
    this.pushRadio('TWR', `[TWR] ${f.callsign} 安全著陸 RWY ${f.assignedRunway} (${label})。`, `${f.callsign}, welcome.`, 'success');
  }

  private awardTakeoffScore(f: Flight): void {
    const spec = this.getModelLiveSpec(f.model);
    const isHeadwind = f.assignedRunway === this.state.wind.recommendedRunway;
    const mult = 1 + (this.state.combo - 1) * this.tuning.comboStepBonus;
    let pts = spec.scoreBonus + 20 + (isHeadwind ? this.tuning.headwindTakeoffBonusPts : 0);
    if (f.special === 'VIP') pts *= this.tuning.vipScoreMult;
    pts = Math.round(pts * mult);

    this.addScore(pts);
    this.state.stats.takeoffs++;
    if (!isHeadwind) this.state.report.tailwindOps++;

    if (isHeadwind) {
      this.state.combo = Math.min(this.tuning.maxCombo, this.state.combo + 1);
      this.state.stats.headwindOps++;
      this.state.stats.maxCombo = Math.max(this.state.stats.maxCombo, this.state.combo);
      this.addStress(-this.tuning.headwindStressRelief);
      if (this.state.combo >= 2) {
        this.emitSound('combo');
        this.setCat(
          this.state.combo >= 4 ? 'victory' : 'happy',
          `漂亮起飛！COMBO x${this.state.combo} 達成！繼續保持順暢節奏！`,
          4
        );
      }
    }

    f.visualMood = 'happy';
    f.moodTimer = this.tuning.planeMoodSec;
    const label = isHeadwind ? `+${pts} ★起飛 x${this.state.combo}` : `+${pts} 起飛`;
    this.addPopup(f.pos, label, '#ffe04d');
  }

  private assignBestGate(f: Flight): void {
    const home = AIRLINES[f.airline].homeGate;
    const canUse = (gid: GateId) => {
      const g = this.state.gates[gid];
      return g.occupiedBy === null && (g.reservedBy === null || g.reservedBy === f.id);
    };

    let chosen: GateId | null = null;
    if (canUse(home)) {
      chosen = home;
    } else {
      for (const gid of GATE_ORDER) {
        if (canUse(gid)) {
          chosen = gid;
          break;
        }
      }
      if (!chosen) {
        for (const gid of GATE_ORDER) {
          if (this.state.gates[gid].occupiedBy === null) {
            chosen = gid;
            break;
          }
        }
      }
    }

    if (f.assignedGate && this.state.gates[f.assignedGate].reservedBy === f.id) {
      this.state.gates[f.assignedGate].reservedBy = null;
    }
    f.assignedGate = chosen;
    if (chosen) {
      this.state.gates[chosen].reservedBy = f.id;
      f.isColorMatched = GATE_AIRLINE[chosen] === f.airline;
    }
  }

  private hasGateOrOpening(excludeFlightId: string): boolean {
    return GATE_ORDER.some((gid) => {
      const g = this.state.gates[gid];
      return g.occupiedBy === null || g.occupiedBy === excludeFlightId;
    });
  }

  private isRunwayOccupied(excludeFlightId: string): boolean {
    return this.state.flights.some(
      (f) => f.id !== excludeFlightId && (f.phase === 'LANDING_ROLL' || f.phase === 'TAKEOFF_ROLL')
    );
  }

  private addScore(pts: number): void {
    this.state.score += pts;
  }

  private addStress(delta: number, source?: StressSource): void {
    const report = this.state.report;
    if (delta > 0 && source) report.stressAdded[source] += delta;
    else if (delta < 0) report.stressRelieved -= delta;
    this.state.stress = Math.max(0, Math.min(100, this.state.stress + delta));
    if (this.state.stress > report.peakStress) {
      report.peakStress = this.state.stress;
      report.peakStressAt = this.state.elapsedTime;
    }
  }

  private addPopup(pos: Vec2, text: string, color: string): void {
    this.state.popups.push({
      id: nextNumId(),
      pos: { x: pos.x, y: pos.y - 24 },
      text,
      color,
      age: 0,
      duration: this.tuning.popupDurationSec,
    });
  }

  private addSmoke(x: number, y: number, color: string): void {
    this.state.smokes.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 18,
      vy: -8 - Math.random() * 14,
      radius: 4 + Math.random() * 5,
      age: 0,
      duration: 0.65,
      color,
    });
  }

  private updateEffects(dt: number, msgDt: number): void {
    for (const p of this.state.popups) {
      p.age += msgDt;
      p.pos.y -= this.tuning.popupRiseSpeed * msgDt;
    }
    this.state.popups = this.state.popups.filter((p) => p.age < p.duration);

    for (const s of this.state.smokes) {
      s.age += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.radius += 9 * dt;
    }
    this.state.smokes = this.state.smokes.filter((s) => s.age < s.duration);

    this.state.radioAge += msgDt;

    if (this.state.catMessageTimer > 0) {
      this.state.catMessageTimer -= msgDt;
      if (this.state.catMessageTimer <= 0 && !this.state.isGameOver && !this.state.isVictory) {
        this.state.catMood = 'normal';
      }
    }
  }

  private setCat(mood: CatMood, message: string, baseDuration: number): void {
    this.state.catMood = mood;
    this.state.catMessage = message;
    this.state.catMessageTimer = baseDuration >= 900 ? baseDuration : baseDuration * this.tuning.catMessageDurationMult;
  }

  private pushRadio(sender: string, text: string, spokenText: string, tone: 'info' | 'success' | 'warn'): void {
    this.state.radioLog.unshift({
      id: nextNumId(),
      sender,
      text,
      spokenText,
      tone,
    });
    this.state.radioAge = 0;
    if (this.state.radioLog.length > 8) {
      this.state.radioLog.length = 8;
    }
    if (spokenText && this.callbacks.onRadioSpeak) {
      this.callbacks.onRadioSpeak(spokenText);
    }
  }

  public debugSpawnHolding(model: AircraftModel, special: SpecialTag = 'NONE'): void {
    const airlines: Array<'CRN' | 'BLU' | 'GRN' | 'RBW'> = ['CRN', 'BLU', 'GRN', 'RBW'];
    const numId = nextNumId();
    const airline = airlines[numId % airlines.length];
    const holdingFlights = this.state.flights.filter((f) => f.phase === 'HOLDING');
    let bestAngle = (numId * 0.27) % 1;
    let bestSpacing = -1;
    for (let i = 0; i < 12; i++) {
      const candidate = (i / 12 + 0.05) % 1;
      let minDiff = 1;
      for (const hf of holdingFlights) {
        const diff = Math.abs(candidate - hf.holdingAngle);
        minDiff = Math.min(minDiff, diff, 1 - diff);
      }
      if (minDiff > bestSpacing) {
        bestSpacing = minDiff;
        bestAngle = candidate;
      }
    }
    const sample = sampleHoldingRacetrack(bestAngle);
    const callsign = `${airline}${700 + (numId % 290)}`;
    const spec = this.getModelLiveSpec(model);
    const flight: Flight = {
      id: `dbg_${numId}`,
      callsign,
      airline,
      model,
      special,
      phase: 'HOLDING',
      isArrival: true,
      pos: { ...sample.pos },
      heading: sample.heading,
      altitude: 1,
      bankAngle: 0,
      speedMode: 'NORMAL',
      blinkTimer: 1.5,
      moodTimer: 0,
      visualMood: 'normal',
      assignedRunway: this.state.wind.recommendedRunway,
      assignedGate: AIRLINES[airline].homeGate,
      waypoints: [],
      taxiPath: [],
      taxiTargetNode: null,
      currentTaxiNode: null,
      holdingAngle: bestAngle,
      radarTimer: 0,
      radarAngle: bestAngle * Math.PI * 2,
      phaseTimer: 0,
      phaseDuration: 0,
      waitTimer: 0,
      turnaroundTotal: spec.turnaroundSec,
      isColorMatched: true,
      isHoldingGround: false,
      statusText: '空中盤旋 請求進場',
      hasRequestedAlert: true,
    };
    this.assignBestGate(flight);
    this.state.flights.push(flight);
    this.state.selectedFlightId = flight.id;
    this.emitSound('newFlight');
    this.pushRadio(
      'TEST',
      `[TEST] 已加入 ${model} 測試機 ${callsign} 至盤旋區，可立即觀察速度與尺寸！`,
      '',
      'info'
    );
  }

  public debugSpawnTakeoffReady(model: AircraftModel = 'B737'): void {
    const rec = this.state.wind.recommendedRunway;
    const holdNodeId = rec === '09' ? 'HOLD_09' : 'HOLD_27';
    const existing = this.state.flights.find(
      (f) => f.phase === 'HOLD_SHORT' && f.assignedRunway === rec
    );
    if (existing) {
      this.state.selectedFlightId = existing.id;
      this.emitSound('click');
      this.pushRadio(
        'TEST',
        `[TEST] 已選取跑道頭待命機 ${existing.callsign}，直接按 1 即可測試起飛加速度！`,
        '',
        'info'
      );
      return;
    }

    const airlines: Array<'CRN' | 'BLU' | 'GRN' | 'RBW'> = ['CRN', 'BLU', 'GRN', 'RBW'];
    const numId = nextNumId();
    const airline = airlines[numId % airlines.length];
    const callsign = `${airline}${810 + (numId % 180)}`;
    const spec = this.getModelLiveSpec(model);
    const flight: Flight = {
      id: `dbg_to_${numId}`,
      callsign,
      airline,
      model,
      special: 'NONE',
      phase: 'HOLD_SHORT',
      isArrival: false,
      pos: { ...GROUND_NODES[holdNodeId].pos },
      heading: -Math.PI / 2,
      altitude: 0,
      bankAngle: 0,
      speedMode: 'NORMAL',
      blinkTimer: 1.8,
      moodTimer: 0,
      visualMood: 'normal',
      assignedRunway: rec,
      assignedGate: null,
      waypoints: [],
      taxiPath: [],
      taxiTargetNode: null,
      currentTaxiNode: holdNodeId,
      holdingAngle: 0,
      radarTimer: 0,
      radarAngle: 0,
      phaseTimer: 0,
      phaseDuration: 0,
      waitTimer: 0,
      turnaroundTotal: spec.turnaroundSec,
      isColorMatched: false,
      isHoldingGround: false,
      statusText: `RWY ${rec} 跑道頭待命`,
      hasRequestedAlert: true,
    };
    this.state.flights.push(flight);
    this.state.selectedFlightId = flight.id;
    this.emitSound('newFlight');
    this.pushRadio(
      'TEST',
      `[TEST] ${callsign} 已就位於 RWY ${rec} 跑道頭，按 1（核准起飛）可立即測試起飛加速度！`,
      '',
      'success'
    );
  }

  public debugTriggerMessageTest(): void {
    const center = islandToWorld(0.5, 0.35);
    this.addPopup(center, '★ 訊息維持速度測試 +240!', '#ffe04d');
    this.setCat('happy', '測試訊息維持時間！調整滑桿可立即觀察對話、浮動字卡與無線電停留秒數喔！', 5);
    this.pushRadio(
      'TEST',
      '[TEST] 無線電訊息維持測試中！調整「RADIO LIVE 高亮維持秒數」可觀察變淡時機。',
      'Test radio message duration.',
      'success'
    );
    this.emitSound('colorMatch');
  }

  public debugToggleThundercloud(): void {
    const next = !this.state.thundercloud.active;
    this.state.thundercloud.active = next;
    if (next) {
      this.state.thundercloud.timer = this.tuning.thunderDurationSec;
      this.state.thundercloud.radius = this.tuning.thunderRadiusPx;
      this.setCat('alert', '⚡ 測試雷雨雲已開啟！可即時調整雷雨半徑與持續秒數。', 5);
      this.emitSound('goAround');
    } else {
      this.setCat('happy', '☀️ 測試雷雨雲已關閉！', 3);
      this.emitSound('click');
    }
  }

  private emitSound(cue: SoundCue): void {
    if (this.callbacks.onSound) {
      this.callbacks.onSound(cue);
    }
  }
}
