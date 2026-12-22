import './style.css';
import { SoundEngine } from './audio/sound';
import { AIRLINES, GATE_ORDER, GROUND_NODES, gateWithShape } from './game/map';
import { nextStepFor, stripRoute, stripTimer } from './game/nextStep';
import { gateRouteFor } from './game/sim/gateRoute';
import { forkOptionByDirection, nextForkOption } from './game/sim/routeEdit';
import { AtcSimulation } from './game/simulation';
import { DEV_MODE, stageFromUrl } from './devMode';
import { GameTuning, getModifiedKeys, loadTuning, saveTuning } from './game/tuning';
import { computePunctuality } from './game/punctuality';
import { recordResult, STAGES, STAGE_LIST } from './game/stages';
import { isAutoFlight } from './game/sim/seats';
import { specialMark } from './game/sim/special';
import { StageDef } from './game/stage1';
import { TitleScreen } from './ui/titleScreen';
import { showResultDialog } from './ui/resultDialog';
import { createStressFeedback } from './ui/stressFeedback';
import { CatMood, Flight, GateId, WindState } from './game/types';
import { renderForecast } from './ui/forecastPanel';
import { fmtWindDeg, headwindKt, tailwindKt } from './game/sim/wind';
import { applyUiAssetCssVars, ASSET_URLS, assets } from './render/assets';
import { IslandCanvasRenderer } from './render/canvasRenderer';
import { compactStatus, compactStep } from './ui/compactText';
import { LowPolyRenderer } from './render/lowpoly/LowPolyRenderer';
import { SpaceRenderer } from './render/space/SpaceRenderer';
import { installSpaceTheme, isSpaceTheme } from './theme/space';
import { hitTestRadar, renderSectorRadar } from './render/radarRenderer';
import { FlightMenu, type Rect } from './ui/flightMenu';
import { installStageScale } from './ui/stageScale';
import { RadioHistory } from './ui/radioHistory';
import type { TuningPanelController } from './ui/tuningPanel';
import { setTutorialAutoStart, shouldAutoStartTutorial, Tutorial, getTutorialPref } from './ui/tutorial';

if (isSpaceTheme) installSpaceTheme(document.body);
installStageScale(document.getElementById('app') as HTMLElement);
applyUiAssetCssVars();
assets.preloadCanvasAssets();

// 資料條底圖載入失敗時退回純色底（顏色取自航空公司淺色）
const stripArtProbe = new Image();
stripArtProbe.onerror = () => (document.getElementById('app') as HTMLElement).classList.add('no-strip-art');
stripArtProbe.src = ASSET_URLS.ui_strip_CRN;

// 調校值存在瀏覽器裡（調校面板可隨時改：遊戲時間、飛機數量、飛行／滑行速度等），下次開啟沿用
const initialTuning = loadTuning();
const sound = new SoundEngine();
sound.speechRate = initialTuning.radioSpeechRate;
sound.speechCooldownMs = initialTuning.radioCooldownSec * 1000;

// ?skin=lowpoly：低多邊形等距美術版（只換畫面，遊戲邏輯與 UI 完全共用）
const skinLowPoly = new URLSearchParams(location.search).get('skin') === 'lowpoly' || (window as unknown as { __FORCE_SKIN?: string }).__FORCE_SKIN === 'lowpoly';
if (skinLowPoly) document.documentElement.classList.add('skin-lowpoly');
const renderer: IslandCanvasRenderer = isSpaceTheme ? new SpaceRenderer() : skinLowPoly ? new LowPolyRenderer() : new IslandCanvasRenderer();
renderer.isAuto = (f) => isAutoFlight(sim, f);
renderer.tuning = { ...initialTuning };

// 壓力回饋（sim 的 onStress 會呼叫它；DOM 元素在 index.html 已存在，腳本在 body 尾端執行）
const stressFeedback = createStressFeedback({
  shell: document.getElementById('app') as HTMLElement,
  flash: document.getElementById('stress-flash') as HTMLElement,
  plaque: document.getElementById('plaque-stress') as HTMLElement,
  toasts: document.getElementById('stress-toasts') as HTMLElement,
});

const sim = new AtcSimulation(
  STAGES[0],
  {
    onSound: (cue) => sound.play(cue),
    onStress: (e) => stressFeedback.show(e),
    onRelief: (amount) => stressFeedback.showRelief(amount),
    onRadioSpeak: (text, role) => sound.speakRadio(text, role),
  },
  initialTuning
);
if (import.meta.env.DEV) (window as unknown as { __sim: AtcSimulation }).__sim = sim; // 只在開發模式提供，給瀏覽器實測用

// DOM references
const islandCanvas = document.getElementById('island-canvas') as HTMLCanvasElement;
const radarCanvas = document.getElementById('radar-canvas') as HTMLCanvasElement;

