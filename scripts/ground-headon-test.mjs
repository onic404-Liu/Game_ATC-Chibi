// 窮舉「迎面相遇」測試：任兩條滑行路線只要在同一段路上方向相反，就把兩架擺成迎面，跑 90 秒，
// 檢查沒有互等環、沒有原地不動、沒有重疊，而且兩架都有繼續往前（不會永遠頂在一起）。
// 路線包含：落地滑入（等待線→機門）、離場（機門→跑道頭）、中止起飛／換跑道後從跑道出口回到滑行道。
// 用法：node scripts/ground-headon-test.mjs  （HEADON_ONLY=關鍵字 只跑名稱含關鍵字的情境）
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'headon-'));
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
const realRandom = Math.random;

const gates = ['G1', 'G2', 'G3', 'G4'];
const routes = [];
for (const start of ['WAIT_C2', 'WAIT_C3']) for (const g of gates) routes.push({ kind: 'in', name: `in ${start}→${g}`, from: start, path: map.planGroundRoute(start, g), gate: g });
for (const g of gates) for (const hold of ['HOLD_09', 'HOLD_27']) {
  const spur = map.GATE_SPUR_NODES?.[g]?.[0] ?? { G1: 'TX_G1', G2: 'TX_G2', G3: 'TX_G3', G4: 'TX_G4' }[g];
  routes.push({ kind: 'out', name: `out ${g}→${hold}`, from: spur, path: map.findGroundPath(spur, hold), gate: g, hold });
}
// 中止起飛／跑道上掉頭後，從跑道出口回到滑行道，再前往另一端等待線（跑道節點是起點，不能掉頭）
for (const [exit, hold] of [['RWY_C1', 'HOLD_27'], ['RWY_C4', 'HOLD_09'], ['RWY_C1', 'HOLD_09'], ['RWY_C4', 'HOLD_27']]) {
  const path = map.findGroundPath(N[exit].neighbors.find((n) => N[n].kind !== 'runway' && N[n].kind !== 'hold'), hold);
  routes.push({ kind: 'abort', name: `abort ${exit}→${hold}`, from: exit, path: [exit, ...path], gate: 'G1', hold });
}

const scenarios = [];
const seen = new Set();
for (const r1 of routes) for (const r2 of routes) {
  if (r1 === r2 || (r1.kind === 'in' && r2.kind === 'in' && r1.gate === r2.gate)) continue;
  for (let i = 0; i + 1 < r1.path.length; i++) {
    const u = r1.path[i], v = r1.path[i + 1];
    const j = r2.path.findIndex((id, k) => id === v && r2.path[k + 1] === u);
    if (j < 0) continue;
    const key = `${u}>${v}|${r1.path.slice(i + 1).join()}|${r2.path.slice(j + 1).join()}|${r1.kind}${r2.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    scenarios.push({ r1, r2, i, j, u, v, name: `${r1.name} 與 ${r2.name} 在 ${u}-${v}` });
  }
}

const violations = [];
const fail = (m) => violations.length < 60 && !violations.includes(m) && violations.push(m);
let ran = 0;
for (const sc of scenarios) {
  if (process.env.HEADON_ONLY && !sc.name.includes(process.env.HEADON_ONLY)) continue;
  ran++;
  Math.random = () => 0.5;
  const s = new sim.AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, stageDurationSec: 900, baseTimeScale: 1 });
  s.state.flights = [];
  for (const g of Object.values(s.state.gates)) { g.occupiedBy = null; g.reservedBy = null; }
  s.debugSpawnHolding('B737', 'NONE'); s.debugSpawnHolding('B737', 'NONE');
  const [a, b] = s.state.flights;
  const between = (p, q, t) => ({ x: N[p].pos.x + (N[q].pos.x - N[p].pos.x) * t, y: N[p].pos.y + (N[q].pos.y - N[p].pos.y) * t });
  const place = (f, r, from, to, t, restFrom) => {
    const rest = r.path.slice(restFrom);
    const h = Math.atan2(N[to].pos.y - N[from].pos.y, N[to].pos.x - N[from].pos.x);
    Object.assign(f, {
      isArrival: r.kind === 'in', phase: r.kind === 'in' ? 'TAXI_IN' : 'TAXI_OUT', pos: between(from, to, t), heading: h, gspeed: 0, altitude: 0,
      currentTaxiNode: from, taxiPath: rest, assignedGate: r.gate, taxiTargetNode: r.kind === 'in' ? r.gate : r.hold, isHoldingGround: false, holdSec: 0,
      ...(r.kind !== 'in' ? { assignedRunway: r.hold === 'HOLD_09' ? '09' : '27' } : {}),
    });
    if (r.kind === 'in') s.state.gates[r.gate].reservedBy = f.id;
  };
  place(a, sc.r1, sc.u, sc.v, 0.3, sc.i + 1);
  place(b, sc.r2, sc.v, sc.u, 0.3, sc.j + 1);
  const tag = sc.name;
  const edgeLen = Math.hypot(N[sc.u].pos.x - N[sc.v].pos.x, N[sc.u].pos.y - N[sc.v].pos.y); // 短路段（C2/TX_G2 只差 7px）一開始就貼在一起，重疊由 taxi-network-test 檢查
  const startNodes = [a.currentTaxiNode, b.currentTaxiNode];
  const idle = new Map();
  let bad = false;
  for (let t = 0; t < 20 * 90 && !bad; t++) {
    s.step(1 / 20);
    const g = s.state.flights.filter((f) => ['TAXI_IN', 'TAXI_OUT', 'PUSHBACK'].includes(f.phase));
    if (edgeLen >= 20 && g.length === 2 && Math.hypot(g[0].pos.x - g[1].pos.x, g[0].pos.y - g[1].pos.y) < 6) { fail(`${tag} 重疊`); bad = true; }
    for (const f of g) {
      if (f.isHoldingGround && f.holdSec >= 10) {
        let cur = f; const ring = new Set();
        while (cur && cur.isHoldingGround && cur.holdSec >= 10 && !ring.has(cur.id)) { ring.add(cur.id); cur = s.state.flights.find((o) => o.id === cur.groundBlockerId); }
        if (cur === f) { fail(`${tag} 互等環（t=${(t / 20).toFixed(0)}）`); bad = true; }
      }
      if (f.taxiPath.length > 0 && (f.gspeed ?? 0) < 0.5 && !f.isHoldingGround) {
        const v = (idle.get(f.id) ?? 0) + 1 / 20; idle.set(f.id, v);
        if (v > 12) { fail(`${tag} 原地不動 ${f.phase}（${f.currentTaxiNode}→${f.taxiPath[0]}）`); bad = true; }
      } else idle.delete(f.id);
    }
  }
  // 兩架都得有進展：離開起點路段，或已抵達終點（滑入機抵達機門後會變 TURNAROUND）
  if (!bad) for (const [f, from] of [[a, startNodes[0]], [b, startNodes[1]]]) {
    const done = !['TAXI_IN', 'TAXI_OUT'].includes(f.phase);
    if (!done && f.currentTaxiNode === from && f.isHoldingGround) fail(`${tag} 90 秒後 ${f.callsign} 仍頂在原地（${f.currentTaxiNode}→${f.taxiPath[0]}）`);
  }
}
Math.random = realRandom;
console.log(JSON.stringify({ scenarios: scenarios.length, ran }));
if (violations.length) { console.log('違規：\n' + violations.join('\n')); process.exit(1); }
console.log('PASS：所有迎面相遇的路線組合都能自行解開（無互等環、無原地不動、無重疊）');
