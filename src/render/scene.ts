import { AIRLINES, GATE_ORDER, GROUND_NODES, ISLAND_PLACEMENT, islandToWorld, RUNWAY_HEADING_09, WORLD_HEIGHT, WORLD_WIDTH } from '../game/map';
import { GameState, Vec2 } from '../game/types';
import { assets, AssetKey } from './assets';

/**
 * Static-ish scenery for the island airport: sky, sea, island, airfield,
 * terminal, towers and flora. Everything is procedural; positions match the
 * game's ground graph so gameplay is unaffected.
 */

const OUTLINE = '#2a221d';
const FONT = '"Fredoka", "Noto Sans TC", sans-serif';
const TAU = Math.PI * 2;

// ---------- deterministic decoration layout ----------

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261207);

const horizonY = (x: number) => 246 - 24 * (1 - (2 * x / WORLD_WIDTH - 1) ** 2);

const SPARKLES = Array.from({ length: 30 }, () => {
  const x = rand() * WORLD_WIDTH;
  return { x, y: horizonY(x) + 20 + rand() * (WORLD_HEIGHT - horizonY(x) - 30), phase: rand() * TAU, size: 2 + rand() * 2.5 };
});

const WAVES = Array.from({ length: 16 }, () => {
  const x = rand() * WORLD_WIDTH;
  return { x, y: horizonY(x) + 30 + rand() * (WORLD_HEIGHT - horizonY(x) - 40), phase: rand() * TAU, len: 26 + rand() * 26 };
});

/** True where grass decorations would collide with paved areas or buildings. */
function isPaved(u: number, v: number): boolean {
  if (v > 0.19 && v < 0.35) return true; // runway
  if (u > 0.11 && u < 0.89 && v > 0.33 && v < 0.55) return true; // connectors + taxiway
  if (u > 0.14 && u < 0.86 && v > 0.53) return true; // apron + terminal
  if (u > 0.68 && u < 0.84 && v < 0.2) return true; // control tower
  if (u > 0.85 && u < 0.93 && v > 0.42 && v < 0.6) return true; // sub tower
  return false;
}

const GRASS_DECOR = (() => {
  const out: { p: Vec2; kind: 'tuft' | 'flower'; color: string }[] = [];
  const flowerColors = ['#ff9ec7', '#ffffff', '#ffe066', '#c9a7ff'];
  let guard = 0;
  while (out.length < 70 && guard++ < 2000) {
    const u = 0.02 + rand() * 0.96;
    const v = 0.03 + rand() * 0.95;
    if (isPaved(u, v)) continue;
    const flower = rand() < 0.35;
    out.push({ p: islandToWorld(u, v), kind: flower ? 'flower' : 'tuft', color: flowerColors[Math.floor(rand() * 4)] });
  }
  return out.sort((a, b) => a.p.y - b.p.y);
})();

// ---------- helpers ----------

function traceRoundedPoly(ctx: CanvasRenderingContext2D, pts: Vec2[], offsetY = 0, round = 0.08): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const p1 = { x: curr.x + (prev.x - curr.x) * round, y: curr.y + (prev.y - curr.y) * round + offsetY };
    const p2 = { x: curr.x + (next.x - curr.x) * round, y: curr.y + (next.y - curr.y) * round + offsetY };
    if (i === 0) ctx.moveTo(p1.x, p1.y);
    else ctx.lineTo(p1.x, p1.y);
    ctx.quadraticCurveTo(curr.x, curr.y + offsetY, p2.x, p2.y);
  }
  ctx.closePath();
}

const islandRect = (u0: number, v0: number, u1: number, v1: number): Vec2[] => [
  islandToWorld(u0, v0),
  islandToWorld(u1, v0),
  islandToWorld(u1, v1),
  islandToWorld(u0, v1),
];

