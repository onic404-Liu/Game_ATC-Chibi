// 無頭「盤旋離場點與預約放行」測試。
// 用法：node scripts/hold-exit-test.mjs     （任何失敗以 exit 1 結束）
// 證明：(1) 下指令後飛機繼續盤旋、只在經過離場點才離場；(2) 離場與重飛併回盤旋時軌跡無瞬移、無 U 轉；
//       (3) 預約可被覆蓋；預約中耐心計時暫停；(4) 進場途中改跑道必須走重飛→回盤旋→再放行。
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'hold-exit-'));
await build({
  entryPoints: ['simulation', 'stage1', 'tuning', 'map'].map((n) => join(root, `src/game/${n}.ts`)),
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const { AtcSimulation } = await import(pathToFileURL(join(out, 'simulation.js')).href);
const { STAGE_1 } = await import(pathToFileURL(join(out, 'stage1.js')).href);
const { DEFAULT_TUNING } = await import(pathToFileURL(join(out, 'tuning.js')).href);
const map = await import(pathToFileURL(join(out, 'map.js')).href);

const fails = [];
const check = (cond, msg) => { if (!cond) { fails.push(msg); console.log('FAIL', msg); } };
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const DT = 1 / 20;

function mk(over = {}) {
  const s = new AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, stageDurationSec: 9999, baseTimeScale: 1, ...over });
  s.state.flights = s.state.flights.filter((f) => false); // 清空初始班機
  return s;
}
// 指令要等機師復誦完才生效：下完指令後推進到所有復誦結束
let onTick = null;
const settle = (s) => { for (let i = 0; i < 20 * 30 && s.state.pendingCommands.length > 0; i++) { s.step(DT); onTick?.(); } };
const cmd = (s, f, label) => { s.selectFlight(f.id); const c = s.getContextCommands(f).find((x) => x.label === label); if (!c || !c.enabled) throw new Error(`no cmd ${label}`); c.onExecute(); settle(s); };
const EXIT = map.HOLD_EXITS['27'].pos; // 測試 1 用 27；測試 2 用 09 的離場點
const EXIT09 = map.HOLD_EXITS['09'].pos;

// 追蹤器：每格檢查位移（瞬移）與機頭變化
function tracker(s, f) {
  let prev = { pos: { ...f.pos }, phase: f.phase, heading: f.heading };
  const log = { maxJump: 0, switches: [] };
  return () => {
    const jump = Math.hypot(f.pos.x - prev.pos.x, f.pos.y - prev.pos.y);
    log.maxJump = Math.max(log.maxJump, jump);
    if (f.phase !== prev.phase) log.switches.push({ from: prev.phase, to: f.phase, jump, headingTurn: Math.abs(angDiff(prev.heading, f.heading)), pos: { ...f.pos }, t: s.state.elapsedTime });
    prev = { pos: { ...f.pos }, phase: f.phase, heading: f.heading };
    return log;
  };
}

// ── 測試 1：預約→繼續盤旋→離場點離場 ──
{
  const s = mk();
  s.debugSpawnHolding('B737');
  const f = s.state.flights[0];
  const tr = tracker(s, f);
  onTick = tr;
  // 把飛機放在離場點前不遠，確保結果可預期
  for (let i = 0; i < 30; i++) { s.step(DT); tr(); }
  const wait0 = f.waitTimer;
  cmd(s, f, '進場 RWY 27');
  check(f.phase === 'HOLDING' && f.pendingRunway === '27', '下指令後應仍在盤旋並記錄預約');
  check(f.waypoints.length === 0, '預約期間不應已有進場航點');
  check(f.exitEtaSec !== null && f.exitEtaSec > 0, '預約應有離場倒數');
  let sawWaitFrozen = true; let lastWait = f.waitTimer;
  let switched = null; let ticks = 0;
  while (ticks++ < 20 * 120 && f.phase === 'HOLDING') {
    s.step(DT); tr();
    if (f.phase === 'HOLDING' && f.waitTimer > lastWait + 1e-9) sawWaitFrozen = false;
    lastWait = f.waitTimer;
  }
  const log = tr();
  const sw = log.switches.find((x) => x.from === 'HOLDING' && x.to === 'APPROACH');
  check(!!sw, '預約後應離場進入 APPROACH');
  if (sw) {
    check(Math.hypot(sw.pos.x - EXIT.x, sw.pos.y - EXIT.y) < 1e-6 || Math.hypot(sw.pos.x - EXIT.x, sw.pos.y - EXIT.y) < 3, `離場位置應在離場點 (${sw.pos.x.toFixed(1)},${sw.pos.y.toFixed(1)})`);
    check(sw.jump < 3, `離場瞬間位移 ${sw.jump.toFixed(2)}px 應 <3`);
    const firstWp = f.waypoints[0];
    const want = Math.atan2(firstWp.y - EXIT.y, firstWp.x - EXIT.x);
    check(Math.abs(angDiff(f.heading, want)) < (100 * Math.PI) / 180, `離場後第一段轉向應 <100°（實際 ${(Math.abs(angDiff(f.heading, want)) * 57.3).toFixed(0)}°）`);
  }
  check(sawWaitFrozen, '預約期間盤旋耐心計時應暫停');
  check(f.assignedRunway === '27', '離場後應降 RWY 27');
  check(log.maxJump < 15, `全程最大單格位移 ${log.maxJump.toFixed(1)}px 應 <15`);
  void wait0;
}

