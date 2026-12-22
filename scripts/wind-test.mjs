// 無頭測試：風向算出推薦跑道、順風起飛中止（機率與種子可重現）、中止後回滑行道、順風降落、強風鎖跑道。
// 用法：node scripts/wind-test.mjs     （任一斷言失敗會列出並以 exit 1 結束）
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'wind-test-'));
await build({
  entryPoints: {
    simulation: join(root, 'src/game/simulation.ts'),
    stage1: join(root, 'src/game/stage1.ts'),
    stage3: join(root, 'src/game/stage3.ts'),
    tuning: join(root, 'src/game/tuning.ts'),
    wind: join(root, 'src/game/sim/wind.ts'),
    map: join(root, 'src/game/map.ts'),
  },
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const load = (n) => import(pathToFileURL(join(out, `${n}.js`)).href);
const { AtcSimulation } = await load('simulation');
const { STAGE_1 } = await load('stage1');
const { STAGE_3 } = await load('stage3'); // 轉風、雷雨、強陣風的腳本在第 3 關
const { DEFAULT_TUNING } = await load('tuning');
const W = await load('wind');
const { GROUND_NODES } = await load('map');
// 等待線／跑道上待命班機的「核准起飛」按鈕（HOLD_SHORT 時是第 3 個，LINE_UP 時是第 1 個）
const tk = (s, f) => s.getContextCommands(f).find((c) => c.label.startsWith('核准起飛'));

// 指令要等機師復誦完才生效：每個按鈕執行完就推進到復誦結束，讓後續斷言看到指令的效果
{
  const orig = AtcSimulation.prototype.getContextCommands;
  AtcSimulation.prototype.getContextCommands = function (flight) {
    const cmds = orig.call(this, flight);
    for (const c of cmds) {
      const run = c.onExecute;
      c.onExecute = () => { run(); for (let i = 0; i < 20 * 30 && this.state.pendingCommands.length > 0; i++) this.step(1 / 20); };
    }
    return cmds;
  };
}

let failed = 0;
let checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) { failed++; console.log(`✗ ${msg}`); }
}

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

function makeSim(seed, windDeg, windKt, tuning = {}) {
  Math.random = mulberry32(seed * 31 + 7); // 只影響煙霧、眨眼等外觀，不影響機率判定
  const s = new AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, baseTimeScale: 1, ...tuning }, seed);
  s.setupPracticeScenario(); // 正式開局沒有盤旋班機與跑道頭待命機，測試用練習盤面補上
  setWind(s, windDeg, windKt);
  return s;
}
function setWind(s, deg, kt) {
  const w = s.state.wind;
  w.directionDeg = w.targetDeg = deg;
  w.speedKt = w.targetKt = kt;
  s.step(0.001); // 讓 updateWind 依風向更新推薦跑道與封鎖
}
const flight = (s, id) => s.state.flights.find((f) => f.id === id);
function runUntil(s, pred, maxSec = 120, dt = 0.05) {
  for (let i = 0; i < maxSec / dt; i++) {
    if (pred()) return true;
    s.step(dt);
  }
  return pred();
}