function polyPath(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

function star4(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

function puffs(ctx: CanvasRenderingContext2D, circles: [number, number, number][]): void {
  ctx.beginPath();
  for (const [x, y, r] of circles) {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
  }
}

/** Filled blob of circles with a single outer outline (stroke underneath, fill on top). */
function outlinedPuffs(ctx: CanvasRenderingContext2D, circles: [number, number, number][], fill: string | CanvasGradient, lineWidth: number): void {
  ctx.save();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = lineWidth * 2;
  puffs(ctx, circles);
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

// ---------- sky & sea ----------

const SUN = { x: 118, y: 132 };

function drawCloud(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  const shape: [number, number, number][] = [
    [cx - 28 * s, cy + 6 * s, 18 * s],
    [cx - 6 * s, cy - 6 * s, 25 * s],
    [cx + 22 * s, cy + 2 * s, 20 * s],
    [cx + 40 * s, cy + 10 * s, 14 * s],
  ];
  ctx.save();
  // soft underside shadow
  ctx.fillStyle = 'rgba(120, 175, 215, 0.35)';
  ctx.translate(0, 5 * s);
  puffs(ctx, shape);
  ctx.fill();
  ctx.translate(0, -5 * s);
  const g = ctx.createLinearGradient(0, cy - 30 * s, 0, cy + 24 * s);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.7, '#f7fcff');
  g.addColorStop(1, '#d9eefc');
  ctx.fillStyle = g;
  puffs(ctx, shape);
  ctx.fill();
  // sunlit highlights
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  puffs(ctx, [
    [cx - 12 * s, cy - 16 * s, 9 * s],
    [cx + 16 * s, cy - 8 * s, 7 * s],
  ]);
  ctx.fill();
  ctx.restore();
}

function drawSpriteBoat(
  ctx: CanvasRenderingContext2D,
  key: AssetKey,
  x: number,
  y: number,
  scaleX: 1 | -1,
  t: number,
  width: number,
  withSmoke: boolean
): void {
  const img = assets.get(key);
  if (!img) return;
  const h = width * (img.naturalHeight / img.naturalWidth);
  ctx.save();
  ctx.translate(x, y);

  // Subtle water wake
  const wakeDir = withSmoke ? -scaleX : scaleX;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const p = (t * 0.75 + i / 3) % 1;
    ctx.globalAlpha = 0.85 * (1 - p);
    const bx = wakeDir * (14 + p * 26);
    ctx.beginPath();
    ctx.moveTo(bx, 10 - p * 4);
    ctx.lineTo(bx + wakeDir * 7, 11 - p * 6);
    ctx.moveTo(bx, 14 + p * 3);
    ctx.lineTo(bx + wakeDir * 7, 15 + p * 5);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.rotate(Math.sin(t * 2.0) * 0.04);
  ctx.scale(scaleX, 1);

  if (withSmoke) {
    for (let i = 0; i < 3; i++) {
      const p = (t * 0.65 + i / 3) % 1;
      ctx.fillStyle = `rgba(255, 255, 255, ${0.72 * (1 - p)})`;
      ctx.beginPath();
      ctx.arc(-6 - p * 12, -h * 0.45 - p * 14, 2.2 + p * 3.8, 0, TAU);
      ctx.fill();
    }
  }

  ctx.drawImage(img, -width / 2, -h * 0.62, width, h);
  ctx.restore();
}

export function drawBackdrop(ctx: CanvasRenderingContext2D, t: number): void {
  const bg = assets.get('bg_ocean');
  if (bg) {
    ctx.drawImage(bg, -180, 0, 1380, WORLD_HEIGHT);

    // Drifting clouds
    const cloudLg = assets.get('vfx_cloud_lg');
    const cloudSm = assets.get('vfx_cloud_sm');
    if (cloudLg) {
      const cx1 = ((t * 7) % 1380) - 130;
      ctx.drawImage(cloudLg, cx1, 116, 126, 126 * (cloudLg.naturalHeight / cloudLg.naturalWidth));
    }
    if (cloudSm) {
      const cx2 = ((t * 4.5 + 480) % 1380) - 110;
      ctx.drawImage(cloudSm, cx2, 148, 92, 92 * (cloudSm.naturalHeight / cloudSm.naturalWidth));
      const cx3 = 960 - ((t * 3.2) % 1160);
      ctx.drawImage(cloudSm, cx3, 124, 78, 78 * (cloudSm.naturalHeight / cloudSm.naturalWidth));
    }

    // Water sparkles
    ctx.fillStyle = '#ffffff';
    for (const s of SPARKLES) {
      const k = Math.sin(t * 2.2 + s.phase);
      if (k < 0.55) continue;
      ctx.globalAlpha = (k - 0.55) / 0.45;
      star4(ctx, s.x, s.y, s.size * (k + 0.2));
    }
    ctx.globalAlpha = 1;

    // Animated harbor tugboat & island ferry
    drawSpriteBoat(
      ctx,
      'prop_tugboat',
      128 + Math.sin(t * 0.55) * 18,
      575 + Math.cos(t * 0.9) * 3,
      Math.cos(t * 0.55) >= 0 ? 1 : -1,
      t,
      64,
      true
    );
    drawSpriteBoat(
      ctx,
      'prop_ferry',
      975 - Math.sin(t * 0.45) * 20,
      690 + Math.sin(t * 1.1) * 3,
      Math.cos(t * 0.45) >= 0 ? 1 : -1,
      t + 2,
      74,
      false
    );
    return;
  }

  // Fallback procedural sky & sea
  const sky = ctx.createLinearGradient(0, 0, 0, 260);
  sky.addColorStop(0, '#7cccfb');
  sky.addColorStop(0.6, '#bde8ff');
  sky.addColorStop(1, '#eaf8ff');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_WIDTH, 280);

  // Sun with slowly turning rays
  ctx.save();
  ctx.translate(SUN.x, SUN.y);
  const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 120);
  glow.addColorStop(0, 'rgba(255, 246, 200, 0.8)');
  glow.addColorStop(0.35, 'rgba(255, 240, 180, 0.2)');
  glow.addColorStop(1, 'rgba(255, 240, 180, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 120, 0, TAU);
  ctx.fill();
  ctx.rotate(t * 0.08);
  ctx.fillStyle = 'rgba(255, 250, 215, 0.13)';
  for (let i = 0; i < 10; i++) {
    ctx.rotate(TAU / 10);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-7, 95);
    ctx.lineTo(7, 95);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = '#fff6c4';
  ctx.strokeStyle = '#ffd86b';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(SUN.x, SUN.y, 24, 0, TAU);
  ctx.fill();
  ctx.stroke();

  // Clouds
  drawCloud(ctx, ((t * 7) % 1350) - 80, 178, 1.15);
  drawCloud(ctx, ((t * 4.5 + 520) % 1350) - 80, 150, 0.9);
  drawCloud(ctx, 1020 - ((t * 3) % 1100), 194, 0.8);

  // Sea
  const sea = ctx.createLinearGradient(0, 200, 0, WORLD_HEIGHT);
  sea.addColorStop(0, '#2b93d9');
  sea.addColorStop(0.35, '#45b5ec');
  sea.addColorStop(1, '#7fdcf6');
  ctx.fillStyle = sea;
  ctx.beginPath();
  ctx.moveTo(0, 246);
  ctx.quadraticCurveTo(WORLD_WIDTH * 0.5, 198, WORLD_WIDTH, 246);
  ctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT);
  ctx.lineTo(0, WORLD_HEIGHT);
  ctx.closePath();
  ctx.fill();

  // Distant islets on the horizon
  const islet = (x: number, w: number, h: number) => {
    const by = horizonY(x) + 1;
    ctx.fillStyle = '#86c9b6';
    ctx.beginPath();
    ctx.moveTo(x - w / 2, by);
    ctx.bezierCurveTo(x - w * 0.3, by - h, x + w * 0.1, by - h * 1.15, x + w / 2, by);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a6dccb';
    ctx.beginPath();
    ctx.moveTo(x - w / 2, by);
    ctx.bezierCurveTo(x - w * 0.32, by - h * 0.9, x - w * 0.05, by - h * 1.05, x + w * 0.05, by - h * 0.5);
    ctx.lineTo(x - w * 0.1, by);
    ctx.closePath();
    ctx.fill();
  };
  islet(330, 110, 18);
  islet(395, 50, 9);
  islet(870, 150, 24);

  // Horizon haze
  ctx.strokeStyle = 'rgba(235, 250, 255, 0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 248);
  ctx.quadraticCurveTo(WORLD_WIDTH * 0.5, 200, WORLD_WIDTH, 248);
  ctx.stroke();

  // Sun glitter path on the water
  ctx.fillStyle = 'rgba(255, 252, 225, 0.8)';
  for (let i = 0; i < 9; i++) {
    const y = 250 + i * 22;
    const w = 10 + i * 5;
    const tw = 0.5 + 0.5 * Math.sin(t * 3 + i * 1.7);
    ctx.globalAlpha = 0.25 + 0.45 * tw;
    ctx.beginPath();
    ctx.ellipse(SUN.x + Math.sin(t * 1.3 + i) * 6, y, w, 1.6, 0, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Rolling wave crests
  ctx.lineCap = 'round';
  for (const w of WAVES) {
    const cycle = 0.5 + 0.5 * Math.sin(t * 0.9 + w.phase);
    const x = w.x + Math.sin(t * 0.6 + w.phase) * 14;
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.15 + cycle * 0.45})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x, w.y);
    ctx.quadraticCurveTo(x + w.len * 0.25, w.y - 4 * cycle - 1, x + w.len * 0.5, w.y);
    ctx.quadraticCurveTo(x + w.len * 0.75, w.y + 4 * cycle + 1, x + w.len, w.y);
    ctx.stroke();
  }

  // Twinkles
  ctx.fillStyle = '#ffffff';
  for (const s of SPARKLES) {
    const k = Math.sin(t * 2.2 + s.phase);
    if (k < 0.55) continue;
    ctx.globalAlpha = (k - 0.55) / 0.45;
    star4(ctx, s.x, s.y, s.size * (k + 0.2));
  }
  ctx.globalAlpha = 1;

  drawBoat(ctx, 132 + Math.sin(t * 0.6) * 16, 462 + Math.cos(t * 0.9) * 3, Math.cos(t * 0.6) >= 0 ? 1 : -1, t, '#ef7e52');
  drawBoat(ctx, 845 - Math.sin(t * 0.5) * 18, 635 + Math.sin(t * 1.1) * 3, Math.cos(t * 0.5) >= 0 ? -1 : 1, t + 2, '#4aa8ff');
}

