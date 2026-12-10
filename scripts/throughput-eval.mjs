// 關卡吞吐量評估：「稱職玩家」策略（逆風跑道、立即放行）跑 Stage 1 整關，輸出得分／壓力／降落起飛數。
// 用法：node scripts/throughput-eval.mjs [專案根目錄]   （拿舊分支的 worktree 當參數，就能比較調整前後）
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(process.argv[2] ?? here);
const out = mkdtempSync(join(tmpdir(), 'tput-'));
await build({
  entryPoints: ['simulation', 'stage1', 'tuning'].map((n) => join(root, `src/game/${n}.ts`)),
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error', absWorkingDir: here,
});
const { AtcSimulation } = await import(pathToFileURL(join(out, 'simulation.js')).href);
const { STAGE_1 } = await import(pathToFileURL(join(out, 'stage1.js')).href);
const { DEFAULT_TUNING } = await import(pathToFileURL(join(out, 'tuning.js')).href);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const realRandom = Math.random;
const dt = 1 / 20;
const rows = [];
for (const delay of [0, 3, 6]) { // 玩家反應延遲（秒）：每架飛機等這麼久才處理
  for (const seed of [1]) {
    Math.random = mulberry32(seed * 7919 + 13);
    const s = new AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, noFail: true });
    const seen = new Map();
    let maxStress = 0, waitSum = 0, waitN = 0;
    for (let tick = 0; tick < 20 * 900 && !s.state.isGameOver && !s.state.isVictory; tick++) {
      if (tick % 5 === 0) {
        for (const f of s.state.flights) {
          const key = f.id + f.phase;
          if (!['HOLDING', 'READY_DEP', 'HOLD_SHORT', 'TAXI_WAIT'].includes(f.phase)) continue;
          if (f.phase === 'HOLDING' && f.pendingRunway) continue;
          if (!seen.has(key)) seen.set(key, s.state.elapsedTime);
          if (s.state.elapsedTime - seen.get(key) < delay) continue;
          s.selectFlight(f.id);
          const cmds = s.getContextCommands(f).filter((c) => c.enabled);
          let pick;
          if (f.phase === 'HOLDING') {
            // 同一條跑道一次只放一架（含預約中、進場中、滾行中、起飛滾行）；逆風優先，忙就換另一條
            const busy = (rw) => s.state.flights.some((o) => o.id !== f.id && o.assignedRunway === rw && (['APPROACH', 'FINAL', 'LANDING_ROLL', 'TAKEOFF_ROLL'].includes(o.phase) || (o.phase === 'HOLDING' && o.pendingRunway === rw)));
            const rec = s.state.wind.recommendedRunway;
            const order = [rec, rec === '09' ? '27' : '09'];
            const rw = order.find((r) => !busy(r));
            pick = rw && cmds.find((c) => c.label === `進場 RWY ${rw}`);
          } else if (f.phase === 'TAXI_WAIT') {
            pick = cmds.find((c) => c.variant === 'green' && /^滑行至/.test(c.label)) ?? cmds.find((c) => /^滑行至/.test(c.label));
          } else {
            pick = cmds.find((c) => c.variant === 'green') ?? cmds.find((c) => /後推|起飛/.test(c.label));
          }
          if (pick) pick.onExecute();
        }
      }
      s.step(dt);
      maxStress = Math.max(maxStress, s.state.stress);
    }
    const st = s.state;
    if (process.env.DBG) console.log(JSON.stringify({seed, delay, t: st.elapsedTime, report: st.report, flights: st.flights.map(f=>[f.callsign,f.phase,f.waitTimer.toFixed(0)])}));
    rows.push({ delay, seed, wait: Math.round(st.report.stressAdded.WAIT_HOLDING), ga: Math.round(st.report.stressAdded.FORCED_GO_AROUND), score: st.score, stress: +st.stress.toFixed(1), maxStress: +maxStress.toFixed(1), L: st.stats.landings, T: st.stats.takeoffs, GA: st.stats.goArounds, over: st.isGameOver, win: st.isVictory, t: +st.elapsedTime.toFixed(0) });
  }
}
Math.random = realRandom;
for (const d of [0, 3, 6]) {
  const r = rows.filter((x) => x.delay === d);
  const avg = (k) => (r.reduce((a, x) => a + x[k], 0) / r.length).toFixed(1);
  console.log(`反應延遲 ${d}s：平均得分 ${avg('score')}  降落 ${avg('L')}  起飛 ${avg('T')}  強制重飛 ${avg('GA')}  盤旋等待壓力 ${avg('wait')}  重飛壓力 ${avg('ga')}  過關(撐到時間) ${r.filter((x) => x.win).length}/${r.length}`);
}
if (process.env.VERBOSE) console.table(rows);