const hudTimer = document.getElementById('hud-timer') as HTMLElement;
const hudScore = document.getElementById('hud-score') as HTMLElement;
const hudCombo = document.getElementById('hud-combo') as HTMLElement;
const hudStressEmoji = document.getElementById('hud-stress-emoji') as HTMLImageElement;
const hudStressPct = document.getElementById('hud-stress-pct') as HTMLElement;
const hudStressBar = document.getElementById('hud-stress-bar') as HTMLElement;

const hudWindDeg = document.getElementById('hud-wind-deg') as HTMLElement;
const hudWindRwy = document.getElementById('hud-wind-rwy') as HTMLElement;
const hudWindDetail = document.getElementById('hud-wind-detail') as HTMLElement;
const forecastPanel = document.getElementById('forecast-panel') as HTMLElement;
const windDial = document.getElementById('wind-dial') as unknown as SVGElement;
const windArrow = document.getElementById('wd-arrow') as unknown as SVGGElement;
const windEnd09 = document.getElementById('wd-09') as unknown as SVGTextElement;
const windEnd27 = document.getElementById('wd-27') as unknown as SVGTextElement;
const hudCounts = document.getElementById('hud-counts') as HTMLElement;

const catPortrait = document.getElementById('cat-portrait') as HTMLImageElement;
const catMessage = document.getElementById('cat-message') as HTMLElement;
const radioBar = document.querySelector('.radio-bar') as HTMLElement;
const radioText = document.getElementById('radio-text') as HTMLElement;
const radioHistoryPanel = document.getElementById('radio-history') as HTMLElement;
const radioHistory = new RadioHistory(radioBar, radioText, radioHistoryPanel, () => sound.speechStatus);

const gatesRow = document.getElementById('gates-row') as HTMLDivElement;
const stripsList = document.getElementById('flight-strips-list') as HTMLDivElement;
const selectedHeader = document.getElementById('selected-header') as HTMLDivElement;
const commandGrid = document.getElementById('command-grid') as HTMLDivElement;
const flightMenu = new FlightMenu(document.getElementById('flight-menu') as HTMLElement);

const btnRestart = document.getElementById('btn-restart') as HTMLButtonElement;
const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
const btnSpeed = document.getElementById('btn-speed') as HTMLButtonElement;
const btnAudio = document.getElementById('btn-audio') as HTMLButtonElement;
const btnHelp = document.getElementById('btn-help') as HTMLButtonElement;
const btnTuning = document.getElementById('btn-tuning') as HTMLButtonElement;
const badgeTuningCount = document.getElementById('badge-tuning-count') as HTMLSpanElement;
const tuningHost = document.getElementById('tuning-panel-host') as HTMLElement;
const btnZoom = document.getElementById('btn-zoom') as HTMLButtonElement;
const btnFast = document.getElementById('btn-fast') as HTMLButtonElement;

const badgeSpeed = document.getElementById('badge-speed') as HTMLSpanElement;
const badgeAudio = document.getElementById('badge-audio') as HTMLSpanElement;
const badgeFast = document.getElementById('badge-fast') as HTMLSpanElement;

const helpDialog = document.getElementById('help-dialog') as HTMLDialogElement;
const btnTutorialReplay = document.getElementById('btn-tutorial-replay') as HTMLButtonElement;
const chkTutorialAuto = document.getElementById('chk-tutorial-auto') as HTMLInputElement;
const resultDialog = document.getElementById('result-dialog') as HTMLDialogElement;

function updateTuningBadge(tuning: GameTuning): void {
  const count = getModifiedKeys(tuning).length;
  badgeTuningCount.hidden = count === 0;
  badgeTuningCount.textContent = String(count);
}

function applyTuning(next: GameTuning): void {
  sim.setTuning(next);
  renderer.tuning = { ...next };
  sound.speechRate = next.radioSpeechRate;
  sound.speechCooldownMs = next.radioCooldownSec * 1000;
  saveTuning(next);
  updateTuningBadge(next);
  lastUiFingerprint = '';
}

/** 重開本關：換新盤面並清掉各種殘留的提示、語音。 */
function resetStage(): void {
  sim.reset();
  stressFeedback.clear();
  sound.clearSpeech();
  resultShown = false;
  lastUiFingerprint = '';
}

// 調校面板（常駐，按右上角「調校」或 T 鍵開關）：動態載入，不拖慢首頁
let tuningPanel: TuningPanelController | null = null;
const createTuningPanel = (Panel: typeof TuningPanelController): TuningPanelController => new Panel(tuningHost, sim.tuning, {
  onChange: (next) => applyTuning(next),
  onResetStage: () => {
    sound.play('click');
    resetStage();
  },
  onSpawnHolding: (model) => {
    sim.debugSpawnHolding(model);
    lastUiFingerprint = '';
  },
  onSpawnTakeoff: () => {
    sim.debugSpawnTakeoffReady();
    lastUiFingerprint = '';
  },
  onTestMessage: () => {
    sim.debugTriggerMessageTest();
    lastUiFingerprint = '';
  },
  onToggleThunder: () => {
    sim.debugToggleThundercloud();
    lastUiFingerprint = '';
  },
});
void import('./ui/tuningPanel').then(({ TuningPanelController: Panel }) => (tuningPanel = createTuningPanel(Panel)));
updateTuningBadge(sim.tuning);

