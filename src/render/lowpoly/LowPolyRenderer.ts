// 低多邊形等距版繪圖器：沿用遊戲邏輯與全部 UI，只換掉畫面。
import { AIRLINES, HOLD_EXITS, WORLD_HEIGHT, WORLD_WIDTH, distance, islandToWorld } from '../../game/map';
import { Flight, GameState, GateId, Vec2 } from '../../game/types';
import { IslandCanvasRenderer } from '../canvasRenderer';
import { Face, drawFaces } from './geom';
import { ALT_LIFT, GROUND_Z, depthOf, groundMatrix, project, unproject } from './iso';
import { hasProps, makeXform, placeFaces, planeBodyRadius, planeLength, planeLocalFaces } from './planeModel';
import { ISLAND_WORLD, SOCK_POS, TOWER_POS, TOWER_TOP_Z, drawStaticLayer, getScenery } from './scenery';
import { drawClouds, drawThunder } from './weatherFx';

const ZOOM_CENTER = project(...(Object.values(islandToWorld(0.5, 0.5)) as [number, number]), GROUND_Z);

function inIsland(p: Vec2): boolean {
  let inside = false;
  const poly = ISLAND_WORLD;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export class LowPolyRenderer extends IslandCanvasRenderer {
  private staticCache: HTMLCanvasElement | null = null;

  private zoomScale(): number {
    return this.zoomMode === 'ZOOM_ISLAND' ? this.tuning.islandZoomScale : 1;
  }

  /** 舞台座標（1200×800）套用近景縮放。 */
  private zoomPt(p: Vec2): Vec2 {
    const z = this.zoomScale();
    return { x: ZOOM_CENTER.x + (p.x - ZOOM_CENTER.x) * z, y: ZOOM_CENTER.y + (p.y - ZOOM_CENTER.y) * z };
  }

  private flightScreen(f: Flight): Vec2 {
    const z = GROUND_Z + this.altitudeOf(f) * ALT_LIFT + planeBodyRadius(f.model) * 0.6;
    return project(f.pos.x, f.pos.y, z);
  }

  public override hitTestFlight(canvas: HTMLCanvasElement, clientX: number, clientY: number, state: GameState): Flight | null {
    const rect = canvas.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * WORLD_WIDTH;
    const sy = ((clientY - rect.top) / rect.height) * WORLD_HEIGHT;
    const z = this.zoomScale();
    const pt = { x: ZOOM_CENTER.x + (sx - ZOOM_CENTER.x) / z, y: ZOOM_CENTER.y + (sy - ZOOM_CENTER.y) / z };
    let best: Flight | null = null;
    let bestDist = this.tuning.clickHitRadiusPx;
    for (const f of state.flights) {
      if (f.phase === 'COMPLETED' || this.isAuto?.(f)) continue;
      const d = distance(pt, this.flightScreen(f));
      if (d < bestDist) {
        bestDist = d;
        best = f;
      }
    }
    return best;
  }

  protected override screenToWorld(sx: number, sy: number): Vec2 {
    const z = this.zoomScale();
    const pt = { x: ZOOM_CENTER.x + (sx - ZOOM_CENTER.x) / z, y: ZOOM_CENTER.y + (sy - ZOOM_CENTER.y) / z };
    return unproject(pt.x, pt.y, GROUND_Z);
  }

  public override worldToCanvasPx(p: Vec2, layoutW: number, layoutH: number): Vec2 {
    const s = this.zoomPt(project(p.x, p.y, GROUND_Z));
    return { x: (s.x / WORLD_WIDTH) * layoutW, y: (s.y / WORLD_HEIGHT) * layoutH };
  }

  public override flightToCanvasPx(f: Flight, layoutW: number, layoutH: number): Vec2 {
    const s = this.zoomPt(this.flightScreen(f));
    return { x: (s.x / WORLD_WIDTH) * layoutW, y: (s.y / WORLD_HEIGHT) * layoutH };
  }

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
      this.staticCache = null;
    }
    if (!this.staticCache) {
      const c = document.createElement('canvas');
      c.width = targetW;
      c.height = targetH;
      const cctx = c.getContext('2d');
      if (cctx) {
        cctx.scale(targetW / WORLD_WIDTH, targetH / WORLD_HEIGHT);
        drawStaticLayer(cctx);
      }
      this.staticCache = c;
    }

    ctx.save();
    ctx.scale(targetW / WORLD_WIDTH, targetH / WORLD_HEIGHT);
    if (this.zoomMode === 'ZOOM_ISLAND') {
      const z = this.zoomScale();
      ctx.translate(ZOOM_CENTER.x, ZOOM_CENTER.y);
      ctx.scale(z, z);
      ctx.translate(-ZOOM_CENTER.x, -ZOOM_CENTER.y);
    }
    ctx.drawImage(this.staticCache, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    this.drawSeaGlints(ctx, nowSec);

    // ---- 地面層：停機位、盤旋航線、選取班機的導引線 ----
    this.drawGates(ctx, state, nowSec);
    ctx.save();
    ctx.transform(...groundMatrix(GROUND_Z));
    this.drawHoldingPattern(ctx, nowSec);
    this.drawSelectedFlightGuides(ctx, state, nowSec, previewGate);
    ctx.restore();
    this.drawFlightShadows(ctx, state);

    // ---- 立體物件與落地班機依縱深排序 ----
    const flights = state.flights.filter((f) => f.phase !== 'COMPLETED');
    const grounded = flights.filter((f) => f.altitude < 0.06);
    const airborne = flights.filter((f) => f.altitude >= 0.06).sort((a, b) => depthOf(a.pos.x, a.pos.y) - depthOf(b.pos.x, b.pos.y));

    type Item = { depth: number; draw: () => void };
    const items: Item[] = getScenery().map((o) => ({ depth: o.depth, draw: () => drawFaces(ctx, o.faces) }));
    for (const f of grounded) items.push({ depth: depthOf(f.pos.x, f.pos.y), draw: () => this.drawPlane(ctx, state, f, nowSec) });
    items.push({ depth: depthOf(TOWER_POS.x, TOWER_POS.y) + 0.01, draw: () => this.drawTowerBeacon(ctx, nowSec) });
    items.push({ depth: depthOf(SOCK_POS.x, SOCK_POS.y), draw: () => this.drawWindsock(ctx, state, nowSec) });
    for (const rw of ['09', '27'] as const) {
      const p = HOLD_EXITS[rw].pos;
      items.push({ depth: depthOf(p.x, p.y) - 1e6 + 2e6, draw: () => {} }); // 離場點旗子在空中層畫
    }
    items.sort((a, b) => a.depth - b.depth);
    for (const it of items) it.draw();

    this.drawHoldExitFlags(ctx, state, nowSec);
    for (const f of airborne) this.drawPlane(ctx, state, f, nowSec);

    drawClouds(ctx, state.wind, nowSec);
    if (state.thundercloud.active) drawThunder(ctx, state, nowSec);

    this.drawPuffs(ctx, state);
    // 標籤最上層
    for (const f of [...grounded, ...airborne].sort((a, b) => a.pos.y - b.pos.y)) this.drawTag(ctx, f, f.id === state.selectedFlightId, nowSec);
    this.drawFloatingText(ctx, state);
    ctx.restore();
  }

  // ------------------------------------------------------------------ 場景小物
  private drawSeaGlints(ctx: CanvasRenderingContext2D, t: number): void {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const wx = ((i * 197) % 1500) - 150;
      const wy = ((i * 331) % 1100) - 150;
      const a = 0.5 + 0.5 * Math.sin(t * 1.4 + i * 1.7);
      if (a < 0.25) continue;
      if (inIsland({ x: wx, y: wy }) || inIsland({ x: wx + 20, y: wy })) continue;
      const p = project(wx, wy, 0.3);
      const q = project(wx + 16, wy + 3, 0.3);
      if (p.x < 0 || p.x > 1200 || p.y < 0 || p.y > 800) continue;
      ctx.strokeStyle = `rgba(255,255,255,${0.35 * a})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawGates(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
    ctx.save();
    ctx.transform(...groundMatrix(GROUND_Z + 0.2));
    const shapeOf: Record<string, number> = { G1: 0, G2: 1, G3: 2, G4: 3 };
    for (const gid of ['G1', 'G2', 'G3', 'G4'] as GateId[]) {
      const g = state.gates[gid];
      const info = AIRLINES[g.airline];
      const { x, y } = g.pos;
      const busy = Boolean(g.occupiedBy);
      const reserved = Boolean(g.reservedBy);
      // 停機位：一塊顏色平台（菱形切角）
      ctx.beginPath();
      const hw = 27;
      const hh = 25;
      ctx.moveTo(x - hw, y - hh + 8);
      ctx.lineTo(x - hw + 8, y - hh);
      ctx.lineTo(x + hw - 8, y - hh);
      ctx.lineTo(x + hw, y - hh + 8);
      ctx.lineTo(x + hw, y + hh - 8);
      ctx.lineTo(x + hw - 8, y + hh);
      ctx.lineTo(x - hw + 8, y + hh);
      ctx.lineTo(x - hw, y + hh - 8);
      ctx.closePath();
      ctx.fillStyle = g.closed ? 'rgba(90,96,110,0.85)' : busy ? `${info.color}88` : reserved ? `${info.color}66` : `${info.color}40`;
      ctx.fill();
      ctx.strokeStyle = g.closed ? '#e8e8ee' : info.color;
      ctx.lineWidth = busy || reserved ? 2.6 : 1.8;
      ctx.stroke();
      // 機門號碼與形狀記號：直接寫在地面上
      ctx.save();
      ctx.translate(x, y + 17);
      ctx.fillStyle = '#ffffffcc';
      ctx.font = 'bold 11px "Fredoka", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${gid} ${['●', '▲', '■', '◆'][shapeOf[gid]]}`, 0, 0);
      ctx.restore();
      if (g.closed) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x - 12, y - 12);
        ctx.lineTo(x + 12, y + 12);
        ctx.moveTo(x + 12, y - 12);
        ctx.lineTo(x - 12, y + 12);
        ctx.stroke();
      }
    }
    void t;
    ctx.restore();
  }

  private drawTowerBeacon(ctx: CanvasRenderingContext2D, t: number): void {
    const p = project(TOWER_POS.x, TOWER_POS.y, TOWER_TOP_Z + 12);
    const on = (t * 1.1) % 1 < 0.35;
    ctx.save();
    ctx.fillStyle = on ? '#ff5a4d' : '#8a3a36';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 3.4);
    ctx.lineTo(p.x + 2.6, p.y);
    ctx.lineTo(p.x, p.y + 3.4);
    ctx.lineTo(p.x - 2.6, p.y);
    ctx.closePath();
    ctx.fill();
    if (on) {
      ctx.fillStyle = 'rgba(255,90,77,0.25)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 風向袋：往風吹去的方向飄，風越大越平。 */
  private drawWindsock(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
    const { x, y } = SOCK_POS;
    const base = project(x, y, GROUND_Z);
    const top = project(x, y, GROUND_Z + 30);
    ctx.save();
    ctx.strokeStyle = '#eeeeee';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(top.x, top.y);
    ctx.stroke();
    const from = (state.wind.directionDeg * Math.PI) / 180;
    // 羅盤角（北=0、東=90）→ 世界方向；風吹向相反側
    const dx = -Math.sin(from);
    const dy = Math.cos(from);
    const len = 14 + Math.min(1, state.wind.speedKt / 20) * 12;
    const segs = 4;
    let px = x;
    let py = y;
    let pz = GROUND_Z + 30;
    for (let i = 0; i < segs; i++) {
      const droop = (1 - Math.min(1, state.wind.speedKt / 18)) * i * 1.5;
      const wob = Math.sin(t * 5 + i) * 1.2;
      const nx = px + (dx * len) / segs - dy * wob * 0.3;
      const ny = py + (dy * len) / segs + dx * wob * 0.3;
      const nz = pz - droop * 0.5;
      const a = project(px, py, pz);
      const b = project(nx, ny, nz);
      const w = 4.2 - i * 0.7;
      ctx.fillStyle = i % 2 ? '#ffffff' : '#ff8a3d';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - w);
      ctx.lineTo(b.x, b.y - w * 0.8);
      ctx.lineTo(b.x, b.y + w * 0.8);
      ctx.lineTo(a.x, a.y + w);
      ctx.closePath();
      ctx.fill();
      px = nx;
      py = ny;
      pz = nz;
    }
    ctx.restore();
  }

  /** 離場點：旗桿與旗面，預約中的班機會讓旗子變黃；字寫在旗子旁。 */
  private drawHoldExitFlags(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
    const reserved = state.flights.filter((f) => f.phase === 'HOLDING' && f.pendingRunway);
    for (const rw of ['09', '27'] as const) {
      const { x, y } = HOLD_EXITS[rw].pos;
      const mine = reserved.some((f) => f.pendingRunway === rw);
      const base = project(x, y, 0);
      const top = project(x, y, 34);
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();
      const dir = rw === '27' ? -1 : 1;
      const wave = Math.sin(t * 4) * 2;
      ctx.fillStyle = mine ? '#ffd23f' : '#ff7a59';
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(top.x + dir * 22, top.y + 5 + wave);
      ctx.lineTo(top.x, top.y + 12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#7a3a1c';
      ctx.lineWidth = 1;
      ctx.stroke();
      // 地面圓環（平躺在海面上）
      ctx.save();
      ctx.transform(...groundMatrix(0.4));
      ctx.strokeStyle = 'rgba(255,210,63,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 8 + Math.sin(t * 5) * 1.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.font = 'bold 11px "Fredoka","Noto Sans TC",sans-serif';
      ctx.textAlign = dir > 0 ? 'left' : 'right';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(20,40,70,0.85)';
      ctx.fillStyle = '#fff6c9';
      ctx.strokeText(`${rw} 離場點`, top.x + dir * 26, top.y + 6);
      ctx.fillText(`${rw} 離場點`, top.x + dir * 26, top.y + 6);
      ctx.restore();
    }
  }

  // ------------------------------------------------------------------ 班機
  private visualScale(f: Flight): number {
    return 1.3 * (f.model === 'DH8B' ? this.tuning.dh8bVisualScale : f.model === 'B777' ? this.tuning.b777VisualScale : this.tuning.b737VisualScale);
  }

  /** 空中班機依編號錯開三個視覺高度層，擠在同一處盤旋時機身也不會疊在一起。 */
  private altitudeOf(f: Flight): number {
    if (f.altitude < 0.3) return f.altitude;
    let h = 0;
    for (let i = 0; i < f.id.length; i++) h = (h * 31 + f.id.charCodeAt(i)) % 97;
    return f.altitude + (h % 3) * 0.22 * Math.min(1, f.altitude);
  }

  private edgeAlpha(f: Flight): number {
    if (f.altitude < 0.06) return 1;
    const m = Math.min(f.pos.x, WORLD_WIDTH - f.pos.x, f.pos.y, WORLD_HEIGHT - f.pos.y);
    return Math.max(0, Math.min(1, (m + 10) / 80));
  }

  private drawFlightShadows(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const f of state.flights) {
      if (f.phase === 'COMPLETED') continue;
      const s = this.visualScale(f);
      const L = planeLength(f.model) * s;
      const over = inIsland(f.pos) ? GROUND_Z : 0.3;
      const k = 1 - Math.min(1, f.altitude) * 0.3;
      ctx.save();
      ctx.transform(...groundMatrix(over));
      ctx.translate(f.pos.x, f.pos.y);
      ctx.rotate(f.heading);
      ctx.fillStyle = `rgba(14,30,52,${(0.3 - Math.min(1, f.altitude) * 0.12) * this.edgeAlpha(f)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, L * 0.5 * k, L * 0.2 * k, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawPlane(ctx: CanvasRenderingContext2D, state: GameState, f: Flight, t: number): void {
    const scale = this.visualScale(f);
    const R = planeBodyRadius(f.model) * scale;
    const anim = this.animatePlane(f, t);
    const lift = GROUND_Z + this.altitudeOf(f) * ALT_LIFT + R * 0.95;
    const bank = Math.max(-0.45, Math.min(0.45, f.bankAngle * 1.3));
    const xf = makeXform(f.pos.x, f.pos.y, lift, f.heading, bank, -anim.pitch * 1.1, scale);
    const faces: Face[] = placeFaces(planeLocalFaces(f.model, f.airline, f.special), xf);
    const dim = (this.isAuto?.(f) ?? false) ? 0.45 : 1;
    const alpha = dim * this.edgeAlpha(f);
    if (alpha <= 0.01) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    // 起落架：在地面或進場時畫黑色小輪
    if (anim.gearDown) {
      const gear: Face[] = [];
      const L = planeLength(f.model);
      for (const [gf, gr] of [[0.28 * L, 0], [-0.08 * L, 5.2], [-0.08 * L, -5.2]] as [number, number][]) {
        const a = xf([gf - 2, gr - 1.2, -R / scale * 1.0], true);
        const b = xf([gf + 2, gr + 1.2, -R / scale * 1.0 + 3.2], true);
        gear.push({ pts: [[a[0], a[1], a[2]], [b[0], a[1], a[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]], color: '#2a2d38', n: [0, 0, 1], flat: true, twoSided: true });
      }
      drawFaces(ctx, gear, 'rgba(0,0,0,0)');
    }
    drawFaces(ctx, faces);

    // 螺旋槳：旋轉葉片＋半透明圓盤
    if (hasProps(f.model) && anim.engineOn) {
      const L = planeLength(f.model);
      const ang = t * 38 + anim.seed;
      const pr = 11;
      const pts: Vec2[] = [];
      const disc: Vec2[] = [];
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        const q = xf([0.52 * L, Math.cos(a) * pr, Math.sin(a) * pr - 0.8], true);
        disc.push(project(q[0], q[1], q[2]));
      }
      ctx.fillStyle = 'rgba(40,50,80,0.22)';
      ctx.beginPath();
      disc.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,34,52,0.85)';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      for (let b = 0; b < 2; b++) {
        const a = ang + b * Math.PI;
        const q1 = xf([0.52 * L, Math.cos(a) * pr, Math.sin(a) * pr - 0.8], true);
        const q2 = xf([0.52 * L, 0, -0.8], true);
        const p1 = project(q1[0], q1[1], q1[2]);
        const p2 = project(q2[0], q2[1], q2[2]);
        ctx.beginPath();
        ctx.moveTo(p2.x, p2.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      void pts;
    }
    // 導航燈：機背紅色防撞燈、翼尖閃光
    if (anim.engineOn) {
      const L = planeLength(f.model);
      const beacon = (t * 1.2 + anim.seed) % 1 < 0.14;
      if (beacon) {
        const q = xf([-0.04 * L, 0, planeBodyRadius(f.model) + 0.8], true);
        const p = project(q[0], q[1], q[2]);
        ctx.fillStyle = 'rgba(255,70,70,0.95)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 空中班機：機身到影子的垂直細線，方便判斷高度與位置
    if (f.altitude > 0.12) {
      const base = project(f.pos.x, f.pos.y, inIsland(f.pos) ? GROUND_Z : 0.3);
      const top = project(f.pos.x, f.pos.y, lift - R);
      ctx.save();
      ctx.globalAlpha = 0.28 * alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();
      ctx.restore();
    }

    // 選取：地面上的金色環
    if (f.id === state.selectedFlightId) {
      const L = planeLength(f.model) * scale;
      const gz = inIsland(f.pos) ? GROUND_Z + 0.4 : 0.6;
      ctx.save();
      ctx.transform(...groundMatrix(gz));
      ctx.translate(f.pos.x, f.pos.y);
      ctx.rotate(t * 0.8);
      ctx.strokeStyle = '#ffe552';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([9, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, L * 0.62 + Math.sin(t * 6) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // SOS：紅色閃光
    if (f.special === 'SOS') {
      const p = project(f.pos.x, f.pos.y, lift + R + 4);
      const pulse = 0.4 + 0.6 * Math.abs(Math.sin(t * 6));
      ctx.save();
      ctx.fillStyle = `rgba(255,72,72,${0.55 * pulse})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10 + pulse * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // 心情圖示
    const top = project(f.pos.x, f.pos.y, lift + R * 2.4);
    this.drawMood(ctx, f, anim.expression, top, t + anim.seed);
  }

  private drawMood(ctx: CanvasRenderingContext2D, f: Flight, expression: string, at: Vec2, t: number): void {
    ctx.save();
    if (expression === 'happy') {
      for (let i = 0; i < 3; i++) {
        const p = (t * 0.9 + i / 3) % 1;
        const a = i * 2.1 + t * 0.4;
        const x = at.x + Math.cos(a) * (14 + p * 8);
        const y = at.y + 8 + Math.sin(a) * 8 - p * 8;
        const s = 3.4 * Math.sin(p * Math.PI);
        ctx.fillStyle = '#fff29a';
        ctx.beginPath();
        ctx.moveTo(x, y - s * 1.6);
        ctx.lineTo(x + s * 0.5, y - s * 0.5);
        ctx.lineTo(x + s * 1.6, y);
        ctx.lineTo(x + s * 0.5, y + s * 0.5);
        ctx.lineTo(x, y + s * 1.6);
        ctx.lineTo(x - s * 0.5, y + s * 0.5);
        ctx.lineTo(x - s * 1.6, y);
        ctx.lineTo(x - s * 0.5, y - s * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (f.visualMood === 'sweat' || f.special === 'SOS' || f.phase === 'GO_AROUND') {
      const drip = (t * 1.6) % 1;
      const x = at.x + 18;
      const y = at.y + 4 + drip * 8;
      ctx.globalAlpha = 1 - drip * 0.6;
      ctx.fillStyle = '#6bd4ff';
      ctx.strokeStyle = '#1f3a5a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 4, y + 2);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 4, y + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (expression === 'sleepy') {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(40,34,30,0.7)';
      ctx.lineWidth = 2.4;
      ctx.font = 'bold 11px "Fredoka",sans-serif';
      const p = (t * 0.45) % 1;
      ctx.globalAlpha = Math.sin(p * Math.PI);
      ctx.strokeText('z', at.x + 14 + p * 8, at.y - p * 14);
      ctx.fillText('z', at.x + 14 + p * 8, at.y - p * 14);
    }
    ctx.restore();
  }

  /** 呼號牌：菱形狀態徽章＋色帶名牌（致敬資訊卡的黃色標題帶與菱形等級徽章）。 */
  private drawTag(ctx: CanvasRenderingContext2D, f: Flight, selected: boolean, t: number): void {
    const info = AIRLINES[f.airline];
    const scale = this.visualScale(f);
    const R = planeBodyRadius(f.model) * scale;
    const a = this.edgeAlpha(f) * ((this.isAuto?.(f) ?? false) ? 0.55 : 1);
    if (a <= 0.02) return;
    const base = project(f.pos.x, f.pos.y, GROUND_Z + this.altitudeOf(f) * ALT_LIFT + R * 2.2);
    const anchor = { x: base.x + 16, y: base.y - 10 };
    const label = `${f.special === 'VIP' ? '★' : f.special === 'SOS' ? '⚠' : ''}${f.callsign}`;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = 'bold 9px "Fredoka","Noto Sans TC",sans-serif';
    const w = ctx.measureText(label).width + 16;
    const h = 13;
    const bx = anchor.x - w / 2 + 3;
    const by = anchor.y - h;
    ctx.fillStyle = selected ? '#ffe27a' : '#fbf4e0';
    ctx.strokeStyle = selected ? '#9b6409' : '#2b3150';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(bx, by, w, h, 3);
    ctx.fill();
    ctx.stroke();
    // 上緣航空公司色帶
    ctx.fillStyle = info.color;
    ctx.fillRect(bx + 1, by + 1, w - 2, 2);
    // 菱形徽章
    const needsAction = f.phase === 'HOLDING' || f.phase === 'READY_DEP' || f.phase === 'HOLD_SHORT' || f.phase === 'LINE_UP';
    const dx = bx;
    const dy = by + h / 2 + 1;
    const r = 5;
    ctx.fillStyle = f.special === 'SOS' ? '#ff4d4d' : needsAction ? '#37d67a' : '#26304f';
    ctx.strokeStyle = '#fbf4e0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(dx, dy - r);
    ctx.lineTo(dx + r, dy);
    ctx.lineTo(dx, dy + r);
    ctx.lineTo(dx - r, dy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = selected ? '#231b0e' : '#22283f';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 8, by + h / 2 + 1.5);
    void t;
    ctx.restore();
  }

  // ------------------------------------------------------------------ 特效字卡
  private drawPuffs(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const s of state.smokes) {
      const p = project(s.x, s.y, GROUND_Z + 5 + s.age * 10);
      const a = Math.max(0, 1 - s.age / s.duration);
      ctx.save();
      ctx.globalAlpha = a * 0.6;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2;
        const rr = s.radius * 0.9;
        const x = p.x + Math.cos(ang) * rr;
        const y = p.y + Math.sin(ang) * rr * 0.75;
        if (k) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFloatingText(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const p of state.popups) {
      const alpha = Math.max(0, 1 - Math.pow(p.age / p.duration, 2));
      const rise = p.age * this.tuning.popupRiseSpeed;
      const at = project(p.pos.x, p.pos.y + rise, GROUND_Z + 40);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 16px "Fredoka","Noto Sans TC",sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#1f1812';
      ctx.lineWidth = 4;
      ctx.strokeText(p.text, at.x, at.y - rise * 0.9);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, at.x, at.y - rise * 0.9);
      ctx.restore();
    }
  }
}