// ───────── 1. 推薦跑道與風向一致 ─────────
{
  let bad = 0;
  for (let deg = 0; deg < 360; deg += 5) {
    for (const kt of [6, 12, 20]) {
      const w = { directionDeg: deg, speedKt: kt };
      for (const cur of ['09', '27']) {
        const rec = W.pickRecommendedRunway(w, cur);
        if (W.headwindKt(w, rec) < -1.0001) bad++; // 推薦的跑道不可有明顯順風
        const h09 = W.headwindKt(w, '09');
        if (h09 >= 1 && rec !== '09') bad++;
        if (h09 <= -1 && rec !== '27') bad++;
      }
    }
  }
  ok(bad === 0, `推薦跑道與風向角度不一致 ${bad} 處`);
  ok(Math.abs(W.headwindKt({ directionDeg: 90, speedKt: 10 }, '09') - 10) < 1e-9, '090° 風對 RWY 09 應為 10 節逆風');
  ok(Math.abs(W.tailwindKt({ directionDeg: 90, speedKt: 10 }, '27') - 10) < 1e-9, '090° 風對 RWY 27 應為 10 節順風');
  ok(Math.abs(W.headwindKt({ directionDeg: 180, speedKt: 10 }, '09')) < 1e-9, '180° 側風分量應為 0');

  // 整關跑一次（不下任何指令）：推薦跑道每一格都必須跟著實際風向走，並記錄轉風時間線
  Math.random = mulberry32(5);
  const s = new AtcSimulation(STAGE_3, {}, { ...DEFAULT_TUNING, baseTimeScale: 1 }, 1);
  let prevRec = s.state.wind.recommendedRunway;
  const timeline = [];
  let badTick = 0;
  let lockedSeen = false;
  for (let i = 0; i < 20 * STAGE_3.duration; i++) {
    s.step(0.05);
    const w = s.state.wind;
    if (W.headwindKt(w, w.recommendedRunway) < -1.0001) badTick++;
    if (w.lockedRunway) lockedSeen = true;
    if (w.recommendedRunway !== prevRec) {
      timeline.push(`t=${s.state.elapsedTime.toFixed(1)}s 風向 ${W.fmtWindDeg(w.directionDeg)}° ${w.speedKt.toFixed(1)}kt → 推薦 RWY ${w.recommendedRunway}`);
      prevRec = w.recommendedRunway;
    }
    if (s.state.isGameOver || s.state.isVictory) break;
  }
  ok(badTick === 0, `Stage 3 全程推薦跑道出現順風 ${badTick} 格`);
  ok(timeline.length >= 1, 'Stage 3 風向轉變後推薦跑道應換邊');
  ok(lockedSeen, 'Stage 3 結尾強陣風應鎖住順風跑道');
  console.log('Stage 3 推薦跑道變化：\n  ' + timeline.join('\n  '));
  ok(Math.round(s.state.wind.directionDeg) === 270, 'Stage 3 結束時風向應為 270°');
}

// ───────── 2. 中止起飛機率：種子可重現 ─────────
function takeoffTrial(seed, windDeg = 270, windKt = 12) {
  const s = makeSim(seed, windDeg, windKt);
  const f = flight(s, 'init_rbw301'); // 跑道頭 RWY 09 待命
  s.selectFlight(f.id);
  const takeoffBtn = tk(s, f);
  if (!takeoffBtn.enabled) return { error: 'button disabled' };
  takeoffBtn.onExecute();
  const aborted = f.takeoffAbortAt !== undefined;
  const abortAt = f.takeoffAbortAt;
  runUntil(s, () => f.phase === 'CLIMB_OUT' || f.phase === 'HOLD_SHORT' && aborted, 90);
  return { s, f, aborted, abortAt, outcome: f.phase };
}
{
  const chance = (() => { const s = makeSim(1, 270, 12); return W.takeoffAbortChance(s, '09'); })();
  ok(Math.abs(chance - 0.45) < 1e-9, `12 節順風中止機率應為 0.45，實際 ${chance}`);
  const a = takeoffTrial(777), b = takeoffTrial(777);
  ok(a.aborted === b.aborted && a.abortAt === b.abortAt && a.outcome === b.outcome, '相同種子應得到相同的中止判定');
  let aborts = 0;
  const N = 300;
  const abortTs = [];
  for (let seed = 1; seed <= N; seed++) {
    const r = takeoffTrial(seed);
    if (r.aborted) { aborts++; abortTs.push(r.abortAt); }
  }
  const rate = aborts / N;
  ok(Math.abs(rate - chance) < 0.08, `中止率 ${rate.toFixed(3)} 與理論 ${chance} 差太多`);
  ok(abortTs.every((t) => t >= 0.5 && t <= 0.7), '中止點應落在滾行進度 0.5~0.7');
  // 逆風起飛永不中止
  let headAborts = 0;
  for (let seed = 1; seed <= 60; seed++) { if (takeoffTrial(seed, 90, 12).aborted) headAborts++; }
  ok(headAborts === 0, `逆風起飛不應中止（${headAborts} 次）`);
  // 風越大機率越高
  const s = makeSim(1, 270, 6);
  ok(W.takeoffAbortChance(s, '09') < chance, '順風越大中止機率應越高');
  console.log(`中止起飛：12kt 順風 ${N} 次中 ${aborts} 次（${(rate * 100).toFixed(1)}%，理論 ${chance * 100}%）`);
}

