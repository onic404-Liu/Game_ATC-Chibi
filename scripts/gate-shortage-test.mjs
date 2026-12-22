// 機門預檢測試：機門不夠時，核准進場按鈕要停用並說明原因；不放行就不會有「停機坪無空位」被迫重飛；
// 機門夠時照常放行；停著的班機快整備完時（落地前會空出機門）也可以先放行。
// 用法：node scripts/gate-shortage-test.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'gate-shortage-'));
await build({
  entryPoints: ['simulation', 'stage2', 'tuning'].map((n) => join(root, `src/game/${n}.ts`)),
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const imp = (n) => import(pathToFileURL(join(out, `${n}.js`)).href);
const { AtcSimulation } = await imp('simulation');
const { STAGE_2 } = await imp('stage2');
const { DEFAULT_TUNING } = await imp('tuning');

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('✗ ' + m); } };
const approachCmd = (s, f) => { s.selectFlight(f.id); return s.getContextCommands(f).find((c) => c.label.startsWith('進場 RWY')); };

// 第 2 關只有 G1、G2 兩個機門，開場各停一架整備中的班機
{
  const s = new AtcSimulation({ ...STAGE_2, spawns: [], events: [] }, {}, { ...DEFAULT_TUNING, baseTimeScale: 1, stageDurationSec: 900 }, 1);
  s.debugSpawnHolding('B737');
  const f = s.state.flights.find((x) => x.phase === 'HOLDING');
  // 停著的兩架整備剩很久：落地前不會空出機門
  for (const o of s.state.flights) if (o.phase === 'TURNAROUND') { o.phaseDuration = 500; o.phaseTimer = 0; }
  const c = approachCmd(s, f);
  ok(c && !c.enabled, '機門全滿時進場按鈕應停用');
  ok(c && /機門/.test(c.subLabel), `停用原因應說明機門，實際「${c?.subLabel}」`);
  c.onExecute();
  ok(f.pendingRunway === null && s.state.pendingCommands.every((p) => p.flightId !== f.id), '機門全滿時強行下令也不該放行');

  // 停著的班機整備剩 3 秒：到落地時機門會空出來，可以先放行
  for (const o of s.state.flights) if (o.phase === 'TURNAROUND') { o.phaseDuration = 500; o.phaseTimer = 497; }
  const c2 = approachCmd(s, f);
  ok(c2 && c2.enabled, `整備快完成時應可放行，實際「${c2?.subLabel}」`);
}

// 機門夠：第 2 關關閉的機門不算數，但把停著的班機移走、機門空出來就可以放行
{
  const s = new AtcSimulation({ ...STAGE_2, spawns: [], events: [] }, {}, { ...DEFAULT_TUNING, baseTimeScale: 1, stageDurationSec: 900 }, 1);
  s.debugSpawnHolding('B737');
  const f = s.state.flights.find((x) => x.phase === 'HOLDING');
  for (const g of Object.values(s.state.gates)) g.occupiedBy = null;
  s.state.flights = s.state.flights.filter((x) => x.phase !== 'TURNAROUND');
  const c = approachCmd(s, f);
  ok(c && c.enabled, '有空機門時應可放行');
  c.onExecute();
  for (let i = 0; i < 20 * 12; i++) s.step(0.05);
  ok(f.pendingRunway !== null || f.phase !== 'HOLDING', '空機門時下令後應放行');
}

if (fails) { console.log(`gate-shortage-test 失敗 ${fails} 項`); process.exit(1); }
console.log('PASS：機門不夠先警告並說明、快整備完可預先放行、機門夠時照常放行');
