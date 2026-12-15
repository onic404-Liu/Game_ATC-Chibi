// 關卡吞吐量評估。
//  A. 單機週期：一架班機從離開盤旋到起飛離場，各階段花多久（跑道占用、滑行、機門周轉）→ 算出跑道與機門各自的理論容量。
//  B. 各關整關模擬：「稱職玩家」策略（逆風跑道、固定反應延遲）跑完，輸出同時在場最多幾架、盤旋最多幾架、平均盤旋等待、準點率。
// 用法：node scripts/throughput-eval.mjs            （A + B）
//       ARRIVAL_MULT=0.8 node scripts/throughput-eval.mjs   試調到場數量倍率
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'tput-'));
await build({
  entryPoints: ['simulation', 'stages', 'tuning', 'punctuality'].map((n) => join(root, `src/game/${n}.ts`)),
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const imp = (p) => import(pathToFileURL(join(out, p)).href);
const { AtcSimulation } = await imp('simulation.js');
const { STAGES } = await imp('stages.js');
const { DEFAULT_TUNING } = await imp('tuning.js');
const { computePunctuality } = await imp('punctuality.js');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const realRandom = Math.random;
const dt = 1 / 20;
const mult = Number(process.env.ARRIVAL_MULT ?? 1);
const tuning = { ...DEFAULT_TUNING, arrivalCountMult: mult };

/** 稱職玩家：每架飛機等 delay 秒後才處理；盤旋機放行逆風跑道（忙就換邊），落地機派同色門，出發機立刻後推、放行。 */
function act(s, seen, delay) {
  for (const f of s.state.flights) {
    if (!['HOLDING', 'READY_DEP', 'HOLD_SHORT', 'LINE_UP', 'TAXI_WAIT', 'LANDING_ROLL'].includes(f.phase)) continue;
    if (f.phase === 'HOLDING' && f.pendingRunway) continue;
    const key = f.id + f.phase;
    if (!seen.has(key)) seen.set(key, s.state.elapsedTime);
    if (s.state.elapsedTime - seen.get(key) < delay) continue;
    s.selectFlight(f.id);
    const cmds = s.getContextCommands(f).filter((c) => c.enabled);
    let pick;
    if (f.phase === 'HOLDING') {
      // 09 與 27 是同一條跑道面：只要有人在五邊、落地或起飛滾行，另一個方向也不能放；前一架還在盤旋離場點附近繞時可以先預約下一架
      const busy = () => s.state.flights.some((o) => o.id !== f.id && (['FINAL', 'LANDING_ROLL', 'LINE_UP', 'TAKEOFF_ROLL'].includes(o.phase) || (o.phase === 'APPROACH' && o.waypoints.length < 40)));
      const rec = s.state.wind.recommendedRunway;
      // 稱職玩家會先看有沒有空機門：已經放行、還沒拿到門的班機也要算進去
      const free = Object.values(s.state.gates).filter((g) => !g.closed && g.occupiedBy === null && g.reservedBy === null).length;
      const inbound = s.state.flights.filter((o) => o.isArrival && !o.assignedGate && (['APPROACH', 'FINAL', 'LANDING_ROLL', 'GO_AROUND', 'TAXI_IN', 'TAXI_WAIT'].includes(o.phase) || (o.phase === 'HOLDING' && o.pendingRunway))).length;
      const rw = free - inbound > 0 ? [rec, rec === '09' ? '27' : '09'].find(() => !busy()) : undefined;
      pick = rw && cmds.find((c) => c.label === `進場 RWY ${rw}`);
    } else if (f.phase === 'TAXI_WAIT' || f.phase === 'LANDING_ROLL') {
      pick = cmds.find((c) => c.variant === 'green' && /^滑行至/.test(c.label)) ?? cmds.find((c) => /^滑行至/.test(c.label));
    } else {
      // 稱職玩家不會在進場機接近跑頭時放行起飛（按鈕會寫「進場機接近」）
      pick = cmds.find((c) => c.variant === 'green' && !/進場機接近/.test(c.subLabel ?? '')) ?? cmds.find((c) => /後推|起飛/.test(c.label) && !/進場機接近/.test(c.subLabel ?? ''));
    }
    if (pick) pick.onExecute();
  }
}

// ───────── A. 單機週期 ─────────
{
  Math.random = mulberry32(11);
  const stage = { ...STAGES[0], spawns: STAGES[0].spawns.slice(0, 1), events: [] };
  const s = new AtcSimulation(stage, {}, { ...DEFAULT_TUNING, stageDurationSec: 99999 }, 1);
  s.state.flights = []; // 只量這一架：清掉開場停在機門的班機
  for (const g of Object.values(s.state.gates)) g.occupiedBy = null;
  const seen = new Map();
  const mark = {};
  const f0 = () => s.state.flights.find((f) => f.id === stage.spawns[0].id);
  for (let tick = 0; tick < 20 * 400; tick++) {
    act(s, seen, Number(process.env.DELAY ?? 0));
    s.step(dt);
    const f = f0();
    if (!f) { if (mark['入盤旋'] !== undefined) break; continue; }
    const t = s.state.elapsedTime;
    const note = (k) => { if (mark[k] === undefined) mark[k] = +t.toFixed(1); };
    if (f.phase === 'RADAR_INBOUND') note('出現');
    if (f.phase === 'HOLDING') note('入盤旋');
    if (f.phase === 'APPROACH') note('離開盤旋進場');
    if (f.phase === 'LANDING_ROLL') note('觸地');
    if (f.phase === 'TAXI_IN' || f.phase === 'TAXI_WAIT') note('脫離跑道');
    if (f.phase === 'TURNAROUND') note('停妥機門');
    if (f.phase === 'READY_DEP') note('整備完成');
    if (f.phase === 'PUSHBACK') note('後推');
    if (f.phase === 'HOLD_SHORT') note('到等待線');
    if (f.phase === 'LINE_UP') note('進跑道待命');
    if (f.phase === 'TAKEOFF_ROLL') note('開始起飛滾行');
    if (f.phase === 'CLIMB_OUT') note('離地');
    if (f.phase === 'COMPLETED') { note('離場完成'); break; }
  }
  Math.random = realRandom;
  const m = mark;
  const d = (a, b) => (m[a] !== undefined && m[b] !== undefined ? +(m[b] - m[a]).toFixed(1) : null);
  console.log(`A. 單機週期（秒，玩家反應延遲 ${process.env.DELAY ?? 0}s，含無線電復誦時間）：${JSON.stringify(m)}`);
  const rwArr = d('離開盤旋進場', '脫離跑道');
  const rwFinal = d('觸地', '脫離跑道');
  const rwDep = d(m['進跑道待命'] !== undefined ? '進跑道待命' : '開始起飛滾行', '離地'); // 跑道從上線待命起就被占住
  const gateCycle = d('停妥機門', '後推');
  const gateTaxiIn = d('脫離跑道', '停妥機門');
  console.log(`   進場飛行 ${d('離開盤旋進場', '觸地')}s｜落地滾行到脫離跑道 ${rwFinal}s｜滑行進機門 ${gateTaxiIn}s｜機門占用（停妥→後推） ${gateCycle}s｜滑到等待線 ${d('後推', '到等待線')}s｜起飛滾行 ${rwDep}s`);
  console.log(`   跑道占用：每次降落約 ${rwFinal}s、每次起飛約 ${rwDep}s（含對正）；一降一起約 ${(rwFinal + rwDep).toFixed(0)}s → 一條跑道每分鐘最多約 ${(60 / (rwFinal + rwDep)).toFixed(1)} 組降落+起飛`);
  console.log(`   機門周轉：停妥→後推 ${gateCycle}s，另加滑進 ${gateTaxiIn}s、滑出 ${d('後推', '到等待線')}s；一個門約每 ${(gateCycle + gateTaxiIn).toFixed(0)}s 能接一架新班機 → 2 個門每分鐘約 ${(120 / (gateCycle + gateTaxiIn)).toFixed(1)} 架、4 個門約 ${(240 / (gateCycle + gateTaxiIn)).toFixed(1)} 架`);
}

// ───────── B. 各關整關模擬（6 個隨機種子取平均）─────────
const SEEDS = [1, 2, 3, 4, 5, 6];
for (const stage of STAGES) {
  console.log(`B. ${stage.title}（${stage.duration}s、到場倍率 ${mult}、${SEEDS.length} 個種子平均）`);
  for (const delay of [0, 3, 6]) {
    const runs = [];
    for (const seed of SEEDS) {
      Math.random = mulberry32(seed * 7919 + delay);
      const s = new AtcSimulation(stage, {}, { ...tuning }, seed);
      const seen = new Map();
      let peakAll = 0, peakAir = 0, holdSum = 0, holdN = 0;
      const dur = stage.duration;
      for (let tick = 0; tick < 20 * (dur + 5); tick++) {
        if (tick % 5 === 0) act(s, seen, delay);
        s.step(dt);
        const fl = s.state.flights.filter((f) => f.phase !== 'COMPLETED');
        const air = fl.filter((f) => ['HOLDING', 'APPROACH', 'FINAL', 'GO_AROUND', 'RADAR_INBOUND'].includes(f.phase)).length;
        peakAll = Math.max(peakAll, fl.length);
        peakAir = Math.max(peakAir, air);
        if (tick % 20 === 0) { holdSum += fl.filter((f) => f.phase === 'HOLDING').length; holdN++; }
        if (s.state.isVictory || s.state.elapsedTime >= dur) break; // 時間到就結算，和正式遊戲一樣
      }
      const p = computePunctuality(s.state);
      runs.push({ peakAll, peakAir, avgHold: holdSum / Math.max(1, holdN), ratio: p.ratio, L: s.state.stats.landings, T: s.state.stats.takeoffs, GA: s.state.stats.goArounds, seen: Object.keys(s.state.report.seenFlights).length });
    }
    Math.random = realRandom;
    const avg = (k) => runs.reduce((a, r) => a + r[k], 0) / runs.length;
    const max = (k) => Math.max(...runs.map((r) => r[k]));
    console.log(`   玩家延遲 ${delay}s：同時在場最多 ${max('peakAll')} 架（平均 ${avg('peakAll').toFixed(1)}）｜空中最多 ${max('peakAir')}（平均 ${avg('peakAir').toFixed(1)}）｜盤旋平均 ${avg('avgHold').toFixed(1)} 架｜準點 ${(avg('ratio') * 100).toFixed(0)}%｜降落 ${avg('L').toFixed(1)} 起飛 ${avg('T').toFixed(1)} 重飛 ${avg('GA').toFixed(1)}｜出現 ${avg('seen').toFixed(0)} 班`);
  }
}
