// 低多邊形班機模型：機身六角柱、後掠翼、尾翼、渦輪發動機或螺旋槳。
import { AIRLINES } from '../../game/map';
import { AircraftModel, AirlineCode, SpecialTag } from '../../game/types';
import { Face, V3 } from './geom';

interface Dim {
  L: number; // 機身長
  R: number; // 機身半徑
  span: number; // 翼展
  engines: boolean;
}

const DIMS: Record<AircraftModel, Dim> = {
  DH8B: { L: 50, R: 5.4, span: 58, engines: false },
  B737: { L: 62, R: 6.4, span: 58, engines: true },
  B777: { L: 76, R: 7.8, span: 74, engines: true },
};

const WHITE = '#f4f7ff';
const BELLY = '#c5d0e6';
const GLASS = '#33466f';

type LocalFace = Face; // pts 為本體座標 [前, 右, 上]

function ring(R: number, k: number, zc: number): [number, number][] {
  return Array.from({ length: 6 }, (_, j) => {
    const a = (j * Math.PI) / 3;
    return [Math.cos(a) * R * k, Math.sin(a) * R * k + zc] as [number, number];
  });
}

const modelCache = new Map<string, LocalFace[]>();

export function planeLocalFaces(model: AircraftModel, airline: AirlineCode, special: SpecialTag): LocalFace[] {
  const key = `${model}|${airline}|${special}`;
  const hit = modelCache.get(key);
  if (hit) return hit;

  const { L, R, span, engines } = DIMS[model];
  const accent = special === 'VIP' ? '#ffcf3a' : special === 'SOS' ? '#ff4d4d' : AIRLINES[airline].color;
  const stripe = special === 'SOS' ? '#ff6b6b' : accent;
  const faces: LocalFace[] = [];

  // ---- 機身：6 個站位 ----
  const st: { f: number; k: number; zc: number }[] = [
    { f: -0.5, k: 0.14, zc: 2.4 },
    { f: -0.34, k: 0.62, zc: 1.4 },
    { f: -0.1, k: 1, zc: 0 },
    { f: 0.26, k: 1, zc: 0 },
    { f: 0.42, k: 0.78, zc: -0.3 },
    { f: 0.5, k: 0.2, zc: -0.8 },
  ];
  for (let i = 0; i < st.length - 1; i++) {
    const a = ring(R, st[i].k, st[i].zc);
    const b = ring(R, st[i + 1].k, st[i + 1].zc);
    for (let j = 0; j < 6; j++) {
      const j2 = (j + 1) % 6;
      const mid = ((j + 0.5) * Math.PI) / 3;
      const n: V3 = [0, Math.cos(mid), Math.sin(mid)];
      let color = j === 1 ? WHITE : j === 0 || j === 2 ? WHITE : j === 4 ? BELLY : BELLY;
      if (i === 0) color = accent; // 尾錐
      else if (i === 1 && j !== 4) color = j === 1 ? WHITE : accent; // 後段腰帶
      else if ((j === 3 || j === 5) && i >= 2 && i <= 3) color = stripe; // 腹側色帶
      if (i === 4 && j === 1) color = GLASS; // 駕駛艙擋風玻璃
      if (i === 4 && (j === 0 || j === 2)) color = GLASS;
      faces.push({
        pts: [
          [st[i].f * L, a[j][0], a[j][1]],
          [st[i].f * L, a[j2][0], a[j2][1]],
          [st[i + 1].f * L, b[j2][0], b[j2][1]],
          [st[i + 1].f * L, b[j][0], b[j][1]],
        ],
        color,
        n: i === 4 || i === 5 ? [0.45, n[1], n[2]] : n,
      });
    }
  }
  // 機身小窗：兩排深色小方塊（左右各一排）
  for (let k = 0; k < 5; k++) {
    const f = (-0.12 + k * 0.07) * L;
    for (const side of [1, -1]) {
      const r = side * R * 0.93;
      faces.push({
        pts: [[f, r, R * 0.28], [f + 1.8, r, R * 0.28], [f + 1.8, r, R * 0.02], [f, r, R * 0.02]],
        color: GLASS,
        n: [0, side, 0],
        flat: true,
        twoSided: true,
      });
    }
  }

  // ---- 主翼（低單翼，微上反角；螺旋槳機用較直的翼）----
  const sweep = model === 'DH8B' ? 0.04 : 0.16;
  for (const s of [1, -1]) {
    const root = R * 0.85;
    const tip = span / 2;
    faces.push({
      pts: [
        [0.1 * L, s * root, -R * 0.55],
        [(0.1 - sweep * 2.2) * L, s * tip, -R * 0.1],
        [(-0.04 - sweep * 2.0) * L, s * tip, -R * 0.1],
        [-0.1 * L, s * root, -R * 0.55],
      ],
      color: '#e9eef8',
      n: [0, 0, 1],
      twoSided: true,
    });
    // 翼尖彩色小片
    const tf = 0.82;
    const fx = (0.1 - sweep * 2.2 * tf) * L;
    faces.push({
      pts: [
        [(0.1 - sweep * 2.2) * L, s * tip, -R * 0.1],
        [fx, s * (root + (tip - root) * tf), -R * (0.55 - 0.45 * tf)],
        [(-0.04 - sweep * 2.0 * tf) * L, s * (root + (tip - root) * tf), -R * (0.55 - 0.45 * tf)],
        [(-0.04 - sweep * 2.0) * L, s * tip, -R * 0.1],
      ],
      color: accent,
      n: [0, 0, 1],
      twoSided: true,
    });
    // 水平尾翼
    faces.push({
      pts: [
        [-0.34 * L, s * R * 0.5, R * 0.5],
        [-0.45 * L, s * R * 3.0, R * 0.6],
        [-0.5 * L, s * R * 3.0, R * 0.6],
        [-0.49 * L, s * R * 0.4, R * 0.7],
      ],
      color: '#e1e8f5',
      n: [0, 0, 1],
      twoSided: true,
    });
  }
  // 垂直尾翼
  faces.push({
    pts: [
      [-0.26 * L, 0, R * 0.7],
      [-0.5 * L, 0, R * 0.9],
      [-0.51 * L, 0, R * 3.7],
      [-0.4 * L, 0, R * 3.4],
    ],
    color: accent,
    n: [0, 1, 0],
    twoSided: true,
  });

  // ---- 動力 ----
  if (engines) {
    const ex = 0.06 * L;
    const ey = span * (model === 'B777' ? 0.2 : 0.24);
    const ez = -R * 1.05;
    const er = R * 0.42;
    for (const s of [1, -1]) {
      const rA = ring(er, 1, ez);
      for (let j = 0; j < 6; j++) {
        const j2 = (j + 1) % 6;
        const mid = ((j + 0.5) * Math.PI) / 3;
        faces.push({
          pts: [
            [ex + L * 0.09, s * ey + rA[j][0], rA[j][1]],
            [ex + L * 0.09, s * ey + rA[j2][0], rA[j2][1]],
            [ex - L * 0.07, s * ey + rA[j2][0], rA[j2][1]],
            [ex - L * 0.07, s * ey + rA[j][0], rA[j][1]],
          ],
          color: '#d3dae8',
          n: [0, Math.cos(mid), Math.sin(mid)],
        });
      }
      // 進氣口
      faces.push({
        pts: rA.map(([r, u]) => [ex + L * 0.09, s * ey + r, u] as V3),
        color: '#3a4560',
        n: [1, 0, 0],
      });
    }
  }
  modelCache.set(key, faces);
  return faces;
}

