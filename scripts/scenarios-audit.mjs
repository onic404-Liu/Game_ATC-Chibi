// 第 2 輪：受控情境（空中航路、重飛、衝突優先權）。輸出 JSON 軌跡 + 指標。
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2]; const outFile = process.argv[3] ?? '/tmp/scen.json';
const out = mkdtempSync(join(tmpdir(), 'scen-'));
await build({ entryPoints: ['simulation', 'stage1', 'tuning', 'map'].map((n) => join(root, `src/game/${n}.ts`)), bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error' });
const imp = (p) => import(pathToFileURL(join(out, p)).href);
const { AtcSimulation } = await imp('simulation.js'); const { STAGE_1 } = await imp('stage1.js'); const { DEFAULT_TUNING } = await imp('tuning.js'); const map = await imp('map.js');
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const DT = 1 / 60;
function mk(over = {}) { const s = new AtcSimulation({ ...STAGE_1, spawns: [], events: [], duration: 99999 }, {}, { ...DEFAULT_TUNING, noFail: true, stageDurationSec: 9999, ...over }, 7); s.state.flights = []; s.state.wind.directionDeg = 270; s.state.wind.targetDeg = 270; s.state.wind.speedKt = 0; s.state.wind.targetKt = 0; return s; }
const cmd = (s, f, label) => { s.selectFlight(f.id); const c = s.getContextCommands(f).find((x) => x.label === label); if (!c || !c.enabled) throw new Error(`no cmd ${label}: ${s.getContextCommands(f).map((x) => x.label + (x.enabled ? '' : '(off)')).join('|')}`); c.onExecute(); };
// 記錄器
function rec(s) { const R = new Map(); return { R, tick() { for (const f of s.state.flights) { if (!R.has(f.id)) R.set(f.id, { cs: f.callsign, pts: [] }); R.get(f.id).pts.push([+s.state.elapsedTime.toFixed(3), +f.pos.x.toFixed(2), +f.pos.y.toFixed(2), +f.heading.toFixed(4), +f.altitude.toFixed(3), f.phase]); } } }; }
function metrics(pts, phases) {
  let maxBack = 0, maxHr = 0, maxJump = 0, cumTurn = 0, hover = 0, maxAcc = 0, crab = 0; let prevSp = null; const sel = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]; if (phases && !phases.includes(b[5])) continue; const dt = b[0] - a[0]; if (dt <= 0) continue;
    const d = Math.hypot(b[1] - a[1], b[2] - a[2]); const sp = d / dt; const dh = angDiff(a[3], b[3]);
    if (sp > 6) { const dev = Math.abs(angDiff(b[3], Math.atan2(b[2] - a[2], b[1] - a[1]))); maxBack = Math.max(maxBack, dev); if (dev > 0.6) crab += dt; }
    maxHr = Math.max(maxHr, Math.abs(dh) / dt); cumTurn += Math.abs(dh); maxJump = Math.max(maxJump, d); if (sp < 3) hover += dt; if (prevSp !== null) maxAcc = Math.max(maxAcc, Math.abs(sp - prevSp) / dt); prevSp = sp;
  }
  return { maxBackDeg: Math.round(maxBack * 57.3), maxTurnRateDegS: Math.round(maxHr * 57.3), totalTurnDeg: Math.round(cumTurn * 57.3), maxStepPx: +maxJump.toFixed(1), hoverSec: +hover.toFixed(1), maxAccelPxS2: Math.round(maxAcc), slideSec: +crab.toFixed(1) };
}
const results = [];
const add = (name, s, R, extra = {}) => { const o = { name, flights: {}, ...extra }; for (const [id, v] of R) o.flights[v.cs] = { pts: v.pts.filter((_, i) => i % 3 === 0), metrics: { all: metrics(v.pts), air: metrics(v.pts, ['APPROACH', 'FINAL', 'GO_AROUND', 'HOLDING']), ga: metrics(v.pts, ['GO_AROUND']), appr: metrics(v.pts, ['APPROACH', 'FINAL']) } }; results.push(o); return o; };

