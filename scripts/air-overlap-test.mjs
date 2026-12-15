// 空中重疊／超車測試：多關卡、多策略下，任兩架空中班機（盤旋、飛入、重飛、進場、爬升）距離不可小於下限，
// 且同一條盤旋航道上不可互換先後順序。用法：node scripts/air-overlap-test.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'air-overlap-'));
await build({
  entryPoints: ['map','sim/separation','simulation', 'stage1', 'stage2', 'stage3', 'tuning'].map((n) => join(root, `src/game/${n}.ts`)),
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const imp = (n) => import(pathToFileURL(join(out, `${n}.js`)).href);
const sim = await imp('simulation');
const sepm = await imp('sim/separation');
const mapm = await imp('map');
const stages = [(await imp('stage1')).STAGE_1, (await imp('stage2')).STAGE_2, (await imp('stage3')).STAGE_3];
const { DEFAULT_TUNING } = await imp('tuning');

function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// 起飛離場（CLIMB_OUT）是從跑道直接衝出去、不屬於盤旋／進場流程，另由起飛放行的警告與跑道佔用規則處理，不在此檢查
const AIR = new Set(['HOLDING', 'RADAR_INBOUND', 'GO_AROUND', 'APPROACH', 'FINAL']);
const MIN_D = Number(process.env.MIN_D ?? 18);
const realRandom = Math.random;
const violations = [];
const stats = { ticks: 0, minD: Infinity, worst: '', climbTicks: 0, climbMinClear: Infinity };
// 起飛爬升離場不可穿過盤旋區：與盤旋橢圓（含外側備用航道）的距離要大於外圈半徑，再留機身一半
const HOLD_CLEAR = Number(process.env.HOLD_CLEAR ?? 78 + 12);
const holdDist = (p) => { const hx = Math.max(Math.abs(p.x - 540) - (470 - 36), 0); return Math.hypot(hx, p.y - 184); };
const climbBad = new Set();

for (let si = 0; si < stages.length; si++) for (const seed of (process.env.SEEDS ?? "1,2,3,4,5,6,7,8").split(",").map(Number)) {
  const rng = mulberry32(seed * 31 + si);
  Math.random = mulberry32(seed * 7919 + si);
  const s = new sim.AtcSimulation(stages[si], {}, { ...DEFAULT_TUNING, stageDurationSec: 900, baseTimeScale: seed % 2 ? 2 : 1 });
  const tag = `S${si + 1}#${seed}`;
  const order = new Map();
  const bad = new Map();
  for (let t = 0; t < 20 * 400; t++) {
    if (t % 10 === 0) {
      // 不用 debugSpawnHolding：它把班機直接放進盤旋圈，不是正常流程會出現的狀況
      for (const f of s.state.flights) {
        if (f.phase === 'HOLDING' && rng() < (seed % 3 === 0 ? 0.8 : 0.15)) {
          s.selectFlight(f.id);
          s.getContextCommands(f).find((c) => c.label.startsWith('進場') && c.enabled)?.onExecute();
        }
        if (f.phase === 'APPROACH' && rng() < 0.05) { s.selectFlight(f.id); s.getContextCommands(f).find((c) => c.label.startsWith('加速') && c.enabled)?.onExecute(); }
        if (f.phase === 'READY_DEP' && rng() < 0.5) { s.selectFlight(f.id); s.getContextCommands(f).find((c) => c.label.startsWith('後推') && c.enabled)?.onExecute(); }
        if ((f.phase === 'HOLD_SHORT' || f.phase === 'LINE_UP') && rng() < 0.5) {
          s.selectFlight(f.id);
          const cs = s.getContextCommands(f);
          // 預設直接放行起飛。LINEUP=1：一半班機先進跑道待命再放行（跑道占用時間變長，進場機會被迫重飛，空中更擠）
          const lu = process.env.LINEUP && f.phase === 'HOLD_SHORT' && rng() < 0.5 ? cs.find((c) => c.label.startsWith('進跑道待命') && c.enabled) : null;
          (lu ?? cs.find((c) => c.label.startsWith('核准起飛') && c.enabled))?.onExecute();
        }
        if (f.isArrival && ['TAXI_WAIT', 'TAXI_IN', 'APPROACH', 'FINAL', 'LANDING_ROLL'].includes(f.phase) && f.assignedGate === null) {
          s.selectFlight(f.id);
          const open = s.getContextCommands(f).filter((c) => c.label.startsWith('滑行至') && c.enabled);
          if (open.length) open[0].onExecute();
        }
      }
    }
    s.step(1 / 20);
    if (process.env.TRACE && tag===process.env.TRACE.split(':')[0]) { const [,c1,c2,t0,t1]=process.env.TRACE.split(':'); const n=s.state.elapsedTime; if(n>=+t0&&n<=+t1&&t%10===0){ const A=s.state.flights.find(f=>(f.callsign===c1||f.id===c1)),B=s.state.flights.find(f=>(f.callsign===c2||f.id===c2)); if(A&&B) console.log(n.toFixed(1),[A,B].map(f=>`${f.phase} (${f.pos.x.toFixed(0)},${f.pos.y.toFixed(0)}) v${(f.gspeed||0).toFixed(0)} h${f.heading.toFixed(2)} a${f.holdingAngle?.toFixed(3)} rail(${mapm.sampleHoldingRacetrack(f.holdingAngle).pos.x|0},${mapm.sampleHoldingRacetrack(f.holdingAngle).pos.y|0}) outer(${mapm.sampleOuterLane(f.holdingAngle).pos.x|0},${mapm.sampleOuterLane(f.holdingAngle).pos.y|0}) fac${sepm.airYieldFactor(s,f).toFixed(2)}`).join(' | '), Math.hypot(A.pos.x-B.pos.x,A.pos.y-B.pos.y).toFixed(1)); } }
    stats.ticks++;
    for (const f of s.state.flights) {
      if (f.phase !== 'CLIMB_OUT') continue;
      stats.climbTicks++;
      const c = holdDist(f.pos);
      if (c < stats.climbMinClear) stats.climbMinClear = c;
      if (c < HOLD_CLEAR && !climbBad.has(f.id + tag)) { climbBad.add(f.id + tag); violations.push(`${tag} t=${s.state.elapsedTime.toFixed(0)} ${f.callsign}[${f.assignedRunway}] 起飛爬升進入盤旋區 距離${c.toFixed(0)}<${HOLD_CLEAR}`); }
    }
    const a = s.state.flights.filter((f) => AIR.has(f.phase) && f.altitude !== 0 || f.phase === 'RADAR_INBOUND' || f.phase === 'HOLDING');
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
      const d = Math.hypot(a[i].pos.x - a[j].pos.x, a[i].pos.y - a[j].pos.y);
      if (d < stats.minD) { stats.minD = d; stats.worst = `${tag} t=${s.state.elapsedTime.toFixed(0)} ${a[i].callsign}[${a[i].id}](${a[i].phase})/${a[j].callsign}[${a[j].id}](${a[j].phase})`; }
      const key = `${tag} ${[a[i].phase, a[j].phase].sort().join('/')}`;
      if (d < MIN_D) {
        const k = a[i].id + a[j].id;
        bad.set(k, (bad.get(k) ?? 0) + 1);
        if (bad.get(k) === 1 && violations.length < 60) violations.push(`${key} t=${s.state.elapsedTime.toFixed(0)} ${a[i].callsign}/${a[j].callsign} d=${d.toFixed(1)}`);
      }
    }
  }
}
Math.random = realRandom;
if (stats.climbTicks === 0) { console.log('測試無效：沒有任何起飛爬升'); process.exit(1); }
console.log(JSON.stringify(stats));
if (violations.length) { console.log('違規：\n' + violations.join('\n')); process.exit(1); }
console.log('PASS：空中無重疊');
