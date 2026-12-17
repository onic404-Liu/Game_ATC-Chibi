// 極簡低多邊形幾何：面（多邊形）＋平面著色＋畫家演算法。
import { LIGHT_DIR, VIEW_DIR, project } from './iso';

export type V3 = [number, number, number];

export interface Face {
  pts: V3[];
  /** 基底顏色 #rrggbb。 */
  color: string;
  /** 外向法線（不必單位化）。 */
  n: V3;
  /** 不要剔除背面（薄片：機翼、尾翼）。 */
  twoSided?: boolean;
  /** 自發光（不套光照）。 */
  flat?: boolean;
  alpha?: number;
}

const rgbCache = new Map<string, [number, number, number]>();
function rgb(hex: string): [number, number, number] {
  let v = rgbCache.get(hex);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    rgbCache.set(hex, v);
  }
  return v;
}

const shadeCache = new Map<string, string>();
/** 把顏色乘上亮度 k（>1 提亮往白、<1 壓暗並稍微偏冷）。 */
export function shade(hex: string, k: number): string {
  const key = `${hex}|${k.toFixed(2)}`;
  let out = shadeCache.get(key);
  if (out) return out;
  const [r, g, b] = rgb(hex);
  let rr: number, gg: number, bb: number;
  if (k >= 1) {
    const t = Math.min(1, k - 1);
    rr = r + (255 - r) * t;
    gg = g + (255 - g) * t;
    bb = b + (255 - b) * t;
  } else {
    // 陰影偏藍紫，讓低多邊形面與面之間更有色相變化
    rr = r * k * 0.97;
    gg = g * k * 0.98;
    bb = b * Math.min(1, k * 1.08 + 0.04);
  }
  out = `rgb(${rr | 0},${gg | 0},${bb | 0})`;
  shadeCache.set(key, out);
  return out;
}

export function lighting(n: V3): number {
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  const d = (n[0] * LIGHT_DIR[0] + n[1] * LIGHT_DIR[1] + n[2] * LIGHT_DIR[2]) / len;
  return 0.78 + 0.34 * d; // -1..1 → 0.44..1.12
}

function isFront(n: V3): boolean {
  return n[0] * VIEW_DIR[0] + n[1] * VIEW_DIR[1] + n[2] * VIEW_DIR[2] > 0.001;
}

export function faceDepth(f: Face): number {
  let s = 0;
  for (const p of f.pts) s += p[0] * 0 + project(p[0], p[1], p[2]).y;
  return s / f.pts.length;
}

/** 依畫面縱深由遠到近畫出一組面。 */
export function drawFaces(ctx: CanvasRenderingContext2D, faces: Face[], edge = 'rgba(20,24,48,0.35)'): void {
  const vis = faces.filter((f) => f.twoSided || isFront(f.n));
  const keyed = vis.map((f) => ({ f, d: faceDepth(f) }));
  keyed.sort((a, b) => a.d - b.d);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.7;
  for (const { f } of keyed) {
    let n = f.n;
    // 兩面都可見的薄片：法線朝向觀察者那一側，才能正確著色
    if (f.twoSided && !isFront(n)) n = [-n[0], -n[1], -n[2]];
    ctx.beginPath();
    f.pts.forEach((p, i) => {
      const q = project(p[0], p[1], p[2]);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.closePath();
    ctx.fillStyle = f.flat ? f.color : shade(f.color, lighting(n));
    if (f.alpha !== undefined) ctx.globalAlpha = f.alpha;
    ctx.fill();
    if (f.alpha === undefined) {
      ctx.strokeStyle = edge;
      ctx.stroke();
    } else ctx.globalAlpha = 1;
  }
}

/** 底面多邊形（世界座標）往上擠出成柱體；頂面在 z1。回傳側面＋頂面。 */
export function prism(foot: { x: number; y: number }[], z0: number, z1: number, sideColor: string, topColor = sideColor): Face[] {
  const cx = foot.reduce((s, p) => s + p.x, 0) / foot.length;
  const cy = foot.reduce((s, p) => s + p.y, 0) / foot.length;
  const faces: Face[] = [];
  for (let i = 0; i < foot.length; i++) {
    const a = foot[i];
    const b = foot[(i + 1) % foot.length];
    let nx = b.y - a.y;
    let ny = -(b.x - a.x);
    const mx = (a.x + b.x) / 2 - cx;
    const my = (a.y + b.y) / 2 - cy;
    if (nx * mx + ny * my < 0) {
      nx = -nx;
      ny = -ny;
    }
    faces.push({ pts: [[a.x, a.y, z0], [b.x, b.y, z0], [b.x, b.y, z1], [a.x, a.y, z1]], color: sideColor, n: [nx, ny, 0] });
  }
  faces.push({ pts: foot.map((p) => [p.x, p.y, z1] as V3), color: topColor, n: [0, 0, 1] });
  return faces;
}

/** 底面往一個頂點收的錐體（樹、屋頂）。 */
export function pyramid(foot: { x: number; y: number }[], z0: number, apex: V3, color: string): Face[] {
  const cx = foot.reduce((s, p) => s + p.x, 0) / foot.length;
  const cy = foot.reduce((s, p) => s + p.y, 0) / foot.length;
  const faces: Face[] = [];
  for (let i = 0; i < foot.length; i++) {
    const a = foot[i];
    const b = foot[(i + 1) % foot.length];
    let nx = b.y - a.y;
    let ny = -(b.x - a.x);
    const mx = (a.x + b.x) / 2 - cx;
    const my = (a.y + b.y) / 2 - cy;
    if (nx * mx + ny * my < 0) {
      nx = -nx;
      ny = -ny;
    }
    const h = apex[2] - z0;
    const len = Math.hypot(nx, ny) || 1;
    // 斜面法線：水平外向 + 一些向上
    const slope = Math.hypot(a.x - b.x, a.y - b.y) / (h || 1);
    faces.push({ pts: [[a.x, a.y, z0], [b.x, b.y, z0], apex], color, n: [nx / len, ny / len, 0.55 + 0.3 / (slope + 0.3)] });
  }
  return faces;
}

export function regularPoly(cx: number, cy: number, r: number, sides: number, rot = 0): { x: number; y: number }[] {
  return Array.from({ length: sides }, (_, i) => {
    const a = rot + (i / sides) * Math.PI * 2;
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  });
}

export function rotate(points: { x: number; y: number }[], cx: number, cy: number, ang: number): { x: number; y: number }[] {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return points.map((p) => ({ x: cx + (p.x - cx) * c - (p.y - cy) * s, y: cy + (p.x - cx) * s + (p.y - cy) * c }));
}
