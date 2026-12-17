// 等距投影：把遊戲的平面世界座標 (x, y) 轉成 2:1 等距畫面。
// 世界先旋轉，讓跑道正好落在等距軸線上，再把縱向壓成一半；高度 z 直接往畫面上方推。
import { RUNWAY_HEADING_09, WORLD_HEIGHT, WORLD_WIDTH } from '../../game/map';
import { Vec2 } from '../../game/types';

export const PHI = Math.PI / 4 - RUNWAY_HEADING_09;
const C = Math.cos(PHI);
const S = Math.sin(PHI);
const SQUASH = 0.5;

const corners = [
  [0, 0],
  [WORLD_WIDTH, 0],
  [WORLD_WIDTH, WORLD_HEIGHT],
  [0, WORLD_HEIGHT],
].map(([x, y]) => ({ a: x * C - y * S, b: (x * S + y * C) * SQUASH }));
const minA = Math.min(...corners.map((c) => c.a));
const maxA = Math.max(...corners.map((c) => c.a));
const minB = Math.min(...corners.map((c) => c.b));
const maxB = Math.max(...corners.map((c) => c.b));

/** 放大倍率：世界矩形的四角會超出畫面，班機因此是從畫面外飛進來。 */
export const SCALE = 1.12 * Math.min((WORLD_WIDTH - 24) / (maxA - minA), (WORLD_HEIGHT - 150) / (maxB - minB));
// 畫面中心對準「島＋盤旋區」的重心
const FOCUS = { x: 575, y: 380 };
const OFF_X = 640 - (FOCUS.x * C - FOCUS.y * S) * SCALE;
const OFF_Y = 445 - (FOCUS.x * S + FOCUS.y * C) * SCALE * SQUASH;

/** 地面（機場鋪面）的高度；飛機落地時輪子貼在這個高度。 */
export const GROUND_Z = 9;
/** 班機高度 1.0 對應的畫面抬升（世界單位）。 */
export const ALT_LIFT = 46;

export function project(x: number, y: number, z = 0): Vec2 {
  return { x: OFF_X + (x * C - y * S) * SCALE, y: OFF_Y + (x * S + y * C) * SCALE * SQUASH - z * SCALE };
}

export function unproject(sx: number, sy: number, z = 0): Vec2 {
  const a = (sx - OFF_X) / SCALE;
  const b = (sy - OFF_Y + z * SCALE) / (SCALE * SQUASH);
  return { x: a * C + b * S, y: -a * S + b * C };
}

/** 畫布 transform 參數：把平面世界座標直接畫在高度 z 的水平面上。 */
export function groundMatrix(z: number): [number, number, number, number, number, number] {
  return [C * SCALE, S * SCALE * SQUASH, -S * SCALE, C * SCALE * SQUASH, OFF_X, OFF_Y - z * SCALE];
}

/** 越大越靠近觀察者（畫面下方），給排序用。 */
export function depthOf(x: number, y: number): number {
  return x * S + y * C;
}

/** 觀察者方向（世界座標，單位化），用來剔除背面。 */
export const VIEW_DIR: [number, number, number] = (() => {
  const v: [number, number, number] = [S, C, 1.15];
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
})();

/** 光源方向（畫面左上方來光）。 */
export const LIGHT_DIR: [number, number, number] = (() => {
  const a = -0.55;
  const b = -0.35;
  const v: [number, number, number] = [a * C + b * S, -a * S + b * C, 0.8];
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
})();
