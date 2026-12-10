// 無線電條與可展開的歷史對話列表。
import { RadioMessage, RadioRole } from '../game/types';

const ROLE_LABEL: Record<RadioRole, string> = { tower: '塔台', pilot: '機師', event: '動作' };

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function describeSpeech(status: string): string {
  switch (status) {
    case 'ready': return '🔊 英文語音可用';
    case 'loading': return '🔊 語音載入中…';
    case 'no-english-voice': return '🔇 此裝置沒有英文語音，僅顯示字幕';
    default: return '🔇 瀏覽器不支援語音，僅顯示字幕';
  }
}

export class RadioHistory {
  private open = false;
  private lastKey = '';
  private readonly list: HTMLElement;
  private readonly status: HTMLElement;

  constructor(
    private readonly bar: HTMLElement,
    private readonly textEl: HTMLElement,
    private readonly panel: HTMLElement,
    private readonly getSpeechStatus: () => string
  ) {
    this.list = panel.querySelector('.radio-history-list') as HTMLElement;
    this.status = panel.querySelector('.radio-history-status') as HTMLElement;
    bar.setAttribute('role', 'button');
    bar.setAttribute('tabindex', '0');
    bar.setAttribute('aria-expanded', 'false');
    bar.addEventListener('click', () => this.toggle());
    bar.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.toggle();
    });
    panel.querySelector('.radio-history-close')?.addEventListener('click', () => this.toggle(false));
  }

  public toggle(force?: boolean): void {
    this.open = force ?? !this.open;
    this.panel.hidden = !this.open;
    this.bar.setAttribute('aria-expanded', String(this.open));
    this.bar.classList.toggle('is-expanded', this.open);
    this.lastKey = '';
  }

  public get isOpen(): boolean {
    return this.open;
  }

  /** log 為最新在前。 */
  public render(log: RadioMessage[]): void {
    const latest = log[0];
    if (latest) {
      this.textEl.textContent = `${ROLE_LABEL[latest.role]}｜${latest.text}`;
    }
    this.bar.dataset.role = latest?.role ?? 'event';
    if (!this.open) return;

    const key = `${latest?.id ?? 0}:${log.length}`;
    this.status.textContent = describeSpeech(this.getSpeechStatus());
    if (key === this.lastKey) return;
    this.lastKey = key;

    const stick = this.list.scrollTop + this.list.clientHeight >= this.list.scrollHeight - 24;
    this.list.replaceChildren();
    for (const m of [...log].reverse()) {
      const row = document.createElement('div');
      row.className = `rh-item rh-${m.role} rh-${m.tone}`;
      const head = document.createElement('div');
      head.className = 'rh-head';
      head.textContent = `${formatTime(m.time)} ${ROLE_LABEL[m.role]}`;
      const zh = document.createElement('div');
      zh.className = 'rh-zh';
      zh.textContent = m.text;
      row.append(head, zh);
      if (m.spokenText) {
        const en = document.createElement('div');
        en.className = 'rh-en';
        en.textContent = `“${m.spokenText}”`;
        row.append(en);
      }
      this.list.append(row);
    }
    if (stick || this.list.scrollTop === 0) this.list.scrollTop = this.list.scrollHeight;
  }
}
