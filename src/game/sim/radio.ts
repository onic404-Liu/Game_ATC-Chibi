// 無線電紀錄、對話排程與語音、音效事件的發送。
// 一次塔台指令會排成「塔台指令 → 機師復誦 → 動作開始」三行：塔台行立刻播報，
// 後兩行依模擬時間延後送出（暫停時一併暫停）。
// 玩家下的指令（deferred）要等機師把復誦說完才生效：狀態變更排進 pendingCommands，
// 到「動作開始」那一刻才執行，飛機這時才動作。
import { QueuedRadio, RadioRole } from '../types';
import { SoundCue, SimContext } from './types';
import { nextNumId } from './ids';

type Tone = 'info' | 'success' | 'warn';

/** 塔台指令後，機師復誦的延遲（模擬秒）。 */
export const READBACK_DELAY_SEC = 1.0;
/** 復誦後，「動作開始」紀錄的延遲（模擬秒）。 */
export const ACTION_DELAY_SEC = 0.6;
/** 語音念英文的估計速度（字/秒），用來估計塔台與復誦念完的時間。 */
const SPEECH_WORDS_PER_SEC = 3.0;
/** 復誦念完後到飛機動作之間的緩衝（秒）。 */
const AFTER_READBACK_SEC = 0.4;
/** 指令從下達到飛機動作的時間下限與上限（以實際秒計，模擬倍速會換算）。上限只是防呆：飛機一定要等復誦念完才動作。 */
const COMMAND_DELAY_MIN_SEC = 2.5;
const COMMAND_DELAY_MAX_SEC = 10.0;
/** 復誦最短念多久（秒）：太短的復誦還沒聽清楚飛機就動，不合理。 */
const READBACK_MIN_SEC = 1.2;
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
  /** 動作開始的中文紀錄，說明「發生了什麼」。deferred 指令改由 apply 回傳。 */
  action?: string;
  /**
   * 機師主動通報（發現危險自行重飛、中止起飛）：機師先喊話、飛機立刻動作，塔台隨後回覆收到。
   * 這時 tower 是「塔台的回覆」，pilot 是「機師的通報」；其他情況一律是塔台指令→機師復誦→飛機動作。
   */
  pilotFirst?: boolean;
  tone: Tone;
}

/** 要等復誦結束才生效的玩家指令。 */
export interface DeferredCommand {
  flightId: string;
  /** 去重鍵，例如 approach:09、speed:FAST、takeoff。 */
  key: string;
  /** 復誦結束時執行；回傳「動作開始」紀錄，情況已變而無法執行則回傳 null。 */
  apply: () => string | null;
}

/** 這班機是否有同一道指令還在復誦中（用來忽略連點）。 */
export function isCommandPending(ctx: SimContext, flightId: string, key: string): boolean {
  return ctx.state.pendingCommands.some((c) => c.flightId === flightId && c.key === key);
}

/** 別架班機是否已獲准起飛、正在復誦（起飛許可一次只放一架，避免兩架同時進跑道）。 */
export function isTakeoffClearancePending(ctx: SimContext, exceptFlightId: string): boolean {
  return ctx.state.pendingCommands.some((c) => (c.key === 'takeoff' || c.key === 'lineup') && c.flightId !== exceptFlightId);
}

/** 這班機是否有任何指令還在復誦中（等待計時此時暫停：玩家已經回應了）。 */
export function hasPendingCommand(ctx: SimContext, flightId: string): boolean {
  return ctx.state.pendingCommands.some((c) => c.flightId === flightId);
}

function speechSec(spoken: string): number {
  return spoken.trim().split(/\s+/).filter(Boolean).length / SPEECH_WORDS_PER_SEC;
}

/** 實際秒換成模擬秒：倍速時語音不會變快，所以延遲要跟著放大。 */
function timeScale(ctx: SimContext): number {
  const t = ctx.tuning;
  const tier = ctx.state.simSpeed === 2 ? t.speedPreset2 : ctx.state.simSpeed === 3 ? t.speedPreset3 : ctx.state.simSpeed;
  return Math.max(0.5, tier * t.baseTimeScale);
}