export function planeBodyRadius(model: AircraftModel): number {
  return DIMS[model].R;
}
export function planeLength(model: AircraftModel): number {
  return DIMS[model].L;
}
export function planeSpan(model: AircraftModel): number {
  return DIMS[model].span;
}
export function hasProps(model: AircraftModel): boolean {
  return !DIMS[model].engines;
}

export type Xform = (p: V3, translate?: boolean) => V3;

/** 本體座標 → 世界座標：縮放、滾轉、俯仰、偏航，再平移。 */
export function makeXform(x: number, y: number, z: number, heading: number, bank: number, pitch: number, scale: number): Xform {
  const ch = Math.cos(heading);
  const sh = Math.sin(heading);
  const cb = Math.cos(bank);
  const sb = Math.sin(bank);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return (p, translate = true) => {
    const k = translate ? scale : 1;
    const f = p[0] * k;
    const r = p[1] * k;
    const u = p[2] * k;
    const r2 = r * cb - u * sb;
    const u2 = r * sb + u * cb;
    const f3 = f * cp - u2 * sp;
    const u3 = f * sp + u2 * cp;
    const wx = f3 * ch - r2 * sh;
    const wy = f3 * sh + r2 * ch;
    return translate ? [x + wx, y + wy, z + u3] : [wx, wy, u3];
  };
}

export function placeFaces(local: LocalFace[], xf: Xform): Face[] {
  return local.map((fc) => ({ ...fc, pts: fc.pts.map((p) => xf(p, true)), n: xf(fc.n, false) }));
}
