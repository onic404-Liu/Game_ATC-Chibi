// 重飛航跡檢查：從進場各階段強制重飛，量測轉彎總量、最小轉彎半徑、是否出現掉頭。
// 用法：node scripts/go-around-path-test.mjs [--dump out.json]
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'ga-path-'));
await build({ entryPoints: ['simulation', 'stage1', 'tuning', 'map'].map((n) => join(root, `src/game/${n}.ts`)), bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error' });
const imp = (p) => import(pathToFileURL(join(out, p)).href);
const { AtcSimulation } = await imp('simulation.js'); const { STAGE_1 } = await imp('stage1.js'); const { DEFAULT_TUNING } = await imp('tuning.js');
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const DT = 1 / 60;
const dump = process.argv.includes('--dump') ? process.argv[process.argv.indexOf('--dump') + 1] : null;
const fails = []; const all = [];
for (const rw of ['09', '27']) for (const frac of [0.05, 0.2, 0.4, 0.6, 0.7]) {
  const s = new AtcSimulation({ ...STAGE_1, spawns: [], events: [], duration: 99999 }, {}, { ...DEFAULT_TUNING, noFail: true, stageDurationSec: 9999 }, 7);
  s.state.flights = []; s.state.wind.directionDeg = 270; s.state.wind.targetDeg = 270; s.state.wind.speedKt = 0; s.state.wind.targetKt = 0;
  s.debugSpawnHolding('B737'); const f = s.state.flights[0];
  s.selectFlight(f.id); s.getContextCommands(f).find((x) => x.label === `進場 RWY ${rw}`).onExecute();
  let t = 0, rem0 = 0, trig = false; const pts = [];
  while (t++ < 60 * 300) {
    s.step(DT);
    if (f.phase === 'GO_AROUND') pts.push([f.pos.x, f.pos.y, f.heading, f.gspeed ?? 0]);
    if ((f.phase === 'APPROACH' || f.phase === 'FINAL') && !rem0) { let tot = 0, cur = f.pos; for (const w of f.waypoints) { tot += Math.hypot(w.x - cur.x, w.y - cur.y); cur = w; } rem0 = tot; }
    if (rem0 && !trig && (f.phase === 'APPROACH' || f.phase === 'FINAL')) { let rem = 0, cur = f.pos; for (const w of f.waypoints) { rem += Math.hypot(w.x - cur.x, w.y - cur.y); cur = w; } if (rem <= rem0 * (1 - frac)) { trig = true; s.selectFlight(f.id); const c = s.getContextCommands(f).find((x) => x.label === '緊急重飛'); if (c?.enabled) c.onExecute(); else { fails.push('no cmd'); break; } } }
    if (trig && f.phase === 'HOLDING') break;
  }
  if (!trig || pts.length === 0) continue; // 這個比例之前就落地了，沒有重飛可量
  // 量測
  let turn = 0, maxRate = 0, minR = 1e9, maxCum = 0; let cum = 0, runDir = 0;
  for (let i = 1; i < pts.length; i++) { const dh = angDiff(pts[i - 1][2], pts[i][2]); turn += Math.abs(dh); const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (Math.abs(dh) > 1e-4) minR = Math.min(minR, d / Math.abs(dh)); maxRate = Math.max(maxRate, Math.abs(dh) / DT); }
  // 同方向連續轉彎量：以 0.5 秒為單位看轉向，連續同號累加
  for (let i = 30; i < pts.length; i += 30) { const dh = angDiff(pts[i - 30][2], pts[i][2]); if (Math.abs(dh) < 0.02) { cum = 0; runDir = 0; continue; } const dir = Math.sign(dh); if (dir !== runDir) cum = 0; runDir = dir; cum += Math.abs(dh); maxCum = Math.max(maxCum, cum); }
  const h0 = pts[0]?.[2] ?? 0; let maxFromStart = 0; for (const p of pts) maxFromStart = Math.max(maxFromStart, Math.abs(angDiff(h0, p[2])));
  const first1s = pts[Math.min(60, pts.length - 1)] ? Math.abs(angDiff(h0, pts[Math.min(60, pts.length - 1)][2])) : 0;
  const r = { rw, frac, joined: f.phase === 'HOLDING', sec: +(pts.length * DT).toFixed(1), totalTurnDeg: Math.round(turn * 57.3), sameDirTurnDeg: Math.round(maxCum * 57.3), first1sDeg: Math.round(first1s * 57.3), minRadius: +minR.toFixed(1), maxRateDegS: Math.round(maxRate * 57.3) };
  console.log(JSON.stringify(r)); all.push({ ...r, pts: pts.filter((_, i) => i % 6 === 0) });
  if (!r.joined) fails.push(`${rw}/${frac} 未併回盤旋`);
  if (r.sameDirTurnDeg > 340) fails.push(`${rw}/${frac} 同方向連續轉 ${r.sameDirTurnDeg}°（繞圈）`);
  if (r.minRadius < 50) fails.push(`${rw}/${frac} 轉彎半徑 ${r.minRadius}px 太小`);
  if (r.maxRateDegS > 45) fails.push(`${rw}/${frac} 轉彎角速度 ${r.maxRateDegS}°/s 太快`);
  if (r.first1sDeg > 25) fails.push(`${rw}/${frac} 拉起 1 秒內就轉了 ${r.first1sDeg}°（立刻轉彎）`);
  if (r.totalTurnDeg > 290) fails.push(`${rw}/${frac} 重飛總轉彎 ${r.totalTurnDeg}° 太多（多繞圈）`);
  if (r.sec > 60) fails.push(`${rw}/${frac} 重飛耗時 ${r.sec}s 太久`);
}
if (dump) writeFileSync(dump, JSON.stringify(all));
if (fails.length) { console.log('FAIL:\n' + fails.join('\n')); process.exit(1); }
console.log('go-around-path-test OK');
