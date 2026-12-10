// 控制塔台與副塔台。
import { Vec2 } from '../../game/types';
import { OUTLINE, TAU } from './common';

export function drawControlTower(ctx: CanvasRenderingContext2D, p: Vec2, t: number): void {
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

export function drawSubTower(ctx: CanvasRenderingContext2D, p: Vec2, t: number): void {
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
