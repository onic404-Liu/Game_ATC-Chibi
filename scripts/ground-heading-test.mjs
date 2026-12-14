// 無頭測試：機門朝向、後推倒退、滑行道相遇不開出道路。
//  A. 停在機門（開場機與落地機）機頭朝向航廈（右下角 GATE_PARK_HEADING）。
//  B. 後推：前半段機頭不掉頭、位置往滑行道倒退（移動方向與機頭相反），快推到滑行道才把機頭轉向滑行方向，對準後才開始滑行。
//  C. 降落機與離場機在滑行道上相遇（各種機門／跑道組合）：全程不離開道路中心線超過 ROAD_TOL，且相遇後不重疊。
// 用法：node scripts/ground-heading-test.mjs   （任何違規會列出並以 exit 1 結束）
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'ground-heading-'));
await build({
  entryPoints: ['simulation', 'stage1', 'tuning', 'map'].map((n) => join(root, `src/game/${n}.ts`)),
  bundle: true, format: 'esm', platform: 'node', outdir: out, outbase: join(root, 'src/game'), logLevel: 'error', splitting: true,
});
const imp = (p) => import(pathToFileURL(join(out, p)).href);
const sim = await imp('simulation.js');
const { STAGE_1 } = await imp('stage1.js');
const { DEFAULT_TUNING } = await imp('tuning.js');
const map = await imp('map.js');
const N = map.GROUND_NODES;

const violations = [];
const fail = (m) => violations.length < 60 && !violations.includes(m) && violations.push(m);
const realRandom = Math.random;
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };
const segs = [];
for (const n of Object.values(N)) for (const m of n.neighbors) if (n.id < m) segs.push([n.pos, N[m].pos]);
const segDist = (p, a, b) => { const vx = b.x - a.x, vy = b.y - a.y; const u = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(p.x - (a.x + vx * u), p.y - (a.y + vy * u)); };
const roadDist = (p) => Math.min(...segs.map(([a, b]) => segDist(p, a, b)));
const ROAD_TOL = 7.5; // 轉角內側切彎的正常幅度約 6~7px；掉頭大弧會超過
const stats = { pushbacks: 0, meets: 0, maxRoadDev: 0 };

function fresh() {
  Math.random = () => 0.5;
  const s = new sim.AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, stageDurationSec: 900 });
  s.state.flights = [];
  for (const g of Object.values(s.state.gates)) { g.occupiedBy = null; g.reservedBy = null; }
  return s;
}

// ───── A + B：開場停在機門的飛機，下後推指令 ─────
{
  Math.random = () => 0.5;
  const s = new sim.AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, stageDurationSec: 900 });
  const parked = s.state.flights.filter((f) => f.phase === 'TURNAROUND');
  if (parked.length === 0) fail('A 開場沒有停在機門的飛機');
  for (const f of parked) {
    if (angDiff(f.heading, map.GATE_PARK_HEADING) > 0.05) fail(`A 開場 ${f.callsign} 停在 ${f.assignedGate} 機頭朝向不對（${f.heading.toFixed(2)}，應為 ${map.GATE_PARK_HEADING.toFixed(2)}）`);
  }
  const f = parked[0];
  const gate = f.assignedGate;
  // 整備做完 → READY_DEP；期間機頭維持朝向航廈
  for (let t = 0; t < 20 * 600 && f.phase === 'TURNAROUND'; t++) s.step(1 / 20);
  if (f.phase !== 'READY_DEP') fail(`B 整備後沒有進入 READY_DEP（${f.phase}）`);
  if (angDiff(f.heading, map.GATE_PARK_HEADING) > 0.05) fail(`A 整備完停在 ${gate} 機頭朝向不對（${f.heading.toFixed(2)}）`);
  s.selectFlight(f.id);
  s.getContextCommands(f).find((c) => c.label.startsWith('後推') && c.enabled)?.onExecute();
  let moved = 0, reversed = 0, pushing = false, prev = { ...f.pos };
  for (let t = 0; t < 20 * 40; t++) {
    s.step(1 / 20);
    if (f.phase === 'PUSHBACK') {
      pushing = true;
      const dx = f.pos.x - prev.x, dy = f.pos.y - prev.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        moved += d;
        if (dx * Math.cos(f.heading) + dy * Math.sin(f.heading) < 0) reversed += d; // 往機尾方向移動
        else if (angDiff(f.heading, map.GATE_PARK_HEADING) < 0.1) fail('B 後推時往機頭方向前進（應該機尾朝後倒退）');
      }
      // 前半段（還在機門附近）機頭必須維持朝向航廈
      const prog = Math.hypot(f.pos.x - N[gate].pos.x, f.pos.y - N[gate].pos.y) / Math.hypot(N[map.GATE_TO_TAXI_NODE[gate]].pos.x - N[gate].pos.x, N[map.GATE_TO_TAXI_NODE[gate]].pos.y - N[gate].pos.y);
      if (prog < 0.5 && angDiff(f.heading, map.GATE_PARK_HEADING) > 0.05) fail(`B 後推前半段機頭掉頭（${f.heading.toFixed(2)}）`);
    }
    if (f.phase === 'TAXI_OUT') {
      const n = N[f.taxiPath[0]];
      const err = angDiff(f.heading, Math.atan2(n.pos.y - f.pos.y, n.pos.x - f.pos.x));
      if (err > 0.5) fail(`B 開始滑行時機頭還沒對準滑行方向（差 ${err.toFixed(2)} rad）`);
      break;
    }
    prev = { ...f.pos };
  }
  stats.pushbacks++;
  if (!pushing || moved < 10) fail(`B 後推沒有實際倒退（移動 ${moved.toFixed(1)}px）`);
  if (reversed < moved * 0.95) fail(`B 後推移動方向有 ${((1 - reversed / moved) * 100).toFixed(0)}% 不是機尾朝後`);
  if (f.phase !== 'TAXI_OUT') fail(`B 後推後沒有進入 TAXI_OUT（${f.phase}）`);
}

