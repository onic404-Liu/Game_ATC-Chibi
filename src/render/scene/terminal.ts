// 航廈、登機橋、機門與地勤車。
import { AIRLINES, GATE_ORDER, gateWithShape, islandToWorld } from '../../game/map';
import { GameState, Vec2 } from '../../game/types';
import { assets } from '../assets';
import { OUTLINE, FONT, TAU, polyPath } from './common';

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

    if (gate.closed) {
      // 整修關閉：灰色罩住機位，擺一個紅白叉叉告示
      ctx.fillStyle = 'rgba(70, 78, 90, 0.55)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 26, 14, tilt, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - 9, p.y - 9);
      ctx.lineTo(p.x + 9, p.y + 5);
      ctx.moveTo(p.x + 9, p.y - 9);
      ctx.lineTo(p.x - 9, p.y + 5);
      ctx.stroke();
      ctx.strokeStyle = '#e2453c';
      ctx.lineWidth = 3.5;
      ctx.stroke();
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
    ctx.fillText(gateWithShape(gid), 0, 0.5);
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
