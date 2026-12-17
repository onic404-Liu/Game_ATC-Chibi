// 太空港繪圖器：沿用原版的遊戲邏輯、座標、點選與導引線，只換掉畫面（背景、港體、艦艇、特效）。
import { AIRLINES, HOLD_EXITS, WORLD_HEIGHT, WORLD_WIDTH } from '../../game/map';
import { describeOccupancy, runwayOccupancy } from '../../game/sim/airportResources';
import { specialMark } from '../../game/sim/special';
import { spaceify } from '../../theme/spaceText';
import { Flight, GameState, GateId } from '../../game/types';
import { IslandCanvasRenderer } from '../canvasRenderer';
import { drawBays, drawDeckLights, drawStationBase, drawStructures } from './station';
import { drawShip, SHIP_LENGTH } from './ships';
import { drawSpaceBackdrop } from './starfield';
import { P } from './plane';

export class SpaceRenderer extends IslandCanvasRenderer {
  private stationCache: HTMLCanvasElement | null = null;

  public override render(canvas: HTMLCanvasElement, state: GameState, nowSec: number, previewGate: GateId | null = null): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const box = canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.round(box.width * dpr));
    const targetH = Math.max(1, Math.round(box.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      this.stationCache = null;
    }
    if (!this.stationCache) {
      const c = document.createElement('canvas');
      c.width = targetW;
      c.height = targetH;
      const cctx = c.getContext('2d');
      if (cctx) {
        cctx.scale(targetW / WORLD_WIDTH, targetH / WORLD_HEIGHT);
        drawStationBase(cctx);
      }
      this.stationCache = c;
    }

    ctx.save();
    ctx.scale(targetW / WORLD_WIDTH, targetH / WORLD_HEIGHT);
    drawSpaceBackdrop(ctx, nowSec, state.wind, targetW, targetH);

    if (this.zoomMode === 'ZOOM_ISLAND') {
      const z = this.tuning.islandZoomScale;
      ctx.save();
      ctx.translate(575, 465);
      ctx.scale(z, z);
      ctx.translate(-575, -465);
    }

    // 港體（靜態底圖）＋會動的燈與停泊位
    ctx.drawImage(this.stationCache, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    drawDeckLights(ctx, nowSec);
    drawBays(ctx, state, nowSec);
    drawStructures(ctx, nowSec);
    this.drawDeckStatus(ctx, state);

    // 環軌待命航線、離軌點、選取艦艇的導引線
    this.drawHoldingPattern(ctx, nowSec);
    this.drawHoldExits(ctx, state, nowSec);
    this.drawSelectedFlightGuides(ctx, state, nowSec, previewGate);
    this.drawSmokes(ctx, state);

    const flights = state.flights
      .filter((f) => f.phase !== 'COMPLETED')
      .sort((a, b) => a.altitude - b.altitude || a.pos.y - b.pos.y);
    for (const f of flights) {
      const dim = this.isAuto?.(f) ?? false;
      if (dim) {
        ctx.save();
        ctx.globalAlpha = 0.45;
      }
      this.drawSpaceShip(ctx, f, f.id === state.selectedFlightId, nowSec);
      if (dim) ctx.restore();
    }

    if (state.thundercloud.active) this.drawIonStorm(ctx, state, nowSec);
    for (const f of flights) this.drawTag(ctx, f, f.id === state.selectedFlightId, nowSec);
    this.drawPopups(ctx, state);

    if (this.zoomMode === 'ZOOM_ISLAND') ctx.restore();
    ctx.restore();
  }

  /** 甲板使用狀態：只在有人占用時顯示一顆小標籤（不染色），告訴玩家誰在用、還要多久。 */
  private drawDeckStatus(ctx: CanvasRenderingContext2D, state: GameState): void {
    const busy = runwayOccupancy({ state }, '');
    if (!busy) return;
    const label = spaceify(`甲板占用：${describeOccupancy(busy)}`);
    const c = P(0.5, 0.19);
    ctx.save();
    ctx.font = 'bold 12px "Fredoka","Noto Sans TC",sans-serif';
    ctx.textAlign = 'center';
    const w = ctx.measureText(label).width + 18;
    ctx.fillStyle = 'rgba(10,18,48,0.88)';
    ctx.strokeStyle = busy.use === 'lineup' ? '#ffd23f' : '#6fd3ff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(c.x - w / 2, c.y - 34, w, 20, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8f3ff';
    ctx.fillText(label, c.x, c.y - 20);
    ctx.restore();
  }

  /** 離軌點：發光信標；預約中的艦艇頭上顯示「DECK・倒數秒」。 */
  private drawHoldExits(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
    const reserved = state.flights.filter((f) => f.phase === 'HOLDING' && f.pendingRunway);
    for (const rw of ['09', '27'] as const) {
      const { x, y } = HOLD_EXITS[rw].pos;
      const mine = reserved.some((f) => f.pendingRunway === rw);
      const left = rw === '27';
      ctx.save();
      const pulse = 0.5 + 0.5 * Math.sin(t * 4);
      const color = mine ? '#ffd23f' : '#ff8a5c';
      const g = ctx.createRadialGradient(x, y, 0, x, y, 22 + pulse * 5);
      g.addColorStop(0, mine ? 'rgba(255,210,63,0.55)' : 'rgba(255,138,92,0.45)');
      g.addColorStop(1, 'rgba(255,138,92,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(x, y, 8 + pulse * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = 'bold 11px "Fredoka","Noto Sans TC",sans-serif';
      ctx.textAlign = left ? 'right' : 'left';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(8,12,30,0.9)';
      ctx.fillStyle = '#fff2c0';
      const text = spaceify(`${rw} 離場點`);
      ctx.strokeText(text, x + (left ? -16 : 16), y - 14);
      ctx.fillText(text, x + (left ? -16 : 16), y - 14);
      ctx.restore();
    }
    for (const f of reserved) {
      const label = `DECK ${f.pendingRunway}・${Math.ceil(f.exitEtaSec ?? 0)}s`;
      ctx.save();
      ctx.font = 'bold 12px "Fredoka",sans-serif';
      ctx.textAlign = 'center';
      const tx = f.pos.x;
      const ty = f.pos.y - f.altitude * 16 - 50;
      const w = ctx.measureText(label).width + 12;
      ctx.fillStyle = 'rgba(255,238,170,0.95)';
      ctx.strokeStyle = '#a56a12';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(tx - w / 2, ty - 12, w, 17, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#5a3200';
      ctx.fillText(label, tx, ty + 1);
      ctx.restore();
    }
  }

  private modelScale(f: Flight): number {
    return f.model === 'DH8B' ? this.tuning.dh8bVisualScale : f.model === 'B777' ? this.tuning.b777VisualScale : this.tuning.b737VisualScale;
  }

  private drawSpaceShip(ctx: CanvasRenderingContext2D, f: Flight, selected: boolean, t: number): void {
    const info = AIRLINES[f.airline];
    const anim = this.animatePlane(f, t);
    const k = this.modelScale(f) * 1.3;
    const x = f.pos.x;
    const y = f.pos.y - f.altitude * 16 + anim.bob * 0.6;
    const len = SHIP_LENGTH[f.model] * k;

    // 地面光暈（取代影子）：離甲板越高越淡越大
    ctx.save();
    ctx.fillStyle = `rgba(90,170,255,${0.16 - Math.min(1, f.altitude) * 0.08})`;
    ctx.beginPath();
    ctx.ellipse(f.pos.x, f.pos.y + (f.altitude > 0.04 ? 9 : 4) * k, len * 0.6, len * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (selected) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * 0.7);
      ctx.strokeStyle = '#ffe552';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([9, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, len * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 緊急標記：SOS 紅閃、受損冒火星、緊急升空黃色頻閃
    if (f.special === 'SOS' || f.special === 'DMG') {
      const pulse = 0.4 + 0.6 * Math.abs(Math.sin(t * 6));
      ctx.save();
      ctx.strokeStyle = `rgba(255,72,72,${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, len * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (f.special === 'SCRAMBLE') {
      const on = Math.floor(t * 6) % 2 === 0;
      ctx.save();
      ctx.strokeStyle = on ? '#ffe14a' : 'rgba(255,225,74,0.25)';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(x, y, len * 0.66, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const moving = f.phase !== 'TURNAROUND' && f.phase !== 'TAXI_WAIT' && f.phase !== 'READY_DEP' && !f.isHoldingGround && !f.standby;
    const airborne = f.altitude >= 0.06;
    const speedy = airborne ? (f.speedMode === 'FAST' ? 1.3 : f.speedMode === 'SLOW' ? 0.5 : 0.85) : f.phase === 'TAKEOFF_ROLL' ? 1.2 : f.phase === 'LANDING_ROLL' ? 0.5 : 0.28;
    const thrust = moving ? speedy : f.phase === 'READY_DEP' || f.phase === 'TAXI_WAIT' ? 0.12 : 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(f.heading + Math.max(-0.25, Math.min(0.25, f.bankAngle * 0.3)));
    ctx.scale(k, k * (1 + Math.min(0.12, f.altitude * 0.1)));
    drawShip(ctx, f.model, { color: info.color, vip: f.special === 'VIP', thrust, t: t + anim.seed });
    ctx.restore();

    // 受損：冒煙與火花
    if (f.special === 'DMG') {
      for (let i = 0; i < 4; i++) {
        const ph = (t * 1.3 + i * 0.27 + anim.seed) % 1;
        ctx.save();
        ctx.globalAlpha = 0.55 * (1 - ph);
        ctx.fillStyle = i % 2 ? '#8a8fa8' : '#ff9a3c';
        ctx.beginPath();
        ctx.arc(x - Math.cos(f.heading) * (6 + ph * 22) + Math.sin(i * 4) * 4, y - Math.sin(f.heading) * (6 + ph * 22) - ph * 10, 3 + ph * 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 開心／緊張小符號
    if (f.visualMood === 'happy') this.sparkle(ctx, x + len * 0.35, y - len * 0.5, t + anim.seed);
    if (f.visualMood === 'sweat' || f.phase === 'GO_AROUND') {
      const drip = ((t + anim.seed) * 1.6) % 1;
      ctx.save();
      ctx.globalAlpha = 1 - drip * 0.6;
      ctx.fillStyle = '#6bd4ff';
      ctx.strokeStyle = '#111830';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      const sx = x + len * 0.45;
      const sy = y - len * 0.3 + drip * 8;
      ctx.moveTo(sx, sy - 5);
      ctx.quadraticCurveTo(sx + 4, sy + 3, sx, sy + 5);
      ctx.quadraticCurveTo(sx - 4, sy + 3, sx, sy - 5);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
    const s = 5 + Math.sin(t * 7) * 1.5;
    ctx.save();
    ctx.fillStyle = '#fff3a0';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = i % 2 ? s * 0.4 : s;
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawTag(ctx: CanvasRenderingContext2D, f: Flight, selected: boolean, t: number): void {
    const info = AIRLINES[f.airline];
    const k = this.modelScale(f);
    const x = f.pos.x;
    const y = f.pos.y - f.altitude * 16;
    const label = `${specialMark(f.special)}${f.callsign}`;
    ctx.save();
    ctx.font = 'bold 11px "Fredoka","Noto Sans TC",sans-serif';
    const w = ctx.measureText(label).width + 18;
    const bx = x - w / 2;
    const by = y - 28 * k - 12;
    const urgent = f.special === 'SOS' || f.special === 'DMG' || f.special === 'SCRAMBLE';
    ctx.fillStyle = selected ? '#ffe76b' : 'rgba(12,20,50,0.9)';
    ctx.strokeStyle = selected ? '#9b6409' : urgent ? (Math.floor(t * 4) % 2 ? '#ff5a5a' : info.color) : info.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, w, 17, 8);
    ctx.fill();
    ctx.stroke();
    const needsAction = f.phase === 'HOLDING' || f.phase === 'READY_DEP' || f.phase === 'HOLD_SHORT' || f.phase === 'LINE_UP';
    ctx.fillStyle = urgent ? '#ff4d4d' : needsAction ? '#5cff8d' : info.color;
    ctx.beginPath();
    ctx.arc(bx + 7, by + 8.5, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = selected ? '#231b0e' : '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 13, by + 9);
    ctx.restore();
  }

  /** 離子風暴：取代雷雨雲，紫藍色漩渦與電弧，會擋住那一側的進場路線。 */
  private drawIonStorm(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
    const { pos, radius, flashTimer } = state.thundercloud;
    ctx.save();
    const g = ctx.createRadialGradient(pos.x, pos.y, 4, pos.x, pos.y, radius);
    g.addColorStop(0, 'rgba(190,140,255,0.62)');
    g.addColorStop(0.6, 'rgba(100,80,220,0.34)');
    g.addColorStop(1, 'rgba(60,60,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(220,200,255,0.6)';
    ctx.lineWidth = 2;
    for (let a = 0; a < 3; a++) {
      ctx.beginPath();
      for (let i = 0; i <= 28; i++) {
        const r = (i / 28) * radius * 0.85;
        const ang = i * 0.34 + t * 1.2 + a * 2.1;
        const px = pos.x + Math.cos(ang) * r;
        const py = pos.y + Math.sin(ang) * r * 0.7;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    if (Math.floor(flashTimer * 2.5) % 2 === 0) {
      ctx.strokeStyle = '#f4eaff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      let px = pos.x - 20;
      let py = pos.y - radius * 0.5;
      ctx.moveTo(px, py);
      for (let i = 0; i < 5; i++) {
        px += (i % 2 ? -1 : 1) * 12;
        py += radius * 0.2;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
}
