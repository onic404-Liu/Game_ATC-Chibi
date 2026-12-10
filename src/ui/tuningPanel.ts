import {
  DEFAULT_TUNING,
  formatFieldValue,
  formatTuningExport,
  GameTuning,
  getModifiedKeys,
  isTuningFieldModified,
  normalizeTuningValue,
  TUNING_CATEGORIES,
  TUNING_FIELDS,
  TuningCategory,
  TuningFieldMeta,
} from '../game/tuning';
import { AircraftModel } from '../game/types';

export interface TuningPanelCallbacks {
  onChange: (next: GameTuning) => void;
  onResetStage: () => void;
  onSpawnHolding: (model: AircraftModel) => void;
  onSpawnTakeoff: () => void;
  onTestMessage: () => void;
  onToggleThunder: () => void;
}

type TabId = TuningCategory | 'modified';

export class TuningPanelController {
  private host: HTMLElement;
  private tuning: GameTuning;
  private callbacks: TuningPanelCallbacks;

  private activeTab: TabId = 'speed';
  private searchQuery = '';
  private isOpen = false;
  private isMinimized = false;
  private isPeek = false;
  private showPreview = false;

  private panelEl!: HTMLDivElement;
  private modBadgeEl!: HTMLSpanElement;
  private modTabBtn!: HTMLButtonElement;
  private searchInput!: HTMLInputElement;
  private listEl!: HTMLDivElement;
  private previewWrap!: HTMLDivElement;
  private previewText!: HTMLTextAreaElement;
  private previewToggleBtn!: HTMLButtonElement;
  private toastEl!: HTMLDivElement;

  private tabButtons = new Map<TabId, HTMLButtonElement>();
  private fieldRows = new Map<keyof GameTuning, {
    row: HTMLDivElement;
    meta: TuningFieldMeta;
    rangeInput?: HTMLInputElement;
    numInput?: HTMLInputElement;
    boolInput?: HTMLInputElement;
    boolLabel?: HTMLSpanElement;
    resetBtn: HTMLButtonElement;
    defaultHint: HTMLSpanElement;
  }>();

  private dragPos: { left: number; top: number } | null = null;
  private toastTimer = 0;

  constructor(host: HTMLElement, initialTuning: GameTuning, callbacks: TuningPanelCallbacks) {
    this.host = host;
    this.tuning = { ...initialTuning };
    this.callbacks = callbacks;
    this.buildDom();
    this.renderVisibleFields();
    this.syncValuesToDom();
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  public toggle(forceOpen?: boolean): boolean {
    const next = forceOpen !== undefined ? forceOpen : !this.isOpen;
    this.isOpen = next;
    this.host.hidden = !next;
    if (next) {
      this.clampPositionIntoViewport();
    }
    return this.isOpen;
  }

  public setTuning(next: GameTuning): void {
    this.tuning = { ...next };
    this.syncValuesToDom();
    if (this.activeTab === 'modified' && !this.searchQuery.trim()) {
      this.renderVisibleFields();
    }
  }

  private buildDom(): void {
    this.host.innerHTML = '';

    const panel = document.createElement('div');
    panel.className = 'tuning-panel';
    this.panelEl = panel;

    // 1. Draggable Header
    const header = document.createElement('div');
    header.className = 'tuning-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'tuning-title-wrap';
    const title = document.createElement('span');
    title.className = 'tuning-title';
    title.textContent = '🎛️ 遊戲參數調校';
    const modBadge = document.createElement('span');
    modBadge.className = 'tuning-mod-badge';
    this.modBadgeEl = modBadge;
    titleWrap.append(title, modBadge);

    const headerActions = document.createElement('div');
    headerActions.className = 'tuning-header-actions';

    const peekBtn = document.createElement('button');
    peekBtn.type = 'button';
    peekBtn.className = 'tuning-icon-btn';
    peekBtn.textContent = '👁️ 半透明';
    peekBtn.title = '切換半透明模式以同時觀察飛機動作';
    peekBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.isPeek = !this.isPeek;
      this.panelEl.classList.toggle('is-peek', this.isPeek);
      peekBtn.classList.toggle('is-on', this.isPeek);
    });

