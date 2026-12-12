import { EVT, MAT, MAT_NAMES, SANDBOX_MATERIALS } from './wasm.ts';

export type ReactionTone = 'neutral' | 'volt' | 'fire' | 'boom' | 'acid' | 'relic';

export interface HudCallbacks {
  onSelectSpell(spell: number): void;
  onToggleSandbox(): void;
  onSelectMaterial(mat: number): void;
  onCycleBrushSize(): void;
  onReset(): void;
  onToggleMute(): void;
}

const REACTION_TEXT: Record<number, { text: string; tone: ReactionTone }> = {
  [EVT.WATER_ELECTRIFIED]: { text: '[WATER + VOLT -> ELECTRIFIED]', tone: 'volt' },
  [EVT.ENEMY_ZAP]: { text: '[FOE + VOLT -> SHOCKED]', tone: 'volt' },
  [EVT.OIL_IGNITED]: { text: '[OIL + FIRE -> IGNITION]', tone: 'fire' },
  [EVT.WOOD_IGNITED]: { text: '[WOOD + FIRE -> BURNING]', tone: 'fire' },
  [EVT.GUNPOWDER_DETONATED]: { text: '[GUNPOWDER -> DETONATED]', tone: 'boom' },
  [EVT.BOMB_EXPLODE]: { text: '[BOMB -> CRATER BLAST]', tone: 'boom' },
  [EVT.LAVA_WATER_STEAM]: { text: '[LAVA + WATER -> STONE + STEAM]', tone: 'fire' },
  [EVT.ACID_CORRODE]: { text: '[ACID + STONE -> CORRODED]', tone: 'acid' },
  [EVT.OIL_SPLASH]: { text: '[OIL FLASK -> COATED SURFACE]', tone: 'fire' },
  [EVT.RELIC_FOUND]: { text: '[ARCANE RELIC -> RECOVERED]', tone: 'relic' },
};

function installRovingTabindexFallback(toolbar: HTMLElement): void {
  if ('focusGroup' in HTMLElement.prototype) return;

  const getItems = () => Array.from(toolbar.querySelectorAll<HTMLButtonElement>('button'));
  const items = getItems();
  items.forEach((btn, i) => {
    btn.tabIndex = i === 0 ? 0 : -1;
  });

  toolbar.addEventListener('focusin', (e) => {
    const target = e.target as HTMLButtonElement | null;
    const current = getItems();
    if (!target || !current.includes(target)) return;
    current.forEach((b) => {
      b.tabIndex = b === target ? 0 : -1;
    });
  });

  toolbar.addEventListener('keydown', (e) => {
    const current = getItems();
    if (current.length === 0) return;
    const active = document.activeElement as HTMLButtonElement | null;
    const idx = active ? current.indexOf(active) : -1;
    if (idx < 0) return;

    const vertical = toolbar.getAttribute('aria-orientation') === 'vertical';
    const rtl = getComputedStyle(toolbar).direction === 'rtl';
    let nextIdx = -1;

    if (!vertical && e.key === 'ArrowRight') nextIdx = (idx + (rtl ? -1 : 1) + current.length) % current.length;
    else if (!vertical && e.key === 'ArrowLeft') nextIdx = (idx + (rtl ? 1 : -1) + current.length) % current.length;
    else if (vertical && e.key === 'ArrowDown') nextIdx = (idx + 1) % current.length;
    else if (vertical && e.key === 'ArrowUp') nextIdx = (idx - 1 + current.length) % current.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = current.length - 1;

    if (nextIdx >= 0) {
      e.preventDefault();
      current.forEach((b, i) => {
        b.tabIndex = i === nextIdx ? 0 : -1;
      });
      current[nextIdx].focus();
    }
  });
}

