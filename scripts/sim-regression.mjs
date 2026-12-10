// 無頭模擬回歸測試：以固定亂數種子驅動 AtcSimulation，輸出完整軌跡的 JSON 與 SHA-256。
// 用法：node scripts/sim-regression.mjs [輸出檔]   （重構前後各跑一次，比對輸出即可）
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = mkdtempSync(join(tmpdir(), 'sim-reg-'));
const bundle = join(outDir, 'bundle.mjs');
await build({
  entryPoints: [join(root, 'src/game/simulation.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: bundle,
  logLevel: 'error',
});
const sim = await import(pathToFileURL(bundle).href);
const { STAGE_1 } = await import(
  (await build({
    entryPoints: [join(root, 'src/game/stage1.ts'), join(root, 'src/game/tuning.ts')],
    bundle: true, format: 'esm', platform: 'node', outdir: join(outDir, 'aux'), logLevel: 'error',
  }), pathToFileURL(join(outDir, 'aux/stage1.js')).href)
).then((m) => m);
const tuningMod = await import(pathToFileURL(join(outDir, 'aux/tuning.js')).href);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const realRandom = Math.random;
const trace = [];

function runScenario(seed, policy, tuningOverride = {}) {
  const rng = mulberry32(seed);
  const world = mulberry32(seed * 7919 + 13);
  Math.random = world; // 模擬內部 Math.random 取得可重現序列
  const events = [];
  const s = new sim.AtcSimulation(
    STAGE_1,
    { onSound: (c) => events.push(['snd', c]), onRadioSpeak: (t) => events.push(['spk', t]) },
    { ...tuningMod.DEFAULT_TUNING, ...tuningOverride }
  );
  const snaps = [];
  const dt = 1 / 20;
  const maxTicks = 20 * 700;
  for (let tick = 0; tick < maxTicks; tick++) {
    if (tick % 10 === 0 && policy !== 'idle') act(s, rng, policy, events);
    s.step(dt);
    if (tick % 20 === 0) snaps.push(JSON.parse(JSON.stringify(s.state)));
    if (s.state.isGameOver || s.state.isVictory) {
      snaps.push(JSON.parse(JSON.stringify(s.state)));
      break;
    }
  }
  trace.push({ seed, policy, tuningOverride, events, snaps, final: JSON.parse(JSON.stringify(s.state)) });
}

function describeCmds(cmds) {
  return cmds.map((c) => [c.slot, c.label, c.subLabel, c.variant, c.enabled, c.badge ?? null]);
}

function act(s, rng, policy, events) {
  const r = rng();
  if (policy === 'chaos' && r < 0.02) s.togglePause();
  if (policy === 'chaos' && r > 0.02 && r < 0.04) s.cycleSimSpeed();
  if (policy === 'chaos' && r > 0.04 && r < 0.05) s.debugSpawnHolding(['B737', 'DH8B', 'B777'][Math.floor(rng() * 3)], ['NONE', 'VIP', 'SOS'][Math.floor(rng() * 3)]);
  if (policy === 'chaos' && r > 0.05 && r < 0.06) s.debugSpawnTakeoffReady('B777');
  if (policy === 'chaos' && r > 0.06 && r < 0.065) s.debugToggleThundercloud();
  if (policy === 'chaos' && r > 0.065 && r < 0.07) s.debugTriggerMessageTest();
  if (policy === 'chaos' && r > 0.07 && r < 0.075) s.setTuning({ ...s.tuning, taxiSpeed: s.tuning.taxiSpeed * 1.2, pushbackSec: 2, radarInboundSec: 3, stageDurationSec: s.tuning.stageDurationSec + 5 });
  if (s.state.isPaused && policy === 'chaos') { if (r > 0.9) s.togglePause(); return; }
  const live = s.state.flights.filter((f) => f.phase !== 'COMPLETED');
  if (live.length === 0) return;
  // 選一架飛機（偶爾故意不挑最需要處理的）
  const actionable = live.filter((f) => ['HOLDING', 'READY_DEP', 'HOLD_SHORT'].includes(f.phase));
  const pick = policy === 'smart' && actionable.length ? actionable[0] : live[Math.floor(rng() * live.length)];
  s.selectFlight(pick.id);
  if (rng() < 0.25) s.clickGatePill(['G1', 'G2', 'G3', 'G4'][Math.floor(rng() * 4)]);
  const f = s.getSelectedFlight();
  const cmds = s.getContextCommands(f);
  events.push(['cmds', f ? f.id : null, describeCmds(cmds)]);
  events.push(['cmds-none', describeCmds(s.getContextCommands(null))]);
  const enabled = cmds.filter((c) => c.enabled);
  if (enabled.length && rng() < 0.85) {
    const c = policy === 'smart' ? enabled.find((e) => e.variant === 'green') ?? enabled[0] : enabled[Math.floor(rng() * enabled.length)];
    c.onExecute();
  }
}

for (const seed of [1, 2, 3, 4, 5, 6]) runScenario(seed, 'smart');
for (const seed of [11, 12, 13, 14]) runScenario(seed, 'random');
for (const seed of [21, 22, 23, 24, 25, 26]) runScenario(seed, 'chaos');
runScenario(31, 'idle');
// noFail：跑完整關卡，涵蓋風向轉變、雷雨雲、全部班次
for (const seed of [41, 42, 43]) runScenario(seed, 'smart', { noFail: true, baseTimeScale: 1 });
for (const seed of [51, 52]) runScenario(seed, 'random', { noFail: true });
for (const seed of [61, 62, 63]) runScenario(seed, 'chaos', { noFail: true });
Math.random = realRandom;

const json = JSON.stringify(trace);
const hash = createHash('sha256').update(json).digest('hex');
const outFile = process.argv[2];
if (outFile) writeFileSync(outFile, json);
const summary = trace.map((t) => {
  const f = t.final;
  return `${t.policy}#${t.seed}: score=${f.score} stress=${f.stress.toFixed(2)} t=${f.elapsedTime.toFixed(1)} L=${f.stats.landings} T=${f.stats.takeoffs} GA=${f.stats.goArounds} radio=${t.events.length} over=${f.isGameOver} win=${f.isVictory}`;
});
console.log(summary.join('\n'));
console.log('SHA256', hash, `bytes=${json.length}`);