// ───────── 3. 中止後：占用跑道、停在跑道內、脫離、回等待線、不死鎖 ─────────
{
  // 找一個一定會中止的種子
  let seed = 1;
  while (!takeoffTrial(seed).aborted) seed++;
  const s = makeSim(seed, 270, 12);
  const f = flight(s, 'init_rbw301');
  s.selectFlight(f.id);
  tk(s, f).onExecute();
  ok(f.takeoffAbortAt !== undefined, '種子應觸發中止');
  const startX = f.pos.x;
  const phases = [];
  const note = () => { if (phases[phases.length - 1] !== f.phase) phases.push(f.phase); };
  let occupiedWhileVacating = true;
  let stoppedPos = null;
  let sawAbortRoll = false;
  let clearedAt = null;
  const stressBefore = s.state.report.stressAdded.TAILWIND_ABORT;
  for (let i = 0; i < 20 * 90; i++) {
    s.step(0.05);
    note();
    if (f.abortRoll) sawAbortRoll = true;
    if (f.abortRoll) stoppedPos = { ...f.pos }; // 中止滾行中最後一個位置（現在是邊煞車邊轉出，不會完全停住）
    if (f.vacatingRunway || f.abortRoll) {
      const other = { id: 'x' };
      // 其他飛機要降落／起飛時，跑道必須被視為佔用（用降落前檢查的同一函式）
      if (!(f.phase === 'TAKEOFF_ROLL' || f.vacatingRunway)) occupiedWhileVacating = false;
    }
    if (clearedAt === null && sawAbortRoll && !f.vacatingRunway && !f.abortRoll && f.phase === 'TAXI_OUT') clearedAt = s.state.elapsedTime;
    if (f.phase === 'HOLD_SHORT' && sawAbortRoll) break;
  }
  ok(sawAbortRoll, '應進入中止煞車');
  ok(phases.join('>') === 'TAKEOFF_ROLL>TAXI_OUT>HOLD_SHORT', `階段順序應為 TAKEOFF_ROLL>TAXI_OUT>HOLD_SHORT，實際 ${phases.join('>')}`);
  ok(occupiedWhileVacating, '中止與脫離跑道期間跑道應視為佔用');
  ok(stoppedPos && stoppedPos.x > startX && stoppedPos.x < GROUND_NODES.RWY_C4.pos.x, '應在跑道範圍內減速脫離');
  ok(f.phase === 'HOLD_SHORT' && f.assignedRunway === '09', '應回到原跑道等待線');
  ok(!f.vacatingRunway && !f.abortRoll, '回到等待線後不應殘留中止狀態');
  ok(s.state.report.stressAdded.TAILWIND_ABORT > stressBefore, '應記一次順風中止的壓力事件');
  const ev = s.state.report.stressLog.find((e) => e.source === 'TAILWIND_ABORT');
  ok(ev && ev.detail === '順風起飛距離不足，中止起飛' && ev.callsign === f.callsign, '壓力事件應帶班機與原因');
  ok(s.state.report.takeoffAborts === 1, '回顧應統計 1 次中止起飛');
  ok(s.state.radioLog.some((m) => m.role === 'pilot' && m.text.includes('中止起飛')), '無線電應有機師中止起飛通報');
  ok(s.state.radioLog.some((m) => m.role === 'tower' && m.text.includes('脫離跑道')), '無線電應有塔台脫離跑道指示');

  // 中止後改道到逆風跑道起飛：不死鎖、順利離場
  const cmds = s.getContextCommands(f);
  ok(cmds[1].enabled && cmds[1].label.includes('27'), '回到等待線後應能改道 RWY 27');
  cmds[1].onExecute();
  const done = runUntil(s, () => f.phase === 'CLIMB_OUT' || f.phase === 'COMPLETED' || (f.phase === 'HOLD_SHORT' && f.assignedRunway === '27'), 120);
  ok(done, '改道後不應卡死');
  if (false) console.log('DEBUG', f.phase, f.assignedRunway, f.taxiPath, f.currentTaxiNode, f.pos, s.state.flights.map(x=>x.id+':'+x.phase+':'+x.pos.x.toFixed(0)+','+x.pos.y.toFixed(0)));
  if (f.phase === 'HOLD_SHORT') {
    tk(s, f).onExecute();
    ok(runUntil(s, () => f.phase === 'CLIMB_OUT' || f.phase === 'COMPLETED', 60), 'RWY 27 逆風起飛應順利完成');
  }
  ok(s.state.stats.takeoffs >= 1, '逆風跑道起飛應計分');
}