// Pre-mount all 4 cat mood portraits and 3 stress face icons at startup so switching moods
// toggles `.hidden` cleanly without re-fetching images mid-session.
const CAT_FALLBACK_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#d9f6ff"/><circle cx="50" cy="54" r="28" fill="#f7a852" stroke="#241b16" stroke-width="4"/><circle cx="40" cy="52" r="4" fill="#241b16"/><circle cx="60" cy="52" r="4" fill="#241b16"/></svg>`
  );

function attachCatFallback(img: HTMLImageElement): void {
  img.addEventListener('error', () => {
    if (!img.src.startsWith('data:image/svg')) {
      img.src = CAT_FALLBACK_SVG;
    }
  });
}

attachCatFallback(catPortrait);
attachCatFallback(document.getElementById('result-cat') as HTMLImageElement);
catPortrait.src = ASSET_URLS.cat_normal;

const catRing = catPortrait.parentElement as HTMLElement;
const createMountedCatImg = (mood: CatMood): HTMLImageElement => {
  const img = document.createElement('img');
  img.alt = '貓咪管制教官';
  img.hidden = true;
  attachCatFallback(img);
  img.src =
    mood === 'happy'
      ? ASSET_URLS.cat_happy
      : mood === 'alert'
      ? ASSET_URLS.cat_alert
      : ASSET_URLS.cat_victory;
  catRing.appendChild(img);
  return img;
};

const catImgs: Record<CatMood, HTMLImageElement> = {
  normal: catPortrait,
  happy: createMountedCatImg('happy'),
  alert: createMountedCatImg('alert'),
  victory: createMountedCatImg('victory'),
};

type StressTier = 'happy' | 'sweat' | 'angry';
const createMountedStressImg = (tier: StressTier): HTMLImageElement => {
  const img = document.createElement('img');
  img.className = 'stress-face-icon';
  img.alt = '壓力狀態';
  img.hidden = true;
  img.src = tier === 'sweat' ? ASSET_URLS.ui_stress_sweat : ASSET_URLS.ui_stress_angry;
  hudStressEmoji.insertAdjacentElement('afterend', img);
  return img;
};

hudStressEmoji.src = ASSET_URLS.ui_stress_happy;
const stressImgs: Record<StressTier, HTMLImageElement> = {
  happy: hudStressEmoji,
  sweat: createMountedStressImg('sweat'),
  angry: createMountedStressImg('angry'),
};

let lastCatMood: CatMood = 'normal';
let lastStressTier: StressTier = 'happy';

const tutorial = new Tutorial({
  sim,
  shell: document.getElementById('app') as HTMLElement,
  viewport: document.querySelector('.viewport-area') as HTMLElement,
  canvas: islandCanvas,
  renderer,
  catImageUrl: ASSET_URLS.cat_normal,
  restartStage: resetStage,
  refreshUi: () => {
    lastUiFingerprint = '';
  },
});

btnTutorialReplay.addEventListener('click', () => {
  helpDialog.close();
  tutorial.start();
});
chkTutorialAuto.addEventListener('change', () => setTutorialAutoStart(chkTutorialAuto.checked));

// 路線分岔點：點一下換下一條分支，拖向另一條滑行道換路（內部走 sim.rerouteTaxi）
let forkDrag: { hit: NonNullable<ReturnType<typeof renderer.hitTestFork>>; x: number; y: number; moved: boolean } | null = null;
let suppressNextClick = false;
islandCanvas.style.touchAction = 'none';
islandCanvas.addEventListener('pointerdown', (e) => {
  const hit = renderer.hitTestFork(islandCanvas, e.clientX, e.clientY);
  if (!hit) return;
  forkDrag = { hit, x: e.clientX, y: e.clientY, moved: false };
  renderer.dragFork = { node: hit.fork.node, alt: null };
  islandCanvas.setPointerCapture(e.pointerId);
  e.preventDefault();
});
islandCanvas.addEventListener('pointermove', (e) => {
  if (!forkDrag) {
    islandCanvas.style.cursor = renderer.hitTestFork(islandCanvas, e.clientX, e.clientY) ? 'grab' : '';
    return;
  }
  if (Math.hypot(e.clientX - forkDrag.x, e.clientY - forkDrag.y) > 8) forkDrag.moved = true;
  if (!forkDrag.moved) return;
  const w = renderer.clientToWorld(islandCanvas, e.clientX, e.clientY);
  const from = GROUND_NODES[forkDrag.hit.fork.node].pos;
  const alt = forkOptionByDirection(forkDrag.hit.fork, { x: w.x - from.x, y: w.y - from.y });
  renderer.dragFork = { node: forkDrag.hit.fork.node, alt };
});
const endForkDrag = (commit: boolean): void => {
  if (!forkDrag) return;
  const { hit, moved } = forkDrag;
  const alt = moved ? renderer.dragFork?.alt ?? null : null;
  forkDrag = null;
  renderer.dragFork = null;
  suppressNextClick = true;
  if (!commit) return;
  const target = moved ? alt : nextForkOption(hit.fork, gateRouteFor(sim.state.flights.find((f) => f.id === hit.flightId)!, hit.gate)?.nodes ?? []);
  if (target && sim.rerouteTaxi(hit.flightId, hit.fork.node, target)) lastUiFingerprint = '';
};
islandCanvas.addEventListener('pointerup', () => endForkDrag(true));
islandCanvas.addEventListener('pointercancel', () => endForkDrag(false));

