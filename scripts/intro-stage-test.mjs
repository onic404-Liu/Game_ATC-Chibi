// 入門關（只管地面＋塔台）測試：玩家腳本只下地面與塔台指令，系統要自動放行進場、
// 全部班機順利落地停好、自動席位的班機點不到也不能下指令，且時間到能結算。
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'intro-'));
await build({
  entryPoints: ['simulation', 'stageIntro', 'stages', 'tuning'].map((n) => join(root, `src/game/${n}.ts`)).concat([join(root, 'src/game/sim/seats.ts')]),
  bundle: true, format: 'esm', platform: 'node', outdir: out, outbase: join(root, 'src/game'), logLevel: 'error',
});
const imp = (p) => import(pathToFileURL(join(out, p)).href);
const { AtcSimulation } = await imp('simulation.js');
const { STAGE_INTRO } = await imp('stageIntro.js');
const { STAGES, STAGE_LIST, isStageUnlocked } = await imp('stages.js');
const { DEFAULT_TUNING } = await imp('tuning.js');
const { isAutoFlight } = await imp('sim/seats.js');

const errs = [];
if (STAGE_LIST[0].id !== STAGE_INTRO.id) errs.push('入門關應排在選關第一張');
if (STAGES.some((x) => x.id === STAGE_INTRO.id)) errs.push('入門關不該混進正式三關');
if (!isStageUnlocked(STAGE_INTRO, {}, false) || !isStageUnlocked(STAGES[0], {}, false)) errs.push('入門關與 Stage 1 都應一開始就開放');

const GATES_COLOR = { CRN: 'G1', BLU: 'G2', GRN: 'G3', RBW: 'G4' };
let autoOk = 0, autoChecked = 0, playerApproachCmds = 0;
for (const seed of [1, 2, 3, 4, 5]) {
  const s = new AtcSimulation(STAGE_INTRO, {}, { ...DEFAULT_TUNING, baseTimeScale: 1 }, seed);
  const landed = new Set(), departed = new Set();
  for (let tick = 0; tick < 20 * 240 && !s.state.isVictory; tick++) {
    if (tick % 5 === 0) {
      for (const f of s.state.flights) {
        const auto = isAutoFlight(s, f);
        if (auto) {
          autoChecked++;
          s.selectFlight(f.id);
          if (s.state.selectedFlightId === f.id) errs.push(`seed${seed}: 自動席位的 ${f.callsign} 竟然被選取`);
          const cmds = s.getContextCommands(f);
          if (cmds.some((c) => c.enabled)) errs.push(`seed${seed}: 自動席位的 ${f.callsign} 還有可按的指令`);
          else autoOk++;
          continue;
        }
        s.selectFlight(f.id);
        const en = s.getContextCommands(f).filter((c) => c.enabled);
        if (en.some((c) => c.label.startsWith('進場'))) playerApproachCmds++;
        let pick;
        if (f.phase === 'TAXI_WAIT') pick = en.find((c) => c.label.includes(GATES_COLOR[f.airline])) ?? en.find((c) => c.label.startsWith('滑行至'));
        else if (f.phase === 'HOLD_SHORT') {
          // 進場機快到了就先等它落地（玩家看資料條的提示會這樣做）
          const inbound = s.state.flights.some((o) => o.isArrival && (o.phase === 'APPROACH' || o.phase === 'FINAL' || o.phase === 'LANDING_ROLL'));
          if (!inbound) pick = en.find((c) => c.label.startsWith('進跑道待命')) ?? en.find((c) => c.label.startsWith('核准起飛'));
        }
        else if (f.phase === 'LINE_UP') pick = en.find((c) => c.label.startsWith('核准起飛'));
        else if (f.phase === 'READY_DEP') pick = en.find((c) => /後推/.test(c.label));
        pick?.onExecute();
      }
    }
    s.step(0.05);
    if (process.env.DUMP && tick % 100 === 0 && seed === 1) console.log(s.state.elapsedTime.toFixed(0), s.state.flights.map((f) => f.callsign + ':' + f.phase + (f.pendingRunway ? '*' : '')).join(' '));
    for (const f of s.state.flights) {
      if (f.isArrival && f.phase === 'TAXI_IN') landed.add(f.callsign);
      if (f.phase === 'CLIMB_OUT') departed.add(f.callsign);
    }
  }
  if (!s.state.isVictory) errs.push(`seed${seed}: 時間到沒有結算`);
  for (const cs of ['GRN408', 'CRN214', 'RBW502']) if (!landed.has(cs)) errs.push(`seed${seed}: ${cs} 沒有被自動放行並落地`);
  if (departed.size < 4) errs.push(`seed${seed}: 只有 ${departed.size} 班起飛（預期 ≥4）`);
  console.log(`seed${seed}: 落地 ${landed.size} 班，起飛 ${departed.size} 班，壓力 ${s.state.stress.toFixed(0)}`);
}
if (autoChecked === 0 || autoOk === 0) errs.push('沒有檢查到任何自動席位班機');
if (playerApproachCmds > 0) errs.push('玩家不該看到可按的進場指令');

// 現有關卡不受影響：Stage 1 的空中班機仍歸玩家
{
  const s = new AtcSimulation(STAGES[0], {}, { ...DEFAULT_TUNING, baseTimeScale: 1 }, 1);
  s.debugSpawnHolding('B737');
  const h = s.state.flights.find((f) => f.phase === 'HOLDING');
  if (!h || isAutoFlight(s, h)) errs.push('Stage 1 的盤旋班機不該被自動處理');
  s.selectFlight(h.id);
  if (s.state.selectedFlightId !== h.id) errs.push('Stage 1 的盤旋班機應可選取');
}
if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
console.log(`intro-stage-test OK（自動席位檢查 ${autoChecked} 次）`);