    const minBtn = document.createElement('button');
    minBtn.type = 'button';
    minBtn.className = 'tuning-icon-btn';
    minBtn.textContent = '—';
    minBtn.title = '摺疊／展開面板';
    minBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.isMinimized = !this.isMinimized;
      this.panelEl.classList.toggle('is-minimized', this.isMinimized);
      minBtn.textContent = this.isMinimized ? '▢' : '—';
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tuning-icon-btn tuning-close-btn';
    closeBtn.textContent = '✕';
    closeBtn.title = '關閉面板 (快捷鍵 T)';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle(false);
    });

    headerActions.append(peekBtn, minBtn, closeBtn);
    header.append(titleWrap, headerActions);
    this.setupDrag(header);

    // Body wrapper (collapses when minimized)
    const body = document.createElement('div');
    body.className = 'tuning-body';

    // 2. Quick Test Bar
    const testBar = document.createElement('div');
    testBar.className = 'tuning-test-bar';
    const testTitle = document.createElement('span');
    testTitle.className = 'tuning-test-label';
    testTitle.textContent = '🧪 立即測試';
    testBar.appendChild(testTitle);

    const testBtns: Array<{ text: string; title: string; onClick: () => void }> = [
      { text: '+小機 DH8B', title: '於空中盤旋區立即加入小型螺旋槳機 DH8B', onClick: () => this.callbacks.onSpawnHolding('DH8B') },
      { text: '+中機 B737', title: '於空中盤旋區立即加入中型客機 B737', onClick: () => this.callbacks.onSpawnHolding('B737') },
      { text: '+大機 B777', title: '於空中盤旋區立即加入大型廣體機 B777', onClick: () => this.callbacks.onSpawnHolding('B777') },
      { text: '🛫 跑道頭試飛', title: '在跑道頭準備好離場班機，可直接按 1 測試起飛加速度', onClick: () => this.callbacks.onSpawnTakeoff() },
      { text: '💬 測訊息', title: '同時觸發浮動字卡、貓咪對話與無線電測試訊息', onClick: () => this.callbacks.onTestMessage() },
      { text: '⚡ 雷雨', title: '立即切換雷雨雲出現／消失以測試半徑與安全距離', onClick: () => this.callbacks.onToggleThunder() },
    ];
    for (const def of testBtns) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tuning-chip-btn';
      btn.textContent = def.text;
      btn.title = def.title;
      btn.addEventListener('click', def.onClick);
      testBar.appendChild(btn);
    }

    // 3. Search Bar
    const searchRow = document.createElement('div');
    searchRow.className = 'tuning-search-row';
    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'tuning-search-input';
    searchInput.placeholder = '🔍 搜尋參數（如：起飛、滑行、B777、訊息）...';
    searchInput.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      clearBtn.hidden = this.searchQuery.length === 0;
      this.renderVisibleFields();
    });
    this.searchInput = searchInput;

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'tuning-search-clear';
    clearBtn.textContent = '✕';
    clearBtn.title = '清除搜尋';
    clearBtn.hidden = true;
    clearBtn.addEventListener('click', () => {
      this.searchQuery = '';
      this.searchInput.value = '';
      clearBtn.hidden = true;
      this.renderVisibleFields();
    });
    searchRow.append(searchInput, clearBtn);

    // 4. Category Tabs
    const tabsRow = document.createElement('div');
    tabsRow.className = 'tuning-tabs';

    for (const cat of TUNING_CATEGORIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tuning-tab-btn' + (this.activeTab === cat.id ? ' is-active' : '');
      btn.textContent = cat.label;
      btn.addEventListener('click', () => this.switchTab(cat.id));
      this.tabButtons.set(cat.id, btn);
      tabsRow.appendChild(btn);
    }

    const modTabBtn = document.createElement('button');
    modTabBtn.type = 'button';
    modTabBtn.className = 'tuning-tab-btn tuning-tab-modified';
    modTabBtn.textContent = '★ 已改 (0)';
    modTabBtn.addEventListener('click', () => this.switchTab('modified'));
    this.modTabBtn = modTabBtn;
    this.tabButtons.set('modified', modTabBtn);
    tabsRow.appendChild(modTabBtn);

    // 5. Scrollable Parameter List
    const listEl = document.createElement('div');
    listEl.className = 'tuning-list';
    this.listEl = listEl;

    // 6. Export Preview (collapsible)
    const previewWrap = document.createElement('div');
    previewWrap.className = 'tuning-preview-wrap';
    previewWrap.hidden = true;
    const previewHint = document.createElement('div');
    previewHint.className = 'tuning-preview-hint';
    previewHint.textContent = '以下格式包含「已修改對照」與完整 JSON，可直接全選或複製貼上給 AI：';
    const previewText = document.createElement('textarea');
    previewText.className = 'tuning-export-preview';
    previewText.readOnly = true;
    previewText.rows = 5;
    previewText.addEventListener('focus', () => previewText.select());
    previewWrap.append(previewHint, previewText);
    this.previewWrap = previewWrap;
    this.previewText = previewText;

    // 7. Footer Actions
    const footer = document.createElement('div');
    footer.className = 'tuning-footer';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'tuning-action-btn tuning-action-primary';
    copyBtn.textContent = '📋 複製參數設定（貼給 AI）';
    copyBtn.addEventListener('click', () => this.handleCopyExport());

    const previewToggleBtn = document.createElement('button');
    previewToggleBtn.type = 'button';
    previewToggleBtn.className = 'tuning-action-btn';
    previewToggleBtn.textContent = '📄 檢視文字';
    previewToggleBtn.addEventListener('click', () => {
      this.showPreview = !this.showPreview;
      this.previewWrap.hidden = !this.showPreview;
      previewToggleBtn.classList.toggle('is-on', this.showPreview);
      if (this.showPreview) {
        this.previewText.value = formatTuningExport(this.tuning);
      }
    });
    this.previewToggleBtn = previewToggleBtn;

    const resetStageBtn = document.createElement('button');
    resetStageBtn.type = 'button';
    resetStageBtn.className = 'tuning-action-btn';
    resetStageBtn.textContent = '🔄 重開本關測試';
    resetStageBtn.title = '保留目前調校參數，重新開始本關';
    resetStageBtn.addEventListener('click', () => {
      this.callbacks.onResetStage();
    });

    const resetAllBtn = document.createElement('button');
    resetAllBtn.type = 'button';
    resetAllBtn.className = 'tuning-action-btn tuning-action-danger';
    resetAllBtn.textContent = '↺ 全部還原預設';
    resetAllBtn.addEventListener('click', () => {
      this.commitTuning({ ...DEFAULT_TUNING });
      this.showToast('已全部還原為預設遊戲參數');
    });

    footer.append(copyBtn, previewToggleBtn, resetStageBtn, resetAllBtn);

    const toastEl = document.createElement('div');
    toastEl.className = 'tuning-toast';
    toastEl.hidden = true;
    this.toastEl = toastEl;

    body.append(testBar, searchRow, tabsRow, listEl, previewWrap, footer, toastEl);
    panel.append(header, body);
    this.host.appendChild(panel);
  }

  private switchTab(tab: TabId): void {
    this.activeTab = tab;
    for (const [id, btn] of this.tabButtons.entries()) {
      btn.classList.toggle('is-active', id === tab);
    }
    this.renderVisibleFields();
  }

  private renderVisibleFields(): void {
    this.listEl.innerHTML = '';
    const q = this.searchQuery.trim().toLowerCase();

    const filtered = TUNING_FIELDS.filter((meta) => {
      if (q) {
        const hay = `${meta.label} ${meta.key} ${meta.section ?? ''}`.toLowerCase();
        return hay.includes(q);
      }
      if (this.activeTab === 'modified') {
        return isTuningFieldModified(this.tuning, meta.key);
      }
      return meta.category === this.activeTab;
    });

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tuning-empty';
      empty.textContent = q
        ? `找不到符合「${this.searchQuery}」的參數`
        : '目前尚未調整任何參數，拖動各分頁滑桿即可立即測試！';
      this.listEl.appendChild(empty);
      return;
    }

    let lastSection = '';
    for (const meta of filtered) {
      if (meta.section && meta.section !== lastSection) {
        lastSection = meta.section;
        const sec = document.createElement('div');
        sec.className = 'tuning-section-title';
        sec.textContent = meta.section;
        this.listEl.appendChild(sec);
      }
      this.listEl.appendChild(this.getOrCreateFieldRow(meta));
    }
  }

  private getOrCreateFieldRow(meta: TuningFieldMeta): HTMLDivElement {
    const existing = this.fieldRows.get(meta.key);
    if (existing) return existing.row;

    const row = document.createElement('div');
    row.className = 'tuning-field';

    const top = document.createElement('div');
    top.className = 'tuning-field-top';

    const labelWrap = document.createElement('div');
    labelWrap.className = 'tuning-field-label-wrap';
    const label = document.createElement('span');
    label.className = 'tuning-field-label';
    label.textContent = meta.label;
    const keyTag = document.createElement('code');
    keyTag.className = 'tuning-field-key';
    keyTag.textContent = meta.key;
    labelWrap.append(label, keyTag);

    const metaActions = document.createElement('div');
    metaActions.className = 'tuning-field-meta';
    const defaultHint = document.createElement('span');
    defaultHint.className = 'tuning-default-hint';
    defaultHint.textContent = `預設 ${formatFieldValue(meta, DEFAULT_TUNING[meta.key])}`;

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'tuning-field-reset';
    resetBtn.textContent = '↺';
    resetBtn.title = '還原此項預設值';
    resetBtn.addEventListener('click', () => {
      const next = { ...this.tuning, [meta.key]: DEFAULT_TUNING[meta.key] };
      this.commitTuning(next);
    });

    metaActions.append(defaultHint, resetBtn);
    top.append(labelWrap, metaActions);
    row.appendChild(top);

    if (meta.kind === 'number') {
      const controls = document.createElement('div');
      controls.className = 'tuning-field-controls';

      const rangeInput = document.createElement('input');
      rangeInput.type = 'range';
      rangeInput.className = 'tuning-range';
      rangeInput.min = String(meta.min);
      rangeInput.max = String(meta.max);
      rangeInput.step = String(meta.step);
      rangeInput.value = String(this.tuning[meta.key]);

      const startScrub = () => {
        this.panelEl.classList.add('is-scrubbing');
        const endScrub = () => {
          this.panelEl.classList.remove('is-scrubbing');
          window.removeEventListener('pointerup', endScrub);
          window.removeEventListener('pointercancel', endScrub);
        };
        window.addEventListener('pointerup', endScrub);
        window.addEventListener('pointercancel', endScrub);
      };
      rangeInput.addEventListener('pointerdown', startScrub);

      const numInput = document.createElement('input');
      numInput.type = 'number';
      numInput.className = 'tuning-num';
      numInput.min = String(meta.min);
      numInput.max = String(meta.max);
      numInput.step = String(meta.step);
      numInput.value = formatFieldValue(meta, this.tuning[meta.key]);

      const unit = document.createElement('span');
      unit.className = 'tuning-unit';
      unit.textContent = meta.unit;

      rangeInput.addEventListener('input', () => {
        const val = normalizeTuningValue(meta.key, Number(rangeInput.value));
        this.commitTuning({ ...this.tuning, [meta.key]: val });
      });

      numInput.addEventListener('input', () => {
        if (numInput.value === '' || numInput.value === '-' || numInput.value.endsWith('.')) return;
        const parsed = Number(numInput.value);
        if (!Number.isFinite(parsed)) return;
        const val = normalizeTuningValue(meta.key, parsed);
        this.commitTuning({ ...this.tuning, [meta.key]: val }, true);
      });

      numInput.addEventListener('change', () => {
        const val = normalizeTuningValue(meta.key, Number(numInput.value));
        this.commitTuning({ ...this.tuning, [meta.key]: val });
      });

      controls.append(rangeInput, numInput, unit);
      row.appendChild(controls);

      this.fieldRows.set(meta.key, {
        row,
        meta,
        rangeInput,
        numInput,
        resetBtn,
        defaultHint,
      });
    } else {
      const controls = document.createElement('label');
      controls.className = 'tuning-bool-row';

      const boolInput = document.createElement('input');
      boolInput.type = 'checkbox';
      boolInput.className = 'tuning-bool-check';
      boolInput.checked = Boolean(this.tuning[meta.key]);

      const boolLabel = document.createElement('span');
      boolLabel.className = 'tuning-bool-state';

      boolInput.addEventListener('change', () => {
        this.commitTuning({ ...this.tuning, [meta.key]: boolInput.checked });
      });

      controls.append(boolInput, boolLabel);
      row.appendChild(controls);

      this.fieldRows.set(meta.key, {
        row,
        meta,
        boolInput,
        boolLabel,
        resetBtn,
        defaultHint,
      });
    }

    return row;
  }

  private commitTuning(next: GameTuning, preserveActiveNumberText = false): void {
    this.tuning = next;
    this.callbacks.onChange({ ...this.tuning });
    this.syncValuesToDom(preserveActiveNumberText);
    if (this.activeTab === 'modified' && !this.searchQuery.trim()) {
      this.renderVisibleFields();
    }
  }

  private syncValuesToDom(preserveActiveNumberText = false): void {
    const modifiedKeys = getModifiedKeys(this.tuning);
    const modCount = modifiedKeys.length;

    this.modBadgeEl.textContent = modCount > 0 ? `已改 ${modCount} 項` : '預設值';
    this.modBadgeEl.classList.toggle('is-modified', modCount > 0);
    this.modTabBtn.textContent = `★ 已改 (${modCount})`;

    for (const [key, entry] of this.fieldRows.entries()) {
      const { row, meta, rangeInput, numInput, boolInput, boolLabel, resetBtn, defaultHint } = entry;
      const modified = isTuningFieldModified(this.tuning, key);
      row.classList.toggle('is-modified', modified);
      resetBtn.disabled = !modified;
      defaultHint.hidden = !modified;

      const cur = this.tuning[key];
      if (meta.kind === 'number') {
        if (rangeInput) rangeInput.value = String(cur);
        if (numInput && (!preserveActiveNumberText || document.activeElement !== numInput)) {
          numInput.value = formatFieldValue(meta, cur);
        }
      } else {
        if (boolInput) boolInput.checked = Boolean(cur);
        if (boolLabel) boolLabel.textContent = cur ? '已開啟：訊息維持原速倒數' : '已關閉：隨遊戲倍速一起縮短';
      }
    }

    if (this.showPreview) {
      this.previewText.value = formatTuningExport(this.tuning);
    }
  }

  private async handleCopyExport(): Promise<void> {
    const text = formatTuningExport(this.tuning);
    this.previewText.value = text;
    const modCount = getModifiedKeys(this.tuning).length;

    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      const wasHidden = this.previewWrap.hidden;
      this.previewWrap.hidden = false;
      this.previewText.focus();
      this.previewText.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      if (!copied) {
        this.showPreview = true;
        this.previewToggleBtn.classList.add('is-on');
      } else if (wasHidden && !this.showPreview) {
        this.previewWrap.hidden = true;
      }
    }

    if (copied) {
      this.showToast(`✅ 已複製！(共調整 ${modCount} 項參數，可直接貼到對話框)`);
    } else {
      this.showToast('📄 已展開文字框，請按 Ctrl+C / ⌘+C 複製後貼給 AI', true);
    }
  }

  private showToast(msg: string, isWarn = false): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.toggle('is-warn', isWarn);
    this.toastEl.hidden = false;
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true;
    }, 3200);
  }

  private setupDrag(handle: HTMLElement): void {
    handle.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      const rect = this.host.getBoundingClientRect();
      const parentRect = (this.host.offsetParent as HTMLElement | null)?.getBoundingClientRect() ?? {
        left: 0,
        top: 0,
        width: window.innerWidth,
        height: window.innerHeight,
      };
      // 舞台被 transform 縮放：滑鼠位移與外框尺寸需換算回舞台內座標
      const k = (this.host.offsetParent as HTMLElement | null)
        ? parentRect.width / (this.host.offsetParent as HTMLElement).offsetWidth || 1
        : 1;
      const startLeft = (rect.left - parentRect.left) / k;
      const startTop = (rect.top - parentRect.top) / k;
      const startX = e.clientX;
      const startY = e.clientY;

      const onMove = (ev: PointerEvent) => {
        const dx = (ev.clientX - startX) / k;
        const dy = (ev.clientY - startY) / k;
        const maxLeft = Math.max(8, (parentRect.width - rect.width) / k - 8);
        const maxTop = Math.max(8, (parentRect.height - rect.height) / k - 8);
        const nextLeft = Math.max(8, Math.min(maxLeft, startLeft + dx));
        const nextTop = Math.max(8, Math.min(maxTop, startTop + dy));
        this.dragPos = { left: nextLeft, top: nextTop };
        this.host.style.left = `${nextLeft}px`;
        this.host.style.top = `${nextTop}px`;
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  private clampPositionIntoViewport(): void {
    if (!this.dragPos) return;
    const parent = this.host.offsetParent as HTMLElement | null;
    if (!parent) return;
    const maxLeft = Math.max(8, parent.clientWidth - this.host.offsetWidth - 8);
    const maxTop = Math.max(8, parent.clientHeight - this.host.offsetHeight - 8);
    this.dragPos.left = Math.max(8, Math.min(maxLeft, this.dragPos.left));
    this.dragPos.top = Math.max(8, Math.min(maxTop, this.dragPos.top));
    this.host.style.left = `${this.dragPos.left}px`;
    this.host.style.top = `${this.dragPos.top}px`;
  }
}
