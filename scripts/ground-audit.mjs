// 第 3 輪：地面全流程（落地滾行→滑入→整備→後推→滑出→待命→起飛滾行→爬升；中止起飛；迎面對頭）。輸出逐段速度/航向/位移表。
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2]; const outFile = process.argv[3] ?? '/tmp/ground.json';
const out = mkdtempSync(join(tmpdir(), 'gnd-'));
await build({ entryPoints: ['simulation', 'stage1', 'tuning', 'map'].map((n) => join(root, `src/game/${n}.ts`)), bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error' });
const imp = (p) => import(pathToFileURL(join(out, p)).href);
const { AtcSimulation } = await imp('simulation.js'); const { STAGE_1 } = await imp('stage1.js'); const { DEFAULT_TUNING } = await imp('tuning.js'); const map = await imp('map.js');
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const DT = 1 / 60;
function mk() { const s = new AtcSimulation({ ...STAGE_1, spawns: [], events: [], duration: 99999 }, {}, { ...DEFAULT_TUNING, noFail: true }, 7); s.state.flights = []; const w = s.state.wind; w.directionDeg = w.targetDeg = 270; w.speedKt = w.targetKt = 0; return s; }
const cmd = (s, f, label) => { s.selectFlight(f.id); const c = s.getContextCommands(f).find((x) => x.label.startsWith(label)); if (!c || !c.enabled) throw new Error(`no cmd ${label}: ${s.getContextCommands(f).map((x) => x.label + (x.enabled ? '' : '(off)')).join('|')}`); c.onExecute(); };
function track(s, f, until, maxSec = 400) {
  const pts = []; let prev = null; const events = []; let n = 0;
  while (n++ < 60 * maxSec) {
    const before = { pos: { ...f.pos }, h: f.heading, ph: f.phase }; s.step(DT);
    const d = Math.hypot(f.pos.x - before.pos.x, f.pos.y - before.pos.y); const sp = d / DT; const mv = Math.atan2(f.pos.y - before.pos.y, f.pos.x - before.pos.x);
    pts.push({ t: +s.state.elapsedTime.toFixed(2), ph: f.phase, x: f.pos.x, y: f.pos.y, h: f.heading, sp, dev: sp > 5 ? Math.abs(angDiff(f.heading, mv)) : 0, hr: Math.abs(angDiff(before.h, f.heading)) / DT, alt: f.altitude, node: f.currentTaxiNode });
    if (until(f)) break;
  }
  return pts;
}
function summarize(pts) { // 依階段分段
  const segs = []; let cur = null;
  for (const p of pts) { if (!cur || cur.ph !== p.ph) { cur = { ph: p.ph, t0: p.t, t1: p.t, n: 0, spMax: 0, spMin: 1e9, devMax: 0, hrMax: 0, stepMax: 0, first: p, stopSec: 0, last: p }; segs.push(cur); } cur.t1 = p.t; cur.n++; cur.spMax = Math.max(cur.spMax, p.sp); cur.spMin = Math.min(cur.spMin, p.sp); cur.devMax = Math.max(cur.devMax, p.dev); cur.hrMax = Math.max(cur.hrMax, p.hr); cur.stepMax = Math.max(cur.stepMax, p.sp * DT); if (p.sp < 1) cur.stopSec += DT; cur.last = p; }
  return segs.map((c) => `${c.ph.padEnd(13)} t=${c.t0.toFixed(1)}~${c.t1.toFixed(1)} 速度 ${c.spMin.toFixed(0)}~${c.spMax.toFixed(0)}px/s 靜止 ${c.stopSec.toFixed(1)}s 機頭偏離移動方向最大 ${Math.round(c.devMax * 57.3)}° 轉向率最大 ${Math.round(c.hrMax * 57.3)}°/s 單格位移最大 ${c.stepMax.toFixed(1)}px 起點(${c.first.x.toFixed(0)},${c.first.y.toFixed(0)}) 終點(${c.last.x.toFixed(0)},${c.last.y.toFixed(0)})`);
}
const all = {};
// G1：完整一輪 落地→滑入→整備→後推→滑出→待命→起飛→離場
for (const rw of ['09', '27']) {
  const s = mk(); s.debugSpawnHolding('B737'); const f = s.state.flights[0]; cmd(s, f, `進場 RWY ${rw}`);
  let pts = [];
  pts = pts.concat(track(s, f, (x) => x.phase === 'TAXI_WAIT'));
  cmd(s, f, '滑行至 G2'); pts = pts.concat(track(s, f, (x) => x.phase === 'READY_DEP'));
  cmd(s, f, rw === '09' ? '後推滑行 RWY 09' : '後推滑行 RWY 27'); pts = pts.concat(track(s, f, (x) => x.phase === 'HOLD_SHORT'));
  cmd(s, f, '核准起飛'); pts = pts.concat(track(s, f, (x) => x.phase === 'COMPLETED' || x.pos.y < -60 || x.pos.x < -80 || x.pos.x > 1280));
  // 補充：取得 phase 邊界資料
  const lines = summarize(pts); console.log(`\n■ G1 完整地面流程（落地 RWY ${rw}）`); for (const l of lines) console.log('  ', l);
  // 銜接點：每個階段邊界前後 速度、航向變化、位移
  console.log('   -- 階段銜接 --'); for (let i = 1; i < pts.length; i++) if (pts[i].ph !== pts[i - 1].ph) { const a = pts[i - 1], b = pts[i]; console.log(`   ${a.ph}→${b.ph}: 前速 ${a.sp.toFixed(0)} 後速 ${b.sp.toFixed(0)} px/s、一格位移 ${(Math.hypot(b.x - a.x, b.y - a.y)).toFixed(1)}px、機頭變化 ${Math.round(Math.abs(angDiff(a.h, b.h)) * 57.3)}°、高度 ${a.alt.toFixed(2)}→${b.alt.toFixed(2)}`); }
  all[`G1_${rw}`] = pts.filter((_, i) => i % 3 === 0);
}
// G2：後機被出口堵住：連續兩架落地，第一架停在等待點不給機門
{ const s = mk(); s.debugSpawnHolding('B737'); s.debugSpawnHolding('B737'); const [a, b] = s.state.flights; cmd(s, a, '進場 RWY 09'); cmd(s, b, '進場 RWY 09');
  const pts = []; let n = 0; let stopOnRunway = 0, firstStop = null;
  while (n++ < 60 * 200 && b.phase !== 'TAXI_WAIT' && b.phase !== 'TAXI_IN') { const bp = { ...b.pos }; s.step(DT); const sp = Math.hypot(b.pos.x - bp.x, b.pos.y - bp.y) / DT; if (b.phase === 'LANDING_ROLL' && sp < 1) { stopOnRunway += DT; firstStop ??= s.state.elapsedTime; } }
  console.log(`\n■ G2 第二架被出口堵住：在跑道上靜止 ${stopOnRunway.toFixed(1)}s（首次 t=${firstStop?.toFixed?.(1)}），階段=${b.phase}，第一架=${a.phase}`); }
// G3：迎面對頭掉頭：一架滑入、一架滑出相向於 A 滑行道
{ const s = mk(); s.debugSpawnHolding('B737'); const a = s.state.flights[0]; cmd(s, a, '進場 RWY 09'); let n = 0; while (n++ < 60 * 100 && a.phase !== 'TAXI_WAIT') s.step(DT); cmd(s, a, '滑行至 G4');
  // 放一架離場機在 G1 後推往 09
  s.debugSpawnTakeoffReady('B737'); const d = s.state.flights.find((x) => x !== a);
  // 把離場機放到 G3 起 TAXI_OUT，朝 HOLD_27（與滑入機對向）
  d.phase = 'TAXI_OUT'; d.assignedRunway = '27'; d.currentTaxiNode = 'TX_G1'; d.pos = { ...map.GROUND_NODES.TX_G1.pos }; d.taxiPath = map.findGroundPath('TX_G1', 'HOLD_27').slice(1); d.taxiTargetNode = 'HOLD_27'; d.assignedGate = null;
  const pts = []; n = 0; while (n++ < 60 * 100 && (a.phase === 'TAXI_IN' || n < 60) ) { const ba = { ...a.pos }, bd = { ...d.pos }; s.step(DT); pts.push({ t: s.state.elapsedTime, a: { ...a.pos, h: a.heading, ph: a.phase, sp: Math.hypot(a.pos.x - ba.x, a.pos.y - ba.y) / DT, dev: 0 }, d: { ...d.pos, h: d.heading, ph: d.phase, sp: Math.hypot(d.pos.x - bd.x, d.pos.y - bd.y) / DT } }); }
  // 找倒退：移動方向與機頭 >90°
  let rev = { a: 0, d: 0 }; for (let i = 1; i < pts.length; i++) for (const k of ['a', 'd']) { const p = pts[i][k], q = pts[i - 1][k]; const sp = Math.hypot(p.x - q.x, p.y - q.y) / DT; if (sp > 8 && Math.abs(angDiff(p.h, Math.atan2(p.y - q.y, p.x - q.x))) > Math.PI / 2) rev[k] += DT; }
  console.log(`\n■ G3 滑行道迎面對頭：滑入機倒退 ${rev.a.toFixed(2)}s、滑出機倒退 ${rev.d.toFixed(2)}s；滑入機最終 ${a.phase}，滑出機 ${d.phase}`); }
// G4：中止起飛（順風）→ 煞停 → 轉出口
for (const rw of ['09', '27']) {
  const s = mk(); s.debugSpawnTakeoffReady('B737'); const f = s.state.flights[0]; f.assignedRunway = rw; cmd(s, f, '核准起飛'); f.takeoffAbortAt = 0.55;
  const pts = track(s, f, (x) => x.phase === 'HOLD_SHORT' || x.phase === 'CLIMB_OUT', 120);
  console.log(`\n■ G4 中止起飛 RWY ${rw}`); for (const l of summarize(pts)) console.log('  ', l);
  const stop = pts.filter((p) => p.ph === 'TAKEOFF_ROLL' && p.sp < 1); console.log(`   跑道上靜止 ${(stop.length * DT).toFixed(1)}s`);
  let rv = 0; for (const p of pts) if (p.sp > 8 && p.dev > Math.PI / 2) rv += DT; console.log(`   倒退（移動方向與機頭>90°）${rv.toFixed(2)}s`);
  for (let i = 1; i < pts.length; i++) if (pts[i].ph !== pts[i - 1].ph) { const a = pts[i - 1], b = pts[i]; console.log(`   ${a.ph}→${b.ph}: 前速 ${a.sp.toFixed(0)} 後速 ${b.sp.toFixed(0)}、一格位移 ${Math.hypot(b.x - a.x, b.y - a.y).toFixed(1)}px、機頭變化 ${Math.round(Math.abs(angDiff(a.h, b.h)) * 57.3)}°`); }
  all[`G4_${rw}`] = pts.filter((_, i) => i % 3 === 0);
}
writeFileSync(outFile, JSON.stringify(all));
