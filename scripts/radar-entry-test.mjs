// 新班機飛入測試：從螢幕外直接併入盤旋跑道左端／右端，不穿過盤旋區中間（離場點一帶）、轉彎平滑、不瞬移。
// 用法：node scripts/radar-entry-test.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'radar-entry-'));
await build({
  entryPoints: ['map', 'simulation', 'stage1', 'stage2', 'stage3', 'tuning'].map((n) => join(root, `src/game/${n}.ts`)),
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const imp = (n) => import(pathToFileURL(join(out, `${n}.js`)).href);
const sim = await imp('simulation');
const mapm = await imp('map');
const stages = [(await imp('stage1')).STAGE_1, (await imp('stage2')).STAGE_2, (await imp('stage3')).STAGE_3];
const { DEFAULT_TUNING } = await imp('tuning');
function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const fails = [];
let flightsSeen = 0;
let crowdedN = 0;
let detour = 0;
const realRandom = Math.random;
for (let si = 0; si < stages.length; si++) for (const seed of [1, 2, 3, 4]) {
  Math.random = mulberry32(seed * 977 + si);
  const s = new sim.AtcSimulation(stages[si], {}, { ...DEFAULT_TUNING, stageDurationSec: 600 });
  const seen = new Map();
  for (let t = 0; t < 20 * 300; t++) {
    if (t % 10 === 0) for (const f of s.state.flights) {
      // 讓盤旋機陸續進場，空出盤旋跑道位置（與 air-overlap-test 相同的簡單玩家）
      if (f.phase === 'HOLDING' && mulberry32(t + seed)() < 0.3) { s.selectFlight(f.id); s.getContextCommands(f).find((c) => c.label.startsWith('進場') && c.enabled)?.onExecute(); }
    }
    s.step(1 / 20);
    for (const f of s.state.flights) {
      if (f.phase !== 'RADAR_INBOUND' && !seen.has(f.id)) continue;
      let r = seen.get(f.id);
      if (!r) { r = { crowded: s.state.flights.some((o) => o.id !== f.id && o.phase === 'HOLDING'), start: { ...f.pos }, prev: { ...f.pos }, maxJump: 0, maxX: f.pos.x, minX: f.pos.x, midCross: false, joined: null }; r.t0 = s.state.elapsedTime; seen.set(f.id, r); flightsSeen++; }
      if (r.joined) continue;
      r.maxJump = Math.max(r.maxJump, Math.hypot(f.pos.x - r.prev.x, f.pos.y - r.prev.y));
      r.prev = { ...f.pos };
      if (f.phase === 'RADAR_INBOUND' && f.pos.x > 300 && f.pos.x < 800 && f.pos.y > 150 && f.pos.y < 215) r.midCross = true;
      if (f.phase !== 'RADAR_INBOUND') { r.joined = { ...f.pos }; r.sec = s.state.elapsedTime - r.t0; }
    }
  }
  for (const [id, r] of seen) {
    const tag = `S${si + 1}#${seed} ${id}`;
    const left = r.start.x < 0;
    if (!r.joined) continue;
    if (process.env.V) console.log(tag, r.crowded ? 'crowded' : 'clear', `join x=${r.joined.x.toFixed(0)} ${r.sec.toFixed(0)}s`);
    const direct = left ? r.joined.x < 330 : r.joined.x > 760;
    if (r.crowded) {
      // 盤旋圈已有班機：航道端點沒空位時得先繞外圈等，只要求不瞬移，並限制這種例外的比例
      crowdedN++;
      if (!direct) detour++;
      if (r.maxJump > 6) fails.push(`${tag} 單格位移 ${r.maxJump.toFixed(1)}px（瞬移）`);
      continue;
    }
    if (r.midCross) fails.push(`${tag} 飛入途中穿過盤旋區中央`);
    if (r.maxJump > 6) fails.push(`${tag} 單格位移 ${r.maxJump.toFixed(1)}px（瞬移）`);
    const nearEnd = left ? r.joined.x < 330 : r.joined.x > 760;
    if (!nearEnd) fails.push(`${tag} 併入點 x=${r.joined.x.toFixed(0)}，不在${left ? '左' : '右'}端`);
  }
}
Math.random = realRandom;
if (detour > 0.15 * flightsSeen) fails.push(`有 ${detour}/${flightsSeen} 架沒能在左右端點直接併入（上限 15%）`);
console.log(`radar-entry-test：檢查 ${flightsSeen} 架新班機（${crowdedN} 架飛入時盤旋圈已有班機，其中 ${detour} 架繞外圈等空位）`);
if (fails.length) { console.log(fails.slice(0, 20).join('\n')); console.log(`FAIL ${fails.length}`); process.exit(1); }
console.log('PASS');