// UI interaction handlers
islandCanvas.addEventListener('click', (e) => {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  const hit = renderer.hitTestFlight(islandCanvas, e.clientX, e.clientY, sim.state);
  if (hit) {
    sim.selectFlight(hit.id);
    lastUiFingerprint = '';
  } else if (sim.state.selectedFlightId) {
    sim.selectFlight(null);
    lastUiFingerprint = '';
  }
});

radarCanvas.addEventListener('click', (e) => {
  const hit = hitTestRadar(radarCanvas, e.clientX, e.clientY, sim.state);
  if (hit) {
    sim.selectFlight(hit.id);
    lastUiFingerprint = '';
  }
});
radarCanvas.style.cursor = 'pointer';

btnRestart.addEventListener('click', () => {
  sound.play('click');
  if (tutorial.active) {
    tutorial.start();
    return;
  }
  resetStage();
});

const handleSpeedCycle = () => {
  sim.cycleSimSpeed();
  lastUiFingerprint = '';
};
btnPause.addEventListener('click', () => {
  if (tutorial.active || titleScreen.visible) return;
  sim.togglePause();
  lastUiFingerprint = '';
});
btnSpeed.addEventListener('click', handleSpeedCycle);
btnFast.addEventListener('click', handleSpeedCycle);

btnAudio.addEventListener('click', () => {
  const mode = sound.cycleMode();
  if (mode === 'ALL') {
    badgeAudio.hidden = true;
    btnAudio.classList.remove('is-muted', 'sfx-only');
  } else if (mode === 'SFX_ONLY') {
    badgeAudio.hidden = true;
    btnAudio.classList.add('sfx-only');
    btnAudio.classList.remove('is-muted');
  } else {
    badgeAudio.hidden = true;
    btnAudio.classList.remove('sfx-only');
    btnAudio.classList.add('is-muted');
  }
  btnAudio.title = mode === 'ALL' ? '音效＋無線電語音' : mode === 'SFX_ONLY' ? '僅音效 (靜音語音)' : '靜音';
});

btnZoom.addEventListener('click', () => {
  sound.play('click');
  const zm = renderer.toggleZoom();
  btnZoom.classList.toggle('is-active', zm === 'ZOOM_ISLAND');
});

btnHelp.addEventListener('click', () => {
  sound.play('click');
  if (tutorial.active) return;
  if (!sim.state.isPaused) sim.togglePause();
  chkTutorialAuto.checked = getTutorialPref() !== 'off';
  helpDialog.showModal();
  lastUiFingerprint = '';
});

btnTuning.addEventListener('click', () => {
  sound.play('click');
  const open = tuningPanel?.toggle() ?? false;
  btnTuning.classList.toggle('is-open', open);
});

helpDialog.addEventListener('close', () => {
  const val = helpDialog.returnValue;
  helpDialog.returnValue = '';
  if (val === 'menu') goToStageSelect();
  else if (!tutorial.active && !titleScreen.visible) {
    sim.state.isPaused = false; // 打開說明時會自動暫停，關掉就繼續
    lastUiFingerprint = '';
  }
});

resultDialog.addEventListener('close', () => {
  const val = resultDialog.returnValue;
  resultDialog.returnValue = '';
  if (val === 'replay') resetStage();
  else if (val === 'next') {
    const next = STAGES[STAGES.findIndex((x) => x.id === sim.stage.id) + 1];
    if (next) startStage(next);
  } else if (val === 'menu') goToStageSelect();
});

// Keyboard shortcuts: 1-5 execute context command; T toggles the tuning panel (dev only)
window.addEventListener('keydown', (e) => {
  if (helpDialog.open || resultDialog.open || titleScreen.visible) return;
  const target = e.target as HTMLElement | null;
  if (
    target &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target.isContentEditable)
  ) {
    return;
  }

  if (e.code === 'Space' && !e.repeat && !tutorial.active && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    sim.togglePause();
    lastUiFingerprint = '';
  } else if (e.code === 'KeyT' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    sound.play('click');
    const open = tuningPanel?.toggle() ?? false;
    btnTuning.classList.toggle('is-open', open);
  } else if (e.key >= '1' && e.key <= '5') {
    const idx = parseInt(e.key, 10) - 1;
    const cmds = sim.getContextCommands(sim.getSelectedFlight());
    if (cmds[idx] && cmds[idx].enabled) {
      cmds[idx].onExecute();
      lastUiFingerprint = '';
    }
  }
});

