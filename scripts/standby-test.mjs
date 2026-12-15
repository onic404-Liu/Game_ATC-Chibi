// 待機指令測試：地面滑行班機被叫停後原地不動、解除後繼續、超時自動繼續，且不影響其他班機的死鎖處理。
// 用法：node scripts/standby-test.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'standby-'));
await build({
  entryPoints: { sim: join(root, 'src/game/simulation.ts'), stage1: join(root, 'src/game/stage1.ts'), tuning: join(root, 'src/game/tuning.ts'), taxi: join(root, 'src/game/sim/taxi.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const imp = (n) => import(pathToFileURL(join(out, n)).href);
const { AtcSimulation } = await imp('sim.js');
const { STAGE_1 } = await imp('stage1.js');
const { DEFAULT_TUNING } = await imp('tuning.js');
const { STANDBY_MAX_SEC } = await imp('taxi.js');

const fails = [];
let seed = 11;
Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const s = new AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, baseTimeScale: 1 });
const tick = (sec) => { for (let i = 0; i < sec * 20; i++) s.step(0.05); };
const standbyCmd = (f) => s.getContextCommands(f).find((c) => c.slot === 4);

// 1. 等到有班機在滑行（離場或進場）
let f = null;
for (let i = 0; i < 20 * 600 && !f; i++) {
  s.step(0.05);
  for (const o of s.state.flights) {
    if (!o.isArrival || o.phase !== 'TAXI_IN') {
      if (o.phase === 'READY_DEP') { const b = s.getContextCommands(o).find((c) => c.enabled && /後推/.test(c.label)); b?.onExecute(); }
    }
    if (o.phase === 'TAXI_OUT' && o.taxiPath.length > 3 && o.gspeed > 10) f = o;
    if (o.phase === 'HOLDING' && !o.pendingRunway) s.getContextCommands(o).find((c) => c.enabled && /進場/.test(c.label))?.onExecute();
    if (o.phase === 'TAXI_WAIT') s.getContextCommands(o).find((c) => c.enabled && c.label.startsWith('滑行至'))?.onExecute();
  }
}
if (!f) { console.error('找不到滑行中的班機（測試無效）'); process.exit(1); }

const cmd = standbyCmd(f);
if (!cmd || !cmd.enabled) fails.push('滑行中的班機沒有可按的待機按鈕');
cmd?.onExecute();
// 復誦期間按鈕鎖住
if (standbyCmd(f)?.enabled) fails.push('待機復誦期間按鈕沒有鎖住');
tick(12);
if (!f.standby) fails.push('待機沒有生效');
const p0 = { ...f.pos };
tick(5);
if (Math.hypot(f.pos.x - p0.x, f.pos.y - p0.y) > 0.5) fails.push('待機中班機仍在移動');
if ((f.gspeed ?? 0) > 0.5) fails.push('待機中速度不為零');
if (f.isHoldingGround) fails.push('待機班機被算成被擋住（會進死鎖處理）');
if (standbyCmd(f)?.label !== '繼續滑行') fails.push('待機中按鈕應變成「繼續滑行」');

// 2. 解除待機後繼續前進
standbyCmd(f)?.onExecute();
tick(12);
if (f.standby) fails.push('解除待機沒有生效');
const p1 = { ...f.pos };
tick(4);
if (process.env.DBG) console.log(f.phase, f.standby, f.gspeed, f.isHoldingGround, f.groundBlockerId, f.taxiPath.join(), s.state.pendingCommands.length);
if (f.phase === 'TAXI_OUT' && !f.isHoldingGround && Math.hypot(f.pos.x - p1.x, f.pos.y - p1.y) < 2) fails.push('解除待機後班機沒有繼續滑行');

// 3. 超時自動繼續
s.state.flights.forEach((o) => { o.standby = false; });
const g = s.state.flights.find((o) => (o.phase === 'TAXI_OUT' || o.phase === 'TAXI_IN') && o !== f) ?? (f.phase === 'TAXI_OUT' ? f : null);
if (g) {
  g.standby = true; g.standbySec = 0;
  tick(STANDBY_MAX_SEC + 3);
  if (g.standby && (g.phase === 'TAXI_OUT' || g.phase === 'TAXI_IN')) fails.push(`待機超過 ${STANDBY_MAX_SEC} 秒沒有自動繼續`);
} else console.log('（略過自動繼續測試：沒有第二架滑行中的班機）');

if (fails.length) { console.error(fails.join('\n')); process.exit(1); }
console.log('standby-test: PASS');
