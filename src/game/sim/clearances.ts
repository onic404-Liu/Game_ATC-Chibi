// 塔台放行指令的執行：進場許可、速度、後推、改道、起飛許可。
import { findGroundPath, GATE_TO_TAXI_NODE } from '../map';
import { RunwayId, SpeedMode } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { pushExchange, pushRadio, emitSound, isCommandPending, isTakeoffClearancePending } from './radio';
import { setCat } from './effects';
import { spokenCallsign, spokenRunway, spokenWind } from './phraseology';
import { describeOccupancy, gateShortageReason, hasQueueBehind, isRunwayOccupied, landingConflictSoon, runwayOccupancy } from './airportResources';
import { holdExitEtaSec, pushbackBlocked } from './separation';
import { triggerGoAround } from './goAround';
import { announcedWindDeg, fmtWindDeg, isRunwayLocked, landingGoAroundChance, landingRollStretch, tailwindKt, takeoffAbortChance } from './wind';
import { nextRandom } from './rng';
import { awardReactionBonus } from './scoring';
import { groundPatienceFor, holdingPatienceFor } from './special';
import { takeoffRollGeometry } from './groundPhases';
import { endStandby } from './taxi';
import { filletCorner, RUNWAY_CORNER_PX } from './kinematics';

/**
 * 放行進場。盤旋中的班機不會當場轉出去：這是「預約」，飛機繼續盤旋，
 * 經過橢圓上唯一的離場點才離場、沿固定航線進場（見 airbornePhases.departHolding）。
 * 進場途中想改降另一條跑道不能直接 U 轉：改走「重飛 → 回盤旋 → 再放行」。
 */
export function clearToApproach(ctx: SimContext, flightId: string, runway: RunwayId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || (f.phase !== 'HOLDING' && f.phase !== 'APPROACH')) return;
  if (isRunwayLocked(ctx, runway)) return; // 強風順風：跑道暫停使用

  if (f.phase === 'APPROACH') {
    if (f.assignedRunway === runway) return;
    setCat(ctx, 'normal', '進場到一半不能直接 U 轉改跑道，太危險。要先重飛、回盤旋，再重新放行到另一條跑道。', 6);
    triggerGoAround(ctx, f.id, true, '改降另一條跑道');
    return;
  }

  if (f.pendingRunway === runway) return;
  if (isCommandPending(ctx, f.id, `approach:${runway}`)) return;
  const shortage = f.pendingRunway ? null : gateShortageReason(ctx, f.id);
  if (shortage) {
    setCat(ctx, 'alert', `${f.callsign} 先不能放行：${shortage}，落地後沒地方停。先推出一架整備好的班機騰出機門，再放行它進場。`, 6);
    return;
  }
  const replaced = f.pendingRunway;

  const isHeadwind = runway === ctx.state.wind.recommendedRunway;
  const cs = spokenCallsign(f.callsign);
  const rw = spokenRunway(runway);
  emitSound(ctx, 'click');
  pushExchange(
    ctx,
    {
      sender: 'APP',
      callsign: f.callsign,
      tower: {
        text: replaced
          ? `[APP] ${f.callsign}，更正：改降跑道 ${runway}，完成本圈後由離場點離場。`
          : `[APP] ${f.callsign}，核准降落跑道 ${runway}，完成本圈後由離場點離場。`,
        spoken: `${cs}, ${replaced ? 'correction, ' : ''}cleared to land runway ${rw}, leave the hold at the exit fix.`,
      },
      pilot: {
        text: `[${f.callsign}] 復誦：核准降落 ${runway}，經離場點離場。`,
        spoken: `Cleared to land ${rw}, leaving the hold at the fix, ${cs}.`,
      },
      tone: isHeadwind ? 'success' : 'info',
    },
    {
      flightId: f.id,
      key: `approach:${runway}`,
      apply: () => {
        if (f.phase !== 'HOLDING' || f.pendingRunway === runway || isRunwayLocked(ctx, runway)) return null;
        // 第一次放行才算反應；更正跑道（replaced）不給，避免靠改派重複拿分；進場席位自動處理的關卡不是玩家的反應，不給
        if (!replaced && (ctx.stage.playerSeats?.includes('APPROACH') ?? true)) awardReactionBonus(ctx, f, 'land', f.waitTimer, holdingPatienceFor(ctx.tuning, f));
        f.pendingRunway = runway;
        f.assignedRunway = runway;
        f.waitTimer = 0;
        f.exitEtaSec = holdExitEtaSec(ctx, f);
        f.statusText = `已核准 RWY ${runway}，約 ${Math.ceil(f.exitEtaSec)} 秒後離場`;
        return `${f.callsign} 繼續盤旋，約 ${Math.ceil(f.exitEtaSec)} 秒後經離場點離場，進場 RWY ${runway}`;
      },
    }
  );
  adviseRunwayChoice(ctx, f.callsign, runway, isHeadwind, 'land');
}