// 空白鍵放開時瀏覽器會對聚焦中的按鈕觸發 click，會與上面的切換重複，所以擋掉
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
});

function formatTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const PHASE_ZH: Record<string, string> = {
  RDR: '雷達',
  APP: '盤旋',
  FIN: '進場',
  'G/A': '重飛',
  GND: '地面',
  DEL: '待推',
  TWR: '起飛',
};

function getPhaseTag(f: Flight): string {
  const tag = getPhaseAbbr(f);
  return PHASE_ZH[tag] ? `${PHASE_ZH[tag]} ${tag}` : tag;
}

function getPhaseAbbr(f: Flight): string {
  switch (f.phase) {
    case 'RADAR_INBOUND':
      return 'RDR';
    case 'HOLDING':
      return 'APP';
    case 'APPROACH':
    case 'FINAL':
      return 'FIN';
    case 'GO_AROUND':
      return 'G/A';
    case 'LANDING_ROLL':
    case 'TAXI_IN':
    case 'TAXI_WAIT':
    case 'TURNAROUND':
    case 'PUSHBACK':
    case 'TAXI_OUT':
      return 'GND';
    case 'READY_DEP':
      return 'DEL';
    case 'HOLD_SHORT':
    case 'LINE_UP':
    case 'TAKEOFF_ROLL':
    case 'CLIMB_OUT':
      return 'TWR';
    default:
      return '---';
  }
}

let lastUiFingerprint = '';
let resultShown = false;

/** 風向牌：箭頭＝風吹去的方向，跑道水平畫（左 09、右 27）；順風端以紅字標示，封鎖的跑道打叉。 */
function renderWindBoard(w: WindState): void {
  hudWindDeg.textContent = `${fmtWindDeg(w.directionDeg)}° / ${Math.round(w.speedKt)} kt`;
  hudWindRwy.textContent = `★推薦進場 RWY ${w.recommendedRunway}`;
  windArrow.setAttribute('transform', `rotate(${(w.directionDeg + 180).toFixed(1)})`);
  const rec = w.recommendedRunway;
  const tailRunway = rec === '09' ? '27' : '09';
  const tw = Math.round(tailwindKt(w, tailRunway));
  windDial.classList.toggle('is-tail', tw >= 6);
  for (const [el, r] of [[windEnd09, '09'], [windEnd27, '27']] as const) {
    const locked = w.lockedRunway === r;
    el.classList.toggle('is-rec', rec === r && !locked);
    el.classList.toggle('is-locked', locked);
    el.textContent = locked ? `✕${r}` : r;
  }
  hudWindDetail.innerHTML =
    `<span class="hw">${rec} 逆風 ${Math.round(Math.max(0, headwindKt(w, rec)))}</span> ｜ ` +
    (w.lockedRunway === tailRunway
      ? `<span class="tw">${tailRunway} 順風 ${tw} ⛔關閉</span>`
      : `<span class="tw">${tailRunway} ${tw >= 1 ? `順風 ${tw}` : '側風'}</span>`);
}

