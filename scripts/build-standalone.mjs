import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const assetsDir = path.join(rootDir, 'public', 'assets');
const outPath = path.join(rootDir, 'ATC-Chibi.html');

let html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');

// Inline CSS <link rel="stylesheet" ... href="./assets/...">
html = html.replace(/<link[^>]+rel="stylesheet"[^>]+href="\.\/([^"]+)"[^>]*>/g, (_, relPath) => {
  const css = fs.readFileSync(path.join(distDir, relPath), 'utf8');
  return `<style>\n${css}\n</style>`;
});

// Inline JS <script type="module" ... src="./assets/..."></script>
html = html.replace(/<script[^>]+type="module"[^>]+src="\.\/([^"]+)"[^>]*><\/script>/g, (_, relPath) => {
  const js = fs.readFileSync(path.join(distDir, relPath), 'utf8');
  return `<script type="module">\n${js}\n</script>`;
});

// Build lookup map of public/assets/* -> data URI
const assetDataUris = new Map();
for (const entry of fs.readdirSync(assetsDir)) {
  const ext = path.extname(entry).toLowerCase();
  if (!['.png', '.jpg', '.jpeg'].includes(ext)) continue;
  const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
  const buf = fs.readFileSync(path.join(assetsDir, entry));
  assetDataUris.set(`assets/${entry}`, `data:${mime};base64,${buf.toString('base64')}`);
}

// Replace every assets/<filename> occurrence across the inlined HTML/CSS/JS
for (const [assetPath, dataUri] of assetDataUris.entries()) {
  html = html.split(assetPath).join(dataUri);
}

fs.writeFileSync(outPath, html, 'utf8');
const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(`Built standalone ${outPath} (${kb} KB, ${assetDataUris.size} inlined assets)`);