// ── 測試 2：預約覆蓋（換跑道）──
{
  const s = mk();
  s.debugSpawnHolding('B737');
  const f = s.state.flights[0];
  for (let i = 0; i < 10; i++) s.step(DT);
  cmd(s, f, '進場 RWY 27');
  for (let i = 0; i < 20; i++) s.step(DT);
  cmd(s, f, '進場 RWY 09');
  check(f.pendingRunway === '09' && f.phase === 'HOLDING', '再下指令應覆蓋預約為 09');
  let n = 0; while (n++ < 20 * 120 && f.phase === 'HOLDING') s.step(DT);
  check(f.phase === 'APPROACH' && f.assignedRunway === '09', '覆蓋後應降 09');
  const first = f.waypoints[0];
  const ahead = f.waypoints[Math.min(40, f.waypoints.length - 1)];
  check(ahead.x < EXIT09.x && ahead.y > EXIT09.y, '09 航線應從離場點往西南出去');
}

// ── 測試 3：進場中改跑道 → 重飛 → 回盤旋（無瞬移）→ 再放行 ──
{
  const s = mk();
  s.debugSpawnHolding('B737');
  const f = s.state.flights[0];
  const tr = tracker(s, f);
  onTick = tr;
  cmd(s, f, '進場 RWY 09');
  let n = 0; while (n++ < 20 * 120 && f.phase !== 'APPROACH') { s.step(DT); tr(); }
  for (let i = 0; i < 20 * 10; i++) { s.step(DT); tr(); }
  check(f.phase === 'APPROACH', '應在進場中');
  const before = f.assignedRunway;
  cmd(s, f, '改降 RWY 27');
  check(f.phase === 'GO_AROUND', `進場中改跑道應先重飛（目前 ${f.phase}）`);
  check(f.assignedRunway === before, '重飛期間不得直接換跑道');
  n = 0; while (n++ < 20 * 120 && f.phase !== 'HOLDING') { s.step(DT); tr(); }
  check(f.phase === 'HOLDING', '重飛後應回到盤旋');
  const log = tr();
  const back = log.switches.find((x) => x.from === 'GO_AROUND' && x.to === 'HOLDING');
  check(!!back && back.jump < 3, `併回盤旋瞬間位移 ${back ? back.jump.toFixed(2) : '?'}px 應 <3`);
  check(log.maxJump < 15, `改跑道全程最大單格位移 ${log.maxJump.toFixed(1)}px`);
  cmd(s, f, '進場 RWY 27');
  n = 0; while (n++ < 20 * 120 && f.phase === 'HOLDING') { s.step(DT); tr(); }
  check(f.phase === 'APPROACH' && f.assignedRunway === '27', '回盤旋後可再放行到 27');
}

// ── 測試 4：前機太近時，多繞一圈不超車 ──
{
  const s = mk();
  s.debugSpawnHolding('B737'); s.debugSpawnHolding('B737');
  const [a, b] = s.state.flights;
  cmd(s, a, '進場 RWY 27'); cmd(s, b, '進場 RWY 27');
  let n = 0; const order = [];
  while (n++ < 20 * 200 && order.length < 2) {
    s.step(DT);
    for (const f of [a, b]) if (f.phase === 'APPROACH' && !order.includes(f.id)) order.push(f.id);
  }
  check(order.length === 2, '兩架都應離場進場');
  // 同跑道進場的剩餘航線間距永遠 ≥ approachGapPx（由 no-overtake-test 另行大量驗證）
}

// ── 測試 5：SOS 預約後加速盤旋 ──
// 盤旋角度參數的速度與位置有關，所以和「同位置、沒下指令」的對照組比：預約後要快 1.2 倍以上。
{
  const rate = (reserve) => {
    const s = mk();
    s.debugSpawnHolding('B737', 'SOS');
    const f = s.state.flights[0];
    let ticks = 0;
    if (reserve) {
      s.selectFlight(f.id);
      s.getContextCommands(f).find((x) => x.label === '進場 RWY 27').onExecute();
      while (s.state.pendingCommands.length > 0) { s.step(DT); ticks++; }
    }
    return { s, f, ticks };
  };
  const a = rate(true);
  const b = rate(false);
  for (let i = 0; i < a.ticks; i++) b.s.step(DT);
  const run = ({ s, f }) => {
    let moved = 0, held = 0;
    for (let i = 0; i < 20; i++) {
      const a0 = f.holdingAngle; s.step(DT);
      if (f.phase !== 'HOLDING') break;
      moved += (((f.holdingAngle - a0) % 1) + 1) % 1; held++;
    }
    return held ? (moved / held) * 20 : 0;
  };
  const sos = run(a), normal = run(b);
  check(sos > normal * 1.2, `SOS 預約後盤旋應加速（1 秒走 ${sos.toFixed(4)} 圈 vs 對照 ${normal.toFixed(4)}）`);
}

console.log(fails.length ? `FAIL ${fails.length} 項` : 'PASS：離場點／預約／重飛併入皆符合預期');
process.exit(fails.length ? 1 : 0);
