// 物理稽核：跑完整關卡，逐格檢查每架班機的運動是否合乎物理。只讀不改程式。
// 用法：node physics-audit.mjs <repoRoot> [seeds=1,2,3] [strats=expert,competent,random] [dt=0.016667] [scale=1]
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2];
const SEEDS = (process.argv[3] ?? '1,2,3').split(',').map(Number);
const STRATS = (process.argv[4] ?? 'expert,competent,random').split(',');
const RAW_DT = Number(process.argv[5] ?? 1 / 60);
const SCALE = Number(process.argv[6] ?? 1);
const out = mkdtempSync(join(tmpdir(), 'phys-'));
await build({ entryPoints: ['simulation', 'stage1', 'tuning', 'map'].map((n) => join(root, `src/game/${n}.ts`)), bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error' });
const imp = (p) => import(pathToFileURL(join(out, p)).href);
const { AtcSimulation } = await imp('simulation.js');
const { STAGE_1 } = await imp('stage1.js');
const { DEFAULT_TUNING } = await imp('tuning.js');
const map = await imp('map.js');
function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const AIR = new Set(['HOLDING', 'APPROACH', 'FINAL', 'GO_AROUND', 'CLIMB_OUT']);
const GROUNDMOVE = new Set(['TAXI_IN', 'TAXI_OUT', 'PUSHBACK', 'LANDING_ROLL', 'TAKEOFF_ROLL']);
const OVL = +(process.env.OVL ?? 10);
const findings = new Map(); // key -> {count, first, ex}
const lastSeen = new Map();
let curT = 0;
const note = (key, info) => {
  const fid = info.cs ?? info.tag; const lk = key + '|' + fid + '|' + info.tag; const prevT = lastSeen.get(lk); lastSeen.set(lk, curT);
  const newEp = prevT === undefined || curT - prevT > 0.6;
  const e = findings.get(key);
  const sev = info.devDeg ?? info.hrDegPerSec ?? info.d ?? info.spd ?? 0;
  if (e) { if (newEp) e.count++; e.ticks++; if (sev > e.sev) { e.sev = sev; e.worst = info; } e.tags.add(info.tag); }
  else findings.set(key, { count: 1, ticks: 1, first: info, worst: info, sev, tags: new Set([info.tag]) });
};

function pickCmd(kind, rng, s, f, cmds) {
  const en = cmds.filter((c) => c.enabled);
  if (kind === 'random') return en.length && rng() < 0.5 ? en[Math.floor(rng() * en.length)] : undefined;
  const rec = s.state.wind.recommendedRunway; const other = rec === '09' ? '27' : '09';
  if (f.phase === 'HOLDING') return en.find((c) => c.label === `進場 RWY ${rec}`) ?? en.find((c) => c.label === `進場 RWY ${other}`);
  if (f.phase === 'TAXI_WAIT') { const o = en.filter((c) => c.label.startsWith('滑行至')); return o[Math.floor(rng() * o.length)]; }
  if (f.phase === 'HOLD_SHORT') return en.find((c) => c.label.startsWith('核准起飛'));
  if (f.phase === 'READY_DEP') return en.find((c) => /後推/.test(c.label)) ?? en[0];
  if (kind === 'chaos' && f.phase === 'APPROACH' && rng() < 0.02) return en.find((c) => c.label.startsWith('改降'));
  if (kind === 'chaos' && (f.phase === 'APPROACH' || f.phase === 'FINAL') && rng() < 0.01) return en.find((c) => c.label === '緊急重飛');
  return undefined;
}

for (const strat of STRATS) for (const seed of SEEDS) {
  const tag = `${strat}#${seed}`;
  const rng = mulberry32(seed * 101 + strat.length);
  Math.random = mulberry32(seed * 7919 + 13);
  const s = new AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, noFail: true, baseTimeScale: SCALE }, seed);
  const prev = new Map();
  const goAroundCount = new Map();
  let tick = 0;
  for (; tick < 60 / RAW_DT * 260 && !s.state.isVictory; tick++) {
    const now = s.state.elapsedTime;
    if (tick % 12 === 0) {
      if (strat === 'chaos' && rng() < 0.004) s.debugSpawnHolding('B737', rng() < 0.5 ? 'SOS' : 'NONE');
      if (rng() < 0.006) { const w = s.state.wind; w.targetDeg = Math.floor(rng() * 360); w.targetKt = 6 + Math.floor(rng() * 16); }
      for (const f of s.state.flights) {
        if (!['HOLDING', 'READY_DEP', 'HOLD_SHORT', 'TAXI_WAIT', 'APPROACH', 'FINAL'].includes(f.phase)) continue;
        if (f.phase === 'HOLDING' && f.pendingRunway) continue;
        if (f.waitTimer < 0.5 && f.phase !== 'APPROACH' && f.phase !== 'FINAL') continue;
        s.selectFlight(f.id);
        pickCmd(strat, rng, s, f, s.getContextCommands(f))?.onExecute();
      }
    }
    // 事前快照
    const repBefore = JSON.stringify(s.state.report.forcedGoAroundReasons); const volBefore = s.state.stats.goArounds;
    const before = new Map(s.state.flights.map((f) => [f.id, { pos: { ...f.pos }, heading: f.heading, phase: f.phase, alt: f.altitude, assigned: f.assignedRunway }]));
    s.step(RAW_DT);
    const dt = s.state.elapsedTime - now; curT = s.state.elapsedTime;
    if (dt <= 0) continue;
    const here = s.state.flights;
    const repAfter = JSON.stringify(s.state.report.forcedGoAroundReasons); if (repAfter !== repBefore) { const ra = JSON.parse(repAfter), rb = JSON.parse(repBefore); for (const k of Object.keys(ra)) if ((ra[k] ?? 0) !== (rb[k] ?? 0)) { const gf = here.find((f) => f.phase === 'GO_AROUND' && before.get(f.id)?.phase !== 'GO_AROUND'); const occ = here.filter((o) => o !== gf && ['LANDING_ROLL', 'TAKEOFF_ROLL'].includes(o.phase)).map((o) => `${o.callsign}:${o.phase}(滾行${o.phaseTimer.toFixed(1)}s)`); const TH = gf ? map.GROUND_NODES[gf.assignedRunway === '09' ? 'RWY_09_TH' : 'RWY_27_TH'].pos : null; note(`強制重飛 原因=${k} 跑道上=${occ.join(',') || '無'}`, { tag, t: +curT.toFixed(1), cs: gf?.callsign, alt: gf ? +gf.altitude.toFixed(2) : null, distTH: gf ? Math.round(Math.hypot(gf.pos.x - TH.x, gf.pos.y - TH.y)) : null, phaseBefore: gf ? before.get(gf.id)?.phase : null }); } }
    if (process.env.TRACE) { const [tt, cs, t0, t1] = process.env.TRACE.split(':'); if (tt === tag) for (const f of here) if (f.callsign === cs && curT >= +t0 && curT <= +t1 && tick % 6 === 0) { const b = before.get(f.id); const d = b ? Math.hypot(f.pos.x - b.pos.x, f.pos.y - b.pos.y) / dt : 0; console.log(`TRACE t=${curT.toFixed(2)} ${f.phase} pos=(${f.pos.x.toFixed(0)},${f.pos.y.toFixed(0)}) hdg=${(f.heading * 57.3 % 360).toFixed(0)} spd=${d.toFixed(0)} alt=${f.altitude.toFixed(2)} node=${f.currentTaxiNode} path=${f.taxiPath.slice(0,3).join('>')} hold=${f.holdSec.toFixed(1)} st=${f.statusText}`); } }
    for (const f of here) {
      const b = before.get(f.id);
      if (!b) continue;
      const dx = f.pos.x - b.pos.x, dy = f.pos.y - b.pos.y; const d = Math.hypot(dx, dy);
      const sp = d / dt; // px/s
      const dh = angDiff(b.heading, f.heading); const hr = Math.abs(dh) / dt; // rad/s
      const dalt = (f.altitude - b.alt) / dt;
      const where = { tag, t: +now.toFixed(1), cs: f.callsign, ph: `${b.phase}→${f.phase}`, pos: [Math.round(f.pos.x), Math.round(f.pos.y)], spd: +sp.toFixed(0), hdgDeg: +(f.heading * 57.3).toFixed(0) };
      const key = (k) => `${k} @${f.phase}${b.phase !== f.phase ? '(轉換 ' + b.phase + '→' + f.phase + ')' : ''}`;
      // 1 瞬移
      const phaseChange = b.phase !== f.phase;
      const lim = f.phase === 'CLIMB_OUT' ? 200 : AIR.has(f.phase) ? 140 : (GROUNDMOVE.has(f.phase) || (phaseChange && GROUNDMOVE.has(b.phase))) ? 200 : 5;
      if (f.phase !== 'RADAR_INBOUND' && b.phase !== 'RADAR_INBOUND' && sp > lim) note(key('瞬移/超速'), { ...where, d: +d.toFixed(1) });
      // 2 速度方向 vs 機頭（倒飛/倒退/橫滑）：用位移向量與機頭角
      if (sp > 8 && f.phase !== 'RADAR_INBOUND' && b.phase !== 'RADAR_INBOUND' && f.phase !== 'HOLD_SHORT') {
        const mv = Math.atan2(dy, dx);
        const dev = Math.abs(angDiff(f.heading, mv));
        if (dev > Math.PI / 2) note(key('倒飛/倒退（移動方向與機頭>90°）'), { ...where, devDeg: +(dev * 57.3).toFixed(0) });
        else if (dev > 0.6) note(key('橫滑（移動方向與機頭差>34°）'), { ...where, devDeg: +(dev * 57.3).toFixed(0) });
      }
      // 3 轉向速率
      const hrLim = AIR.has(f.phase) ? 3.2 : 12; // 程式內轉彎率上限 3 rad/s，飽和不算違規
      if (hr > hrLim && f.phase !== 'RADAR_INBOUND' && b.phase !== 'RADAR_INBOUND') note(key(`轉向過快 >${hrLim} rad/s`), { ...where, hrDegPerSec: +(hr * 57.3).toFixed(0), dh: +(dh * 57.3).toFixed(0) });
      // 4 地面滑行中停頓（在滑行道/跑道滾行上速度掉到 0 但不是被禮讓）
      if ((f.phase === 'LANDING_ROLL' || f.phase === 'TAKEOFF_ROLL') && sp < 1 && !f.abortRoll) note(key('跑道滾行速度為 0（停頓）'), where);
      // 5 空中停住
      if (AIR.has(f.phase) && f.phase !== 'HOLDING' && sp < 3 && b.phase === f.phase) note(key('空中速度近 0（懸停）'), where);
      // 6 進場中高度上升
      if ((f.phase === 'APPROACH' || f.phase === 'FINAL') && b.phase === f.phase && dalt > 0.02) note(key('進場途中高度上升（進場時爬升）'), { ...where, dalt: +dalt.toFixed(3), alt: +f.altitude.toFixed(2) });
      // 7 高度跳變
      if (Math.abs(f.altitude - b.alt) > 0.08) note(key('高度瞬間跳變'), { ...where, from: +b.alt.toFixed(2), to: +f.altitude.toFixed(2) });
      // 8 重飛事件
      if (b.phase !== 'GO_AROUND' && f.phase === 'GO_AROUND') {
        const others = here.filter((o) => o.id !== f.id);
        const onRwy = others.filter((o) => ['LANDING_ROLL', 'TAKEOFF_ROLL'].includes(o.phase)).map((o) => `${o.callsign}:${o.phase}`);
        note(`重飛觸發 原因=${f.statusText} 跑道上=${onRwy.join(',') || '無'}`, { ...where, assigned: f.assignedRunway });
        goAroundCount.set(f.id, { t: now, pos: { ...b.pos }, hdg: b.heading, startHdg: f.heading, cum: 0 });
      }
      // 重飛路徑：累積轉向
      const ga = goAroundCount.get(f.id);
      if (ga && f.phase === 'GO_AROUND') {
        ga.cum += dh; ga.maxCum = Math.max(ga.maxCum ?? 0, Math.abs(ga.cum)); ga.dur = now - ga.t;
        const hdgFromStart = Math.abs(angDiff(ga.hdg, f.heading));
        ga.maxFromStart = Math.max(ga.maxFromStart ?? 0, hdgFromStart);
      }
      if (ga && b.phase === 'GO_AROUND' && f.phase !== 'GO_AROUND') {
        note(`重飛完整軌跡：最大累積轉向 ${Math.round((ga.maxCum ?? 0) * 57.3)}°、離拉起前航向最大偏離 ${Math.round((ga.maxFromStart ?? 0) * 57.3)}°`, { tag, t: +ga.t.toFixed(0), cs: f.callsign, dur: +ga.dur.toFixed(1), maxFromStartDeg: Math.round((ga.maxFromStart ?? 0) * 57.3) });
        goAroundCount.delete(f.id);
      }
      // 9 加速度突變（地面/空中速度驟變）
      const pv = prev.get(f.id);
      if (pv && !phaseChange && pv.phase === f.phase && !pv.changed) {
        const acc = Math.abs(sp - pv.sp) / dt;
        if (acc > 1500 && sp < 400 && pv.sp < 400) note(key('速度驟變（加速度>1500 px/s²）'), { ...where, from: +pv.sp.toFixed(0), to: +sp.toFixed(0) });
      }
      if (pv && phaseChange && GROUNDMOVE.has(f.phase) && GROUNDMOVE.has(b.phase)) {
        const dv = Math.abs(sp - pv.sp); if (dv > 25) note(key('階段銜接速度不連續'), { ...where, from: +pv.sp.toFixed(0), to: +sp.toFixed(0) });
      }
      prev.set(f.id, { sp, phase: f.phase, changed: phaseChange });
    }
    // 兩機同時佔用跑道
    const onR = here.filter((f) => ['LANDING_ROLL', 'TAKEOFF_ROLL'].includes(f.phase));
    if (onR.length > 1) note('兩機同時在跑道滾行', { tag, t: +now.toFixed(1), cs: onR.map((f) => f.callsign + ':' + f.phase).join(' / ') });
    // 兩機（含空中）穿越：距離過近
    for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
      const a = here[i], c = here[j];
      if (a.phase === 'RADAR_INBOUND' || c.phase === 'RADAR_INBOUND') continue;
      const d = Math.hypot(a.pos.x - c.pos.x, a.pos.y - c.pos.y);
      const aAir = AIR.has(a.phase), cAir = AIR.has(c.phase);
      if (aAir && cAir && d < OVL && a.altitude > 0.3 && c.altitude > 0.3) note(`空中兩機重疊 <${OVL}px（${[a.phase, c.phase].sort().join(' vs ')}）`, { tag, t: +now.toFixed(1), cs: `${a.callsign}:${a.phase}/${c.callsign}:${c.phase}`, d: +d.toFixed(1) });
      if (!aAir && !cAir && d < 6 && !['TURNAROUND', 'READY_DEP', 'HOLD_SHORT'].includes(a.phase) && !['TURNAROUND', 'READY_DEP', 'HOLD_SHORT'].includes(c.phase)) note('地面兩機重疊 <6px', { tag, t: +now.toFixed(1), cs: `${a.callsign}:${a.phase}/${c.callsign}:${c.phase}`, d: +d.toFixed(1) });
      // 飛機降落/滾行 vs 起飛滾行在同一跑道：落地機的位置與在滾行機太近
      if ((a.phase === 'FINAL' && ['LANDING_ROLL', 'TAKEOFF_ROLL'].includes(c.phase) || c.phase === 'FINAL' && ['LANDING_ROLL', 'TAKEOFF_ROLL'].includes(a.phase)) && d < 40) note('FINAL 機與跑道上滾行機距離 <40px（跑道衝突未即時處理）', { tag, t: +now.toFixed(1), cs: `${a.callsign}:${a.phase}/${c.callsign}:${c.phase}`, d: +d.toFixed(1) });
    }
  }
}
const rows = [...findings.entries()].sort((a, b) => b[1].count - a[1].count);
for (const [k, v] of rows) console.log(`[${v.count}次/${v.ticks}格/${v.tags.size}局] ${k}\n     首例：${JSON.stringify(v.first)}\n     最嚴重：${JSON.stringify(v.worst)}`);
console.log('\n總類別', rows.length);
