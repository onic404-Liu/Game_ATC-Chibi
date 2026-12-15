// 新手引導：Stage 1 開局的練習回合。暫停模擬、高亮要點、一步一步由貓咪解釋。
// 只負責「暫停／繼續」與畫面提示，不改任何模擬規則；結束（完成或略過）時重新開始本關，
// 正式遊戲從乾淨的初始狀態開始。
import { HOLD_EXITS } from '../game/map';
import { AtcSimulation } from '../game/simulation';
import { Flight, RunwayId } from '../game/types';
import { IslandCanvasRenderer } from '../render/canvasRenderer';
import { STAGE_WIDTH } from './stageScale';

const STORAGE_KEY = 'atc-chibi.tutorial';
const ARRIVAL_ID = 'init_blu205';
const DEPARTURE_ID = 'init_rbw301';

type Target = HTMLElement | { x: number; y: number; r: number } | null;

interface Step {
  title: string;
  body: () => string;
  /** 要高亮的東西（元素或舞台上的圓形範圍）；沒有就不暗化畫面。 */
  targets?: () => Target[];
  /** 動作步驟：條件成立就自動進下一步；沒有的話顯示「下一步」按鈕。 */
  done?: () => boolean;
  /** 動作步驟的提示（卡片下方的小字）。 */
  hint?: () => string;
  /** true＝這一步讓時間自動前進（加速觀察）；省略＝保持暫停。 */
  run?: () => boolean;
  enter?: () => void;
  nextLabel?: string;
}

export type TutorialPref = 'auto' | 'off';

export function getTutorialPref(): TutorialPref {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'off' ? 'off' : 'auto';
  } catch {
    return 'auto';
  }
}

function setSeen(pref: 'seen' | 'off'): void {
  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    /* 無痕模式等情況存不了就算了 */
  }
}

/** 首次進站（沒存過任何紀錄）且沒關掉才自動開始。 */
export function shouldAutoStartTutorial(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === null;
  } catch {
    return false;
  }
}

export function setTutorialAutoStart(on: boolean): void {
  try {
    if (on) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, 'off');
  } catch {
    /* ignore */
  }
}

export interface TutorialDeps {
  sim: AtcSimulation;
  shell: HTMLElement;
  viewport: HTMLElement;
  canvas: HTMLCanvasElement;
  renderer: IslandCanvasRenderer;
  catImageUrl: string;
  /** 重開本關（清掉壓力提示、語音等）。 */
  restartStage: () => void;
  /** 引導改了選取或指令後，通知 UI 重畫。 */
  refreshUi: () => void;
}

export class Tutorial {
  private index = -1;
  private readonly steps: Step[];
  private readonly overlay: HTMLElement;
  private readonly dim: HTMLElement[] = [];
  private readonly card: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly progressEl: HTMLElement;
  private readonly nextBtn: HTMLButtonElement;
  private lastBody = '';
  private lastHint = '';
  private chosenRunway: RunwayId | null = null;

  constructor(private readonly d: TutorialDeps) {
    this.steps = this.buildSteps();
    this.overlay = document.createElement('div');
    this.overlay.className = 'tutorial-overlay';
    this.overlay.hidden = true;

    this.card = document.createElement('div');
    this.card.className = 'tutorial-card';
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-label', '新手引導');
    const cat = document.createElement('img');
    cat.className = 'tutorial-cat';
    cat.alt = '貓咪教官';
    cat.src = d.catImageUrl;
    const main = document.createElement('div');
    main.className = 'tutorial-main';
    this.titleEl = document.createElement('div');
    this.titleEl.className = 'tutorial-title';
    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'tutorial-body';
    this.hintEl = document.createElement('div');
    this.hintEl.className = 'tutorial-hint';
    const foot = document.createElement('div');
    foot.className = 'tutorial-foot';
    this.progressEl = document.createElement('span');
    this.progressEl.className = 'tutorial-progress';
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'tutorial-skip';
    skip.textContent = '略過引導';
    skip.addEventListener('click', () => this.finish(true));
    this.nextBtn = document.createElement('button');
    this.nextBtn.type = 'button';
    this.nextBtn.className = 'tutorial-next';
    this.nextBtn.addEventListener('click', () => this.advance());
    foot.append(this.progressEl, skip, this.nextBtn);
    main.append(this.titleEl, this.bodyEl, this.hintEl, foot);
    this.card.append(cat, main);

    this.overlay.append(this.card);
    d.shell.appendChild(this.overlay);
  }

