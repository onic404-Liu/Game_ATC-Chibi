// 關卡腳本：風向轉變、雷雨雲事件與班機生成。
import { distance, holdEntryStart, holdBottomParamAtX, holdTopParamAtX, islandToWorld, sampleHoldingRacetrack } from '../map';
import { Flight } from '../types';
import { SpawnSpec } from '../stage1';
import { SANDBOX_ARRIVAL_INTERVAL_SEC } from '../stageSandbox';
import { nextRandom } from './rng';
import { AirlineCode, AircraftModel } from '../types';
import { scaleSpawns } from '../stageTypes';
import { SimContext } from './types';
import { getModelLiveSpec } from './modelSpec';
import { pushRadio, emitSound } from './radio';
import { spokenCallsign } from './phraseology';
import { setCat } from './effects';
import { createParkedFlight } from './initialState';
import { GATE_ORDER, GROUND_NODES } from '../map';

export function processStageScript(ctx: SimContext, dt: number): void {
  const tempo = Math.max(0.1, ctx.tuning.waveTempoMult);
  for (const ev of ctx.stage.events) {
    if (ctx.state.triggeredEvents[ev.id]) continue;
    if (ctx.state.elapsedTime >= ev.atElapsedSec / tempo) {
      ctx.state.triggeredEvents[ev.id] = true;

      if (ev.kind === 'WIND_SHIFT' && ev.windDeg !== undefined && ev.windKt !== undefined) {
        // 只設目標：風向／風速會慢慢變過去，推薦跑道由 updateWind 依實際風向算出
        ctx.state.wind.targetDeg = ev.windDeg;
        ctx.state.wind.targetKt = ev.windKt;
        emitSound(ctx, 'windShift');
      } else if (ev.kind === 'THUNDERCLOUD_START') {
        ctx.state.thundercloud.active = true;
        ctx.state.thundercloud.timer = ctx.tuning.thunderDurationSec;
        ctx.state.thundercloud.radius = ctx.tuning.thunderRadiusPx;
        emitSound(ctx, 'goAround');
      } else if (ev.kind === 'THUNDERCLOUD_END') {
        ctx.state.thundercloud.active = false;
      } else if (ev.kind === 'SCRAMBLE') {
        triggerScramble(ctx, ev.id);
      }

      if (ev.catMessage && ev.catMood) {
        setCat(ctx, ev.catMood, ev.catMessage, 7.5);
      }
      if (ev.radioText) {
        pushRadio(ctx, 'ATIS', ev.radioText, ev.spokenText ?? '', ev.catMood === 'alert' ? 'warn' : 'info');
      }
      if (ev.kind === 'WIND_SHIFT') {
        // 預約中的班機風向變了：提示是否改選（再下一次指令即可覆蓋預約）
        for (const f of ctx.state.flights) {
          if (f.phase === 'HOLDING' && f.pendingRunway && f.pendingRunway !== ctx.state.wind.recommendedRunway) {
            pushRadio(
              ctx,
              'APP',
              `[APP] ${f.callsign} 已預約的 RWY ${f.pendingRunway} 變成順風，離場前可改選 RWY ${ctx.state.wind.recommendedRunway}。`,
              `${spokenCallsign(f.callsign)}, wind has shifted, say again if you want to change runway.`,
              'warn'
            );
          }
        }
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

  if (ctx.stage.endless) processEndlessSpawns(ctx);
  for (const sp of scaleSpawns(ctx.stage.spawns, ctx.tuning.arrivalCountMult)) {
    if (ctx.state.triggeredEvents[sp.id]) continue;
    if (ctx.state.elapsedTime >= sp.atElapsedSec / tempo) {
      ctx.state.triggeredEvents[sp.id] = true;
      spawnArrival(ctx, sp);
    }
  }
}

/**
 * 緊急升空：挑一艘停在機門整備的班機，立刻整備完成並標成 SCRAMBLE（耐心很短）。
 * 機門都空著就讓一艘新班機「緊急待命」停進空機門。沒有可用機門就略過。
 */
function triggerScramble(ctx: SimContext, eventId: string): void {
  const parked = ctx.state.flights.filter((f) => f.phase === 'TURNAROUND' && f.special === 'NONE');
  let target: Flight | undefined = parked.sort((a, b) => b.phaseDuration - b.phaseTimer - (a.phaseDuration - a.phaseTimer))[0];
  if (!target) {
    // 空機門才行：沒占用、沒預約，附近也沒有剛後推出來還在接駁道上的班機
    const gate = GATE_ORDER.find(
      (g) =>
        !ctx.state.gates[g].closed &&
        !ctx.state.gates[g].occupiedBy &&
        !ctx.state.gates[g].reservedBy &&
        !ctx.state.flights.some((o) => o.phase !== 'COMPLETED' && o.altitude < 0.06 && distance(o.pos, GROUND_NODES[g].pos) < 90)
    );
    if (!gate) return;
    const airline = ctx.state.gates[gate].airline;
    const num = 300 + (ctx.state.flights.length % 600);
    target = createParkedFlight(`${eventId}_${airline}${num}`, `${airline}${num}`, airline, 'DH8B', gate, 0, 4);
    ctx.state.gates[gate].occupiedBy = target.id;
    ctx.state.flights.push(target);
  }
  target.special = 'SCRAMBLE';
  target.phaseTimer = Math.max(target.phaseTimer, target.phaseDuration - 1.5);
  target.statusText = '⚡ 緊急升空！';
  emitSound(ctx, 'goAround');
}

const SANDBOX_AIRLINES: AirlineCode[] = ['CRN', 'BLU', 'GRN', 'RBW'];
const SANDBOX_MODELS: AircraftModel[] = ['DH8B', 'B737', 'B737', 'B777'];

/** 無限時關卡：每隔固定間隔隨機生成一班到場班機（用可重現的種子亂數）。 */
function processEndlessSpawns(ctx: SimContext): void {
  const interval = SANDBOX_ARRIVAL_INTERVAL_SEC / Math.max(0.1, ctx.tuning.arrivalCountMult);
  const k = Math.floor(ctx.state.elapsedTime / interval);
  const key = `endless_${k}`;
  if (ctx.state.triggeredEvents[key]) return;
  ctx.state.triggeredEvents[key] = true;
  const airline = SANDBOX_AIRLINES[Math.floor(nextRandom(ctx) * SANDBOX_AIRLINES.length)];
  const model = SANDBOX_MODELS[Math.floor(nextRandom(ctx) * SANDBOX_MODELS.length)];
  const num = 100 + Math.floor(nextRandom(ctx) * 900);
  const callsign = `${airline}${num}`;
  if (ctx.state.flights.some((f) => f.callsign === callsign)) return;
  spawnArrival(ctx, {
    id: `${key}_${callsign}`,
    atElapsedSec: ctx.state.elapsedTime,
    callsign,
    airline,
    model,
    special: 'NONE',
    radarAngle: nextRandom(ctx) < 0.5 ? -1.5 : 0.4,
  });
}

export function spawnArrival(ctx: SimContext, sp: SpawnSpec): void {
  // 新班機從螢幕外飛進來：雷達角度偏西從左邊進、偏東從右邊進，一路飛到盤旋跑道上的空位併入
  const fromLeft = sp.radarAngle < 0.1;
  // 直接從盤旋跑道左端／右端外側併入：進入線與航道直線段同高、同向（左進＝上邊朝東、右進＝下邊朝西），
  // 在直線段起點就切入，不會橫越盤旋區中間（離場點一帶）。
  const startPos = holdEntryStart(fromLeft);
  const mergeT = fromLeft ? holdTopParamAtX(-Infinity) : holdBottomParamAtX(Infinity);
  const etaSec = Math.ceil(distance(startPos, sampleHoldingRacetrack(mergeT).pos) / ctx.tuning.inboundSpeed);
  const spec = getModelLiveSpec(ctx.tuning, sp.model);
  const flight: Flight = {
    id: sp.id,
    callsign: sp.callsign,
    airline: sp.airline,
    model: sp.model,
    special: sp.special,
    phase: 'RADAR_INBOUND',
    isArrival: true,
    pos: { ...startPos },
    heading: fromLeft ? 0 : Math.PI,
    altitude: 1,
    bankAngle: 0,
    speedMode: 'NORMAL',
    blinkTimer: Math.random() * 3,
    moodTimer: 0,
    visualMood: 'normal',
    assignedRunway: ctx.state.wind.recommendedRunway,
    assignedGate: null,
    waypoints: [],
    pendingRunway: null,
    exitEtaSec: null,
    taxiPath: [],
    gateRoute: null,
    holdSec: 0,
    taxiTargetNode: null,
    currentTaxiNode: null,
    holdingAngle: mergeT,
    radarTimer: etaSec,
    radarAngle: sp.radarAngle,
    phaseTimer: 0,
    phaseDuration: etaSec,
    waitTimer: 0,
    turnaroundTotal: spec.turnaroundSec,
    isColorMatched: true,
    isHoldingGround: false,
    statusText: '雷達接近中...',
    hasRequestedAlert: false,
  };

  ctx.state.flights.push(flight);
  emitSound(ctx, 'newFlight');
  const tag = sp.special === 'VIP' ? ' ★VIP' : sp.special === 'SOS' ? ' ⚠低油量' : sp.special === 'DMG' ? ' ⚠受損' : '';
  pushRadio(ctx, 
    'RADAR',
    `[RADAR] ${sp.callsign} (${sp.model}${tag}) 進入區域雷達，約 ${etaSec} 秒後從${fromLeft ? '左側' : '右側'}飛入盤旋區。`,
    `Island approach, ${spokenCallsign(sp.callsign)}, ${sp.special === 'SOS' ? 'mayday, low fuel, requesting priority' : sp.special === 'DMG' ? 'mayday, damaged, requesting priority' : 'inbound'}.`,
    sp.special === 'SOS' || sp.special === 'DMG' ? 'warn' : 'info',
    'pilot'
  );
}
