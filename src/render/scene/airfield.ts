// 機場地面：跑道、滑行道、機坪、風向袋。
import { GROUND_NODES, islandToWorld, RUNWAY_HEADING_09 } from '../../game/map';
import { GameState, Vec2 } from '../../game/types';
import { assets } from '../assets';
import { OUTLINE, FONT, TAU, islandRect, polyPath } from './common';

function asphalt(ctx: CanvasRenderingContext2D, pts: Vec2[], width: number, color: string): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const path = () => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  };
  ctx.strokeStyle = 'rgba(30, 60, 20, 0.25)';
  ctx.lineWidth = width + 8;
  ctx.translate(0, 3);
  path();
  ctx.stroke();
  ctx.translate(0, -3);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = width + 5;
  path();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  path();
  ctx.stroke();
  ctx.restore();
}

/** 擴充的滑行道：機坪滑行道 B 與連接 A、B 的三條交叉道（A 與跑道出口連接道畫在島嶼底圖上）。 */
const NEW_LANES: string[][] = [
  ['C1', 'B_W', 'B_G1', 'B_X1', 'B_G2', 'B_X2', 'B_G3', 'B_X3', 'B_G4', 'B_E', 'C4'],
  ['X1', 'B_X1'],
  ['X2', 'B_X2'],
  ['X3', 'B_X3'],
  ['TX_G1', 'B_G1', 'G1'],
  ['TX_G2', 'B_G2', 'G2'],
  ['TX_G3', 'B_G3', 'G3'],
  ['TX_G4', 'B_G4', 'G4'],
];

/** 與底圖一致的滑行道配色（取自 island_airport.png 的柏油與黃色標線）。 */
const TAXI_STYLE = {
  shadow: 'rgba(30, 60, 20, 0.18)',
  edge: '#46464a',
  surface: '#6b6b6e',
  centre: '#ecbf45',
  width: 11.5,
  cornerRadius: 11,
} as const;

/** 折線轉角用圓弧連接（與底圖的圓角滑行道一致），不再是尖角或原地折返。 */
function roundedPath(ctx: CanvasRenderingContext2D, pts: Vec2[], radius: number): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    ctx.arcTo(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, radius);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

function drawExtraTaxiways(ctx: CanvasRenderingContext2D): void {
  const N = GROUND_NODES;
  const lanes = NEW_LANES.map((ids) => ids.map((id) => N[id].pos));
  // 機門前的接駁道只畫 TX→B 這一段（B→機門那段本來就是機坪停機線）
  const links = lanes.slice(1, 4).concat(lanes.slice(4).map((l) => l.slice(0, 2)));
  const paths = [lanes[0], ...links];
  const { width, cornerRadius } = TAXI_STYLE;
  const stroke = (w: number, color: string, dy = 0, dash: number[] = []) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.setLineDash(dash);
    ctx.save();
    ctx.translate(0, dy);
    for (const pts of paths) {
      roundedPath(ctx, pts, cornerRadius);
      ctx.stroke();
    }
    ctx.restore();
  };
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  stroke(width + 3, TAXI_STYLE.shadow, 2);
  stroke(width + 2.2, TAXI_STYLE.edge);
  stroke(width, TAXI_STYLE.surface);
  stroke(1.5, TAXI_STYLE.centre, 0, [6, 4.5]);
  ctx.restore();
}

