// 視覺效果與貓咪對話：浮動字卡、煙霧、貓咪訊息、效果計時。
import { CatMood, Vec2 } from '../types';
import { SimContext } from './types';
import { nextNumId } from './ids';
import { flushRadioQueue } from './radio';

export function addPopup(ctx: SimContext, pos: Vec2, text: string, color: string): void {
  ctx.state.popups.push({
    id: nextNumId(),
    pos: { x: pos.x, y: pos.y - 24 },
    text,
    color,
    age: 0,
    duration: ctx.tuning.popupDurationSec,
  });
}

export function addSmoke(ctx: SimContext, x: number, y: number, color: string): void {
  ctx.state.smokes.push({
    x,
    y,
    vx: (Math.random() - 0.5) * 18,
    vy: -8 - Math.random() * 14,
    radius: 4 + Math.random() * 5,
    age: 0,
    duration: 0.65,
    color,
  });
}

export function updateEffects(ctx: SimContext, dt: number, msgDt: number): void {
  for (const p of ctx.state.popups) {
    p.age += msgDt;
    p.pos.y -= ctx.tuning.popupRiseSpeed * msgDt;
  }
  ctx.state.popups = ctx.state.popups.filter((p) => p.age < p.duration);

  for (const s of ctx.state.smokes) {
    s.age += dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.radius += 9 * dt;
  }
  ctx.state.smokes = ctx.state.smokes.filter((s) => s.age < s.duration);

  ctx.state.radioAge += msgDt;
  flushRadioQueue(ctx);

  if (ctx.state.catMessageTimer > 0) {
    ctx.state.catMessageTimer -= msgDt;
    if (ctx.state.catMessageTimer <= 0 && !ctx.state.isGameOver && !ctx.state.isVictory) {
      ctx.state.catMood = 'normal';
    }
  }
}

export function setCat(ctx: SimContext, mood: CatMood, message: string, baseDuration: number): void {
  ctx.state.catMood = mood;
  ctx.state.catMessage = message;
  ctx.state.catMessageTimer = baseDuration >= 900 ? baseDuration : baseDuration * ctx.tuning.catMessageDurationMult;
}
