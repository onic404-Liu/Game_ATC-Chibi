// 塔台放行指令的執行：進場許可、速度、後推、改道、起飛許可。
import { findGroundPath, GATE_TO_TAXI_NODE } from '../map';
import { RunwayId, SpeedMode } from '../types';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { pushExchange, pushRadio, emitSound } from './radio';
import { setCat } from './effects';
import { spokenCallsign, spokenRunway, spokenWind } from './phraseology';
import { isRunwayOccupied } from './airportResources';
import { holdExitEtaSec, pushbackBlocked } from './separation';
import { triggerGoAround } from './goAround';

/**
 * 放行進場。盤旋中的班機不會當場轉出去：這是「預約」，飛機繼續盤旋，
 * 經過橢圓上唯一的離場點才離場、沿固定航線進場（見 airbornePhases.departHolding）。
 * 進場途中想改降另一條跑道不能直接 U 轉：改走「重飛 → 回盤旋 → 再放行」。
 */
export function clearToApproach(ctx: SimContext, flightId: string, runway: RunwayId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || (f.phase !== 'HOLDING' && f.phase !== 'APPROACH')) return;

  if (f.phase === 'APPROACH') {
    if (f.assignedRunway === runway) return;
    setCat(ctx, 'normal', '進場到一半不能直接 U 轉改跑道，太危險。要先重飛、回盤旋，再重新放行到另一條跑道。', 6);
    triggerGoAround(ctx, f.id, true, '改降另一條跑道');
    return;
  }

  if (f.pendingRunway === runway) return;
  const replaced = f.pendingRunway;
  f.pendingRunway = runway;
  f.assignedRunway = runway;
  f.waitTimer = 0;
  f.exitEtaSec = holdExitEtaSec(ctx, f);
  f.statusText = `已核准 RWY ${runway}，約 ${Math.ceil(f.exitEtaSec)} 秒後離場`;

  const isHeadwind = runway === ctx.state.wind.recommendedRunway;
  const cs = spokenCallsign(f.callsign);
  const rw = spokenRunway(runway);
  const eta = Math.ceil(f.exitEtaSec);
  emitSound(ctx, 'click');
  pushExchange(ctx, {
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
    action: `${f.callsign} 繼續盤旋，約 ${eta} 秒後經離場點離場，進場 RWY ${runway}`,
    tone: isHeadwind ? 'success' : 'info',
  });
  adviseRunwayChoice(ctx, f.callsign, runway, isHeadwind);
}

/** 貓咪只講「為什麼」：逆風/順風的差別。不蓋掉正在顯示的警告。 */
function adviseRunwayChoice(ctx: SimContext, callsign: string, runway: RunwayId, isHeadwind: boolean): void {
  if (ctx.state.catMood === 'alert' && ctx.state.catMessageTimer > 0) return;
  const w = ctx.state.wind;
  if (isHeadwind) {
    setCat(ctx, 'happy', `RWY ${runway} 迎著風向 ${String(w.directionDeg).padStart(3, '0')}° 的風：逆風可以縮短著陸/起飛滾行距離，所以有獎勵！`, 4.5);
  } else {
    setCat(ctx, 'normal', `${callsign} 這條 RWY ${runway} 是順風：飛機會被風推著跑，滾行更長、也更不穩。風向 ${String(w.directionDeg).padStart(3, '0')}°，換邊比較安全喔。`, 5);
  }
}

export function setFlightSpeed(ctx: SimContext, flightId: string, speedMode: SpeedMode): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f) return;
  f.speedMode = speedMode;
  emitSound(ctx, 'click');
  const cs = spokenCallsign(f.callsign);
  const phrase = {
    FAST: { zh: '加速', spoken: 'increase speed', ack: 'Increasing speed', act: '開始加速' },
    SLOW: { zh: '減速', spoken: 'reduce speed', ack: 'Reducing speed', act: '開始減速，拉開間距' },
    NORMAL: { zh: '恢復標準航速', spoken: 'resume normal speed', ack: 'Resuming normal speed', act: '回到標準航速' },
  }[speedMode];
  pushExchange(ctx, {
    sender: 'APP',
    callsign: f.callsign,
    tower: { text: `[APP] ${f.callsign}，${phrase.zh}。`, spoken: `${cs}, ${phrase.spoken}.` },
    pilot: { text: `[${f.callsign}] 復誦：${phrase.zh}。`, spoken: `${phrase.ack}, ${cs}.` },
    action: `${f.callsign} ${phrase.act}`,
    tone: 'info',
  });
}

