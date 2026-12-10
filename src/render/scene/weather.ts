// 雷雨雲特效。
import { GameState } from '../../game/types';
import { assets } from '../assets';
import { OUTLINE, FONT, TAU, puffs, outlinedPuffs } from './common';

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