function drawBoat(ctx: CanvasRenderingContext2D, x: number, y: number, dir: 1 | -1, t: number, hull: string): void {
  ctx.save();
  ctx.translate(x, y);

  // V-shaped wake trailing behind
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const p = (t * 0.8 + i / 3) % 1;
    ctx.globalAlpha = 1 - p;
    const bx = -dir * (18 + p * 34);
    ctx.beginPath();
    ctx.moveTo(bx, 10 - 3 - p * 6);
    ctx.lineTo(bx - dir * 8, 10 - 4 - p * 8);
    ctx.moveTo(bx, 12 + p * 4);
    ctx.lineTo(bx - dir * 8, 13 + p * 6);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(0, 11, 26, 5, 0, 0, TAU);
  ctx.fill();

  ctx.rotate(Math.sin(t * 2.1) * 0.05);
  ctx.scale(dir, 1);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';

  // Smoke puffs from the stack
  for (let i = 0; i < 3; i++) {
    const p = (t * 0.7 + i / 3) % 1;
    ctx.fillStyle = `rgba(255,255,255,${0.75 * (1 - p)})`;
    ctx.beginPath();
    ctx.arc(-12 - p * 10, -24 - p * 16, 2.5 + p * 4, 0, TAU);
    ctx.fill();
  }

  // Stack
  ctx.fillStyle = '#f26b6b';
  ctx.beginPath();
  ctx.roundRect(-15, -21, 7, 11, 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-14, -17, 5, 2.5);

  // Cabin
  const cg = ctx.createLinearGradient(0, -14, 0, 2);
  cg.addColorStop(0, '#fffaf0');
  cg.addColorStop(1, '#f0dcc0');
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.roundRect(-10, -14, 20, 16, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#6ec8ff';
  ctx.beginPath();
  ctx.roundRect(-6, -10, 5, 5, 1.5);
  ctx.roundRect(1, -10, 5, 5, 1.5);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(-5, -9.5, 1.4, 2);
  ctx.fillRect(2, -9.5, 1.4, 2);

  // Little flag
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(8, -14);
  ctx.lineTo(8, -25);
  ctx.stroke();
  ctx.fillStyle = '#ffd24d';
  ctx.beginPath();
  ctx.moveTo(8, -25);
  ctx.lineTo(15, -23 + Math.sin(t * 8) * 1.5);
  ctx.lineTo(8, -20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Hull with waterline
  ctx.lineWidth = 2.4;
  const hg = ctx.createLinearGradient(0, 0, 0, 11);
  hg.addColorStop(0, hull);
  hg.addColorStop(1, '#00000033');
  ctx.fillStyle = hull;
  ctx.beginPath();
  ctx.moveTo(-22, 0);
  ctx.lineTo(24, 0);
  ctx.quadraticCurveTo(20, 9, 15, 11);
  ctx.lineTo(-17, 11);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = hg;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-19, 2.5, 38, 2.2);
  ctx.fillStyle = '#fff2c4';
  ctx.beginPath();
  ctx.arc(-12, 7, 2, 0, TAU);
  ctx.arc(-4, 7, 2, 0, TAU);
  ctx.fill();

  ctx.restore();
}

// ---------- island ----------

export function drawIsland(ctx: CanvasRenderingContext2D, t: number): void {
  const islandImg = assets.get('island_airport');
  if (islandImg) {
    // Subtle animated shoreline foam glow behind the island
    ctx.save();
    const outer = islandRect(-0.015, -0.015, 1.015, 1.03);
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.28 + Math.sin(t * 2.1) * 0.14})`;
    ctx.lineWidth = 8 + Math.sin(t * 2.1) * 2.5;
    traceRoundedPoly(ctx, outer, 12, 0.11);
    ctx.stroke();
    ctx.restore();

    ctx.drawImage(
      islandImg,
      ISLAND_PLACEMENT.x,
      ISLAND_PLACEMENT.y,
      ISLAND_PLACEMENT.w,
      ISLAND_PLACEMENT.h
    );
    return;
  }

  const outer = islandRect(-0.02, -0.02, 1.02, 1.04);
  const lagoon = islandRect(-0.06, -0.12, 1.06, 1.14);

  // Turquoise shallows
  ctx.save();
  ctx.fillStyle = 'rgba(150, 236, 232, 0.55)';
  traceRoundedPoly(ctx, lagoon, 24, 0.12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190, 248, 244, 0.7)';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 12]);
  ctx.lineDashOffset = -t * 8;
  ctx.stroke();
  ctx.setLineDash([]);
  // Breaking foam on the shoreline
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.5 + Math.sin(t * 2) * 0.15})`;
  ctx.lineWidth = 10 + Math.sin(t * 2) * 3;
  traceRoundedPoly(ctx, outer, 22);
  ctx.stroke();
  ctx.restore();

  // Layered cliff: dark bedrock, sandstone band
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  const rock = ctx.createLinearGradient(0, 340, 0, 640);
  rock.addColorStop(0, '#a87547');
  rock.addColorStop(1, '#7a4d2a');
  ctx.fillStyle = rock;
  traceRoundedPoly(ctx, outer, 22);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d6a468';
  ctx.lineWidth = 2.5;
  traceRoundedPoly(ctx, outer, 11);
  ctx.fill();
  ctx.stroke();

  // Sandy beach rim
  ctx.fillStyle = '#f7e2a8';
  ctx.lineWidth = 3.5;
  traceRoundedPoly(ctx, outer, 0);
  ctx.fill();
  ctx.stroke();

  // Grass top, inset from the beach
  const grassPoly = islandRect(0.0, 0.005, 1.0, 1.015);
  const grass = ctx.createLinearGradient(250, 330, 900, 580);
  grass.addColorStop(0, '#a3e46c');
  grass.addColorStop(1, '#6cc046');
  ctx.save();
  ctx.fillStyle = grass;
  traceRoundedPoly(ctx, grassPoly, -2, 0.09);
  ctx.fill();
  ctx.clip();
  // Mowed stripes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  for (let i = 0; i < 12; i += 2) {
    polyPath(ctx, islandRect(-0.05, i / 12, 1.05, (i + 1) / 12));
    ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = '#4c9a33';
  ctx.lineWidth = 2.5;
  traceRoundedPoly(ctx, grassPoly, -2, 0.09);
  ctx.stroke();

  // Tufts & flowers
  for (const d of GRASS_DECOR) {
    const sway = Math.sin(t * 2 + d.p.x * 0.05) * 0.8;
    if (d.kind === 'tuft') {
      ctx.strokeStyle = '#4f9f36';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(d.p.x - 3, d.p.y);
      ctx.lineTo(d.p.x - 2 + sway, d.p.y - 4);
      ctx.moveTo(d.p.x, d.p.y);
      ctx.lineTo(d.p.x + sway, d.p.y - 5.5);
      ctx.moveTo(d.p.x + 3, d.p.y);
      ctx.lineTo(d.p.x + 2 + sway, d.p.y - 4);
      ctx.stroke();
    } else {
      ctx.fillStyle = d.color;
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU;
        ctx.beginPath();
        ctx.arc(d.p.x + Math.cos(a) * 1.8, d.p.y - 2 + Math.sin(a) * 1.8, 1.5, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = '#ffb02e';
      ctx.beginPath();
      ctx.arc(d.p.x, d.p.y - 2, 1, 0, TAU);
      ctx.fill();
    }
  }
}

// ---------- airfield ----------

function asphalt(ctx: CanvasRenderingContext2D, pts: Vec2[], width: number, color: string): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const path = () => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  };
  ctx.strokeStyle = 'rgba(30, 60, 20, 0.25)';
  ctx.lineWidth = width + 8;
  ctx.translate(0, 3);
  path();
  ctx.stroke();
  ctx.translate(0, -3);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = width + 5;
  path();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  path();
  ctx.stroke();
  ctx.restore();
}

