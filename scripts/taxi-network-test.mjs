// 無頭「擴充滑行道＋拖拉改路線」測試：
//  A. 地圖：節點雙向相連、全部可達、不穿越跑道（含幾何檢查）、機門只能從門前路口進出。
//  B. 路線編輯：每條預設路線的每個分岔點、每個分支都得到合法新路線（相鄰、不碰跑道、終點是該機門、不走回頭路）。
//  C. 模擬：多架班機隨機指定機門並隨機改路線（空中、落地滾行、地面都改），同時有後推離場來往，
//     逐格檢查：不重疊、不超車、不對撞、不進跑道、不卡死，且全部抵達機門。
// 用法：node scripts/taxi-network-test.mjs   （任何違規會列出並以 exit 1 結束）
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'taxi-net-'));
await build({
  entryPoints: ['simulation', 'stage1', 'tuning', 'map'].map((n) => join(root, `src/game/${n}.ts`)).concat([join(root, 'src/game/sim/routeEdit.ts'), join(root, 'src/game/sim/gateRoute.ts'), join(root, 'src/game/sim/ids.ts')]),
  bundle: true, format: 'esm', platform: 'node', outdir: out, outbase: join(root, 'src/game'), logLevel: 'error', splitting: true,
});
const imp = (p) => import(pathToFileURL(join(out, p)).href);
const sim = await imp('simulation.js');
const { STAGE_1 } = await imp('stage1.js');
const { DEFAULT_TUNING } = await imp('tuning.js');
const map = await imp('map.js');
const re = await imp('sim/routeEdit.js');
const gr = await imp('sim/gateRoute.js');
const ids = await imp('sim/ids.js');
const { GROUND_NODES: N } = map;

const realRandom = Math.random;
const violations = [];
const fail = (m) => violations.length < 100 && !violations.includes(m) && violations.push(m);
const stats = { nodes: Object.keys(N).length, routes: 0, forks: 0, edits: 0, simReroutes: 0, simRerouteTried: 0, arrived: 0, ticks: 0, minGap: Infinity, maxStuck: 0 };

// ───── A：地圖 ─────
for (const [id, n] of Object.entries(N)) {
  if (n.id !== id) fail(`A 節點 id 不一致 ${id}`);
  for (const m of n.neighbors) {
    if (!N[m]) fail(`A ${id} 的鄰居 ${m} 不存在`);
    else if (n.kind !== 'runway' && N[m].kind !== 'runway' && !N[m].neighbors.includes(id)) fail(`A 鄰接不對稱 ${id}→${m}`);
  }
}
const taxiish = Object.values(N).filter((n) => n.kind !== 'runway');
for (const a of taxiish) for (const b of taxiish) {
  const path = map.findGroundPath(a.id, b.id);
  const ok = path[0] === a.id && path[path.length - 1] === b.id && path.every((id, i) => i === 0 || N[path[i - 1]].neighbors.includes(id)) && path.every((id) => N[id].kind !== 'runway');
  if (!ok) fail(`A 路徑不可達或不合法 ${a.id}→${b.id}: ${path.join('>')}`);
  if (path.slice(1, -1).some((id) => N[id].kind === 'gate')) fail(`A 路徑穿過機門 ${a.id}→${b.id}`);
}
// 幾何：滑行道與機坪的線段不可碰到跑道本體（跑道是 v=0.27 的長條，半寬 ≈ 17px）
const rw0 = N.RWY_09_TH.pos, rw1 = N.RWY_27_TH.pos;
const segDist = (p, a, b) => { const vx = b.x - a.x, vy = b.y - a.y; const u = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(p.x - (a.x + vx * u), p.y - (a.y + vy * u)); };
for (const n of Object.values(N)) {
  if (n.kind === 'runway') continue;
  for (const m of n.neighbors) {
    if (N[m].kind === 'runway') continue; // 出口連接道本來就接到跑道
    for (let t = 0; t <= 1; t += 0.05) {
      const p = { x: n.pos.x + (N[m].pos.x - n.pos.x) * t, y: n.pos.y + (N[m].pos.y - n.pos.y) * t };
      if (segDist(p, rw0, rw1) < 17) fail(`A 滑行道 ${n.id}-${m} 在 t=${t.toFixed(2)} 壓到跑道`);
    }
  }
}
for (const g of ['G1', 'G2', 'G3', 'G4']) if (N[g].neighbors.length !== 1) fail(`A 機門 ${g} 應該是死路，鄰居=${N[g].neighbors}`);

