// 無頭「玩家指定停機門」測試：
//  A. 不會自動派門：落地後沒有指定的班機停在等待點（TAXI_WAIT）、位置不動、機門欄位為空。
//  B. 多架同時等待：排隊間距足夠、不超車；指定後全部抵達機門，沒有死鎖。
//  C. 隨機策略長跑：每架落地班機在隨機延遲後被指定，所有班機最後都抵達機門（TURNAROUND），地面卡住不超過上限。
// 用法：node scripts/gate-assign-test.mjs     （任何違規會列出並以 exit 1 結束）
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'gate-assign-'));
await build({
  entryPoints: [join(root, 'src/game/simulation.ts'), join(root, 'src/game/stage1.ts'), join(root, 'src/game/tuning.ts'), join(root, 'src/game/map.ts')],
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const sim = await import(pathToFileURL(join(out, 'simulation.js')).href);
const { STAGE_1 } = await import(pathToFileURL(join(out, 'stage1.js')).href);
const { DEFAULT_TUNING } = await import(pathToFileURL(join(out, 'tuning.js')).href);
const { GROUND_NODES } = await import(pathToFileURL(join(out, 'map.js')).href);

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
const violations = [];
const fail = (m) => violations.length < 100 && !violations.includes(m) && violations.push(m);
const newSim = (seed, extra = {}) => {
  Math.random = mulberry32(seed * 7919 + 13);
  return new sim.AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, stageDurationSec: 900, baseTimeScale: 1, ...extra });
};
const cmd = (s, f, prefix) => { s.selectFlight(f.id); return s.getContextCommands(f).find((c) => c.label.startsWith(prefix)); };
const clearLand = (s, f) => { const c = cmd(s, f, '進場'); if (c?.enabled) { c.onExecute(); return true; } return false; };
const gateCmds = (s, f) => { s.selectFlight(f.id); return s.getContextCommands(f).filter((c) => c.label.startsWith('滑行至')); };
const tick = (s, n) => { for (let i = 0; i < n; i++) s.step(1 / 20); };
const stats = { waitSeen: 0, assigned: 0, arrived: 0, maxStuck: 0 };

// ───── A + B：三架依序放行降落同一條跑道，都不指定機門 ─────
{
  const s = newSim(1);
  s.state.flights = []; // 清掉開場機，讓 4 個機門都空著
  for (const g of Object.values(s.state.gates)) { g.occupiedBy = null; g.reservedBy = null; }
  for (let i = 0; i < 3; i++) s.debugSpawnHolding('B737', 'NONE');
  const flights = () => s.state.flights.filter((f) => f.isArrival);
  const landed = new Set();
  let waitPos = new Map();
  for (let t = 0; t < 20 * 70; t++) {
    if (t % 40 === 0) for (const f of flights()) if (f.phase === 'HOLDING') clearLand(s, f);
    s.step(1 / 20);
    for (const f of flights()) {
      if (f.phase === 'LANDING_ROLL') landed.add(f.id);
      if (f.assignedGate !== null && landed.has(f.id) && f.phase !== 'TURNAROUND') fail(`A 自動派門：${f.callsign} 在 ${f.phase} 時已有機門 ${f.assignedGate}`);
      if (f.phase === 'TAXI_WAIT') {
        stats.waitSeen++;
        const prev = waitPos.get(f.id);
        if (prev && Math.hypot(prev.x - f.pos.x, prev.y - f.pos.y) > 0.01) fail(`A ${f.callsign} 等待指示時位置在動`);
        waitPos.set(f.id, { ...f.pos });
        if (!/^WAIT_/.test(f.currentTaxiNode ?? '')) fail(`A ${f.callsign} 停在 ${f.currentTaxiNode} 而不是等待點`);
      }
    }
    // 排隊間距
    const q = flights().filter((f) => f.phase === 'TAXI_WAIT' || (f.phase === 'TAXI_IN' && f.assignedGate === null));
    for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) {
      const d = Math.hypot(q[i].pos.x - q[j].pos.x, q[i].pos.y - q[j].pos.y);
      if (d < 20) fail(`B 等待排隊重疊 ${q[i].callsign}/${q[j].callsign} d=${d.toFixed(1)}`);
    }
  }
  const waiting = flights().filter((f) => f.phase === 'TAXI_WAIT');
  const queued = flights().filter((f) => f.phase === 'LANDING_ROLL' || (f.phase === 'TAXI_IN' && f.assignedGate === null));
  if (waiting.length !== 1) fail(`B 預期恰好 1 架停在等待點，實際 ${waiting.length}`);
  if (queued.length < 1) fail('B 預期第二架留在跑道末端排隊，實際沒有');
  // 逐架指定機門：排隊的在前機離開後才會滑出，全部都要抵達機門
  const everyone = [...waiting, ...queued];
  for (let round = 0; round < 4; round++) {
    for (const f of everyone) {
      if (f.assignedGate !== null) continue;
      const c = gateCmds(s, f).find((g) => g.enabled);
      if (!c) continue;
      c.onExecute(); stats.assigned++;
    }
    tick(s, 20 * 10);
  }
  tick(s, 20 * 40);
  // 無線電：每次指定都有 塔台「滑行至 Gx」→ 機師復誦 → 動作 三行，且共用同一個 exchangeId
  const gateCalls = s.state.radioLog.filter((m) => m.role === 'tower' && /滑行至 G\d/.test(m.text));
  if (gateCalls.length < everyone.length) fail(`B 無線電：指定 ${everyone.length} 次，只找到 ${gateCalls.length} 句塔台指令`);
  for (const m of gateCalls) {
    const roles = s.state.radioLog.filter((x) => x.exchangeId === m.exchangeId).map((x) => x.role).join(',');
    if (roles !== 'tower,pilot,event' && roles !== 'event,pilot,tower') fail(`B 無線電：${m.text} 的對話組成是 ${roles}`);
  }
  for (const f of everyone) {
    if (f.assignedGate === null) fail(`B ${f.callsign} 一直沒有可用機門（${f.phase}）`);
    else if (f.phase !== 'TURNAROUND' && f.phase !== 'READY_DEP') fail(`B 指定後 ${f.callsign} 未抵達機門，卡在 ${f.phase}`);
    else stats.arrived++;
  }
}

