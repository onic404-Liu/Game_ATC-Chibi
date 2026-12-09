import './style.css';
import { SoundEngine } from './audio/sound';
import { AIRLINES, GATE_ORDER } from './game/map';
import { AtcSimulation } from './game/simulation';
import { buildReview } from './game/review';
import { STAGE_1 } from './game/stage1';
import { CatMood, Flight, GateId } from './game/types';
import { IslandCanvasRenderer } from './render/canvasRenderer';
import { renderSectorRadar } from './render/radarRenderer';

const sound = new SoundEngine();
const renderer = new IslandCanvasRenderer();
const sim = new AtcSimulation(STAGE_1, {
  onSound: (cue) => sound.play(cue),
  onRadioSpeak: (text) => sound.speakRadio(text),
});

// DOM references
const islandCanvas = document.getElementById('island-canvas') as HTMLCanvasElement;
const radarCanvas = document.getElementById('radar-canvas') as HTMLCanvasElement;
const pauseBadge = document.getElementById('pause-badge') as HTMLDivElement;

const hudTimer = document.getElementById('hud-timer') as HTMLElement;
const hudScore = document.getElementById('hud-score') as HTMLElement;
const hudCombo = document.getElementById('hud-combo') as HTMLElement;
const hudStressEmoji = document.getElementById('hud-stress-emoji') as HTMLElement;
const hudStressPct = document.getElementById('hud-stress-pct') as HTMLElement;
const hudStressBar = document.getElementById('hud-stress-bar') as HTMLElement;

const hudWindDeg = document.getElementById('hud-wind-deg') as HTMLElement;
const hudWindRwy = document.getElementById('hud-wind-rwy') as HTMLElement;
const hudCounts = document.getElementById('hud-counts') as HTMLElement;

const catPortrait = document.getElementById('cat-portrait') as HTMLImageElement;
const catMessage = document.getElementById('cat-message') as HTMLElement;
const radioText = document.getElementById('radio-text') as HTMLElement;

const gatesRow = document.getElementById('gates-row') as HTMLDivElement;
const stripsList = document.getElementById('flight-strips-list') as HTMLDivElement;
const selectedHeader = document.getElementById('selected-header') as HTMLDivElement;
const commandGrid = document.getElementById('command-grid') as HTMLDivElement;

const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
const btnRestart = document.getElementById('btn-restart') as HTMLButtonElement;
const btnSpeed = document.getElementById('btn-speed') as HTMLButtonElement;
const btnAudio = document.getElementById('btn-audio') as HTMLButtonElement;
const btnHelp = document.getElementById('btn-help') as HTMLButtonElement;
const btnZoom = document.getElementById('btn-zoom') as HTMLButtonElement;
const btnFast = document.getElementById('btn-fast') as HTMLButtonElement;

const helpDialog = document.getElementById('help-dialog') as HTMLDialogElement;
const resultDialog = document.getElementById('result-dialog') as HTMLDialogElement;
const resultTitle = document.getElementById('result-dialog-title') as HTMLElement;
const resultStars = document.getElementById('result-stars') as HTMLElement;
const resultSubtitle = document.getElementById('result-subtitle') as HTMLElement;
const resultStats = document.getElementById('result-stats') as HTMLElement;

// Cat portrait asset paths with clean SVG fallback if image fails
const CAT_SRC: Record<CatMood, string> = {
  normal: 'assets/cat_normal.jpg',
  happy: 'assets/cat_happy.jpg',
  alert: 'assets/cat_alert.jpg',
};
let lastCatMood: CatMood = 'normal';
catPortrait.addEventListener('error', () => {
  catPortrait.src =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#d9f6ff"/><circle cx="50" cy="54" r="28" fill="#f7a852" stroke="#241b16" stroke-width="4"/><circle cx="40" cy="52" r="4" fill="#241b16"/><circle cx="60" cy="52" r="4" fill="#241b16"/></svg>`
    );
});

// UI interaction handlers
islandCanvas.addEventListener('click', (e) => {
  const hit = renderer.hitTestFlight(islandCanvas, e.clientX, e.clientY, sim.state);
  if (hit) {
    sim.selectFlight(hit.id);
    lastUiFingerprint = '';
  }
});

btnPause.addEventListener('click', () => {
  sim.togglePause();
  lastUiFingerprint = '';
});

btnRestart.addEventListener('click', () => {
  sound.play('click');
  sim.reset();
  resultShown = false;
  lastUiFingerprint = '';
});

const handleSpeedCycle = () => {
  sim.cycleSimSpeed();
  lastUiFingerprint = '';
};
btnSpeed.addEventListener('click', handleSpeedCycle);
btnFast.addEventListener('click', handleSpeedCycle);

btnAudio.addEventListener('click', () => {
  const mode = sound.cycleMode();
  btnAudio.textContent = mode === 'ALL' ? '🔊' : mode === 'SFX_ONLY' ? '🔔' : '🔇';
  btnAudio.title = mode === 'ALL' ? '音效＋無線電語音' : mode === 'SFX_ONLY' ? '僅音效 (靜音語音)' : '靜音';
});

