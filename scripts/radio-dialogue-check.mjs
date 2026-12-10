// 無頭驗證無線電對話：每一道塔台指令都必須依序出現「塔台指令 → 機師復誦 → 動作開始」，並印出樣本對話。
// 用法：node scripts/radio-dialogue-check.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'radio-check-'));
await build({
  entryPoints: { sim: join(root, 'src/game/simulation.ts'), stage1: join(root, 'src/game/stage1.ts'), tuning: join(root, 'src/game/tuning.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const { AtcSimulation } = await import(pathToFileURL(join(out, 'sim.js')).href);
const { STAGE_1 } = await import(pathToFileURL(join(out, 'stage1.js')).href);
const { DEFAULT_TUNING } = await import(pathToFileURL(join(out, 'tuning.js')).href);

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

const endTime = new Map();
const seen = new Map();   // id -> msg
const order = [];         // 依出現順序
let towerCommands = 0;
let samples = [];
const errors = [];

for (const seed of [1, 2, 3, 41, 42]) {
  const rng = mulberry32(seed);
  Math.random = mulberry32(seed * 7919 + 13);
  const s = new AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, noFail: true, baseTimeScale: 1 });
  const dt = 1 / 20;
  for (let tick = 0; tick < 20 * 260; tick++) {
    endTime.set(seed, s.state.elapsedTime);
    if (s.state.isVictory || s.state.isGameOver) break;
    if (tick % 10 === 0) {
      const live = s.state.flights.filter((f) => ['HOLDING', 'READY_DEP', 'HOLD_SHORT', 'APPROACH', 'FINAL'].includes(f.phase));
      if (live.length) {
        const pick = live[Math.floor(rng() * live.length)];
        s.selectFlight(pick.id);
        const en = s.getContextCommands(s.getSelectedFlight()).filter((c) => c.enabled);
        if (en.length && rng() < 0.8) en[Math.floor(rng() * en.length)].onExecute();
      }
    }
    s.step(dt);
    for (const m of [...s.state.radioLog].reverse()) {
      if (!seen.has(m.id)) { seen.set(m.id, { ...m, seed }); order.push(m.id); }
    }
  }
}

const byEx = new Map();
for (const id of order) {
  const m = seen.get(id);
  if (!m.exchangeId) continue;
  if (!byEx.has(m.exchangeId)) byEx.set(m.exchangeId, []);
  byEx.get(m.exchangeId).push(m);
}
let complete = 0;
for (const [xid, msgs] of byEx) {
  towerCommands++;
  const roles = msgs.map((m) => m.role).join('>');
  if (msgs[0].time > endTime.get(msgs[0].seed) - 8) continue; // 場景結束前 8 秒內才發出的指令（要等復誦念完才動作），後續行尚未到時間
  if (roles !== 'tower>pilot>event') { errors.push(`對話 ${xid} 順序錯誤：${roles}`); continue; }
  const [t, p, a] = msgs;
  if (!(t.time <= p.time && p.time < a.time)) errors.push(`對話 ${xid} 時間順序錯誤 ${t.time}/${p.time}/${a.time}`);
  if (!p.spokenText || !t.spokenText) errors.push(`對話 ${xid} 缺英文語音`);
  const cs = t.text.match(/[A-Z]{3}\d{3}/)?.[0];
  if (cs && (!p.text.includes(cs) || !a.text.includes(cs))) errors.push(`對話 ${xid} 呼號不一致`);
  complete++;
  if (samples.length < 6 && !samples.some((x) => x[0].sender === t.sender && x[0].text.slice(0, 8) === t.text.slice(0, 8))) samples.push(msgs);
}
console.log(`指令對話 ${towerCommands} 組，完整（塔台→復誦→動作）${complete} 組，場景尾端尚未播完 ${towerCommands - complete - errors.length} 組，錯誤 ${errors.length}`);
for (const e of errors.slice(0, 10)) console.log('✗', e);
console.log('\n=== 樣本對話 ===');
for (const msgs of samples) {
  for (const m of msgs) console.log(`${m.time.toFixed(1).padStart(6)}s [${m.role}] ${m.text}${m.spokenText ? `\n         “${m.spokenText}”` : ''}`);
  console.log('');
}
process.exit(errors.length ? 1 : 0);