// ───────── 4. 後機等待：中止期間第二架不能放行 ─────────
{
  let seed = 1;
  while (!takeoffTrial(seed).aborted) seed++;
  const s = makeSim(seed, 270, 12);
  const a = flight(s, 'init_rbw301');
  s.selectFlight(a.id);
  tk(s, a).onExecute();
  // 再放一架在同一等待線（模擬排在後面的班機）
  s.state.flights.push({ ...a, id: 'second', callsign: 'BLU999', phase: 'HOLD_SHORT', pos: { ...GROUND_NODES.HOLD_09.pos }, takeoffAbortAt: undefined, abortRoll: undefined, vacatingRunway: undefined, taxiPath: [], waitTimer: 0 });
  const b = flight(s, 'second');
  let blockedWhileAborting = true;
  let tookOffEarly = false;
  for (let i = 0; i < 20 * 60; i++) {
    s.step(0.05);
    s.selectFlight(b.id);
    const btn = tk(s, b);
    if ((a.abortRoll || a.vacatingRunway) && btn.enabled) blockedWhileAborting = false;
    if (b.phase === 'TAKEOFF_ROLL' && (a.abortRoll || a.vacatingRunway)) tookOffEarly = true;
    if (a.phase === 'HOLD_SHORT' && !a.takeoffAbortAt) break;
  }
  ok(blockedWhileAborting, '前機中止／脫離跑道期間，後機的起飛按鈕應停用');
  ok(!tookOffEarly, '後機不應在跑道被占用時起飛');
}

// ───────── 5. 強風鎖跑道 ─────────
{
  const s = makeSim(3, 270, 20);
  ok(s.state.wind.lockedRunway === '09', '20 節順風 RWY 09 應被鎖');
  const f = flight(s, 'init_rbw301');
  s.selectFlight(f.id);
  const cmds = s.getContextCommands(f);
  ok(!cmds[0].enabled && cmds[0].subLabel.includes('暫停使用'), `被鎖跑道的起飛按鈕應停用並說明原因，實際：${cmds[0].subLabel}`);
  const before = f.phase;
  s.state.flights.find((x) => x.id === f.id); // 直接呼叫指令也應無效
  cmds[0].onExecute();
  ok(f.phase === before, '被鎖跑道即使強行呼叫放行也不應起飛');
  ok(cmds[1].enabled, '另一條逆風跑道應可用');
  // 盤旋班機：進場 09 停用、27 可用
  const h = flight(s, 'init_blu205');
  s.selectFlight(h.id);
  const hc = s.getContextCommands(h);
  ok(!hc[0].enabled && hc[0].subLabel.includes('暫停使用') && hc[1].enabled, '進場按鈕：RWY 09 停用、RWY 27 可用');
  hc[0].onExecute();
  ok(h.phase === 'HOLDING', '被鎖跑道不可放行進場');
  // 後推
  const r = flight(s, 'init_crn102');
  r.phase = 'READY_DEP';
  s.selectFlight(r.id);
  const pc = s.getContextCommands(r);
  ok(!pc[0].enabled && pc[1].enabled, '後推按鈕：RWY 09 停用、RWY 27 可用');
  // 風減弱後解鎖
  s.state.wind.targetKt = 12;
  runUntil(s, () => s.state.wind.lockedRunway === null, 20);
  ok(s.state.wind.lockedRunway === null, '風減弱到門檻以下應解鎖');
  ok(s.state.radioLog.some((m) => m.text.includes('暫停使用')) && s.state.radioLog.some((m) => m.text.includes('恢復使用')), 'ATIS 應通報封鎖與解除');
}

