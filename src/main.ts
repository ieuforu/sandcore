import './style.css';
import { ProceduralAudio } from './audio.ts';
import { HudController } from './hud.ts';
import { SandRenderer } from './renderer.ts';
import {
  EVENT_STRIDE,
  GRID_H,
  GRID_W,
  INPUT,
  loadSandSim,
  MAT,
  type SandSim,
} from './wasm.ts';

const BRUSH_SIZES = [
  { label: 'S', radius: 2 },
  { label: 'M', radius: 5 },
  { label: 'L', radius: 9 },
] as const;

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const reactionBox = document.getElementById('reaction-box')!;

  let sim: SandSim;
  let renderer: SandRenderer;
  try {
    sim = await loadSandSim('./sim.wasm');
    renderer = new SandRenderer(canvas);
  } catch (err) {
    reactionBox.textContent = `[INIT ERROR: ${err instanceof Error ? err.message : String(err)}]`;
    throw err;
  }

  const audio = new ProceduralAudio();

  let activeSpell = 0;
  let sandboxMode = false;
  let sandboxMaterial: number = MAT.SAND;
  let brushIndex = 1;
  let cavernSeed = 1337;

  // Input & multi-touch pointer state
  const keys = new Set<string>();
  let pointerDownLeft = false;
  let pointerDownRight = false;
  let queuedTapCast = false;
  let queuedTapPaint = false;
  let queuedTapHover = false;
  let pointerGridX = 175;
  let pointerGridY = 196;
  let lastPaintX: number | null = null;
  let lastPaintY: number | null = null;
  let pointerInside = false;
  let gridDirty = true;

  // Independent multi-touch pointer tracking (bottom-left pads vs canvas aim/cast)
  let touchUiEnabled = false;
  let touchLeft = false;
  let touchRight = false;
  let touchHover = false;
  let movePointerId: number | null = null;
  let hoverPointerId: number | null = null;
  let canvasPointerId: number | null = null;

  const paintBrushStroke = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    mat: number,
    radius: number,
  ): void => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const stride = Math.max(1, radius * 0.45);
    const steps = Math.ceil(dist / stride);
    if (steps <= 0) {
      sim.paintMaterial(Math.round(x1), Math.round(y1), mat, radius);
    } else {
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        sim.paintMaterial(Math.round(x0 + dx * t), Math.round(y0 + dy * t), mat, radius);
      }
    }
    gridDirty = true;
  };

  const resetCavern = (): void => {
    cavernSeed = (cavernSeed + 7919) >>> 0;
    sim.initCavern(cavernSeed);
    sim.setActiveSpell(activeSpell);
    renderer.uploadStaticBackground(sim);
    lastPaintX = null;
    lastPaintY = null;
    gridDirty = true;
    hud.clearReaction(performance.now());
  };

  const hud = new HudController({
    onSelectSpell(spell) {
      audio.unlock();
      activeSpell = Math.max(0, Math.min(3, spell));
      sandboxMode = false;
      lastPaintX = null;
      lastPaintY = null;
      sim.setActiveSpell(activeSpell);
      hud.setActiveSpell(activeSpell);
      hud.setSandboxActive(false);
    },
    onToggleSandbox() {
      audio.unlock();
      sandboxMode = !sandboxMode;
      lastPaintX = null;
      lastPaintY = null;
      hud.setSandboxActive(sandboxMode);
    },
    onSelectMaterial(mat) {
      audio.unlock();
      sandboxMaterial = mat;
      hud.setSelectedMaterial(mat);
    },
    onCycleBrushSize() {
      brushIndex = (brushIndex + 1) % BRUSH_SIZES.length;
      hud.setBrushLabel(BRUSH_SIZES[brushIndex].label);
    },
    onReset() {
      audio.unlock();
      resetCavern();
    },
    onToggleMute() {
      audio.unlock();
      const muted = audio.toggleMute();
      hud.setMuted(muted);
    },
  });

  // Boot cavern
  sim.initCavern(cavernSeed);
  sim.setActiveSpell(activeSpell);
  renderer.uploadStaticBackground(sim);
  renderer.resize();
  hud.setActiveSpell(activeSpell);
  hud.setBrushLabel(BRUSH_SIZES[brushIndex].label);

  // Enable touch pads ONLY on coarse-pointer devices or upon receiving a real touch pointer event
  const enableTouchUi = (): void => {
    if (touchUiEnabled) return;
    touchUiEnabled = true;
    hud.setTouchUi(true);
    renderer.resize();
  };

  const coarseQuery = window.matchMedia('(pointer: coarse)');
  if (coarseQuery.matches) {
    enableTouchUi();
  }
  coarseQuery.addEventListener?.('change', (ev) => {
    if (ev.matches) enableTouchUi();
  });

  // Unlock Web Audio cleanly on first touch anywhere (passive so HUD button clicks & sandbox scroll stay native)
  window.addEventListener(
    'touchstart',
    () => {
      audio.unlock();
      enableTouchUi();
    },
    { passive: true },
  );

  // Global iOS Safari / mobile touch guards: block native text selection, Copy/Look Up callout,
  // contextmenu, drag, pinch-zoom gestures, and viewport rubber-band scroll outside sandbox strip.
  const preventDefault = (e: Event): void => {
    e.preventDefault();
  };
  document.addEventListener('selectstart', preventDefault);
  document.addEventListener('contextmenu', preventDefault);
  document.addEventListener('dragstart', preventDefault);
  document.addEventListener('gesturestart', preventDefault, { passive: false });
  document.addEventListener('gesturechange', preventDefault, { passive: false });
  document.addEventListener('gestureend', preventDefault, { passive: false });
  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) {
      sel.removeAllRanges();
    }
  });
  document.addEventListener(
    'touchmove',
    (e) => {
      const raw = e.target as Node | null;
      const el = raw instanceof Element ? raw : raw?.parentElement ?? null;
      if (!el || !el.closest('.sandbox-elements, .sandbox-palette')) {
        e.preventDefault();
      }
    },
    { passive: false },
  );

  window.addEventListener('resize', () => renderer.resize());
  window.addEventListener('orientationchange', () => {
    setTimeout(() => renderer.resize(), 60);
  });

  // Bottom-left multi-touch movement pad (supports smooth thumb slide between ◀ and ▶)
  const touchMovePad = document.getElementById('touch-move-pad')!;
  const touchHoverBtn = document.getElementById('btn-touch-hover')!;

  // Non-passive touchstart ONLY on hold-driven game surfaces (canvas, touchMovePad, touchHoverBtn).
  // Prevents iOS Safari long-press magnifier/Copy callout without breaking top HUD tap buttons or sandbox scroll!
  const preventHoldTouchStart = (e: TouchEvent): void => {
    e.preventDefault();
    audio.unlock();
    enableTouchUi();
  };
  canvas.addEventListener('touchstart', preventHoldTouchStart, { passive: false });
  touchMovePad.addEventListener('touchstart', preventHoldTouchStart, { passive: false });
  touchHoverBtn.addEventListener('touchstart', preventHoldTouchStart, { passive: false });

  const updateMovePadDirection = (clientX: number): void => {
    const rect = touchMovePad.getBoundingClientRect();
    const isLeft = clientX < rect.left + rect.width * 0.5;
    touchLeft = isLeft;
    touchRight = !isLeft;
    hud.setTouchPadVisual(touchLeft, touchRight, touchHover);
  };

  touchMovePad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    audio.unlock();
    if (e.pointerType === 'touch') enableTouchUi();
    if (movePointerId !== null) return;
    movePointerId = e.pointerId;
    try {
      touchMovePad.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic pointer capture failure
    }
    updateMovePadDirection(e.clientX);
  });

  touchMovePad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== movePointerId) return;
    e.preventDefault();
    e.stopPropagation();
    updateMovePadDirection(e.clientX);
  });

  const releaseMovePad = (e: PointerEvent): void => {
    if (e.pointerId !== movePointerId) return;
    e.stopPropagation();
    movePointerId = null;
    touchLeft = false;
    touchRight = false;
    hud.setTouchPadVisual(false, false, touchHover);
  };

  touchMovePad.addEventListener('pointerup', releaseMovePad);
  touchMovePad.addEventListener('pointercancel', releaseMovePad);
  touchMovePad.addEventListener('lostpointercapture', releaseMovePad);

  // Independent multi-touch ▲ HOVER button
  touchHoverBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    audio.unlock();
    if (e.pointerType === 'touch') enableTouchUi();
    if (hoverPointerId !== null) return;
    hoverPointerId = e.pointerId;
    try {
      touchHoverBtn.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic pointer capture failure
    }
    touchHover = true;
    queuedTapHover = true;
    hud.setTouchPadVisual(touchLeft, touchRight, true);
  });

  const releaseHoverBtn = (e: PointerEvent): void => {
    if (e.pointerId !== hoverPointerId) return;
    e.stopPropagation();
    hoverPointerId = null;
    touchHover = false;
    hud.setTouchPadVisual(touchLeft, touchRight, false);
  };

  touchHoverBtn.addEventListener('pointerup', releaseHoverBtn);
  touchHoverBtn.addEventListener('pointercancel', releaseHoverBtn);
  touchHoverBtn.addEventListener('lostpointercapture', releaseHoverBtn);

  // Pointer mapping to 480x272 simulation coordinates
  const updatePointerCoords = (e: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    pointerGridX = Math.max(0, Math.min(GRID_W - 1, nx * GRID_W));
    pointerGridY = Math.max(0, Math.min(GRID_H - 1, ny * GRID_H));
    pointerInside = nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1;
  };

  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock();
    const isTouch = e.pointerType === 'touch';
    if (isTouch) {
      e.preventDefault();
      enableTouchUi();
      if (canvasPointerId !== null) return;
      canvasPointerId = e.pointerId;
    }
    updatePointerCoords(e);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic pointer capture failure
    }
    if (!isTouch && e.button === 2) {
      pointerDownRight = true;
      lastPaintX = pointerGridX;
      lastPaintY = pointerGridY;
    } else {
      pointerDownLeft = true;
      lastPaintX = pointerGridX;
      lastPaintY = pointerGridY;
      if (sandboxMode) queuedTapPaint = true;
      else queuedTapCast = true;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') {
      if (e.pointerId !== canvasPointerId) return;
      e.preventDefault();
    }
    updatePointerCoords(e);
    if (sandboxMode && (pointerDownLeft || pointerDownRight)) {
      const fromX = lastPaintX ?? pointerGridX;
      const fromY = lastPaintY ?? pointerGridY;
      if (Math.round(fromX) !== Math.round(pointerGridX) || Math.round(fromY) !== Math.round(pointerGridY)) {
        const radius = BRUSH_SIZES[brushIndex].radius;
        const mat = pointerDownRight ? MAT.EMPTY : sandboxMaterial;
        paintBrushStroke(fromX, fromY, pointerGridX, pointerGridY, mat, radius);
        lastPaintX = pointerGridX;
        lastPaintY = pointerGridY;
        queuedTapPaint = false;
      }
    }
  });

  const releaseCanvasPointer = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      if (e.pointerId !== canvasPointerId) return;
      canvasPointerId = null;
      pointerDownLeft = false;
      pointerInside = false;
      if (!pointerDownRight) {
        lastPaintX = null;
        lastPaintY = null;
      }
      return;
    }
    if (e.button === 2) pointerDownRight = false;
    else pointerDownLeft = false;
    if (!pointerDownLeft && !pointerDownRight) {
      lastPaintX = null;
      lastPaintY = null;
    }
  };

  canvas.addEventListener('pointerup', releaseCanvasPointer);
  canvas.addEventListener('pointercancel', releaseCanvasPointer);
  canvas.addEventListener('lostpointercapture', (e) => {
    if (e.pointerType === 'touch' && e.pointerId === canvasPointerId) {
      canvasPointerId = null;
      pointerDownLeft = false;
      pointerInside = false;
      if (!pointerDownRight) {
        lastPaintX = null;
        lastPaintY = null;
      }
    }
  });

  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') {
      pointerInside = false;
    }
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (sandboxMode) {
        brushIndex = (brushIndex + (e.deltaY > 0 ? -1 : 1) + BRUSH_SIZES.length) % BRUSH_SIZES.length;
        hud.setBrushLabel(BRUSH_SIZES[brushIndex].label);
      } else {
        activeSpell = (activeSpell + (e.deltaY > 0 ? 1 : -1) + 4) % 4;
        sim.setActiveSpell(activeSpell);
        hud.setActiveSpell(activeSpell);
      }
    },
    { passive: false },
  );

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown') {
      const target = e.target as HTMLElement | null;
      if (!target || target.tagName !== 'BUTTON') {
        e.preventDefault();
      }
    }
    audio.unlock();
    keys.add(code);

    if (e.repeat) return;

    if (code === 'Digit1') {
      activeSpell = 0;
      sandboxMode = false;
      lastPaintX = null;
      lastPaintY = null;
      sim.setActiveSpell(0);
      hud.setActiveSpell(0);
      hud.setSandboxActive(false);
    } else if (code === 'Digit2') {
      activeSpell = 1;
      sandboxMode = false;
      lastPaintX = null;
      lastPaintY = null;
      sim.setActiveSpell(1);
      hud.setActiveSpell(1);
      hud.setSandboxActive(false);
    } else if (code === 'Digit3') {
      activeSpell = 2;
      sandboxMode = false;
      lastPaintX = null;
      lastPaintY = null;
      sim.setActiveSpell(2);
      hud.setActiveSpell(2);
      hud.setSandboxActive(false);
    } else if (code === 'Digit4') {
      activeSpell = 3;
      sandboxMode = false;
      lastPaintX = null;
      lastPaintY = null;
      sim.setActiveSpell(3);
      hud.setActiveSpell(3);
      hud.setSandboxActive(false);
    } else if (code === 'KeyB') {
      sandboxMode = !sandboxMode;
      lastPaintX = null;
      lastPaintY = null;
      hud.setSandboxActive(sandboxMode);
    } else if (code === 'KeyR') {
      resetCavern();
    } else if (code === 'KeyM') {
      const muted = audio.toggleMute();
      hud.setMuted(muted);
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  const releaseAllInputs = (): void => {
    keys.clear();
    pointerDownLeft = false;
    pointerDownRight = false;
    queuedTapCast = false;
    queuedTapPaint = false;
    queuedTapHover = false;
    lastPaintX = null;
    lastPaintY = null;
    touchLeft = false;
    touchRight = false;
    touchHover = false;
    movePointerId = null;
    hoverPointerId = null;
    canvasPointerId = null;
    pointerInside = false;
    hud.setTouchPadVisual(false, false, false);
  };

  // Main Fixed-Timestep 60Hz Loop + Real Measured Telemetry
  const FIXED_DT = 1000 / 60;
  let lastFrameMs = performance.now();
  let accumulator = 0;
  let rafId: number | null = null;

  let fpsFrames = 0;
  let fpsWindowStart = lastFrameMs;
  let measuredFps = 60;
  let smoothedWasmMs = 0.2;
  let lastTelemetryUpdate = 0;

  // Read-only runtime inspection handle for QA / telemetry verification
  (window as unknown as Record<string, unknown>).__SANDCORE__ = {
    getState: () => ({
      tick: Math.floor(sim.stats[0]),
      activeChunks: Math.floor(sim.stats[1]),
      cameraShake: Number(sim.stats[2].toFixed(2)),
      boltCount: Math.floor(sim.stats[4]),
      lightCount: Math.floor(sim.stats[5]),
      enemiesAlive: Math.floor(sim.stats[6]),
      cellCount: sim.cellCount,
      fps: Math.round(measuredFps),
      wasmMs: Number(smoothedWasmMs.toFixed(3)),
      activeSpell,
      sandboxMode,
      sandboxMaterial,
      touchUi: touchUiEnabled,
      heldTouch: touchLeft || touchRight || touchHover || pointerDownLeft,
      player: {
        x: Number(sim.player[0].toFixed(1)),
        y: Number(sim.player[1].toFixed(1)),
        hp: Math.round(sim.player[4]),
        grounded: sim.player[11] > 0.5,
        relicFound: sim.player[15] > 0.5,
      },
    }),
  };

  const scheduleFrame = (): void => {
    if (rafId !== null || document.hidden) return;
    rafId = requestAnimationFrame(frame);
  };

  const frame = (nowMs: number): void => {
    rafId = null;
    if (document.hidden) {
      return;
    }

    const rawDelta = nowMs - lastFrameMs;
    lastFrameMs = nowMs;
    accumulator += Math.min(rawDelta, 50);

    // Step simulation at deterministic 60Hz (consume queued quick taps inside loop for 120Hz safety)
    while (accumulator >= FIXED_DT) {
      let mask = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft') || touchLeft) mask |= INPUT.LEFT;
      if (keys.has('KeyD') || keys.has('ArrowRight') || touchRight) mask |= INPUT.RIGHT;
      if (keys.has('KeyW') || keys.has('Space') || keys.has('ArrowUp') || touchHover || queuedTapHover) {
        mask |= INPUT.JUMP;
        queuedTapHover = false;
      }
      if (!sandboxMode && (pointerDownLeft || queuedTapCast)) {
        mask |= INPUT.CAST;
        queuedTapCast = false;
      }

      if (sandboxMode && (pointerDownLeft || pointerDownRight || queuedTapPaint)) {
        const radius = BRUSH_SIZES[brushIndex].radius;
        const mat = pointerDownRight ? MAT.EMPTY : sandboxMaterial;
        const fromX = lastPaintX ?? pointerGridX;
        const fromY = lastPaintY ?? pointerGridY;
        paintBrushStroke(fromX, fromY, pointerGridX, pointerGridY, mat, radius);
        if (pointerDownLeft || pointerDownRight) {
          lastPaintX = pointerGridX;
          lastPaintY = pointerGridY;
        } else {
          lastPaintX = null;
          lastPaintY = null;
        }
        queuedTapPaint = false;
      }

      const t0 = performance.now();
      sim.step(mask, pointerGridX, pointerGridY);
      const stepMs = performance.now() - t0;
      smoothedWasmMs = smoothedWasmMs * 0.88 + stepMs * 0.12;
      gridDirty = true;

      // Consume simulation events for procedural audio + bottom-left reaction HUD
      const evtCount = Math.min(32, Math.floor(sim.stats[3]));
      for (let i = 0; i < evtCount; i++) {
        const eb = i * EVENT_STRIDE;
        const code = Math.round(sim.events[eb + 0]);
        const intensity = sim.events[eb + 3];
        audio.playEvent(code, intensity);
        hud.pushReactionEvent(code, nowMs);
      }

      accumulator -= FIXED_DT;
    }

    // Immediate tap paint feedback on intermediate 120Hz/144Hz frames
    if (sandboxMode && queuedTapPaint) {
      const radius = BRUSH_SIZES[brushIndex].radius;
      const mat = pointerDownRight ? MAT.EMPTY : sandboxMaterial;
      const fromX = lastPaintX ?? pointerGridX;
      const fromY = lastPaintY ?? pointerGridY;
      paintBrushStroke(fromX, fromY, pointerGridX, pointerGridY, mat, radius);
      if (pointerDownLeft || pointerDownRight) {
        lastPaintX = pointerGridX;
        lastPaintY = pointerGridY;
      } else {
        lastPaintX = null;
        lastPaintY = null;
      }
      queuedTapPaint = false;
    }

    // Render Native WebGL2 frame with 2D dynamic lighting & bloom
    renderer.render(
      sim,
      nowMs * 0.001,
      {
        x: pointerInside ? pointerGridX : -10,
        y: pointerInside ? pointerGridY : -10,
        sandbox: sandboxMode,
        brushRadius: BRUSH_SIZES[brushIndex].radius,
        activeSpell,
      },
      gridDirty,
    );
    gridDirty = false;

    // Update HUD state
    hud.updateHp(sim.player[4], sim.player[5]);
    hud.updateCooldown(activeSpell, sim.player[13], sim.stats[7]);
    hud.updateBanner(sim.player[4], sim.player[15] > 0.5);

    if (pointerInside) {
      const hoverMat = sim.getCellMaterial(Math.floor(pointerGridX), Math.floor(pointerGridY));
      hud.updateHoverReadout(hoverMat, sandboxMode, sandboxMaterial, nowMs);
    }

    // Real FPS + real WASM timing badge (refreshed ~4x/sec for clean readability)
    fpsFrames++;
    if (nowMs - fpsWindowStart >= 500) {
      measuredFps = (fpsFrames * 1000) / (nowMs - fpsWindowStart);
      fpsFrames = 0;
      fpsWindowStart = nowMs;
    }
    if (nowMs - lastTelemetryUpdate >= 250) {
      hud.updateTelemetry(measuredFps, sim.cellCount, smoothedWasmMs);
      lastTelemetryUpdate = nowMs;
    }

    scheduleFrame();
  };

  window.addEventListener('blur', releaseAllInputs);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      releaseAllInputs();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else {
      const now = performance.now();
      lastFrameMs = now;
      accumulator = 0;
      fpsFrames = 0;
      fpsWindowStart = now;
      scheduleFrame();
    }
  });

  scheduleFrame();
}

void bootstrap();
