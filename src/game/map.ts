import { AirlineCode, AirlineInfo, GateId, ModelSpec, RunwayId, Vec2 } from './types';

export const WORLD_WIDTH = 1200;
export const WORLD_HEIGHT = 800;

export const AIRLINES: Record<AirlineCode, AirlineInfo> = {
  CRN: {
    code: 'CRN',
    nameZh: '皇冠航空',
    color: '#f5b942',
    lightBg: '#ffe8a8',
    darkBorder: '#9b6409',
    homeGate: 'G1',
  },
  BLU: {
    code: 'BLU',
    nameZh: '藍海航空',
    color: '#4aa8ff',
    lightBg: '#bde1ff',
    darkBorder: '#165a9c',
    homeGate: 'G2',
  },
  GRN: {
    code: 'GRN',
    nameZh: '翠翼航空',
    color: '#47c97e',
    lightBg: '#bef5d5',
    darkBorder: '#176e3c',
    homeGate: 'G3',
  },
  RBW: {
    code: 'RBW',
    nameZh: '彩虹航空',
    color: '#f26b6b',
    lightBg: '#ffc3c3',
    darkBorder: '#992121',
    homeGate: 'G4',
  },
};

export const AIRCRAFT_MODELS: Record<'DH8B' | 'B737' | 'B777', ModelSpec> = {
  DH8B: {
    code: 'DH8B',
    nameZh: '小型螺旋槳',
    speedMult: 0.78,
    rollDuration: 2.3,
    turnaroundDuration: 10,
    scoreBonus: 100,
    scale: 0.88,
  },
  B737: {
    code: 'B737',
    nameZh: '中型客機',
    speedMult: 1.0,
    rollDuration: 2.9,
    turnaroundDuration: 12,
    scoreBonus: 130,
    scale: 1.0,
  },
  B777: {
    code: 'B777',
    nameZh: '大型廣體機',
    speedMult: 1.24,
    rollDuration: 3.6,
    turnaroundDuration: 14,
    scoreBonus: 200,
    scale: 1.18,
  },
};

// Gently tilted 2.5D isometric island coordinate mapper
const ISLAND_CENTER = { x: 595, y: 455 };
const ISLAND_W = 760;
const ISLAND_H = 210;
const ISLAND_SKEW = -48;
const ISLAND_TILT = (-4.5 * Math.PI) / 180;
const COS_TILT = Math.cos(ISLAND_TILT);
const SIN_TILT = Math.sin(ISLAND_TILT);

export function islandToWorld(u: number, v: number): Vec2 {
  const du = u - 0.5;
  const dv = v - 0.5;
  const rx = du * ISLAND_W + dv * ISLAND_SKEW;
  const ry = dv * ISLAND_H;
  return {
    x: ISLAND_CENTER.x + rx * COS_TILT - ry * SIN_TILT,
    y: ISLAND_CENTER.y + rx * SIN_TILT + ry * COS_TILT,
  };
}

export const RUNWAY_HEADING_09 = Math.atan2(
  islandToWorld(0.9, 0.27).y - islandToWorld(0.1, 0.27).y,
  islandToWorld(0.9, 0.27).x - islandToWorld(0.1, 0.27).x
);

export const RUNWAY_HEADING_27 = RUNWAY_HEADING_09 + Math.PI;

export interface GroundNode {
  id: string;
  pos: Vec2;
  neighbors: string[];
  kind: 'runway' | 'connector' | 'taxiway' | 'gate' | 'hold';
}

export const GROUND_NODES: Record<string, GroundNode> = {
  // Runway points (v = 0.27)
  RWY_09_TH: { id: 'RWY_09_TH', pos: islandToWorld(0.10, 0.27), neighbors: ['RWY_C1', 'RWY_C2'], kind: 'runway' },
  RWY_C1: { id: 'RWY_C1', pos: islandToWorld(0.15, 0.27), neighbors: ['RWY_09_TH', 'RWY_C2', 'C1'], kind: 'runway' },
  RWY_C2: { id: 'RWY_C2', pos: islandToWorld(0.39, 0.27), neighbors: ['RWY_C1', 'RWY_C3', 'C2'], kind: 'runway' },
  RWY_C3: { id: 'RWY_C3', pos: islandToWorld(0.61, 0.27), neighbors: ['RWY_C2', 'RWY_C4', 'C3'], kind: 'runway' },
  RWY_C4: { id: 'RWY_C4', pos: islandToWorld(0.85, 0.27), neighbors: ['RWY_C3', 'RWY_27_TH', 'C4'], kind: 'runway' },
  RWY_27_TH: { id: 'RWY_27_TH', pos: islandToWorld(0.90, 0.27), neighbors: ['RWY_C4'], kind: 'runway' },

  // Holding short nodes on connectors (v = 0.375)
  HOLD_09: { id: 'HOLD_09', pos: islandToWorld(0.15, 0.38), neighbors: ['RWY_C1', 'C1'], kind: 'hold' },
  HOLD_27: { id: 'HOLD_27', pos: islandToWorld(0.85, 0.38), neighbors: ['RWY_C4', 'C4'], kind: 'hold' },

  // Parallel taxiway nodes (v = 0.50)
  C1: { id: 'C1', pos: islandToWorld(0.15, 0.50), neighbors: ['HOLD_09', 'TX_G1'], kind: 'taxiway' },
  TX_G1: { id: 'TX_G1', pos: islandToWorld(0.24, 0.50), neighbors: ['C1', 'C2', 'G1'], kind: 'taxiway' },
  C2: { id: 'C2', pos: islandToWorld(0.39, 0.50), neighbors: ['TX_G1', 'TX_G2', 'RWY_C2'], kind: 'taxiway' },
  TX_G2: { id: 'TX_G2', pos: islandToWorld(0.42, 0.50), neighbors: ['C2', 'TX_G3', 'G2'], kind: 'taxiway' },
  TX_G3: { id: 'TX_G3', pos: islandToWorld(0.58, 0.50), neighbors: ['TX_G2', 'C3', 'G3'], kind: 'taxiway' },
  C3: { id: 'C3', pos: islandToWorld(0.61, 0.50), neighbors: ['TX_G3', 'TX_G4', 'RWY_C3'], kind: 'taxiway' },
  TX_G4: { id: 'TX_G4', pos: islandToWorld(0.75, 0.50), neighbors: ['C3', 'C4', 'G4'], kind: 'taxiway' },
  C4: { id: 'C4', pos: islandToWorld(0.85, 0.50), neighbors: ['TX_G4', 'HOLD_27'], kind: 'taxiway' },

  // Gates (v = 0.72)
  G1: { id: 'G1', pos: islandToWorld(0.24, 0.72), neighbors: ['TX_G1'], kind: 'gate' },
  G2: { id: 'G2', pos: islandToWorld(0.42, 0.72), neighbors: ['TX_G2'], kind: 'gate' },
  G3: { id: 'G3', pos: islandToWorld(0.58, 0.72), neighbors: ['TX_G3'], kind: 'gate' },
  G4: { id: 'G4', pos: islandToWorld(0.75, 0.72), neighbors: ['TX_G4'], kind: 'gate' },
};

