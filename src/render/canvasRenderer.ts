import {
  AIRLINES,
  buildApproachWaypoints,
  distance,
  GATE_ORDER,
  getHoldingPreviewPoints,
  GROUND_NODES,
  islandToWorld,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../game/map';
import { Flight, GameState, Vec2 } from '../game/types';
import { BODY_FRAMES, Expression, PlaneSpriteAtlas } from './planeSprites';

const HOLDING_PREVIEW = getHoldingPreviewPoints(52);
const OUTLINE = '#2a221d';

export class IslandCanvasRenderer {
  public zoomMode: 'NORMAL' | 'ZOOM_ISLAND' = 'NORMAL';
  private readonly sprites = new PlaneSpriteAtlas();

  public toggleZoom(): 'NORMAL' | 'ZOOM_ISLAND' {
    this.zoomMode = this.zoomMode === 'NORMAL' ? 'ZOOM_ISLAND' : 'NORMAL';
    return this.zoomMode;
  }

  public hitTestFlight(canvas: HTMLCanvasElement, clientX: number, clientY: number, state: GameState): Flight | null {
    const rect = canvas.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * WORLD_WIDTH;
    const sy = ((clientY - rect.top) / rect.height) * WORLD_HEIGHT;
    const worldPt = this.screenToWorld(sx, sy);

    let best: Flight | null = null;
    let bestDist = 42;
    for (const f of state.flights) {
      if (f.phase === 'RADAR_INBOUND' || f.phase === 'COMPLETED') continue;
      const hitPos = { x: f.pos.x, y: f.pos.y - f.altitude * 16 };
      const d = distance(worldPt, hitPos);
      if (d < bestDist) {
        bestDist = d;
        best = f;
      }
    }
    return best;
  }

  private screenToWorld(sx: number, sy: number): Vec2 {
    if (this.zoomMode === 'NORMAL') return { x: sx, y: sy };
    const cx = 590;
    const cy = 445;
    const z = 1.26;
    return {
      x: cx + (sx - cx) / z,
      y: cy + (sy - cy) / z,
    };
  }

  public render(canvas: HTMLCanvasElement, state: GameState, nowSec: number): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const targetH = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(targetW / WORLD_WIDTH, targetH / WORLD_HEIGHT);

    // 1. Sky + Horizon + Ocean + Clouds + Boats (background)
    this.drawSkyAndOcean(ctx, nowSec);

    // Apply subtle zoom-in toward island if toggled
    if (this.zoomMode === 'ZOOM_ISLAND') {
      ctx.save();
      ctx.translate(590, 445);
      ctx.scale(1.26, 1.26);
      ctx.translate(-590, -445);
    }

    // 2. Kawaii 2.5D Isometric Island, Runway, Taxiways, Gates, Terminal, Towers
    this.drawIslandBase(ctx, state, nowSec);
    this.drawRunwayAndTaxiways(ctx, state, nowSec);
    this.drawTerminalAndGates(ctx, state);
    this.drawTowersAndFlora(ctx, nowSec);

    // 3. Holding Racetrack & Selected Flight Preview Path
    this.drawHoldingPattern(ctx, nowSec);
    this.drawSelectedFlightGuides(ctx, state, nowSec);

    // 4. Smoke puffs
    this.drawSmokes(ctx, state);

    // 5. Aircraft sorted by altitude/y so airborne fly cleanly over ground
    const visibleFlights = state.flights
      .filter((f) => f.phase !== 'RADAR_INBOUND' && f.phase !== 'COMPLETED')
      .sort((a, b) => a.altitude - b.altitude || a.pos.y - b.pos.y);

    for (const f of visibleFlights) {
      this.drawFlight(ctx, f, f.id === state.selectedFlightId, nowSec);
    }

    // 6. Wave 3 Thundercloud (if active)
    if (state.thundercloud.active) {
      this.drawThundercloud(ctx, state, nowSec);
    }

    // 7. Floating score & alert popups
    this.drawPopups(ctx, state);

    if (this.zoomMode === 'ZOOM_ISLAND') {
      ctx.restore();
    }

    ctx.restore();
  }

  private drawSkyAndOcean(ctx: CanvasRenderingContext2D, nowSec: number): void {
    // Sunny sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, 260);
    skyGrad.addColorStop(0, '#a8e4ff');
    skyGrad.addColorStop(1, '#dcf4ff');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, WORLD_WIDTH, 280);

    // Fluffy horizon clouds
    const drawCloud = (cx: number, cy: number, s: number, alpha = 0.94) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#99c9e8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx - 28 * s, cy + 6 * s, 18 * s, 0, Math.PI * 2);
      ctx.arc(cx - 6 * s, cy - 6 * s, 25 * s, 0, Math.PI * 2);
      ctx.arc(cx + 22 * s, cy + 2 * s, 20 * s, 0, Math.PI * 2);
      ctx.arc(cx + 40 * s, cy + 10 * s, 14 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const drift1 = (nowSec * 7) % 1350;
    const drift2 = (nowSec * 4.5 + 520) % 1350;
    drawCloud(drift1 - 80, 178, 1.15);
    drawCloud(drift2 - 80, 152, 0.9);
    drawCloud(1020 - ((nowSec * 3) % 1100), 192, 0.85);

    // Curved Ocean Horizon
    const seaGrad = ctx.createLinearGradient(0, 200, 0, WORLD_HEIGHT);
    seaGrad.addColorStop(0, '#3ca9e8');
    seaGrad.addColorStop(0.45, '#59c7f2');
    seaGrad.addColorStop(1, '#79def7');
    ctx.fillStyle = seaGrad;
    ctx.beginPath();
    ctx.moveTo(0, 246);
    ctx.quadraticCurveTo(WORLD_WIDTH * 0.5, 198, WORLD_WIDTH, 246);
    ctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT);
    ctx.lineTo(0, WORLD_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Cute white water ripples
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    const ripples = [
      [120, 310],
      [980, 355],
      [140, 560],
      [1050, 530],
      [510, 680],
      [830, 650],
    ];
    for (let i = 0; i < ripples.length; i++) {
      const [rx, ry] = ripples[i];
      const shift = Math.sin(nowSec * 1.4 + i) * 10;
      ctx.beginPath();
      ctx.moveTo(rx + shift, ry);
      ctx.quadraticCurveTo(rx + 12 + shift, ry - 4, rx + 24 + shift, ry);
      ctx.quadraticCurveTo(rx + 36 + shift, ry + 4, rx + 48 + shift, ry);
      ctx.stroke();
    }

    // Two cute chibi tugboats on ocean
    this.drawTugboat(ctx, 132 + Math.sin(nowSec * 0.6) * 16, 462 + Math.cos(nowSec * 0.9) * 3, 1);
    this.drawTugboat(ctx, 845 - Math.sin(nowSec * 0.5) * 18, 635 + Math.sin(nowSec * 1.1) * 3, -1);
  }

  private drawTugboat(ctx: CanvasRenderingContext2D, x: number, y: number, dir: 1 | -1): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir, 1);

    // Water wake ring
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 12, 26, 7, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Cabin
    ctx.fillStyle = '#fff5e4';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-10, -14, 19, 16, 4);
    ctx.fill();
    ctx.stroke();

    // Cabin window
    ctx.fillStyle = '#6ec8ff';
    ctx.fillRect(-6, -10, 10, 6);

    // Smoke stack
    ctx.fillStyle = '#f26b6b';
    ctx.beginPath();
    ctx.roundRect(-14, -19, 6, 9, 2);
    ctx.fill();
    ctx.stroke();

    // Hull
    ctx.fillStyle = '#ef7e52';
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(22, 0);
    ctx.lineTo(16, 11);
    ctx.lineTo(-17, 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawIslandBase(ctx: CanvasRenderingContext2D, _state: GameState, nowSec: number): void {
    const corners = [
      islandToWorld(-0.02, -0.02),
      islandToWorld(1.02, -0.02),
      islandToWorld(1.02, 1.04),
      islandToWorld(-0.02, 1.04),
    ];

    const traceRoundedPoly = (pts: Vec2[], offsetY = 0) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const curr = pts[i];
        const next = pts[(i + 1) % pts.length];
        const prev = pts[(i - 1 + pts.length) % pts.length];
        const p1 = { x: curr.x + (prev.x - curr.x) * 0.08, y: curr.y + (prev.y - curr.y) * 0.08 + offsetY };
        const p2 = { x: curr.x + (next.x - curr.x) * 0.08, y: curr.y + (next.y - curr.y) * 0.08 + offsetY };
        if (i === 0) ctx.moveTo(p1.x, p1.y);
        else ctx.lineTo(p1.x, p1.y);
        ctx.quadraticCurveTo(curr.x, curr.y + offsetY, p2.x, p2.y);
      }
      ctx.closePath();
    };

    // Shallow water foam halo around island
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.42 + Math.sin(nowSec * 2) * 0.1})`;
    ctx.lineWidth = 14;
    traceRoundedPoly(corners, 18);
    ctx.stroke();
    ctx.restore();

    // Rocky/sandy island side wall (3D thickness)
    ctx.fillStyle = '#c89b62';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 4;
    traceRoundedPoly(corners, 15);
    ctx.fill();
    ctx.stroke();

    // Lush chibi island grass top
    const grassGrad = ctx.createLinearGradient(250, 340, 900, 560);
    grassGrad.addColorStop(0, '#96de64');
    grassGrad.addColorStop(1, '#73c649');
    ctx.fillStyle = grassGrad;
    traceRoundedPoly(corners, 0);
    ctx.fill();
    ctx.stroke();
  }

  private drawRunwayAndTaxiways(ctx: CanvasRenderingContext2D, state: GameState, nowSec: number): void {
    // Apron concrete slab for Gates G1-G4
    const apron = [
      islandToWorld(0.16, 0.56),
      islandToWorld(0.84, 0.56),
      islandToWorld(0.84, 0.85),
      islandToWorld(0.16, 0.85),
    ];
    ctx.fillStyle = '#9aa8b8';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    apron.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Helper to draw asphalt path segments
    const drawAsphaltLine = (pts: Vec2[], width: number, color = '#4c5563') => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = width + 5;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.restore();
    };

    // Connectors & parallel taxiway
    drawAsphaltLine([GROUND_NODES.C1.pos, GROUND_NODES.C4.pos], 16, '#596373');
    drawAsphaltLine([GROUND_NODES.RWY_C1.pos, GROUND_NODES.C1.pos], 14, '#596373');
    drawAsphaltLine([GROUND_NODES.RWY_C2.pos, GROUND_NODES.C2.pos], 14, '#596373');
    drawAsphaltLine([GROUND_NODES.RWY_C3.pos, GROUND_NODES.C3.pos], 14, '#596373');
    drawAsphaltLine([GROUND_NODES.RWY_C4.pos, GROUND_NODES.C4.pos], 14, '#596373');

    // Yellow taxiway centerlines
    ctx.save();
    ctx.strokeStyle = '#ffd659';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(GROUND_NODES.C1.pos.x, GROUND_NODES.C1.pos.y);
    ctx.lineTo(GROUND_NODES.C4.pos.x, GROUND_NODES.C4.pos.y);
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
      ctx.moveTo(GROUND_NODES[a].pos.x, GROUND_NODES[a].pos.y);
      ctx.lineTo(GROUND_NODES[b].pos.x, GROUND_NODES[b].pos.y);
    }
    ctx.stroke();
    ctx.restore();

    // Main Runway 09 / 27
    const rwyStart = islandToWorld(0.05, 0.27);
    const rwyEnd = islandToWorld(0.95, 0.27);
    drawAsphaltLine([rwyStart, rwyEnd], 32, '#444c59');

    // Runway white dashed centerline
    ctx.save();
    ctx.strokeStyle = '#f8fbff';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([16, 12]);
    ctx.beginPath();
    const cStart = islandToWorld(0.14, 0.27);
    const cEnd = islandToWorld(0.86, 0.27);
    ctx.moveTo(cStart.x, cStart.y);
    ctx.lineTo(cEnd.x, cEnd.y);
    ctx.stroke();
    ctx.restore();

    // Threshold labels 09 & 27 (glowing softly when active headwind!)
    const rec = state.wind.recommendedRunway;
    const drawRwyNum = (u: number, text: string, active: boolean) => {
      const p = islandToWorld(u, 0.27);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((-4.5 * Math.PI) / 180);
      ctx.fillStyle = active ? '#ffe875' : '#ffffff';
      ctx.font = 'bold 14px "Fredoka", "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 1);
      ctx.restore();
    };
    drawRwyNum(0.09, '09', rec === '09');
    drawRwyNum(0.91, '27', rec === '27');

    // Hold-short yellow bars
    for (const hId of ['HOLD_09', 'HOLD_27'] as const) {
      const hp = GROUND_NODES[hId].pos;
      ctx.strokeStyle = '#ffcf40';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(hp.x - 10, hp.y);
      ctx.lineTo(hp.x + 10, hp.y);
      ctx.stroke();
    }

    // Animated Windsock near RWY 09
    this.drawWindsock(ctx, islandToWorld(0.11, 0.42), state.wind.directionDeg, nowSec);
  }

  private drawWindsock(ctx: CanvasRenderingContext2D, pos: Vec2, windDirDeg: number, nowSec: number): void {
    // Wind 090° blows from East to West -> sock points Left (-1); 270° -> points Right (+1)
    const dir = Math.cos(((windDirDeg - 90) * Math.PI) / 180) >= 0 ? -1 : 1;
    const flutter = Math.sin(nowSec * 7) * 2.5;

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -24);
    ctx.stroke();

    ctx.fillStyle = '#ff5b5b';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(dir * 18, -21 + flutter);
    ctx.lineTo(dir * 18, -15 + flutter);
    ctx.lineTo(0, -17);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // White stripe on sock
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(dir * 6, -23 + flutter * 0.3);
    ctx.lineTo(dir * 11, -22 + flutter * 0.6);
    ctx.lineTo(dir * 11, -16 + flutter * 0.6);
    ctx.lineTo(dir * 6, -16.5 + flutter * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawTerminalAndGates(ctx: CanvasRenderingContext2D, state: GameState): void {
    // Color-coded Gate parking spots G1-G4
    for (const gid of GATE_ORDER) {
      const gate = state.gates[gid];
      const info = AIRLINES[gate.airline];
      const p = gate.pos;

      // Colored bay ring
      ctx.save();
      ctx.fillStyle = gate.occupiedBy ? `${info.color}44` : `${info.color}28`;
      ctx.strokeStyle = info.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 25, 13, (-4.5 * Math.PI) / 180, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Turnaround circular progress arc around Gate when plane is servicing
      if (gate.occupiedBy) {
        const plane = state.flights.find((f) => f.id === gate.occupiedBy);
        if (plane && plane.phase === 'TURNAROUND') {
          const pct = Math.min(1, plane.phaseTimer / plane.phaseDuration);
          ctx.strokeStyle = '#ffe96b';
          ctx.lineWidth = 4.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y - 6, 28, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Terminal building along bottom apron (v = 0.80 .. 0.94)
    const tl = islandToWorld(0.18, 0.82);
    const tr = islandToWorld(0.82, 0.82);
    const br = islandToWorld(0.82, 0.94);
    const bl = islandToWorld(0.18, 0.94);

    // Front wall
    ctx.fillStyle = '#dce7f3';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bl.x, bl.y);
    ctx.lineTo(br.x, br.y);
    ctx.lineTo(tr.x, tr.y - 16);
    ctx.lineTo(tl.x, tl.y - 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Terminal roof
    ctx.fillStyle = '#c2d3e6';
    ctx.beginPath();
    ctx.moveTo(tl.x - 4, tl.y - 16);
    ctx.lineTo(tr.x + 4, tr.y - 16);
    ctx.lineTo(br.x + 2, br.y - 18);
    ctx.lineTo(bl.x - 2, bl.y - 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Color-coded Gate badges G1-G4 right on the terminal roof!
    for (const gid of GATE_ORDER) {
      const gate = state.gates[gid];
      const uMap: Record<string, number> = { G1: 0.24, G2: 0.42, G3: 0.58, G4: 0.75 };
      const bp = islandToWorld(uMap[gid], 0.88);
      ctx.save();
      ctx.translate(bp.x, bp.y - 15);
      ctx.fillStyle = gate.color;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-18, -10, 36, 19, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#1f1b18';
      ctx.font = 'bold 11px "Fredoka", "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gid, 0, 0);
      ctx.restore();
    }
  }

  private drawTowersAndFlora(ctx: CanvasRenderingContext2D, nowSec: number): void {
    // Cute Trees & Flowers
    const trees = [
      islandToWorld(0.06, 0.72),
      islandToWorld(0.09, 0.80),
      islandToWorld(0.13, 0.78),
      islandToWorld(0.32, 0.11),
      islandToWorld(0.37, 0.13),
      islandToWorld(0.92, 0.65),
      islandToWorld(0.96, 0.58),
    ];
    for (const tp of trees) {
      ctx.save();
      ctx.translate(tp.x, tp.y);
      ctx.fillStyle = '#8b5a2b';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.fillRect(-3, -6, 6, 10);
      ctx.strokeRect(-3, -6, 6, 10);

      ctx.fillStyle = '#4cb852';
      ctx.beginPath();
      ctx.arc(0, -14, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#75db73';
      ctx.beginPath();
      ctx.arc(-4, -18, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Main Control Tower (upper-right of island)
    const mt = islandToWorld(0.76, 0.11);
    ctx.save();
    ctx.translate(mt.x, mt.y);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    // Side red-roof building
    ctx.fillStyle = '#fff3df';
    ctx.beginPath();
    ctx.roundRect(-34, -22, 26, 22, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e85d56';
    ctx.beginPath();
    ctx.moveTo(-38, -21);
    ctx.lineTo(-21, -33);
    ctx.lineTo(-4, -21);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tower shaft
    ctx.fillStyle = '#fff6e8';
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(10, 0);
    ctx.lineTo(7, -46);
    ctx.lineTo(-7, -46);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tower cab
    ctx.fillStyle = '#78d3ff';
    ctx.beginPath();
    ctx.roundRect(-14, -62, 28, 16, 4);
    ctx.fill();
    ctx.stroke();

    // Roof & Beacon
    ctx.fillStyle = '#e85d56';
    ctx.beginPath();
    ctx.moveTo(-17, -62);
    ctx.lineTo(17, -62);
    ctx.lineTo(0, -76);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const pulse = 0.5 + 0.5 * Math.sin(nowSec * 5);
    ctx.fillStyle = `rgba(255, 240, 120, ${0.5 + pulse * 0.5})`;
    ctx.beginPath();
    ctx.arc(0, -80, 4 + pulse * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Sub-tower (right apron)
    const st = islandToWorld(0.89, 0.52);
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.8;
    ctx.fillStyle = '#fff5e4';
    ctx.fillRect(-7, -34, 14, 34);
    ctx.strokeRect(-7, -34, 14, 34);
    ctx.fillStyle = '#e85d56';
    ctx.fillRect(-7, -24, 14, 10);
    ctx.strokeRect(-7, -24, 14, 10);
    ctx.fillStyle = '#78d3ff';
    ctx.beginPath();
    ctx.roundRect(-10, -45, 20, 11, 3);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawHoldingPattern(ctx: CanvasRenderingContext2D, nowSec: number): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 8]);
    ctx.lineDashOffset = -nowSec * 22;
    ctx.beginPath();
    HOLDING_PREVIEW.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  private drawSelectedFlightGuides(ctx: CanvasRenderingContext2D, state: GameState, nowSec: number): void {
    const sel = state.flights.find((f) => f.id === state.selectedFlightId);
    if (!sel || sel.phase === 'RADAR_INBOUND' || sel.phase === 'COMPLETED') return;

    ctx.save();
    if (sel.phase === 'HOLDING') {
      // Show subtle dotted guide line toward recommended headwind runway!
      const preview = buildApproachWaypoints(sel.pos, state.wind.recommendedRunway);
      ctx.strokeStyle = 'rgba(125, 255, 175, 0.55)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -nowSec * 20;
      ctx.beginPath();
      ctx.moveTo(sel.pos.x, sel.pos.y - sel.altitude * 16);
      for (const wp of [...preview.approach, preview.touchdown]) {
        ctx.lineTo(wp.x, wp.y);
      }
      ctx.stroke();
    } else if ((sel.phase === 'APPROACH' || sel.phase === 'FINAL') && sel.waypoints.length > 0) {
      ctx.strokeStyle = '#ffe55c';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = -nowSec * 26;
      ctx.beginPath();
      ctx.moveTo(sel.pos.x, sel.pos.y - sel.altitude * 16);
      for (const wp of sel.waypoints) {
        ctx.lineTo(wp.x, wp.y);
      }
      ctx.stroke();
    } else if ((sel.phase === 'TAXI_IN' || sel.phase === 'TAXI_OUT') && sel.taxiPath.length > 0) {
      ctx.strokeStyle = '#8ef5ff';
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(sel.pos.x, sel.pos.y);
      for (const nid of sel.taxiPath) {
        const node = GROUND_NODES[nid];
        if (node) ctx.lineTo(node.pos.x, node.pos.y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawFlight(ctx: CanvasRenderingContext2D, f: Flight, isSelected: boolean, nowSec: number): void {
    const info = AIRLINES[f.airline];
    const elevation = f.altitude * 16;
    const drawX = f.pos.x;
    const drawY = f.pos.y - elevation;
    const modelScale = f.model === 'DH8B' ? 0.88 : f.model === 'B777' ? 1.18 : 1.0;

    // Drop shadow: shrinks and fades with altitude
    {
      const k = 1 - Math.min(1, f.altitude) * 0.35;
      ctx.save();
      ctx.fillStyle = `rgba(18, 45, 74, ${0.3 - Math.min(1, f.altitude) * 0.1})`;
      ctx.beginPath();
      ctx.ellipse(f.pos.x, f.pos.y + (f.altitude > 0.04 ? 8 : 15) * modelScale, 19 * modelScale * k, 6 * modelScale * k, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Golden selection star ring
    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = '#ffe552';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(drawX, drawY, 27 * modelScale + Math.sin(nowSec * 6) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // SOS blinking red aura
    if (f.special === 'SOS') {
      ctx.save();
      const pulse = 0.4 + 0.6 * Math.abs(Math.sin(nowSec * 6));
      ctx.strokeStyle = `rgba(255, 72, 72, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(drawX, drawY, 24 * modelScale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Sprite-based chibi plane: body frame + face overlay + procedural motion
    const anim = this.animatePlane(f, nowSec);
    const facingLeft = Math.cos(f.heading) < -0.15;
    const bodySprite = this.sprites.body({
      airline: f.airline,
      model: f.model,
      vip: f.special === 'VIP',
      gearDown: anim.gearDown,
      frame: anim.frame,
    });

    ctx.save();
    ctx.translate(drawX, drawY + anim.bob);
    ctx.scale(modelScale, modelScale);
    if (facingLeft) ctx.scale(-1, 1);
    ctx.rotate(Math.max(-0.3, Math.min(0.3, Math.sin(f.heading) * 0.22 + f.bankAngle * 0.4 + anim.pitch)));
    // squash & stretch anchored at the wheels
    ctx.translate(0, 13);
    ctx.scale(anim.squashX, anim.squashY);
    ctx.translate(0, -13);

    if (anim.speedLines > 0) this.drawSpeedLines(ctx, nowSec + anim.seed, anim.speedLines);
    PlaneSpriteAtlas.blit(ctx, bodySprite);
    PlaneSpriteAtlas.blit(ctx, this.sprites.face(anim.expression));
    this.drawNavLights(ctx, f, nowSec + anim.seed, anim.engineOn);
    ctx.restore();

    // Mood effects in screen space
    if (anim.expression === 'happy') this.drawSparkles(ctx, drawX, drawY + anim.bob, nowSec + anim.seed, modelScale);
    if (anim.expression === 'sleepy') this.drawSnooze(ctx, drawX, drawY, nowSec + anim.seed, modelScale);
    if (f.visualMood === 'sweat') {
      const drip = ((nowSec + anim.seed) * 1.6) % 1;
      const sx = drawX + (facingLeft ? -16 : 16) * modelScale;
      const sy = drawY + anim.bob - 18 * modelScale + drip * 8;
      ctx.save();
      ctx.globalAlpha = 1 - drip * 0.6;
      ctx.fillStyle = '#6bd4ff';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 5);
      ctx.quadraticCurveTo(sx + 4, sy + 3, sx, sy + 5);
      ctx.quadraticCurveTo(sx - 4, sy + 3, sx, sy - 5);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Callsign badge pill above plane
    const tag = f.special === 'VIP' ? '★' : f.special === 'SOS' ? '⚠' : '';
    const label = `${tag}${f.callsign}`;
    ctx.save();
    ctx.font = 'bold 11px "Fredoka", "Noto Sans TC", sans-serif';
    const w = ctx.measureText(label).width + 18;
    const bx = drawX - w / 2;
    const by = drawY - 33 * modelScale;

    ctx.fillStyle = isSelected ? '#ffe76b' : 'rgba(22, 33, 56, 0.85)';
    ctx.strokeStyle = isSelected ? '#9b6409' : info.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, w, 17, 8);
    ctx.fill();
    ctx.stroke();

    // Status dot
    const needsAction = f.phase === 'HOLDING' || f.phase === 'READY_DEP' || f.phase === 'HOLD_SHORT';
    ctx.fillStyle = f.special === 'SOS' ? '#ff4d4d' : needsAction ? '#5cff8d' : info.color;
    ctx.beginPath();
    ctx.arc(bx + 7, by + 8.5, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isSelected ? '#231b0e' : '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 13, by + 9);
    ctx.restore();
  }

  private animatePlane(f: Flight, nowSec: number) {
    let seed = 0;
    for (let i = 0; i < f.id.length; i++) seed = (seed * 31 + f.id.charCodeAt(i)) % 997;
    seed = seed / 97;
    const t = nowSec + seed;
    const ground = f.altitude < 0.04;
    const engineOn = f.phase !== 'TURNAROUND';
    const fps = !engineOn ? 0 : ground ? 9 : f.speedMode === 'FAST' ? 22 : f.speedMode === 'SLOW' ? 9 : 15;
    const frame = Math.floor(t * fps) % BODY_FRAMES;

    let bob = 0;
    if (!ground) bob = Math.sin(t * 2.6) * 1.8;
    else if (f.phase === 'TAXI_IN' || f.phase === 'TAXI_OUT' || f.phase === 'PUSHBACK') bob = -Math.abs(Math.sin(t * 11)) * 0.9;
    else if (f.phase === 'TURNAROUND') bob = Math.sin(t * 1.6) * 0.6;

    let pitch = 0;
    if (f.phase === 'CLIMB_OUT' || f.phase === 'GO_AROUND') pitch = -0.16;
    else if (f.phase === 'TAKEOFF_ROLL') {
      const p = f.phaseDuration > 0 ? f.phaseTimer / f.phaseDuration : 0;
      pitch = p > 0.6 ? -0.18 * Math.min(1, (p - 0.6) / 0.25) : 0;
    } else if (f.phase === 'FINAL') pitch = 0.05;

    // Elastic squash on touchdown, gentle breathing at the gate
    let squashX = 1;
    let squashY = 1;
    if (f.phase === 'LANDING_ROLL' && f.phaseTimer < 0.6) {
      const k = Math.exp(-f.phaseTimer * 7) * Math.cos(f.phaseTimer * 22);
      squashX = 1 + 0.14 * k;
      squashY = 1 - 0.16 * k;
    } else if (f.phase === 'TURNAROUND') {
      const b = Math.sin(t * 1.6) * 0.025;
      squashX = 1 - b;
      squashY = 1 + b;
    }

    let expression: Expression = 'open';
    if (f.visualMood === 'happy') expression = 'happy';
    else if (f.phase === 'GO_AROUND') expression = 'surprised';
    else if (f.visualMood === 'sweat' || f.special === 'SOS') expression = 'worried';
    else if (f.phase === 'TURNAROUND') expression = 'sleepy';
    else if (f.blinkTimer < 0) expression = f.blinkTimer > -0.04 || f.blinkTimer < -0.11 ? 'half' : 'closed';

    const gearDown = ground || f.phase === 'FINAL' || (f.phase === 'CLIMB_OUT' && f.altitude < 0.35);
    const speedLines = !ground && f.speedMode === 'FAST' ? 1 : f.phase === 'TAKEOFF_ROLL' || f.phase === 'LANDING_ROLL' ? 0.6 : 0;

    return { seed, frame, bob, pitch, squashX, squashY, expression, gearDown, speedLines, engineOn };
  }

  /** Drawn in plane-local space (nose → +x), behind the body. */
  private drawSpeedLines(ctx: CanvasRenderingContext2D, t: number, strength: number): void {
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.75 * strength})`;
    ctx.lineCap = 'round';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const phase = (t * 3 + i * 0.37) % 1;
      const x0 = -24 - phase * 22;
      const y = -7 + i * 7;
      ctx.globalAlpha = 1 - phase;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 - 10 - i * 3, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawNavLights(ctx: CanvasRenderingContext2D, f: Flight, t: number, engineOn: boolean): void {
    if (!engineOn) return;
    const beacon = (t * 1.2) % 1 < 0.12;
    const strobe = (t * 1.2 + 0.5) % 1 < 0.06;
    ctx.save();
    if (beacon) {
      ctx.fillStyle = 'rgba(255, 70, 70, 0.95)';
      ctx.shadowColor = '#ff4040';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(-2, -(f.model === 'B777' ? 13.5 : 13), 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    if (strobe && f.altitude > 0.04) {
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(-13, 11, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSparkles(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, scale: number): void {
    ctx.save();
    ctx.fillStyle = '#fff29a';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const p = (t * 0.9 + i / 3) % 1;
      const a = i * 2.1 + t * 0.4;
      const r = (20 + p * 12) * scale;
      const sz = 3.2 * Math.sin(p * Math.PI);
      const sx = x + Math.cos(a) * r;
      const sy = y - 6 + Math.sin(a) * r * 0.6 - p * 6;
      ctx.beginPath();
      ctx.moveTo(sx, sy - sz * 1.6);
      ctx.quadraticCurveTo(sx, sy, sx + sz * 1.6, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy + sz * 1.6);
      ctx.quadraticCurveTo(sx, sy, sx - sz * 1.6, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy - sz * 1.6);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSnooze(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, scale: number): void {
    ctx.save();
    ctx.font = 'bold 10px "Fredoka", sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i < 2; i++) {
      const p = (t * 0.45 + i * 0.5) % 1;
      ctx.globalAlpha = Math.sin(p * Math.PI);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(42, 34, 29, 0.7)';
      ctx.lineWidth = 2.5;
      const zx = x + (12 + p * 8) * scale;
      const zy = y - (16 + p * 16) * scale;
      ctx.font = `bold ${8 + p * 5}px "Fredoka", sans-serif`;
      ctx.strokeText('z', zx, zy);
      ctx.fillText('z', zx, zy);
    }
    ctx.restore();
  }

  private drawThundercloud(ctx: CanvasRenderingContext2D, state: GameState, nowSec: number): void {
    const tc = state.thundercloud;
    ctx.save();
    ctx.translate(tc.pos.x, tc.pos.y);

    // Hazard circle
    ctx.fillStyle = 'rgba(72, 82, 128, 0.25)';
    ctx.strokeStyle = 'rgba(255, 224, 90, 0.65)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 12, tc.radius * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // Cute puffy storm cloud
    ctx.fillStyle = '#535e7a';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-28, 6, 22, 0, Math.PI * 2);
    ctx.arc(-4, -8, 28, 0, Math.PI * 2);
    ctx.arc(24, 0, 24, 0, Math.PI * 2);
    ctx.arc(42, 12, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute lightning bolt
    if (Math.sin(nowSec * 9) > 0.2) {
      ctx.fillStyle = '#ffe54d';
      ctx.beginPath();
      ctx.moveTo(0, 18);
      ctx.lineTo(-9, 34);
      ctx.lineTo(1, 34);
      ctx.lineTo(-6, 52);
      ctx.lineTo(11, 29);
      ctx.lineTo(2, 29);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = '#ffe87a';
    ctx.font = 'bold 12px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⚡雷雨雲 (${Math.ceil(tc.timer)}s)`, 0, -40);
    ctx.restore();
  }

  private drawSmokes(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const s of state.smokes) {
      const alpha = Math.max(0, 1 - s.age / s.duration);
      ctx.save();
      ctx.globalAlpha = alpha * 0.75;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawPopups(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const p of state.popups) {
      const alpha = Math.max(0, 1 - Math.pow(p.age / p.duration, 2));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 16px "Fredoka", "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#1f1812';
      ctx.lineWidth = 4;
      ctx.strokeText(p.text, p.pos.x, p.pos.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.pos.x, p.pos.y);
      ctx.restore();
    }
  }
}
