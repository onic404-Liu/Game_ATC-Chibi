// 外太空背景：深色漸層、星雲、星星、遠方行星、順著離子流向漂移的塵埃光束。
import { WORLD_HEIGHT, WORLD_WIDTH } from '../../game/map';
import { WindState } from '../../game/types';
import { windBlowVector } from '../scene/backdrop';

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(0x57a2);

const STARS = Array.from({ length: 170 }, () => ({
  x: rand() * WORLD_WIDTH,
  y: rand() * WORLD_HEIGHT,
  r: 0.5 + rand() * 1.5,
  phase: rand() * 6.28,
  tw: 0.6 + rand() * 1.8,
  hue: rand() < 0.2 ? '#ffd9a8' : rand() < 0.35 ? '#a9c8ff' : '#ffffff',
}));

const NEBULAE = [
  { x: 170, y: 120, r: 300, c: '88,50,160' },
  { x: 880, y: 620, r: 340, c: '30,90,170' },
  { x: 1020, y: 120, r: 240, c: '170,50,110' },
  { x: 120, y: 640, r: 260, c: '20,120,140' },
];

const DUST = Array.from({ length: 46 }, () => ({
  x: rand() * WORLD_WIDTH,
  y: rand() * WORLD_HEIGHT,
  len: 14 + rand() * 30,
  speed: 0.5 + rand() * 1.2,
  a: 0.08 + rand() * 0.16,
}));
const dustPos = DUST.map((d) => ({ x: d.x, y: d.y }));
let lastT: number | null = null;

let bgCache: HTMLCanvasElement | null = null;
let bgKey = '';

/** 不會動的底圖（漸層、星雲、行星）：依畫布大小畫一次。 */
function buildBackground(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.scale(w / WORLD_WIDTH, h / WORLD_HEIGHT);
  const grad = g.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
  grad.addColorStop(0, '#070a1c');
  grad.addColorStop(0.55, '#0b1230');
  grad.addColorStop(1, '#10173a');
  g.fillStyle = grad;
  g.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  for (const n of NEBULAE) {
    const rg = g.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
    rg.addColorStop(0, `rgba(${n.c},0.34)`);
    rg.addColorStop(0.6, `rgba(${n.c},0.10)`);
    rg.addColorStop(1, `rgba(${n.c},0)`);
    g.fillStyle = rg;
    g.fillRect(n.x - n.r, n.y - n.r, n.r * 2, n.r * 2);
  }
  // 遠方的環狀行星（左下，被港體遮住一部分）
  const px = 1040;
  const py = 700;
  const pr = 120;
  const pg = g.createRadialGradient(px - 40, py - 40, 10, px, py, pr);
  pg.addColorStop(0, '#6f8fd6');
  pg.addColorStop(0.7, '#2c3f86');
  pg.addColorStop(1, '#141c47');
  g.fillStyle = pg;
  g.beginPath();
  g.arc(px, py, pr, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(190,210,255,0.45)';
  g.lineWidth = 7;
  g.beginPath();
  g.ellipse(px, py, pr * 1.55, pr * 0.34, -0.35, 0, Math.PI * 2);
  g.stroke();
  // 小月亮
  g.fillStyle = '#c9c2d8';
  g.beginPath();
  g.arc(120, 80, 24, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(40,30,70,0.35)';
  g.beginPath();
  g.arc(112, 74, 7, 0, Math.PI * 2);
  g.arc(130, 88, 5, 0, Math.PI * 2);
  g.fill();
  return c;
}

export function drawSpaceBackdrop(ctx: CanvasRenderingContext2D, t: number, wind: WindState, pxW: number, pxH: number): void {
  const key = `${pxW}x${pxH}`;
  if (!bgCache || bgKey !== key) {
    bgCache = buildBackground(pxW, pxH);
    bgKey = key;
  }
  ctx.drawImage(bgCache, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  for (const s of STARS) {
    const a = 0.45 + 0.55 * Math.sin(t * s.tw + s.phase);
    ctx.globalAlpha = Math.max(0.12, a);
    ctx.fillStyle = s.hue;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 離子流：細長光束順著流向飄，流速越大飄越快（用視覺判斷離子流向）
  const dt = lastT === null ? 0 : Math.max(0, Math.min(0.1, t - lastT));
  lastT = t;
  const dir = windBlowVector(wind.directionDeg);
  const speed = 18 + wind.speedKt * 5;
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.6;
  DUST.forEach((d, i) => {
    const p = dustPos[i];
    p.x += dir.x * speed * d.speed * dt;
    p.y += dir.y * speed * d.speed * dt;
    if (p.x < -40) p.x += WORLD_WIDTH + 80;
    else if (p.x > WORLD_WIDTH + 40) p.x -= WORLD_WIDTH + 80;
    if (p.y < -40) p.y += WORLD_HEIGHT + 80;
    else if (p.y > WORLD_HEIGHT + 40) p.y -= WORLD_HEIGHT + 80;
    ctx.strokeStyle = `rgba(140,220,255,${d.a})`;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - dir.x * d.len, p.y - dir.y * d.len);
    ctx.stroke();
  });
}
