// 無頭「進場圓弧」測試：預覽路徑本身是直線＋圓弧（無尖角）；飛機實際軌跡貼著它、航向連續、半徑不小於限轉彎率；觸地時對準跑道。
// 用法：node scripts/approach-arc-test.mjs （任何失敗以 exit 1 結束）
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'approach-arc-'));
await build({ entryPoints: ['simulation', 'stage1', 'tuning', 'map'].map((n) => join(root, `src/game/${n}.ts`)), bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error' });
const { AtcSimulation } = await import(pathToFileURL(join(out, 'simulation.js')).href);
const { STAGE_1 } = await import(pathToFileURL(join(out, 'stage1.js')).href);
const { DEFAULT_TUNING } = await import(pathToFileURL(join(out, 'tuning.js')).href);
const map = await import(pathToFileURL(join(out, 'map.js')).href);
const fails = [];
const check = (c, m) => { if (!c) { fails.push(m); console.log('FAIL', m); } };
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const DT = 1 / 20;

for (const rw of ['09', '27']) {
  // 1. 路徑本身：相鄰線段夾角（尖角）不超過取樣弧度，等效半徑 ≥ 空中最小轉彎半徑 18
  const path = map.buildApproachPath(rw);
  let maxStepTurn = 0, minR = Infinity;
  for (let i = 2; i < path.length; i++) {
    const a = Math.atan2(path[i - 1].y - path[i - 2].y, path[i - 1].x - path[i - 2].x);
    const b = Math.atan2(path[i].y - path[i - 1].y, path[i].x - path[i - 1].x);
    const d = Math.abs(angDiff(a, b));
    maxStepTurn = Math.max(maxStepTurn, d);
    if (d > 0.01) minR = Math.min(minR, Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y) / d);
  }
  check(maxStepTurn < 0.3, `RWY ${rw} 預覽路徑有尖角（單步轉 ${maxStepTurn.toFixed(2)} rad）`);
  check(minR >= 20, `RWY ${rw} 預覽路徑圓弧半徑 ${minR.toFixed(1)} 小於 20`);
  const startDir = Math.atan2(path[1].y - path[0].y, path[1].x - path[0].x);
  check(Math.abs(angDiff(startDir, map.HOLD_EXIT.heading)) < 0.5, `RWY ${rw} 離場點切線與盤旋航向不符`);

  // 2. 實飛
  const s = new AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, noFail: true, stageDurationSec: 9999 });
  s.state.flights = [];
  s.debugSpawnHolding('B737', 'NONE');
  const f = s.state.flights[0];
  s.selectFlight(f.id);
  const c = s.getContextCommands(f).find((x) => x.label.startsWith(`進場 RWY ${rw}`));
  check(c && c.enabled, `RWY ${rw} 進場指令不可用`);
  c.onExecute();
  let prev = null, prevH = null, maxDev = 0, maxRate = 0, maxJump = 0, touch = null, n = 0;
  while (n++ < 20 * 240 && f.phase !== 'LANDING_ROLL' && f.phase !== 'GO_AROUND') {
    s.step(DT);
    if (f.phase === 'APPROACH' || f.phase === 'FINAL') {
      let dm = Infinity; for (const p of path) dm = Math.min(dm, Math.hypot(p.x - f.pos.x, p.y - f.pos.y));
      if (dm > maxDev) { maxDev = dm; if (process.env.DBG) console.log("dev", dm.toFixed(1), "at", f.pos.x.toFixed(0), f.pos.y.toFixed(0), "v", f.gspeed.toFixed(0), "n", n); }
      if (prev) maxJump = Math.max(maxJump, Math.hypot(f.pos.x - prev.x, f.pos.y - prev.y));
      if (prevH !== null) maxRate = Math.max(maxRate, Math.abs(angDiff(prevH, f.heading)) / DT);
      prev = { ...f.pos }; prevH = f.heading;
    }
  }
  check(f.phase === 'LANDING_ROLL', `RWY ${rw} 沒有降落（${f.phase}）`);
  const rwH = rw === '09' ? map.RUNWAY_HEADING_09 : map.RUNWAY_HEADING_27;
  check(Math.abs(angDiff(f.heading, rwH)) < 0.1, `RWY ${rw} 觸地航向與跑道差 ${angDiff(f.heading, rwH).toFixed(2)} rad`);
  check(maxDev < 4, `RWY ${rw} 實飛偏離預覽路徑最大 ${maxDev.toFixed(1)}px`);
  check(maxJump < 5, `RWY ${rw} 單格位移 ${maxJump.toFixed(1)}px 異常`);
  check(maxRate < 2.2, `RWY ${rw} 轉彎率 ${maxRate.toFixed(2)} rad/s 過大`);
  console.log(`RWY ${rw}: 路徑 ${path.length} 點 最小半徑 ${minR.toFixed(1)} 實飛最大偏離 ${maxDev.toFixed(2)}px 最大轉彎率 ${maxRate.toFixed(2)} rad/s 觸地航向差 ${angDiff(f.heading, rwH).toFixed(3)}`);
}
if (fails.length) { console.log(`FAIL ${fails.length} 項`); process.exit(1); }
console.log('PASS：進場路徑為圓弧、實飛貼合、航向連續');