// ── A：單機正常進場（兩條跑道），含落地滾行與滑入機門 ──
for (const rw of ['09', '27']) {
  const s = mk(); s.debugSpawnHolding('B737'); const f = s.state.flights[0]; const r = rec(s);
  cmd(s, f, `進場 RWY ${rw}`);
  let t = 0; while (t++ < 60 * 200 && f.phase !== 'TAXI_WAIT') { s.step(DT); r.tick(); }
  const o = add(`A 正常進場 RWY ${rw}`, s, r.R, { endPhase: f.phase });
}
// ── B：重飛（強制：FINAL 時叫它重飛；自願：進場途中各點）──
for (const rw of ['09', '27']) {
  for (const frac of [0.1, 0.3, 0.5, 0.7, 0.85, 0.95]) {
    const s = mk(); s.debugSpawnHolding('B737'); const f = s.state.flights[0]; const r = rec(s);
    cmd(s, f, `進場 RWY ${rw}`);
    // 估整條進場路程 ≈ 跑到 phase=APPROACH 後依剩餘航點長度比例觸發
    let t = 0, total = null, triggered = false;
    while (t++ < 60 * 200) {
      s.step(DT); r.tick();
      if ((f.phase === 'APPROACH' || f.phase === 'FINAL') && total === null) { total = 1; var rem0 = (() => { let tot = 0, cur = f.pos; for (const w of f.waypoints) { tot += Math.hypot(w.x - cur.x, w.y - cur.y); cur = w; } return tot; })(); }
      if (total !== null && !triggered) { let rem = 0, cur = f.pos; for (const w of f.waypoints) { rem += Math.hypot(w.x - cur.x, w.y - cur.y); cur = w; } if (rem <= rem0 * (1 - frac)) { triggered = true; cmd(s, f, '緊急重飛'); } }
      if (triggered && f.phase === 'HOLDING') { for (let k = 0; k < 60 * 15; k++) { s.step(DT); r.tick(); } break; }
    }
    add(`B 自願重飛 RWY ${rw} 進場完成 ${Math.round(frac * 100)}%`, s, r.R, { endPhase: f.phase });
  }
}
// ── C：進場中改降另一條跑道 ──
for (const [from, to] of [['09', '27'], ['27', '09']]) for (const frac of [0.2, 0.5, 0.8]) {
  const s = mk(); s.debugSpawnHolding('B737'); const f = s.state.flights[0]; const r = rec(s); cmd(s, f, `進場 RWY ${from}`);
  let t = 0, trig = false, rem0 = 0;
  while (t++ < 60 * 200) { s.step(DT); r.tick();
    if (f.phase === 'APPROACH' && !rem0) { let tot = 0, cur = f.pos; for (const w of f.waypoints) { tot += Math.hypot(w.x - cur.x, w.y - cur.y); cur = w; } rem0 = tot; }
    if (rem0 && !trig && f.phase === 'APPROACH') { let rem = 0, cur = f.pos; for (const w of f.waypoints) { rem += Math.hypot(w.x - cur.x, w.y - cur.y); cur = w; } if (rem <= rem0 * (1 - frac)) { trig = true; cmd(s, f, `改降 RWY ${to}`); } }
    if (trig && f.phase === 'HOLDING' && !f.pendingRunway) { cmd(s, f, `進場 RWY ${to}`); trig = 'again'; }
    if (trig === 'again' && (f.phase === 'LANDING_ROLL' )) { for (let k = 0; k < 60 * 5; k++) { s.step(DT); r.tick(); } break; }
  }
  add(`C 進場 ${from} 改降 ${to}（進場 ${Math.round(frac * 100)}%）`, s, r.R, { endPhase: f.phase });
}
// ── D：衝突優先權 ──
function setupFinalArrival(rw, distPx) { // 讓一架班機在 FINAL 距跑道頭 distPx
  const s = mk(); s.debugSpawnHolding('B737'); const a = s.state.flights[0]; cmd(s, a, `進場 RWY ${rw}`); return { s, a };
}
// D1：起飛班機已放行滾行時，進場機接近 → 進場機取消？
for (const rw of ['09', '27']) for (const clearAt of [260, 160, 100, 50, 20]) {
  const s = mk(); s.debugSpawnHolding('B737'); const a = s.state.flights[0]; const r = rec(s); cmd(s, a, `進場 RWY ${rw}`);
  s.debugSpawnTakeoffReady('B737'); const d = s.state.flights.find((x) => x !== a);
  d.assignedRunway = rw; // 同跑道同向起降
  const TH = map.GROUND_NODES[rw === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos;
  let t = 0, cleared = false; const log = [];
  while (t++ < 60 * 200) {
    s.step(DT); r.tick();
    const dist = Math.hypot(a.pos.x - TH.x, a.pos.y - TH.y);
    if (!cleared && (a.phase === 'FINAL' || a.phase === 'APPROACH') && dist <= clearAt && d.phase === 'HOLD_SHORT') { try { cmd(s, d, `核准起飛 RWY ${rw}`); cleared = true; log.push(`t=${s.state.elapsedTime.toFixed(1)} 放行起飛時 進場機距跑道頭 ${dist.toFixed(0)}px alt=${a.altitude.toFixed(2)} 階段=${a.phase}`); } catch (e) { log.push('無法放行: ' + e.message.slice(0, 60)); cleared = true; } }
    if (a.phase === 'GO_AROUND' && !log.some((x) => x.startsWith('進場機重飛'))) log.push(`進場機重飛 t=${s.state.elapsedTime.toFixed(1)} 距跑道頭 ${dist.toFixed(0)}px alt=${a.altitude.toFixed(2)} 起飛機階段=${d.phase}`);
    if (d.phase === 'CLIMB_OUT' && ['HOLDING', 'LANDING_ROLL', 'GO_AROUND'].includes(a.phase) ) { for (let k = 0; k < 60 * 12; k++) { s.step(DT); r.tick(); } break; }
    if (d.phase === 'TAKEOFF_ROLL' && a.phase === 'LANDING_ROLL') log.push('!! 兩機同在跑道滾行');
  }
  add(`D1 同向 RWY ${rw}：進場機距頭 ${clearAt}px 時放行起飛`, s, r.R, { log, endPhases: `${a.phase}/${d.phase}` });
}
// D2：反向（進場 09、起飛 27，或相反）
for (const [ar, dr] of [['09', '27'], ['27', '09']]) for (const clearAt of [260, 100, 30]) {
  const s = mk(); s.debugSpawnHolding('B737'); const a = s.state.flights[0]; const r = rec(s); cmd(s, a, `進場 RWY ${ar}`);
  s.debugSpawnTakeoffReady('B737'); const d = s.state.flights.find((x) => x !== a); d.assignedRunway = dr;
  const TH = map.GROUND_NODES[ar === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos; let t = 0, cleared = false; const log = [];
  while (t++ < 60 * 160) { s.step(DT); r.tick(); const dist = Math.hypot(a.pos.x - TH.x, a.pos.y - TH.y);
    if (!cleared && (a.phase === 'FINAL' || a.phase === 'APPROACH') && dist <= clearAt && d.phase === 'HOLD_SHORT') { try { cmd(s, d, `核准起飛 RWY ${dr}`); log.push(`放行反向起飛時 進場機距頭 ${dist.toFixed(0)}px`); } catch (e) { log.push('無法放行'); } cleared = true; }
    if (a.phase === 'GO_AROUND' && !log.some((x) => x.startsWith('進場機重飛'))) log.push(`進場機重飛 t=${s.state.elapsedTime.toFixed(1)} 距頭 ${dist.toFixed(0)}px alt=${a.altitude.toFixed(2)} 起飛機=${d.phase}`);
    if (d.phase === 'CLIMB_OUT' && a.phase !== 'APPROACH' && a.phase !== 'FINAL') { for (let k = 0; k < 60 * 10; k++) { s.step(DT); r.tick(); } break; } }
  add(`D2 反向：進場 ${ar}、起飛 ${dr}，進場機距頭 ${clearAt}px 時放行`, s, r.R, { log, endPhases: `${a.phase}/${d.phase}` });
}
// D3：兩架進場機同時指派相反兩端（對頭進場）
{ const s = mk(); s.debugSpawnHolding('B737'); s.debugSpawnHolding('B737'); const [a, b] = s.state.flights; const r = rec(s); cmd(s, a, '進場 RWY 09'); cmd(s, b, '進場 RWY 27');
  let t = 0, minD = 1e9; const log = []; let seenGA = {};
  while (t++ < 60 * 220) { s.step(DT); r.tick(); const air = [a, b].filter((x) => ['APPROACH', 'FINAL', 'LANDING_ROLL', 'GO_AROUND'].includes(x.phase)); if (air.length === 2) { minD = Math.min(minD, Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)); }
    for (const x of [a, b]) if (x.phase === 'GO_AROUND' && !seenGA[x.id]) { seenGA[x.id] = 1; log.push(`${x.callsign} 重飛 t=${s.state.elapsedTime.toFixed(1)} 另一機=${(x === a ? b : a).phase}`); }
    if ([a, b].every((x) => ['TAXI_WAIT', 'HOLDING'].includes(x.phase)) && t > 60 * 60) break; }
  add('D3 兩機同時降落相反兩端（09 與 27）', s, r.R, { log, minDistPx: +minD.toFixed(1), endPhases: `${a.phase}/${b.phase}` }); }
// D4：同向兩機緊接（後機被迫重飛的是誰）
{ const s = mk(); for (let i = 0; i < 3; i++) s.debugSpawnHolding('B737'); const fs = [...s.state.flights]; const r = rec(s); for (const f of fs) cmd(s, f, '進場 RWY 09'); for (const f of fs) f.speedMode = 'NORMAL'; fs[2].speedMode = 'FAST';
  let t = 0; const log = []; const seen = {}; let minD = 1e9;
  while (t++ < 60 * 260) { s.step(DT); r.tick(); for (const x of fs) { if (x.phase === 'GO_AROUND' && !seen[x.id]) { seen[x.id] = 1; log.push(`${x.callsign} 重飛 t=${s.state.elapsedTime.toFixed(1)} 距跑道頭 ${Math.hypot(x.pos.x - map.GROUND_NODES.RWY_09_TH.pos.x, x.pos.y - map.GROUND_NODES.RWY_09_TH.pos.y).toFixed(0)}px 其餘=${fs.filter((o) => o !== x).map((o) => o.callsign + ':' + o.phase).join(',')}`); } }
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (['APPROACH', 'FINAL'].includes(fs[i].phase) && ['APPROACH', 'FINAL'].includes(fs[j].phase)) minD = Math.min(minD, Math.hypot(fs[i].pos.x - fs[j].pos.x, fs[i].pos.y - fs[j].pos.y)); }
  add('D4 三機連續進場 09（一架加速）', s, r.R, { log, minApproachDist: +minD.toFixed(1) }); }
writeFileSync(outFile, JSON.stringify(results));
for (const o of results) { const fl = Object.entries(o.flights); console.log(`\n■ ${o.name} ${o.endPhase ?? o.endPhases ?? ''}`); if (o.log) for (const l of o.log) console.log('   ', l); if (o.minDistPx !== undefined) console.log('    最小距離', o.minDistPx); if (o.minApproachDist !== undefined) console.log('    進場機最小間距', o.minApproachDist);
  for (const [cs, v] of fl) { const m = v.metrics; console.log(`    ${cs} 空中: 倒飛角max ${m.air.maxBackDeg}° 橫滑 ${m.air.slideSec}s 轉向率max ${m.air.maxTurnRateDegS}°/s 單格位移max ${m.air.maxStepPx}px 懸停 ${m.air.hoverSec}s | 重飛段: 倒飛角 ${m.ga.maxBackDeg}° 轉向率 ${m.ga.maxTurnRateDegS}°/s 累積轉 ${m.ga.totalTurnDeg}° 懸停 ${m.ga.hoverSec}s 橫滑 ${m.ga.slideSec}s`); } }