export function clearPushback(ctx: SimContext, flightId: string, runway: RunwayId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || f.phase !== 'READY_DEP') return;
  if (pushbackBlocked(ctx, f)) {
    pushRadio(ctx, 'GND', `[GND] ${f.callsign} 滑行道路口有飛機，請稍候再後推。`, `${f.callsign}, hold position, taxiway occupied.`, 'warn');
    return;
  }

  // Immediately free gate for arriving color-matched aircraft!
  if (f.assignedGate) {
    const gate = ctx.state.gates[f.assignedGate];
    if (gate.occupiedBy === f.id) gate.occupiedBy = null;
    if (gate.reservedBy === f.id) gate.reservedBy = null;
  }

  f.assignedRunway = runway;
  f.phase = 'PUSHBACK';
  f.phaseTimer = 0;
  f.phaseDuration = ctx.tuning.pushbackSec;
  f.waitTimer = 0;
  f.statusText = `後推前往 RWY ${runway}`;
  const taxiStart = f.assignedGate ? GATE_TO_TAXI_NODE[f.assignedGate] : 'TX_G1';
  const targetHold = runway === '09' ? 'HOLD_09' : 'HOLD_27';
  f.taxiPath = findGroundPath(taxiStart, targetHold);
  f.taxiTargetNode = targetHold;

  emitSound(ctx, 'click');
  const cs = spokenCallsign(f.callsign);
  const rw = spokenRunway(runway);
  pushExchange(ctx, {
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
    action: `${f.callsign} 開始後推，機門 ${f.assignedGate ?? ''} 已釋出`,
    tone: 'info',
  });
}

export function rerouteHoldShort(ctx: SimContext, flightId: string, runway: RunwayId): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || f.phase !== 'HOLD_SHORT' || f.assignedRunway === runway) return;

  f.assignedRunway = runway;
  const startNode = f.currentTaxiNode ?? 'HOLD_09';
  const targetHold = runway === '09' ? 'HOLD_09' : 'HOLD_27';
  f.taxiPath = findGroundPath(startNode, targetHold).slice(1);
  f.taxiTargetNode = targetHold;
  f.phase = 'TAXI_OUT';
  f.statusText = `改道滑往 RWY ${runway}`;

  emitSound(ctx, 'click');
  const cs = spokenCallsign(f.callsign);
  const rw = spokenRunway(runway);
  pushExchange(ctx, {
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
    action: `${f.callsign} 離開等待線，改道滑往 RWY ${runway}`,
    tone: 'info',
  });
}

export function clearTakeoff(ctx: SimContext, flightId: string): void {
  const f = ctx.state.flights.find((x) => x.id === flightId);
  if (!f || f.phase !== 'HOLD_SHORT') return;
  if (isRunwayOccupied(ctx, f.id)) return;

  const spec = getModelLiveSpec(ctx.tuning, f.model);
  f.phase = 'TAKEOFF_ROLL';
  f.phaseTimer = 0;
  f.phaseDuration = Math.max(0.25, spec.rollSec / ctx.tuning.takeoffRollSpeedMult);
  f.waitTimer = 0;
  f.statusText = `RWY ${f.assignedRunway} 滾行起飛中！`;

  const isHeadwind = f.assignedRunway === ctx.state.wind.recommendedRunway;
  emitSound(ctx, 'takeoff');
  const cs = spokenCallsign(f.callsign);
  const rw = spokenRunway(f.assignedRunway);
  const w = ctx.state.wind;
  pushExchange(ctx, {
    sender: 'TWR',
    callsign: f.callsign,
    tower: {
      text: `[TWR] ${f.callsign}，風 ${String(w.directionDeg).padStart(3, '0')}° ${w.speedKt} 節，跑道 ${f.assignedRunway}，核准起飛。`,
      spoken: `${cs}, ${spokenWind(w.directionDeg, w.speedKt)}, runway ${rw}, cleared for takeoff.`,
    },
    pilot: {
      text: `[${f.callsign}] 復誦：跑道 ${f.assignedRunway} 核准起飛。`,
      spoken: `Cleared for takeoff runway ${rw}, ${cs}.`,
    },
    action: `${f.callsign} 進入跑道 ${f.assignedRunway} 開始滾行起飛`,
    tone: isHeadwind ? 'success' : 'info',
  });
  adviseRunwayChoice(ctx, f.callsign, f.assignedRunway, isHeadwind);
}
