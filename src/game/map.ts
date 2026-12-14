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

// Calibrated 2.5D isometric island coordinate mapper aligned to island_airport.png (cropped 906x496 from 70,52)
export const ISLAND_SCALE = 0.98;
export const ISLAND_PLACEMENT = {
  x: 132,
  y: 238,
  w: 906 * ISLAND_SCALE,
  h: 496 * ISLAND_SCALE,
};

const P0_WORLD = {
  x: ISLAND_PLACEMENT.x + (515.5 - 70) * ISLAND_SCALE,
  y: ISLAND_PLACEMENT.y + (266.5 - 52) * ISLAND_SCALE,
};
const U_WORLD = { x: 652.0 * ISLAND_SCALE, y: -147.5 * ISLAND_SCALE };
const V_WORLD = { x: 221.3 * ISLAND_SCALE, y: 294.2 * ISLAND_SCALE };

export function islandToWorld(u: number, v: number): Vec2 {
  const du = u - 0.5;
  const dv = v - 0.5;
  return {
    x: P0_WORLD.x + du * U_WORLD.x + dv * V_WORLD.x,
    y: P0_WORLD.y + du * U_WORLD.y + dv * V_WORLD.y,
  };
}

/** 停在機門的機頭朝向：面向航廈（畫面右下角），也就是島座標 v 軸方向。 */
export const GATE_PARK_HEADING = Math.atan2(V_WORLD.y, V_WORLD.x);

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
  RWY_C1: { id: 'RWY_C1', pos: islandToWorld(0.165, 0.27), neighbors: ['RWY_09_TH', 'RWY_C2', 'C1'], kind: 'runway' },
  RWY_C2: { id: 'RWY_C2', pos: islandToWorld(0.389, 0.27), neighbors: ['RWY_C1', 'RWY_C3', 'WAIT_C2'], kind: 'runway' },
  RWY_C3: { id: 'RWY_C3', pos: islandToWorld(0.611, 0.27), neighbors: ['RWY_C2', 'RWY_C4', 'WAIT_C3'], kind: 'runway' },
  RWY_C4: { id: 'RWY_C4', pos: islandToWorld(0.833, 0.27), neighbors: ['RWY_C3', 'RWY_27_TH', 'C4'], kind: 'runway' },
  RWY_27_TH: { id: 'RWY_27_TH', pos: islandToWorld(0.90, 0.27), neighbors: ['RWY_C4'], kind: 'runway' },

  // Holding short nodes on connectors (v = 0.38)
  HOLD_09: { id: 'HOLD_09', pos: islandToWorld(0.165, 0.38), neighbors: ['RWY_C1', 'C1'], kind: 'hold' },
  HOLD_27: { id: 'HOLD_27', pos: islandToWorld(0.833, 0.38), neighbors: ['RWY_C4', 'C4'], kind: 'hold' },

  // Parallel taxiway nodes (v = 0.50)
  C1: { id: 'C1', pos: islandToWorld(0.165, 0.50), neighbors: ['HOLD_09', 'TX_G1', 'B_W'], kind: 'taxiway' },
  TX_G1: { id: 'TX_G1', pos: islandToWorld(0.20, 0.50), neighbors: ['C1', 'X1', 'B_G1'], kind: 'taxiway' },
  C2: { id: 'C2', pos: islandToWorld(0.389, 0.50), neighbors: ['X1', 'TX_G2', 'WAIT_C2'], kind: 'taxiway' },
  TX_G2: { id: 'TX_G2', pos: islandToWorld(0.40, 0.50), neighbors: ['C2', 'X2', 'B_G2'], kind: 'taxiway' },
  TX_G3: { id: 'TX_G3', pos: islandToWorld(0.60, 0.50), neighbors: ['X2', 'C3', 'B_G3'], kind: 'taxiway' },
  C3: { id: 'C3', pos: islandToWorld(0.611, 0.50), neighbors: ['TX_G3', 'X3', 'WAIT_C3'], kind: 'taxiway' },
  TX_G4: { id: 'TX_G4', pos: islandToWorld(0.80, 0.50), neighbors: ['X3', 'C4', 'B_G4'], kind: 'taxiway' },
  C4: { id: 'C4', pos: islandToWorld(0.833, 0.50), neighbors: ['TX_G4', 'HOLD_27', 'B_E'], kind: 'taxiway' },

  // 落地後等待指示點：落在出口連接道上，不擋住平行滑行道，離跑道端約 52px（大於地面禮讓間距）
  WAIT_C2: { id: 'WAIT_C2', pos: islandToWorld(0.389, 0.415), neighbors: ['RWY_C2', 'C2'], kind: 'connector' },
  WAIT_C3: { id: 'WAIT_C3', pos: islandToWorld(0.611, 0.415), neighbors: ['RWY_C3', 'C3'], kind: 'connector' },

  // 平行滑行道上的交叉連接道（v 0.50 → 0.62）：讓兩條平行道可以互相切換
  X1: { id: 'X1', pos: islandToWorld(0.30, 0.50), neighbors: ['TX_G1', 'C2', 'B_X1'], kind: 'taxiway' },
  X2: { id: 'X2', pos: islandToWorld(0.50, 0.50), neighbors: ['TX_G2', 'TX_G3', 'B_X2'], kind: 'taxiway' },
  X3: { id: 'X3', pos: islandToWorld(0.70, 0.50), neighbors: ['C3', 'TX_G4', 'B_X3'], kind: 'taxiway' },

  // 機坪滑行道 B（v = 0.62）：從機門前方橫向通過，不碰跑道；兩端接回 A 道的最外側
  B_W: { id: 'B_W', pos: islandToWorld(0.165, 0.62), neighbors: ['C1', 'B_G1'], kind: 'taxiway' },
  B_G1: { id: 'B_G1', pos: islandToWorld(0.20, 0.62), neighbors: ['B_W', 'TX_G1', 'B_X1', 'G1'], kind: 'taxiway' },
  B_X1: { id: 'B_X1', pos: islandToWorld(0.30, 0.62), neighbors: ['B_G1', 'X1', 'B_G2'], kind: 'taxiway' },
  B_G2: { id: 'B_G2', pos: islandToWorld(0.40, 0.62), neighbors: ['B_X1', 'TX_G2', 'B_X2', 'G2'], kind: 'taxiway' },
  B_X2: { id: 'B_X2', pos: islandToWorld(0.50, 0.62), neighbors: ['B_G2', 'X2', 'B_G3'], kind: 'taxiway' },
  B_G3: { id: 'B_G3', pos: islandToWorld(0.60, 0.62), neighbors: ['B_X2', 'TX_G3', 'B_X3', 'G3'], kind: 'taxiway' },
  B_X3: { id: 'B_X3', pos: islandToWorld(0.70, 0.62), neighbors: ['B_G3', 'X3', 'B_G4'], kind: 'taxiway' },
  B_G4: { id: 'B_G4', pos: islandToWorld(0.80, 0.62), neighbors: ['B_X3', 'TX_G4', 'B_E', 'G4'], kind: 'taxiway' },
  B_E: { id: 'B_E', pos: islandToWorld(0.833, 0.62), neighbors: ['B_G4', 'C4'], kind: 'taxiway' },

  // Gates (v = 0.72)：機門是死路，只能從門前的 B_Gx 路口進出
  G1: { id: 'G1', pos: islandToWorld(0.20, 0.72), neighbors: ['B_G1'], kind: 'gate' },
  G2: { id: 'G2', pos: islandToWorld(0.40, 0.72), neighbors: ['B_G2'], kind: 'gate' },
  G3: { id: 'G3', pos: islandToWorld(0.60, 0.72), neighbors: ['B_G3'], kind: 'gate' },
  G4: { id: 'G4', pos: islandToWorld(0.80, 0.72), neighbors: ['B_G4'], kind: 'gate' },
};