export class HudController {
  private readonly hpMeter: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly hpValue: HTMLElement;
  private readonly spellButtons: HTMLButtonElement[];
  private readonly sandboxBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly muteLabel: HTMLElement;
  private readonly sandboxBar: HTMLElement;
  private readonly sandboxElements: HTMLElement;
  private readonly eraseBtn: HTMLButtonElement;
  private readonly brushBtn: HTMLButtonElement;
  private readonly matButtons: HTMLButtonElement[] = [];

  private readonly touchControls: HTMLElement;
  private readonly touchLeftBtn: HTMLButtonElement;
  private readonly touchRightBtn: HTMLButtonElement;
  private readonly touchHoverBtn: HTMLButtonElement;
  private touchUi = false;

  private readonly telFps: HTMLElement;
  private readonly telCells: HTMLElement;
  private readonly telWasm: HTMLElement;
  private readonly reactionBox: HTMLElement;

  private readonly bannerOverlay: HTMLElement;
  private readonly bannerTitle: HTMLElement;
  private readonly bannerDesc: HTMLElement;
  private readonly bannerContinue: HTMLButtonElement;
  private readonly bannerReset: HTMLButtonElement;

  private reactionHoldUntil = 0;
  private lastHp = -1;
  private bannerMode: 'none' | 'victory' | 'defeat' = 'none';
  private victoryDismissed = false;

  constructor(private readonly callbacks: HudCallbacks) {
    this.hpMeter = document.getElementById('hp-meter')!;
    this.hpFill = document.getElementById('hp-fill')!;
    this.hpValue = document.getElementById('hp-value')!;
    this.spellButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.spell-slot'));
    this.sandboxBtn = document.getElementById('btn-sandbox') as HTMLButtonElement;
    this.resetBtn = document.getElementById('btn-reset') as HTMLButtonElement;
    this.muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
    this.muteLabel = document.getElementById('mute-label')!;
    this.sandboxBar = document.getElementById('sandbox-bar')!;
    this.sandboxElements = document.getElementById('sandbox-elements')!;
    this.eraseBtn = document.getElementById('btn-erase') as HTMLButtonElement;
    this.brushBtn = document.getElementById('btn-brush-size') as HTMLButtonElement;

    this.touchControls = document.getElementById('touch-controls')!;
    this.touchLeftBtn = document.getElementById('btn-touch-left') as HTMLButtonElement;
    this.touchRightBtn = document.getElementById('btn-touch-right') as HTMLButtonElement;
    this.touchHoverBtn = document.getElementById('btn-touch-hover') as HTMLButtonElement;

    this.telFps = document.getElementById('tel-fps')!;
    this.telCells = document.getElementById('tel-cells')!;
    this.telWasm = document.getElementById('tel-wasm')!;
    this.reactionBox = document.getElementById('reaction-box')!;

    this.bannerOverlay = document.getElementById('banner-overlay')!;
    this.bannerTitle = document.getElementById('banner-title')!;
    this.bannerDesc = document.getElementById('banner-desc')!;
    this.bannerContinue = document.getElementById('banner-continue') as HTMLButtonElement;
    this.bannerReset = document.getElementById('banner-reset') as HTMLButtonElement;

    this.buildSandboxPalette();
    this.bindControls();

    installRovingTabindexFallback(document.getElementById('spell-toolbar')!);
    installRovingTabindexFallback(this.sandboxBar);
  }

  private buildSandboxPalette(): void {
    this.sandboxElements.innerHTML = '';
    for (const item of SANDBOX_MATERIALS) {
      if (item.id === MAT.EMPTY) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mat-btn';
      btn.dataset.mat = String(item.id);
      btn.setAttribute('aria-pressed', item.id === MAT.SAND ? 'true' : 'false');
      btn.title = `Paint ${item.label}`;

      const sw = document.createElement('span');
      sw.className = 'mat-swatch';
      sw.style.backgroundColor = item.swatch;
      sw.setAttribute('aria-hidden', 'true');

      const lbl = document.createElement('span');
      lbl.textContent = item.label;

      btn.append(sw, lbl);
      btn.addEventListener('click', () => {
        this.callbacks.onSelectMaterial(item.id);
        btn.blur();
      });
      this.sandboxElements.appendChild(btn);
      this.matButtons.push(btn);
    }

    // Pinned ERASE brush button (always 1-tap accessible on mobile without scrolling)
    this.eraseBtn.addEventListener('click', () => {
      this.callbacks.onSelectMaterial(MAT.EMPTY);
      this.eraseBtn.blur();
    });
    this.matButtons.push(this.eraseBtn);
  }