  public get active(): boolean {
    return this.index >= 0;
  }

  /** 開始（或重看）引導：重開本關並暫停在初始盤面。 */
  public start(): void {
    this.d.restartStage();
    this.d.sim.setupPracticeScenario();
    this.chosenRunway = null;
    this.index = -1;
    this.d.shell.classList.add('tutorial-on');
    this.overlay.hidden = false;
    this.goTo(0);
  }

  /** 每幀在 sim.step 之前呼叫：判斷是否過關、控制暫停或自動前進、更新高亮位置。 */
  public tick(): void {
    if (!this.active) return;
    const st = this.d.sim.state;
    if (st.isVictory) {
      this.finish(false);
      return;
    }
    for (let guard = 0; guard < 3 && this.active; guard++) {
      const step = this.steps[this.index];
      if (step.done && step.done()) this.advance();
      else break;
    }
    if (!this.active) return;
    const step = this.steps[this.index];
    // 指令已下、機師復誦中：時間要走，復誦說完指令才會生效（否則按鈕被通話鎖鎖住、步驟也不會完成）
    const wantRun = (step.run ? step.run() : false) || st.pendingCommands.length > 0;
    if (wantRun) {
      st.isPaused = false;
      st.simSpeed = 3;
    } else {
      st.isPaused = true;
    }
    this.refreshText(step);
    this.layout(step);
  }

  private advance(): void {
    if (this.index >= this.steps.length - 1) {
      this.finish(true);
      return;
    }
    this.goTo(this.index + 1);
  }

  private goTo(i: number): void {
    this.index = i;
    const step = this.steps[i];
    step.enter?.();
    this.titleEl.textContent = step.title;
    this.lastBody = '\u0000';
    this.lastHint = '\u0000';
    this.progressEl.textContent = `${i + 1} / ${this.steps.length}`;
    const isLast = i === this.steps.length - 1;
    this.nextBtn.hidden = !!step.done;
    this.nextBtn.textContent = step.nextLabel ?? (isLast ? '開始正式管制' : '下一步 ▶');
    this.d.refreshUi();
  }

  /** 結束引導：記住已看過；中途離開就重開本關，讓正式遊戲從乾淨的盤面開始。 */
  public finish(reset: boolean): void {
    if (!this.active) return;
    this.index = -1;
    this.overlay.hidden = true;
    this.d.shell.classList.remove('tutorial-on');
    for (const el of this.dim) el.remove();
    this.dim.length = 0;
    if (getTutorialPref() !== 'off') setSeen('seen');
    if (reset || this.d.sim.state.elapsedTime > 0) this.d.restartStage();
    this.d.sim.state.isPaused = false;
    this.d.sim.state.simSpeed = 1;
    this.d.refreshUi();
  }

  private refreshText(step: Step): void {
    const body = step.body();
    if (body !== this.lastBody) {
      this.lastBody = body;
      this.bodyEl.textContent = body;
    }
    const hint = step.hint ? step.hint() : '';
    if (hint !== this.lastHint) {
      this.lastHint = hint;
      this.hintEl.textContent = hint;
      this.hintEl.hidden = hint === '';
    }
  }

  // ---- 版面：高亮框與卡片位置（全部用舞台座標，與 #app 同一個縮放座標系） ----

  private stageRect(el: HTMLElement): { x: number; y: number; w: number; h: number } {
    const shell = this.d.shell.getBoundingClientRect();
    const k = shell.width / STAGE_WIDTH;
    const r = el.getBoundingClientRect();
    return { x: (r.left - shell.left) / k, y: (r.top - shell.top) / k, w: r.width / k, h: r.height / k };
  }