/** 依到期時間排序插入（相同時間維持先進先出），避免較晚到期的項目擋住後來較早到期的項目。 */
function enqueue(ctx: SimContext, item: QueuedRadio): void {
  const q = ctx.state.radioQueue;
  let i = q.length;
  while (i > 0 && q[i - 1].due > item.due) i--;
  q.splice(i, 0, item);
}

/** 塔台指令 → 機師復誦 → 動作開始。回傳這組對話的編號。 */
export function pushExchange(ctx: SimContext, ex: RadioExchange, deferred?: DeferredCommand): number {
  const exchangeId = nextNumId();
  if (ex.pilotFirst) {
    appendRadio(ctx, ex.callsign, ex.pilot.text, ex.pilot.spoken, ex.tone, 'pilot', exchangeId, exchangeId);
    enqueue(ctx, {
      due: ctx.state.elapsedTime + READBACK_DELAY_SEC,
      sender: ex.sender,
      text: ex.tower.text,
      spokenText: ex.tower.spoken,
      tone: 'info',
      role: 'tower',
      exchangeId,
    });
    if (ex.action) {
      enqueue(ctx, {
        due: ctx.state.elapsedTime + READBACK_DELAY_SEC + ACTION_DELAY_SEC,
        sender: 'ACT',
        text: ex.action,
        spokenText: '',
        tone: ex.tone,
        role: 'event',
        exchangeId,
      });
    }
    return exchangeId;
  }
  appendRadio(ctx, ex.sender, ex.tower.text, ex.tower.spoken, ex.tone, 'tower', exchangeId, exchangeId);
  const now = ctx.state.elapsedTime;
  if (deferred) {
    // 復誦在塔台念完後出現；動作在復誦念完後才開始。
    const k = timeScale(ctx);
    const towerSec = speechSec(ex.tower.spoken);
    // 塔台念完 → 機師復誦（至少念 READBACK_MIN_SEC）→ 再等一小段才動作；總時間上限只防呆，不會在復誦念完前就動作
    const readbackAt = Math.max(READBACK_DELAY_SEC, towerSec);
    const total = Math.min(COMMAND_DELAY_MAX_SEC, Math.max(COMMAND_DELAY_MIN_SEC, readbackAt + Math.max(READBACK_MIN_SEC, speechSec(ex.pilot.spoken)) + AFTER_READBACK_SEC));
    enqueue(ctx, {
      due: now + readbackAt * k,
      sender: ex.callsign,
      text: ex.pilot.text,
      spokenText: ex.pilot.spoken,
      tone: 'info',
      role: 'pilot',
      exchangeId,
    });
    ctx.state.pendingCommands.push({
      due: now + total * k,
      flightId: deferred.flightId,
      callsign: ex.callsign,
      key: deferred.key,
      exchangeId,
      tone: ex.tone,
      apply: deferred.apply,
    });
    ctx.state.pendingCommands.sort((a, b) => a.due - b.due);
    return exchangeId;
  }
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
    text: ex.action ?? '',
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
  // 復誦說完：指令這時才生效，飛機開始動作。
  const pending = ctx.state.pendingCommands;
  while (pending.length > 0 && pending[0].due <= ctx.state.elapsedTime) {
    const c = pending.shift()!;
    const action = c.apply();
    if (action) {
      appendRadio(ctx, 'ACT', action, '', c.tone, 'event', c.exchangeId, extraRadioId++);
    } else {
      appendRadio(ctx, 'ACT', `${c.callsign} 情況已變，指令未執行`, '', 'warn', 'event', c.exchangeId, extraRadioId++);
    }
  }
}

export function emitSound(ctx: SimContext, cue: SoundCue): void {
  if (ctx.callbacks.onSound) {
    ctx.callbacks.onSound(cue);
  }
}
