// 比對兩份 sim-regression 輸出：忽略無線電與貓咪文字，確認遊戲狀態（分數、壓力、飛機、機門…）逐格一致。
// 用法：node scripts/compare-nonradio.mjs base.json new.json
import { readFileSync } from 'node:fs';

const IGNORE = new Set(['radioLog', 'radioQueue', 'radioAge', 'catMessage', 'catMood', 'catMessageTimer']);
const strip = (v) => JSON.stringify(v, (k, x) => (IGNORE.has(k) ? undefined : x));
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
let bad = 0;
if (a.length !== b.length) { console.log('場景數不同'); process.exit(1); }
a.forEach((ta, i) => {
  const tb = b[i];
  const evs = (t) => JSON.stringify(t.events.filter((e) => e[0] !== 'spk'));
  const snapsEq = ta.snaps.length === tb.snaps.length && ta.snaps.every((s, j) => strip(s) === strip(tb.snaps[j]));
  const ok = snapsEq && strip(ta.final) === strip(tb.final) && evs(ta) === evs(tb);
  if (!ok) { bad++; console.log(`差異：${ta.policy}#${ta.seed}`); }
});
console.log(bad === 0 ? `全部 ${a.length} 個場景的非無線電狀態逐格一致` : `${bad}/${a.length} 個場景有差異`);
process.exit(bad ? 1 : 0);