export function drawAirfield(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
  const N = GROUND_NODES;
  const rs = islandToWorld(0.05, 0.27);
  const re = islandToWorld(0.95, 0.27);
  const len = Math.hypot(re.x - rs.x, re.y - rs.y);
  const d = { x: (re.x - rs.x) / len, y: (re.y - rs.y) / len };
  const n = { x: -d.y, y: d.x };
  const at = (u: number, off = 0) => {
    const p = islandToWorld(u, 0.27);
    return { x: p.x + n.x * off, y: p.y + n.y * off };
  };

  const hasIslandArt = Boolean(assets.get('island_airport'));

  if (!hasIslandArt) {
    // Fallback procedural apron, taxiways, and runway asphalt
    const apron = islandRect(0.16, 0.56, 0.84, 0.85);
    const ag = ctx.createLinearGradient(0, apron[0].y, 0, apron[2].y);
    ag.addColorStop(0, '#b3bfcc');
    ag.addColorStop(1, '#94a3b4');
    ctx.save();
    ctx.fillStyle = ag;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    polyPath(ctx, apron);
    ctx.fill();
    ctx.stroke();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let u = 0.2; u < 0.84; u += 0.06) {
      const a = islandToWorld(u, 0.56);
      const b = islandToWorld(u, 0.85);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    for (const v of [0.64, 0.74]) {
      const a = islandToWorld(0.16, v);
      const b = islandToWorld(0.84, v);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.restore();

    const taxiColor = '#5a6475';
    asphalt(ctx, [N.C1.pos, N.C4.pos], 16, taxiColor);
    for (const k of ['1', '2', '3', '4']) asphalt(ctx, [N[`RWY_C${k}`].pos, N[`C${k}`].pos], 14, taxiColor);

    ctx.save();
    ctx.strokeStyle = '#ffd659';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(N.C1.pos.x, N.C1.pos.y);
    ctx.lineTo(N.C4.pos.x, N.C4.pos.y);
    for (const [a, b] of [
      ['RWY_C1', 'C1'],
      ['RWY_C2', 'C2'],
      ['RWY_C3', 'C3'],
      ['RWY_C4', 'C4'],
      ['TX_G1', 'G1'],
      ['TX_G2', 'G2'],
      ['TX_G3', 'G3'],
      ['TX_G4', 'G4'],
    ]) {
      ctx.moveTo(N[a].pos.x, N[a].pos.y);
      ctx.lineTo(N[b].pos.x, N[b].pos.y);
    }
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#5ab4ff';
    for (let u = 0.17; u < 0.85; u += 0.045) {
      for (const v of [0.47, 0.53]) {
        const p = islandToWorld(u, v);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.6, 0, TAU);
        ctx.fill();
      }
    }

    asphalt(ctx, [rs, re], 34, '#6c7484');
    asphalt(ctx, [rs, re], 28, '#414956');
    const bar = (u: number, off: number, length: number, width: number) => {
      const c = at(u, off);
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(c.x - (d.x * length) / 2, c.y - (d.y * length) / 2);
      ctx.lineTo(c.x + (d.x * length) / 2, c.y + (d.y * length) / 2);
      ctx.stroke();
    };

    ctx.save();
    ctx.strokeStyle = 'rgba(248, 251, 255, 0.9)';
    ctx.lineCap = 'butt';
    for (const off of [-11.5, 11.5]) {
      const a = at(0.06, off);
      const b = at(0.94, off);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const [uKeys, uTdz] of [
      [0.062, 0.135],
      [0.938, 0.865],
    ]) {
      for (const off of [-9, -6, -3, 3, 6, 9]) bar(uKeys, off, 11, 1.8);
      for (const off of [-6, 6]) bar(uTdz, off, 12, 2.6);
    }
    ctx.lineWidth = 2.4;
    ctx.setLineDash([14, 12]);
    const c0 = at(0.17);
    const c1 = at(0.83);
    ctx.beginPath();
    ctx.moveTo(c0.x, c0.y);
    ctx.lineTo(c1.x, c1.y);
    ctx.stroke();
    ctx.restore();
  }

  // Runway designation numbers (crisp operational overlay on active end)
  const rec = state.wind.recommendedRunway;
  for (const [u, text] of [
    [0.108, '09'],
    [0.892, '27'],
  ] as const) {
    const p = at(u);
    const active = rec === text;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(RUNWAY_HEADING_09);
    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(30, 34, 42, 0.85)';
    ctx.strokeText(text, 0, 0);
    if (active) {
      ctx.shadowColor = '#ffe875';
      ctx.shadowBlur = 10 + Math.sin(t * 4) * 4;
    }
    ctx.fillStyle = active ? '#ffe875' : 'rgba(255, 255, 255, 0.88)';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  // Runway edge lights + green threshold + chasing rabbit approach lights on active end
  if (!hasIslandArt) {
    for (let u = 0.07; u <= 0.931; u += 0.045) {
      for (const off of [-15.5, 15.5]) {
        const p = at(u, off);
        ctx.fillStyle = '#fff4c2';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.7, 0, TAU);
        ctx.fill();
      }
    }
  }
  const activeEnd = rec === '09' ? 0.05 : 0.95;
  const outward = rec === '09' ? -1 : 1;
  for (const off of [-12, -6, 0, 6, 12]) {
    const p = at(activeEnd, off);
    ctx.save();
    ctx.fillStyle = '#7dff9a';
    ctx.shadowColor = '#5dff82';
    ctx.shadowBlur = 5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  const rabbit = Math.floor(t * 8) % 6;
  for (let i = 0; i < 5; i++) {
    const p = at(activeEnd + outward * (0.015 + i * 0.014));
    const lit = 4 - i === rabbit;
    ctx.save();
    ctx.fillStyle = lit ? '#ffffff' : 'rgba(255, 240, 170, 0.55)';
    if (lit) {
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, lit ? 3.2 : 1.9, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Pulsing amber Hold-short markings
  const holdPulse = 0.72 + 0.28 * Math.sin(t * 3.5);
  for (const hId of ['HOLD_09', 'HOLD_27'] as const) {
    const hp = N[hId].pos;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 210, 64, ${holdPulse})`;
    ctx.lineWidth = 1.8;
    const lines: [number, number[]][] = [
      [-3, []],
      [-0.5, []],
      [2, [2.5, 2]],
      [4.5, [2.5, 2]],
    ];
    for (const [dy, dash] of lines) {
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(hp.x - 10, hp.y + dy);
      ctx.lineTo(hp.x + 10, hp.y + dy);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawWindsock(ctx, islandToWorld(0.06, 0.40), state.wind.directionDeg, t);
}

function drawWindsock(ctx: CanvasRenderingContext2D, pos: Vec2, windDirDeg: number, t: number): void {
  // Wind 090° blows east→west: sock streams left (-1); 270° streams right (+1)
  const dir = Math.cos(((windDirDeg - 90) * Math.PI) / 180) >= 0 ? -1 : 1;
  const sockImg = assets.get('prop_windsock');
  if (sockImg) {
    const w = 36;
    const h = w * (sockImg.naturalHeight / sockImg.naturalWidth);
    const anchorX = w * 0.12;
    const anchorY = h * 0.96;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.fillStyle = 'rgba(30, 60, 20, 0.25)';
    ctx.beginPath();
    ctx.ellipse(dir * 9, 1, 13, 3.2, 0, 0, TAU);
    ctx.fill();
    ctx.scale(dir, 1);
    ctx.rotate(Math.sin(t * 5.2) * 0.03);
    ctx.drawImage(sockImg, -anchorX, -anchorY, w, h);
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.fillStyle = 'rgba(30, 60, 20, 0.25)';
  ctx.beginPath();
  ctx.ellipse(dir * 8, 1, 14, 3, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#e8eef6';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 5, 2.2, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -26);
  ctx.stroke();

  // Segmented sock, each ring lags the one before for a wavy flutter
  const segs = 4;
  for (let i = 0; i < segs; i++) {
    const x0 = (dir * i * 18) / segs;
    const x1 = (dir * (i + 1) * 18) / segs;
    const w0 = Math.sin(t * 7 - i * 0.9) * (i * 0.8);
    const w1 = Math.sin(t * 7 - (i + 1) * 0.9) * ((i + 1) * 0.8);
    const h0 = 4.2 - i * 0.5;
    const h1 = 4.2 - (i + 1) * 0.5;
    ctx.fillStyle = i % 2 === 0 ? '#ff6a3d' : '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0, -24 - h0 + w0 * 0.5);
    ctx.lineTo(x1, -24 - h1 + w1 * 0.5);
    ctx.lineTo(x1, -24 + h1 + w1 * 0.5);
    ctx.lineTo(x0, -24 + h0 + w0 * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- terminal & gates ----------

export function drawTerminal(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
  const tilt = (-4.5 * Math.PI) / 180;
  const gateU: Record<string, number> = { G1: 0.2, G2: 0.4, G3: 0.6, G4: 0.8 };
  const hasIslandArt = Boolean(assets.get('island_airport'));

  // Gate stands + jetbridges + turnaround rings
  for (const gid of GATE_ORDER) {
    const gate = state.gates[gid];
    const info = AIRLINES[gate.airline];
    const u = gateU[gid];
    const p = gate.pos;
    ctx.save();

    if (!hasIslandArt || gate.occupiedBy || gate.reservedBy) {
      ctx.fillStyle = gate.occupiedBy ? `${info.color}4d` : gate.reservedBy ? `${info.color}2a` : `${info.color}22`;
      ctx.strokeStyle = gate.occupiedBy ? info.color : `${info.color}aa`;
      ctx.lineWidth = hasIslandArt ? 2.5 : 3;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 24, 12.5, tilt, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    if (!hasIslandArt) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x - 6, p.y + 8.5);
      ctx.lineTo(p.x + 6, p.y + 8);
      ctx.stroke();
    }

    if (hasIslandArt) {
      const jbImg = assets.get('prop_jetbridge');
      if (jbImg) {
        const jPos = islandToWorld(u + 0.048, 0.77);
        const jw = 46;
        const jh = jw * (jbImg.naturalHeight / jbImg.naturalWidth);
        ctx.drawImage(jbImg, jPos.x - jw * 0.5, jPos.y - jh * 0.52, jw, jh);
      }
    }

    if (gate.occupiedBy) {
      const plane = state.flights.find((f) => f.id === gate.occupiedBy);
      if (plane && plane.phase === 'TURNAROUND') {
        const pct = Math.min(1, plane.phaseTimer / plane.phaseDuration);
        ctx.strokeStyle = 'rgba(42, 34, 29, 0.35)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(p.x, p.y - 6, 28, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = '#ffe96b';
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(p.x, p.y - 6, 28, -Math.PI / 2, -Math.PI / 2 + pct * TAU);
        ctx.stroke();
        drawServiceCart(ctx, islandToWorld(u + 0.055, 0.71), t, info.color);
      }
    }
    ctx.restore();
  }

  if (!hasIslandArt) {
    // Fallback procedural Terminal building & jetbridges
    const tl = islandToWorld(0.18, 0.82);
    const tr = islandToWorld(0.82, 0.82);
    const br = islandToWorld(0.82, 0.94);
    const bl = islandToWorld(0.18, 0.94);
    const H = 16;

    ctx.fillStyle = 'rgba(30, 60, 20, 0.22)';
    polyPath(ctx, [
      { x: bl.x - 2, y: bl.y + 2 },
      { x: br.x + 8, y: br.y + 2 },
      { x: br.x + 14, y: br.y + 8 },
      { x: bl.x + 4, y: bl.y + 8 },
    ]);
    ctx.fill();

    const wall = ctx.createLinearGradient(0, tl.y - H, 0, bl.y);
    wall.addColorStop(0, '#eef4fb');
    wall.addColorStop(1, '#c9d7e6');
    ctx.fillStyle = wall;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    polyPath(ctx, [bl, br, { x: tr.x, y: tr.y - H }, { x: tl.x, y: tl.y - H }]);
    ctx.fill();
    ctx.stroke();

    const lerp = (a: Vec2, b: Vec2, k: number) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
    const gTop = (k: number) => {
      const p = lerp(bl, br, k);
      return { x: p.x, y: p.y - H + 2 };
    };
    const gBot = (k: number) => {
      const p = lerp(bl, br, k);
      return { x: p.x, y: p.y - 3 };
    };
    ctx.save();
    polyPath(ctx, [gTop(0.03), gTop(0.97), gBot(0.97), gBot(0.03)]);
    const glass = ctx.createLinearGradient(0, bl.y - H, 0, bl.y);
    glass.addColorStop(0, '#8fd8ff');
    glass.addColorStop(1, '#3f8fd0');
    ctx.fillStyle = glass;
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 6;
    const sweep = ((t * 0.12) % 1.4) - 0.2;
    for (const k of [sweep, sweep + 0.05]) {
      const p = gBot(k);
      ctx.beginPath();
      ctx.moveTo(p.x - 4, p.y + 3);
      ctx.lineTo(p.x + 6, p.y - 14);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(42, 60, 90, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0.03; k <= 0.97; k += 0.047) {
      const a = gTop(k);
      const b = gBot(k);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.restore();

    const roof = ctx.createLinearGradient(0, tl.y - H, 0, bl.y - H);
    roof.addColorStop(0, '#dbe6f2');
    roof.addColorStop(1, '#aebfd3');
    ctx.fillStyle = roof;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    polyPath(ctx, [
      { x: tl.x - 4, y: tl.y - H },
      { x: tr.x + 4, y: tr.y - H },
      { x: br.x + 2, y: br.y - H - 2 },
      { x: bl.x - 2, y: bl.y - H - 2 },
    ]);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tl.x - 1, tl.y - H + 2);
    ctx.lineTo(tr.x + 1, tr.y - H + 2);
    ctx.stroke();
    for (const u of [0.33, 0.5, 0.67]) {
      const p = islandToWorld(u, 0.9);
      ctx.fillStyle = '#c3cfdc';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(p.x - 6, p.y - H - 8, 12, 6, 1.5);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.translate(p.x, p.y - H - 5);
      ctx.rotate(t * 6);
      ctx.strokeStyle = '#6b7a8c';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-2, 0);
      ctx.lineTo(2, 0);
      ctx.moveTo(0, -2);
      ctx.lineTo(0, 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const gid of GATE_ORDER) {
      const u = gateU[gid];
      const a = islandToWorld(u + 0.045, 0.83);
      const b = islandToWorld(u + 0.045, 0.71);
      ctx.save();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 16);
      ctx.lineTo(b.x, b.y - 7);
      ctx.stroke();
      ctx.strokeStyle = '#e3e9f1';
      ctx.lineWidth = 6.5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(110, 200, 255, 0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y - 7);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.fillStyle = '#9aa8b8';
      ctx.beginPath();
      ctx.arc(b.x, b.y - 7, 4, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Gate badges along the apron/terminal edge
  for (const gid of GATE_ORDER) {
    const gate = state.gates[gid];
    const u = gateU[gid];
    const bp = islandToWorld(u, hasIslandArt ? 0.84 : 0.88);
    ctx.save();
    ctx.translate(bp.x, bp.y - (hasIslandArt ? 4 : 15));
    ctx.fillStyle = 'rgba(42, 34, 29, 0.3)';
    ctx.beginPath();
    ctx.roundRect(-17, -7, 36, 19, 6);
    ctx.fill();
    ctx.fillStyle = gate.color;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-18, -10, 36, 19, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.roundRect(-15, -8, 30, 5, 3);
    ctx.fill();
    ctx.fillStyle = '#1f1b18';
    ctx.font = `bold 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gid, 0, 0.5);
    ctx.restore();
  }
}

/** Tiny baggage tug that shuttles beside a plane during turnaround. */
function drawServiceCart(ctx: CanvasRenderingContext2D, pos: Vec2, t: number, color: string): void {
  const k = Math.sin(t * 1.3 + pos.x * 0.01);
  const cartImg = assets.get('prop_service_cart');
  if (cartImg) {
    const w = 34;
    const h = w * (cartImg.naturalHeight / cartImg.naturalWidth);
    const x = pos.x + k * 6;
    const y = pos.y - k * 1.4;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k >= 0 ? -1 : 1, 1);
    ctx.fillStyle = 'rgba(20, 35, 50, 0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 2, 13, 3.5, 0, 0, TAU);
    ctx.fill();
    ctx.drawImage(cartImg, -w / 2, -h * 0.85, w, h);
    ctx.restore();
    return;
  }

  const x = pos.x + k * 6;
  const y = pos.y + 6 - k * 0.5;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k > 0 ? 1 : -1, 1);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.fillStyle = '#ffd24d';
  ctx.beginPath();
  ctx.roundRect(-7, -7, 9, 6, 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(-16, -6, 8, 5, 1.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#6ec8ff';
  ctx.fillRect(-4, -6, 4, 2.5);
  ctx.fillStyle = OUTLINE;
  for (const wx of [-14, -10, -5, 0]) {
    ctx.beginPath();
    ctx.arc(wx, 0, 1.6, 0, TAU);
    ctx.fill();
  }
  if (Math.floor(t * 4) % 2 === 0) {
    ctx.fillStyle = '#ff9d2e';
    ctx.beginPath();
    ctx.arc(-3, -8.5, 1.4, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---------- towers & flora ----------

function drawRoundTree(ctx: CanvasRenderingContext2D, p: Vec2, t: number, s = 1): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(s, s);
  ctx.fillStyle = 'rgba(30, 60, 20, 0.28)';
  ctx.beginPath();
  ctx.ellipse(4, 3, 13, 4, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.4;
  ctx.fillStyle = '#8b5a2b';
  ctx.beginPath();
  ctx.roundRect(-3, -8, 6, 12, 2);
  ctx.fill();
  ctx.stroke();
  ctx.rotate(Math.sin(t * 1.5 + p.x) * 0.03);
  const g = ctx.createRadialGradient(-5, -22, 2, 0, -16, 16);
  g.addColorStop(0, '#7fdc6f');
  g.addColorStop(1, '#3d9f47');
  outlinedPuffs(
    ctx,
    [
      [0, -17, 12],
      [-8, -11, 7],
      [8, -11, 7],
    ],
    g,
    2.4,
  );
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(-4, -23, 4.5, 2.6, -0.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ff6b6b';
  for (const [fx, fy] of [
    [5, -19],
    [-6, -12],
    [3, -10],
  ]) {
    ctx.beginPath();
    ctx.arc(fx, fy, 1.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawPalm(ctx: CanvasRenderingContext2D, p: Vec2, t: number, lean: number): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.fillStyle = 'rgba(30, 60, 20, 0.25)';
  ctx.beginPath();
  ctx.ellipse(lean * 10, 3, 14, 4, 0, 0, TAU);
  ctx.fill();
  // curved trunk
  const topX = lean * 8;
  const topY = -30;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(lean * 1, -16, topX, topY);
  ctx.stroke();
  ctx.strokeStyle = '#b98550';
  ctx.lineWidth = 3.8;
  ctx.stroke();
  ctx.strokeStyle = '#8f6136';
  ctx.lineWidth = 1;
  for (let i = 1; i < 5; i++) {
    const k = i / 5;
    const x = lean * 1 * 2 * k * (1 - k) + topX * k * k;
    const y = -16 * 2 * k * (1 - k) + topY * k * k;
    ctx.beginPath();
    ctx.moveTo(x - 2, y);
    ctx.lineTo(x + 2, y + 1);
    ctx.stroke();
  }
  // fronds
  ctx.translate(topX, topY);
  const sway = Math.sin(t * 1.8 + p.x) * 0.08;
  ctx.lineWidth = 2;
  ctx.strokeStyle = OUTLINE;
  for (const a of [-2.7, -2.0, -1.2, -0.5, 0.2]) {
    const ang = a + sway;
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = a < -1.5 ? '#4cb852' : '#5fcf62';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(8, -6, 17, 3);
    ctx.quadraticCurveTo(8, 1, 0, 0);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#7a4d2a';
  ctx.beginPath();
  ctx.arc(-1.5, 2, 2, 0, TAU);
  ctx.arc(2, 2.5, 2, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function drawTowersAndFlora(ctx: CanvasRenderingContext2D, t: number): void {
  if (assets.get('island_airport')) {
    const treesImg = assets.get('prop_trees');
    if (treesImg) {
      const p = islandToWorld(0.37, 0.13);
      const w = 66;
      const h = w * (treesImg.naturalHeight / treesImg.naturalWidth);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.sin(t * 1.4) * 0.02);
      ctx.drawImage(treesImg, -w * 0.5, -h * 0.92, w, h);
      ctx.restore();
    }

    const towerImg = assets.get('prop_control_tower');
    if (towerImg) {
      const p = islandToWorld(0.53, 0.14);
      const w = 64;
      const h = w * (towerImg.naturalHeight / towerImg.naturalWidth);
      const anchorX = w * 0.38;
      const anchorY = h * 0.98;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(30, 60, 20, 0.24)';
      ctx.beginPath();
      ctx.ellipse(6, 2, 26, 6, 0, 0, TAU);
      ctx.fill();
      ctx.drawImage(towerImg, -anchorX, -anchorY, w, h);

      // Pulsing red aviation beacon at antenna tip
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      const bx = w * 0.14;
      const by = -h * 0.94;
      const glow = ctx.createRadialGradient(bx, by, 0, bx, by, 13);
      glow.addColorStop(0, `rgba(255, 85, 75, ${0.68 * pulse})`);
      glow.addColorStop(1, 'rgba(255, 85, 75, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(bx, by, 13, 0, TAU);
      ctx.fill();
      ctx.fillStyle = pulse > 0.5 ? '#ff5a50' : '#b8433d';
      ctx.beginPath();
      ctx.arc(bx, by, 2.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    const beaconImg = assets.get('prop_beacon_tower');
    if (beaconImg) {
      const p = islandToWorld(0.91, 0.43);
      const w = 44;
      const h = w * (beaconImg.naturalHeight / beaconImg.naturalWidth);
      const anchorX = w * 0.49;
      const anchorY = h * 0.98;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(30, 60, 20, 0.24)';
      ctx.beginPath();
      ctx.ellipse(3, 2, 16, 5, 0, 0, TAU);
      ctx.fill();
      ctx.drawImage(beaconImg, -anchorX, -anchorY, w, h);

      // Blinking beacon inside lantern glass
      const on = (t * 1.1) % 1 < 0.55;
      const bx = w * 0.01;
      const by = -h * 0.72;
      if (on) {
        const glow = ctx.createRadialGradient(bx, by, 0, bx, by, 12);
        glow.addColorStop(0, 'rgba(255, 110, 80, 0.65)');
        glow.addColorStop(1, 'rgba(255, 110, 80, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(bx, by, 12, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    const bushImg = assets.get('prop_bush');
    if (bushImg) {
      const w = 40;
      const h = w * (bushImg.naturalHeight / bushImg.naturalWidth);
      for (const p of [islandToWorld(0.24, 0.96), islandToWorld(0.79, 0.95)]) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.drawImage(bushImg, -w * 0.5, -h * 0.85, w, h);
        ctx.restore();
      }
    }
    return;
  }

  drawRoundTree(ctx, islandToWorld(0.32, 0.11), t);
  drawRoundTree(ctx, islandToWorld(0.37, 0.13), t, 0.9);
  drawRoundTree(ctx, islandToWorld(0.09, 0.8), t, 0.95);
  drawPalm(ctx, islandToWorld(0.05, 0.7), t, -1);
  drawPalm(ctx, islandToWorld(0.13, 0.78), t, 0.6);
  drawPalm(ctx, islandToWorld(0.96, 0.58), t, 1);
  drawRoundTree(ctx, islandToWorld(0.92, 0.66), t, 0.85);
  drawPalm(ctx, islandToWorld(0.985, 0.9), t, 1);
  drawPalm(ctx, islandToWorld(0.02, 0.06), t, -1);

  drawControlTower(ctx, islandToWorld(0.76, 0.11), t);
  drawSubTower(ctx, islandToWorld(0.89, 0.52), t);
}

function drawControlTower(ctx: CanvasRenderingContext2D, p: Vec2, t: number): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.strokeStyle = OUTLINE;
  ctx.lineJoin = 'round';

  ctx.fillStyle = 'rgba(30, 60, 20, 0.25)';
  ctx.beginPath();
  ctx.ellipse(-6, 2, 36, 6, 0, 0, TAU);
  ctx.fill();

  // Side building with windows & door
  ctx.lineWidth = 3;
  const sb = ctx.createLinearGradient(0, -22, 0, 0);
  sb.addColorStop(0, '#fffaf0');
  sb.addColorStop(1, '#f0dfc3');
  ctx.fillStyle = sb;
  ctx.beginPath();
  ctx.roundRect(-36, -22, 28, 22, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#6ec8ff';
  ctx.lineWidth = 1.4;
  for (const wx of [-32, -25]) {
    ctx.beginPath();
    ctx.roundRect(wx, -16, 5, 5, 1);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#c0784a';
  ctx.beginPath();
  ctx.roundRect(-17, -10, 6, 10, 1.5);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.fillStyle = '#e85d56';
  ctx.beginPath();
  ctx.moveTo(-40, -21);
  ctx.lineTo(-22, -34);
  ctx.lineTo(-4, -21);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(-36, -22);
  ctx.lineTo(-22, -32);
  ctx.lineTo(-24, -27);
  ctx.closePath();
  ctx.fill();

  // Rotating radar dish on the roof ridge
  ctx.save();
  ctx.translate(-22, -36);
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(0, -4);
  ctx.stroke();
  const sweep = Math.cos(t * 2.2);
  ctx.fillStyle = '#f4f7fb';
  ctx.beginPath();
  ctx.ellipse(0, -6, 7 * Math.abs(sweep) + 1.2, 3.2, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Shaft with band
  ctx.lineWidth = 3;
  const sh = ctx.createLinearGradient(-10, 0, 10, 0);
  sh.addColorStop(0, '#fffdf7');
  sh.addColorStop(1, '#e8d8bf');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.moveTo(-10, 0);
  ctx.lineTo(10, 0);
  ctx.lineTo(7, -46);
  ctx.lineTo(-7, -46);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e85d56';
  ctx.beginPath();
  ctx.moveTo(-8.3, -22);
  ctx.lineTo(8.3, -22);
  ctx.lineTo(7.8, -29);
  ctx.lineTo(-7.8, -29);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#6ec8ff';
  ctx.beginPath();
  ctx.roundRect(-2, -16, 4, 6, 1);
  ctx.roundRect(-2, -40, 4, 6, 1);
  ctx.fill();

  // Glass cab with mullions & sheen
  ctx.lineWidth = 3;
  ctx.fillStyle = '#dfe8f2';
  ctx.beginPath();
  ctx.roundRect(-16, -49, 32, 5, 2);
  ctx.fill();
  ctx.stroke();
  const cab = ctx.createLinearGradient(0, -64, 0, -49);
  cab.addColorStop(0, '#b6ecff');
  cab.addColorStop(1, '#4fa8e0');
  ctx.fillStyle = cab;
  ctx.beginPath();
  ctx.moveTo(-15, -49);
  ctx.lineTo(15, -49);
  ctx.lineTo(17, -63);
  ctx.lineTo(-17, -63);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(42, 60, 90, 0.6)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const mx of [-8, 0, 8]) {
    ctx.moveTo(mx, -49);
    ctx.lineTo(mx * 1.12, -63);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-12, -52);
  ctx.lineTo(-9, -61);
  ctx.stroke();

  // Roof, antenna & beacon
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3;
  ctx.fillStyle = '#e85d56';
  ctx.beginPath();
  ctx.moveTo(-20, -63);
  ctx.lineTo(20, -63);
  ctx.lineTo(0, -75);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, -75);
  ctx.lineTo(0, -84);
  ctx.moveTo(-3, -80);
  ctx.lineTo(3, -80);
  ctx.stroke();
  const pulse = 0.5 + 0.5 * Math.sin(t * 5);
  const glow = ctx.createRadialGradient(0, -86, 0, 0, -86, 14);
  glow.addColorStop(0, `rgba(255, 90, 80, ${0.55 * pulse})`);
  glow.addColorStop(1, 'rgba(255, 90, 80, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, -86, 14, 0, TAU);
  ctx.fill();
  ctx.fillStyle = pulse > 0.5 ? '#ff5a50' : '#b8433d';
  ctx.beginPath();
  ctx.arc(0, -86, 2.8, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSubTower(ctx: CanvasRenderingContext2D, p: Vec2, t: number): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.strokeStyle = OUTLINE;
  ctx.fillStyle = 'rgba(30, 60, 20, 0.25)';
  ctx.beginPath();
  ctx.ellipse(4, 2, 14, 4, 0, 0, TAU);
  ctx.fill();
  ctx.lineWidth = 2.8;
  // Checkered red/white mast
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#fff5e4' : '#e85d56';
    ctx.fillRect(-7, -34 + i * 8.5, 14, 8.5);
  }
  ctx.strokeRect(-7, -34, 14, 34);
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(2, -34, 5, 34);
  // Cab
  ctx.fillStyle = '#78d3ff';
  ctx.beginPath();
  ctx.roundRect(-10, -45, 20, 11, 3);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-6, -37);
  ctx.lineTo(-4, -43);
  ctx.stroke();
  const on = (t * 1.1) % 1 < 0.5;
  ctx.fillStyle = on ? '#ff5a50' : '#a33c36';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, -48, 2.4, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// ---------- weather ----------

export function drawThundercloud(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
  const tc = state.thundercloud;
  const flash = Math.sin(t * 9) > 0.2;
  ctx.save();
  ctx.translate(tc.pos.x, tc.pos.y);

  // Hazard zone
  ctx.fillStyle = flash ? 'rgba(120, 130, 190, 0.32)' : 'rgba(72, 82, 128, 0.25)';
  ctx.strokeStyle = 'rgba(255, 224, 90, 0.7)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([8, 6]);
  ctx.lineDashOffset = -t * 10;
  ctx.beginPath();
  ctx.arc(0, 12, tc.radius * 0.72, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  // Rain
  ctx.strokeStyle = 'rgba(190, 215, 255, 0.7)';
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const x = -36 + i * 6 + Math.sin(i * 12.9) * 3;
    const y = 14 + ((t * 70 + i * 23) % 40);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 3, y + 7);
    ctx.stroke();
  }

  const tcImg = assets.get('vfx_thundercloud');
  if (tcImg) {
    const w = 108;
    const h = w * (tcImg.naturalHeight / tcImg.naturalWidth);
    const bob = Math.sin(t * 2.5) * 2.5;
    if (flash) {
      ctx.save();
      ctx.shadowColor = '#fff08a';
      ctx.shadowBlur = 18;
      ctx.drawImage(tcImg, -w / 2, 8 - h / 2 + bob, w, h);
      ctx.restore();
    } else {
      ctx.drawImage(tcImg, -w / 2, 8 - h / 2 + bob, w, h);
    }

    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(30, 24, 18, 0.85)';
    ctx.strokeText(`⚡雷雨雲 (${Math.ceil(tc.timer)}s)`, 0, -48);
    ctx.fillStyle = '#ffe87a';
    ctx.fillText(`⚡雷雨雲 (${Math.ceil(tc.timer)}s)`, 0, -48);
    ctx.restore();
    return;
  }

  // Fallback procedural storm cloud
  const shape: [number, number, number][] = [
    [-28, 6, 22],
    [-4, -8, 28],
    [24, 0, 24],
    [42, 12, 16],
  ];
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3;
  const g = ctx.createLinearGradient(0, -36, 0, 30);
  g.addColorStop(0, flash ? '#9aa6c8' : '#7a87a8');
  g.addColorStop(1, '#414a63');
  outlinedPuffs(ctx, shape, g, 3);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  puffs(ctx, [
    [-10, -20, 11],
    [18, -10, 8],
  ]);
  ctx.fill();

  // Grumpy face
  ctx.strokeStyle = '#1e1b18';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-12, -6);
  ctx.lineTo(-5, -3);
  ctx.moveTo(12, -6);
  ctx.lineTo(5, -3);
  ctx.stroke();
  ctx.fillStyle = '#1e1b18';
  ctx.beginPath();
  ctx.arc(-8, 1, 2, 0, TAU);
  ctx.arc(8, 1, 2, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 11, 4, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();

  if (flash) {
    ctx.fillStyle = '#ffe54d';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#fff3a0';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(14, 18);
    ctx.lineTo(5, 34);
    ctx.lineTo(15, 34);
    ctx.lineTo(8, 52);
    ctx.lineTo(25, 29);
    ctx.lineTo(16, 29);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
  }

  ctx.font = `bold 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(30, 24, 18, 0.85)';
  ctx.strokeText(`⚡雷雨雲 (${Math.ceil(tc.timer)}s)`, 0, -42);
  ctx.fillStyle = '#ffe87a';
  ctx.fillText(`⚡雷雨雲 (${Math.ceil(tc.timer)}s)`, 0, -42);
  ctx.restore();
}
