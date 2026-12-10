// 關卡腳本：風向轉變、雷雨雲事件與班機生成。
import { AIRLINES, islandToWorld, sampleHoldingRacetrack } from '../map';
import { Flight } from '../types';
import { SpawnSpec } from '../stage1';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { pushRadio, emitSound } from './radio';
import { spokenCallsign } from './phraseology';
import { setCat } from './effects';

export function processStageScript(ctx: SimContext, dt: number): void {
  const tempo = Math.max(0.1, ctx.tuning.waveTempoMult);
  for (const ev of ctx.stage.events) {
    if (ctx.state.triggeredEvents[ev.id]) continue;
    if (ctx.state.elapsedTime >= ev.atElapsedSec / tempo) {
      ctx.state.triggeredEvents[ev.id] = true;

      if (ev.kind === 'WIND_SHIFT' && ev.windDeg !== undefined && ev.windKt !== undefined && ev.recommendedRunway) {
        ctx.state.wind.targetDeg = ev.windDeg;
        ctx.state.wind.speedKt = ev.windKt;
        ctx.state.wind.recommendedRunway = ev.recommendedRunway;
        emitSound(ctx, 'windShift');
      } else if (ev.kind === 'THUNDERCLOUD_START') {
        ctx.state.thundercloud.active = true;
        ctx.state.thundercloud.timer = ctx.tuning.thunderDurationSec;
        ctx.state.thundercloud.radius = ctx.tuning.thunderRadiusPx;
        emitSound(ctx, 'goAround');
      } else if (ev.kind === 'THUNDERCLOUD_END') {
        ctx.state.thundercloud.active = false;
      }

      if (ev.catMessage && ev.catMood) {
        setCat(ctx, ev.catMood, ev.catMessage, 7.5);
      }
      if (ev.radioText) {
        pushRadio(ctx, 'ATIS', ev.radioText, ev.spokenText ?? '', ev.catMood === 'alert' ? 'warn' : 'info');
      }
    }
  }

  if (ctx.state.thundercloud.active) {
    ctx.state.thundercloud.timer -= dt;
    ctx.state.thundercloud.flashTimer += dt;
    ctx.state.thundercloud.pos.y = islandToWorld(1.01, 0.25).y + Math.sin(ctx.state.elapsedTime * 1.2) * 14;
    if (ctx.state.thundercloud.timer <= 0) {
      ctx.state.thundercloud.active = false;
    }
  }

  for (const sp of ctx.stage.spawns) {
    if (ctx.state.triggeredEvents[sp.id]) continue;
    if (ctx.state.elapsedTime >= sp.atElapsedSec / tempo) {
      ctx.state.triggeredEvents[sp.id] = true;
      spawnArrival(ctx, sp);
    }
  }
}

export function spawnArrival(ctx: SimContext, sp: SpawnSpec): void {
  const holdPos = sampleHoldingRacetrack(0.15);
  const spec = getModelLiveSpec(ctx.tuning, sp.model);
  const flight: Flight = {
    id: sp.id,
    callsign: sp.callsign,
    airline: sp.airline,
    model: sp.model,
    special: sp.special,
    phase: 'RADAR_INBOUND',
    isArrival: true,
    pos: { ...holdPos.pos },
    heading: holdPos.heading,
    altitude: 1,
    bankAngle: 0,
    speedMode: 'NORMAL',
    blinkTimer: Math.random() * 3,
    moodTimer: 0,
    visualMood: 'normal',
    assignedRunway: ctx.state.wind.recommendedRunway,
    assignedGate: AIRLINES[sp.airline].homeGate,
    waypoints: [],
    taxiPath: [],
    taxiTargetNode: null,
    currentTaxiNode: null,
    holdingAngle: (sp.radarAngle / (Math.PI * 2) + 1) % 1,
    radarTimer: ctx.tuning.radarInboundSec,
    radarAngle: sp.radarAngle,
    phaseTimer: 0,
    phaseDuration: ctx.tuning.radarInboundSec,
    waitTimer: 0,
    turnaroundTotal: spec.turnaroundSec,
    isColorMatched: true,
    isHoldingGround: false,
    statusText: '雷達接近中...',
    hasRequestedAlert: false,
  };

  ctx.state.flights.push(flight);
  emitSound(ctx, 'newFlight');
  const tag = sp.special === 'VIP' ? ' ★VIP' : sp.special === 'SOS' ? ' ⚠低油量' : '';
  pushRadio(ctx, 
    'RADAR',
    `[RADAR] ${sp.callsign} (${sp.model}${tag}) 進入區域雷達，預計 ${Math.ceil(ctx.tuning.radarInboundSec)} 秒後進入盤旋區。`,
    `Island approach, ${spokenCallsign(sp.callsign)}, ${sp.special === 'SOS' ? 'mayday, low fuel, requesting priority' : 'inbound'}.`,
    sp.special === 'SOS' ? 'warn' : 'info',
    'pilot'
  );
}
