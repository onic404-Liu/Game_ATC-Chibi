import {
  AIRLINES,
  buildApproachPath,
  HOLD_EXITS,
  distance,
  getHoldingPreviewPoints,
  GROUND_NODES,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../game/map';
import { Flight, GameState, GateId, Vec2 } from '../game/types';
import { describeOccupancy, runwayOccupancy } from '../game/sim/airportResources';
import { gateRouteFor, GateRoute } from '../game/sim/gateRoute';
import { ForkPoint, forkPoints, rerouteAtFork, routeLanes, routeSeconds, trafficOnRoute } from '../game/sim/routeEdit';
import { DEFAULT_TUNING, GameTuning } from '../game/tuning';
import { assets, AssetKey } from './assets';
import { drawAirfield, drawBackdrop, drawIsland, drawLandClouds, drawTerminal, drawThundercloud, drawTowersAndFlora } from './scene';
import { BODY_FRAMES, Expression, PlaneSpriteAtlas } from './planeSprites';

const HOLDING_PREVIEW = getHoldingPreviewPoints(52);
const OUTLINE = '#2a221d';

export class IslandCanvasRenderer {
  private flipState = new Map<string, { v: number; t: number }>();
  public zoomMode: 'NORMAL' | 'ZOOM_ISLAND' = 'NORMAL';
  public tuning: GameTuning = { ...DEFAULT_TUNING };
  private readonly sprites = new PlaneSpriteAtlas();
  /** 目前選取班機路線上的分岔點（每格重算；給點選／拖曳命中判斷用）。 */
  private forkHandles: { flightId: string; gate: GateId; route: GateRoute; forks: ForkPoint[] } | null = null;
  /** 玩家正在拖曳的分岔點與目前指向的分支（畫黃色預覽路線）。 */
  public dragFork: { node: string; alt: string | null } | null = null;
  /** 路線預覽旁的取捨說明（距離、擁擠），給 UI 讀。 */
  private lastFlights: Flight[] = [];
  public routeInfo: { seconds: number; lanes: string; traffic: number } | null = null;

  public toggleZoom(): 'NORMAL' | 'ZOOM_ISLAND' {
    this.zoomMode = this.zoomMode === 'NORMAL' ? 'ZOOM_ISLAND' : 'NORMAL';
    return this.zoomMode;
  }

  /** 系統自動處理的班機（不是玩家負責的席位）：畫成半透明，點不到。 */
  public isAuto: ((f: Flight) => boolean) | null = null;

  public hitTestFlight(canvas: HTMLCanvasElement, clientX: number, clientY: number, state: GameState): Flight | null {
    const rect = canvas.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * WORLD_WIDTH;
    const sy = ((clientY - rect.top) / rect.height) * WORLD_HEIGHT;
    const worldPt = this.screenToWorld(sx, sy);

    let best: Flight | null = null;
    let bestDist = this.tuning.clickHitRadiusPx;
    for (const f of state.flights) {
      if (f.phase === 'COMPLETED' || this.isAuto?.(f)) continue;
      const hitPos = { x: f.pos.x, y: f.pos.y - f.altitude * 16 };
      const d = distance(worldPt, hitPos);
      if (d < bestDist) {
        bestDist = d;
        best = f;
      }
    }
    return best;
  }

  /** 螢幕座標 → 世界座標（含近景縮放）。 */
  public clientToWorld(canvas: HTMLCanvasElement, clientX: number, clientY: number): Vec2 {
    const rect = canvas.getBoundingClientRect();
    return this.screenToWorld(((clientX - rect.left) / rect.width) * WORLD_WIDTH, ((clientY - rect.top) / rect.height) * WORLD_HEIGHT);
  }

  /** 點到路線上的分岔小圓點（沒點到回傳 null）。 */
  public hitTestFork(canvas: HTMLCanvasElement, clientX: number, clientY: number): { flightId: string; gate: GateId; fork: ForkPoint } | null {
    const h = this.forkHandles;
    if (!h) return null;
    const w = this.clientToWorld(canvas, clientX, clientY);
    let best: ForkPoint | null = null;
    let bestD = 18;
    for (const fk of h.forks) {
      const d = distance(w, GROUND_NODES[fk.node].pos);
      if (d < bestD) {
        bestD = d;
        best = fk;
      }
    }
    return best ? { flightId: h.flightId, gate: h.gate, fork: best } : null;
  }

  /** 世界座標（含高度偏移）換算為畫布元素內的版面像素（舞台座標，不受 CSS 縮放影響）。 */
  public flightToCanvasPx(f: Flight, layoutW: number, layoutH: number): Vec2 {
    return this.worldToCanvasPx({ x: f.pos.x, y: f.pos.y - f.altitude * 16 }, layoutW, layoutH);
  }

  /** 任意世界座標換算為畫布元素內的版面像素（會套用目前的縮放模式）。 */
  public worldToCanvasPx(p: Vec2, layoutW: number, layoutH: number): Vec2 {
    let x = p.x;
    let y = p.y;
    if (this.zoomMode === 'ZOOM_ISLAND') {
      const z = this.tuning.islandZoomScale;
      x = 575 + (x - 575) * z;
      y = 465 + (y - 465) * z;
    }
    return { x: (x / WORLD_WIDTH) * layoutW, y: (y / WORLD_HEIGHT) * layoutH };
  }

  protected screenToWorld(sx: number, sy: number): Vec2 {
    if (this.zoomMode === 'NORMAL') return { x: sx, y: sy };
    const cx = 575;
    const cy = 465;
    const z = this.tuning.islandZoomScale;
    return {
      x: cx + (sx - cx) / z,
      y: cy + (sy - cy) / z,
    };
  }

  public render(canvas: HTMLCanvasElement, state: GameState, nowSec: number, previewGate: GateId | null = null): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    // 舞台以 CSS transform 縮放，getBoundingClientRect 回傳縮放後的實際像素，
    // 以此決定畫布解析度，縮放時才不會模糊；比例固定為 3:2，不會變形。
    const box = canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.round(box.width * dpr));
    const targetH = Math.max(1, Math.round(box.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(targetW / WORLD_WIDTH, targetH / WORLD_HEIGHT);

    // 1. Sky + Horizon + Ocean + Clouds + Boats (background)
    drawBackdrop(ctx, nowSec, state.wind);

    // Apply subtle zoom-in toward island if toggled
    if (this.zoomMode === 'ZOOM_ISLAND') {
      const z = this.tuning.islandZoomScale;
      ctx.save();
      ctx.translate(575, 465);
      ctx.scale(z, z);
      ctx.translate(-575, -465);
    }

    // 2. Kawaii 2.5D Isometric Island, Runway, Taxiways, Gates, Terminal, Towers
    drawIsland(ctx, nowSec);
    drawAirfield(ctx, state, nowSec);
    drawTerminal(ctx, state, nowSec);
    drawTowersAndFlora(ctx, nowSec);
    drawLandClouds(ctx);

    // 3. Holding Racetrack & Selected Flight Preview Path
    this.drawHoldingPattern(ctx, nowSec);
    this.drawHoldExitFlag(ctx, state, nowSec);
    this.drawRunwayStatus(ctx, state, nowSec);
    this.drawSelectedFlightGuides(ctx, state, nowSec, previewGate);

    // 4. Smoke puffs
    this.drawSmokes(ctx, state);

    // 5. Aircraft sorted by altitude/y so airborne fly cleanly over ground
    const visibleFlights = state.flights
      .filter((f) => f.phase !== 'COMPLETED')
      .sort((a, b) => a.altitude - b.altitude || a.pos.y - b.pos.y);

    for (const f of visibleFlights) {
      const dim = this.isAuto?.(f) ?? false;
      if (dim) {
        ctx.save();
        ctx.globalAlpha = 0.45;
      }
      this.drawFlight(ctx, f, f.id === state.selectedFlightId, nowSec);
      if (dim) ctx.restore();
    }

    // 6. Wave 3 Thundercloud (if active)
    if (state.thundercloud.active) {
      drawThundercloud(ctx, state, nowSec);
    }

    // 7. Floating score & alert popups
    this.drawPopups(ctx, state);

    if (this.zoomMode === 'ZOOM_ISLAND') {
      ctx.restore();
    }

    ctx.restore();
  }

  protected drawHoldingPattern(ctx: CanvasRenderingContext2D, nowSec: number): void {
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

  /** 跑道占用顯示：跑道面上方一顆標籤，說明現在誰在用、還要多久淨空；占用時整條跑道泛紅光。 */
  private drawRunwayStatus(ctx: CanvasRenderingContext2D, state: GameState, nowSec: number): void {
    const a = GROUND_NODES.RWY_09_TH.pos;
    const b = GROUND_NODES.RWY_27_TH.pos;
    const busy = runwayOccupancy({ state }, '');
    ctx.save();
    if (busy) {
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 5);
      ctx.strokeStyle = busy.use === 'lineup' ? `rgba(255, 190, 40, ${0.28 + 0.14 * pulse})` : `rgba(255, 80, 70, ${0.26 + 0.12 * pulse})`;
      ctx.lineWidth = 22;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    const label = busy ? `跑道占用：${describeOccupancy(busy)}` : '跑道淨空';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    const w = ctx.measureText(label).width + 16;
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2 - 26;
    ctx.fillStyle = busy ? (busy.use === 'lineup' ? 'rgba(255, 238, 190, 0.95)' : 'rgba(255, 214, 208, 0.95)') : 'rgba(214, 255, 226, 0.88)';
    ctx.strokeStyle = busy ? (busy.use === 'lineup' ? '#b07a00' : '#c0392b') : '#2e9e5b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - 12, w, 18, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = busy ? (busy.use === 'lineup' ? '#6b4a00' : '#8c1d12') : '#17653a';
    ctx.fillText(label, cx, cy + 1);
    ctx.restore();
  }

  /** 每條跑道各一個離場點：小旗子＋跑道標示；預約班機機上顯示「RWY・倒數秒」。 */
  private drawHoldExitFlag(ctx: CanvasRenderingContext2D, state: GameState, nowSec: number): void {
    const reserved = state.flights.filter((f) => f.phase === 'HOLDING' && f.pendingRunway);
    for (const rw of ['09', '27'] as const) {
      const { x, y } = HOLD_EXITS[rw].pos;
      const mine = reserved.some((f) => f.pendingRunway === rw);
      const labelLeft = rw === '27'; // 右端的旗子字往左寫，避免蓋到右上角雷達
      ctx.save();
      // 旗桿與旗面
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(x, y + 4);
      ctx.lineTo(x, y - 30);
      ctx.stroke();
      const wave = Math.sin(nowSec * 4) * 2;
      const dir = labelLeft ? -1 : 1;
      ctx.fillStyle = mine ? '#ffd23f' : '#ff7a59';
      ctx.strokeStyle = '#7a3a1c';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y - 30);
      ctx.quadraticCurveTo(x + dir * 10, y - 33 + wave, x + dir * 20, y - 26);
      ctx.quadraticCurveTo(x + dir * 10, y - 22 - wave, x, y - 19);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 離場點圓環
      ctx.strokeStyle = 'rgba(255, 210, 63, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 7 + Math.sin(nowSec * 5) * 1.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = labelLeft ? 'right' : 'left';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(20, 40, 70, 0.85)';
      ctx.fillStyle = '#fff6c9';
      const text = `${rw} 離場點`;
      ctx.strokeText(text, x + dir * 24, y - 24);
      ctx.fillText(text, x + dir * 24, y - 24);
      ctx.restore();
    }

    // 預約中的班機：機上顯示「RWY・倒數秒」
    for (const f of reserved) {
      const label = `RWY ${f.pendingRunway}・${Math.ceil(f.exitEtaSec ?? 0)}s`;
      ctx.save();
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      const tx = f.pos.x;
      const ty = f.pos.y - f.altitude * 16 - 34;
      const w = ctx.measureText(label).width + 12;
      ctx.fillStyle = 'rgba(255, 244, 190, 0.95)';
      ctx.strokeStyle = '#a56a12';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(tx - w / 2, ty - 12, w, 17, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#6b3c00';
      ctx.fillText(label, tx, ty + 1);
      ctx.restore();
    }
  }

  protected drawSelectedFlightGuides(ctx: CanvasRenderingContext2D, state: GameState, nowSec: number, previewGate: GateId | null): void {
    const sel = state.flights.find((f) => f.id === state.selectedFlightId);
    if (!sel || sel.phase === 'COMPLETED') return;

    ctx.save();
    if (sel.phase === 'HOLDING') {
      // 從離場點出發的固定進場航線：已預約者畫預約的跑道，否則畫推薦的逆風跑道
      const preview = buildApproachPath(sel.pendingRunway ?? state.wind.recommendedRunway);
      ctx.strokeStyle = sel.pendingRunway ? 'rgba(255, 229, 92, 0.85)' : 'rgba(125, 255, 175, 0.55)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -nowSec * 20;
      ctx.beginPath();
      const exitPos = HOLD_EXITS[sel.pendingRunway ?? state.wind.recommendedRunway].pos;
      ctx.moveTo(exitPos.x, exitPos.y);
      for (const wp of preview) {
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
    } else if (sel.phase === 'TAXI_OUT' && sel.taxiPath.length > 0) {
      this.strokeGroundRoute(ctx, sel.pos, sel.taxiPath, '#8ef5ff', 3, nowSec);
    }

    // 落地班機：滑行到停機門的路線預覽（已指定的門＝實線色；滑鼠停在指令上＝黃色預覽）
    this.forkHandles = null;
    this.routeInfo = null;
    this.lastFlights = state.flights;
    if (sel.isArrival) {
      const gate = previewGate ?? sel.assignedGate;
      const route = gate ? gateRouteFor(sel, gate) : null;
      if (gate && route) {
        const isPreview = previewGate !== null && previewGate !== sel.assignedGate;
        const from = route.fromPlane ? sel.pos : null;
        this.strokeGroundRoute(ctx, from, route.nodes, isPreview ? '#ffe55c' : '#8ef5ff', 3.2, nowSec);
        const g = GROUND_NODES[gate].pos;
        ctx.setLineDash([]);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(g.x, g.y, 16 + Math.sin(nowSec * 5) * 1.5, 0, Math.PI * 2);
        ctx.stroke();
        this.routeInfo = {
          seconds: Math.round(routeSeconds(route.nodes, this.tuning.taxiSpeed, from, route.prev)),
          lanes: routeLanes(route.nodes).join('→'),
          traffic: trafficOnRoute(state.flights, sel.id, route.nodes),
        };
        if (!isPreview && sel.assignedGate === gate) this.drawForkHandles(ctx, sel, gate, route, nowSec);
      }
    }
    ctx.restore();
  }

  /** 路線分岔點：可點（換下一條分支）或拖向另一條路（換路）的小圓點。 */
  private drawForkHandles(ctx: CanvasRenderingContext2D, sel: Flight, gate: GateId, route: GateRoute, nowSec: number): void {
    const forks = forkPoints(route.nodes, gate, route.prev);
    this.forkHandles = { flightId: sel.id, gate, route, forks };
    if (forks.length === 0) return;
    if (this.dragFork && !route.nodes.includes(this.dragFork.node)) this.dragFork = null;

    // 拖曳中：把新路線畫成黃色預覽
    const drag = this.dragFork;
    if (drag?.alt) {
      const idx = route.nodes.indexOf(drag.node);
      const next = rerouteAtFork(route.nodes, idx, drag.alt, gate, idx === 0 ? route.prev : null);
      if (next) {
        this.strokeGroundRoute(ctx, route.fromPlane ? sel.pos : null, next, '#ffe55c', 3.6, nowSec);
        this.routeInfo = {
          seconds: Math.round(routeSeconds(next, this.tuning.taxiSpeed, route.fromPlane ? sel.pos : null, route.prev)),
          lanes: routeLanes(next).join('→'),
          traffic: trafficOnRoute(this.lastFlights, sel.id, next),
        };
      }
    }

    ctx.save();
    ctx.setLineDash([]);
    for (const fk of forks) {
      const p = GROUND_NODES[fk.node].pos;
      const active = drag?.node === fk.node;
      // 往每個可走分支伸出一小段淡色箭頭，暗示「往這邊拖」
      for (const o of fk.options) {
        const q = GROUND_NODES[o].pos;
        const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const ux = (q.x - p.x) / len;
        const uy = (q.y - p.y) / len;
        const chosen = o === route.nodes[fk.index + 1];
        ctx.strokeStyle = active && drag?.alt === o ? '#ffe55c' : chosen ? 'rgba(142,245,255,0.9)' : 'rgba(255,255,255,0.8)';
        ctx.lineWidth = chosen ? 2.4 : 2.8;
        ctx.beginPath();
        ctx.moveTo(p.x + ux * 7, p.y + uy * 7);
        ctx.lineTo(p.x + ux * 17, p.y + uy * 17);
        ctx.stroke();
        if (!chosen) {
          ctx.fillStyle = ctx.strokeStyle;
          ctx.beginPath();
          ctx.arc(p.x + ux * 19, p.y + uy * 19, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      const r = 6.5 + Math.sin(nowSec * 5 + fk.index) * 0.8 + (active ? 2 : 0);
      ctx.fillStyle = '#fff8d8';
      ctx.strokeStyle = active ? '#ff9f1c' : '#2a221d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ff9f1c';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // 取捨提示：走哪些滑行道、距離、路上有幾架班機
    const info = this.routeInfo;
    if (info && forks.length > 0) {
      const mid = GROUND_NODES[route.nodes[Math.floor(route.nodes.length / 2)]].pos;
      const text = `${info.lanes || '—'}　約 ${info.seconds} 秒　${info.traffic > 0 ? `路上 ${info.traffic} 架` : '暢通'}`;
      ctx.font = 'bold 11px "Fredoka", "Noto Sans TC", sans-serif';
      const w = ctx.measureText(text).width + 14;
      const x = mid.x - w / 2;
      const y = mid.y + 20;
      ctx.fillStyle = 'rgba(30, 38, 58, 0.88)';
      ctx.strokeStyle = drag?.alt ? '#ffe55c' : '#8ef5ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, w, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, mid.x, y + 9.5);
    }
    ctx.restore();
  }

  /** 沿節點畫虛線（from 為 null 時從第一個節點開始）。 */
  private strokeGroundRoute(ctx: CanvasRenderingContext2D, from: Vec2 | null, nodes: string[], color: string, width: number, nowSec: number): void {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash([5, 5]);
    ctx.lineDashOffset = -nowSec * 24;
    ctx.beginPath();
    let started = false;
    if (from) {
      ctx.moveTo(from.x, from.y);
      started = true;
    }
    for (const nid of nodes) {
      const node = GROUND_NODES[nid];
      if (!node) continue;
      if (started) ctx.lineTo(node.pos.x, node.pos.y);
      else ctx.moveTo(node.pos.x, node.pos.y);
      started = true;
    }
    ctx.stroke();
  }

  private drawFlight(ctx: CanvasRenderingContext2D, f: Flight, isSelected: boolean, nowSec: number): void {
    const info = AIRLINES[f.airline];
    const elevation = f.altitude * 16;
    const drawX = f.pos.x;
    const drawY = f.pos.y - elevation;
    const modelScale =
      f.model === 'DH8B'
        ? this.tuning.dh8bVisualScale
        : f.model === 'B777'
        ? this.tuning.b777VisualScale
        : this.tuning.b737VisualScale;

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

    // Golden star selection ring
    if (isSelected) {
      const ringImg = assets.get('vfx_select_ring');
      if (ringImg) {
        const size = 74 * modelScale;
        ctx.save();
        ctx.translate(drawX, drawY);
        ctx.rotate(nowSec * 0.7);
        ctx.drawImage(ringImg, -size / 2, -size / 2, size, size);
        ctx.restore();
      } else {
        ctx.save();
        ctx.strokeStyle = '#ffe552';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(drawX, drawY, 27 * modelScale + Math.sin(nowSec * 6) * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // SOS blinking red aura
    if (f.special === 'SOS') {
      ctx.save();
      const pulse = 0.4 + 0.6 * Math.abs(Math.sin(nowSec * 6));
      ctx.strokeStyle = `rgba(255, 72, 72, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(drawX, drawY, 25 * modelScale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Sprite-based chibi plane + procedural motion
    const anim = this.animatePlane(f, nowSec);
    const facingLeft = Math.cos(f.heading) < -0.15;
    const planeKey: AssetKey =
      f.special === 'VIP'
        ? 'plane_vip_crown'
        : f.special === 'SOS'
        ? 'plane_sos'
        : (`plane_${f.airline}_${f.model}` as AssetKey);
    const spriteImg = assets.get(planeKey);

    ctx.save();
    ctx.translate(drawX, drawY + anim.bob);
    ctx.scale(modelScale, modelScale);
    // 左右翻面：水平縮放在 ±1 間平順過渡（約 0.2 秒），不要一格就鏡射
    const flip = this.flipState.get(f.id) ?? { v: facingLeft ? -1 : 1, t: nowSec };
    const flipTarget = facingLeft ? -1 : 1;
    const flipStep = 10 * Math.max(0, Math.min(0.1, nowSec - flip.t));
    flip.v += Math.max(-flipStep, Math.min(flipStep, flipTarget - flip.v));
    flip.t = nowSec;
    this.flipState.set(f.id, flip);
    ctx.scale(Math.abs(flip.v) < 0.06 ? 0.06 * Math.sign(flip.v || 1) : flip.v, 1);
    ctx.rotate(Math.max(-0.3, Math.min(0.3, Math.sin(f.heading) * 0.22 + f.bankAngle * 0.4 + anim.pitch)));
    // squash & stretch anchored at the wheels
    ctx.translate(0, 13);
    ctx.scale(anim.squashX, anim.squashY);
    ctx.translate(0, -13);

    if (anim.speedLines > 0) this.drawSpeedLines(ctx, nowSec + anim.seed, anim.speedLines);

    if (spriteImg) {
      if (anim.gearDown) this.drawGearOverlay(ctx);

      const baseW = 62;
      const baseH = baseW * (spriteImg.naturalHeight / spriteImg.naturalWidth);
      ctx.drawImage(spriteImg, -baseW / 2, -baseH / 2 - 2, baseW, baseH);

      if (f.model === 'DH8B' && anim.engineOn) {
        this.drawPropBlur(ctx, nowSec + anim.seed);
      }

      if (f.special === 'SOS') {
        const siren = 0.35 + 0.65 * Math.abs(Math.sin(nowSec * 9));
        const sirenImg = assets.get('vfx_sos_siren');
        if (sirenImg) {
          const sz = 15 + siren * 4;
          ctx.save();
          ctx.globalAlpha = 0.55 + 0.45 * siren;
          ctx.drawImage(sirenImg, 7 - sz / 2, -24 - sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.save();
        ctx.fillStyle = `rgba(255, 70, 70, ${0.42 * siren})`;
        ctx.beginPath();
        ctx.arc(7, -16, 8 + siren * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      const bodySprite = this.sprites.body({
        airline: f.airline,
        model: f.model,
        vip: f.special === 'VIP',
        gearDown: anim.gearDown,
        frame: anim.frame,
      });
      PlaneSpriteAtlas.blit(ctx, bodySprite);
      PlaneSpriteAtlas.blit(ctx, this.sprites.face(anim.expression));
    }

    this.drawNavLights(ctx, f, nowSec + anim.seed, anim.engineOn);
    ctx.restore();

    // Mood VFX overlays in screen space
    if (anim.expression === 'happy') {
      const burstImg = assets.get('vfx_star_burst');
      if (burstImg) {
        const pulse = 0.88 + 0.16 * Math.sin((nowSec + anim.seed) * 7);
        const sz = 28 * modelScale * pulse;
        const bx = drawX - (facingLeft ? -18 : 18) * modelScale;
        const by = drawY + anim.bob - 20 * modelScale;
        ctx.save();
        ctx.globalAlpha = 0.92;
        ctx.drawImage(burstImg, bx - sz / 2, by - sz / 2, sz, sz);
        ctx.restore();
      } else {
        this.drawSparkles(ctx, drawX, drawY + anim.bob, nowSec + anim.seed, modelScale);
      }
    }
    {
      const faceKey: AssetKey | null =
        anim.expression === 'sleepy'
          ? 'face_sleepy'
          : f.phase === 'GO_AROUND'
          ? 'face_surprised'
          : f.visualMood === 'sweat'
          ? 'face_worried'
          : anim.expression === 'happy'
          ? 'face_happy'
          : null;
      const faceImg = faceKey ? assets.get(faceKey) : null;
      if (faceImg) {
        const sz = 15 * modelScale;
        ctx.drawImage(faceImg, drawX - sz / 2, drawY + anim.bob - 31 * modelScale - sz / 2, sz, sz);
      }
    }
    if (anim.expression === 'sleepy') this.drawSnooze(ctx, drawX, drawY, nowSec + anim.seed, modelScale);
    if (f.visualMood === 'sweat' || f.special === 'SOS' || f.phase === 'GO_AROUND') {
      const sweatImg = assets.get('vfx_sweat');
      if (sweatImg) {
        const bobSweat = Math.sin((nowSec + anim.seed) * 6) * 2;
        const sz = 20 * modelScale;
        const sx = drawX + (facingLeft ? -19 : 19) * modelScale;
        const sy = drawY + anim.bob - 15 * modelScale + bobSweat;
        ctx.save();
        ctx.drawImage(sweatImg, sx - sz / 2, sy - sz / 2, sz, sz);
        ctx.restore();
      } else {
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
    }

    // Callsign badge pill above plane
    const tag = f.special === 'VIP' ? '★' : f.special === 'SOS' ? '⚠' : '';
    const label = `${tag}${f.callsign}`;
    ctx.save();
    ctx.font = 'bold 11px "Fredoka", "Noto Sans TC", sans-serif';
    const w = ctx.measureText(label).width + 18;
    const bx = drawX - w / 2;
    const by = drawY - 35 * modelScale;

    ctx.fillStyle = isSelected ? '#ffe76b' : 'rgba(22, 33, 56, 0.85)';
    ctx.strokeStyle = isSelected ? '#9b6409' : info.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, w, 17, 8);
    ctx.fill();
    ctx.stroke();

    // Status dot
    const needsAction = f.phase === 'HOLDING' || f.phase === 'READY_DEP' || f.phase === 'HOLD_SHORT' || f.phase === 'LINE_UP';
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

  private drawGearOverlay(ctx: CanvasRenderingContext2D): void {
    const gearImg = assets.get('vfx_gear');
    if (gearImg) {
      for (const [gx, gy] of [
        [-6, 15.5],
        [-1, 16.5],
        [12.5, 14.5],
      ]) {
        const h = 12;
        const w = h * (gearImg.naturalWidth / gearImg.naturalHeight);
        ctx.drawImage(gearImg, gx - w / 2, gy + 3 - h, w, h);
      }
      return;
    }
    ctx.save();
    ctx.strokeStyle = OUTLINE;
    ctx.lineCap = 'round';
    for (const [gx, gy] of [
      [-6, 15.5],
      [-1, 16.5],
      [12.5, 14.5],
    ]) {
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(gx, gy - 6);
      ctx.lineTo(gx, gy);
      ctx.stroke();

      ctx.fillStyle = '#332d2b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(gx, gy, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#d4dce6';
      ctx.beginPath();
      ctx.arc(gx, gy, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPropBlur(ctx: CanvasRenderingContext2D, t: number): void {
    const blurImg = assets.get('vfx_prop_blur');
    if (blurImg) {
      const spin = 0.55 + 0.25 * Math.sin(t * 42);
      ctx.save();
      ctx.globalAlpha = spin;
      for (const [px, py, sz] of [
        [-1.5, -1.5, 22],
        [23.5, -6, 17],
      ]) {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(t * 30);
        ctx.scale(0.4, 1);
        ctx.drawImage(blurImg, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }
      ctx.restore();
      return;
    }
    ctx.save();
    const spin = 0.28 + 0.14 * Math.sin(t * 42);
    for (const [px, py, rx, ry] of [
      [-1.5, -1.5, 3.2, 10.5],
      [23.5, -6, 2.5, 8.2],
    ]) {
      ctx.fillStyle = `rgba(255, 255, 255, ${spin})`;
      ctx.strokeStyle = `rgba(42, 34, 29, ${spin * 0.7})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  protected animatePlane(f: Flight, nowSec: number) {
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
      const pitchStart = Math.max(0.2, this.tuning.takeoffLiftoffAt - 0.12);
      pitch = p > pitchStart ? -0.18 * Math.min(1, (p - pitchStart) / 0.25) : 0;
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
    // 速度線只在空中（或起飛滾行最後已離地）畫；落地後在跑道上滑行不能再有飛行中的尾跡
    const speedLines = f.phase === 'LANDING_ROLL' ? 0 : !ground && f.speedMode === 'FAST' ? 1 : f.phase === 'TAKEOFF_ROLL' ? 0.6 : 0;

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
      const x0 = -28 - phase * 22;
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
      ctx.arc(-2, -(f.model === 'B777' ? 14 : 13.5), 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    if (strobe && f.altitude > 0.04) {
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(-14, 11, 1.7, 0, Math.PI * 2);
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

  protected drawSmokes(ctx: CanvasRenderingContext2D, state: GameState): void {
    const puffImg = assets.get('vfx_smoke_puff');
    for (const s of state.smokes) {
      const alpha = Math.max(0, 1 - s.age / s.duration);
      ctx.save();
      if (puffImg) {
        const size = s.radius * 3.2;
        ctx.globalAlpha = alpha * 0.85;
        ctx.drawImage(puffImg, s.x - size / 2, s.y - size / 2, size, size * (puffImg.naturalHeight / puffImg.naturalWidth));
      } else {
        ctx.globalAlpha = alpha * 0.75;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  protected drawPopups(ctx: CanvasRenderingContext2D, state: GameState): void {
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