function syncDomHud(): void {
  const st = sim.state;

  // Always update crisp clock / score / stress numbers
  hudTimer.textContent = sim.stage.endless ? `∞ ${formatTime(st.elapsedTime)}` : formatTime(st.stageTimeRemaining);
  const pun = computePunctuality(st);
  hudScore.textContent = `${pun.onTime} / ${pun.total}`;
  hudCombo.textContent = `連段 x${st.combo} · ${st.score.toLocaleString()}分`;

  const stressInt = Math.round(st.stress);
  hudStressPct.textContent = `${stressInt}%`;
  hudStressBar.style.width = `${stressInt}%`;

  const stressTier: StressTier =
    stressInt >= 70 ? 'angry' : stressInt >= 35 ? 'sweat' : 'happy';
  if (stressTier !== lastStressTier) {
    lastStressTier = stressTier;
    for (const key of ['happy', 'sweat', 'angry'] as const) {
      stressImgs[key].hidden = key !== stressTier;
    }
  }


  const effSpeed = sim.getEffectiveTimeScale();
  const speedTxt = `${Number(effSpeed.toFixed(2))}x`;
  badgeSpeed.textContent = speedTxt;
  badgeFast.textContent = speedTxt;
  btnPause.classList.toggle('show-play', st.isPaused);
  btnPause.classList.toggle('is-active', st.isPaused);
  btnPause.setAttribute('aria-pressed', String(st.isPaused));
  btnPause.title = st.isPaused ? '繼續 (空白鍵)' : '暫停 (空白鍵)';
  const isSpeedCustom = Math.abs(effSpeed - 1) > 0.01;
  btnSpeed.classList.toggle('is-active', isSpeedCustom);
  btnFast.classList.toggle('is-active', isSpeedCustom);

  renderWindBoard(st.wind);
  renderForecast(forecastPanel, sim.stage, st, sim.tuning);

  if (st.catMood !== lastCatMood) {
    lastCatMood = st.catMood;
    for (const key of ['normal', 'happy', 'alert', 'victory'] as const) {
      catImgs[key].hidden = key !== st.catMood;
    }
  }
  catMessage.textContent = st.catMessage;

  radioHistory.render(st.radioLog);
  radioBar.classList.toggle('is-stale', st.radioAge > sim.tuning.radioHoldSec);

  btnTuning.classList.toggle('is-open', tuningPanel?.getIsOpen() ?? false);

  // Structural fingerprint to avoid unnecessary DOM rebuilds on 60fps frames
  const fp = [
    st.selectedFlightId ?? '',
    st.wind.recommendedRunway,
    st.wind.lockedRunway ?? '',
    st.isPaused ? 'P' : 'R',
    st.flights.map((f) => `${f.id}:${f.phase}:${f.assignedGate ?? ''}:${f.assignedRunway}:${f.speedMode}:${Math.floor(f.phaseTimer)}:${nextStepFor(sim, f).text}:${stripTimerKey(f)}:${isTalking(f) ? 'T' : ''}`).join('|'),
    GATE_ORDER.map((g) => `${g}:${st.gates[g].occupiedBy ?? ''}:${st.gates[g].reservedBy ?? ''}:${st.gates[g].closed ? 'x' : ''}`).join('|'),
  ].join('#');

  if (fp !== lastUiFingerprint) {
    lastUiFingerprint = fp;
    renderGatesAndStrips();
    renderCommandDeck();
  }

  // Show end-of-stage modal once
  if (st.isVictory && !resultShown) {
    resultShown = true;
    const rank = showResultDialog(resultDialog, sim.state, sim.stage, (r) => catImgs[r === 'C' ? 'alert' : 'victory'].src);
    recordResult(sim.stage.id, rank);
  }
}

function isTalking(f: Flight): boolean {
  return sim.state.pendingCommands.some((c) => c.flightId === f.id);
}

function stripTimerKey(f: Flight): string {
  const t = stripTimer(sim, f);
  return t ? `${t.paused ? 'p' : ''}${Math.ceil(t.remainingSec)}/${Math.ceil(t.lateSec)}` : '';
}

