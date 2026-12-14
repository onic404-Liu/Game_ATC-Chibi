// 無限時練習關測試：跑 20 分鐘遊戲時間不結算、不失敗、持續有班機到場；壓力拉滿也不結束。
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'sandbox-'));
await build({
  entryPoints: [join(root, 'src/game/simulation.ts'), join(root, 'src/game/stageSandbox.ts'), join(root, 'src/game/tuning.ts')],
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const { AtcSimulation } = await import(pathToFileURL(join(out, 'simulation.js')).href);
const { STAGE_SANDBOX } = await import(pathToFileURL(join(out, 'stageSandbox.js')).href);

const { DEFAULT_TUNING } = await import(pathToFileURL(join(out, 'tuning.js')).href);
// 固定 1 倍基準速度：預設 baseTimeScale 0.35 下 20 分鐘到場班數會太少
const sim = new AtcSimulation(STAGE_SANDBOX, {}, { ...DEFAULT_TUNING, baseTimeScale: 1 }, 7);
const seen = new Set();
const errs = [];
for (let t = 0; t < 20 * 60 * 20; t++) {
  sim.state.stress = 100; // 壓力滿了也不該結束
  sim.step(0.05);
  for (const f of sim.state.flights) seen.add(f.id);
  if (sim.state.isVictory) { errs.push('不該結算'); break; }
}
if (!Number.isFinite(sim.state.elapsedTime) || sim.state.stageTimeRemaining !== Infinity) errs.push('時間狀態異常');
if (seen.size < 20) errs.push(`20 分鐘只出現 ${seen.size} 班（預期 ≥20）`);
console.log(`sandbox: ${seen.size} 班到場，elapsed=${sim.state.elapsedTime.toFixed(0)}s`);
if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
console.log('sandbox-test OK');
