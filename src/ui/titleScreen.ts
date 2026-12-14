// 標題畫面與選關畫面。只負責畫面與按鈕，進入關卡由 main.ts 決定怎麼做。
import { isStageUnlocked, loadProgress, STAGES } from '../game/stages';
import { STAGE_SANDBOX } from '../game/stageSandbox';
import type { StageDef } from '../game/stage1';

export interface TitleScreenDeps {
  root: HTMLElement;
  unlockAll: boolean;
  onStartStage: (stage: StageDef) => void;
  onHelp: () => void;
}

export class TitleScreen {
  private readonly home: HTMLElement;
  private readonly select: HTMLElement;
  private readonly cards: HTMLElement;

  constructor(private readonly d: TitleScreenDeps) {
    const q = <T extends HTMLElement>(id: string): T => d.root.querySelector<T>(`#${id}`) as T;
    this.home = q('title-home');
    this.select = q('title-select');
    this.cards = q('stage-cards');
    q('title-start').addEventListener('click', () => this.showSelect());
    q('title-help').addEventListener('click', () => d.onHelp());
    q('select-back').addEventListener('click', () => this.showHome());
  }

  public get visible(): boolean {
    return !this.d.root.hidden;
  }

  public showHome(): void {
    this.d.root.hidden = false;
    this.home.hidden = false;
    this.select.hidden = true;
  }

  public showSelect(): void {
    this.d.root.hidden = false;
    this.home.hidden = true;
    this.select.hidden = false;
    this.renderCards();
  }

  public hide(): void {
    this.d.root.hidden = true;
  }

  private renderCards(): void {
    const progress = loadProgress();
    this.cards.textContent = '';
    for (const stage of [...STAGES, STAGE_SANDBOX]) {
      const unlocked = stage.endless || isStageUnlocked(stage, progress, this.d.unlockAll);
      const rec = progress[stage.id];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'stage-card' + (unlocked ? '' : ' is-locked');
      card.disabled = !unlocked;

      const num = document.createElement('span');
      num.className = 'stage-card-num';
      num.textContent = stage.endless ? '∞' : unlocked ? String(stage.id) : '🔒';
      const title = document.createElement('strong');
      title.className = 'stage-card-title';
      title.textContent = stage.title;
      const blurb = document.createElement('p');
      blurb.className = 'stage-card-blurb';
      blurb.textContent = unlocked ? stage.blurb : '先通過前一關就會解鎖。';
      const tags = document.createElement('div');
      tags.className = 'stage-card-tags';
      for (const m of stage.mechanics) {
        const tag = document.createElement('span');
        tag.textContent = m;
        tags.appendChild(tag);
      }
      const best = document.createElement('div');
      best.className = 'stage-card-best';
      best.textContent = stage.endless ? '不計成績' : rec ? `最佳準點評等 ${rec.rank}` : unlocked ? '尚未通關' : '';

      card.append(num, title, blurb, tags, best);
      card.addEventListener('click', () => this.d.onStartStage(stage));
      this.cards.appendChild(card);
    }
  }
}
