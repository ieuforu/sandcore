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

  // Input & pointer state
  const keys = new Set<string>();
  let pointerDownLeft = false;
  let pointerDownRight = false;
  let pointerGridX = 175;
  let pointerGridY = 196;
  let pointerInside = false;

  const hud = new HudController({
    onSelectSpell(spell) {
      audio.unlock();
      activeSpell = Math.max(0, Math.min(3, spell));
      sandboxMode = false;
      sim.setActiveSpell(activeSpell);
      hud.setActiveSpell(activeSpell);
      hud.setSandboxActive(false);
    },
    onToggleSandbox() {
      audio.unlock();
      sandboxMode = !sandboxMode;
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
      cavernSeed = (cavernSeed + 7919) >>> 0;
      sim.initCavern(cavernSeed);
      sim.setActiveSpell(activeSpell);
      renderer.uploadStaticBackground(sim);
      hud.clearReaction(performance.now());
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

  window.addEventListener('resize', () => renderer.resize());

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
    updatePointerCoords(e);
    canvas.setPointerCapture(e.pointerId);
    if (e.button === 2) {
      pointerDownRight = true;
    } else {
      pointerDownLeft = true;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    updatePointerCoords(e);
  });

  canvas.addEventListener('pointerup', (e) => {
    if (e.button === 2) pointerDownRight = false;
    else pointerDownLeft = false;
  });

  canvas.addEventListener('pointercancel', () => {
    pointerDownLeft = false;
    pointerDownRight = false;
  });

  canvas.addEventListener('pointerleave', () => {
    pointerInside = false;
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
      sim.setActiveSpell(0);
      hud.setActiveSpell(0);
      hud.setSandboxActive(false);
    } else if (code === 'Digit2') {
      activeSpell = 1;
      sandboxMode = false;
      sim.setActiveSpell(1);
      hud.setActiveSpell(1);
      hud.setSandboxActive(false);
    } else if (code === 'Digit3') {
      activeSpell = 2;
      sandboxMode = false;
      sim.setActiveSpell(2);
      hud.setActiveSpell(2);
      hud.setSandboxActive(false);
    } else if (code === 'Digit4') {
      activeSpell = 3;
      sandboxMode = false;
      sim.setActiveSpell(3);
      hud.setActiveSpell(3);
      hud.setSandboxActive(false);
    } else if (code === 'KeyB') {
      sandboxMode = !sandboxMode;
      hud.setSandboxActive(sandboxMode);
    } else if (code === 'KeyR') {
      cavernSeed = (cavernSeed + 7919) >>> 0;
      sim.initCavern(cavernSeed);
      sim.setActiveSpell(activeSpell);
      renderer.uploadStaticBackground(sim);
      hud.clearReaction(performance.now());
    } else if (code === 'KeyM') {
      const muted = audio.toggleMute();
      hud.setMuted(muted);
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    pointerDownLeft = false;
    pointerDownRight = false;
  });

  // Main Fixed-Timestep 60Hz Loop + Real Measured Telemetry
  const FIXED_DT = 1000 / 60;
  let lastFrameMs = performance.now();
  let accumulator = 0;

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
      player: {
        x: Number(sim.player[0].toFixed(1)),
        y: Number(sim.player[1].toFixed(1)),
        hp: Math.round(sim.player[4]),
        grounded: sim.player[11] > 0.5,
        relicFound: sim.player[15] > 0.5,
      },
    }),
  };

  const frame = (nowMs: number): void => {
    const rawDelta = nowMs - lastFrameMs;
    lastFrameMs = nowMs;
    accumulator += Math.min(rawDelta, 50);

    // Build player input bitmask
    let mask = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mask |= INPUT.LEFT;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mask |= INPUT.RIGHT;
    if (keys.has('KeyW') || keys.has('Space') || keys.has('ArrowUp')) mask |= INPUT.JUMP;
    if (!sandboxMode && pointerDownLeft) mask |= INPUT.CAST;

    // Step simulation at deterministic 60Hz
    while (accumulator >= FIXED_DT) {
      if (sandboxMode && (pointerDownLeft || pointerDownRight)) {
        const radius = BRUSH_SIZES[brushIndex].radius;
        const mat = pointerDownRight ? MAT.EMPTY : sandboxMaterial;
        sim.paintMaterial(Math.round(pointerGridX), Math.round(pointerGridY), mat, radius);
      }

      const t0 = performance.now();
      sim.step(mask, pointerGridX, pointerGridY);
      const stepMs = performance.now() - t0;
      smoothedWasmMs = smoothedWasmMs * 0.88 + stepMs * 0.12;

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

    // Render Native WebGL2 frame with 2D dynamic lighting & bloom
    renderer.render(sim, nowMs * 0.001, {
      x: pointerInside ? pointerGridX : -10,
      y: pointerInside ? pointerGridY : -10,
      sandbox: sandboxMode,
      brushRadius: BRUSH_SIZES[brushIndex].radius,
      activeSpell,
    });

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

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

void bootstrap();