// ───── B：路線編輯 ─────
for (const start of ['WAIT_C2', 'WAIT_C3']) for (const gate of ['G1', 'G2', 'G3', 'G4']) {
  const base = map.planGroundRoute(start, gate);
  if (!re.isValidGateRoute(base, gate)) { fail(`B 預設路線不合法 ${start}→${gate}: ${base}`); continue; }
  if (re.routeLanes(base).includes('B') && base.some((id) => id.startsWith('B_') && id !== `B_${gate}`)) fail(`B 預設路線不應該繞 B 道 ${start}→${gate}: ${base}`);
  stats.routes++;
  const forks = re.forkPoints(base, gate, null);
  stats.forks += forks.length;
  for (const fk of forks) for (const o of fk.options) {
    if (o === base[fk.index + 1]) continue;
    const next = re.rerouteAtFork(base, fk.index, o, gate, null);
    if (!next || !re.isValidGateRoute(next, gate)) { fail(`B 分岔 ${fk.node}→${o} 產生不合法路線 ${next}`); continue; }
    if (next.slice(0, fk.index + 1).join() !== base.slice(0, fk.index + 1).join() || next[fk.index + 1] !== o) fail(`B 分岔 ${fk.node}→${o} 沒保留前段或沒走指定分支`);
    stats.edits++;
    // 再往下一層：新路線的分岔也要合法
    for (const fk2 of re.forkPoints(next, gate, null)) for (const o2 of fk2.options) {
      const n2 = re.rerouteAtFork(next, fk2.index, o2, gate, null);
      if (o2 !== next[fk2.index + 1] && (!n2 || !re.isValidGateRoute(n2, gate))) fail(`B 二次分岔 ${fk2.node}→${o2} 不合法`);
    }
  }
}
if (stats.forks < 8) fail(`B 分岔點太少（${stats.forks}），玩家沒有真正的選擇`);

// ───── B2：貼身對頭（滑入機與剛後推出來的離場機在同一段滑行道迎面相遇）要自行解開 ─────
{
  Math.random = () => 0.5;
  const s = new sim.AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING });
  s.state.flights = [];
  for (const g of Object.values(s.state.gates)) { g.occupiedBy = null; g.reservedBy = null; }
  s.debugSpawnHolding('B737', 'NONE'); s.debugSpawnHolding('B737', 'NONE');
  const [inb, outb] = s.state.flights;
  const between = (a, b, t) => ({ x: N[a].pos.x + (N[b].pos.x - N[a].pos.x) * t, y: N[a].pos.y + (N[b].pos.y - N[a].pos.y) * t });
  Object.assign(inb, { isArrival: true, phase: 'TAXI_IN', pos: between('X3', 'TX_G4', 0.55), currentTaxiNode: 'X3', taxiPath: ['TX_G4', 'B_G4', 'G4'], assignedGate: 'G4', taxiTargetNode: 'G4', altitude: 0 });
  Object.assign(outb, { isArrival: false, phase: 'TAXI_OUT', pos: between('X3', 'TX_G4', 0.8), currentTaxiNode: 'TX_G4', taxiPath: map.findGroundPath('TX_G4', 'HOLD_09').slice(1), assignedGate: 'G3', assignedRunway: '09', taxiTargetNode: 'HOLD_09', altitude: 0 });
  s.state.gates.G4.reservedBy = inb.id;
  for (let t = 0; t < 20 * 40; t++) s.step(1 / 20);
  if (inb.phase === 'TAXI_IN') fail(`B2 迎面相遇後滑入機沒有抵達機門（${inb.phase}，${inb.currentTaxiNode}→${inb.taxiPath[0]}）`);
  if (outb.phase === 'TAXI_OUT' && outb.isHoldingGround && outb.currentTaxiNode === 'TX_G4') fail('B2 離場機一直卡在 TX_G4');
  Math.random = realRandom;
}

