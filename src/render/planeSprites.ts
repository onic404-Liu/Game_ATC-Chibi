import { AIRLINES } from '../game/map';
import { AircraftModel, AirlineCode } from '../game/types';

/**
 * Procedural chibi-plane sprite atlas.
 *
 * Planes are drawn once per (airline, model, livery, gear, frame) into small
 * offscreen canvases at SUPERSAMPLE resolution, then blitted every frame.
 * Faces are a separate overlay layer so any body frame can wear any expression.
 *
 * Local sprite space: plane faces +x, fuselage centred on (0,0), radius ~21x13.
 */

export const BODY_FRAMES = 4;
export const EXPRESSIONS = ['open', 'half', 'closed', 'happy', 'worried', 'surprised', 'sleepy'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

export interface BodyKey {
  airline: AirlineCode;
  model: AircraftModel;
  vip: boolean;
  gearDown: boolean;
  frame: number;
}

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Sprite-space origin inside the canvas, in logical (un-supersampled) units. */
  originX: number;
  originY: number;
  /** Logical size. */
  width: number;
  height: number;
}

const SUPERSAMPLE = 3;
const CELL_W = 72;
const CELL_H = 60;
const ORIGIN_X = 36;
const ORIGIN_Y = 32;
const OUTLINE = '#2a221d';
const LINE = 2.2;

const LOGO: Record<AirlineCode, (ctx: CanvasRenderingContext2D) => void> = {
  CRN: (ctx) => {
    ctx.beginPath();
    ctx.moveTo(-3.2, 1.6);
    ctx.lineTo(-3.6, -2.4);
    ctx.lineTo(-1.6, -0.6);
    ctx.lineTo(0, -3);
    ctx.lineTo(1.6, -0.6);
    ctx.lineTo(3.6, -2.4);
    ctx.lineTo(3.2, 1.6);
    ctx.closePath();
    ctx.fill();
  },
  BLU: (ctx) => {
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-3.5, 0.5);
    ctx.quadraticCurveTo(-1.8, -2.6, 0, 0.3);
    ctx.quadraticCurveTo(1.8, 3, 3.5, -0.3);
    ctx.stroke();
  },
  GRN: (ctx) => {
    ctx.beginPath();
    ctx.moveTo(-3, 2.6);
    ctx.quadraticCurveTo(-3.4, -3, 3, -2.8);
    ctx.quadraticCurveTo(2.8, 2.6, -3, 2.6);
    ctx.fill();
  },
  RBW: (ctx) => {
    ctx.lineWidth = 1.1;
    ctx.lineCap = 'round';
    for (const [r, c] of [
      [3.4, '#ffffff'],
      [2.2, '#fff1a8'],
    ] as const) {
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.arc(0, 2, r, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    }
  },
};

function mix(hex: string, target: string, amt: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(hex);
  const b = p(target);
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * amt));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}
const darken = (hex: string, amt: number) => mix(hex, '#000000', amt);
const lighten = (hex: string, amt: number) => mix(hex, '#ffffff', amt);

function makeCell(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * SUPERSAMPLE;
  canvas.height = CELL_H * SUPERSAMPLE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SUPERSAMPLE, SUPERSAMPLE);
  ctx.translate(ORIGIN_X, ORIGIN_Y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return { canvas, ctx };
}

function toSprite(canvas: HTMLCanvasElement): Sprite {
  return { canvas, originX: ORIGIN_X, originY: ORIGIN_Y, width: CELL_W, height: CELL_H };
}

interface ModelShape {
  bodyRx: number;
  bodyRy: number;
  /** Jet engine nacelle radius; 0 for turboprop. */
  engineR: number;
  tTail: boolean;
  windows: number;
}

const SHAPES: Record<AircraftModel, ModelShape> = {
  DH8B: { bodyRx: 20, bodyRy: 12, engineR: 0, tTail: true, windows: 3 },
  B737: { bodyRx: 21, bodyRy: 13, engineR: 3.7, tTail: false, windows: 4 },
  B777: { bodyRx: 23, bodyRy: 13.5, engineR: 4.5, tTail: false, windows: 5 },
};

