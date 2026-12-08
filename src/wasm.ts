export const GRID_W = 480;
export const GRID_H = 272;
export const CELL_COUNT = GRID_W * GRID_H;

export const MAX_ENTITIES = 24;
export const ENT_STRIDE = 12;
export const MAX_PROJ = 48;
export const PROJ_STRIDE = 8;
export const MAX_BOLTS = 128;
export const BOLT_STRIDE = 6;
export const MAX_LIGHTS = 24;
export const LIGHT_STRIDE = 6;
export const MAX_EVENTS = 32;
export const EVENT_STRIDE = 4;

export const MAT = {
  EMPTY: 0,
  STONE: 1,
  MOSS_STONE: 2,
  SAND: 3,
  WOOD: 4,
  WATER: 5,
  OIL: 6,
  LAVA: 7,
  FIRE: 8,
  SMOKE: 9,
  STEAM: 10,
  GUNPOWDER: 11,
  ACID: 12,
  METAL: 13,
  EMBER: 14,
  BEDROCK: 15,
} as const;

export const MAT_NAMES: Record<number, string> = {
  [MAT.EMPTY]: 'AIR',
  [MAT.STONE]: 'STONE',
  [MAT.MOSS_STONE]: 'MOSS STONE',
  [MAT.SAND]: 'SAND',
  [MAT.WOOD]: 'WOOD',
  [MAT.WATER]: 'WATER',
  [MAT.OIL]: 'OIL',
  [MAT.LAVA]: 'LAVA',
  [MAT.FIRE]: 'FIRE',
  [MAT.SMOKE]: 'SMOKE',
  [MAT.STEAM]: 'STEAM',
  [MAT.GUNPOWDER]: 'GUNPOWDER',
  [MAT.ACID]: 'ACID',
  [MAT.METAL]: 'METAL',
  [MAT.EMBER]: 'EMBER',
  [MAT.BEDROCK]: 'BEDROCK',
};

export interface SandboxMaterialDef {
  id: number;
  label: string;
  swatch: string;
}

export const SANDBOX_MATERIALS: readonly SandboxMaterialDef[] = [
  { id: MAT.SAND, label: 'SAND', swatch: '#b09a78' },
  { id: MAT.WATER, label: 'WATER', swatch: '#2da5c8' },
  { id: MAT.OIL, label: 'OIL', swatch: '#2c2019' },
  { id: MAT.LAVA, label: 'LAVA', swatch: '#ff7b14' },
  { id: MAT.FIRE, label: 'FIRE', swatch: '#ffba2a' },
  { id: MAT.WOOD, label: 'WOOD', swatch: '#8b5730' },
  { id: MAT.STONE, label: 'STONE', swatch: '#686e7d' },
  { id: MAT.MOSS_STONE, label: 'MOSS', swatch: '#599c34' },
  { id: MAT.GUNPOWDER, label: 'POWDER', swatch: '#3e3a45' },
  { id: MAT.ACID, label: 'ACID', swatch: '#6eff3b' },
  { id: MAT.METAL, label: 'METAL', swatch: '#5f6b7d' },
  { id: MAT.EMPTY, label: 'ERASE', swatch: '#0e131e' },
];

export const ENT = {
  NONE: 0,
  SLIME: 1,
  SPIDER: 2,
  BARREL: 3,
  RELIC: 4,
} as const;

export const PROJ = {
  NONE: 0,
  SPARK: 1,
  BOMB: 2,
  OIL_FLASK: 3,
  DEBRIS: 4,
} as const;

export const EVT = {
  VOLT_CAST: 1,
  WATER_ELECTRIFIED: 2,
  OIL_IGNITED: 3,
  WOOD_IGNITED: 4,
  GUNPOWDER_DETONATED: 5,
  LAVA_WATER_STEAM: 6,
  ACID_CORRODE: 7,
  SPARK_CAST: 8,
  BOMB_CAST: 9,
  BOMB_EXPLODE: 10,
  OIL_SPLASH: 11,
  ENEMY_ZAP: 12,
  ENEMY_DIE: 13,
  WATER_SPLASH: 14,
  PLAYER_HURT: 15,
  RELIC_FOUND: 16,
} as const;

export const INPUT = {
  LEFT: 1 << 0,
  RIGHT: 1 << 1,
  JUMP: 1 << 2,
  CAST: 1 << 3,
} as const;