/** 貓咪只講「為什麼」：逆風/順風的差別，順風時說明後果。 */
function adviseRunwayChoice(ctx: SimContext, callsign: string, runway: RunwayId, isHeadwind: boolean, op: 'land' | 'takeoff'): void {
  const w = ctx.state.wind;
  const deg = fmtWindDeg(announcedWindDeg(w));
  const tw = Math.round(tailwindKt(w, runway));
  if (tw >= 1) {
    // 順風的後果要讓玩家看到，優先於其他貓咪訊息
    if (op === 'takeoff') {
      const pct = Math.round(takeoffAbortChance(ctx, runway) * 100);
      setCat(ctx, 'alert', `${callsign} 順風 ${tw} 節起飛！風從後面推，飛機要跑更遠才飛得起來${pct > 0 ? `，約 ${pct}% 機率滾到一半中止起飛、占住跑道` : ''}。逆風那一端才安全。`, 6);
    } else {
      const stretch = landingRollStretch(ctx, runway);
      const ga = Math.round(landingGoAroundChance(ctx, runway) * 100);
      setCat(ctx, 'alert', `${callsign} 順風 ${tw} 節降落：落地滾行變長（占用跑道約 ${stretch.toFixed(1)} 倍時間）${ga > 0 ? `，風太大還有 ${ga}% 機率落地距離不足被迫重飛` : ''}。逆風那一端比較穩。`, 6);
    }
    return;
  }
  if (ctx.state.catMood === 'alert' && ctx.state.catMessageTimer > 0) return;
  if (isHeadwind) {
    setCat(ctx, 'happy', `RWY ${runway} 迎著風向 ${deg}° 的風：逆風可以縮短著陸/起飛滾行距離，所以有獎勵！`, 4.5);
  } else {
    setCat(ctx, 'normal', `${callsign} 這條 RWY ${runway} 風幾乎是從側面來（風向 ${deg}°），沒有逆風加成；換到逆風那端會更穩。`, 5);
  }
}

export function setFlightSpeed(ctx: SimContext, flightId: string, speedMode: SpeedMode): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f) return;
  if (isCommandPending(ctx, f.id, `speed:${speedMode}`)) return;
  emitSound(ctx, 'click');
  const cs = spokenCallsign(f.callsign);
  const phrase = {
    FAST: { zh: '加速', spoken: 'increase speed', ack: 'Increasing speed', act: '開始加速' },
    SLOW: { zh: '減速', spoken: 'reduce speed', ack: 'Reducing speed', act: '開始減速，拉開間距' },
    NORMAL: { zh: '恢復標準航速', spoken: 'resume normal speed', ack: 'Resuming normal speed', act: '回到標準航速' },
  }[speedMode];
  pushExchange(
    ctx,
    {
      sender: 'APP',
      callsign: f.callsign,
      tower: { text: `[APP] ${f.callsign}，${phrase.zh}。`, spoken: `${cs}, ${phrase.spoken}.` },
      pilot: { text: `[${f.callsign}] 復誦：${phrase.zh}。`, spoken: `${phrase.ack}, ${cs}.` },
      tone: 'info',
    },
    {
      flightId: f.id,
      key: `speed:${speedMode}`,
      apply: () => {
        if (!ctx.state.flights.includes(f)) return null;
        f.speedMode = speedMode;
        return `${f.callsign} ${phrase.act}`;
      },
    }
  );
}

