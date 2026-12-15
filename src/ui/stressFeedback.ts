// 壓力增加時的畫面回饋：重大失誤震動舞台 + 紅閃；壓力牌放大；提示條顯示「+N% 班機 原因」。
import { STRESS_INFO } from '../game/stressInfo';
import { NoticeLevel } from '../game/nextStep';
import { StressEvent } from '../game/types';

const SHAKE_MS = 420;
const BUMP_MS = 700;
const TOAST_MS = 3600;
const MAX_TOASTS = 3;
const MINOR_COOLDOWN_MS = 1500; // 輕微事件（等太久）密集時，閃爍/放大最多每隔這麼久一次

export interface StressFeedback {
  show(e: StressEvent): void;
  /** 壓力下降：藍色「通知」級提示。 */
  showRelief(amount: number): void;
  clear(): void;
}

export function createStressFeedback(els: {
  shell: HTMLElement; // 整個舞台（震動用 translate 屬性，不影響縮放 transform）
  flash: HTMLElement; // 紅色閃爍覆蓋層
  plaque: HTMLElement; // 壓力牌（放大）
  toasts: HTMLElement; // 提示條容器
}): StressFeedback {
  const retrigger = (el: HTMLElement, cls: string, ms: number): void => {
    el.classList.remove(cls);
    void el.offsetWidth; // 重新啟動動畫
    el.classList.add(cls);
    window.setTimeout(() => el.classList.remove(cls), ms + 50);
  };

  let lastFxAt = -Infinity;

  // 三級通知：warning＝紅（重大失誤）、caution＝橘（輕微）、info＝藍（通知）
  const pushToast = (level: NoticeLevel, text: string): void => {
    const toast = document.createElement('div');
    toast.className = `stress-toast is-${level}${level === 'warning' ? ' is-major' : ''}`;
    toast.textContent = text;
    els.toasts.appendChild(toast);
    while (els.toasts.childElementCount > MAX_TOASTS) els.toasts.firstElementChild?.remove();
    window.setTimeout(() => toast.remove(), TOAST_MS);
  };

  return {
    show(e) {
      const info = STRESS_INFO[e.source];
      const now = performance.now();
      if (info.major) {
        retrigger(els.shell, 'stress-shake', SHAKE_MS);
        retrigger(els.flash, 'stress-flash-strong', SHAKE_MS + 200);
        retrigger(els.plaque, 'stress-bump', BUMP_MS);
        lastFxAt = now;
      } else if (now - lastFxAt >= MINOR_COOLDOWN_MS) {
        retrigger(els.flash, 'stress-flash-soft', 700);
        retrigger(els.plaque, 'stress-bump', BUMP_MS);
        lastFxAt = now;
      }

      const who = e.callsign ? `${e.callsign} ` : '';
      const why = e.detail ? `${info.short}：${e.detail}` : info.short;
      pushToast(info.major ? 'warning' : 'caution', `+${Math.round(e.amount)}% ${who}${why}`);
    },
    showRelief(amount) {
      const pct = Math.round(amount);
      if (pct >= 1) pushToast('info', `-${pct}% 壓力下降`);
    },
    clear() {
      els.toasts.replaceChildren();
    },
  };
}
