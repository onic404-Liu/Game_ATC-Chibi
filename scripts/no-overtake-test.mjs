// 無頭「禁止超車」測試：多種策略與壓力情境下，逐格檢查盤旋／進場／地面的間距與先後順序不變。
// 用法：node scripts/no-overtake-test.mjs     （任何違規會列出並以 exit 1 結束）
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'no-overtake-'));
await build({
  entryPoints: [
    join(root, 'src/game/simulation.ts'),
    join(root, 'src/game/stage1.ts'),
    join(root, 'src/game/tuning.ts'),
    join(root, 'src/game/sim/separation.ts'),
  ],
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const sim = await import(pathToFileURL(join(out, 'simulation.js')).href);
const { STAGE_1 } = await import(pathToFileURL(join(out, 'stage1.js')).href);
const { DEFAULT_TUNING } = await import(pathToFileURL(join(out, 'tuning.js')).href);
const sep = await import(pathToFileURL(join(out, 'sim/separation.js')).href);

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
const EPS = 0.75; // px 容許誤差（浮點與單格取整）
const violations = [];
const stats = { ticks: 0, holdPairs: 0, approachPairs: 0, groundPairs: 0, minHold: Infinity, minApproach: Infinity, minGround: Infinity, goAroundSep: 0, goArounds: 0, landings: 0, takeoffs: 0, takeoffAborts: 0, windAborts: 0 };

function holdSep(a, b) {
  const g = (((sep.holdArcAt(b.holdingAngle) - sep.holdArcAt(a.holdingAngle)) % sep.HOLD_LAP_PX) + sep.HOLD_LAP_PX) % sep.HOLD_LAP_PX;
  return Math.min(g, sep.HOLD_LAP_PX - g);
}
const rem = (f) => sep.routeRemaining(f.pos, f.waypoints);

function monitor(tag, s, memo) {
  const t = s.tuning;
  const fl = s.state.flights;
  const fail = (m) => violations.length < 400 && !violations.some((v) => v.endsWith(m)) && violations.push(`${tag} t=${s.state.elapsedTime.toFixed(1)} ${m}`);

  // 1. 盤旋：任兩架沿橢圓弧長間距恆 ≥ holdingGapPx
  const hold = fl.filter((f) => f.phase === 'HOLDING');
  for (let i = 0; i < hold.length; i++) for (let j = i + 1; j < hold.length; j++) {
    const d = holdSep(hold[i], hold[j]);
    stats.holdPairs++; stats.minHold = Math.min(stats.minHold, d);
    if (d < t.holdingGapPx - EPS) fail(`盤旋間距 ${hold[i].callsign}/${hold[j].callsign} = ${d.toFixed(1)}`);
  }

  // 2. 進場：同跑道、沿剩餘航線的間距恆 ≥ approachGapPx，且先後順序不變
  const app = fl.filter((f) => f.phase === 'APPROACH' || f.phase === 'FINAL');
  const seen = new Set();
  for (let i = 0; i < app.length; i++) for (let j = i + 1; j < app.length; j++) {
    const a = app[i], b = app[j];
    if (a.assignedRunway !== b.assignedRunway) continue;
    const key = `${a.id}|${b.id}|${a.assignedRunway}`;
    seen.add(key);
    const diff = rem(a) - rem(b);
    stats.approachPairs++; stats.minApproach = Math.min(stats.minApproach, Math.abs(diff));
    if (Math.abs(diff) < t.approachGapPx - EPS) fail(`進場間距 ${a.callsign}/${b.callsign} = ${Math.abs(diff).toFixed(1)}`);
    const prev = memo.approach.get(key);
    if (prev !== undefined && Math.sign(prev) !== Math.sign(diff)) fail(`進場超車 ${a.callsign}/${b.callsign}`);
    memo.approach.set(key, diff);
  }
  for (const k of [...memo.approach.keys()]) if (!seen.has(k)) memo.approach.delete(k);

  // 3. 地面：同向（下一個節點相同）的先後順序不變；任兩架不重疊（對向禮讓通過例外）
  const gnd = fl.filter((f) => ['TAXI_IN', 'TAXI_OUT', 'PUSHBACK', 'HOLD_SHORT'].includes(f.phase));
  const seenG = new Set();
  for (let i = 0; i < gnd.length; i++) for (let j = i + 1; j < gnd.length; j++) {
    const a = gnd[i], b = gnd[j];
    const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
    // 只檢查「同向前後車」與「同時匯入同一節點」：一方的剩餘路線經過對方目前所在節點、另一方沒有（對向來車、岔路各走各的不算）
    const aFollowsB = a.taxiPath.includes(b.currentTaxiNode);
    const bFollowsA = b.taxiPath.includes(a.currentTaxiNode);
    const sameNext = a.taxiPath[0] && a.taxiPath[0] === b.taxiPath[0];
    const headOn = aFollowsB && bFollowsA;
    const relevant = !headOn && (aFollowsB !== bFollowsA || sameNext);
    const dot = relevant ? 1 : -1;
    stats.groundPairs++;
    if (dot > 0) stats.minGround = Math.min(stats.minGround, d);
    if (d < 10 && dot > 0 && a.phase !== 'PUSHBACK' && b.phase !== 'PUSHBACK') fail(`地面重疊 ${a.callsign}(${a.phase},[${a.currentTaxiNode}>${a.taxiPath}])/${b.callsign}(${b.phase},[${b.currentTaxiNode}>${b.taxiPath}]) d=${d.toFixed(1)}`);
    const na = a.taxiPath[0], nb = b.taxiPath[0];
    if (na && na === nb && relevant) {
      const key = `${a.id}|${b.id}|${na}`;
      seenG.add(key);
      // 以到下一節點距離比較
      const np = memo.nodePos[na];
      const dist = (f) => Math.hypot(f.pos.x - np.x, f.pos.y - np.y);
      const diff = dist(a) - dist(b);
      const prev = memo.ground.get(key);
      if (prev !== undefined && Math.abs(prev) > 12 && Math.abs(diff) > 12 && Math.sign(prev) !== Math.sign(diff)) fail(`地面超車 ${a.callsign}(${a.phase},${a.currentTaxiNode}>${a.taxiPath},${a.pos.x.toFixed(0)},${a.pos.y.toFixed(0)})/${b.callsign}(${b.phase},${b.currentTaxiNode}>${b.taxiPath},${b.pos.x.toFixed(0)},${b.pos.y.toFixed(0)}) prev=${prev.toFixed(1)} diff=${diff.toFixed(1)}`);
      memo.ground.set(key, diff);
    }
  }
  for (const k of [...memo.ground.keys()]) if (!seenG.has(k)) memo.ground.delete(k);
}

function act(s, rng, policy, mix) {
  const r = rng();
  if (policy !== 'smart' && r < 0.04) s.debugSpawnHolding(mix[Math.floor(rng() * mix.length)], ['NONE', 'VIP', 'SOS'][Math.floor(rng() * 3)]);
  if (r > 0.9 && r < 0.94) s.debugSpawnTakeoffReady(['B737', 'B777', 'DH8B'][Math.floor(rng() * 3)]);
  if (policy === 'flood') {
    // 不停放行所有可放行的班機，並隨機亂下加速／減速
    for (const f of s.state.flights) {
      s.selectFlight(f.id);
      const cmds = s.getContextCommands(f).filter((c) => c.enabled);
      const speedy = cmds.filter((c) => c.label.includes('加速') || c.label.includes('減速'));
      if (speedy.length && rng() < 0.5) speedy[Math.floor(rng() * speedy.length)].onExecute();
      const go = cmds.filter((c) => c.variant === 'green' || c.variant === 'red').filter((c) => !c.label.includes('重飛'));
      if (go.length && rng() < 0.7) go[Math.floor(rng() * go.length)].onExecute();
    }
    return;
  }
  const live = s.state.flights.filter((f) => f.phase !== 'COMPLETED');
  if (!live.length) return;
  const pick = live[Math.floor(rng() * live.length)];
  s.selectFlight(pick.id);
  const cmds = s.getContextCommands(s.getSelectedFlight()).filter((c) => c.enabled);
  if (cmds.length && rng() < 0.9) {
    const c = policy === 'smart' ? cmds.find((e) => e.variant === 'green') ?? cmds[0] : cmds[Math.floor(rng() * cmds.length)];
    c.onExecute();
  }
}

const scenarios = [];
for (const seed of [1, 2, 3, 4]) scenarios.push({ seed, policy: 'smart', mix: ['B737'] });
for (const seed of [11, 12, 13, 14, 15, 16]) scenarios.push({ seed, policy: 'random', mix: ['B737', 'DH8B', 'B777'] });
for (const seed of [21, 22, 23, 24, 25, 26, 27, 28]) scenarios.push({ seed, policy: 'flood', mix: ['B777', 'DH8B', 'B737', 'DH8B'] });
for (const seed of [31, 32, 33]) scenarios.push({ seed, policy: 'flood', mix: ['B777', 'DH8B'], speed: 3 });
// 順風：整場固定 270° 12~14 節（RWY 09 順風），大量中止起飛／順風重飛，仍不可超車
for (const seed of [41, 42, 43, 44]) scenarios.push({ seed, policy: 'flood', mix: ['B737', 'DH8B', 'B777'], wind: [270, 12] });
for (const seed of [45, 46, 47]) scenarios.push({ seed, policy: 'random', mix: ['B737', 'DH8B'], wind: [270, 14], speed: 2 });
for (const seed of [48, 49]) scenarios.push({ seed, policy: 'flood', mix: ['B737', 'DH8B'], wind: [90, 14] });

const mapMod = await build({ entryPoints: [join(root, 'src/game/map.ts')], bundle: true, format: 'esm', platform: 'node', outdir: join(out, 'map'), logLevel: 'error' }).then(() => import(pathToFileURL(join(out, 'map/map.js')).href));
const nodePos = Object.fromEntries(Object.entries(mapMod.GROUND_NODES).map(([k, v]) => [k, v.pos]));

for (const sc of scenarios) {
  const rng = mulberry32(sc.seed);
  Math.random = mulberry32(sc.seed * 7919 + 13);
  const s = new sim.AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, noFail: true, ...(sc.speed ? { baseTimeScale: sc.speed } : {}) });
  if (sc.wind) {
    // 不讓關卡腳本把風轉走：固定風況
    const w = s.state.wind;
    w.directionDeg = w.targetDeg = sc.wind[0];
    w.speedKt = w.targetKt = sc.wind[1];
    for (const ev of s.stage.events) if (ev.kind === 'WIND_SHIFT') s.state.triggeredEvents[ev.id] = true;
  }
  const memo = { approach: new Map(), ground: new Map(), nodePos };
  const tag = `${sc.policy}#${sc.seed}`;
  for (let tick = 0; tick < 20 * 400; tick++) {
    if (tick % 10 === 0) act(s, rng, sc.policy, sc.mix);
    s.step(1 / 20);
    stats.ticks++;
    monitor(tag, s, memo);
    if (s.state.isVictory || s.state.isGameOver) break;
  }
  stats.takeoffAborts += s.state.report.takeoffAborts;
  if (sc.wind) stats.windAborts += s.state.report.takeoffAborts;
  stats.goAroundSep += s.state.report.forcedGoAroundReasons['空中安全間距不足'] ?? 0;
  stats.goArounds += s.state.stats.goArounds; stats.landings += s.state.stats.landings; stats.takeoffs += s.state.stats.takeoffs;
}
Math.random = realRandom;
console.log(JSON.stringify(stats, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 10) / 10 : v === Infinity ? null : v)));
if (violations.length) { console.log('違規：\n' + violations.join('\n')); process.exit(1); }
if (stats.windAborts === 0) { console.log('錯誤：順風情境應出現中止起飛'); process.exit(1); }
console.log('PASS：無超車、間距皆達標');