export const GATE_ORDER: GateId[] = ['G1', 'G2', 'G3', 'G4'];

export const GATE_TO_TAXI_NODE: Record<GateId, string> = {
  G1: 'TX_G1',
  G2: 'TX_G2',
  G3: 'TX_G3',
  G4: 'TX_G4',
};

export const GATE_AIRLINE: Record<GateId, AirlineCode> = {
  G1: 'CRN',
  G2: 'BLU',
  G3: 'GRN',
  G4: 'RBW',
};

/**
 * Shortest BFS path along ground taxiway graph.
 * Excludes runway nodes unless explicitly allowed (used for exit/entry).
 */
export function findGroundPath(startId: string, endId: string, allowRunway = false): string[] {
  if (startId === endId) return [startId];
  const queue: string[][] = [[startId]];
  const visited = new Set<string>([startId]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const current = path[path.length - 1];
    const node = GROUND_NODES[current];
    if (!node) continue;

    for (const next of node.neighbors) {
      if (visited.has(next)) continue;
      const nextNode = GROUND_NODES[next];
      if (!nextNode) continue;
      if (!allowRunway && nextNode.kind === 'runway' && next !== endId) continue;

      const nextPath = [...path, next];
      if (next === endId) return nextPath;
      visited.add(next);
      queue.push(nextPath);
    }
  }
  return [startId, endId];
}

// Holding racetrack oval above the island (safe from top HUD & top-right radar)
const HOLD_CENTER = { x: 475, y: 278 };
const HOLD_RX = 185;
const HOLD_RY = 34;

export function sampleHoldingRacetrack(t: number): { pos: Vec2; heading: number } {
  const angle = ((t % 1) + 1) % 1 * Math.PI * 2;
  const lx = Math.cos(angle) * HOLD_RX;
  const ly = Math.sin(angle) * HOLD_RY;
  const dx = -Math.sin(angle) * HOLD_RX;
  const dy = Math.cos(angle) * HOLD_RY;

  const pos = {
    x: HOLD_CENTER.x + lx * COS_TILT - ly * SIN_TILT,
    y: HOLD_CENTER.y + lx * SIN_TILT + ly * COS_TILT,
  };
  const vx = dx * COS_TILT - dy * SIN_TILT;
  const vy = dx * SIN_TILT + dy * COS_TILT;

  return {
    pos,
    heading: Math.atan2(vy, vx),
  };
}

export function getHoldingPreviewPoints(segments = 48): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < segments; i++) {
    pts.push(sampleHoldingRacetrack(i / segments).pos);
  }
  return pts;
}

/**
 * Generates smooth curved approach waypoints from current airborne pos into RWY 09 or RWY 27.
 */
export function buildApproachWaypoints(fromPos: Vec2, runway: RunwayId): {
  approach: Vec2[];
  finalStart: Vec2;
  touchdown: Vec2;
  rolloutEnd: Vec2;
  exitNode: string;
} {
  if (runway === '09') {
    const entry = islandToWorld(-0.28, 0.27);
    const finalStart = islandToWorld(-0.08, 0.27);
    const touchdown = islandToWorld(0.16, 0.27);
    const rolloutEnd = islandToWorld(0.61, 0.27); // exits cleanly at C3 (or C2)
    const mid = {
      x: (fromPos.x + entry.x) * 0.5 - 35,
      y: Math.min(fromPos.y, entry.y) - 18,
    };
    return {
      approach: [mid, entry, finalStart],
      finalStart,
      touchdown,
      rolloutEnd,
      exitNode: 'C3',
    };
  } else {
    const entry = islandToWorld(1.24, 0.27);
    const finalStart = islandToWorld(1.06, 0.27);
    const touchdown = islandToWorld(0.84, 0.27);
    const rolloutEnd = islandToWorld(0.39, 0.27); // exits cleanly at C2
    const mid = {
      x: (fromPos.x + entry.x) * 0.5 + 35,
      y: Math.min(fromPos.y, entry.y) - 18,
    };
    return {
      approach: [mid, entry, finalStart],
      finalStart,
      touchdown,
      rolloutEnd,
      exitNode: 'C2',
    };
  }
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function lerpAngle(current: number, target: number, factor: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}
