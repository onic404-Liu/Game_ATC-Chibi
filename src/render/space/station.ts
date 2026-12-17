// 太空港本體：港體外殼、發射／回收甲板（跑道）、甲板通道（滑行道）、機庫、艦橋、雷達與砲塔。
// 全部畫在原版島嶼的 (u,v) 平面上，位置與 GROUND_NODES 完全對齊。
import { AIRLINES } from '../../game/map';
import { GameState, GateId, Vec2 } from '../../game/types';
import { extrudeSides, P, planeHex, polyPath, rectPts } from './plane';

const GATE_UV: Record<GateId, { u: number; v: number }> = {
  G1: { u: 0.2, v: 0.72 },
  G2: { u: 0.4, v: 0.72 },
  G3: { u: 0.6, v: 0.72 },
  G4: { u: 0.8, v: 0.72 },
};
const SHAPE: Record<GateId, string> = { G1: '●', G2: '▲', G3: '■', G4: '◆' };

const HULL_PTS = [
  [-0.03, 0.05], [0.03, -0.04], [0.97, -0.04], [1.04, 0.05],
  [1.04, 0.95], [0.97, 1.04], [0.03, 1.04], [-0.03, 0.95],
].map(([u, v]) => P(u, v));

function fillPoly(ctx: CanvasRenderingContext2D, pts: Vec2[], fill: string | CanvasGradient, stroke?: string, lw = 1.4): void {
  polyPath(ctx, pts);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function seg(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2): void {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** 立方體：頂面抬高 h，畫看得到的兩個側面（朝下、朝左）。 */
function box(ctx: CanvasRenderingContext2D, u0: number, v0: number, u1: number, v1: number, h: number, top: string, front: string, left: string): void {
  const base = rectPts(u0, v0, u1, v1);
  const up = base.map((p) => ({ x: p.x, y: p.y - h }));
  // 朝下的面（v1 邊）：base[3]→base[2]
  fillPoly(ctx, [base[3], base[2], up[2], up[3]], front, '#0c1124', 1);
  // 朝左的面（u0 邊）：base[0]→base[3]
  fillPoly(ctx, [base[0], base[3], up[3], up[0]], left, '#0c1124', 1);
  fillPoly(ctx, up, top, '#0c1124', 1.2);
}

/** 靜態底層（港體、甲板、通道）：每格畫都便宜，但只有燈會閃，所以分成 base 與 lights。 */
export function drawStationBase(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  // ---- 港體外殼 ----
  extrudeSides(ctx, HULL_PTS, 30, '#0d1328');
  extrudeSides(ctx, HULL_PTS.map((p) => ({ x: p.x, y: p.y - 0 })), 16, '#1a2347');
  const hullGrad = ctx.createLinearGradient(140, 230, 1000, 660);
  hullGrad.addColorStop(0, '#3a4672');
  hullGrad.addColorStop(1, '#232c52');
  fillPoly(ctx, HULL_PTS, hullGrad, '#5c6fae', 2.4);
  // 內縮一圈亮邊
  fillPoly(ctx, [P(-0.005, 0.06), P(0.04, -0.015), P(0.96, -0.015), P(1.015, 0.06), P(1.015, 0.94), P(0.96, 1.015), P(0.04, 1.015), P(-0.005, 0.94)], 'rgba(0,0,0,0)', 'rgba(150,175,255,0.35)', 1.2);

  // 裝甲板縫
  ctx.strokeStyle = 'rgba(10,16,40,0.45)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 10; i++) {
    seg(ctx, P(i / 10, -0.02), P(i / 10, 1.02));
    seg(ctx, P(-0.01, i / 10), P(1.02, i / 10));
  }

  // ---- 發射／回收甲板（跑道）----
  const deck = rectPts(0.035, 0.205, 0.965, 0.335);
  fillPoly(ctx, deck, '#10173a', '#6fb8ff', 2.2);
  const deckIn = rectPts(0.05, 0.225, 0.95, 0.315);
  fillPoly(ctx, deckIn, 'rgba(20,32,80,0.9)');
  // 兩端的甲板標記：粗斜線
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const du = 0.06 + i * 0.012;
    seg(ctx, P(du, 0.235), P(du, 0.305));
    const du2 = 0.94 - i * 0.012;
    seg(ctx, P(du2, 0.235), P(du2, 0.305));
  }
  // 中線
  ctx.setLineDash([14, 12]);
  ctx.strokeStyle = 'rgba(255,214,102,0.8)';
  ctx.lineWidth = 2.2;
  seg(ctx, P(0.12, 0.27), P(0.88, 0.27));
  ctx.setLineDash([]);

  // ---- 甲板通道（滑行道）----
  const lane = (pts: Vec2[]) => fillPoly(ctx, pts, '#19214a', 'rgba(110,150,255,0.55)', 1.4);
  for (const u of [0.165, 0.389, 0.611, 0.833]) lane(rectPts(u - 0.017, 0.335, u + 0.017, 0.5)); // 連接道
  lane(rectPts(0.14, 0.47, 0.86, 0.53)); // A 道
  lane(rectPts(0.14, 0.59, 0.86, 0.65)); // B 道
  for (const u of [0.165, 0.833]) lane(rectPts(u - 0.017, 0.5, u + 0.017, 0.62));
  for (const u of [0.3, 0.5, 0.7]) lane(rectPts(u - 0.016, 0.5, u + 0.016, 0.62));
  for (const u of [0.2, 0.4, 0.6, 0.8]) lane(rectPts(u - 0.016, 0.62, u + 0.016, 0.7));
  ctx.setLineDash([9, 9]);
  ctx.strokeStyle = 'rgba(255,190,70,0.55)';
  ctx.lineWidth = 1.5;
  seg(ctx, P(0.14, 0.5), P(0.86, 0.5));
  seg(ctx, P(0.14, 0.62), P(0.86, 0.62));
  ctx.setLineDash([]);
  ctx.restore();
}