btnZoom.addEventListener('click', () => {
  sound.play('click');
  const zm = renderer.toggleZoom();
  btnZoom.classList.toggle('is-active', zm === 'ZOOM_ISLAND');
});

btnHelp.addEventListener('click', () => {
  sound.play('click');
  if (!sim.state.isPaused) sim.togglePause();
  helpDialog.showModal();
  lastUiFingerprint = '';
});

helpDialog.addEventListener('close', () => {
  helpDialog.returnValue = '';
});

resultDialog.addEventListener('close', () => {
  const val = resultDialog.returnValue;
  resultDialog.returnValue = '';
  if (val === 'replay') {
    sim.reset();
    resultShown = false;
    lastUiFingerprint = '';
  }
});

// Keyboard shortcuts: Space pause, 1-4 execute context command
window.addEventListener('keydown', (e) => {
  if (helpDialog.open || resultDialog.open) return;
  if (e.code === 'Space') {
    e.preventDefault();
    sim.togglePause();
    lastUiFingerprint = '';
  } else if (e.key >= '1' && e.key <= '4') {
    const idx = parseInt(e.key, 10) - 1;
    const cmds = sim.getContextCommands(sim.getSelectedFlight());
    if (cmds[idx] && cmds[idx].enabled) {
      cmds[idx].onExecute();
      lastUiFingerprint = '';
    }
  }
});

function formatTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function getPhaseTag(f: Flight): string {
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
    case 'TURNAROUND':
    case 'PUSHBACK':
    case 'TAXI_OUT':
      return 'GND';
    case 'READY_DEP':
      return 'DEL';
    case 'HOLD_SHORT':
    case 'TAKEOFF_ROLL':
    case 'CLIMB_OUT':
      return 'TWR';
    default:
      return '---';
  }
}

let lastUiFingerprint = '';
let resultShown = false;

