// 無線電紀錄與語音、音效事件的發送。
import { SoundCue, SimContext } from './types';
import { nextNumId } from './ids';

export function pushRadio(ctx: SimContext, sender: string, text: string, spokenText: string, tone: 'info' | 'success' | 'warn'): void {
  ctx.state.radioLog.unshift({
    id: nextNumId(),
    sender,
    text,
    spokenText,
    tone,
  });
  ctx.state.radioAge = 0;
  if (ctx.state.radioLog.length > 8) {
    ctx.state.radioLog.length = 8;
  }
  if (spokenText && ctx.callbacks.onRadioSpeak) {
    ctx.callbacks.onRadioSpeak(spokenText);
  }
}

export function emitSound(ctx: SimContext, cue: SoundCue): void {
  if (ctx.callbacks.onSound) {
    ctx.callbacks.onSound(cue);
  }
}