  private targetRects(step: Step): Array<{ x: number; y: number; w: number; h: number; round: boolean }> {
    const out: Array<{ x: number; y: number; w: number; h: number; round: boolean }> = [];
    for (const t of step.targets?.() ?? []) {
      if (!t) continue;
      if (t instanceof HTMLElement) {
        if (t.hidden || t.offsetParent === null) continue;
        const r = this.stageRect(t);
        out.push({ x: r.x - 5, y: r.y - 5, w: r.w + 10, h: r.h + 10, round: false });
      } else {
        out.push({ x: t.x - t.r, y: t.y - t.r, w: t.r * 2, h: t.r * 2, round: true });
      }
    }
    return out;
  }

  private layout(step: Step): void {
    const rects = this.targetRects(step);
    while (this.dim.length < rects.length) {
      const el = document.createElement('div');
      el.className = 'tutorial-spot';
      this.overlay.insertBefore(el, this.card);
      this.dim.push(el);
    }
    this.dim.forEach((el, i) => {
      const r = rects[i];
      el.hidden = !r;
      if (!r) return;
      el.style.left = `${r.x}px`;
      el.style.top = `${r.y}px`;
      el.style.width = `${r.w}px`;
      el.style.height = `${r.h}px`;
      el.style.borderRadius = r.round ? '50%' : '12px';
      // 只有第一個高亮框負責壓暗周圍，避免多層陰影疊成全黑
      el.classList.toggle('is-dimmer', i === 0);
    });

    // 卡片放在不擋住高亮與浮動選單的位置
    const cw = this.card.offsetWidth || 400;
    const ch = this.card.offsetHeight || 200;
    const avoid = [...rects];
    const menu = document.getElementById('flight-menu');
    if (menu && !menu.hidden && menu.style.visibility !== 'hidden') avoid.push({ ...this.stageRect(menu), round: false });
    const candidates = [
      { x: 16, y: 900 - 110 - ch },
      { x: 480, y: 70 },
      { x: 16, y: 120 },
      { x: 930, y: 560 },
      { x: 930, y: 120 },
    ];
    const hit = (c: { x: number; y: number }, a: { x: number; y: number; w: number; h: number }): boolean =>
      c.x < a.x + a.w + 8 && c.x + cw + 8 > a.x && c.y < a.y + a.h + 8 && c.y + ch + 8 > a.y;
    const pick = candidates.find((c) => avoid.every((a) => !hit(c, a))) ?? candidates[0];
    this.card.style.left = `${pick.x}px`;
    this.card.style.top = `${Math.max(8, pick.y)}px`;
  }

  // ---- 取得要高亮的東西 ----

  private flight(id: string): Flight | undefined {
    return this.d.sim.state.flights.find((f) => f.id === id && f.phase !== 'COMPLETED');
  }