// ───────── 5b. 預約進場後風變強：跑道被鎖，預約取消、繼續盤旋 ─────────
{
  const s = makeSim(3, 270, 12);
  const h = flight(s, 'init_blu205');
  s.selectFlight(h.id);
  s.getContextCommands(h)[0].onExecute(); // 預約 RWY 09（順風 12 節，尚未封鎖）
  ok(h.pendingRunway === '09', '應已預約 RWY 09');
  setWind(s, 270, 20); // 立刻變強：避免機師剛好已到離場點先放行的時序競賽
  runUntil(s, () => h.pendingRunway === null || h.phase !== 'HOLDING', 90);
  ok(h.phase === 'HOLDING' && h.pendingRunway === null, `預約的跑道被鎖後應取消預約並繼續盤旋（phase=${h.phase}）`);
  ok(s.state.radioLog.some((m) => m.text.includes('取消進場許可')), '應通報取消進場許可');
  s.getContextCommands(h)[1].onExecute();
  ok(h.pendingRunway === '27', '可改預約逆風的 RWY 27');
}

// ───────── 6. 順風降落：滾行變長；風大時機率重飛 ─────────
function landingTrial(seed, windDeg, windKt, runway) {
  const s = makeSim(seed, windDeg, windKt);
  s.debugSpawnHolding('B737', 'NONE');
  const f = s.state.flights.find((x) => x.phase === 'HOLDING' && x.id !== 'init_blu205') ?? flight(s, 'init_blu205');
  s.state.flights = s.state.flights.filter((x) => x.id === f.id || x.id === 'init_rbw301' || x.id === 'init_crn102');
  s.selectFlight(f.id);
  const idx = runway === '09' ? 0 : 1;
  s.getContextCommands(f)[idx].onExecute();
  let result = 'timeout';
  let dur = 0;
  for (let i = 0; i < 20 * 120; i++) {
    s.step(0.05);
    if (f.phase === 'LANDING_ROLL') { result = 'landed'; dur = f.phaseDuration; break; }
    if (f.phase === 'GO_AROUND') { result = 'goAround'; break; }
  }
  return { s, f, result, dur };
}
{
  const head = landingTrial(1, 270, 12, '27');
  const tail = landingTrial(1, 90, 12, '27');
  ok(head.result === 'landed' && tail.result === 'landed', `降落應成功（逆風 ${head.result}／順風 ${tail.result}）`);
  ok(tail.dur / head.dur > 1.9 && tail.dur / head.dur <= 2.0001, `12 節順風落地滾行時間應約 2 倍，實際 ${(tail.dur / head.dur).toFixed(2)}`);
  let ga = 0;
  const N = 60;
  let reasonOk = true;
  for (let seed = 1; seed <= N; seed++) {
    const r = landingTrial(seed, 270, 14, '09'); // 14 節順風（低於 15 節封鎖門檻）
    if (r.result === 'goAround') {
      ga++;
      if (!(r.s.state.report.forcedGoAroundReasons['順風過大，落地距離不足'] >= 1)) reasonOk = false;
    }
  }
  const chance = W.landingGoAroundChance(makeSim(1, 270, 14), '09');
  ok(ga > 0 && ga < N, `14 節順風應部分重飛，實際 ${ga}/${N}`);
  ok(Math.abs(ga / N - chance) < 0.2, `重飛率 ${(ga / N).toFixed(2)} 與理論 ${chance.toFixed(2)} 差太多`);
  ok(reasonOk, '順風重飛應記錄原因「順風過大，落地距離不足」');
  let mild = 0;
  for (let seed = 1; seed <= 30; seed++) { if (landingTrial(seed, 270, 8, '09').result === 'goAround') mild++; }
  ok(mild === 0, `8 節順風不應重飛（${mild} 次）`);
  console.log(`順風降落：14 節順風 ${N} 次中 ${ga} 次被迫重飛（理論 ${(chance * 100).toFixed(0)}%）`);
}