/** 各跑道落地後的出口：滑出跑道後先停在這個等待點（還沒被指定機門時）。 */
export const RUNWAY_EXIT_WAIT_NODE: Record<RunwayId, string> = { '09': 'WAIT_C3', '27': 'WAIT_C2' };

export const GATE_ORDER: GateId[] = ['G1', 'G2', 'G3', 'G4'];

/** 機門的形狀記號（除了顏色以外的第二種辨識線索，對色盲友善）。 */
export const GATE_SHAPE: Record<GateId, string> = { G1: '●', G2: '▲', G3: '■', G4: '◆' };

export function gateWithShape(g: GateId): string {
  return `${g}${GATE_SHAPE[g]}`;
}

export const GATE_TO_TAXI_NODE: Record<GateId, string> = {
  G1: 'TX_G1',
  G2: 'TX_G2',
  G3: 'TX_G3',
  G4: 'TX_G4',
};

/** 機門的接駁路口（後推時依序經過；沿路任何一架經過這些節點的班機都會被後推擋住）。 */
export const GATE_SPUR_NODES: Record<GateId, string[]> = {
  G1: ['B_G1', 'TX_G1'],
  G2: ['B_G2', 'TX_G2'],
  G3: ['B_G3', 'TX_G3'],
  G4: ['B_G4', 'TX_G4'],
};