// ───── C：降落機與離場機相遇 ─────
const lerp = (a, b, t) => ({ x: N[a].pos.x + (N[b].pos.x - N[a].pos.x) * t, y: N[a].pos.y + (N[b].pos.y - N[a].pos.y) * t });
for (const wait of ['WAIT_C3', 'WAIT_C2']) for (const gate of ['G1', 'G2', 'G3', 'G4']) for (const og of ['G1', 'G2', 'G3', 'G4']) for (const rw of ['09', '27']) for (const frac of [0.3, 0.9]) {
  if (og === gate) continue;
  const s = fresh();
  s.debugSpawnHolding('B737', 'NONE'); s.debugSpawnHolding('B737', 'NONE');
  const [a, b] = s.state.flights;
  const route = map.planGroundRoute(wait, gate);
  Object.assign(a, { isArrival: true, phase: 'TAXI_IN', pos: { ...N[wait].pos }, currentTaxiNode: wait, taxiPath: route.slice(1), assignedGate: gate, taxiTargetNode: gate, altitude: 0, waypoints: [], gspeed: 20 });
  s.state.gates[gate].reservedBy = a.id;
  const tx = map.GATE_TO_TAXI_NODE[og];
  const hold = rw === '09' ? 'HOLD_09' : 'HOLD_27';
  const p = map.findGroundPath(tx, hold);
  Object.assign(b, { isArrival: false, phase: 'TAXI_OUT', pos: p[1] ? lerp(p[0], p[1], frac * 0.5) : { ...N[tx].pos }, currentTaxiNode: tx, taxiPath: p.slice(1), assignedGate: og, assignedRunway: rw, taxiTargetNode: hold, altitude: 0, waypoints: [], gspeed: 0 });
  for (const f of [a, b]) { const n = N[f.taxiPath[0]]; f.heading = Math.atan2(n.pos.y - f.pos.y, n.pos.x - f.pos.x); }
  const tag = `C ${wait}→${gate} 對 ${og}→RWY${rw} frac${frac}`;
  let minGap = Infinity;
  for (let t = 0; t < 20 * 90; t++) {
    s.step(1 / 20);
    for (const f of [a, b]) {
      if (f.phase !== 'TAXI_IN' && f.phase !== 'TAXI_OUT') continue;
      const d = roadDist(f.pos);
      stats.maxRoadDev = Math.max(stats.maxRoadDev, d);
      if (d > ROAD_TOL) fail(`${tag}：${f.callsign}(${f.phase}) 離開道路 ${d.toFixed(1)}px，在 ${f.currentTaxiNode}→${f.taxiPath[0]}`);
    }
    if ((a.phase === 'TAXI_IN' || a.phase === 'TAXI_OUT') && (b.phase === 'TAXI_IN' || b.phase === 'TAXI_OUT')) minGap = Math.min(minGap, Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y));
  }
  stats.meets++;
  if (minGap < 8) fail(`${tag}：兩機重疊（最近 ${minGap.toFixed(1)}px）`);
  if (a.phase === 'TAXI_IN') fail(`${tag}：滑入機 90 秒後還沒到機門`);
}
Math.random = realRandom;
console.log(JSON.stringify(stats, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 10) / 10 : v)));
if (violations.length) { console.log('違規：\n' + violations.join('\n')); process.exit(1); }
console.log('PASS：停機門機頭朝航廈、後推機尾倒退、滑行道相遇不離路');
