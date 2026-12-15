// 進跑道待命（Line up and wait）與跑道占用顯示測試。
// 驗收：跑道一次只放一架上跑道；進場機逼近或跑道有人時拒絕進跑道並說明；
// 待命中的班機占著跑道、進場機會被迫重飛；待命後能核准起飛、位置連續；
// 強風封鎖後已在跑道上的班機仍能放行；直接核准起飛（不待命）照舊可用。
// 用法：node scripts/line-up-test.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'lineup-'));
await build({
  entryPoints: {
    simulation: join(root, 'src/game/simulation.ts'),
    stage1: join(root, 'src/game/stage1.ts'),
    tuning: join(root, 'src/game/tuning.ts'),
    map: join(root, 'src/game/map.ts'),
    res: join(root, 'src/game/sim/airportResources.ts'),
    nextStep: join(root, 'src/game/nextStep.ts'),
  },
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const load = (n) => import(pathToFileURL(join(out, `${n}.js`)).href);
const { AtcSimulation } = await load('simulation');
const { STAGE_1 } = await load('stage1');
const { DEFAULT_TUNING } = await load('tuning');
const { GROUND_NODES } = await load('map');
const R = await load('res');
const { nextStepFor } = await load('nextStep');

const fails = [];
let checks = 0;
const ok = (c, m) => { checks++; if (!c) fails.push(m); };

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function make(seed = 1) {
  Math.random = mulberry32(seed * 31 + 7);
  // 不排任何到場：只看我們手動放進去的班機
  const stage = { ...STAGE_1, spawns: [], events: [] };
  const s = new AtcSimulation(stage, {}, { ...DEFAULT_TUNING, baseTimeScale: 1, stageDurationSec: 99999 }, seed);
  s.state.flights = [];
  const w = s.state.wind;
  w.directionDeg = w.targetDeg = 90; w.speedKt = w.targetKt = 8; // 090° 風：RWY 09 逆風
  s.step(0.001);
  return s;
}
const step = (s, sec) => { for (let i = 0; i < sec * 20; i++) s.step(0.05); };
const until = (s, pred, max = 60) => { for (let i = 0; i < max * 20; i++) { if (pred()) return true; s.step(0.05); } return pred(); };
const cmd = (s, f, prefix) => s.getContextCommands(f).find((c) => c.label.startsWith(prefix));
const press = (s, f, prefix) => { const c = cmd(s, f, prefix); if (c?.enabled) { s.selectFlight(f.id); c.onExecute(); return true; } return false; };
function spawnDep(s) {
  const before = new Set(s.state.flights.map((f) => f.id));
  s.debugSpawnTakeoffReady('B737');
  return s.state.flights.find((f) => !before.has(f.id));
}
/** 在 09 跑頭前放一架進場機（只用來看按鈕與重飛）。 */
function spawnFinal(s, distPx) {
  s.debugSpawnHolding('B737');
  const a = s.state.flights.find((f) => f.phase === 'HOLDING');
  a.phase = 'FINAL';
  a.assignedRunway = '09';
  const th = GROUND_NODES.RWY_09_TH.pos;
  a.pos = { x: th.x - distPx, y: th.y };
  return a;
}

// ───────── 1. 基本流程：等待線 → 進跑道待命 → 核准起飛 ─────────
{
  const s = make(1);
  const d = spawnDep(s);
  ok(d.phase === 'HOLD_SHORT', '起始應在等待線');
  const lu = cmd(s, d, '進跑道待命');
  ok(lu && lu.slot === 0 && lu.enabled, '等待線班機第 1 個按鈕應是「進跑道待命」且可按');
  ok(cmd(s, d, '核准起飛')?.slot === 2, '直接「核准起飛」仍保留（第 3 個按鈕）');
  ok(/跑道淨空/.test(nextStepFor(s, d).text) && /待命/.test(nextStepFor(s, d).text), '下一步提示應說跑道淨空、可叫它進跑道待命');
  ok(!R.runwayOccupancy(s, '') , '還在等待線時跑道不算占用');
  lu.onExecute();
  ok(d.phase === 'HOLD_SHORT', '復誦期間飛機不應先動（等機師復誦完）');
  ok(until(s, () => d.phase === 'LINE_UP', 15), '復誦完應進入 LINE_UP');
  const occ = R.runwayOccupancy(s, '');
  ok(occ && occ.use === 'lineup' && occ.flight.id === d.id, '待命中的班機應被算成占用跑道');
  ok(until(s, () => d.waypoints.length === 0, 30), '應能滑完圓弧對正跑道');
  step(s, 3);
  ok(d.phase === 'LINE_UP' && (d.gspeed ?? 0) < 0.5, '對正後應停住等放行');
  const geo = GROUND_NODES.RWY_C1.pos;
  ok(Math.hypot(d.pos.x - geo.x, d.pos.y - geo.y) > 20, '待命位置應已在跑道上（離交叉口一段距離）');
  ok(/待命|核准起飛/.test(nextStepFor(s, d).text), 'LINE_UP 下一步應提示核准起飛');
  const tkc = cmd(s, d, '核准起飛');
  ok(tkc && tkc.slot === 0 && tkc.enabled, 'LINE_UP 第 1 個按鈕應是可按的「核准起飛」');
  // 起飛位置連續（不瞬移）
  tkc.onExecute();
  let prev = { ...d.pos };
  let maxJump = 0;
  // 開始滾行的前幾秒還很慢：這段不應有任何位移跳變（滾行尾段速度本來就快，不看）
  for (let i = 0; i < 20 * 3; i++) {
    s.step(0.05);
    maxJump = Math.max(maxJump, Math.hypot(d.pos.x - prev.x, d.pos.y - prev.y));
    prev = { ...d.pos };
  }
  until(s, () => d.phase === 'CLIMB_OUT' || d.phase === 'COMPLETED', 40);
  ok(d.phase === 'CLIMB_OUT' || d.phase === 'COMPLETED', '核准後應完成起飛');
  ok(maxJump < 2.5, `待命後起飛起步位置應連續（單格最大位移 ${maxJump.toFixed(2)}px）`);
  ok(!R.runwayOccupancy(s, ''), '起飛後跑道應淨空');
}

// ───────── 2. 跑道一次只放一架 ─────────
{
  const s = make(2);
  const a = spawnDep(s);
  press(s, a, '進跑道待命');
  until(s, () => a.phase === 'LINE_UP' && a.waypoints.length === 0, 40);
  const b = spawnDep(s);
  ok(b && b.phase === 'HOLD_SHORT', '第二架應在等待線');
  const c = cmd(s, b, '進跑道待命');
  ok(c && !c.enabled && c.subLabel.includes(a.callsign), `第二架進跑道待命應灰掉並說明占用者，實際：${c?.subLabel}`);
  ok(!cmd(s, b, '核准起飛')?.enabled, '跑道有人時第二架也不能直接起飛');
  ok(/等跑道淨空/.test(nextStepFor(s, b).text) && nextStepFor(s, b).text.includes(a.callsign), `第二架的下一步應寫等跑道淨空與占用者，實際：${nextStepFor(s, b).text}`);
  // 強行呼叫也不應上跑道
  b.phase === 'HOLD_SHORT' && cmd(s, b, '進跑道待命').onExecute();
  step(s, 8);
  ok(b.phase === 'HOLD_SHORT', '被拒絕時第二架不應進跑道');
  // 第一架起飛後，第二架可上
  press(s, a, '核准起飛');
  ok(until(s, () => !R.runwayOccupancy(s, b.id), 60), '第一架離開後跑道應淨空');
  ok(cmd(s, b, '進跑道待命')?.enabled, '跑道淨空後第二架可進跑道待命');
}

// ───────── 3. 進場機逼近時拒絕進跑道 ─────────
{
  const s = make(3);
  const d = spawnDep(s);
  const a = spawnFinal(s, 120);
  const c = cmd(s, d, '進跑道待命');
  ok(c && !c.enabled && c.subLabel.includes(a.callsign), `進場機逼近時進跑道待命應灰掉並說明，實際：${c?.subLabel}`);
  ok(!!R.landingConflictSoon(s, d.id), 'landingConflictSoon 應找到逼近的進場機');
  ok(nextStepFor(s, d).kind === 'wait' && nextStepFor(s, d).text.includes(a.callsign), '下一步應寫等進場機落地');
  const before = d.phase;
  cmd(s, d, '進跑道待命').onExecute();
  step(s, 6);
  ok(d.phase === before, '被拒絕時不應進跑道');
  // 進場機遠離後可以進
  a.pos = { x: GROUND_NODES.RWY_09_TH.pos.x - 2000, y: a.pos.y };
  ok(cmd(s, d, '進跑道待命')?.enabled, '進場機還很遠時應可進跑道待命');
}

// ───────── 4. 待命班機占著跑道：進場機被迫重飛（原因明確） ─────────
{
  const s = make(4);
  const d = spawnDep(s);
  press(s, d, '進跑道待命');
  until(s, () => d.phase === 'LINE_UP', 15);
  s.debugSpawnHolding('B737');
  const a = s.state.flights.find((f) => f.phase === 'HOLDING');
  a.assignedRunway = '09';
  s.selectFlight(a.id);
  press(s, a, '進場 RWY 09');
  const went = until(s, () => a.phase === 'GO_AROUND' || a.phase === 'LANDING_ROLL', 150);
  ok(went && a.phase === 'GO_AROUND', `待命班機占著跑道時進場機應重飛，實際 ${a.phase}`);
  const reasons = s.state.report.forcedGoAroundReasons;
  ok((reasons['跑道上有班機待命'] ?? 0) >= 1, `重飛原因應記為「跑道上有班機待命」，實際 ${JSON.stringify(reasons)}`);
  ok(d.phase === 'LINE_UP', '被害重飛不應讓待命班機自己離開跑道');
}

// ───────── 5. 待命中風轉強順風：已在跑道上仍能放行；還在等待線的則被封鎖 ─────────
{
  const s = make(5);
  const d = spawnDep(s);
  press(s, d, '進跑道待命');
  until(s, () => d.phase === 'LINE_UP' && d.waypoints.length === 0, 40);
  const e = spawnDep(s);
  const w = s.state.wind;
  w.directionDeg = w.targetDeg = 270; w.speedKt = w.targetKt = 20; // 對 RWY 09 是 20 節順風
  s.step(0.001);
  ok(s.state.wind.lockedRunway === '09', '20 節順風應封鎖 RWY 09');
  ok(cmd(s, d, '核准起飛')?.enabled, '已在跑道上待命的班機，封鎖後仍應可放行（不然會永遠占著跑道）');
  ok(!cmd(s, e, '進跑道待命')?.enabled, '還在等待線的班機被封鎖的跑道不能進');
  press(s, d, '核准起飛');
  ok(until(s, () => d.phase === 'CLIMB_OUT' || d.phase === 'COMPLETED' || !!d.abortRoll || d.phase === 'TAXI_OUT', 60), '封鎖後待命班機仍能開始起飛');
}

// ───────── 6. 直接核准起飛（不待命）照舊可用 ─────────
{
  const s = make(6);
  const d = spawnDep(s);
  ok(press(s, d, '核准起飛'), '等待線班機應能直接核准起飛');
  ok(until(s, () => d.phase === 'CLIMB_OUT' || d.phase === 'COMPLETED', 60), '直接起飛應完成');
}

// ───────── 7. 待命太久累積壓力、等放行時不會自己起飛 ─────────
{
  const s = make(7);
  const d = spawnDep(s);
  press(s, d, '進跑道待命');
  until(s, () => d.phase === 'LINE_UP', 15);
  const stress0 = s.state.stress;
  step(s, DEFAULT_TUNING.groundPatienceSec + 30);
  ok(d.phase === 'LINE_UP', '沒下令就不會自己起飛');
  ok(s.state.stress > stress0, '在跑道上待命太久應累積壓力');
}

console.log(`${checks} 項檢查`);
if (fails.length) { for (const f of fails) console.log(`✗ ${f}`); console.log(`FAIL：${fails.length}/${checks} 項失敗`); process.exit(1); }
console.log('PASS：進跑道待命與跑道占用全部通過');