function renderGatesAndStrips(): void {
  const st = sim.state;

  const arrCount = st.flights.filter((f) => f.isArrival && f.phase !== 'COMPLETED').length;
  const depCount = st.flights.filter((f) => !f.isArrival && f.phase !== 'COMPLETED').length;
  hudCounts.textContent = `ARR ${arrCount} · DEP ${depCount}`;

  // Gates G1-G4
  gatesRow.innerHTML = '';
  for (const gid of GATE_ORDER) {
    const gate = st.gates[gid];
    const info = AIRLINES[gate.airline];
    const occFlight = gate.occupiedBy ? st.flights.find((f) => f.id === gate.occupiedBy) : null;
    const resFlight = !occFlight && gate.reservedBy ? st.flights.find((f) => f.id === gate.reservedBy) : null;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gate-pill';
    btn.style.setProperty('--gate-img', `var(--img-gate-${gate.airline})`);
    btn.classList.toggle('is-occupied', !!occFlight);
    btn.classList.toggle('is-closed', !!gate.closed);
    btn.disabled = !!gate.closed;
    btn.title = occFlight
      ? `點擊選取 ${occFlight.callsign}`
      : `點擊指派已選到場機前往 ${gid} (${info.nameZh}專屬門)`;

    const idSpan = document.createElement('span');
    idSpan.className = 'gate-pill-id';
    idSpan.style.color = info.color;
    idSpan.textContent = gateWithShape(gid);

    const flSpan = document.createElement('span');
    flSpan.className = 'gate-pill-flight';
    flSpan.textContent = gate.closed ? '整修中' : occFlight ? occFlight.callsign : resFlight ? `→${resFlight.callsign}` : '空位';

    btn.append(idSpan, flSpan);
    btn.addEventListener('click', () => {
      sim.clickGatePill(gid as GateId);
      lastUiFingerprint = '';
    });
    gatesRow.appendChild(btn);
  }

  // Flight Strips
  stripsList.innerHTML = '';
  const visible = st.flights
    .filter((f) => f.phase !== 'COMPLETED')
    .sort((a, b) => {
      const priority = (f: Flight) =>
        f.special === 'SOS' || f.special === 'DMG' || f.special === 'SCRAMBLE' ? 0 : f.phase === 'HOLD_SHORT' || f.phase === 'LINE_UP' || f.phase === 'HOLDING' || f.phase === 'READY_DEP' ? 1 : 2;
      return priority(a) - priority(b);
    });

  for (const f of visible) {
    const info = AIRLINES[f.airline];
    const btn = document.createElement('button');
    btn.type = 'button';
    const auto = isAutoFlight(sim, f);
    btn.className = `flight-strip ${f.isArrival ? 'is-arrival' : 'is-departure'}` + (st.selectedFlightId === f.id ? ' is-selected' : '') + (auto ? ' is-auto' : '');
    if (auto) btn.setAttribute('aria-disabled', 'true');
    btn.style.setProperty('--strip-accent', info.color);
    btn.dataset.flightId = f.id;
    btn.style.setProperty('--strip-fallback', info.lightBg);
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', st.selectedFlightId === f.id ? 'true' : 'false');

    const top = document.createElement('div');
    top.className = 'strip-top';

    const left = document.createElement('div');
    left.className = 'strip-id-group';

    const tag = document.createElement('span');
    tag.className = 'airline-tag';
    tag.style.background = info.color;
    tag.textContent = f.airline;

    const cs = document.createElement('span');
    cs.className = 'strip-callsign';
    cs.textContent = `${specialMark(f.special)}${f.callsign}`;

    const model = document.createElement('span');
    model.className = 'strip-model';
    model.textContent = f.model;

    left.append(tag, cs, model);

    const phase = document.createElement('span');
    phase.className = 'strip-phase-badge';
    phase.textContent = getPhaseTag(f);

    top.append(left, phase);

    const bottom = document.createElement('div');
    bottom.className = 'strip-bottom';

    const status = document.createElement('span');
    status.className = 'strip-status';

    const dot = document.createElement('span');
    dot.className = 'status-dot';
    const needsAction = f.phase === 'HOLDING' || f.phase === 'READY_DEP' || f.phase === 'HOLD_SHORT' || f.phase === 'LINE_UP';
    dot.style.background = f.special === 'SOS' || f.special === 'DMG' || f.special === 'SCRAMBLE' ? '#ff4444' : needsAction ? '#3de07a' : '#ffd24d';
    // 通話中＝藍色閃爍；輪到玩家下令＝亮紅（原作 Strip 圖示規則）
    const talking = isTalking(f);
    const step = nextStepFor(sim, f);
    if (talking) {
      dot.className = 'status-dot is-talking';
      dot.style.background = '';
      dot.title = '通話中：機師復誦後才能下令';
    } else if (step.kind === 'you') {
      dot.className = 'status-dot is-awaiting';
      dot.style.background = '';
      dot.title = '輪到你下令';
    }

    const stTxt = document.createElement('span');
    if (f.phase === 'TURNAROUND') {
      const rem = Math.max(0, Math.ceil(f.phaseDuration - f.phaseTimer));
      stTxt.textContent = `${f.isColorMatched ? '★同色快速整備' : '地勤整備中'} ${rem}s`;
    } else if (f.phase === 'RADAR_INBOUND') {
      stTxt.textContent = `雷達進場 ${Math.ceil(f.radarTimer)}s`;
    } else {
      // 狀態文字和下面的「下一步」重複，資料條只留倒數；其他狀態看標籤與下一步就夠了（要細節點選班機）
      stTxt.textContent = '';
      status.title = skinLowPoly ? compactStatus(f.statusText) : f.statusText;
    }

    status.append(dot, stTxt);

    const timer = stripTimer(sim, f);
    const timerEl = document.createElement('span');
    timerEl.className = 'strip-timer' + (timer ? ` is-${timer.level}${timer.paused ? ' is-paused' : ''}` : ' is-none');
    if (timer) {
      timerEl.textContent = timer.lateSec > 0 ? `延誤 +${Math.ceil(timer.lateSec)}s` : `⏱${Math.ceil(timer.remainingSec)}s`;
      timerEl.title = timer.paused ? '機師復誦中，計時暫停' : '玩家下令的時限，超過會變紅並增加壓力';
    }

    const meta = document.createElement('span');
    meta.className = 'strip-meta';
    meta.textContent = stripRoute(f);
    meta.title = '停機位 > 跑道';

    bottom.append(status, timerEl, meta);

    const next = document.createElement('div');
    next.className = `strip-next is-${talking ? 'wait' : step.kind}`;
    next.textContent = auto ? '進場管制自動處理中，不用管' : talking ? '📻 通話中，復誦後才能下令' : skinLowPoly ? `${step.kind === 'you' ? '▶ ' : ''}${compactStep(step.text)}` : `${step.kind === 'you' ? '👉 輪到你：' : '下一步：'}${step.text}`;

    btn.append(top, bottom, next);

    btn.addEventListener('click', () => {
      sim.selectFlight(f.id);
      lastUiFingerprint = '';
    });

    stripsList.appendChild(btn);
  }
}

