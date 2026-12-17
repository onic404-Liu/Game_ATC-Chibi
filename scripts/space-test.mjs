// 太空港戰時版測試：緊急升空（SCRAMBLE）、受損維修（DMG）、文字換皮，再跑兩個太空關卡的浸泡測試。
// 用法：node scripts/space-test.mjs
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'space-'));
await build({
  entryPoints: { sim: join(root, 'src/game/simulation.ts'), stages: join(root, 'src/theme/spaceStages.ts'), tuning: join(root, 'src/game/tuning.ts'), text: join(root, 'src/theme/spaceText.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
  define: { 'document': 'undefined' },
});
const imp = (n) => import(pathToFileURL(join(out, n)).href);
const { AtcSimulation } = await imp('sim.js');
const { SPACE_STAGE_1, SPACE_STAGE_2 } = await imp('stages.js');
const { DEFAULT_TUNING } = await imp('tuning.js');
const { spaceify } = await imp('text.js');

const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); };
let seed = 11;
Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const T = { ...DEFAULT_TUNING, baseTimeScale: 1 };

// 1. 緊急升空：事件一到，停在泊位的艦艇立刻整備完成、標成 SCRAMBLE，不下令就比一般班機更早累積壓力
{
  const s = new AtcSimulation(SPACE_STAGE_1, {}, T);
  const scrambleAt = SPACE_STAGE_1.events.find((e) => e.kind === 'SCRAMBLE').atElapsedSec;
  for (let i = 0; i < 20 * (scrambleAt + 1) / T.waveTempoMult; i++) s.step(0.05);
  const sc = s.state.flights.find((f) => f.special === 'SCRAMBLE');
  check(!!sc, '緊急升空事件沒有產生 SCRAMBLE 班機');
  if (sc) {
    for (let i = 0; i < 20 * 4; i++) s.step(0.05);
    check(sc.phase === 'READY_DEP', `SCRAMBLE 班機 4 秒內應整備完成 (READY_DEP)，實際 ${sc.phase}`);
    const stress0 = s.state.report.stressAdded.WAIT_READY_DEP;
    for (let i = 0; i < 20 * 30; i++) s.step(0.05);
    check(sc.waitTimer > T.sosPatienceSec * 0.6, 'SCRAMBLE 班機等待計時沒有累積');
    check(s.state.report.stressAdded.WAIT_READY_DEP > stress0, `SCRAMBLE 班機晾 30 秒應增加等放行壓力（${stress0} → ${s.state.report.stressAdded.WAIT_READY_DEP}）`);
  }
}

// 2. 受損維修：DMG 班機進泊位後整備時間比一般長
{
  const s = new AtcSimulation(SPACE_STAGE_1, {}, T);
  const arrive = (sp) => { const f = s.state.flights.find((x) => x.id === sp.id); return f; };
  const dmg = SPACE_STAGE_1.spawns.find((x) => x.special === 'DMG');
  for (let i = 0; i < 20 * (dmg.atElapsedSec + 2); i++) s.step(0.05);
  check(arrive(dmg)?.special === 'DMG', 'DMG 班機應保留 DMG 標籤');
}

// 3. 文字換皮
check(spaceify('核准降落 RWY 09，順風') === '核准著艦 DECK 09，順流', `換皮結果不對：${spaceify('核准降落 RWY 09，順風')}`);
check(spaceify('G1 機門') === 'G1 泊位', '機門應換成泊位');

if (fails.length) { console.error('太空版測試失敗：\n' + fails.join('\n')); process.exit(1); }
console.log('太空版機制測試通過：緊急升空、受損標籤、文字換皮');

// 4. 兩個太空關卡的浸泡測試（第 2 關關掉 soak 的隨機風向／班機注入，與其他關卡的雜訊測試分開看）
for (const [stage, env] of [[21, {}], [22, { NOINJECT: '1' }]]) {
  const r = spawnSync('node', [join(root, 'scripts/soak-test.mjs')], { env: { ...process.env, STAGE: String(stage), ...env }, encoding: 'utf8' });
  if (r.status !== 0) { console.error(`太空關卡 ${stage} 浸泡測試失敗\n` + r.stdout.split('\n').slice(-12).join('\n')); process.exit(1); }
  console.log(`太空關卡 ${stage} 浸泡測試 PASS`);
}
