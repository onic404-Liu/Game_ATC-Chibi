// 太空艦艇的程序繪圖：戰鬥機（小）、巡防艦（中）、戰艦（大）。艦首朝 +x，原點在艦體中心。
import { AircraftModel } from '../../game/types';

export interface ShipStyle {
  color: string; // 艦隊色
  vip: boolean;
  /** 引擎噴焰強度 0..1.5（0＝熄火停靠）。 */
  thrust: number;
  t: number;
}

const OUT = '#111830';
const HULL = '#dfe6fb';
const HULL_SHADE = '#aab6dc';

function outline(ctx: CanvasRenderingContext2D, lw = 1.6): void {
  ctx.lineWidth = lw;
  ctx.strokeStyle = OUT;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function flame(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, w: number, s: ShipStyle): void {
  if (s.thrust <= 0.02) return;
  const flick = 0.85 + 0.25 * Math.sin(s.t * 38 + y * 3);
  const L = len * s.thrust * flick;
  const g = ctx.createLinearGradient(x, 0, x - L, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.35, 'rgba(120,220,255,0.85)');
  g.addColorStop(1, 'rgba(60,120,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x, y - w);
  ctx.lineTo(x - L, y);
  ctx.lineTo(x, y + w);
  ctx.closePath();
  ctx.fill();
}

function canopy(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  ctx.fillStyle = '#7fe7ff';
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  outline(ctx, 1.2);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath();
  ctx.ellipse(x + rx * 0.25, y - ry * 0.35, rx * 0.35, ry * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** 戰鬥機：箭形機身、後掠翼、單一座艙。長約 30。 */
function fighter(ctx: CanvasRenderingContext2D, s: ShipStyle): void {
  flame(ctx, -13, -4, 14, 2.4, s);
  flame(ctx, -13, 4, 14, 2.4, s);
  // 翼
  ctx.fillStyle = s.color;
  ctx.beginPath();
  ctx.moveTo(4, -3);
  ctx.lineTo(-12, -15);
  ctx.lineTo(-14, -12);
  ctx.lineTo(-8, -2);
  ctx.closePath();
  ctx.moveTo(4, 3);
  ctx.lineTo(-12, 15);
  ctx.lineTo(-14, 12);
  ctx.lineTo(-8, 2);
  ctx.closePath();
  ctx.fill();
  outline(ctx);
  // 機身
  ctx.fillStyle = HULL;
  ctx.beginPath();
  ctx.moveTo(17, 0);
  ctx.quadraticCurveTo(8, -5.5, -6, -5);
  ctx.lineTo(-13, -3.5);
  ctx.lineTo(-13, 3.5);
  ctx.lineTo(-6, 5);
  ctx.quadraticCurveTo(8, 5.5, 17, 0);
  ctx.closePath();
  ctx.fill();
  outline(ctx);
  ctx.fillStyle = s.color;
  ctx.fillRect(-12, -1.2, 11, 2.4);
  canopy(ctx, 6, 0, 4.6, 3);
}

/** 巡防艦：細長艦體、兩側引擎艙、艦橋塔。長約 44。 */
function frigate(ctx: CanvasRenderingContext2D, s: ShipStyle): void {
  for (const y of [-7.5, 7.5]) flame(ctx, -20, y, 16, 3, s);
  // 引擎艙
  ctx.fillStyle = s.color;
  for (const y of [-8.5, 8.5]) {
    ctx.beginPath();
    ctx.roundRect(-20, y - 3.6, 22, 7.2, 3.4);
    ctx.fill();
    outline(ctx);
  }
  // 主艦體
  ctx.fillStyle = HULL;
  ctx.beginPath();
  ctx.moveTo(23, 0);
  ctx.quadraticCurveTo(14, -8, 0, -8);
  ctx.lineTo(-19, -6);
  ctx.lineTo(-19, 6);
  ctx.lineTo(0, 8);
  ctx.quadraticCurveTo(14, 8, 23, 0);
  ctx.closePath();
  ctx.fill();
  outline(ctx);
  // 艦底陰影與裝甲縫
  ctx.strokeStyle = HULL_SHADE;
  ctx.lineWidth = 1.2;
  for (const x of [-10, -2, 6]) {
    ctx.beginPath();
    ctx.moveTo(x, -6.5);
    ctx.lineTo(x, 6.5);
    ctx.stroke();
  }
  // 艦橋
  ctx.fillStyle = s.color;
  ctx.beginPath();
  ctx.roundRect(-4, -4, 12, 8, 3);
  ctx.fill();
  outline(ctx, 1.3);
  canopy(ctx, 11, 0, 4.4, 3.2);
}

/** 戰艦：寬厚艦體、砲塔、多具引擎、高聳艦橋。長約 60。 */
function battleship(ctx: CanvasRenderingContext2D, s: ShipStyle): void {
  for (const y of [-11, -3.7, 3.7, 11]) flame(ctx, -27, y, 19, 3.2, s);
  // 引擎排
  ctx.fillStyle = '#58628e';
  ctx.beginPath();
  ctx.roundRect(-29, -14, 7, 28, 2.5);
  ctx.fill();
  outline(ctx);
  // 主艦體
  ctx.fillStyle = HULL;
  ctx.beginPath();
  ctx.moveTo(33, 0);
  ctx.lineTo(26, -9);
  ctx.lineTo(8, -15);
  ctx.lineTo(-24, -15);
  ctx.lineTo(-24, 15);
  ctx.lineTo(8, 15);
  ctx.lineTo(26, 9);
  ctx.closePath();
  ctx.fill();
  outline(ctx, 1.9);
  // 艦隊色裝甲帶
  ctx.fillStyle = s.color;
  ctx.fillRect(-24, -15, 52, 4);
  ctx.fillRect(-24, 11, 52, 4);
  ctx.beginPath();
  ctx.moveTo(-24, -15);
  ctx.lineTo(-24, 15);
  ctx.lineTo(-20, 15);
  ctx.lineTo(-20, -15);
  ctx.closePath();
  ctx.fill();
  // 砲塔
  for (const [x, y] of [[14, -5], [14, 5], [2, 0]] as const) {
    ctx.fillStyle = '#6f7cae';
    ctx.beginPath();
    ctx.arc(x, y, 4.2, 0, Math.PI * 2);
    ctx.fill();
    outline(ctx, 1.2);
    ctx.strokeStyle = '#2a3568';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 9, y);
    ctx.stroke();
  }
  // 艦橋
  ctx.fillStyle = '#c4cffa';
  ctx.beginPath();
  ctx.roundRect(-16, -5.5, 14, 11, 3);
  ctx.fill();
  outline(ctx, 1.4);
  canopy(ctx, -9, 0, 4, 3.2);
}

/** 旗艦（VIP）的金色描邊。 */
function vipTrim(ctx: CanvasRenderingContext2D, len: number, wid: number, t: number): void {
  ctx.save();
  ctx.strokeStyle = `rgba(255,211,70,${0.7 + 0.3 * Math.sin(t * 5)})`;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export const SHIP_LENGTH: Record<AircraftModel, number> = { DH8B: 34, B737: 46, B777: 64 };

export function drawShip(ctx: CanvasRenderingContext2D, model: AircraftModel, s: ShipStyle): void {
  if (model === 'DH8B') fighter(ctx, s);
  else if (model === 'B737') frigate(ctx, s);
  else battleship(ctx, s);
  if (s.vip) vipTrim(ctx, SHIP_LENGTH[model] * 0.58, SHIP_LENGTH[model] * 0.36, s.t);
}