export function clearPushback(ctx: SimContext, flightId: string, runway: RunwayId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || f.phase !== 'READY_DEP') return;
  if (isRunwayLocked(ctx, runway)) return;
  if (isCommandPending(ctx, f.id, `pushback:${runway}`)) return;
  if (pushbackBlocked(ctx, f)) {
    pushRadio(ctx, 'GND', `[GND] ${f.callsign} 滑行道路口有飛機，請稍候再後推。`, `${f.callsign}, hold position, taxiway occupied.`, 'warn');
    return;
  }

  emitSound(ctx, 'click');
  const cs = spokenCallsign(f.callsign);
  const rw = spokenRunway(runway);
  pushExchange(
    ctx,
    {
      sender: 'GND',
      callsign: f.callsign,
      tower: {
        text: `[GND] ${f.callsign}，核准後推，滑行至跑道 ${runway} 等待線。`,
        spoken: `${cs}, pushback approved, taxi to holding point runway ${rw}.`,
      },
      pilot: {
        text: `[${f.callsign}] 復誦：後推，滑行至跑道 ${runway} 等待線。`,
        spoken: `Pushback approved, taxi to holding point runway ${rw}, ${cs}.`,
      },
      tone: 'info',
    },
    {
      flightId: f.id,
      key: `pushback:${runway}`,
      apply: () => {
        // 復誦期間滑行道可能被占住：照樣不放它出去
        if (f.phase !== 'READY_DEP' || isRunwayLocked(ctx, runway) || pushbackBlocked(ctx, f)) return null;
        const gateId = f.assignedGate;
        // Immediately free gate for arriving color-matched aircraft!
        if (gateId) {
          const gate = ctx.state.gates[gateId];
          if (gate.occupiedBy === f.id) gate.occupiedBy = null;
          if (gate.reservedBy === f.id) gate.reservedBy = null;
        }
        f.assignedRunway = runway;
        f.phase = 'PUSHBACK';
        f.phaseTimer = 0;
        f.phaseDuration = ctx.tuning.pushbackSec;
        f.waitTimer = 0;
        f.statusText = `後推前往 RWY ${runway}`;
        const taxiStart = gateId ? GATE_TO_TAXI_NODE[gateId] : 'TX_G1';
        const targetHold = runway === '09' ? 'HOLD_09' : 'HOLD_27';
        f.taxiPath = findGroundPath(taxiStart, targetHold);
        f.taxiTargetNode = targetHold;
        return `${f.callsign} 開始後推，機門 ${gateId ?? ''} 已釋出`;
      },
    }
  );
}

export function rerouteHoldShort(ctx: SimContext, flightId: string, runway: RunwayId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || f.phase !== 'HOLD_SHORT' || f.assignedRunway === runway) return;
  if (isRunwayLocked(ctx, runway)) return;
  if (hasQueueBehind(ctx, f)) return;
  if (isCommandPending(ctx, f.id, `reroute:${runway}`)) return;

  emitSound(ctx, 'click');
  const cs = spokenCallsign(f.callsign);
  const rw = spokenRunway(runway);
  pushExchange(
    ctx,
    {
      sender: 'GND',
      callsign: f.callsign,
      tower: {
        text: `[GND] ${f.callsign}，改滑往跑道 ${runway} 等待線。`,
        spoken: `${cs}, taxi to holding point runway ${rw}.`,
      },
      pilot: {
        text: `[${f.callsign}] 復誦：滑往跑道 ${runway} 等待線。`,
        spoken: `Taxi to holding point runway ${rw}, ${cs}.`,
      },
      tone: 'info',
    },
    {
      flightId: f.id,
      key: `reroute:${runway}`,
      apply: () => {
        if (f.phase !== 'HOLD_SHORT' || f.assignedRunway === runway || isRunwayLocked(ctx, runway) || hasQueueBehind(ctx, f)) return null;
        f.assignedRunway = runway;
        const startNode = f.currentTaxiNode ?? 'HOLD_09';
        const targetHold = runway === '09' ? 'HOLD_09' : 'HOLD_27';
        f.taxiPath = findGroundPath(startNode, targetHold).slice(1);
        f.taxiTargetNode = targetHold;
        f.phase = 'TAXI_OUT';
        f.statusText = `改道滑往 RWY ${runway}`;
        return `${f.callsign} 離開等待線，改道滑往 RWY ${runway}`;
      },
    }
  );
}

