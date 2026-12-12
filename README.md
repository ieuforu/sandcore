# SandCore

[![CI](https://github.com/ieuforu/sandcore/actions/workflows/ci.yml/badge.svg)](https://github.com/ieuforu/sandcore/actions/workflows/ci.yml)

**Live Demo:** [https://sandcore.selena.ink](https://sandcore.selena.ink)

![SandCore Live Gameplay Demo](docs/demo.gif)

A browser-based **Zig WASM + Native WebGL2** falling-sand elemental physics pixel dungeon inspired by *Noita*, where every pixel of stone, moss, sand, wood, water, oil, lava, fire, smoke, steam, gunpowder, acid, metal, and glowing embers simulates live at 60 FPS.

## Screenshots

| Subterranean Cavern & Dynamic Lighting | Elemental Chain Reactions & Crater Destruction |
| :---: | :---: |
| ![SandCore Subterranean Cavern](docs/screenshot-cavern.png) | ![SandCore Elemental Chain Reactions](docs/screenshot-reactions.png) |

## Controls

| Input | Action |
| --- | --- |
| `A` / `D` or `←` / `→` | Move Alchemist (pixel-accurate collision + 4px auto-step-up) |
| `W` / `Space` / `↑` | Jump & smooth levitation hover (recharges on ground) |
| `Mouse` | Aim arcane wand / position sandbox brush |
| `Left-Click` (hold) | Cast active spell (or paint material in Sandbox Mode) |
| `Right-Click` | Erase pixels in Sandbox Mode |
| `1` – `4` or Scroll Wheel | Select spell (`VOLT`, `SPARK`, `BOMB`, `OIL FLASK`) |
| `B` | Toggle **Sandbox Mode** (paint any of 12 elements directly; scroll cycles brush size `S/M/L`) |
| `R` | Reset cavern with fresh seed |
| `M` | Toggle procedural Web Audio SFX |

## Spells & Emergent Elemental Interactions

- **`1: VOLT` (Lightning Arc)** — Fires a jagged branching cyan bolt from the wand crystal. Striking **Water** or **Metal** conducts high-voltage `charge` rapidly across connected pools and pipes, shocking submerged **Pixel Slimes** and **Mechanical Spiders** and igniting adjacent **Oil** or **Gunpowder**.
- **`2: SPARK` (Firebolt)** — Launches a blazing firebolt that ignites **Wood** (burning & collapsing bridges into falling **Embers** + billowing **Smoke**), **Oil** (explosive flame spread), and **Gunpowder**.
- **`3: BOMB` (Bouncing Blast)** — Throws a heavy iron bomb with a sputtering fuse that bounces into crevices and detonates in a jagged crater, shattering **Stone**, launching glowing rubble **Debris**, and triggering **Powder Barrel** & **Gunpowder** chain reactions to breach the lower treasure vault.
- **`4: OIL FLASK`** — Shatters into a slick of glossy dark **Oil** that floats cleanly on top of **Water** so you can set the water's surface ablaze.
- **Additional Interactions**:
  - `LAVA + WATER -> STONE + STEAM`
  - `WATER + FIRE -> STEAM`
  - `OIL` floats above `WATER` (buoyancy swap); `SAND` and `GUNPOWDER` sink through liquids.
  - `ACID` corrodes `STONE`, `MOSS_STONE`, `WOOD`, `METAL`, and `SAND` into toxic fizz and melts dungeon foes.

## Architecture

### 1. Freestanding Zig 0.17.1 WASM Kernel (`wasm/sim.zig`)
- **Grid**: `480 × 272` (`130,560` cells) partitioned into `30 × 17` dirty-rect sleeping chunks (`16 × 16`) with alternating horizontal scan order per tick and a single-pass cell update clock to prevent directional bias and double-stepping.
- **Zero-Copy Shared Buffers**: Exposes linear memory pointers directly for WebGL2 `texSubImage2D` (`materials`, `color_var`, `temp`, `charge`, `life`, `bg_wall`) plus flat `Float32Array` state buffers (`player`, `entities`, `projectiles`, `bolts`, `lights`, `events`, `stats`).
- **Deterministic Physics & Entities**: Simulates 16 materials, pixel-accurate player/enemy movement, bouncing projectiles, branching lightning bolt geometry, dynamic point-light gathering, and audio/HUD reaction events completely inside WASM (`~55 KB` freestanding binary, sub-millisecond step time).

### 2. Custom Native WebGL2 Pipeline (`src/renderer.ts`)
- **Pass 1 (`480 × 272` MRT)**: Uploads WASM buffers zero-copy as `R8` (`NEAREST`) textures and shades procedural dungeon bricks, moss tufts, translucent rippling water with electric crackle, glossy oil, pulsing molten lava, roaring flames, billowing smoke, and recessed cavern pillars/stalactites into `sceneTex` + `emitTex`.
- **Pass 2 (`480 × 272` MRT)**: Pixel-grid sprite & branching lightning batcher rendering the Alchemist, Pixel Slime, Mechanical Spiders, Powder Barrels, Arcane Relic, projectiles, and jagged cyan lightning bolts at native simulation resolution.
- **Pass 3 (`240 × 136` & `120 × 68`)**: Real-time **2D raymarched shadow-occluded dynamic lighting** driven by WASM lights + two-tier separable Gaussian emissive bloom.
- **Pass 4 (Viewport Composite)**: Crisp `NEAREST` upscaling combined with dynamic lighting, warm/cyan additive bloom, subtle cavern vignette, micro screen shake, and filmic tone mapping.

### 3. Procedural Web Audio (`src/audio.ts`)
- Zero audio assets — synthesizes lightning zaps, water/oil splashes, fire roars, seismic bomb blasts with falling rubble, steam hiss, and relic chimes via Web Audio API.

## Development & Build Commands

Requires **Zig 0.17.1+**, **Node 22+**, and **pnpm**.

```bash
# Install JS dev dependencies (Vite + TypeScript)
pnpm install

# Run Zig cellular physics unit tests (11 tests)
zig test wasm/sim.zig

# Compile freestanding Zig WASM kernel -> public/sim.wasm
pnpm build:wasm

# TypeScript strict typecheck
pnpm typecheck

# Start local dev server (rebuilds WASM automatically)
pnpm dev --port 5182

# Full production build (WASM + typecheck + Vite bundle)
pnpm build
```