export const GATE_AIRLINE: Record<GateId, AirlineCode> = {
  G1: 'CRN',
  G2: 'BLU',
  G3: 'GRN',
  G4: 'RBW',
};

function nodeDist(a: string, b: string): number {
  const pa = GROUND_NODES[a].pos;
  const pb = GROUND_NODES[b].pos;
  return Math.hypot(pa.x - pb.x, pa.y - pb.y);
}

/** 機坪滑行道 B 限速（機門前人車多）：在 B 道上的滑行速度是一般滑行道的這個比例。 */
export const APRON_LANE_SPEED_MULT = 0.8;

/** 這一段滑行道的速度倍率：兩端都在 B 道上才算（接駁段仍是一般速度）。 */
export function edgeSpeedMult(a: string | null, b: string): number {
  return a !== null && a.startsWith('B_') && b.startsWith('B_') ? APRON_LANE_SPEED_MULT : 1;
}

/** 走這一段需要的相對時間（距離 ÷ 速度倍率），最短路徑以時間而不是單純距離計。 */
function edgeCost(a: string, b: string): number {
  return nodeDist(a, b) / edgeSpeedMult(a, b);
}

/**
 * 沿滑行道網路的最短路徑（以滑行時間計，Dijkstra）。
 * 除非終點本身，否則不穿越跑道節點；blocked 內的節點也不經過（用來避免繞回頭路）。
 */
/** 可指定不能走的節點，以及不能走的「有向邊」（鍵為 `a>b`）：讓路時要繞開對方正在走的那一段，但節點本身仍可從另一側抵達。 */
export function findGroundPath(startId: string, endId: string, allowRunway = false, blocked: ReadonlySet<string> = new Set(), blockedEdges: ReadonlySet<string> = new Set()): string[] {
  if (startId === endId) return [startId];
  const dist = new Map<string, number>([[startId, 0]]);
  const prev = new Map<string, string>();
  const todo = new Set<string>([startId]);
  while (todo.size > 0) {
    let cur = '';
    let best = Infinity;
    for (const id of todo) {
      const d = dist.get(id)!;
      if (d < best) {
        best = d;
        cur = id;
      }
    }
    todo.delete(cur);
    if (cur === endId) break;
    for (const next of GROUND_NODES[cur].neighbors) {
      const nn = GROUND_NODES[next];
      if (!nn || blocked.has(next) || blockedEdges.has(`${cur}>${next}`)) continue;
      if (!allowRunway && nn.kind === 'runway' && next !== endId) continue;
      const nd = best + edgeCost(cur, next);
      if (nd < (dist.get(next) ?? Infinity) - 1e-9) {
        dist.set(next, nd);
        prev.set(next, cur);
        todo.add(next);
      }
    }
  }
  if (!prev.has(endId)) return [startId, endId];
  const path = [endId];
  while (path[0] !== startId) path.unshift(prev.get(path[0])!);
  return path;
}

/**
 * 滑行路線 = 節點 id 清單（含起點）。可指定必經節點 via（日後拖拉改路線就是改 via）：
 * 依序把「起點→via…→終點」每段最短路線接起來。
 */
export function planGroundRoute(startId: string, endId: string, via: string[] = [], avoid: ReadonlySet<string> = new Set()): string[] {
  const stops = [startId, ...via, endId];
  const route: string[] = [startId];
  for (let i = 0; i + 1 < stops.length; i++) {
    route.push(...findGroundPath(stops[i], stops[i + 1], false, avoid).slice(1));
  }
  return route;
}