interface SimWasmExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  getGridWidth(): number;
  getGridHeight(): number;
  getMaterialsPtr(): number;
  getColorVarPtr(): number;
  getTempPtr(): number;
  getChargePtr(): number;
  getLifePtr(): number;
  getBgWallPtr(): number;
  getPlayerStatePtr(): number;
  getEntitiesPtr(): number;
  getProjectilesPtr(): number;
  getBoltsPtr(): number;
  getLightsPtr(): number;
  getEventsPtr(): number;
  getStatsPtr(): number;
  getCellMaterial(x: number, y: number): number;
  initCavern(seed: number): void;
  setActiveSpell(spell: number): void;
  paintMaterial(cx: number, cy: number, mat: number, radius: number): void;
  step(inputMask: number, aimX: number, aimY: number): void;
}

export interface SandSim {
  readonly width: number;
  readonly height: number;
  readonly cellCount: number;
  readonly materials: Uint8Array;
  readonly colorVar: Uint8Array;
  readonly temp: Uint8Array;
  readonly charge: Uint8Array;
  readonly life: Uint8Array;
  readonly bgWall: Uint8Array;
  readonly player: Float32Array;
  readonly entities: Float32Array;
  readonly projectiles: Float32Array;
  readonly bolts: Float32Array;
  readonly lights: Float32Array;
  readonly events: Float32Array;
  readonly stats: Float32Array;
  initCavern(seed: number): void;
  setActiveSpell(spell: number): void;
  paintMaterial(cx: number, cy: number, mat: number, radius: number): void;
  getCellMaterial(x: number, y: number): number;
  step(inputMask: number, aimX: number, aimY: number): void;
}

export async function loadSandSim(wasmUrl = './sim.wasm'): Promise<SandSim> {
  let instance: WebAssembly.Instance;
  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch WASM kernel (${response.status})`);
  }

  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      const streamed = await WebAssembly.instantiateStreaming(response.clone());
      instance = streamed.instance;
    } catch {
      const bytes = await response.arrayBuffer();
      const loaded = await WebAssembly.instantiate(bytes);
      instance = loaded.instance;
    }
  } else {
    const bytes = await response.arrayBuffer();
    const loaded = await WebAssembly.instantiate(bytes);
    instance = loaded.instance;
  }

  const e = instance.exports as SimWasmExports;
  const buf = e.memory.buffer;
  const width = e.getGridWidth();
  const height = e.getGridHeight();
  const cellCount = width * height;

  return {
    width,
    height,
    cellCount,
    materials: new Uint8Array(buf, e.getMaterialsPtr(), cellCount),
    colorVar: new Uint8Array(buf, e.getColorVarPtr(), cellCount),
    temp: new Uint8Array(buf, e.getTempPtr(), cellCount),
    charge: new Uint8Array(buf, e.getChargePtr(), cellCount),
    life: new Uint8Array(buf, e.getLifePtr(), cellCount),
    bgWall: new Uint8Array(buf, e.getBgWallPtr(), cellCount),
    player: new Float32Array(buf, e.getPlayerStatePtr(), 16),
    entities: new Float32Array(buf, e.getEntitiesPtr(), MAX_ENTITIES * ENT_STRIDE),
    projectiles: new Float32Array(buf, e.getProjectilesPtr(), MAX_PROJ * PROJ_STRIDE),
    bolts: new Float32Array(buf, e.getBoltsPtr(), MAX_BOLTS * BOLT_STRIDE),
    lights: new Float32Array(buf, e.getLightsPtr(), MAX_LIGHTS * LIGHT_STRIDE),
    events: new Float32Array(buf, e.getEventsPtr(), MAX_EVENTS * EVENT_STRIDE),
    stats: new Float32Array(buf, e.getStatsPtr(), 8),
    initCavern: (seed: number) => e.initCavern(seed >>> 0),
    setActiveSpell: (spell: number) => e.setActiveSpell(spell & 0xff),
    paintMaterial: (cx: number, cy: number, mat: number, radius: number) =>
      e.paintMaterial(cx | 0, cy | 0, mat & 0xff, radius | 0),
    getCellMaterial: (x: number, y: number) => e.getCellMaterial(x | 0, y | 0),
    step: (inputMask: number, aimX: number, aimY: number) => e.step(inputMask >>> 0, aimX, aimY),
  };
}
