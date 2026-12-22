// 預報視窗測試：預報算出的推薦跑道換邊、關閉、雷雨雲時間，要和實際模擬跑出來的一致。
// 用法：node scripts/forecast-test.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'forecast-test-'));
await build({
  entryPoints: {
    simulation: join(root, 'src/game/simulation.ts'),
    stage1: join(root, 'src/game/stage1.ts'),
    stage2: join(root, 'src/game/stage2.ts'),
    stage3: join(root, 'src/game/stage3.ts'),
    tuning: join(root, 'src/game/tuning.ts'),
    forecast: join(root, 'src/game/forecast.ts'),
  },
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const load = (n) => import(pathToFileURL(join(out, `${n}.js`)).href);
const { AtcSimulation } = await load('simulation');
const { STAGE_1 } = await load('stage1');
const { STAGE_2 } = await load('stage2');
const { STAGE_3 } = await load('stage3');
const { DEFAULT_TUNING } = await load('tuning');
const { computeForecast } = await load('forecast');

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('✗', m); } };
const tuning = { ...DEFAULT_TUNING, baseTimeScale: 1 };

// Stage 1、2 沒有風變化：預報應是安靜的，推薦跑道一路 09
for (const st of [STAGE_1, STAGE_2]) {
  const s = new AtcSimulation(st, {}, tuning, 1);
  const f = computeForecast(st, s.state, tuning);
  ok(f.items.length === 0, `Stage ${st.id} 不該有預告：${JSON.stringify(f.items)}`);
  ok(f.runways['09'].every((x) => x.state === 'rec'), `Stage ${st.id} RWY 09 全程應為逆風推薦`);
  ok(f.thunder.length === 0, `Stage ${st.id} 不該有雷雨`);
}

// Stage 3：從開頭預報，和實際模擬逐項比對
{
  const horizon = STAGE_3.duration;
  const s0 = new AtcSimulation(STAGE_3, {}, tuning, 1);
  const f = computeForecast(STAGE_3, s0.state, tuning, horizon);
  const real = { rec: [], lock: [], storm: [] };
  const s = new AtcSimulation(STAGE_3, {}, tuning, 1);
  let prevRec = s.state.wind.recommendedRunway, prevLock = s.state.wind.lockedRunway, prevStorm = false;
  for (let i = 0; i < horizon * 20; i++) {
    s.step(1 / 20);
    const w = s.state.wind;
    const t = s.state.elapsedTime;
    if (w.recommendedRunway !== prevRec) { real.rec.push([t, w.recommendedRunway]); prevRec = w.recommendedRunway; }
    if (w.lockedRunway !== prevLock) { real.lock.push([t, w.lockedRunway]); prevLock = w.lockedRunway; }
    if (s.state.thundercloud.active !== prevStorm) { real.storm.push([t, s.state.thundercloud.active]); prevStorm = s.state.thundercloud.active; }
  }
  const segStarts = (runway, state) => f.runways[runway].filter((x) => x.state === state).map((x) => x.fromSec);
  ok(real.rec.length >= 1, '實際模擬應有推薦跑道換邊');
  for (const [t, r] of real.rec) {
    const p = segStarts(r, 'rec').find((x) => Math.abs(x - t) <= 1);
    ok(p !== undefined, `RWY ${r} 實際在 ${t.toFixed(1)}s 變推薦，預報沒對上（${segStarts(r, 'rec')}）`);
  }
  for (const [t, r] of real.lock.filter((x) => x[1])) {
    const p = segStarts(r, 'locked').find((x) => Math.abs(x - t) <= 1);
    ok(p !== undefined, `RWY ${r} 實際在 ${t.toFixed(1)}s 關閉，預報沒對上`);
  }
  ok(real.storm.length === 2 && f.thunder.length === 1, `雷雨應一起一落：實際 ${real.storm.length} 預報 ${f.thunder.length}`);
  if (real.storm.length === 2 && f.thunder.length === 1) {
    ok(Math.abs(f.thunder[0].fromSec - real.storm[0][0]) <= 1, '雷雨開始時間對不上');
    ok(Math.abs(f.thunder[0].toSec - real.storm[1][0]) <= 1, '雷雨結束時間對不上');
  }
  ok(f.items.some((i) => i.level === 'notice' && i.text.includes('風向即將轉變')), '應有風向轉變預告');
  ok(f.items.some((i) => i.level === 'warning' && i.text.includes('將暫停使用')), '應有關閉警告');
  ok(f.items.every((it, i, a) => i === 0 || a[i - 1].inSec <= it.inSec), '預告應依時間排序');
}

// 中途預報：跑到 100 秒再看，只剩未發生的事件，倒數從現在算起
{
  const s = new AtcSimulation(STAGE_3, {}, tuning, 1);
  for (let i = 0; i < 100 * 20; i++) s.step(1 / 20);
  const f = computeForecast(STAGE_3, s.state, tuning);
  ok(!f.items.some((i) => i.text.includes('風向即將轉變')), '100 秒後不該再預告已發生的風向警告');
  const storm = f.items.find((i) => i.text.includes('雷雨雲將出現'));
  const stormAt = STAGE_3.events.find((e) => e.kind === 'THUNDERCLOUD_START').atElapsedSec;
  ok(storm && Math.abs(storm.inSec - (stormAt - 100)) < 1, `雷雨應在約 ${stormAt - 100} 秒後，實際 ${storm?.inSec}`);
}

if (fails) { console.log(`forecast-test 失敗 ${fails} 項`); process.exit(1); }
console.log('forecast-test 全部通過');
