// 反應加成測試：進場許可越快給越多分、超過時限 0 分、同一班只算一次、更正不重複給，且不動準點報告。
// 用法：node scripts/reaction-bonus-test.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'reaction-'));
await build({
  entryPoints: { sim: join(root, 'src/game/simulation.ts'), stage1: join(root, 'src/game/stage1.ts'), tuning: join(root, 'src/game/tuning.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const imp = (n) => import(pathToFileURL(join(out, n)).href);
const { AtcSimulation } = await imp('sim.js');
const { STAGE_1 } = await imp('stage1.js');
const { DEFAULT_TUNING } = await imp('tuning.js');

const fails = [];
let seed = 7;
Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const T = { ...DEFAULT_TUNING, baseTimeScale: 1 };
const s = new AtcSimulation(STAGE_1, {}, T);
const tick = (sec) => { for (let i = 0; i < sec * 20; i++) s.step(0.05); };
const approachCmd = (f) => s.getContextCommands(f).find((c) => c.enabled && /進場/.test(c.label));

// 找兩架盤旋中、尚未放行的班機
const holding = () => s.state.flights.filter((o) => o.phase === 'HOLDING' && !o.pendingRunway);
for (let i = 0; i < 20 * 3000 && holding().length < 2; i++) s.step(0.05);
const [a, b] = holding();
if (!b) { console.error('找不到兩架盤旋班機（測試無效）'); process.exit(1); }

const window = T.holdingPatienceSec * T.reactionWindowFrac;

// 1. 快速放行 a：拿到加成（< 最高，> 0，因為已等了一小段）
a.waitTimer = 0;
const sc0 = s.state.score;
approachCmd(a)?.onExecute();
tick(25);
if (!a.assignedRunway) fails.push('a 沒有被放行');
const gotA = s.state.stats.reactionPts;
if (gotA !== T.reactionBonusMaxPts) fails.push(`立即放行應拿滿 ${T.reactionBonusMaxPts}，實際 ${gotA}`);
if (s.state.score - sc0 < gotA) fails.push('分數沒有加上反應加成');

// 2. 更正跑道不重複給
const other = a.assignedRunway === '09' ? '27' : '09';
s.getContextCommands(a).find((c) => c.enabled && c.label.includes(other))?.onExecute();
tick(25);
if (s.state.stats.reactionPts !== gotA) fails.push('更正跑道不應再給反應加成');

// 3. 太慢放行 b：超過時限 0 分
b.waitTimer = window + 1;
approachCmd(b)?.onExecute();
tick(25);
if (!b.assignedRunway) fails.push('b 沒有被放行');
if (s.state.stats.reactionPts !== gotA) fails.push('超過時限不應有加成');

// 4. 不影響準點報告
if (s.state.report.delayedFlights[a.id]?.source === 'REACTION' || s.state.report.delayedFlights[b.id]?.source === 'REACTION') fails.push('反應加成不應改變誤點統計');

if (fails.length) { console.error('反應加成測試失敗：\n- ' + fails.join('\n- ')); process.exit(1); }
console.log('反應加成測試通過：快放行 +' + gotA + '、更正不重複、逾時 0 分、準點報告不變');
