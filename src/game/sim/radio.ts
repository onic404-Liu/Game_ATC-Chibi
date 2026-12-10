// 無線電紀錄、對話排程與語音、音效事件的發送。
// 一次塔台指令會排成「塔台指令 → 機師復誦 → 動作開始」三行：塔台行立刻播報，
// 後兩行依模擬時間延後送出（暫停時一併暫停）。遊戲規則本身不受影響，動作仍於核准當下開始。
import { QueuedRadio, RadioRole } from '../types';
import { SoundCue, SimContext } from './types';
import { nextNumId } from './ids';

type Tone = 'info' | 'success' | 'warn';

/** 塔台指令後，機師復誦的延遲（模擬秒）。 */
export const READBACK_DELAY_SEC = 1.0;
/** 復誦後，「動作開始」紀錄的延遲（模擬秒）。 */
export const ACTION_DELAY_SEC = 0.6;
/** 歷史紀錄保留筆數。 */
export const RADIO_LOG_LIMIT = 60;

// 復誦/動作行用獨立編號，避免多消耗全域 id（班機呼號、機門等由全域 id 衍生，不能被無線電影響）。
let extraRadioId = 1_000_000_000;

function appendRadio(
  ctx: SimContext,
  sender: string,
  text: string,
  spokenText: string,
  tone: Tone,
  role: RadioRole,
  exchangeId: number,
  id: number = nextNumId()
): void {
  ctx.state.radioLog.unshift({
    id,
    sender,
    text,
    spokenText,
    tone,
    role,
    time: ctx.state.elapsedTime,
    exchangeId,
  });
  ctx.state.radioAge = 0;
  if (ctx.state.radioLog.length > RADIO_LOG_LIMIT) {
    ctx.state.radioLog.length = RADIO_LOG_LIMIT;
  }
  if (spokenText && ctx.callbacks.onRadioSpeak) {
    ctx.callbacks.onRadioSpeak(spokenText, role);
  }
}

/** 單句無線電（狀態通報、機師主動呼叫、系統事件）。 */
export function pushRadio(
  ctx: SimContext,
  sender: string,
  text: string,
  spokenText: string,
  tone: Tone,
  role: RadioRole = 'event'
): void {
  appendRadio(ctx, sender, text, spokenText, tone, role, 0);
}

export interface RadioExchange {
  /** 塔台席位代號，例如 APP、GND、TWR。 */
  sender: string;
  callsign: string;
  tower: { text: string; spoken: string };
  pilot: { text: string; spoken: string };
  /** 動作開始的中文紀錄，說明「發生了什麼」。 */
  action: string;
  tone: Tone;
}

/** 依到期時間排序插入（相同時間維持先進先出），避免較晚到期的項目擋住後來較早到期的項目。 */
function enqueue(ctx: SimContext, item: QueuedRadio): void {
  const q = ctx.state.radioQueue;
  let i = q.length;
  while (i > 0 && q[i - 1].due > item.due) i--;
  q.splice(i, 0, item);
}

/** 塔台指令 → 機師復誦 → 動作開始。回傳這組對話的編號。 */
export function pushExchange(ctx: SimContext, ex: RadioExchange): number {
  const exchangeId = nextNumId();
  appendRadio(ctx, ex.sender, ex.tower.text, ex.tower.spoken, ex.tone, 'tower', exchangeId, exchangeId);
  const now = ctx.state.elapsedTime;
  enqueue(ctx, {
    due: now + READBACK_DELAY_SEC,
    sender: ex.callsign,
    text: ex.pilot.text,
    spokenText: ex.pilot.spoken,
    tone: 'info',
    role: 'pilot',
    exchangeId,
  });
  enqueue(ctx, {
    due: now + READBACK_DELAY_SEC + ACTION_DELAY_SEC,
    sender: 'ACT',
    text: ex.action,
    spokenText: '',
    tone: ex.tone,
    role: 'event',
    exchangeId,
  });
  return exchangeId;
}

/** 每格呼叫：送出已到時間的排隊訊息（維持先進先出）。 */
export function flushRadioQueue(ctx: SimContext): void {
  const queue = ctx.state.radioQueue;
  while (queue.length > 0 && queue[0].due <= ctx.state.elapsedTime) {
    const m = queue.shift()!;
    appendRadio(ctx, m.sender, m.text, m.spokenText, m.tone, m.role, m.exchangeId, extraRadioId++);
  }
}

export function emitSound(ctx: SimContext, cue: SoundCue): void {
  if (ctx.callbacks.onSound) {
    ctx.callbacks.onSound(cue);
  }
}
