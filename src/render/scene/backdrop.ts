// 背景圖層：天空、太陽、海面、雲朵與船隻。
import { WORLD_HEIGHT, WORLD_WIDTH } from '../../game/map';
import { assets, AssetKey } from '../assets';
import { OUTLINE, TAU, puffs } from './common';
import { horizonY, SPARKLES, WAVES } from './layout';

function star4(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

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