function syncDomHud(): void {
  const st = sim.state;

  // Always update crisp clock / score / stress numbers
  hudTimer.textContent = formatTime(st.stageTimeRemaining);
  hudScore.textContent = `${st.score.toLocaleString()} / ${st.targetScore.toLocaleString()}`;
  hudCombo.textContent = `COMBO x${st.combo}`;

  const stressInt = Math.round(st.stress);
  hudStressPct.textContent = `${stressInt}%`;
  hudStressBar.style.width = `${stressInt}%`;
  hudStressEmoji.textContent = stressInt >= 70 ? '😫' : stressInt >= 35 ? '😰' : '😊';

  pauseBadge.hidden = !st.isPaused;
  btnPause.textContent = st.isPaused ? '▶' : '⏸';
  btnPause.classList.toggle('is-active', st.isPaused);
  btnSpeed.textContent = `${st.simSpeed}▶`;
  btnFast.classList.toggle('is-active', st.simSpeed > 1);

  hudWindDeg.textContent = `${String(st.wind.directionDeg).padStart(3, '0')}° / ${st.wind.speedKt} kt`;
  hudWindRwy.textContent = `★推薦進場 RWY ${st.wind.recommendedRunway}`;

  if (st.catMood !== lastCatMood) {
    lastCatMood = st.catMood;
    catPortrait.src = CAT_SRC[st.catMood];
  }
  catMessage.textContent = st.catMessage;

  if (st.radioLog[0]) {
    radioText.textContent = st.radioLog[0].text;
  }

  // Structural fingerprint to avoid unnecessary DOM rebuilds on 60fps frames
  const fp = [
    st.selectedFlightId ?? '',
    st.wind.recommendedRunway,
    st.isPaused ? 'P' : 'R',
    st.flights.map((f) => `${f.id}:${f.phase}:${f.assignedGate ?? ''}:${f.assignedRunway}:${f.speedMode}:${Math.floor(f.phaseTimer)}`).join('|'),
    GATE_ORDER.map((g) => `${g}:${st.gates[g].occupiedBy ?? ''}:${st.gates[g].reservedBy ?? ''}`).join('|'),
  ].join('#');

  if (fp !== lastUiFingerprint) {
    lastUiFingerprint = fp;
    renderGatesAndStrips();
    renderCommandDeck();
  }

  // Show end-of-stage modal once
  if ((st.isVictory || st.isGameOver) && !resultShown) {
    resultShown = true;
    showResultModal();
  }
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
    btn.style.borderColor = info.color;
    btn.style.background = occFlight ? `${info.color}38` : 'rgba(15, 28, 58, 0.88)';
    btn.title = occFlight
      ? `點擊選取 ${occFlight.callsign}`
      : `點擊指派已選到場機前往 ${gid} (${info.nameZh}專屬門)`;

    const idSpan = document.createElement('span');
    idSpan.className = 'gate-pill-id';
    idSpan.style.color = info.color;
    idSpan.textContent = gid;

    const flSpan = document.createElement('span');
    flSpan.className = 'gate-pill-flight';
    flSpan.textContent = occFlight ? occFlight.callsign : resFlight ? `→${resFlight.callsign}` : '空位';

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
        f.special === 'SOS' ? 0 : f.phase === 'HOLD_SHORT' || f.phase === 'HOLDING' || f.phase === 'READY_DEP' ? 1 : 2;
      return priority(a) - priority(b);
    });

  for (const f of visible) {
    const info = AIRLINES[f.airline];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'flight-strip' + (st.selectedFlightId === f.id ? ' is-selected' : '');
    btn.style.background = info.lightBg;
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
    cs.textContent = `${f.special === 'VIP' ? '★' : f.special === 'SOS' ? '⚠' : ''}${f.callsign}`;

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
    const needsAction = f.phase === 'HOLDING' || f.phase === 'READY_DEP' || f.phase === 'HOLD_SHORT';
    dot.style.background = f.special === 'SOS' ? '#ff4444' : needsAction ? '#3de07a' : '#ffd24d';

    const stTxt = document.createElement('span');
    if (f.phase === 'TURNAROUND') {
      const rem = Math.max(0, Math.ceil(f.phaseDuration - f.phaseTimer));
      stTxt.textContent = `${f.isColorMatched ? '★同色快速整備' : '地勤整備中'} ${rem}s`;
    } else if (f.phase === 'RADAR_INBOUND') {
      stTxt.textContent = `雷達進場 ${Math.ceil(f.radarTimer)}s`;
    } else {
      stTxt.textContent = f.statusText;
    }

    status.append(dot, stTxt);

    const meta = document.createElement('span');
    meta.className = 'strip-meta';
    meta.textContent = f.assignedGate ? `${f.assignedGate}` : `RWY ${f.assignedRunway}`;

    bottom.append(status, meta);
    btn.append(top, bottom);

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
    const tag = f.special === 'VIP' ? ' · ★VIP雙倍' : f.special === 'SOS' ? ' · ⚠緊急優先' : '';
    selectedHeader.textContent = `${f.callsign} (${info.nameZh} · ${f.model}${tag})`;
  }

  const cmds = sim.getContextCommands(f);
  commandGrid.innerHTML = '';

  cmds.forEach((c, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cmd-btn cmd-${c.variant}`;
    btn.disabled = !c.enabled;

    const key = document.createElement('span');
    key.className = 'cmd-key';
    key.textContent = String(idx + 1);

    const lbl = document.createElement('span');
    lbl.className = 'cmd-label';
    lbl.textContent = c.label;

    const sub = document.createElement('span');
    sub.className = 'cmd-sub';
    sub.textContent = c.subLabel;

    btn.append(key, lbl, sub);
    btn.addEventListener('click', () => {
      if (c.enabled) {
        c.onExecute();
        lastUiFingerprint = '';
      }
    });
    commandGrid.appendChild(btn);
  });
}

function showResultModal(): void {
  const st = sim.state;
  const stars =
    st.isGameOver
      ? 0
      : st.score >= sim.stage.targets[2]
      ? 3
      : st.score >= sim.stage.targets[1]
      ? 2
      : st.score >= sim.stage.targets[0]
      ? 1
      : 0;

  resultTitle.textContent = st.isVictory ? `🎉 ${sim.stage.title} 執勤圓滿達成！` : '💦 塔台壓力過高';
  resultStars.textContent = stars === 3 ? '★★★' : stars === 2 ? '★★☆' : stars === 1 ? '★☆☆' : '☆☆☆';
  resultSubtitle.textContent = st.isVictory
    ? `最終得分 ${st.score.toLocaleString()} 分！海島機場在你的指揮下順暢無比！`
    : '塔台壓力達到 100%，別氣餒，提早推出同色門班機再試一次！';

  resultStats.innerHTML = `
    <div>成功降落：<strong>${st.stats.landings} 架</strong></div>
    <div>安全起飛：<strong>${st.stats.takeoffs} 架</strong></div>
    <div>★同色門配對：<strong>${st.stats.colorMatches} 次</strong></div>
    <div>★逆風操作：<strong>${st.stats.headwindOps} 次</strong></div>
    <div>最高連段：<strong>x${st.stats.maxCombo}</strong></div>
    <div>自動重飛：<strong>${st.stats.goArounds} 次</strong></div>
  `;

  const review = buildReview(st);
  resultStats.innerHTML += `
    <h2 class="result-review-title">本局回顧</h2>
    ${review.rows.map((r) => `<div>${r.label}：<strong>${r.value}</strong></div>`).join('')}
    <p class="result-advice">💡 ${review.advice}</p>
  `;
  resultDialog.showModal();
}

// Main 60fps loop
let prevTime = performance.now();
function frame(now: number): void {
  const dt = (now - prevTime) / 1000;
  prevTime = now;

  sim.step(dt);
  const nowSec = now / 1000;

  renderer.render(islandCanvas, sim.state, nowSec);
  renderSectorRadar(radarCanvas, sim.state, nowSec);
  syncDomHud();

  requestAnimationFrame(frame);
}

syncDomHud();
requestAnimationFrame(frame);