  private stripOf(id: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`.flight-strip[data-flight-id="${id}"]`);
  }

  private planeSpot(id: string): Target {
    const f = this.flight(id);
    if (!f) return null;
    const c = this.d.canvas;
    const p = this.d.renderer.flightToCanvasPx(f, c.offsetWidth, c.offsetHeight);
    const off = this.stageRect(c);
    return { x: off.x + p.x, y: off.y + p.y, r: 34 };
  }

  private worldSpot(world: { x: number; y: number }, r: number): Target {
    const c = this.d.canvas;
    const p = this.d.renderer.worldToCanvasPx(world, c.offsetWidth, c.offsetHeight);
    const off = this.stageRect(c);
    return { x: off.x + p.x, y: off.y + p.y, r };
  }

  private menuButton(match: RegExp): HTMLElement | null {
    const host = document.getElementById('flight-menu');
    if (!host || host.hidden) return null;
    for (const b of Array.from(host.querySelectorAll<HTMLElement>('button'))) {
      if (match.test(b.textContent ?? '')) return b;
    }
    return null;
  }

  private selectedIs(id: string): boolean {
    return this.d.sim.state.selectedFlightId === id;
  }

  private buildSteps(): Step[] {
    const sim = this.d.sim;
    const rec = (): RunwayId => sim.state.wind.recommendedRunway;
    const tailRunway = (): RunwayId => (rec() === '09' ? '27' : '09');
    const arrival = (): Flight | undefined => this.flight(ARRIVAL_ID);
    const departure = (): Flight | undefined => this.flight(DEPARTURE_ID);
    const takeoffEnabled = (): boolean => {
      const f = departure();
      if (!f) return true;
      return sim.getContextCommands(f).find((c) => /^(進跑道待命|核准起飛)/.test(c.label))?.enabled ?? false;
    };
    const lineUpActive = (): boolean => departure()?.phase === 'LINE_UP';

    return [
      {
        title: '歡迎來到塔台！',
        body: () =>
          '我是貓咪教官 🐱 這是練習回合，時間已經暫停，慢慢看沒關係。\n塔台的工作：讓飛機「安全落地 → 停進機門 → 再起飛」，而且別讓它們等太久——等太久，塔台壓力就會上升。\n（隨時可以按「略過引導」，之後在右上角 ? 說明裡能重看。）',
      },
      {
        title: '先看風向牌',
        targets: () => [document.querySelector<HTMLElement>('.wind-pill')],
        body: () =>
          `箭頭是風吹去的方向。飛機「迎著風」（逆風）起降最穩、需要的跑道也最短，所以逆風跑道會加分。\n現在推薦 RWY ${rec()}（逆風）。反過來，順風太大時起飛可能中止、落地要滑更久，順風 15 節以上跑道還會被封鎖。\n風會慢慢轉向，推薦跑道也會跟著換，要常回來看。`,
      },
      {
        title: '選一架飛機',
        enter: () => {
          sim.state.selectedFlightId = null;
        },
        targets: () => [this.stripOf(ARRIVAL_ID), this.planeSpot(ARRIVAL_ID), document.getElementById('radar-canvas')],
        body: () =>
          'BLU205 正在空中盤旋，等你許可進場。\n資料條上的「下一步」寫著「等你核准進場」，代表現在輪到你。',
        hint: () => '👉 請選取 BLU205：點右側資料條、地圖上的飛機，或右上雷達上的光點都可以',
        done: () => this.selectedIs(ARRIVAL_ID) || !arrival(),
      },
      {
        title: '選逆風跑道，核准進場',
        targets: () => {
          const b = this.menuButton(new RegExp(`進場 RWY ${rec()}`));
          return b ? [b] : [this.stripOf(ARRIVAL_ID)];
        },
        body: () =>
          `選好飛機，旁邊會跳出指令選單（鍵盤 1～4 也可以）。\n現在 RWY ${rec()} 是逆風，請按「進場 RWY ${rec()}」。\n另一條 RWY ${tailRunway()} 是順風，選單上會用紅色警告。`,
        hint: () => (this.selectedIs(ARRIVAL_ID) ? `👉 按「進場 RWY ${rec()}」` : '👉 先選取 BLU205'),
        done: () => {
          const f = arrival();
          if (!f) return true;
          if (f.pendingRunway || f.phase === 'APPROACH' || f.phase === 'FINAL') {
            this.chosenRunway = f.pendingRunway ?? f.assignedRunway;
            return true;
          }
          return false;
        },
      },
      {
        title: '「放行」其實是預約',
        targets: () => [this.worldSpot(HOLD_EXITS[this.chosenRunway ?? rec()].pos, 42), this.stripOf(ARRIVAL_ID)],
        body: () =>
          `${
            this.chosenRunway === rec()
              ? `選對了，RWY ${this.chosenRunway} 是逆風！`
              : `你選了順風的 RWY ${this.chosenRunway}。這次是練習，真正遊戲裡順風會讓落地滑行變長、起飛可能中止。`
          }\n這個許可是「預約」：飛機不會馬上轉彎，而是繼續盤旋，繞到旗子（離場點）才離開盤旋圈去進場。如果前面那架飛機離太近，就會再多繞一圈。\n資料條的「下一步」會告訴你它現在在等什麼，不用猜。`,
      },
      {
        title: '看它進場、落地',
        targets: () => [this.planeSpot(ARRIVAL_ID)],
        body: () => '時間自動加速中……BLU205 會繞到離場點、進場、對準跑道落地。\n落地後它會脫離跑道，停下來等你指示。',
        run: () => true,
        done: () => {
          const f = arrival();
          return !f || f.phase === 'TAXI_WAIT';
        },
      },
      {
        title: '指定停機門',
        targets: () => [document.getElementById('flight-menu'), document.getElementById('gates-row')],
        body: () =>
          'BLU205 已經脫離跑道，停在滑行道等你指示——資料條寫著「等你指定機門」。\n四個機門有顏色也有形狀（G1●金、G2▲藍、G3■綠、G4◆紅）。選哪個門有什麼差別？自己試試看、留意整備時間與得分的變化。\n把滑鼠停在選項上，地圖會預覽滑行路線。\n路線也能自己改：地圖上路線的分岔處有小圓點，點一下就換走另一條滑行道（走機坪 B 道比較慢、但可以避開 A 道的排隊）。',
        hint: () => (this.selectedIs(ARRIVAL_ID) ? '👉 任選一個「滑行至 Gx」' : '👉 先選取 BLU205'),
        done: () => {
          const f = arrival();
          if (!f) return true;
          if (f.assignedGate) {
            return true;
          }
          return false;
        },
      },
      {
        title: '換起飛：選 RBW301',
        targets: () => [this.stripOf(DEPARTURE_ID), this.planeSpot(DEPARTURE_ID)],
        body: () =>
          `已排定機門。它會自己沿滑行道過去，整備完成後會變成「待推」，等你許可後推出發。\n現在看 RBW301：它早就在 RWY 09 的等待線排隊。資料條寫「跑道淨空：叫它進跑道待命」就代表可以放行；如果寫「等跑道淨空」，表示有飛機在跑道上，要等。`,
        hint: () => '👉 請選取 RBW301',
        done: () => this.selectedIs(DEPARTURE_ID) || !departure(),
      },
      {
        title: '進跑道待命',
        targets: () => {
          const b = this.menuButton(/進跑道待命|核准起飛/);
          return b ? [b] : [this.stripOf(DEPARTURE_ID)];
        },
        body: () =>
          takeoffEnabled()
            ? '跑道一次只讓一架飛機使用。確認淨空後，先按「進跑道待命」（Line up and wait）：飛機會滑上跑道、對正方向，然後停在那裡等你放行。\n它一上跑道，跑道就算它的了——這時如果有飛機要落地，落地的那架會被迫重飛。所以進場機快到跑頭時，按鈕會變灰。\n（地圖上方的標籤會即時寫出現在誰占著跑道、還要幾秒淨空。）'
            : '「進跑道待命」現在是灰色的——跑道上有別的飛機，或有進場機快到跑頭。時間會自動前進，等它離開再按。',
        hint: () => (takeoffEnabled() ? '👉 按「進跑道待命」' : '等跑道淨空……'),
        run: () => !takeoffEnabled(),
        done: () => {
          const f = departure();
          return !f || f.phase === 'LINE_UP' || f.phase === 'TAKEOFF_ROLL' || f.phase === 'CLIMB_OUT';
        },
      },
      {
        title: '核准起飛',
        targets: () => {
          const b = this.menuButton(/核准起飛/);
          return b ? [b] : [this.stripOf(DEPARTURE_ID)];
        },
        body: () =>
          lineUpActive()
            ? 'RBW301 已經在跑道上待命。現在按「核准起飛」放行。\n逆風起飛有加分；順風起飛還可能在滾行途中中止。待命別太久，等太久飛機會著急、塔台壓力也會上升。'
            : '等它對正跑道……對正完成後就能放行了。',
        hint: () => (lineUpActive() ? '👉 按「核准起飛」' : '等它進跑道……'),
        run: () => !lineUpActive(),
        done: () => {
          const f = departure();
          return !f || f.phase === 'TAKEOFF_ROLL' || f.phase === 'CLIMB_OUT';
        },
      },
      {
        title: '練習完成！',
        body: () =>
          '今天學會的流程：\n① 看風向牌，選逆風跑道\n② 選飛機 → 核准進場（是預約，繞到旗子才離場）\n③ 落地後指定機門（哪個門比較好，自己去發現）\n④ 整備完成後後推 → 到等待線 → 進跑道待命 → 核准起飛\n不知道該做什麼時，看資料條的「下一步」，綠色的「👉 輪到你」就是要你動手。\n要正式開始了，加油！',
        nextLabel: '開始正式管制',
      },
    ];
  }
}
