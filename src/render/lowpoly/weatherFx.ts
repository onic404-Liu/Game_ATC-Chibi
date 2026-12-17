// 天氣：順風漂移的低多邊形雲（帶地面影子，只飄在海上），與雷雨雲。
import { GameState, Vec2, WindState } from '../../game/types';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../../game/map';
import { GROUND_Z, project } from './iso';

interface CloudDef {
  x: number;
  y: number;
  s: number;
  puffs: { dx: number; dy: number; r: number }[];
}

const CLOUDS: CloudDef[] = Array.from({ length: 7 }, (_, i) => {
  const rnd = (k: number) => {
    const v = Math.sin((i + 1) * 91.7 + k * 17.3) * 43758.5453;
    return v - Math.floor(v);
  };
  return {
    x: rnd(1) * 1700 - 250,
    y: rnd(2) * 1300 - 250,
    s: 0.8 + rnd(3) * 0.7,
    puffs: Array.from({ length: 3 + Math.floor(rnd(4) * 2) }, (_, k) => ({ dx: (k - 1.5) * 26 + rnd(5 + k) * 10, dy: (rnd(9 + k) - 0.5) * 22, r: 17 + rnd(13 + k) * 10 })),
  };
});

const SPAN_X = 1800;
const SPAN_Y = 1400;
const mod = (a: number, n: number) => ((a % n) + n) % n;

function hexPath(ctx: CanvasRenderingContext2D, c: Vec2, rx: number, ry: number): void {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    const x = c.x + Math.cos(a) * rx;
    const y = c.y + Math.sin(a) * ry;
    if (k) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

export function drawClouds(ctx: CanvasRenderingContext2D, wind: WindState, t: number): void {
  const from = (wind.directionDeg * Math.PI) / 180;
  const speed = 6 + wind.speedKt * 1.1;
  const dx = -Math.sin(from);
  const dy = Math.cos(from);
  for (const c of CLOUDS) {
    const wx = mod(c.x + dx * speed * t + 250, SPAN_X) - 250;
    const wy = mod(c.y + dy * speed * t + 250, SPAN_Y) - 250;
    // 不飄到機場上方：離島中心（約世界 (585,485)）越近越淡
    const dist = Math.hypot((wx - 585) / 560, (wy - 485) / 330);
    const a = Math.max(0, Math.min(1, (dist - 0.85) / 0.4));
    if (a < 0.03) continue;
    const base = project(wx, wy, 0.2);
    if (base.x < -120 || base.x > 1320 || base.y < -150 || base.y > 960) continue;
    ctx.save();
    ctx.globalAlpha = a;
    // 海面影子
    ctx.fillStyle = 'rgba(10,40,70,0.16)';
    for (const p of c.puffs) {
      const sp = project(wx + p.dx * c.s, wy + p.dy * c.s, 0.2);
      hexPath(ctx, sp, p.r * c.s * 0.9, p.r * c.s * 0.45);
      ctx.fill();
    }
    // 雲本體（兩層色階的六角面）
    for (const [k, color] of [[0, '#dfe9f4'], [1, '#ffffff']] as const) {
      ctx.fillStyle = color;
      for (const p of c.puffs) {
        const cp = project(wx + p.dx * c.s, wy + p.dy * c.s, 72 + k * 5);
        hexPath(ctx, cp, p.r * c.s * (1 - k * 0.12), p.r * c.s * (0.62 - k * 0.08));
        ctx.fill();
      }
    }
    ctx.restore();
  }
  void WORLD_WIDTH;
  void WORLD_HEIGHT;
}

export function drawThunder(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
  const tc = state.thundercloud;
  const flash = tc.flashTimer > 0;
  // 影響範圍：海面上的警示圈
  ctx.save();
  const c0 = project(tc.pos.x, tc.pos.y, 0.5);
  void c0;
  ctx.beginPath();
  for (let k = 0; k <= 36; k++) {
    const a = (k / 36) * Math.PI * 2;
    const p = project(tc.pos.x + Math.cos(a) * tc.radius, tc.pos.y + Math.sin(a) * tc.radius, GROUND_Z * 0 + 0.5);
    if (k) ctx.lineTo(p.x, p.y);
    else ctx.moveTo(p.x, p.y);
  }
  ctx.fillStyle = 'rgba(40,30,70,0.18)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,120,110,0.8)';
  ctx.setLineDash([8, 6]);
  ctx.lineDashOffset = -t * 20;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  // 雲體
  const bob = Math.sin(t * 1.5) * 2;
  const offs = [[-0.45, 0.1, 1], [0.0, -0.15, 1.15], [0.45, 0.12, 0.95], [-0.1, 0.35, 0.8]];
  for (const [k, color] of [[0, '#4a4668'], [1, flash ? '#fff7c2' : '#625d86']] as const) {
    ctx.fillStyle = color;
    for (const [ox, oy, rs] of offs) {
      const p = project(tc.pos.x + ox * tc.radius * 0.8, tc.pos.y + oy * tc.radius * 0.8, 78 + k * 6 + bob);
      hexPath(ctx, p, tc.radius * 0.5 * rs * (1 - k * 0.1), tc.radius * 0.3 * rs * (1 - k * 0.1));
      ctx.fill();
    }
  }
  // 閃電
  if (flash || Math.sin(t * 7) > 0.92) {
    const top = project(tc.pos.x, tc.pos.y, 70);
    const bot = project(tc.pos.x + 6, tc.pos.y + 4, 4);
    ctx.fillStyle = '#fff176';
    ctx.strokeStyle = '#c98a00';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(top.x - 4, top.y);
    ctx.lineTo(top.x + 5, top.y + 2);
    ctx.lineTo(top.x, top.y + (bot.y - top.y) * 0.45);
    ctx.lineTo(top.x + 6, top.y + (bot.y - top.y) * 0.5);
    ctx.lineTo(bot.x, bot.y);
    ctx.lineTo(top.x - 3, top.y + (bot.y - top.y) * 0.55);
    ctx.lineTo(top.x - 8, top.y + (bot.y - top.y) * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