/**
 * 滑行中的班機從「正前往的節點」重新規劃路線：不能走回剛離開的節點（飛機不能倒退，也不能在節點上掉頭 180°，
 * 否則新路線會先走進支線再繞回來）。避開之後到不了才退回一般最短路。
 */
export function planRouteAhead(next: string, prev: string | null, endId: string, via: string[] = []): string[] {
  if (prev && prev !== next) {
    const r = planGroundRoute(next, endId, via, new Set([prev]));
    if (r[r.length - 1] === endId && r.every((id, i) => i === 0 || GROUND_NODES[r[i - 1]].neighbors.includes(id))) return r;
  }
  return planGroundRoute(next, endId, via);
}

// 盤旋跑道（賽道形：上下兩條直線＋左右半圓）橫跨島上方整片海面，順時針繞：上邊朝東、右端轉南、下邊朝西、左端轉北。
// 右上角是雷達、左上角是 HUD，所以高度只放在中間一條帶子。
const HOLD_CENTER = { x: 540, y: 184 };
const HOLD_RX = 470; // 從中心到左右端點的距離
const HOLD_R = 36; // 兩端半圓半徑（也是機身轉得過去的最小半徑）
const HOLD_H = HOLD_RX - HOLD_R; // 直線段的一半長
const HOLD_LEN = 4 * HOLD_H + 2 * Math.PI * HOLD_R;

/** 賽道形曲線上的點：t∈[0,1) 依弧長均勻，t=0 在右端點、朝南，順時針（螢幕座標）。 */
function stadiumSample(t: number, cx: number, cy: number, h: number, r: number): { pos: Vec2; heading: number } {
  const len = 4 * h + 2 * Math.PI * r;
  const s = (((t % 1) + 1) % 1) * len;
  const quarter = (Math.PI * r) / 2;
  let pos: Vec2;
  let heading: number;
  const cap = (centerX: number, theta: number): void => {
    pos = { x: centerX + r * Math.cos(theta), y: cy + r * Math.sin(theta) };
    heading = theta + Math.PI / 2;
  };
  if (s < quarter) cap(cx + h, s / r); // 右端下半四分之一圓
  else if (s < quarter + 2 * h) {
    pos = { x: cx + h - (s - quarter), y: cy + r };
    heading = Math.PI;
  } else if (s < quarter + 2 * h + Math.PI * r) cap(cx - h, Math.PI / 2 + (s - quarter - 2 * h) / r); // 左端半圓
  else if (s < quarter + 4 * h + Math.PI * r) {
    pos = { x: cx - h + (s - quarter - 2 * h - Math.PI * r), y: cy - r };
    heading = 0;
  } else cap(cx + h, (3 * Math.PI) / 2 + (s - quarter - 4 * h - Math.PI * r) / r); // 右端上半四分之一圓
  return { pos: pos!, heading: Math.atan2(Math.sin(heading!), Math.cos(heading!)) };
}

export function sampleHoldingRacetrack(t: number): { pos: Vec2; heading: number } {
  return stadiumSample(t, HOLD_CENTER.x, HOLD_CENTER.y, HOLD_H, HOLD_R);
}

/**
 * 起飛爬升離場的目標點：沿著跑道方向平飛出畫面側邊，全程在盤旋區（含外側備用航道）下方，不穿過盤旋橢圓。
 * 09 往東：從跑道端 (698,341) 到 (1300,300)，經過盤旋區右端 x≈1052 時 y≈317，比外圈下緣 262 還低。
 */
export const CLIMB_OUT_TARGET: Record<RunwayId, Vec2> = {
  '09': { x: 1300, y: 300 },
  '27': { x: -100, y: 470 },
};

/** 外側備用航道：重飛機在盤旋圈沒有空位時沿著它繞（比盤旋跑道大一圈、同向），不會停在空中。 */
export function sampleOuterLane(t: number): { pos: Vec2; heading: number } {
  return stadiumSample(t, HOLD_CENTER.x, HOLD_CENTER.y, HOLD_H, HOLD_R + 42);
}

export function getHoldingPreviewPoints(segments = 140): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < segments; i++) {
    pts.push(sampleHoldingRacetrack(i / segments).pos);
  }
  return pts;
}