function renderCommandDeck(): void {
  const f = sim.getSelectedFlight();
  if (!f) {
    selectedHeader.textContent = '請點選畫面或資料條上的班機';
  } else {
    const info = AIRLINES[f.airline];
    const tag = f.special === 'VIP' ? ' · ★VIP雙倍' : f.special === 'SOS' ? ' · ⚠緊急優先' : f.special === 'DMG' ? ' · 🔧受損優先' : f.special === 'SCRAMBLE' ? ' · ⚡緊急升空' : '';
    selectedHeader.textContent = `${f.callsign} (${info.nameZh} · ${f.model}${tag})`;
  }

  const cmds = sim.getContextCommands(f);
  flightMenu.setCommands(f, cmds, () => {
    lastUiFingerprint = '';
  });

  // 右下角面板只顯示快捷鍵提示，不可點。
  commandGrid.textContent = '';
  cmds.forEach((c, idx) => {
    const chip = document.createElement('div');
    chip.className = `hint-chip${c.enabled ? '' : ' is-disabled'}`;
    const key = document.createElement('kbd');
    key.textContent = String(idx + 1);
    chip.append(key, document.createTextNode(c.label));
    commandGrid.appendChild(chip);
  });
}

function positionFlightMenu(): void {
  const f = sim.getSelectedFlight();
  const visible = f && f.phase !== 'RADAR_INBOUND' && f.phase !== 'COMPLETED';
  // offsetWidth/Height 是未受 CSS transform 縮放的舞台像素，與選單的 absolute 座標同一座標系。
  const w = islandCanvas.offsetWidth;
  const h = islandCanvas.offsetHeight;
  const onGroundArrival = !!f && f.isArrival && (f.phase === 'TAXI_IN' || f.phase === 'TAXI_WAIT');
  // 選單避開：跑道＋滑行道＋機坪區，以及其他班機的機身
  const obstacles: Rect[] = [];
  if (visible) {
    // 在空中的班機：選單不蓋機場；地面班機本來就在機場上，只避開其他班機
    const nodes = f!.altitude < 0.05 ? [] : Object.values(GROUND_NODES).map((n) => renderer.worldToCanvasPx(n.pos, w, h));
    const xs = nodes.map((p) => p.x);
    const ys = nodes.map((p) => p.y);
    if (nodes.length) obstacles.push({ left: Math.min(...xs) - 10, right: Math.max(...xs) + 10, top: Math.min(...ys) - 16, bottom: Math.max(...ys) + 24 });
    for (const o of sim.state.flights) {
      if (o.id === f!.id || o.phase === 'COMPLETED' || o.phase === 'RADAR_INBOUND') continue;
      const p = renderer.flightToCanvasPx(o, w, h);
      obstacles.push({ left: p.x - 26, right: p.x + 26, top: p.y - 26, bottom: p.y + 22 });
    }
  }
  flightMenu.position(f, visible ? renderer.flightToCanvasPx(f, w, h) : null, w, h, onGroundArrival, obstacles);
}

// Main 60fps loop
let prevTime = performance.now();
function frame(now: number): void {
  const dt = (now - prevTime) / 1000;
  prevTime = now;

  if (!titleScreen.visible) {
    tutorial.tick();
    sim.step(dt);
  }
  const nowSec = now / 1000;

  renderer.render(islandCanvas, sim.state, nowSec, flightMenu.hoveredPreviewGate());
  renderSectorRadar(radarCanvas, sim.state, nowSec);
  syncDomHud();
  positionFlightMenu();

  requestAnimationFrame(frame);
}

// 標題畫面／選關：選了關才開始計時。網址 ?stage=N 直接開始該關（測試、分享連結用）。
const hudStageLabel = document.getElementById('hud-stage-label') as HTMLElement;

const btnExitSandbox = document.getElementById('btn-exit-sandbox') as HTMLButtonElement;
btnExitSandbox.addEventListener('click', () => goToStageSelect());

function startStage(stage: StageDef): void {
  sim.setStage(stage);
  stressFeedback.clear();
  sound.clearSpeech();
  resultShown = false;
  lastUiFingerprint = '';
  hudStageLabel.textContent = stage.title.toUpperCase();
  btnExitSandbox.hidden = !stage.endless;
  titleScreen.hide();
  syncDomHud();
  if (!isSpaceTheme && stage.id === STAGES[0].id && shouldAutoStartTutorial()) tutorial.start();
}

function goToStageSelect(): void {
  if (tutorial.active) tutorial.finish(false);
  sim.state.isPaused = false;
  titleScreen.showSelect();
}

const titleScreen = new TitleScreen({
  root: document.getElementById('title-screen') as HTMLElement,
  unlockAll: DEV_MODE,
  onStartStage: (stage) => {
    sound.play('click');
    startStage(stage);
  },
  onHelp: () => {
    sound.play('click');
    chkTutorialAuto.checked = getTutorialPref() !== 'off';
    helpDialog.showModal();
  },
});

const urlStage = stageFromUrl();
const urlStageDef = urlStage !== null ? STAGE_LIST.find((x) => x.id === urlStage) : undefined;
syncDomHud();
if (urlStageDef) startStage(urlStageDef);
else titleScreen.showHome();
requestAnimationFrame(frame);