export function drawAirfield(ctx: CanvasRenderingContext2D, state: GameState, t: number): void {
  const N = GROUND_NODES;
  drawExtraTaxiways(ctx);
  const rs = islandToWorld(0.05, 0.27);
  const re = islandToWorld(0.95, 0.27);
  const len = Math.hypot(re.x - rs.x, re.y - rs.y);
  const d = { x: (re.x - rs.x) / len, y: (re.y - rs.y) / len };
  const n = { x: -d.y, y: d.x };
  const at = (u: number, off = 0) => {
    const p = islandToWorld(u, 0.27);
    return { x: p.x + n.x * off, y: p.y + n.y * off };
  };

  const hasIslandArt = Boolean(assets.get('island_airport'));

  if (!hasIslandArt) {
    // Fallback procedural apron, taxiways, and runway asphalt
    const apron = islandRect(0.16, 0.56, 0.84, 0.85);
    const ag = ctx.createLinearGradient(0, apron[0].y, 0, apron[2].y);
    ag.addColorStop(0, '#b3bfcc');
    ag.addColorStop(1, '#94a3b4');
    ctx.save();
    ctx.fillStyle = ag;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    polyPath(ctx, apron);
    ctx.fill();
    ctx.stroke();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let u = 0.2; u < 0.84; u += 0.06) {
      const a = islandToWorld(u, 0.56);
      const b = islandToWorld(u, 0.85);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    for (const v of [0.64, 0.74]) {
      const a = islandToWorld(0.16, v);
      const b = islandToWorld(0.84, v);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.restore();

    const taxiColor = '#5a6475';
    asphalt(ctx, [N.C1.pos, N.C4.pos], 16, taxiColor);
    for (const k of ['1', '2', '3', '4']) asphalt(ctx, [N[`RWY_C${k}`].pos, N[`C${k}`].pos], 14, taxiColor);

    ctx.save();
    ctx.strokeStyle = '#ffd659';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(N.C1.pos.x, N.C1.pos.y);
    ctx.lineTo(N.C4.pos.x, N.C4.pos.y);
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
      ctx.moveTo(N[a].pos.x, N[a].pos.y);
      ctx.lineTo(N[b].pos.x, N[b].pos.y);
    }
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#5ab4ff';
    for (let u = 0.17; u < 0.85; u += 0.045) {
      for (const v of [0.47, 0.53]) {
        const p = islandToWorld(u, v);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.6, 0, TAU);
        ctx.fill();
      }
    }

    asphalt(ctx, [rs, re], 34, '#6c7484');
    asphalt(ctx, [rs, re], 28, '#414956');
    const bar = (u: number, off: number, length: number, width: number) => {
      const c = at(u, off);
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(c.x - (d.x * length) / 2, c.y - (d.y * length) / 2);
      ctx.lineTo(c.x + (d.x * length) / 2, c.y + (d.y * length) / 2);
      ctx.stroke();
    };

    ctx.save();
    ctx.strokeStyle = 'rgba(248, 251, 255, 0.9)';
    ctx.lineCap = 'butt';
    for (const off of [-11.5, 11.5]) {
      const a = at(0.06, off);
      const b = at(0.94, off);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const [uKeys, uTdz] of [
      [0.062, 0.135],
      [0.938, 0.865],
    ]) {
      for (const off of [-9, -6, -3, 3, 6, 9]) bar(uKeys, off, 11, 1.8);
      for (const off of [-6, 6]) bar(uTdz, off, 12, 2.6);
    }
    ctx.lineWidth = 2.4;
    ctx.setLineDash([14, 12]);
    const c0 = at(0.17);
    const c1 = at(0.83);
    ctx.beginPath();
    ctx.moveTo(c0.x, c0.y);
    ctx.lineTo(c1.x, c1.y);
    ctx.stroke();
    ctx.restore();
  }

  // Runway designation numbers (crisp operational overlay on active end)
  const rec = state.wind.recommendedRunway;
  for (const [u, text] of [
    [0.108, '09'],
    [0.892, '27'],
  ] as const) {
    const p = at(u);
    const active = rec === text;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(RUNWAY_HEADING_09);
    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(30, 34, 42, 0.85)';
    ctx.strokeText(text, 0, 0);
    if (active) {
      ctx.shadowColor = '#ffe875';
      ctx.shadowBlur = 10 + Math.sin(t * 4) * 4;
    }
    ctx.fillStyle = active ? '#ffe875' : 'rgba(255, 255, 255, 0.88)';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  // 強風順風而暫停使用的跑道端：紅色叉叉
  const locked = state.wind.lockedRunway;
  if (locked) {
    const p = at(locked === '09' ? 0.17 : 0.83);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.globalAlpha = 0.75 + Math.sin(t * 5) * 0.2;
    ctx.strokeStyle = '#ff4d4d';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-14, -14);
    ctx.lineTo(14, 14);
    ctx.moveTo(14, -14);
    ctx.lineTo(-14, 14);
    ctx.stroke();
    ctx.restore();
  }

  // Runway edge lights + green threshold + chasing rabbit approach lights on active end
  if (!hasIslandArt) {
    for (let u = 0.07; u <= 0.931; u += 0.045) {
      for (const off of [-15.5, 15.5]) {
        const p = at(u, off);
        ctx.fillStyle = '#fff4c2';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.7, 0, TAU);
        ctx.fill();
      }
    }
  }
  const activeEnd = rec === '09' ? 0.05 : 0.95;
  const outward = rec === '09' ? -1 : 1;
  for (const off of [-12, -6, 0, 6, 12]) {
    const p = at(activeEnd, off);
    ctx.save();
    ctx.fillStyle = '#7dff9a';
    ctx.shadowColor = '#5dff82';
    ctx.shadowBlur = 5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  const rabbit = Math.floor(t * 8) % 6;
  for (let i = 0; i < 5; i++) {
    const p = at(activeEnd + outward * (0.015 + i * 0.014));
    const lit = 4 - i === rabbit;
    ctx.save();
    ctx.fillStyle = lit ? '#ffffff' : 'rgba(255, 240, 170, 0.55)';
    if (lit) {
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, lit ? 3.2 : 1.9, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Pulsing amber Hold-short markings
  const holdPulse = 0.72 + 0.28 * Math.sin(t * 3.5);
  for (const hId of ['HOLD_09', 'HOLD_27'] as const) {
    const hp = N[hId].pos;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 210, 64, ${holdPulse})`;
    ctx.lineWidth = 1.8;
    const lines: [number, number[]][] = [
      [-3, []],
      [-0.5, []],
      [2, [2.5, 2]],
      [4.5, [2.5, 2]],
    ];
    for (const [dy, dash] of lines) {
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(hp.x - 10, hp.y + dy);
      ctx.lineTo(hp.x + 10, hp.y + dy);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawWindsock(ctx, islandToWorld(0.06, 0.40), state.wind.directionDeg, t);
}

function drawWindsock(ctx: CanvasRenderingContext2D, pos: Vec2, windDirDeg: number, t: number): void {
  // Wind 090° blows east→west: sock streams left (-1); 270° streams right (+1)
  const dir = Math.cos(((windDirDeg - 90) * Math.PI) / 180) >= 0 ? -1 : 1;
  const sockImg = assets.get('prop_windsock');
  if (sockImg) {
    const w = 36;
    const h = w * (sockImg.naturalHeight / sockImg.naturalWidth);
    const anchorX = w * 0.12;
    const anchorY = h * 0.96;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.fillStyle = 'rgba(30, 60, 20, 0.25)';
    ctx.beginPath();
    ctx.ellipse(dir * 9, 1, 13, 3.2, 0, 0, TAU);
    ctx.fill();
    ctx.scale(dir, 1);
    ctx.rotate(Math.sin(t * 5.2) * 0.03);
    ctx.drawImage(sockImg, -anchorX, -anchorY, w, h);
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.fillStyle = 'rgba(30, 60, 20, 0.25)';
  ctx.beginPath();
  ctx.ellipse(dir * 8, 1, 14, 3, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#e8eef6';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 5, 2.2, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -26);
  ctx.stroke();

  // Segmented sock, each ring lags the one before for a wavy flutter
  const segs = 4;
  for (let i = 0; i < segs; i++) {
    const x0 = (dir * i * 18) / segs;
    const x1 = (dir * (i + 1) * 18) / segs;
    const w0 = Math.sin(t * 7 - i * 0.9) * (i * 0.8);
    const w1 = Math.sin(t * 7 - (i + 1) * 0.9) * ((i + 1) * 0.8);
    const h0 = 4.2 - i * 0.5;
    const h1 = 4.2 - (i + 1) * 0.5;
    ctx.fillStyle = i % 2 === 0 ? '#ff6a3d' : '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0, -24 - h0 + w0 * 0.5);
    ctx.lineTo(x1, -24 - h1 + w1 * 0.5);
    ctx.lineTo(x1, -24 + h1 + w1 * 0.5);
    ctx.lineTo(x0, -24 + h0 + w0 * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- terminal & gates ----------