/** 09 離場點在盤旋跑道下邊偏左（朝西）的橫座標：離島西側近，下降大弧線可以一路圓滑繞過去。 */
const HOLD_EXIT_09_X = 200;
/** 盤旋跑道「上邊」（朝東）在橫座標 x 處的參數；x 夾在直線段範圍內。 */
export function holdTopParamAtX(x: number): number {
  const cx = Math.max(HOLD_CENTER.x - HOLD_H, Math.min(HOLD_CENTER.x + HOLD_H, x));
  return (Math.PI * HOLD_R / 2 + 2 * HOLD_H + Math.PI * HOLD_R + (cx - (HOLD_CENTER.x - HOLD_H))) / HOLD_LEN;
}
/** 盤旋跑道「下邊」（朝西）在橫座標 x 處的參數。 */
export function holdBottomParamAtX(x: number): number {
  const cx = Math.max(HOLD_CENTER.x - HOLD_H, Math.min(HOLD_CENTER.x + HOLD_H, x));
  return (Math.PI * HOLD_R / 2 + (HOLD_CENTER.x + HOLD_H - cx)) / HOLD_LEN;
}

/**
 * 新班機飛入的螢幕外起點：高度與外側備用航道的直線段相同（左進＝上邊朝東、右進＝下邊朝西），
 * 有空位就從航道端點斜切下去併入盤旋跑道；盤旋圈擠滿時就直接沿外側航道等，不用先拐彎。
 */
export function holdEntryStart(fromLeft: boolean): Vec2 {
  const y = HOLD_R + 42;
  return fromLeft ? { x: -70, y: HOLD_CENTER.y - y } : { x: 1270, y: HOLD_CENTER.y + y };
}

/**
 * 每條跑道各有一個「離場點」（旗子）：09 在下邊偏左（機頭朝西，順勢往島西側繞），
 * 27 在右端點（機頭朝南，順勢往島東側繞）。進場一律從自己跑道的離場點離開盤旋，不能從別處轉出去。
 */
export const HOLD_EXIT_T: Record<RunwayId, number> = { '09': holdBottomParamAtX(HOLD_EXIT_09_X), '27': 0 };
export const HOLD_EXITS: Record<RunwayId, { pos: Vec2; heading: number }> = {
  '09': sampleHoldingRacetrack(HOLD_EXIT_T['09']),
  '27': sampleHoldingRacetrack(HOLD_EXIT_T['27']),
};

/**
 * 從各自離場點出發的固定進場航線。
 * 09 往西南繞到島的西側再折返對準；27 往東南繞到島的東側再折返對準。
 * 兩條航線不穿過盤旋跑道，彼此也不交叉。
 */
export function buildApproachWaypoints(runway: RunwayId): {
  approach: Vec2[];
  finalStart: Vec2;
  touchdown: Vec2;
  rolloutEnd: Vec2;
  exitNode: string;
} {
  if (runway === '09') {
    const finalStart = islandToWorld(-0.02, 0.27);
    const touchdown = islandToWorld(0.165, 0.27);
    const rolloutEnd = islandToWorld(0.611, 0.27); // exits cleanly at C3
    // 離場點朝西直線飛出，在島西側外海以大半圓繞一圈（約 U 型），再從西邊對正跑道；
    // 兩個直角轉角交給大半徑倒圓角（APPROACH_ARC_RADIUS），軌跡是一整條平滑大弧
    const westX = 60;
    const slope = (touchdown.y - finalStart.y) / (touchdown.x - finalStart.x);
    const back = { x: westX, y: finalStart.y + slope * (westX - finalStart.x) }; // 對正線往西延伸到 westX
    return {
      approach: [{ x: westX, y: HOLD_EXITS['09'].pos.y }, back],
      finalStart,
      touchdown,
      rolloutEnd,
      exitNode: 'C3',
    };
  } else {
    const finalStart = islandToWorld(1.02, 0.27);
    const touchdown = islandToWorld(0.833, 0.27);
    // 離場點朝南直線飛出，正下方碰到對正線延長線處用大半徑圓弧右轉對正（轉彎點離離場點越遠弧越大）
    const exitX = HOLD_EXITS['27'].pos.x;
    const slope = (touchdown.y - finalStart.y) / (touchdown.x - finalStart.x);
    const corner = { x: exitX, y: finalStart.y + slope * (exitX - finalStart.x) };
    const rolloutEnd = islandToWorld(0.389, 0.27); // exits cleanly at C2
    return {
      approach: [corner],
      finalStart,
      touchdown,
      rolloutEnd,
      exitNode: 'C2',
    };
  }
}