/**
 * 進跑道待命（Line up and wait）：從等待線滑上跑道、對正方向後停住，等塔台再下起飛許可。
 * 前提：跑道沒人占用、沒有進場機快到跑頭。上了跑道之後跑道就算被占用，進場機會被迫重飛。
 * 回傳 false＝不接受（並用貓咪提示說明原因）。
 */
export function lineUpAndWait(ctx: SimContext, flightId: string): boolean {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || f.phase !== 'HOLD_SHORT') return false;
  if (isRunwayLocked(ctx, f.assignedRunway)) return false;
  if (isCommandPending(ctx, f.id, 'lineup') || isTakeoffClearancePending(ctx, f.id)) return false;
  const busy = runwayOccupancy(ctx, f.id);
  if (busy) {
    setCat(ctx, 'alert', `跑道還有人：${describeOccupancy(busy)}。等它離開再叫 ${f.callsign} 進跑道。`, 5);
    return false;
  }
  const arriving = landingConflictSoon(ctx, f.id);
  if (arriving) {
    setCat(ctx, 'alert', `${arriving.callsign} 快到跑頭了，現在進跑道會害它重飛。先讓它落地，再叫 ${f.callsign} 進跑道。`, 6);
    return false;
  }

  const runway = f.assignedRunway;
  const cs = spokenCallsign(f.callsign);
  const rw = spokenRunway(runway);
  emitSound(ctx, 'click');
  pushExchange(
    ctx,
    {
      sender: 'TWR',
      callsign: f.callsign,
      tower: {
        text: `[TWR] ${f.callsign}，跑道 ${runway}，進跑道待命。`,
        spoken: `${cs}, runway ${rw}, line up and wait.`,
      },
      pilot: {
        text: `[${f.callsign}] 復誦：跑道 ${runway} 進跑道待命。`,
        spoken: `Line up and wait runway ${rw}, ${cs}.`,
      },
      tone: 'info',
    },
    {
      flightId: f.id,
      key: 'lineup',
      apply: () => {
        // 復誦期間跑道被占或進場機逼近：不進跑道，機師繼續在等待線外等
        if (f.phase !== 'HOLD_SHORT' || isRunwayOccupied(ctx, f.id) || isRunwayLocked(ctx, f.assignedRunway) || landingConflictSoon(ctx, f.id)) return null;
        f.phase = 'LINE_UP';
        f.phaseTimer = 0;
        f.waitTimer = 0;
        f.visualMood = 'normal';
        f.statusText = `RWY ${f.assignedRunway} 進跑道待命`;
        const geo = takeoffRollGeometry(f.assignedRunway);
        f.waypoints = [...filletCorner({ ...f.pos }, geo.cross, geo.lineUp, RUNWAY_CORNER_PX, 8), { ...geo.lineUp }];
        f.gspeed = 0;
        return `${f.callsign} 進入跑道 ${f.assignedRunway} 對正待命`;
      },
    }
  );
  return true;
}

