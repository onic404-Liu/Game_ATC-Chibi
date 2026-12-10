// 可重現的隨機數（mulberry32）：中止起飛、順風重飛等機率判定一律用這個，不用 Math.random，
// 這樣同一個種子重打一次會得到同樣的結果，測試與回放都能重現。
import { SimContext } from './types';

export function nextRandom(ctx: SimContext): number {
  const a = (ctx.state.rngState + 0x6d2b79f5) >>> 0;
  ctx.state.rngState = a;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