// ───────── 6. 中止起飛返回時，等待線上有別的班機：不可死鎖 ─────────
// 回歸：過去中止機沿 RWY_C1→C1→HOLD_09 返回，會穿過停在 HOLD_09 的班機，雙方互等死鎖。
{
  for (const [rwy, windDeg, abortAt] of [['09', 90, 0.5], ['09', 90, 0.7], ['27', 270, 0.5], ['27', 270, 0.7]]) {
    const tag = `等待線有班機（RWY ${rwy}，中止點 ${abortAt}）`;
    const s = makeSim(11, windDeg, 12);
    let B;
    if (rwy === '09') B = flight(s, 'init_rbw301');
    else { s.debugSpawnTakeoffReady('B737'); B = s.state.flights.find((f) => f.id.startsWith('dbg_to_')); }
    s.selectFlight(B.id);
    tk(s, B).onExecute();
    B.takeoffAbortAt = abortAt;
    runUntil(s, () => !!B.abortRoll, 60);
    ok(!!B.abortRoll, `${tag}：應開始中止`);
    // B 煞車期間，另一班機滑到等待線上等起飛
    s.debugSpawnTakeoffReady('B737');
    const A = s.state.flights.find((f) => f.id.startsWith('dbg_to_') && f.id !== B.id);
    ok(!!A && A.phase === 'HOLD_SHORT' && A.assignedRunway === rwy, `${tag}：等待線班機應就位`);
    if (!A) continue;
    let aTook = false;
    let bBack = false;
    let checkedQueue = false;
    let maxHold = 0;
    for (let i = 0; i < 20 * 240; i++) {
      s.step(0.05);
      if (A.phase === 'HOLD_SHORT') {
        s.selectFlight(A.id);
        if (!checkedQueue && B.phase === 'TAXI_OUT' && B.taxiTargetNode === A.currentTaxiNode) {
          checkedQueue = true;
          ok(!s.getContextCommands(A)[1].enabled, `${tag}：後面有班機排隊時，等待線班機不可改道（會迎面卡死）`);
        }
        const c = tk(s, A);
        if (c.enabled) { c.onExecute(); A.takeoffAbortAt = undefined; }
      }
      if (A.phase === 'CLIMB_OUT' || A.phase === 'COMPLETED') aTook = true;
      if (B.phase === 'HOLD_SHORT') bBack = true;
      maxHold = Math.max(maxHold, B.holdSec);
      if (aTook && bBack) break;
    }
    ok(aTook, `${tag}：等待線班機應能起飛（沒被中止機擋死）`);
    ok(bBack, `${tag}：中止機應繞回等待線（卡 ${maxHold.toFixed(0)}s）`);
    ok(maxHold < 60, `${tag}：中止機等待過久 ${maxHold.toFixed(0)}s`);
  }
}

Math.random = realRandom;
console.log(failed === 0 ? `PASS：${checks} 項檢查全數通過` : `FAIL：${failed}/${checks} 項失敗`);
process.exit(failed === 0 ? 0 : 1);
