// 低多邊形場景：靜態底圖（海、島、鋪面）與可排序的立體物件（樹、塔台、航廈）。
import { GROUND_NODES, islandToWorld, RUNWAY_HEADING_09 } from '../../game/map';
import { Vec2 } from '../../game/types';
import { Face, prism, pyramid, regularPoly, rotate } from './geom';
import { GROUND_Z, groundMatrix, project, depthOf } from './iso';

export const PAL = {
  seaDeep: [0x2c, 0x7a, 0xab],
  seaShallow: [0x55, 0xb3, 0xc7],
  sand: '#ecd9a6',
  rock: '#9a8068',
  grass: ['#79b85a', '#6dab51', '#86c164', '#74b258', '#80bb5f'],
  asphalt: '#4b5164',
  lane: '#697087',
  apron: '#adb3c2',
  wall: '#f2eadb',
  roof: '#e0654f',
  glass: '#5fa8c9',
};

function hash(i: number, j: number): number {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function mulberry(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 島的輪廓（島座標 u,v；略大於 0..1 的機場範圍，帶些不規則）。 */
const ISLAND_UV: [number, number][] = [
  [-0.07, 0.06], [0.1, -0.08], [0.36, -0.05], [0.62, -0.1], [0.9, -0.06], [1.07, 0.07], [1.09, 0.34], [1.06, 0.62],
  [1.1, 0.88], [0.92, 1.08], [0.6, 1.12], [0.3, 1.08], [0.03, 1.12], [-0.09, 0.9], [-0.05, 0.6], [-0.1, 0.32],
];
const uvToWorld = (p: [number, number], k = 1): Vec2 => islandToWorld(0.5 + (p[0] - 0.5) * k, 0.5 + (p[1] - 0.5) * k);
export const ISLAND_WORLD = ISLAND_UV.map((p) => uvToWorld(p));

function inPoly(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
const SHALLOW_WORLD = ISLAND_UV.map((p) => uvToWorld(p, 1.2));

function tri(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2, c: Vec2, fill: string): void {
  ctx.fillStyle = fill;
  ctx.strokeStyle = fill; // 同色描邊蓋住相鄰三角形之間的縫
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** 靜態底圖：海面三角網、島嶼岩壁與沙灘、草地、鋪面與標線。ctx 為 1200×800 舞台座標。 */
export function drawStaticLayer(ctx: CanvasRenderingContext2D): void {
  // ---- 海：沿世界格線切成菱形，每格兩個三角形 ----
  ctx.fillStyle = '#2a76a6';
  ctx.fillRect(0, 0, 1200, 800);
  const STEP = 64;
  for (let gx = -640; gx < 1840; gx += STEP) {
    for (let gy = -640; gy < 1440; gy += STEP) {
      const p00 = project(gx, gy);
      const p11 = project(gx + STEP, gy + STEP);
      if (p00.x > 1260 || p11.x < -140 || p11.y < -60 || p00.y > 860) {
        // 粗略剔除畫面外（菱形範圍很大，再用四角確認）
        const p10 = project(gx + STEP, gy);
        const p01 = project(gx, gy + STEP);
        if (Math.min(p00.x, p10.x, p01.x, p11.x) > 1220 || Math.max(p00.x, p10.x, p01.x, p11.x) < -20) continue;
        if (Math.min(p00.y, p10.y, p01.y, p11.y) > 840 || Math.max(p00.y, p10.y, p01.y, p11.y) < -20) continue;
      }
      const c = { x: gx + STEP / 2, y: gy + STEP / 2 };
      const shallow = inPoly(c, SHALLOW_WORLD);
      const base = shallow ? PAL.seaShallow : PAL.seaDeep;
      const pts = [project(gx, gy), project(gx + STEP, gy), project(gx + STEP, gy + STEP), project(gx, gy + STEP)];
      const i = Math.round(gx / STEP);
      const j = Math.round(gy / STEP);
      const col = (k: number) => `rgb(${(base[0] * k) | 0},${(base[1] * k) | 0},${(base[2] * k) | 0})`;
      const flip = hash(i, j) > 0.5;
      const k1 = 0.9 + hash(i, j + 7) * 0.2;
      const k2 = 0.9 + hash(i + 3, j) * 0.2;
      if (flip) {
        tri(ctx, pts[0], pts[1], pts[2], col(k1));
        tri(ctx, pts[0], pts[2], pts[3], col(k2));
      } else {
        tri(ctx, pts[1], pts[2], pts[3], col(k1));
        tri(ctx, pts[1], pts[3], pts[0], col(k2));
      }
    }
  }

  // ---- 島：岩壁（從海面到地面）＋沙灘頂面 ----
  const rockFaces = prism(ISLAND_WORLD, -4, GROUND_Z, PAL.rock, PAL.sand);
  // 側面從低到高著色成岩層：先畫側面，再畫頂面
  const sides = rockFaces.slice(0, -1);
  const top = rockFaces[rockFaces.length - 1];
  const cx = ISLAND_WORLD.reduce((s, p) => s + p.x, 0) / ISLAND_WORLD.length;
  const cy = ISLAND_WORLD.reduce((s, p) => s + p.y, 0) / ISLAND_WORLD.length;
  void cx;
  void cy;
  // 背側（看不到）的面不畫；前側面照光
  const drawSideFaces = (faces: Face[]) => {
    const sorted = faces
      .map((f) => ({ f, d: depthOf(f.pts[0][0], f.pts[0][1]) }))
      .sort((a, b) => a.d - b.d);
    for (const { f } of sorted) {
      if (f.n[0] * 0.845 + f.n[1] * 0.534 <= 0) continue; // 背面
      const pts = f.pts.map((p) => project(p[0], p[1], p[2]));
      const l = Math.hypot(f.n[0], f.n[1]) || 1;
      const d = (f.n[0] / l) * -0.3 + (f.n[1] / l) * 0.2;
      const k = 0.8 + d * 0.5;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = `rgb(${(0x9a * k) | 0},${(0x80 * k) | 0},${(0x68 * k) | 0})`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(40,30,30,0.3)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      // 水線泡沫
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.stroke();
    }
  };
  // 水下延伸的泡沫圈（比島大一圈的淡色多邊形，貼在海面）
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ISLAND_UV.map((p) => uvToWorld(p, 1.035)).forEach((w, i) => {
    const q = project(w.x, w.y, 0.2);
    if (i) ctx.lineTo(q.x, q.y);
    else ctx.moveTo(q.x, q.y);
  });
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  drawSideFaces(sides);
  ctx.beginPath();
  top.pts.forEach((p, i) => {
    const q = project(p[0], p[1], p[2]);
    if (i) ctx.lineTo(q.x, q.y);
    else ctx.moveTo(q.x, q.y);
  });
  ctx.closePath();
  ctx.fillStyle = PAL.sand;
  ctx.fill();

  // ---- 草地：從中心扇形切成三角面，每面一個綠色 ----
  const grassPts = ISLAND_UV.map((p, i) => {
    const k = 0.9 + hash(i, 5) * 0.03;
    return project(...(Object.values(uvToWorld(p, k)) as [number, number]), GROUND_Z);
  });
  const gc = project(...(Object.values(islandToWorld(0.5, 0.5)) as [number, number]), GROUND_Z);
  for (let i = 0; i < grassPts.length; i++) {
    const a = grassPts[i];
    const b = grassPts[(i + 1) % grassPts.length];
    // 每個扇形再分成內外兩圈，增加多邊形碎面感
    const m1 = { x: gc.x + (a.x - gc.x) * 0.55, y: gc.y + (a.y - gc.y) * 0.55 };
    const m2 = { x: gc.x + (b.x - gc.x) * 0.55, y: gc.y + (b.y - gc.y) * 0.55 };
    tri(ctx, gc, m1, m2, PAL.grass[(i * 3 + 1) % 5]);
    tri(ctx, m1, a, b, PAL.grass[(i * 2) % 5]);
    tri(ctx, m1, b, m2, PAL.grass[(i * 2 + 3) % 5]);
  }

  // ---- 鋪面（在地面高度的平面上以世界座標直接畫）----
  ctx.save();
  ctx.transform(...groundMatrix(GROUND_Z));
  const poly = (pts: Vec2[], fill: string, stroke?: string) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  };
  const rect = (u0: number, v0: number, u1: number, v1: number) => [islandToWorld(u0, v0), islandToWorld(u1, v0), islandToWorld(u1, v1), islandToWorld(u0, v1)];

  // 機坪
  poly(rect(0.135, 0.56, 0.865, 0.835), PAL.apron, '#868da0');

  // 滑行道：沿節點之間的連線畫粗線
  const drawn = new Set<string>();
  const edge = (a: string, b: string, w: number, color: string) => {
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (drawn.has(k)) return;
    drawn.add(k);
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(GROUND_NODES[a].pos.x, GROUND_NODES[a].pos.y);
    ctx.lineTo(GROUND_NODES[b].pos.x, GROUND_NODES[b].pos.y);
    ctx.stroke();
  };
  const isRwy = (id: string) => GROUND_NODES[id].kind === 'runway';
  const isCross = (id: string) => /^(X\d|B_X\d)$/.test(id);
  const A_LANE = new Set(['C1', 'TX_G1', 'C2', 'TX_G2', 'TX_G3', 'C3', 'TX_G4', 'C4']);
  const B_LANE = new Set(['B_W', 'B_G1', 'B_G2', 'B_G3', 'B_G4', 'B_E']);
  const widthOf = (a: string, b: string, pass: number) => {
    if (GROUND_NODES[a].kind === 'gate' || GROUND_NODES[b].kind === 'gate') return pass === 0 ? 15 : 11;
    if (isCross(a) || isCross(b)) return pass === 0 ? 12 : 8;
    return pass === 0 ? 19 : 15;
  };
  for (const pass of [0, 1]) {
    drawn.clear();
    for (const n of Object.values(GROUND_NODES)) {
      for (const m of n.neighbors) {
        if (isRwy(n.id) && isRwy(m)) continue;
        const gate = n.kind === 'gate' || GROUND_NODES[m].kind === 'gate';
        const color = gate ? (pass === 0 ? '#7b8296' : '#9aa1b3') : isCross(n.id) || isCross(m) ? (pass === 0 ? '#4a5064' : '#757c92') : pass === 0 ? '#3d4356' : PAL.lane;
        edge(n.id, m, widthOf(n.id, m, pass), color);
      }
    }
  }
  // 中線只畫在主滑行道（A、B）與出口連接道；交叉道與機門引導線不畫黃虛線
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'butt';
  drawn.clear();
  for (const n of Object.values(GROUND_NODES)) {
    for (const m of n.neighbors) {
      if (isRwy(n.id) && isRwy(m)) continue;
      const k = n.id < m ? `${n.id}|${m}` : `${m}|${n.id}`;
      if (drawn.has(k)) continue;
      drawn.add(k);
      const main = (A_LANE.has(n.id) && A_LANE.has(m)) || (B_LANE.has(n.id) && B_LANE.has(m)) || n.kind === 'connector' || GROUND_NODES[m].kind === 'connector' || n.kind === 'hold' || GROUND_NODES[m].kind === 'hold';
      const gate = n.kind === 'gate' || GROUND_NODES[m].kind === 'gate';
      if (!main && !gate) continue;
      ctx.strokeStyle = gate ? 'rgba(255,255,255,0.8)' : '#f4cf4a';
      ctx.setLineDash(gate ? [3, 4] : [6, 5]);
      ctx.beginPath();
      ctx.moveTo(n.pos.x, n.pos.y);
      ctx.lineTo(GROUND_NODES[m].pos.x, GROUND_NODES[m].pos.y);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  // 跑道
  const rwy = rect(0.065, 0.215, 0.935, 0.325);
  poly([rwy[0], rwy[1], rwy[2], rwy[3]].map((p) => p), '#2f3445');
  poly(rect(0.07, 0.222, 0.93, 0.318), PAL.asphalt);
  // 中線
  ctx.strokeStyle = '#f5f5f5';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([14, 11]);
  const c0 = islandToWorld(0.16, 0.27);
  const c1 = islandToWorld(0.84, 0.27);
  ctx.beginPath();
  ctx.moveTo(c0.x, c0.y);
  ctx.lineTo(c1.x, c1.y);
  ctx.stroke();
  ctx.setLineDash([]);
  // 兩端起降線（斑馬條紋）
  ctx.fillStyle = '#f5f5f5';
  for (const [uA, uB] of [[0.082, 0.098], [0.902, 0.918]] as const) {
    for (let k = 0; k < 6; k++) {
      const v0 = 0.232 + k * 0.0145;
      poly(rect(uA, v0, uB, v0 + 0.008), '#f5f5f5');
    }
  }
  // 跑道編號（貼在跑道面上）
  ctx.font = 'bold 15px "Fredoka", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f5f5f5';
  for (const [u, label, flip] of [[0.135, '09', 0], [0.865, '27', 1]] as const) {
    const p = islandToWorld(u, 0.27);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(RUNWAY_HEADING_09);
    void flip;
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 立體物件
// ---------------------------------------------------------------------------

export interface SceneryObj {
  faces: Face[];
  depth: number;
}

function pine(x: number, y: number, s: number, rnd: () => number): Face[] {
  const tone = ['#3f8f52', '#4a9d5a', '#388248'][Math.floor(rnd() * 3)];
  const faces: Face[] = [];
  faces.push(...prism(regularPoly(x, y, 1.6 * s, 5), GROUND_Z, GROUND_Z + 5 * s, '#7a5232'));
  const rot = rnd() * 3;
  for (let i = 0; i < 3; i++) {
    const r = (9.5 - i * 2.4) * s;
    const z0 = GROUND_Z + (4 + i * 6.2) * s;
    faces.push(...pyramid(regularPoly(x, y, r, 6, rot + i * 0.3), z0, [x, y, z0 + 11 * s], tone));
  }
  return faces;
}

function bush(x: number, y: number, s: number, color: string): Face[] {
  const ring = regularPoly(x, y, 5 * s, 6);
  return [...pyramid(ring, GROUND_Z, [x, y, GROUND_Z + 6 * s], color)];
}

function palm(x: number, y: number, s: number, rnd: () => number): Face[] {
  const faces: Face[] = [];
  const lean = rnd() * Math.PI * 2;
  const lx = Math.cos(lean) * 3.5 * s;
  const ly = Math.sin(lean) * 3.5 * s;
  let px = x;
  let py = y;
  let pz = GROUND_Z;
  for (let i = 0; i < 4; i++) {
    const nx = px + lx * 0.5;
    const ny = py + ly * 0.5;
    const nz = pz + 4.6 * s;
    faces.push(...prism(regularPoly((px + nx) / 2, (py + ny) / 2, (1.5 - i * 0.12) * s, 5), pz, nz, '#a47a4c'));
    px = nx;
    py = ny;
    pz = nz;
  }
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + rnd() * 0.3;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const len = 10 * s;
    const w = 3.3 * s;
    faces.push({
      pts: [
        [px, py, pz],
        [px + dx * len * 0.55 - dy * w, py + dy * len * 0.55 + dx * w, pz + 2.4 * s],
        [px + dx * len, py + dy * len, pz - 2.6 * s],
        [px + dx * len * 0.55 + dy * w, py + dy * len * 0.55 - dx * w, pz + 2.4 * s],
      ],
      color: k % 2 ? '#4fae5d' : '#3f9a50',
      n: [0, 0, 1],
      twoSided: true,
    });
  }
  return faces;
}

function isPaved(u: number, v: number): boolean {
  if (v > 0.14 && v < 0.4) return true; // 跑道與連接道＋邊距
  if (u > 0.06 && u < 0.94 && v > 0.3 && v < 1.0) return true; // 滑行道、機坪、航廈整塊＋邊距
  if (u > 0.62 && u < 0.92 && v < 0.24) return true; // 塔台
  if (u > 0.8 && u < 1.0 && v > 0.36 && v < 0.7) return true; // 副塔
  return false;
}

let cached: SceneryObj[] | null = null;

/** 塔台位置（給閃燈與風向袋用）。 */
export const TOWER_POS = islandToWorld(0.77, 0.1);
export const TOWER_TOP_Z = GROUND_Z + 64;
export const SOCK_POS = islandToWorld(0.935, 0.12);

export function getScenery(): SceneryObj[] {
  if (cached) return cached;
  const objs: SceneryObj[] = [];
  const add = (faces: Face[], at: Vec2) => objs.push({ faces, depth: depthOf(at.x, at.y) });

  // 樹木與灌木：固定亂數，避開鋪面
  const rnd = mulberry(20261217);
  let n = 0;
  let guard = 0;
  while (n < 34 && guard++ < 3000) {
    const u = -0.04 + rnd() * 1.08;
    const v = -0.04 + rnd() * 1.08;
    if (isPaved(u, v)) continue;
    const p = islandToWorld(u, v);
    const edge = u < 0.04 || u > 0.96 || v < 0.03 || v > 0.97;
    const kind = rnd();
    if (edge && kind < 0.6) add(palm(p.x, p.y, 0.9 + rnd() * 0.4, rnd), p);
    else if (kind < 0.62) add(pine(p.x, p.y, 0.8 + rnd() * 0.5, rnd), p);
    else if (kind < 0.8) add(bush(p.x, p.y, 0.8 + rnd() * 0.6, ['#58a65a', '#4b9650'][n % 2]), p);
    else add(pine(p.x, p.y, 0.9 + rnd() * 0.4, rnd), p);
    n++;
  }

  // 航廈：低矮長條建築，紅屋頂、玻璃帶；刻意壓低，不擋住停機門的班機
  const t0 = islandToWorld(0.16, 0.835);
  const t1 = islandToWorld(0.84, 0.835);
  const wide = (u0: number, u1: number, v0: number, v1: number, h: number, wall: string, roof: string) => {
    const foot = [islandToWorld(u0, v0), islandToWorld(u1, v0), islandToWorld(u1, v1), islandToWorld(u0, v1)];
    return prism(foot, GROUND_Z, GROUND_Z + h, wall, roof);
  };
  const terminal: Face[] = [
    ...wide(0.15, 0.85, 0.855, 0.94, 13, PAL.wall, PAL.roof),
    ...wide(0.17, 0.83, 0.84, 0.86, 9, PAL.glass, '#8fc6dc'),
    ...wide(0.45, 0.55, 0.915, 0.97, 19, '#f6efe2', '#f2b84b'),
  ];
  objs.push({ faces: terminal, depth: -1e9 }); // 航廈永遠先畫，不遮住機門前的班機（刻意的可讀性取捨）
  void t0;
  void t1;

  // 登機橋
  for (const u of [0.2, 0.4, 0.6, 0.8]) {
    const bridge = [islandToWorld(u + 0.036, 0.77), islandToWorld(u + 0.05, 0.77), islandToWorld(u + 0.05, 0.855), islandToWorld(u + 0.036, 0.855)];
    objs.push({ faces: prism(bridge, GROUND_Z + 2, GROUND_Z + 8, '#dfe5ee', '#c7ced9'), depth: -1e9 + 1 });
  }

  // 塔台：六角柱身、八角指揮艙、錐形屋頂、天線
  {
    const { x, y } = TOWER_POS;
    const faces: Face[] = [];
    faces.push(...prism(regularPoly(x, y, 10, 6, 0.3), GROUND_Z, GROUND_Z + 3, '#8d93a3'));
    faces.push(...prism(regularPoly(x, y, 6.2, 6, 0.3), GROUND_Z + 3, GROUND_Z + 46, '#f4efe6', '#e7e1d6'));
    faces.push(...prism(regularPoly(x, y, 13.5, 8, 0.2), GROUND_Z + 46, GROUND_Z + 55, PAL.glass, '#d8eef6'));
    faces.push(...pyramid(regularPoly(x, y, 15.5, 8, 0.2), GROUND_Z + 55, [x, y, GROUND_Z + 64], PAL.roof));
    faces.push(...prism(regularPoly(x, y, 0.7, 4), GROUND_Z + 63, GROUND_Z + 74, '#5a5f70'));
    add(faces, TOWER_POS);
  }
  // 副塔（東側小塔，在 isPaved 內預留）
  {
    const p = islandToWorld(0.9, 0.52);
    const f: Face[] = [
      ...prism(regularPoly(p.x, p.y, 4.5, 5), GROUND_Z, GROUND_Z + 26, '#f4efe6'),
      ...pyramid(regularPoly(p.x, p.y, 8, 5), GROUND_Z + 26, [p.x, p.y, GROUND_Z + 34], '#d9604c'),
    ];
    add(f, p);
  }
  cached = objs;
  return objs;
}

/** 樹木等物件的世界座標中心旋轉用（預留）。 */
export { rotate };
