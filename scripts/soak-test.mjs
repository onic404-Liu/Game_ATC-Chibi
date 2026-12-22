// 長時間無頭浸泡測試：多種隨機種子與玩家策略跑完整 Stage 1，檢查
//  死鎖（班機在不需要玩家的階段停滯過久）、重疊／超車、NaN、例外與 console 錯誤。
// 同時回報各策略的得分／壓力，供難度評估（node scripts/soak-test.mjs [--eval]）。
// 用法：node scripts/soak-test.mjs         任何違規會列出並以 exit 1 結束
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'soak-'));
await build({
  entryPoints: ['simulation', 'stage1', 'stages', 'tuning', 'map', 'punctuality'].map((n) => join(root, `src/game/${n}.ts`)).concat([join(root, 'src/game/review.ts')]),
  bundle: true, format: 'esm', platform: 'node', outdir: out, outbase: join(root, 'src/game'), logLevel: 'error',
});
await build({ entryPoints: [join(root, 'src/theme/spaceStages.ts')], bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error' });
const imp = (p) => import(pathToFileURL(join(out, p)).href);
const { SPACE_STAGE_1, SPACE_STAGE_2 } = await imp('spaceStages.js');
const { AtcSimulation } = await imp('simulation.js');
const { STAGES } = await imp('stages.js');
const STAGE = [...STAGES, SPACE_STAGE_1, SPACE_STAGE_2].find((x) => x.id === Number(process.env.STAGE ?? 1));
if (!STAGE) throw new Error(`沒有 STAGE=${process.env.STAGE} 這一關`);
const { DEFAULT_TUNING } = await imp('tuning.js');
const { buildReview } = await imp('review.js');
const { computePunctuality } = await imp('punctuality.js');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const realRandom = Math.random;
const consoleErrors = [];
const origErr = console.error, origWarn = console.warn;
console.error = (...a) => { consoleErrors.push(a.join(' ')); };
console.warn = (...a) => { consoleErrors.push('warn: ' + a.join(' ')); };

const violations = [];
const dumpGround = (s, tag) => {
  if (!process.env.DUMP) return;
  console.log(`--- DUMP ${tag} t=${s.state.elapsedTime.toFixed(1)}`);
  for (const g of s.state.flights.filter((x) => ['TAXI_IN', 'TAXI_WAIT', 'TAXI_OUT', 'PUSHBACK', 'HOLD_SHORT', 'LINE_UP', 'TURNAROUND', 'READY_DEP', 'LANDING_ROLL', 'TAKEOFF_ROLL'].includes(x.phase)))
    console.log(g.callsign, g.phase, 'rwy', g.assignedRunway, 'gate', g.assignedGate, 'node', g.currentTaxiNode, 'path', g.taxiPath.join(','), 'hold', g.isHoldingGround, g.holdSec.toFixed(0), 'vac', g.vacatingRunway, 'pos', Math.round(g.pos.x), Math.round(g.pos.y), 'tgt', g.taxiTargetNode);
};
const IDLE_SEC = Number(process.env.IDLE_SEC ?? 12);
const CYCLE_SEC = Number(process.env.CYCLE_SEC ?? 15);
const fail = (m) => { if (violations.length < 60 && !violations.includes(m)) violations.push(m); };
const GATES_COLOR = { CRN: 'G1', BLU: 'G2', GRN: 'G3', RBW: 'G4' };
const GROUND = new Set(['TAXI_IN', 'TAXI_WAIT', 'TAXI_OUT', 'PUSHBACK', 'HOLD_SHORT']);
// 不需要玩家動作、不該停滯的階段（秒）。HOLD_SHORT/TAXI_WAIT/READY_DEP/HOLDING 要玩家動作，用策略延遲另外檢查。
const MAX_PHASE_SEC = { APPROACH: 120, FINAL: 60, LANDING_ROLL: 40, TAKEOFF_ROLL: 40, CLIMB_OUT: 40, PUSHBACK: 60, TAXI_IN: 150, TURNAROUND: 150, GO_AROUND: 130 }
// GO_AROUND 130 秒：天空很擠（同時 12 架以上）時，重飛機沿外圈等空位，一圈約 55 秒，最多繞兩圈多;

// ───── 玩家策略 ─────
// pick(s, f, cmds, ctx) → 要執行的指令或 undefined
function mkStrategy(kind, rng, delay) {
  const busy = (s, f, rw) => s.state.flights.some((o) => o.id !== f.id && o.assignedRunway === rw && (['APPROACH', 'FINAL', 'LANDING_ROLL', 'TAKEOFF_ROLL'].includes(o.phase) || (o.phase === 'HOLDING' && o.pendingRunway === rw)));
  return (s, f, cmds) => {
    const en = cmds.filter((c) => c.enabled);
    if (kind === 'random') return en.length && rng() < 0.5 ? en[Math.floor(rng() * en.length)] : undefined;
    const rec = s.state.wind.recommendedRunway;
    const other = rec === '09' ? '27' : '09';
    if (f.phase === 'HOLDING') {
      // 高手：不自己限流，只要指令可按就放（交給模擬判定間距），逆風跑道優先
      if (kind === 'expert') {
        // 高手會交替放行：已經有離場班機在等待線排隊，進場機先再盤旋一下（盤旋等超過 30 秒就不再讓），否則離場機會被連續落地餓死
        const depWaiting = s.state.flights.some((o) => o.phase === 'HOLD_SHORT' || o.phase === 'LINE_UP');
        if (depWaiting && f.waitTimer < 30) return undefined;
        return en.find((c) => c.label === `進場 RWY ${rec}`) ?? en.find((c) => c.label === `進場 RWY ${other}`);
      }
      if (kind === 'ignorant') { const rw = rng() < 0.5 ? '09' : '27'; return en.find((c) => c.label === `進場 RWY ${rw}`) ?? en.find((c) => c.label.startsWith('進場')); }
      const rw = [rec, other].find((r) => !busy(s, f, r));
      return rw && en.find((c) => c.label === `進場 RWY ${rw}`);
    }
    if (f.phase === 'TAXI_WAIT') {
      const open = en.filter((c) => c.label.startsWith('滑行至'));
      if (kind === 'ignorant') return open[Math.floor(rng() * open.length)];
      return open.find((c) => c.label.includes(GATES_COLOR[f.airline])) ?? open[0];
    }
    if (f.phase === 'HOLD_SHORT') {
      const go = en.find((c) => c.label.startsWith('核准起飛'));
      // 先進跑道待命再放行（不能進時就等；ignorant 與 NOLINEUP 直接放行）
      if (!process.env.NOLINEUP && kind !== 'ignorant') { const lu = en.find((c) => c.label.startsWith('進跑道待命')); if (lu) return lu; }
      // 逆風策略：這端是順風（或被鎖）就改道另一端
      if (kind !== 'ignorant' && f.assignedRunway !== rec) { const sw = en.find((c) => c.label.startsWith('改道')); if (sw && s.state.wind.lockedRunway === f.assignedRunway) return sw; }
      return go ?? en.find((c) => c.label.startsWith('改道') && s.state.wind.lockedRunway === f.assignedRunway);
    }
    if (f.phase === 'LINE_UP') return en.find((c) => c.label.startsWith('核准起飛'));
    if (f.phase === 'READY_DEP') return en.find((c) => /後推/.test(c.label)) ?? en[0];
    return undefined;
  };
}

const configs = [];
for (const seed of (process.env.SEEDS ?? '1,2,3,4,5,6').split(',').map(Number)) {
  for (const strat of ['expert', 'competent', 'lazy', 'ignorant', 'random']) {
    for (const scale of [1, 3]) configs.push({ seed, strat, scale });
  }
}
const evalRows = [];

const ONLY = process.env.ONLY;
for (const cfg of configs) {
  if (ONLY && ONLY !== `${cfg.strat}#${cfg.seed}x${cfg.scale}`) continue;
  const { seed, strat, scale } = cfg;
  const tag = `${strat}#${seed}x${scale}`;
  const rng = mulberry32(seed * 101 + strat.length);
  Math.random = mulberry32(seed * 7919 + 13);
  const delay = strat === 'lazy' ? 8 : strat === 'competent' ? 0.5 : strat === 'expert' ? 0 : 2;
  const pick = mkStrategy(strat, rng, delay);
  const s = new AtcSimulation(STAGE, {}, { ...DEFAULT_TUNING, baseTimeScale: scale, ...JSON.parse(process.env.TUNE ?? '{}') }, seed);
  const seen = new Map();
  const rngStandby = mulberry32(seed * 31 + 7);
  let standbyUses = 0;
  const phaseSince = new Map();
  const overlapSince = new Map();
  const idleSince = new Map();
  let steps = 0;
  let maxActive = 0;
  const nonRad = 0;
  try {
    for (let tick = 0; tick < 20 * 260 && !s.state.isGameOver && !s.state.isVictory; tick++) {
      const now = s.state.elapsedTime;
      if (tick % 5 === 0) {
        // 隨機注入：SOS／VIP 班機、強風
        if (!process.env.NOINJECT && rng() < 0.006 && s.state.flights.filter((x) => x.phase === 'HOLDING').length < 6) s.debugSpawnHolding('B737', rng() < 0.5 ? 'SOS' : 'VIP');
        if (!process.env.NOINJECT && rng() < 0.01) { const w = s.state.wind; w.targetDeg = Math.floor(rng() * 360); w.targetKt = 6 + Math.floor(rng() * 16); }
        // 玩家亂按「待機／繼續滑行」：停下來的班機會堵住後面的班機，但不能造成永久死鎖（25 秒自動繼續）
        if (!process.env.NOSTANDBY) for (const f of s.state.flights) {
          if ((f.phase === 'TAXI_IN' || f.phase === 'TAXI_OUT') && rngStandby() < 0.01) {
            if (!s.state.pendingCommands.some((c) => c.flightId === f.id)) { standbyUses++; s.getContextCommands(f).find((c) => c.slot === 4)?.onExecute(); }
          }
        }
        for (const f of s.state.flights) {
          const key = f.id + f.phase;
          if (!['HOLDING', 'READY_DEP', 'HOLD_SHORT', 'LINE_UP', 'TAXI_WAIT'].includes(f.phase)) continue;
          if (f.phase === 'HOLDING' && f.pendingRunway) continue;
          if (!seen.has(key)) seen.set(key, now);
          if (now - seen.get(key) < delay) continue;
          s.selectFlight(f.id);
          const cmds = s.getContextCommands(f);
          pick(s, f, cmds)?.onExecute();
        }
      }
      s.step(0.05);
      steps++;
      const st = s.state;
      maxActive = Math.max(maxActive, st.flights.filter((x) => x.phase !== 'COMPLETED').length);
      if (![st.score, st.stress, st.elapsedTime].every(Number.isFinite)) fail(`${tag} t=${now.toFixed(0)} 分數／壓力／時間出現 NaN`);
      const g = [];
      for (const f of st.flights) {
        if (!Number.isFinite(f.pos.x) || !Number.isFinite(f.pos.y) || !Number.isFinite(f.altitude) || !Number.isFinite(f.heading)) fail(`${tag} t=${now.toFixed(0)} ${f.callsign} 座標／高度／航向 NaN（${f.phase}）`);
        const ps = phaseSince.get(f.id);
        if (!ps || ps.phase !== f.phase) phaseSince.set(f.id, { phase: f.phase, at: now, reported: false });
        const lim = MAX_PHASE_SEC[f.phase];
        const cur = phaseSince.get(f.id);
        // 盤旋橢圓已滿時，重飛機沿外側備用航道繞圈等空位是正常的（沒有速度為零、也沒有倒飛），不算停滯
        const ovalFull = f.phase === 'GO_AROUND' && st.flights.filter((o) => o.phase === 'HOLDING' || o.phase === 'GO_AROUND').length >= 8; // 盤旋＋重飛合計滿 8 架就是圈子擠滿
        // 落地機被出口等待點上「等玩家下令」的班機擋住，是玩家還沒回應（TAXI_WAIT 另有策略延遲檢查），不是模擬死鎖
        const behindWaiting = f.phase === 'LANDING_ROLL' && st.flights.some((o) => o.phase === 'TAXI_WAIT');
        if (behindWaiting) cur.at = now; // 玩家回應前不計時
        if (lim && !ovalFull && now - cur.at > lim && !cur.reported) { cur.reported = true; if (process.env.DUMP) { console.log('--- STALL', tag, now.toFixed(0), 'wind', JSON.stringify(st.wind), 'storm', st.thundercloud.active); for (const o of st.flights.filter((x) => x.phase !== 'COMPLETED')) console.log(o.callsign, o.special, o.phase, 'rwy', o.assignedRunway, 'pend', o.pendingRunway, 'pos', Math.round(o.pos.x), Math.round(o.pos.y), 'alt', o.altitude.toFixed(2), 'wp', o.waypoints.length, 'spd', (o.gspeed ?? 0).toFixed(1), 'wait', o.waitTimer.toFixed(0)); } fail(`${tag} ${f.callsign} 在 ${f.phase} 停滯超過 ${lim}s（t=${now.toFixed(0)}，位置 ${Math.round(f.pos.x)},${Math.round(f.pos.y)}）`); }
        if (GROUND.has(f.phase)) g.push(f);
        // 地面排隊停滯：需要玩家動作的階段由策略處理，這裡抓「沒有被前車/玩家擋住」的原地互等
        if ((f.phase === 'TAXI_OUT' || f.phase === 'TAXI_IN') && f.holdSec > Number(process.env.HOLD_LIMIT ?? 100)) { if (!violations.some((v) => v.startsWith(`${tag} ${f.callsign} 地面禮讓卡住`))) dumpGround(s, tag); fail(`${tag} ${f.callsign} 地面禮讓卡住（${f.currentTaxiNode}→${f.taxiPath[0]}，${f.phase}）`); }
      }
      // 沒被標成「等前車」卻原地不動（例如原地轉向轉不完）：同樣算卡住
      for (const f of g) {
        if ((f.phase === 'TAXI_IN' || f.phase === 'TAXI_OUT') && f.taxiPath.length > 0 && (f.gspeed ?? 0) < 0.5 && !f.isHoldingGround && !f.standby) {
          const v = (idleSince.get(f.id) ?? now); idleSince.set(f.id, v);
          if (now - v > IDLE_SEC) { if (!violations.some((x) => x.startsWith(`${tag} 原地不動`))) dumpGround(s, tag); fail(`${tag} 原地不動 ${f.callsign}（${f.phase}，${f.currentTaxiNode}→${f.taxiPath[0]}，t=${now.toFixed(0)}）`); }
        } else idleSince.delete(f.id);
      }
      // 互等環（A 等 B、B 等 A…）：任何班機沿「被誰擋住」追一圈回到自己，且環裡每架都停住超過門檻，就是死鎖
      for (const f of g) {
        if (!f.isHoldingGround || f.holdSec < CYCLE_SEC) continue;
        let cur = f; const seenIds = new Set();
        while (cur && cur.isHoldingGround && cur.holdSec >= CYCLE_SEC && !seenIds.has(cur.id)) { seenIds.add(cur.id); cur = st.flights.find((o) => o.id === cur.groundBlockerId); }
        if (cur === f) { if (!violations.some((v) => v.startsWith(`${tag} 互等環`))) dumpGround(s, tag); fail(`${tag} 互等環 ${[...seenIds].map((id) => st.flights.find((o) => o.id === id)?.callsign).join('↔')}（t=${now.toFixed(0)}，${f.currentTaxiNode}→${f.taxiPath[0]}）`); }
      }
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const d = Math.hypot(g[i].pos.x - g[j].pos.x, g[i].pos.y - g[j].pos.y);
        const ok = `${g[i].id}|${g[j].id}`;
        if (d < 8) {
          const first = overlapSince.get(ok) ?? now;
          overlapSince.set(ok, first);
          if (now - first > 4) { if (!violations.some((v) => v.startsWith(`${tag} t=`))) dumpGround(s, tag); fail(`${tag} t=${now.toFixed(0)} 地面重疊超過 4s ${g[i].callsign}/${g[j].callsign} d=${d.toFixed(1)}`); }
        } else overlapSince.delete(ok);
      }
    }
  } catch (e) {
    fail(`${tag} 例外：${e.stack?.split('\n').slice(0, 3).join(' | ')}`);
  }
  const st = s.state;
  try { const r = buildReview(st); if (!r.categories.length || !r.advice) fail(`${tag} 結算回顧是空的`); } catch (e) { fail(`${tag} 結算回顧例外：${e.message}`); }
  const srcs = Object.entries(st.report.stressAdded).filter(([, v]) => v >= 1).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${Math.round(v)}`).join(' ');
  const gar = JSON.stringify(st.report.forcedGoAroundReasons);
  const pun = computePunctuality(st);
  evalRows.push({ rank: pun.rank, pct: Math.round(pun.ratio * 100), gar, srcs, tag, strat, seed, scale, score: st.score, stress: Math.round(st.stress), peak: Math.round(st.report.peakStress), maxActive, L: st.stats.landings, T: st.stats.takeoffs, GA: st.stats.goArounds, aborts: st.report.takeoffAborts, over: st.isGameOver, win: st.isVictory, t: Math.round(st.elapsedTime) });
}
Math.random = realRandom;
console.error = origErr; console.warn = origWarn;
if (consoleErrors.length) for (const m of new Set(consoleErrors)) fail(`console 輸出：${m}`);

const by = (k) => [...new Set(evalRows.map((r) => r[k]))];
for (const strat of by('strat')) {
  const r = evalRows.filter((x) => x.strat === strat);
  const avg = (k) => (r.reduce((a, x) => a + x[k], 0) / r.length).toFixed(0);
  const scores = r.map((x) => x.score);
  const ranks = ['S', 'A', 'B', 'C'].map((k) => `${k}${r.filter((x) => x.rank === k).length}`).join(' ');
  console.log(`${strat.padEnd(10)} 準點率 平均 ${avg('pct')}%（最低 ${Math.min(...r.map((x) => x.pct))}%）評等 ${ranks}｜降落 ${avg('L')} 起飛 ${avg('T')} 重飛 ${avg('GA')} 中止 ${avg('aborts')} 附加分 ${avg('score')} 壓力峰值 ${avg('peak')} 同時最多 ${Math.max(...r.map((x) => x.maxActive))} 架`);
}
if (process.env.VERBOSE) console.table(evalRows);
if (process.env.SRC) for (const r of evalRows.filter((x) => x.strat === process.env.SRC && x.scale === 1)) console.log(r.tag, `t=${r.t}`, `score=${r.score}`, r.srcs, r.gar);
console.log(JSON.stringify({ runs: configs.length }));
if (violations.length) { console.log('違規：\n' + violations.join('\n')); process.exit(1); }
console.log('PASS：浸泡測試無死鎖、無重疊、無 NaN、無例外、無 console 錯誤');