function drawGear(ctx: CanvasRenderingContext2D, s: ModelShape): void {
  ctx.strokeStyle = OUTLINE;
  ctx.fillStyle = '#c9d2de';
  for (const [x, len] of [
    [s.bodyRx * 0.55, 7],
    [-s.bodyRx * 0.2, 8],
  ] as const) {
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x, s.bodyRy - 4);
    ctx.lineTo(x, s.bodyRy - 4 + len);
    ctx.stroke();
    ctx.fillStyle = '#3a3f4a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, s.bodyRy - 4 + len, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c9d2de';
    ctx.beginPath();
    ctx.arc(x, s.bodyRy - 4 + len, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawJetEngine(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, frame: number, far: boolean): void {
  ctx.save();
  ctx.translate(x, y);
  // nacelle
  const g = ctx.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, far ? darken(color, 0.15) : lighten(color, 0.25));
  g.addColorStop(1, darken(color, far ? 0.4 : 0.25));
  ctx.fillStyle = g;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = LINE * 0.85;
  ctx.beginPath();
  ctx.roundRect(-r * 1.7, -r, r * 2.6, r * 2, r);
  ctx.fill();
  ctx.stroke();
  if (far) {
    ctx.restore();
    return;
  }
  // intake face with spinning fan
  ctx.fillStyle = '#2f3644';
  ctx.beginPath();
  ctx.ellipse(r * 0.9, 0, r * 0.45, r * 0.85, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const sweep = (frame / BODY_FRAMES) * Math.PI * 2;
  ctx.strokeStyle = 'rgba(200, 220, 240, 0.9)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(r * 0.9, 0, r * 0.28, r * 0.6, 0, sweep, sweep + Math.PI * 0.6);
  ctx.stroke();
  ctx.fillStyle = '#e8eef6';
  ctx.beginPath();
  ctx.arc(r * 0.9, 0, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
  // nacelle shine
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-r * 1.1, -r * 0.55);
  ctx.lineTo(r * 0.2, -r * 0.55);
  ctx.stroke();
  ctx.restore();
}

function drawPropeller(ctx: CanvasRenderingContext2D, x: number, y: number, frame: number): void {
  ctx.save();
  ctx.translate(x, y);
  // motion-blur disc
  ctx.fillStyle = 'rgba(210, 225, 240, 0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 2.2, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  // two blades, foreshortened: vertical extent cycles through frames
  const a = (frame / BODY_FRAMES) * Math.PI;
  ctx.strokeStyle = 'rgba(48, 56, 70, 0.9)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(Math.sin(a) * 1.2, -Math.cos(a) * 9);
  ctx.lineTo(-Math.sin(a) * 1.2, Math.cos(a) * 9);
  ctx.stroke();
  ctx.fillStyle = '#ff6b6b';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(0.6, 0, 1.8, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawBody(ctx: CanvasRenderingContext2D, key: BodyKey): void {
  const s = SHAPES[key.model];
  const color = AIRLINES[key.airline].color;
  const tailColor = key.vip ? '#ffd24d' : color;
  const skinTop = key.vip ? '#fffbe8' : '#ffffff';
  const skinBottom = key.vip ? '#f2dc9a' : '#d6e2ef';
  const wingFlex = [0, 0.6, 0, -0.6][key.frame % BODY_FRAMES];
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = LINE;

  if (key.gearDown) drawGear(ctx, s);

  // --- Far wing (shaded) + far engine
  ctx.fillStyle = darken(color, 0.22);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = LINE;
  ctx.beginPath();
  const farWingY = s.tTail ? -s.bodyRy + 1 : -s.bodyRy * 0.85;
  ctx.ellipse(1, farWingY - wingFlex, 10.5, 4.8, -0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (s.engineR > 0) drawJetEngine(ctx, 4, farWingY + 1, s.engineR * 0.7, color, key.frame, true);

  // --- Horizontal stabiliser (far)
  ctx.fillStyle = darken(tailColor, 0.2);
  ctx.beginPath();
  ctx.ellipse(-s.bodyRx + 2, s.tTail ? -16 : -3, 6, 2.4, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // --- Tail fin
  const tg = ctx.createLinearGradient(-s.bodyRx - 6, -16, -s.bodyRx + 8, -2);
  tg.addColorStop(0, lighten(tailColor, 0.25));
  tg.addColorStop(1, darken(tailColor, 0.12));
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(-s.bodyRx + 4, -3);
  ctx.lineTo(-s.bodyRx - 4, -17);
  ctx.quadraticCurveTo(-s.bodyRx - 1, -19, -s.bodyRx + 6, -16);
  ctx.lineTo(-s.bodyRx + 12, -4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // logo on fin
  ctx.save();
  ctx.translate(-s.bodyRx + 1.5, -11);
  ctx.rotate(-0.15);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  LOGO[key.airline](ctx);
  ctx.restore();
  if (s.tTail) {
    ctx.fillStyle = tailColor;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = LINE;
    ctx.beginPath();
    ctx.ellipse(-s.bodyRx - 1, -17.5, 6.5, 2.2, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // --- Fuselage with soft 3D shading
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = LINE;
  const fg = ctx.createRadialGradient(-4, -6, 2, 0, 0, s.bodyRx + 4);
  fg.addColorStop(0, skinTop);
  fg.addColorStop(0.6, skinTop);
  fg.addColorStop(1, skinBottom);
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.ellipse(0, 0, s.bodyRx, s.bodyRy, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, s.bodyRx - 0.6, s.bodyRy - 0.6, 0, 0, Math.PI * 2);
  ctx.clip();
  // belly livery
  const bg = ctx.createLinearGradient(0, 2, 0, s.bodyRy);
  bg.addColorStop(0, lighten(color, 0.1));
  bg.addColorStop(1, darken(color, 0.25));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-s.bodyRx - 2, 1);
  ctx.quadraticCurveTo(0, 5.5, s.bodyRx + 2, 2);
  ctx.lineTo(s.bodyRx + 2, s.bodyRy + 2);
  ctx.lineTo(-s.bodyRx - 2, s.bodyRy + 2);
  ctx.closePath();
  ctx.fill();
  // cheat-line
  ctx.strokeStyle = key.vip ? '#e5a92a' : lighten(color, 0.45);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-s.bodyRx - 2, -0.6);
  ctx.quadraticCurveTo(0, 3.6, s.bodyRx + 2, 0.2);
  ctx.stroke();
  // window row (behind the face)
  for (let i = 0; i < s.windows; i++) {
    const wx = -s.bodyRx + 9 + i * 4.2;
    ctx.fillStyle = '#4f8fc2';
    ctx.beginPath();
    ctx.roundRect(wx - 1.3, -4.4, 2.6, 3.2, 1.2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(wx - 0.8, -4, 0.8, 1.1);
  }
  // specular highlight
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(-3, -s.bodyRy + 3.6, s.bodyRx * 0.55, 2, -0.05, 0, Math.PI * 2);
  ctx.fill();
  // rim light on the nose
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, s.bodyRx - 2.2, s.bodyRy - 2.2, 0, -0.9, 0.35);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = LINE;
  ctx.beginPath();
  ctx.ellipse(0, 0, s.bodyRx, s.bodyRy, 0, 0, Math.PI * 2);
  ctx.stroke();

  // --- Near wing (+ engine / propeller)
  const nearWingY = s.tTail ? -s.bodyRy + 3 : s.bodyRy * 0.62;
  const nearWingX = s.tTail ? -6 : -2;
  const wg = ctx.createLinearGradient(0, nearWingY - 6, 0, nearWingY + 6);
  wg.addColorStop(0, lighten(color, 0.3));
  wg.addColorStop(1, darken(color, 0.1));
  ctx.fillStyle = wg;
  ctx.beginPath();
  ctx.ellipse(nearWingX, nearWingY + wingFlex, s.tTail ? 11 : 12.5, s.tTail ? 4.6 : 5.8, s.tTail ? -0.08 : 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.ellipse(nearWingX, nearWingY + wingFlex, s.tTail ? 8.5 : 10, s.tTail ? 2.8 : 3.8, s.tTail ? -0.08 : 0.25, Math.PI * 1.15, Math.PI * 1.75);
  ctx.stroke();

  if (s.engineR > 0) {
    drawJetEngine(ctx, 2, nearWingY + wingFlex + s.engineR * 0.9, s.engineR, color, key.frame, false);
  } else {
    // turboprop nacelle on high wing + propeller
    ctx.fillStyle = lighten(color, 0.15);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = LINE * 0.85;
    ctx.beginPath();
    ctx.roundRect(-8, nearWingY + wingFlex - 1, 10, 5.5, 2.75);
    ctx.fill();
    ctx.stroke();
    drawPropeller(ctx, 3, nearWingY + wingFlex + 1.8, key.frame);
  }

  // --- VIP crown
  if (key.vip) {
    ctx.fillStyle = '#ffd24d';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-4, -s.bodyRy + 0.5);
    ctx.lineTo(-5, -s.bodyRy - 8);
    ctx.lineTo(0, -s.bodyRy - 4);
    ctx.lineTo(4, -s.bodyRy - 9);
    ctx.lineTo(8, -s.bodyRy + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff6b8a';
    ctx.beginPath();
    ctx.arc(2, -s.bodyRy - 3, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFace(ctx: CanvasRenderingContext2D, e: Expression): void {
  const eyes = [8, 15];
  const ey = -2;
  ctx.strokeStyle = OUTLINE;
  ctx.fillStyle = '#1e1b18';
  ctx.lineWidth = 2.1;

  const openEye = (x: number, r: number, lookY = 0) => {
    ctx.fillStyle = '#1e1b18';
    ctx.beginPath();
    ctx.ellipse(x, ey + lookY, r * 0.9, r * 1.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x - r * 0.35, ey + lookY - r * 0.42, r * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.arc(x + r * 0.32, ey + lookY + r * 0.42, r * 0.17, 0, Math.PI * 2);
    ctx.fill();
  };

  switch (e) {
    case 'open':
      eyes.forEach((x) => openEye(x, 2.9));
      break;
    case 'half':
      for (const x of eyes) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x - 4, ey - 0.6, 8, 6);
        ctx.clip();
        openEye(x, 2.9);
        ctx.restore();
        ctx.beginPath();
        ctx.moveTo(x - 3, ey - 0.6);
        ctx.lineTo(x + 3, ey - 0.6);
        ctx.stroke();
      }
      break;
    case 'closed':
      for (const x of eyes) {
        ctx.beginPath();
        ctx.arc(x, ey - 1.2, 2.8, 0.25 * Math.PI, 0.75 * Math.PI);
        ctx.stroke();
      }
      break;
    case 'happy':
      for (const x of eyes) {
        ctx.beginPath();
        ctx.arc(x, ey + 0.4, 2.8, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
      // open smile
      ctx.fillStyle = '#e0505f';
      ctx.beginPath();
      ctx.moveTo(9.6, 2.2);
      ctx.quadraticCurveTo(11.5, 6.4, 13.4, 2.2);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.stroke();
      break;
    case 'worried':
      eyes.forEach((x) => openEye(x, 2.5, 0.5));
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(5.4, -6.4);
      ctx.lineTo(9.6, -7.6);
      ctx.moveTo(17.6, -6.4);
      ctx.lineTo(13.4, -7.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(9.4, 4);
      ctx.quadraticCurveTo(10.5, 2.6, 11.5, 4);
      ctx.quadraticCurveTo(12.5, 5.4, 13.6, 4);
      ctx.stroke();
      break;
    case 'surprised':
      for (const x of eyes) {
        ctx.fillStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, ey - 0.5, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1e1b18';
        ctx.beginPath();
        ctx.arc(x, ey - 0.5, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#7a2a33';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.ellipse(11.5, 4.4, 1.6, 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'sleepy':
      ctx.lineWidth = 1.9;
      for (const x of eyes) {
        ctx.beginPath();
        ctx.arc(x, ey - 1.4, 2.6, 0.2 * Math.PI, 0.8 * Math.PI);
        ctx.stroke();
      }
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(11.5, 3, 1.4, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      break;
  }

  // rosy cheeks (stronger when happy)
  ctx.fillStyle = e === 'happy' ? 'rgba(255, 110, 130, 0.8)' : 'rgba(255, 130, 145, 0.6)';
  ctx.beginPath();
  ctx.ellipse(5.6, 2.4, 2.4, 1.4, 0, 0, Math.PI * 2);
  ctx.ellipse(17.6, 2.4, 2.4, 1.4, 0, 0, Math.PI * 2);
  ctx.fill();
}

export class PlaneSpriteAtlas {
  private bodies = new Map<string, Sprite>();
  private faces = new Map<Expression, Sprite>();

  public body(key: BodyKey): Sprite {
    const frame = ((key.frame % BODY_FRAMES) + BODY_FRAMES) % BODY_FRAMES;
    const id = `${key.airline}|${key.model}|${key.vip ? 1 : 0}|${key.gearDown ? 1 : 0}|${frame}`;
    let s = this.bodies.get(id);
    if (!s) {
      const { canvas, ctx } = makeCell();
      drawBody(ctx, { ...key, frame });
      s = toSprite(canvas);
      this.bodies.set(id, s);
    }
    return s;
  }

  public face(e: Expression): Sprite {
    let s = this.faces.get(e);
    if (!s) {
      const { canvas, ctx } = makeCell();
      drawFace(ctx, e);
      s = toSprite(canvas);
      this.faces.set(e, s);
    }
    return s;
  }

  /** Blit a sprite so its origin lands on the current transform's (0,0). */
  public static blit(ctx: CanvasRenderingContext2D, s: Sprite): void {
    ctx.drawImage(s.canvas, -s.originX, -s.originY, s.width, s.height);
  }

  /** Full sprite sheet for previewing / exporting: one row per airline×model×livery×gear, frames across, faces in the last row. */
  public buildSheet(): HTMLCanvasElement {
    const airlines = Object.keys(AIRLINES) as AirlineCode[];
    const models: AircraftModel[] = ['DH8B', 'B737', 'B777'];
    const rows: Omit<BodyKey, 'frame'>[] = [];
    for (const airline of airlines)
      for (const model of models)
        for (const gearDown of [false, true]) rows.push({ airline, model, vip: false, gearDown });
    for (const model of models) rows.push({ airline: 'CRN', model, vip: true, gearDown: false });

    const cols = Math.max(BODY_FRAMES, EXPRESSIONS.length);
    const sheet = document.createElement('canvas');
    sheet.width = cols * CELL_W * SUPERSAMPLE;
    sheet.height = (rows.length + 1) * CELL_H * SUPERSAMPLE;
    const ctx = sheet.getContext('2d')!;
    rows.forEach((r, y) => {
      for (let f = 0; f < BODY_FRAMES; f++) {
        ctx.drawImage(this.body({ ...r, frame: f }).canvas, f * CELL_W * SUPERSAMPLE, y * CELL_H * SUPERSAMPLE);
      }
    });
    const faceBase = this.body({ airline: 'BLU', model: 'B737', vip: false, gearDown: false, frame: 0 });
    EXPRESSIONS.forEach((e, x) => {
      const dx = x * CELL_W * SUPERSAMPLE;
      const dy = rows.length * CELL_H * SUPERSAMPLE;
      ctx.drawImage(faceBase.canvas, dx, dy);
      ctx.drawImage(this.face(e).canvas, dx, dy);
    });
    return sheet;
  }
}