export function clearTakeoff(ctx: SimContext, flightId: string): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || (f.phase !== 'HOLD_SHORT' && f.phase !== 'LINE_UP')) return;
  if (isRunwayOccupied(ctx, f.id)) return;
  // 已經在跑道上待命的班機不能再叫它退出：即使風轉成強順風，也只能放它走（順風中止風險照舊計算）
  if (f.phase === 'HOLD_SHORT' && isRunwayLocked(ctx, f.assignedRunway)) return;
  if (isCommandPending(ctx, f.id, 'takeoff') || isTakeoffClearancePending(ctx, f.id)) return;

  const runway = f.assignedRunway;
  const isHeadwind = runway === ctx.state.wind.recommendedRunway;
  const cs = spokenCallsign(f.callsign);
  const rw = spokenRunway(runway);
  const w = ctx.state.wind;
  pushExchange(
    ctx,
    {
      sender: 'TWR',
      callsign: f.callsign,
      tower: {
        text: `[TWR] ${f.callsign}，風 ${fmtWindDeg(w.directionDeg)}° ${Math.round(w.speedKt)} 節，跑道 ${runway}，核准起飛。`,
        spoken: `${cs}, ${spokenWind(w.directionDeg, Math.round(w.speedKt))}, runway ${rw}, cleared for takeoff.`,
      },
      pilot: {
        text: `[${f.callsign}] 復誦：跑道 ${runway} 核准起飛。`,
        spoken: `Cleared for takeoff runway ${rw}, ${cs}.`,
      },
      tone: isHeadwind ? 'success' : tailwindKt(w, runway) >= 1 ? 'warn' : 'info',
    },
    {
      flightId: f.id,
      key: 'takeoff',
      apply: () => {
        // 復誦期間跑道被別架占住或封鎖：不能起飛，機師繼續等待
        if ((f.phase !== 'HOLD_SHORT' && f.phase !== 'LINE_UP') || isRunwayOccupied(ctx, f.id)) return null;
        if (f.phase === 'HOLD_SHORT' && isRunwayLocked(ctx, f.assignedRunway)) return null;
        const spec = getModelLiveSpec(ctx.tuning, f.model);
        const wasLinedUp = f.phase === 'LINE_UP';
        awardReactionBonus(ctx, f, 'takeoff', f.waitTimer, groundPatienceFor(ctx.tuning, f));
        f.phase = 'TAKEOFF_ROLL';
        f.phaseTimer = 0;
        f.phaseDuration = Math.max(0.25, spec.rollSec / ctx.tuning.takeoffRollSpeedMult);
        f.waitTimer = 0;
        f.statusText = `RWY ${f.assignedRunway} 滾行起飛中！`;
        // 從等待線直接起飛：先對正跑道（滑上跑道並轉向）再加速；已經待命的班機本來就在線上，直接加速
        if (!wasLinedUp) {
          const geo = takeoffRollGeometry(f.assignedRunway);
          f.waypoints = [...filletCorner({ ...f.pos }, geo.cross, geo.lineUp, RUNWAY_CORNER_PX, 8), { ...geo.lineUp }];
          f.gspeed = 0;
        }
        f.rollFrom = undefined;
        f.rollS = undefined;

        // 順風起飛：依順風分量以機率判定，滾行到一半（進度 0.5~0.7）才發現距離不夠
        const abortChance = takeoffAbortChance(ctx, f.assignedRunway);
        f.takeoffAbortAt = abortChance > 0 && nextRandom(ctx) < abortChance ? 0.5 + 0.2 * nextRandom(ctx) : undefined;
        emitSound(ctx, 'takeoff');
        return wasLinedUp ? `${f.callsign} 開始滾行起飛` : `${f.callsign} 進入跑道 ${f.assignedRunway} 開始滾行起飛`;
      },
    }
  );
  adviseRunwayChoice(ctx, f.callsign, runway, isHeadwind, 'takeoff');
}

/**
 * 待機：地面滑行中的班機原地停住（hold position），再下一次指令就繼續滑行。
 * 要等機師復誦完才停（和其他指令一樣）；超過 STANDBY_MAX_SEC 自動繼續。
 */
export function toggleStandby(ctx: SimContext, flightId: string): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || (f.phase !== 'TAXI_IN' && f.phase !== 'TAXI_OUT')) return;
  const on = !f.standby;
  if (isCommandPending(ctx, f.id, 'standby')) return;
  const cs = spokenCallsign(f.callsign);
  emitSound(ctx, 'click');
  pushExchange(
    ctx,
    {
      sender: 'GND',
      callsign: f.callsign,
      tower: on
        ? { text: `[GND] ${f.callsign}，原地待機，等我通知。`, spoken: `${cs}, hold position.` }
        : { text: `[GND] ${f.callsign}，繼續滑行。`, spoken: `${cs}, continue taxi.` },
      pilot: on
        ? { text: `[${f.callsign}] 復誦：原地待機。`, spoken: `Holding position, ${cs}.` }
        : { text: `[${f.callsign}] 復誦：繼續滑行。`, spoken: `Continuing taxi, ${cs}.` },
      tone: 'info',
    },
    {
      flightId: f.id,
      key: 'standby',
      apply: () => {
        if (f.phase !== 'TAXI_IN' && f.phase !== 'TAXI_OUT') return null;
        if (on) {
          f.standby = true;
          f.standbySec = 0;
          return `${f.callsign} 原地待機，讓其他班機先過`;
        }
        endStandby(ctx, f, false);
        return `${f.callsign} 繼續滑行`;
      },
    }
  );
}
