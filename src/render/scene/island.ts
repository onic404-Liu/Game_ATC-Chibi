// 島嶼地形與草地裝飾。
import { ISLAND_PLACEMENT } from '../../game/map';
import { Vec2 } from '../../game/types';
import { assets } from '../assets';
import { OUTLINE, TAU, islandRect, polyPath } from './common';
import { GRASS_DECOR } from './layout';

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