/** 停泊位（機門）：六角平台，顏色對應艦隊；占用／預約／關閉狀態不同。 */
export function drawBays(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
  ctx.save();
  for (const gid of ['G1', 'G2', 'G3', 'G4'] as GateId[]) {
    const g = state.gates[gid];
    const info = AIRLINES[g.airline];
    const { u, v } = GATE_UV[gid];
    const hex = planeHex(u, v, 0.075, 0.115);
    const busy = Boolean(g.occupiedBy);
    const reserved = Boolean(g.reservedBy);
    fillPoly(ctx, hex, g.closed ? 'rgba(70,76,96,0.95)' : busy ? `${info.color}66` : reserved ? `${info.color}44` : `${info.color}26`, g.closed ? '#c8ccdc' : info.color, busy || reserved ? 3 : 2);
    // 內圈
    fillPoly(ctx, planeHex(u, v, 0.05, 0.075), 'rgba(0,0,0,0.25)', `${info.color}99`, 1);
    if (reserved && !busy) {
      ctx.save();
      ctx.globalAlpha = 0.45 + 0.4 * Math.sin(t * 5);
      fillPoly(ctx, hex, 'rgba(0,0,0,0)', '#ffffff', 2);
      ctx.restore();
    }
    // 編號與形狀
    const c = P(u, v + 0.095);
    ctx.font = 'bold 12px "Fredoka","Noto Sans TC",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(8,12,30,0.9)';
    const text = `${gid} ${SHAPE[gid]}`;
    ctx.strokeText(text, c.x, c.y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, c.x, c.y);
    if (g.closed) {
      const a = P(u, v);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      seg(ctx, { x: a.x - 13, y: a.y - 13 }, { x: a.x + 13, y: a.y + 13 });
      seg(ctx, { x: a.x + 13, y: a.y - 13 }, { x: a.x - 13, y: a.y + 13 });
    }
  }
  ctx.restore();
}

