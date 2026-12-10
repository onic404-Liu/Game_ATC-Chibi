// 固定亂數種子的裝飾配置（星光、波紋、草地花叢）。注意：共用同一個 rand，宣告順序不可更動。
import { islandToWorld, WORLD_HEIGHT, WORLD_WIDTH } from '../../game/map';
import { Vec2 } from '../../game/types';
import { TAU } from './common';

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261207);

export const horizonY = (x: number) => 246 - 24 * (1 - (2 * x / WORLD_WIDTH - 1) ** 2);

export const SPARKLES = Array.from({ length: 30 }, () => {
  const x = rand() * WORLD_WIDTH;
  return { x, y: horizonY(x) + 20 + rand() * (WORLD_HEIGHT - horizonY(x) - 30), phase: rand() * TAU, size: 2 + rand() * 2.5 };
});

export const WAVES = Array.from({ length: 16 }, () => {
  const x = rand() * WORLD_WIDTH;
  return { x, y: horizonY(x) + 30 + rand() * (WORLD_HEIGHT - horizonY(x) - 40), phase: rand() * TAU, len: 26 + rand() * 26 };
});

/** True where grass decorations would collide with paved areas or buildings. */
function isPaved(u: number, v: number): boolean {
  if (v > 0.19 && v < 0.35) return true; // runway
  if (u > 0.11 && u < 0.89 && v > 0.33 && v < 0.55) return true; // connectors + taxiway
  if (u > 0.14 && u < 0.86 && v > 0.53) return true; // apron + terminal
  if (u > 0.68 && u < 0.84 && v < 0.2) return true; // control tower
  if (u > 0.85 && u < 0.93 && v > 0.42 && v < 0.6) return true; // sub tower
  return false;
}

export const GRASS_DECOR = (() => {
  const out: { p: Vec2; kind: 'tuft' | 'flower'; color: string }[] = [];
  const flowerColors = ['#ff9ec7', '#ffffff', '#ffe066', '#c9a7ff'];
  let guard = 0;
  while (out.length < 70 && guard++ < 2000) {
    const u = 0.02 + rand() * 0.96;
    const v = 0.03 + rand() * 0.95;
    if (isPaved(u, v)) continue;
    const flower = rand() < 0.35;
    out.push({ p: islandToWorld(u, v), kind: flower ? 'flower' : 'tuft', color: flowerColors[Math.floor(rand() * 4)] });
  }
  return out.sort((a, b) => a.p.y - b.p.y);
})();

// ---------- helpers ----------
