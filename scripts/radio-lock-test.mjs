// 通話中鎖指令按鈕：指令復誦期間該班機所有指令 enabled=false 且 radioLocked，復誦結束後解鎖；別架班機不受影響。
// 用法：node scripts/radio-lock-test.mjs
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'radio-lock-'));
await build({
  entryPoints: { sim: join(root, 'src/game/simulation.ts'), stage1: join(root, 'src/game/stage1.ts'), tuning: join(root, 'src/game/tuning.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error',
});
const { AtcSimulation } = await import(pathToFileURL(join(out, 'sim.js')).href);
const { STAGE_1 } = await import(pathToFileURL(join(out, 'stage1.js')).href);
const { DEFAULT_TUNING } = await import(pathToFileURL(join(out, 'tuning.js')).href);

let seed = 5;
Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const s = new AtcSimulation(STAGE_1, {}, { ...DEFAULT_TUNING, baseTimeScale: 1 });
const fails = [];
let locked = 0, unlocked = 0, issued = 0;
for (let tick = 0; tick < 20 * 400 && issued < 8; tick++) {
  s.step(1 / 20);
  const st = s.state;
  // 通話中必鎖
  for (const f of st.flights) {
    const pending = st.pendingCommands.some((c) => c.flightId === f.id);
    const cmds = s.getContextCommands(f);
    if (pending) {
      locked++;
      if (cmds.some((c) => c.enabled)) fails.push(`${f.callsign} 通話中仍有可按指令 t=${st.elapsedTime.toFixed(1)}`);
      if (!cmds.every((c) => c.radioLocked)) fails.push(`${f.callsign} 通話中未標 radioLocked`);
    } else if (cmds.some((c) => c.radioLocked)) fails.push(`${f.callsign} 沒通話卻被鎖`);
    else unlocked++;
  }
  if (tick % 40 === 0) {
    for (const f of st.flights) {
      if (st.pendingCommands.some((c) => c.flightId === f.id)) continue;
      const en = s.getContextCommands(f).find((c) => c.enabled);
      if (!en) continue;
      en.onExecute();
      issued++;
      if (!st.pendingCommands.some((c) => c.flightId === f.id)) continue; // 即時指令（無復誦）
      if (s.getContextCommands(f).some((c) => c.enabled)) fails.push(`${f.callsign} 下令後立即仍可按`);
      break;
    }
  }
}
console.log(`鎖定幀=${locked} 未鎖幀=${unlocked} 下令=${issued}`);
if (locked === 0) fails.push('從未出現通話鎖（測試無效）');
if (fails.length) { console.error(fails.slice(0, 10).join('\n')); process.exit(1); }
console.log('radio-lock-test: PASS');
