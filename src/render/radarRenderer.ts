import { AIRLINES, WORLD_HEIGHT, WORLD_WIDTH } from '../game/map';
import { Flight, GameState } from '../game/types';

const RADAR_CSS_SIZE = 112;

/** 光點在雷達畫布內的位置（CSS 像素，畫面與點擊判定共用）。 */
function blipPosition(f: Flight): { x: number; y: number } {
  const cx = RADAR_CSS_SIZE / 2;
  const cy = RADAR_CSS_SIZE / 2;
  const r = RADAR_CSS_SIZE / 2 - 4;
  if (f.phase === 'RADAR_INBOUND') {
    const distFrac = 0.55 + Math.min(1, f.radarTimer / 12) * 0.38;
    return { x: cx + Math.cos(f.radarAngle) * r * distFrac, y: cy + Math.sin(f.radarAngle) * r * distFrac };
  }
  const nx = (f.pos.x - WORLD_WIDTH * 0.5) / (WORLD_WIDTH * 0.65);
  const ny = (f.pos.y - WORLD_HEIGHT * 0.52) / (WORLD_HEIGHT * 0.65);
  return { x: cx + nx * r * 0.62, y: cy + ny * r * 0.62 };
}

/** 點雷達選機：回傳點擊位置 14 像素內最近的班機（雷達畫布是 112x112 CSS 像素，經舞台縮放後以比例換算）。 */
export function hitTestRadar(canvas: HTMLCanvasElement, clientX: number, clientY: number, state: GameState): Flight | null {
  const rect = canvas.getBoundingClientRect();
  const px = ((clientX - rect.left) / rect.width) * RADAR_CSS_SIZE;
  const py = ((clientY - rect.top) / rect.height) * RADAR_CSS_SIZE;
  let best: Flight | null = null;
  let bestDist = 14;
  for (const f of state.flights) {
    if (f.phase === 'COMPLETED') continue;
    const b = blipPosition(f);
    const d = Math.hypot(b.x - px, b.y - py);
    if (d < bestDist) {
      bestDist = d;
      best = f;
    }
  }
  return best;
}

export function renderSectorRadar(canvas: HTMLCanvasElement, state: GameState, nowSec: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = window.devicePixelRatio || 1;
  const cssSize = RADAR_CSS_SIZE;
  if (canvas.width !== cssSize * dpr) {
    canvas.width = cssSize * dpr;
    canvas.height = cssSize * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = cssSize / 2;
  const cy = cssSize / 2;
  const r = cssSize / 2 - 4;

  ctx.clearRect(0, 0, cssSize, cssSize);

  // Dark radar glass
  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
  grad.addColorStop(0, '#134e2a');
  grad.addColorStop(1, '#082716');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Concentric range rings & crosshairs
  ctx.strokeStyle = 'rgba(110, 245, 160, 0.25)';
  ctx.lineWidth = 1;
  for (const frac of [0.35, 0.68, 0.96]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx, cy + r);
  ctx.stroke();

  // Rotating radar sweep wedge
  const sweep = (nowSec * 1.6) % (Math.PI * 2);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r, sweep - 0.55, sweep);
  ctx.closePath();
  ctx.fillStyle = 'rgba(116, 255, 168, 0.16)';
  ctx.fill();

  ctx.strokeStyle = 'rgba(140, 255, 185, 0.7)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(sweep) * r, cy + Math.sin(sweep) * r);
  ctx.stroke();
  ctx.restore();

  // Center island runway tick
  ctx.strokeStyle = '#9effc5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy + 1);
  ctx.lineTo(cx + 8, cy - 1);
  ctx.stroke();

  // Thundercloud radar signature
  if (state.thundercloud.active) {
    ctx.fillStyle = 'rgba(255, 95, 95, 0.42)';
    ctx.beginPath();
    ctx.arc(cx + 22, cy - 5, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Aircraft blips
  for (const f of state.flights) {
    if (f.phase === 'COMPLETED') continue;
    const { x: bx, y: by } = blipPosition(f);

    const isSelected = state.selectedFlightId === f.id;
    const blipColor =
      f.special === 'SOS'
        ? '#ff5f5f'
        : f.special === 'VIP'
        ? '#ffd94d'
        : f.phase === 'RADAR_INBOUND'
        ? '#a8ff60'
        : AIRLINES[f.airline].color;

    ctx.fillStyle = blipColor;
    ctx.beginPath();
    ctx.arc(bx, by, isSelected ? 4 : 3, 0, Math.PI * 2);
    ctx.fill();

    if (isSelected || f.phase === 'RADAR_INBOUND') {
      ctx.strokeStyle = isSelected ? '#ffffff' : blipColor;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(bx, by, 6 + Math.sin(nowSec * 6) * 1.2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
