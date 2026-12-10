// 場景繪圖回歸測試：在無頭 Chromium 以固定時間點／狀態繪出各圖層，輸出畫素 SHA-256。
// 用法：node scripts/render-regression.mjs [輸出JSON]   （重構前後各跑一次比對；需要 playwright）
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'render-reg-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, `
import { drawAirfield, drawBackdrop, drawIsland, drawTerminal, drawThundercloud, drawTowersAndFlora } from ${JSON.stringify(join(root, 'src/render/scene'))};
import { assets, ASSET_URLS } from ${JSON.stringify(join(root, 'src/render/assets.ts'))};
import { createFreshState } from ${JSON.stringify(join(root, 'src/game/sim/initialState.ts'))};
import { DEFAULT_TUNING } from ${JSON.stringify(join(root, 'src/game/tuning.ts'))};

async function sha(canvas) {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const buf = await blob.arrayBuffer();
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
(window as any).run = async () => {
  for (const k of Object.keys(ASSET_URLS)) {
    const img = new Image();
    await new Promise((res) => { img.onload = img.onerror = res; img.src = (ASSET_URLS as any)[k]; });
  }
  assets.preloadCanvasAssets();
  await new Promise((r) => setTimeout(r, 1500));
  const out: Record<string, string> = {};
  const canvas = document.createElement('canvas');
  canvas.width = 1200; canvas.height = 800;
  const ctx = canvas.getContext('2d')!;
  const variants: Array<[string, (s: any) => void]> = [
    ['init', () => {}],
    ['wind270', (s) => { s.wind.directionDeg = 270; s.wind.speedKt = 14; s.wind.recommendedRunway = '27'; }],
    ['gates', (s) => { s.gates.G1.occupiedBy = 'x'; s.gates.G2.reservedBy = 'y'; s.gates.G3.occupiedBy = 'z'; s.selectedFlightId = null; }],
    ['storm', (s) => { s.thundercloud.active = true; s.thundercloud.timer = 5; s.thundercloud.flashTimer = 0.35; }],
  ];
  for (const t of [0, 1.37, 5.5, 12.25, 33.9]) {
    for (const [name, mut] of variants) {
      const state = createFreshState(DEFAULT_TUNING);
      mut(state);
      const layers: Array<[string, () => void]> = [
        ['backdrop', () => drawBackdrop(ctx, t)],
        ['island', () => drawIsland(ctx, t)],
        ['airfield', () => drawAirfield(ctx, state, t)],
        ['terminal', () => drawTerminal(ctx, state, t)],
        ['towers', () => drawTowersAndFlora(ctx, t)],
        ['thunder', () => drawThundercloud(ctx, state, t)],
      ];
      for (const [ln, fn] of layers) {
        ctx.clearRect(0, 0, 1200, 800);
        fn();
        out[\`\${name}@\${t}/\${ln}\`] = await sha(canvas);
      }
      ctx.clearRect(0, 0, 1200, 800);
      for (const [, fn] of layers) fn();
      out[\`\${name}@\${t}/ALL\`] = await sha(canvas);
    }
  }
  return out;
};
`);
const bundle = join(tmp, 'harness.js');
await build({ entryPoints: [entry], bundle: true, format: 'iife', outfile: bundle, logLevel: 'error', loader: { '.ts': 'ts' } });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file;
  if (url === '/' || url === '/index.html') {
    res.setHeader('content-type', 'text/html');
    res.end('<!doctype html><body><script src="/harness.js"></script></body>');
    return;
  }
  if (url === '/harness.js') file = bundle;
  else file = join(root, 'public', url);
  if (!existsSync(file)) { res.statusCode = 404; res.end(); return; }
  res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = createRequire('/usr/lib/node_modules/')('playwright'); }
const browser = await playwright.chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(`http://localhost:${port}/`);
const out = await page.evaluate(() => window.run());
await browser.close();
server.close();
const json = JSON.stringify(out, null, 1);
if (process.argv[2]) writeFileSync(process.argv[2], json);
const keys = Object.keys(out);
console.log(`${keys.length} 張畫面`, 'blank=', new Set(Object.values(out)).size, '種不同畫素雜湊');
