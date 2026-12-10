// 植栽（圓樹、棕櫚）與塔台、植栽的整體繪製入口。
import { islandToWorld } from '../../game/map';
import { Vec2 } from '../../game/types';
import { assets } from '../assets';
import { OUTLINE, TAU, outlinedPuffs } from './common';
import { drawControlTower, drawSubTower } from './towers';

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
