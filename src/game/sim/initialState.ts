// 開局狀態：機門與開場停在機門整備的班機。
import { AIRLINES, GATE_AIRLINE, GATE_PARK_HEADING, GROUND_NODES, islandToWorld } from '../map';
import { Flight, GateId, GateState, GameState } from '../types';
import { GameTuning } from '../tuning';
import { nextNumId } from './ids';

export function createInitialGates(): Record<GateId, GateState> {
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

/** 停在機門整備中的班機（開場與「緊急升空」事件用）。 */
export function createParkedFlight(
  id: string, callsign: string, airline: Flight['airline'], model: Flight['model'], gate: GateId, left: number, total: number
): Flight {
  return {
    id,
    callsign,
    airline,
    model,
    special: 'NONE',
    phase: 'TURNAROUND',
    isArrival: false,
    pos: { ...GROUND_NODES[gate].pos },
    heading: GATE_PARK_HEADING,
    altitude: 0,
    bankAngle: 0,
    speedMode: 'NORMAL',
    blinkTimer: 1.5,
    moodTimer: 0,
    visualMood: 'normal',
    assignedRunway: '09',
    assignedGate: gate,
    waypoints: [],
    pendingRunway: null,
    exitEtaSec: null,
    taxiPath: [],
    gateRoute: null,
    holdSec: 0,
    taxiTargetNode: null,
    currentTaxiNode: gate,
    holdingAngle: 0,
    radarTimer: 0,
    radarAngle: 0,
    phaseTimer: total - left,
    phaseDuration: total,
    waitTimer: 0,
    turnaroundTotal: total,
    isColorMatched: GATE_AIRLINE[gate] === airline,
    isHoldingGround: false,
    statusText: '整備中...',
    hasRequestedAlert: false,
  };
}

export function createFreshState(tuning: GameTuning, rngSeed = 1): GameState {
  const gates = createInitialGates();

  // 開場：兩架飛機停在機門整備、準備出發；跑道上沒有等起飛的飛機，空中也沒有班機（班機之後從螢幕外飛進來）。
  const parked = createParkedFlight;
  const crn102 = parked('init_crn102', 'CRN102', 'CRN', 'B737', 'G1', 6, 12);
  const blu210 = parked('init_blu210', 'BLU210', 'BLU', 'DH8B', 'G2', 14, 20);
  gates.G1.occupiedBy = crn102.id;
  gates.G2.occupiedBy = blu210.id;

  return {
    stageTimeRemaining: tuning.stageDurationSec,
    elapsedTime: 0,
    score: 0,
    combo: 1,
    stress: 0,
    isPaused: false,
    simSpeed: 1,
    isVictory: false,
    selectedFlightId: null,
    wind: {
      directionDeg: 90,
      speedKt: 8,
      targetDeg: 90,
      targetKt: 8,
      recommendedRunway: '09',
      lockedRunway: null,
    },
    gates,
    flights: [crn102, blu210],
    popups: [],
    smokes: [],
    thundercloud: {
      active: false,
      pos: islandToWorld(1.01, 0.25),
      radius: tuning.thunderRadiusPx,
      affectedRunway: '27',
      timer: 0,
      flashTimer: 0,
    },
    radioLog: [
      {
        id: nextNumId(),
        sender: 'TWR',
        text: '[TWR] 海島塔台開機！機門有 CRN102、BLU210 整備中，空域淨空。',
        spokenText: 'Island tower open. Airspace clear.',
        tone: 'info',
        role: 'tower',
        time: 0,
        exchangeId: 0,
      },
    ],
    radioQueue: [],
    pendingCommands: [],
    radioAge: 0,
    catMood: 'normal',
    catMessage: '海風穩定 090°！空域淨空，機門有飛機在整備。班機從螢幕外飛進來時，注意風向，把班機一架一架安全帶進來！',
    catMessageTimer: 8 * tuning.catMessageDurationMult,
    stats: {
      landings: 0,
      takeoffs: 0,
      goArounds: 0,
      colorMatches: 0,
      headwindOps: 0,
      maxCombo: 1,
      quickClearances: 0,
      reactionPts: 0,
    },
    triggeredEvents: {},
    report: {
      stressLog: [],
      stressAdded: {
        FORCED_GO_AROUND: 0,
        VOLUNTARY_GO_AROUND: 0,
        WAIT_HOLDING: 0,
        WAIT_READY_DEP: 0,
        WAIT_HOLD_SHORT: 0,
        WAIT_TAXI_ASSIGN: 0,
        TAILWIND_ABORT: 0,
      },
      stressRelieved: 0,
      peakStress: 0,
      peakStressAt: 0,
      forcedGoAroundReasons: {},
      delayedFlights: {},
      seenFlights: {},
      tailwindOps: 0,
      takeoffAborts: 0,
    },
    rngState: rngSeed >>> 0,
  };
}