/** 進場航線圓弧半徑（px）：大於空中最小轉彎半徑，飛機照限轉彎率飛得過。 */
export const APPROACH_TURN_RADIUS = 34;
/** 離場後下降進場用的大圓弧半徑（px）；filletPath 放不下時會自動縮小，所以只是上限。 */
export const APPROACH_ARC_RADIUS = 110;
const PATH_STEP = 6;

/**
 * 把折線航點改成「直線＋圓弧」的連續路徑（每個轉角用切線弧倒圓角，取樣間隔約 PATH_STEP px）。
 * 轉角太緊、相鄰線段放不下指定半徑時，自動縮小該處半徑，不會超出線段。
 * 預覽線與飛機實際追蹤的點是同一份，所以畫面與飛行軌跡一致。
 */
export function filletPath(pts: Vec2[], radius: number, step = PATH_STEP): Vec2[] {
  if (pts.length < 3) return pts.map((p) => ({ ...p }));
  // 每個轉角的切點距離 t = R*tan(turn/2)；相鄰兩角共用一段線時 t 加起來不能超過線長，超過就按比例縮小（半徑跟著變小）
  const n = pts.length;
  const seg = (i: number) => Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  const unit = (i: number) => ({ x: (pts[i + 1].x - pts[i].x) / seg(i), y: (pts[i + 1].y - pts[i].y) / seg(i) });
  const turns: number[] = new Array(n).fill(0);
  const tans: number[] = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const u1 = unit(i - 1), u2 = unit(i);
    turns[i] = Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y)));
    tans[i] = turns[i] < 0.01 ? 0 : radius * Math.tan(turns[i] / 2);
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n - 1; i++) {
      const used = (tans[i] || 0) + (tans[i + 1] || 0);
      const avail = seg(i) * 0.92;
      if (used > avail) {
        const k = avail / used;
        if (i > 0) tans[i] *= k;
        if (i + 1 < n - 1) tans[i + 1] *= k;
      }
    }
  }
  const out: Vec2[] = [{ ...pts[0] }];
  for (let i = 1; i < n - 1; i++) {
    const b = pts[i];
    if (tans[i] <= 0) { out.push({ ...b }); continue; }
    const u1 = unit(i - 1), u2 = unit(i);
    const turn = turns[i];
    const t = tans[i];
    const r = t / Math.tan(turn / 2);
    const p1 = { x: b.x - u1.x * t, y: b.y - u1.y * t };
    const sign = u1.x * u2.y - u1.y * u2.x > 0 ? 1 : -1;
    const center = { x: p1.x - u1.y * r * sign, y: p1.y + u1.x * r * sign };
    const a0 = Math.atan2(p1.y - center.y, p1.x - center.x);
    const m = Math.max(2, Math.ceil((r * turn) / step));
    for (let k = 0; k <= m; k++) {
      const ang = a0 + sign * turn * (k / m);
      out.push({ x: center.x + Math.cos(ang) * r, y: center.y + Math.sin(ang) * r });
    }
  }
  out.push({ ...pts[pts.length - 1] });
  // 直線段補點，讓整條路徑間隔均勻（飛機用前視點追蹤）
  const dense: Vec2[] = [out[0]];
  for (let i = 1; i < out.length; i++) {
    const p = out[i - 1], q = out[i];
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    const n = Math.ceil(d / step);
    for (let k = 1; k <= n; k++) dense.push({ x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n });
  }
  return dense;
}

/** 離場點出發、圓弧連接的完整進場路徑（含觸地點）。飛行與預覽共用。 */
export function buildApproachPath(runway: RunwayId): Vec2[] {
  const plan = buildApproachWaypoints(runway);
  // 在離場點前方補一個沿盤旋切線的點，路徑一開始的方向就和飛機離開盤旋時的航向一致
  const exit = HOLD_EXITS[runway];
  const lead = { x: exit.pos.x + Math.cos(exit.heading) * 40, y: exit.pos.y + Math.sin(exit.heading) * 40 };
  return filletPath([exit.pos, lead, ...plan.approach, plan.touchdown], APPROACH_ARC_RADIUS);
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function lerpAngle(current: number, target: number, factor: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}