// ───── C：模擬 ─────
function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const GROUND = new Set(['TAXI_IN', 'TAXI_WAIT', 'TAXI_OUT', 'PUSHBACK', 'HOLD_SHORT']);
const sideOf = (f) => (f.taxiPath[0] && f.currentTaxiNode ? `${f.currentTaxiNode}>${f.taxiPath[0]}` : null);

// 診斷用：TAXI_SEEDS=起-迄 掃更多種子；TAXI_TUNING='{"taxiSpeed":26}' 疊加調校值（預設值不變）
const [seedLo, seedHi] = (process.env.TAXI_SEEDS ?? '51-82').split('-').map(Number);
const extraTuning = JSON.parse(process.env.TAXI_TUNING ?? '{}');
for (let seed = seedLo; seed <= seedHi; seed++) {
  ids.resetNumIdsForTest();
  const rng = mulberry32(seed);
  Math.random = mulberry32(seed * 7919 + 13);
  // 關卡時間要長過整段測試（420 秒 x 倍速 2）：時間到模擬就停住，停住後的飛機會被誤判成「卡住」
  const s = new sim.AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, stageDurationSec: 900, baseTimeScale: seed % 2 ? 2 : 1, ...extraTuning });
  const tag = `C#${seed}`;
  const stuck = new Map();
  const idle = new Map();
  const order = new Map(); // 同一段滑行道上的前後順序
  const reached = new Set();
  const arrivalsAssigned = new Set();
  const routeChecks = [];
  for (let t = 0; t < 20 * 420; t++) {
    if (t % 10 === 0) {
      if (rng() < 0.03) s.debugSpawnHolding('B737', 'NONE');
      for (const f of s.state.flights) {
        s.selectFlight(f.id);
        const cmds = s.getContextCommands(f);
        if (f.phase === 'HOLDING' && rng() < 0.5) cmds.find((c) => c.label.startsWith('進場') && c.enabled)?.onExecute();
        if (f.phase === 'READY_DEP' && rng() < 0.5) cmds.find((c) => c.label.startsWith('後推') && c.enabled)?.onExecute();
        if ((f.phase === 'HOLD_SHORT' || f.phase === 'LINE_UP') && rng() < 0.6) (f.phase === 'HOLD_SHORT' && rng() < 0.6 ? cmds.find((c) => c.label.startsWith('進跑道待命') && c.enabled) : null ?? cmds.find((c) => c.label.startsWith('核准起飛') && c.enabled))?.onExecute();
        // 強風鎖住等待線所在的跑道時，玩家要改道到另一端（和真人一樣處理）
        if (f.phase === 'HOLD_SHORT' && s.state.wind.lockedRunway === f.assignedRunway && rng() < 0.6) cmds.find((c) => c.label.startsWith('改道') && c.enabled)?.onExecute();
        if (f.isArrival && ['TAXI_WAIT', 'TAXI_IN', 'APPROACH', 'FINAL', 'LANDING_ROLL'].includes(f.phase) && f.assignedGate === null && rng() < 0.5) {
          const open = cmds.filter((c) => c.label.startsWith('滑行至') && c.enabled);
          if (open.length) { open[Math.floor(rng() * open.length)].onExecute(); arrivalsAssigned.add(f.id); }
        }
        // 隨機拖拉改路線
        if (f.isArrival && f.assignedGate && rng() < 0.5) {
          const r = gr.gateRouteFor(f, f.assignedGate);
          if (r) {
            const forks = re.forkPoints(r.nodes, f.assignedGate, r.prev);
            if (forks.length) {
              const fk = forks[Math.floor(rng() * forks.length)];
              const o = fk.options[Math.floor(rng() * fk.options.length)];
              stats.simRerouteTried++;
              if (s.rerouteTaxi(f.id, fk.node, o)) {
                stats.simReroutes++;
                // 改路要等機師復誦完才生效：登記後等該機沒有待執行指令時再檢查路線
                routeChecks.push({ f, gate: f.assignedGate, tag });
              }
            }
          }
        }
      }
    }
    s.step(1 / 20);
    if (s.state.isVictory) { fail(`${tag} 關卡在測試結束前就結算了（t=${s.state.elapsedTime.toFixed(0)}），後面的檢查會失真`); break; }
    for (let i = routeChecks.length - 1; i >= 0; i--) {
      const c = routeChecks[i];
      if (s.state.pendingCommands.some((p) => p.flightId === c.f.id)) continue;
      routeChecks.splice(i, 1);
      if (!s.state.flights.includes(c.f) || c.f.assignedGate !== c.gate) continue;
      const after = gr.gateRouteFor(c.f, c.gate);
      const full = c.f.phase === 'TAXI_IN' || c.f.phase === 'TAXI_WAIT' ? c.f.taxiPath : c.f.gateRoute;
      // 復誦完時飛機可能已經滑到機門前最後一段，剩下的路線只剩機門本身，這是合法的
      const atGate = full && full.length === 1 && full[0] === c.gate;
      if (full && !atGate && !re.isValidGateRoute(full, c.gate)) fail(`${c.tag} 改路後路線不合法 ${c.f.callsign}: ${full}`);
      if (!after && ['TAXI_IN', 'TAXI_WAIT', 'APPROACH', 'FINAL', 'LANDING_ROLL'].includes(c.f.phase)) fail(`${c.tag} 改路後算不出路線 ${c.f.callsign}`);
    }
    stats.ticks++;
    const now = s.state.elapsedTime;
    if (process.env.TAXI_DUMP && (t % 20 === 0 || (process.env.TAXI_FINE && now >= +process.env.TAXI_FINE.split('-')[0] && now <= +process.env.TAXI_FINE.split('-')[1] && t % 4 === 0))) {
      (globalThis.__hist ??= []).push(`t=${now.toFixed(0)} ` + s.state.flights.filter((x) => GROUND.has(x.phase)).map((o) => `${o.callsign}[${o.phase[5] ?? o.phase[0]}${o.isHoldingGround ? 'H' : ''} ${o.currentTaxiNode}>${o.taxiPath.slice(0, 3).join('>')} ${o.pos.x.toFixed(0)},${o.pos.y.toFixed(0)} v${(o.gspeed ?? 0).toFixed(0)} by=${o.groundBlockerId ?? '-'}]`).join(' | '));
      if (globalThis.__hist.length > 14) globalThis.__hist.shift();
      if (globalThis.__dumped2 && (globalThis.__after = (globalThis.__after ?? 0) + 1) < 25) console.log(globalThis.__hist.at(-1));
    }
    const g = s.state.flights.filter((f) => GROUND.has(f.phase));
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const a = g[i], b = g[j];
      const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
      stats.minGap = Math.min(stats.minGap, d);
      if (process.env.TAXI_DUMP && (d < 8 || (sideOf(a) && sideOf(b) && sideOf(a).split('>').reverse().join('>') === sideOf(b) && d < 14)) && !globalThis.__dumped2) { globalThis.__dumped2 = true; console.log(globalThis.__hist.join('\n')); }
      if (d < 8) fail(`${tag} t=${now.toFixed(0)} 重疊 ${a.callsign}(${a.phase},${sideOf(a)})/${b.callsign}(${b.phase},${sideOf(b)}) d=${d.toFixed(1)}`);
      // 同一段、同方向：前後順序不可對調
      const sa = sideOf(a), sb = sideOf(b);
      if (sa && sa === sb) {
        const o = N[a.currentTaxiNode].pos;
        const diff = Math.hypot(a.pos.x - o.x, a.pos.y - o.y) - Math.hypot(b.pos.x - o.x, b.pos.y - o.y);
        const key = `${a.id}|${b.id}|${sa}`;
        const prev = order.get(key);
        if (prev !== undefined && Math.abs(prev) > 6 && Math.abs(diff) > 6 && Math.sign(prev) !== Math.sign(diff)) fail(`${tag} 超車 ${a.callsign}/${b.callsign} 於 ${sa}`);
        order.set(key, diff);
      }
      // 同一段、反方向：不可穿過彼此
      if (sa && sb) {
        const [a0, a1] = sa.split('>'), [b0, b1] = sb.split('>');
        if (a0 === b1 && a1 === b0 && d < 14) fail(`${tag} t=${now.toFixed(0)} 對撞 ${a.callsign}/${b.callsign} 於 ${a0}-${a1}`);
      }
    }
    // 互等環與原地不動：不靠 holdSec 門檻，直接抓「圈住彼此」與「沒被標成等待卻不走」
    for (const f of g) {
      if (!f.isHoldingGround || f.holdSec < 10) continue;
      let cur = f; const ring = new Set();
      while (cur && cur.isHoldingGround && cur.holdSec >= 10 && !ring.has(cur.id)) { ring.add(cur.id); cur = s.state.flights.find((o) => o.id === cur.groundBlockerId); }
      if (cur === f && ![...ring].some((id) => s.state.flights.find((o) => o.id === id)?.phase === 'HOLD_SHORT')) fail(`${tag} 互等環 ${[...ring].map((id) => s.state.flights.find((o) => o.id === id)?.callsign).join('↔')}（${f.currentTaxiNode}→${f.taxiPath[0]}，t=${now.toFixed(0)}）`);
    }
    for (const f of g) {
      if ((f.phase === 'TAXI_IN' || f.phase === 'TAXI_OUT') && f.taxiPath.length > 0 && (f.gspeed ?? 0) < 0.5 && !f.isHoldingGround) {
        const v = (idle.get(f.id) ?? 0) + 1 / 20; idle.set(f.id, v);
        if (v > 12) fail(`${tag} 原地不動 ${f.callsign}（${f.phase}，${f.currentTaxiNode}→${f.taxiPath[0]}，t=${now.toFixed(0)}）`);
      } else idle.delete(f.id);
    }
    for (const f of s.state.flights) {
      if ((f.phase === 'TAXI_IN' || f.phase === 'TAXI_OUT') && f.taxiPath.slice(1).some((id) => N[id]?.kind === 'runway')) fail(`${tag} ${f.callsign} 的滑行路線穿過跑道 ${f.taxiPath}`);
      if (f.phase === 'TURNAROUND') reached.add(f.id);
      if ((f.phase === 'TAXI_IN' || f.phase === 'TAXI_OUT') && f.isHoldingGround && !(f.taxiPath[0] ?? '').startsWith('RWY_')) {
        const v = (stuck.get(f.id) ?? 0) + 1 / 20;
        stuck.set(f.id, v);
        stats.maxStuck = Math.max(stats.maxStuck, v);
        if (process.env.TAXI_DUMP && v > (f.phase === 'TAXI_OUT' ? 120 : 60) && !globalThis.__dumped) {
          globalThis.__dumped = true;
          for (const o of s.state.flights.filter((x) => GROUND.has(x.phase))) console.log(`${tag} t=${now.toFixed(0)} ${o.callsign} ${o.id} ${o.phase} hold=${o.isHoldingGround} at ${o.currentTaxiNode} next=${o.taxiPath.join('>')} pos=${o.pos.x.toFixed(0)},${o.pos.y.toFixed(0)} gate=${o.assignedGate} gv=${(o.gspeed??0).toFixed(1)} by=${o.groundBlockerId}`);
        }
        if (v > (f.phase === 'TAXI_OUT' ? 120 : 60)) fail(`${tag} ${f.callsign} 地面卡住超過 ${f.phase === 'TAXI_OUT' ? 120 : 60} 秒（${f.currentTaxiNode}→${f.taxiPath[0]}，t=${now.toFixed(0)}）`);
      } else stuck.delete(f.id);
    }
  }
  stats.arrived += reached.size;
  // 已被指定機門的落地班機，結尾不能停在半路
  for (const f of s.state.flights) if (f.isArrival && f.assignedGate && (f.phase === 'TAXI_IN') && f.waitTimer > 0) fail(`${tag} ${f.callsign} 結尾仍在滑行且有等待計時`);
}
Math.random = realRandom;
if (stats.simReroutes < 40) fail(`C 隨機改路成功次數太少（${stats.simReroutes}），測試沒有真正涵蓋改路`);
console.log(JSON.stringify(stats, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 10) / 10 : v === Infinity ? null : v)));
if (violations.length) { console.log('違規：\n' + violations.join('\n')); process.exit(1); }
console.log('PASS：地圖全可達且不穿越跑道、所有分岔改路合法、多機隨機改路無死鎖無超車無重疊');
