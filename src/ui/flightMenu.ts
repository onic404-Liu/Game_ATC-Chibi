import { compactSub } from './compactText';
import type { CommandAction, Flight, GateId, Vec2 } from '../game/types';

/** 選單與飛機中心的垂直間距（舞台像素），避免蓋住機身。 */
const GAP_Y = 44;
/** 邊緣留白。 */
const MARGIN = 8;
/** 飛機離開釘住位置超過這個距離（舞台像素）才重新貼近。 */
const REPIN_DISTANCE = 150;

export interface MenuPlacement {
  left: number;
  top: number;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 選單與飛機中心的水平間距（放在飛機左右側時）。 */
const GAP_X = 40;

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * 計算選單位置：從「下、上、右、左」四個候選位置挑一個，優先選不蓋到障礙物（跑道機坪區、其他班機）的，
 * 障礙一樣多時依偏好順序（預設在飛機下方，preferAbove 時在上方）。左右夾在視窗內。純函式，方便測試。
 */
export function placeMenu(
  anchor: Vec2,
  menuW: number,
  menuH: number,
  areaW: number,
  areaH: number,
  preferAbove = false,
  obstacles: Rect[] = []
): MenuPlacement {
  const clampLeft = (x: number): number => Math.min(Math.max(MARGIN, x), areaW - MARGIN - menuW);
  const clampTop = (y: number): number => Math.min(Math.max(MARGIN, y), areaH - MARGIN - menuH);
  const below: MenuPlacement = { left: clampLeft(anchor.x - menuW / 2), top: clampTop(anchor.y + GAP_Y) };
  const above: MenuPlacement = { left: clampLeft(anchor.x - menuW / 2), top: clampTop(anchor.y - GAP_Y - menuH) };
  const right: MenuPlacement = { left: clampLeft(anchor.x + GAP_X), top: clampTop(anchor.y - menuH / 2) };
  const left: MenuPlacement = { left: clampLeft(anchor.x - GAP_X - menuW), top: clampTop(anchor.y - menuH / 2) };
  const order = preferAbove ? [above, below, right, left] : [below, above, right, left];
  // 選單不可蓋住飛機本身：夾進視窗後若仍蓋到機身就淘汰
  const body: Rect = { left: anchor.x - 22, top: anchor.y - 22, right: anchor.x + 22, bottom: anchor.y + 22 };
  let best = order[0];
  let bestScore = Infinity;
  order.forEach((c, i) => {
    const r: Rect = { left: c.left, top: c.top, right: c.left + menuW, bottom: c.top + menuH };
    const score = overlapArea(r, body) * 20 + obstacles.reduce((sum, o) => sum + overlapArea(r, o), 0) + i * 400;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  });
  return best;
}

/** 選中班機旁的浮動指令選單。位置在選取當下釘住，飛機離太遠才重新貼近。 */
export class FlightMenu {
  private pinnedFor: string | null = null;
  private pinned: MenuPlacement | null = null;
  private pinnedAnchor: Vec2 | null = null;
  private pinnedAbove = false;

  constructor(private readonly host: HTMLElement) {}

  /** 以同一份指令清單重建按鈕。 */
  public setCommands(flight: Flight | null, cmds: CommandAction[], onDone: () => void): void {
    this.host.textContent = '';
    if (!flight || cmds.length === 0) {
      this.host.hidden = true;
      this.pinned = null;
      this.pinnedFor = null;
      return;
    }
    cmds.forEach((c, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cmd-btn cmd-${c.variant}`;
      btn.disabled = !c.enabled;
      if (c.radioLocked) btn.classList.add('is-radio-locked');
      btn.setAttribute('role', 'menuitem');
      btn.dataset.slot = String(idx + 1);
      if (c.previewGate) btn.dataset.previewGate = c.previewGate;

      const key = document.createElement('span');
      key.className = 'cmd-key';
      key.textContent = String(idx + 1);
      const lbl = document.createElement('span');
      lbl.className = 'cmd-label';
      lbl.textContent = c.label;
      const sub = document.createElement('span');
      sub.className = 'cmd-sub';
      sub.textContent = document.documentElement.classList.contains('skin-lowpoly') ? compactSub(c.subLabel) : c.subLabel;
      btn.append(key, lbl, sub);

      btn.addEventListener('click', () => {
        if (!c.enabled) return;
        c.onExecute();
        onDone();
      });
      this.host.appendChild(btn);
    });
    this.host.hidden = false;
  }

  /** 滑鼠目前停在哪個有「預覽機門」的指令上（每幀查 :hover，選單重建時也不會丟失）。 */
  public hoveredPreviewGate(): GateId | null {
    if (this.host.hidden) return null;
    const btn = this.host.querySelector<HTMLElement>('button[data-preview-gate]:hover');
    return (btn?.dataset.previewGate as GateId | undefined) ?? null;
  }

  /** 每幀呼叫：anchor 為飛機在舞台座標（相對視窗區左上）的位置。 */
  /** preferAbove：路線預覽在飛機下方（落地後滑向機坪）時，選單改放上方，不擋住路線與分岔點。 */
  public position(flight: Flight | null, anchor: Vec2 | null, areaW: number, areaH: number, preferAbove = false, obstacles: Rect[] = []): void {
    if (this.host.hidden || !flight || !anchor) {
      this.host.style.visibility = 'hidden';
      return;
    }
    const needsPin =
      this.pinnedFor !== flight.id ||
      this.pinnedAbove !== preferAbove ||
      !this.pinned ||
      !this.pinnedAnchor ||
      Math.hypot(anchor.x - this.pinnedAnchor.x, anchor.y - this.pinnedAnchor.y) > REPIN_DISTANCE;
    if (needsPin) {
      const w = this.host.offsetWidth;
      const h = this.host.offsetHeight;
      this.pinned = placeMenu(anchor, w, h, areaW, areaH, preferAbove, obstacles);
      this.pinnedAnchor = anchor;
      this.pinnedFor = flight.id;
      this.pinnedAbove = preferAbove;
    }
    if (this.pinned) {
      this.host.style.left = `${Math.round(this.pinned.left)}px`;
      this.host.style.top = `${Math.round(this.pinned.top)}px`;
    }
    this.host.style.visibility = 'visible';
  }
}