/** 立體建物：機庫、艦橋、雷達、砲塔（要在艦艇之前畫，部分被艦艇擋住）。 */
export function drawStructures(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.save();
  // 機庫（航廈）：低矮寬體，亮著窗
  box(ctx, 0.34, 0.915, 0.66, 1.0, 14, '#46558a', '#2a3563', '#222b52');
  const win = (u: number, v: number) => {
    const a = P(u, v);
    ctx.fillStyle = '#ffe9a6';
    ctx.fillRect(a.x - 3, a.y - 3, 6, 4);
  };
  for (let i = 0; i < 9; i++) win(0.355 + i * 0.035, 1.0);
  // 機庫大門
  fillPoly(ctx, [P(0.46, 1.0), P(0.54, 1.0), { ...P(0.54, 1.0), y: P(0.54, 1.0).y - 10 }, { ...P(0.46, 1.0), y: P(0.46, 1.0).y - 10 }], '#0a1030', '#6fb8ff', 1.4);
  // 機庫屋頂燈帶
  ctx.strokeStyle = 'rgba(111,184,255,0.9)';
  ctx.lineWidth = 2;
  const r0 = P(0.36, 0.95);
  const r1 = P(0.64, 0.95);
  seg(ctx, { x: r0.x, y: r0.y - 14 }, { x: r1.x, y: r1.y - 14 });

  // 艦橋（塔台）：三層疊高，頂端雷達球與閃燈
  box(ctx, 0.2, 0.04, 0.34, 0.17, 18, '#4a5a94', '#2c3768', '#232c56');
  box(ctx, 0.23, 0.07, 0.31, 0.14, 52, '#5a6caa', '#34417a', '#29336a');
  box(ctx, 0.25, 0.085, 0.29, 0.125, 74, '#7387c8', '#3d4c8c', '#303d78');
  const top = P(0.27, 0.105);
  const ty = top.y - 74;
  // 觀察窗帶
  const w0 = P(0.23, 0.14);
  const w1 = P(0.31, 0.14);
  ctx.strokeStyle = '#9ff0ff';
  ctx.lineWidth = 5;
  seg(ctx, { x: w0.x + 2, y: w0.y - 44 }, { x: w1.x - 2, y: w1.y - 44 });
  ctx.fillStyle = '#d6e4ff';
  ctx.beginPath();
  ctx.arc(top.x, ty - 6, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0c1124';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.strokeStyle = '#8fa4e8';
  seg(ctx, { x: top.x, y: ty - 16 }, { x: top.x, y: ty - 34 });
  const blink = (t * 1.1) % 1 < 0.35;
  ctx.fillStyle = blink ? '#ff5a4d' : '#7a3330';
  ctx.beginPath();
  ctx.arc(top.x, ty - 36, 3.4, 0, Math.PI * 2);
  ctx.fill();

  // 雷達天線（旋轉的碟）
  const dish = P(0.905, 0.115);
  box(ctx, 0.875, 0.085, 0.935, 0.145, 10, '#4a5a94', '#2c3768', '#232c56');
  ctx.save();
  ctx.translate(dish.x, dish.y - 24);
  ctx.strokeStyle = '#8fa4e8';
  ctx.lineWidth = 3;
  seg(ctx, { x: 0, y: 14 }, { x: 0, y: 0 });
  ctx.rotate(Math.sin(t * 0.9) * 0.9);
  ctx.fillStyle = '#d6e4ff';
  ctx.beginPath();
  ctx.ellipse(0, -2, 17, 7, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0c1124';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  // 太陽能板與補給塔（左右兩側）
  box(ctx, 0.03, 0.76, 0.1, 0.95, 8, '#2c4aa0', '#1a2c66', '#16245a');
  box(ctx, 0.9, 0.7, 0.97, 0.9, 8, '#2c4aa0', '#1a2c66', '#16245a');
  ctx.strokeStyle = 'rgba(120,170,255,0.5)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    const a = P(0.03, 0.76 + (0.19 * i) / 6);
    const b = P(0.1, 0.76 + (0.19 * i) / 6);
    seg(ctx, { x: a.x, y: a.y - 8 }, { x: b.x, y: b.y - 8 });
  }
  // 補給塔（加燃料）：圓柱
  for (const [u, v] of [[0.08, 0.5], [0.93, 0.47]] as const) {
    const c = P(u, v);
    ctx.fillStyle = '#2a3563';
    ctx.fillRect(c.x - 7, c.y - 26, 14, 26);
    ctx.fillStyle = '#ffb347';
    ctx.fillRect(c.x - 7, c.y - 26, 14, 6);
    ctx.strokeStyle = '#0c1124';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(c.x - 7, c.y - 26, 14, 26);
  }

  // 砲塔（港體邊緣）
  for (const [u, v] of [[0.06, 0.02], [0.5, -0.02], [0.96, 0.03], [0.02, 0.97], [0.98, 0.97], [0.76, 1.01]] as const) {
    const c = P(u, v);
    ctx.fillStyle = '#56649e';
    ctx.beginPath();
    ctx.ellipse(c.x, c.y - 5, 11, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0c1124';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.strokeStyle = '#9db0ee';
    ctx.lineWidth = 3;
    seg(ctx, { x: c.x, y: c.y - 6 }, { x: c.x + 13, y: c.y - 12 });
  }
  ctx.restore();
}

/** 甲板邊燈與端點導引燈：沿甲板一顆顆輪流亮（降落導引）。 */
export function drawDeckLights(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.save();
  const n = 22;
  for (let i = 0; i <= n; i++) {
    const u = 0.05 + (0.9 * i) / n;
    const phase = (t * 1.6 - i * 0.18) % 1;
    const on = phase < 0.4;
    for (const v of [0.215, 0.325]) {
      const p = P(u, v);
      ctx.fillStyle = on ? '#fff1a8' : '#8fb4ff';
      ctx.globalAlpha = on ? 1 : 0.55;
      ctx.beginPath();
      ctx.arc(p.x, p.y, on ? 2.6 : 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // 兩端編號
  ctx.font = 'bold 14px "Fredoka",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  const a = P(0.085, 0.27);
  const b = P(0.915, 0.27);
  ctx.fillText('09', a.x, a.y);
  ctx.fillText('27', b.x, b.y);
  ctx.restore();
}