  private bindControls(): void {
    for (const btn of this.spellButtons) {
      btn.addEventListener('click', () => {
        const spell = Number(btn.dataset.spell ?? '0');
        this.callbacks.onSelectSpell(spell);
        btn.blur();
      });
    }

    this.sandboxBtn.addEventListener('click', () => {
      this.callbacks.onToggleSandbox();
      this.sandboxBtn.blur();
    });

    this.resetBtn.addEventListener('click', () => {
      this.callbacks.onReset();
      this.resetBtn.blur();
    });

    this.muteBtn.addEventListener('click', () => {
      this.callbacks.onToggleMute();
      this.muteBtn.blur();
    });

    this.brushBtn.addEventListener('click', () => {
      this.callbacks.onCycleBrushSize();
      this.brushBtn.blur();
    });

    this.bannerContinue.addEventListener('click', () => {
      this.dismissVictoryBanner();
      this.bannerContinue.blur();
    });

    this.bannerReset.addEventListener('click', () => {
      this.callbacks.onReset();
      this.bannerReset.blur();
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.dismissVictoryBanner()) {
        e.preventDefault();
      }
    });
  }

  dismissVictoryBanner(): boolean {
    if (this.bannerMode !== 'victory' || this.victoryDismissed) return false;
    this.victoryDismissed = true;
    this.bannerOverlay.hidden = true;
    return true;
  }

  setActiveSpell(spell: number): void {
    for (const btn of this.spellButtons) {
      const isMatch = Number(btn.dataset.spell) === spell;
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    }
  }

  setSandboxActive(active: boolean): void {
    this.sandboxBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    this.sandboxBar.hidden = !active;
  }

  setSelectedMaterial(mat: number): void {
    for (const btn of this.matButtons) {
      btn.setAttribute('aria-pressed', Number(btn.dataset.mat) === mat ? 'true' : 'false');
    }
  }

  setBrushLabel(label: string): void {
    this.brushBtn.textContent = `BRUSH: ${label}`;
  }

  setMuted(muted: boolean): void {
    this.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    this.muteLabel.textContent = muted ? 'MUTE' : 'SFX';
  }

  setTouchUi(enabled: boolean): void {
    if (this.touchUi === enabled) return;
    this.touchUi = enabled;
    document.body.classList.toggle('touch-ui', enabled);
    this.touchControls.hidden = !enabled;
    if (enabled && performance.now() >= this.reactionHoldUntil) {
      this.reactionBox.textContent = '[TAP CANVAS TO CAST · ◀▶ MOVE · ▲ HOVER]';
    }
  }

  setTouchPadVisual(left: boolean, right: boolean, hover: boolean): void {
    this.touchLeftBtn.dataset.active = left ? 'true' : 'false';
    this.touchRightBtn.dataset.active = right ? 'true' : 'false';
    this.touchHoverBtn.dataset.active = hover ? 'true' : 'false';
  }

  updateHp(hp: number, maxHp: number): void {
    const pct = Math.max(0, Math.min(100, Math.round((hp / Math.max(1, maxHp)) * 100)));
    if (pct === this.lastHp) return;
    this.lastHp = pct;
    this.hpMeter.setAttribute('aria-valuenow', String(pct));
    this.hpFill.style.transform = `scaleX(${pct / 100})`;
    this.hpValue.textContent = `${pct}%`;
  }

  updateCooldown(activeSpell: number, cdRemaining: number, cdMax: number): void {
    const ratio = cdMax > 0.01 ? Math.max(0, Math.min(1, cdRemaining / cdMax)) : 0;
    for (const btn of this.spellButtons) {
      const cdEl = btn.querySelector<HTMLElement>('.slot-cd');
      if (!cdEl) continue;
      const isMatch = Number(btn.dataset.spell) === activeSpell;
      cdEl.style.blockSize = isMatch && ratio > 0.01 ? `${Math.round(ratio * 100)}%` : '0%';
    }
  }

  updateTelemetry(fps: number, cellCount: number, wasmMs: number): void {
    this.telFps.textContent = `${Math.round(fps)} FPS`;
    this.telCells.textContent = `${Math.round(cellCount / 1000)}K CELLS`;
    this.telWasm.textContent = `WASM ${wasmMs.toFixed(1)}ms`;
  }

  pushReactionEvent(code: number, nowMs: number): void {
    const def = REACTION_TEXT[code];
    if (!def) return;
    this.reactionBox.textContent = def.text;
    this.reactionBox.dataset.tone = def.tone;
    this.reactionHoldUntil = nowMs + (code === EVT.RELIC_FOUND ? 6000 : 2400);
  }

  updateHoverReadout(mat: number, sandbox: boolean, selectedMat: number, nowMs: number): void {
    if (nowMs < this.reactionHoldUntil) return;
    this.reactionBox.dataset.tone = 'neutral';
    if (sandbox) {
      const paintName = MAT_NAMES[selectedMat] ?? 'ELEMENT';
      const hoverName = MAT_NAMES[mat] ?? 'AIR';
      this.reactionBox.textContent = `[SANDBOX: PAINT ${paintName} · CELL: ${hoverName}]`;
    } else if (mat !== MAT.EMPTY) {
      const hoverName = MAT_NAMES[mat] ?? 'CELL';
      this.reactionBox.textContent = `[CELL: ${hoverName}]`;
    } else {
      this.reactionBox.textContent = this.touchUi
        ? '[TAP CANVAS TO CAST · ◀▶ MOVE · ▲ HOVER]'
        : '[A/D MOVE · W HOVER · LMB CAST · 1-4 SPELLS]';
    }
  }

  updateBanner(hp: number, relicFound: boolean): void {
    const next: 'none' | 'victory' | 'defeat' =
      hp <= 0 ? 'defeat' : relicFound ? 'victory' : 'none';
    if (!relicFound) {
      this.victoryDismissed = false;
    }
    if (next === this.bannerMode) {
      if (next === 'victory') {
        this.bannerOverlay.hidden = this.victoryDismissed;
      }
      return;
    }
    this.bannerMode = next;

    if (next === 'none') {
      this.bannerOverlay.hidden = true;
      this.bannerContinue.hidden = true;
      return;
    }

    if (next === 'victory') {
      this.bannerTitle.textContent = 'ARCANE RELIC RECOVERED';
      this.bannerDesc.textContent =
        'You conquered the elemental cavern. Keep experimenting or reset for a fresh run.';
      this.bannerContinue.hidden = false;
      this.bannerOverlay.hidden = this.victoryDismissed;
    } else {
      this.bannerTitle.textContent = 'ALCHEMIST FALLEN';
      this.bannerDesc.textContent = 'Consumed by the depths. Press R to reset the cavern.';
      this.bannerContinue.hidden = true;
      this.bannerOverlay.hidden = false;
    }
  }

  clearReaction(nowMs: number): void {
    this.victoryDismissed = false;
    this.bannerMode = 'none';
    this.bannerOverlay.hidden = true;
    this.bannerContinue.hidden = true;
    this.reactionHoldUntil = nowMs;
    this.reactionBox.dataset.tone = 'neutral';
    this.reactionBox.textContent = this.touchUi
      ? '[CAVERN RESET · TAP CANVAS TO CAST]'
      : '[CAVERN RESET · A/D MOVE · LMB CAST]';
  }
}