// ───── C：隨機策略長跑 ─────
for (const seed of [41, 42, 43, 44, 45, 46]) {
  const s = newSim(seed, seed % 2 ? { baseTimeScale: 2 } : {});
  const rng = mulberry32(seed);
  const assignAt = new Map(); // flightId -> 指定時間（落地後隨機延遲）
  const landedAt = new Map();
  const stuck = new Map();
  for (let t = 0; t < 20 * 400; t++) {
    s.step(1 / 20);
    const now = s.state.elapsedTime;
    if (t % 10 === 0) {
      if (rng() < 0.025) s.debugSpawnHolding('B737', 'NONE');
      for (const f of s.state.flights) {
        if (f.phase === 'HOLDING' && rng() < 0.4) clearLand(s, f);
        if (f.phase === 'READY_DEP' && rng() < 0.5) { const c = s.getContextCommands(f).find((e) => e.enabled && e.label.startsWith('後推')); if (c) { s.selectFlight(f.id); c.onExecute(); } }
        if ((f.phase === 'HOLD_SHORT' || f.phase === 'LINE_UP') && rng() < 0.5) { const cs = s.getContextCommands(f); const c = (f.phase === 'HOLD_SHORT' && rng() < 0.6 ? cs.find((e) => e.enabled && e.label.startsWith('進跑道待命')) : null) ?? cs.find((e) => e.enabled && e.label.startsWith('核准起飛')); if (c) { s.selectFlight(f.id); c.onExecute(); } }
        if (f.isArrival && (f.phase === 'TAXI_WAIT' || f.phase === 'TAXI_IN') && f.assignedGate === null) {
          if (!assignAt.has(f.id)) { assignAt.set(f.id, now + rng() * 25); stats.waitSeen++; }
          if (now >= assignAt.get(f.id)) { const c = gateCmds(s, f).filter((g) => g.enabled); if (c.length) { c[Math.floor(rng() * c.length)].onExecute(); stats.assigned++; } }
        }
        if (f.phase === 'LANDING_ROLL') landedAt.set(f.id, now);
      }
    }
    for (const f of s.state.flights) {
      if (f.phase === 'TURNAROUND' && landedAt.has(f.id)) { stats.arrived++; landedAt.delete(f.id); }
      const key = f.id;
      if (f.isArrival && f.phase === 'TAXI_IN' && f.isHoldingGround) {
        const v = (stuck.get(key) ?? 0) + 1 / 20;
        stuck.set(key, v);
        stats.maxStuck = Math.max(stats.maxStuck, v);
        if (v > 60) fail(`C#${seed} ${f.callsign} 滑入卡住超過 60 秒（t=${now.toFixed(0)}，節點 ${f.currentTaxiNode} → ${f.taxiPath[0]}）`);
      } else stuck.delete(key);
    }
  }
  // 結尾：已落地的班機不可停在中途沒機門又沒在等待
  for (const f of s.state.flights) {
    if (f.isArrival && f.phase === 'TAXI_WAIT' && f.waitTimer > 120) fail(`C#${seed} ${f.callsign} 等待指示超過 120 秒仍未被指定（測試策略應該在 25 秒內指定）`);
  }
}
Math.random = realRandom;
console.log(JSON.stringify(stats));
if (violations.length) {
  console.log('違規：\n' + violations.join('\n'));
  process.exit(1);
}
console.log('PASS：不自動派門、等待指示不死鎖、排隊正確、指定後全部抵達機門');
