import { IslandCanvasRenderer } from './render/canvasRenderer';
import { ASSET_URLS, assets } from './render/assets';
import { PlaneSpriteAtlas } from './render/planeSprites';
import { Flight, FlightPhase } from './game/types';

assets.preloadCanvasAssets();

const libGrid = document.getElementById('library-grid');
if (libGrid) {
  for (const [key, url] of Object.entries(ASSET_URLS)) {
    const card = document.createElement('div');
    card.className = 'lib-card';
    const img = document.createElement('img');
    img.src = url;
    img.alt = key;
    const lbl = document.createElement('div');
    lbl.textContent = key;
    card.append(img, lbl);
    libGrid.appendChild(card);
  }
}

const atlas = new PlaneSpriteAtlas();
const sheet = atlas.buildSheet();
const sheetCanvas = document.getElementById('sheet') as HTMLCanvasElement;
sheetCanvas.width = sheet.width;
sheetCanvas.height = sheet.height;
sheetCanvas.getContext('2d')!.drawImage(sheet, 0, 0);
document.getElementById('download')!.addEventListener('click', () => {
  const a = document.createElement('a');
  a.download = 'plane_sprites.png';
  a.href = sheet.toDataURL('image/png');
  a.click();
});

// Live animation demo: one plane per animation state, drawn by the real game renderer.
const renderer = new IslandCanvasRenderer() as unknown as {
  drawFlight(ctx: CanvasRenderingContext2D, f: Flight, sel: boolean, t: number): void;
};
const demo: [string, Partial<Flight>][] = [
  ['盤旋', { phase: 'HOLDING', altitude: 1 }],
  ['加速', { phase: 'APPROACH', altitude: 1, speedMode: 'FAST', airline: 'BLU' }],
  ['五邊放輪', { phase: 'FINAL', altitude: 0.3, model: 'DH8B', airline: 'GRN' }],
  ['重飛', { phase: 'GO_AROUND', altitude: 0.8, visualMood: 'sweat', airline: 'RBW' }],
  ['觸地', { phase: 'LANDING_ROLL', altitude: 0, model: 'B777' }],
  ['滑行', { phase: 'TAXI_IN', altitude: 0, airline: 'GRN' }],
  ['整備中', { phase: 'TURNAROUND', altitude: 0, airline: 'BLU' }],
  ['開心 VIP', { phase: 'TAXI_OUT', altitude: 0, visualMood: 'happy', airline: 'CRN', special: 'VIP' }],
  ['緊急 SOS', { phase: 'FINAL', altitude: 0.4, model: 'B737', airline: 'RBW', special: 'SOS' }],
  ['爬升', { phase: 'CLIMB_OUT', altitude: 0.9, model: 'B777', airline: 'CRN' }],
];
const flights = demo.map(([, d], i) => ({
  id: `D${i}`, callsign: demo[i][0], airline: 'CRN', model: 'B737', special: 'NONE', heading: 0, bankAngle: 0,
  speedMode: 'NORMAL', blinkTimer: 2, visualMood: 'normal', phaseTimer: 0, phaseDuration: 3,
  pos: { x: 0, y: 0 }, ...d,
}) as unknown as Flight);

const live = document.getElementById('live') as HTMLCanvasElement;
const ctx = live.getContext('2d')!;
let last = performance.now();
function tick(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  ctx.clearRect(0, 0, live.width, live.height);
  flights.forEach((f, i) => {
    f.pos = { x: 85 + (i % 5) * 180, y: 105 + Math.floor(i / 5) * 150 + f.altitude * 16 };
    f.blinkTimer -= dt;
    if (f.blinkTimer < -0.15) f.blinkTimer = 2 + Math.random() * 2;
    if ((f.phase as FlightPhase) === 'LANDING_ROLL') f.phaseTimer = (f.phaseTimer + dt) % 1.6;
    renderer.drawFlight(ctx, f, i === 0, now / 1000);
  });
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
