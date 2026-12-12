// SandCore — Freestanding Zig 0.17.1 WASM Falling-Sand Physics & Dungeon Kernel
// Grid: 480 x 272 = 130,560 cells (30 x 17 chunks of 16x16 with dirty-rect sleeping)

pub const GRID_W: usize = 480;
pub const GRID_H: usize = 272;
pub const CELL_COUNT: usize = GRID_W * GRID_H;
pub const CHUNK_SIZE: usize = 16;
pub const CHUNKS_X: usize = GRID_W / CHUNK_SIZE; // 30
pub const CHUNKS_Y: usize = GRID_H / CHUNK_SIZE; // 17
pub const CHUNK_COUNT: usize = CHUNKS_X * CHUNKS_Y; // 510

pub const MAX_ENTITIES: usize = 24;
pub const ENT_STRIDE: usize = 12;
pub const MAX_PROJ: usize = 48;
pub const PROJ_STRIDE: usize = 8;
pub const MAX_BOLTS: usize = 128;
pub const BOLT_STRIDE: usize = 6;
pub const MAX_LIGHTS: usize = 24;
pub const LIGHT_STRIDE: usize = 6;
pub const MAX_EVENTS: usize = 32;
pub const EVENT_STRIDE: usize = 4;

// Material IDs
pub const MAT_EMPTY: u8 = 0;
pub const MAT_STONE: u8 = 1;
pub const MAT_MOSS_STONE: u8 = 2;
pub const MAT_SAND: u8 = 3;
pub const MAT_WOOD: u8 = 4;
pub const MAT_WATER: u8 = 5;
pub const MAT_OIL: u8 = 6;
pub const MAT_LAVA: u8 = 7;
pub const MAT_FIRE: u8 = 8;
pub const MAT_SMOKE: u8 = 9;
pub const MAT_STEAM: u8 = 10;
pub const MAT_GUNPOWDER: u8 = 11;
pub const MAT_ACID: u8 = 12;
pub const MAT_METAL: u8 = 13;
pub const MAT_EMBER: u8 = 14;
pub const MAT_BEDROCK: u8 = 15;

// Background wall IDs
pub const BG_VOID: u8 = 0;
pub const BG_ROCK: u8 = 1;
pub const BG_BRICK: u8 = 2;
pub const BG_PILLAR: u8 = 3;
pub const BG_STALACTITE: u8 = 4;

// Entity types
pub const ENT_NONE: f32 = 0.0;
pub const ENT_SLIME: f32 = 1.0;
pub const ENT_SPIDER: f32 = 2.0;
pub const ENT_BARREL: f32 = 3.0;
pub const ENT_RELIC: f32 = 4.0;

// Projectile types
pub const PROJ_NONE: f32 = 0.0;
pub const PROJ_SPARK: f32 = 1.0;
pub const PROJ_BOMB: f32 = 2.0;
pub const PROJ_OIL_FLASK: f32 = 3.0;
pub const PROJ_DEBRIS: f32 = 4.0;

// Spell IDs
pub const SPELL_VOLT: u8 = 0;
pub const SPELL_SPARK: u8 = 1;
pub const SPELL_BOMB: u8 = 2;
pub const SPELL_OIL: u8 = 3;

// Event codes (audio + HUD reactions)
pub const EVT_VOLT_CAST: f32 = 1.0;
pub const EVT_WATER_ELECTRIFIED: f32 = 2.0;
pub const EVT_OIL_IGNITED: f32 = 3.0;
pub const EVT_WOOD_IGNITED: f32 = 4.0;
pub const EVT_GUNPOWDER_DETONATED: f32 = 5.0;
pub const EVT_LAVA_WATER_STEAM: f32 = 6.0;
pub const EVT_ACID_CORRODE: f32 = 7.0;
pub const EVT_SPARK_CAST: f32 = 8.0;
pub const EVT_BOMB_CAST: f32 = 9.0;
pub const EVT_BOMB_EXPLODE: f32 = 10.0;
pub const EVT_OIL_SPLASH: f32 = 11.0;
pub const EVT_ENEMY_ZAP: f32 = 12.0;
pub const EVT_ENEMY_DIE: f32 = 13.0;
pub const EVT_WATER_SPLASH: f32 = 14.0;
pub const EVT_PLAYER_HURT: f32 = 15.0;
pub const EVT_RELIC_FOUND: f32 = 16.0;

// Player input bitmask
const IN_LEFT: u32 = 1 << 0;
const IN_RIGHT: u32 = 1 << 1;
const IN_JUMP: u32 = 1 << 2;
const IN_CAST: u32 = 1 << 3;

// Zero-copy shared cell buffers
var materials: [CELL_COUNT]u8 = @splat(0);
var color_var: [CELL_COUNT]u8 = @splat(0);
var temp: [CELL_COUNT]u8 = @splat(0);
var charge: [CELL_COUNT]u8 = @splat(0);
var life: [CELL_COUNT]u8 = @splat(0);
var bg_wall: [CELL_COUNT]u8 = @splat(0);

// Internal per-cell update clock & chunk dirty sleeping
var cell_clock: [CELL_COUNT]u8 = @splat(0);
var chunk_active: [CHUNK_COUNT]u8 = @splat(0);
var chunk_next: [CHUNK_COUNT]u8 = @splat(0);

// BFS scratch queue for rapid electrical conduction burst
const BFS_CAP: usize = 16384;
var bfs_queue: [BFS_CAP]u32 = @splat(0);
var bfs_seen_stamp: [CELL_COUNT]u16 = @splat(0);
var bfs_stamp_id: u16 = 1;

// Player state [16]:
// 0:x, 1:y, 2:vx, 3:vy, 4:hp, 5:max_hp, 6:invuln, 7:facing,
// 8:aim_x, 9:aim_y, 10:hover_fuel, 11:grounded, 12:active_spell,
// 13:cast_cd, 14:anim_phase, 15:relic_found
var player_state: [16]f32 = @splat(0.0);

// Entities [MAX_ENTITIES * 12]:
// 0:type, 1:x, 2:y, 3:vx, 4:vy, 5:hp, 6:max_hp, 7:state, 8:timer, 9:hurt_flash, 10:facing, 11:aux
var entities: [MAX_ENTITIES * ENT_STRIDE]f32 = @splat(0.0);

// Projectiles [MAX_PROJ * 8]:
// 0:type, 1:x, 2:y, 3:vx, 4:vy, 5:life, 6:aux, 7:active
var projectiles: [MAX_PROJ * PROJ_STRIDE]f32 = @splat(0.0);

// Lightning bolts [MAX_BOLTS * 6]:
// 0:x0, 1:y0, 2:x1, 3:y1, 4:intensity, 5:thickness
var bolts: [MAX_BOLTS * BOLT_STRIDE]f32 = @splat(0.0);

// Dynamic lights [MAX_LIGHTS * 6]:
// 0:x, 1:y, 2:r, 3:g, 4:b, 5:radius
var lights: [MAX_LIGHTS * LIGHT_STRIDE]f32 = @splat(0.0);

// Events [MAX_EVENTS * 4]:
// 0:code, 1:x, 2:y, 3:intensity
var events: [MAX_EVENTS * EVENT_STRIDE]f32 = @splat(0.0);

// Stats [8]:
// 0:tick, 1:active_chunks, 2:camera_shake, 3:event_count,
// 4:bolt_count, 5:light_count, 6:enemies_alive, 7:max_cd
var sim_stats: [8]f32 = @splat(0.0);

var tick_count: u32 = 0;
var step_clock: u8 = 1;
var rng_state: u32 = 0x5A17C0DE;
var event_count: usize = 0;
var bolt_count: usize = 0;
var light_count: usize = 0;
var camera_shake: f32 = 0.0;
var flash_light_x: f32 = 0.0;
var flash_light_y: f32 = 0.0;
var flash_light_intensity: f32 = 0.0;
var flash_light_r: f32 = 1.0;
var flash_light_g: f32 = 0.65;
var flash_light_b: f32 = 0.25;

// Track per-reaction cooldown so event ring doesn't spam identical codes every cell
var evt_cooldown: [20]u8 = @splat(0);

// ============================================================================
// Exported Buffer Pointers & Dimensions
// ============================================================================

export fn getGridWidth() u32 {
    return GRID_W;
}

export fn getGridHeight() u32 {
    return GRID_H;
}

export fn getMaterialsPtr() [*]u8 {
    return &materials;
}

export fn getColorVarPtr() [*]u8 {
    return &color_var;
}

export fn getTempPtr() [*]u8 {
    return &temp;
}

export fn getChargePtr() [*]u8 {
    return &charge;
}

export fn getLifePtr() [*]u8 {
    return &life;
}

export fn getBgWallPtr() [*]u8 {
    return &bg_wall;
}

export fn getPlayerStatePtr() [*]f32 {
    return &player_state;
}

export fn getEntitiesPtr() [*]f32 {
    return &entities;
}

export fn getProjectilesPtr() [*]f32 {
    return &projectiles;
}

export fn getBoltsPtr() [*]f32 {
    return &bolts;
}

export fn getLightsPtr() [*]f32 {
    return &lights;
}

export fn getEventsPtr() [*]f32 {
    return &events;
}

export fn getStatsPtr() [*]f32 {
    return &sim_stats;
}

export fn getCellMaterial(x: i32, y: i32) u8 {
    if (x < 0 or y < 0 or x >= @as(i32, GRID_W) or y >= @as(i32, GRID_H)) return MAT_EMPTY;
    return materials[@as(usize, @intCast(y)) * GRID_W + @as(usize, @intCast(x))];
}

// ============================================================================
// PRNG & Helpers
// ============================================================================

inline fn nextRand() u32 {
    var x = rng_state;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    rng_state = x;
    return x;
}

inline fn randByte() u8 {
    return @truncate(nextRand());
}

inline fn randRange(max_exclusive: u32) u32 {
    if (max_exclusive <= 1) return 0;
    return nextRand() % max_exclusive;
}

inline fn randFloat() f32 {
    return @as(f32, @floatFromInt(nextRand() & 0xFFFF)) / 65535.0;
}

inline fn idx(x: usize, y: usize) usize {
    return y * GRID_W + x;
}

inline fn inBounds(x: i32, y: i32) bool {
    return x >= 0 and y >= 0 and x < @as(i32, GRID_W) and y < @as(i32, GRID_H);
}

inline fn isSolidForActor(m: u8) bool {
    return m == MAT_STONE or m == MAT_MOSS_STONE or m == MAT_WOOD or m == MAT_METAL or m == MAT_BEDROCK or m == MAT_SAND or m == MAT_GUNPOWDER;
}

inline fn isHardSolid(m: u8) bool {
    return m == MAT_STONE or m == MAT_MOSS_STONE or m == MAT_WOOD or m == MAT_METAL or m == MAT_BEDROCK;
}

inline fn isLiquid(m: u8) bool {
    return m == MAT_WATER or m == MAT_OIL or m == MAT_LAVA or m == MAT_ACID;
}

inline fn isGas(m: u8) bool {
    return m == MAT_FIRE or m == MAT_SMOKE or m == MAT_STEAM;
}

inline fn isPassableForSand(m: u8) bool {
    return m == MAT_EMPTY or m == MAT_WATER or m == MAT_OIL or m == MAT_ACID or m == MAT_FIRE or m == MAT_SMOKE or m == MAT_STEAM;
}

inline fn isPassableForLiquid(m: u8) bool {
    return m == MAT_EMPTY or m == MAT_FIRE or m == MAT_SMOKE or m == MAT_STEAM;
}

inline fn isConductive(m: u8) bool {
    return m == MAT_WATER or m == MAT_METAL;
}

inline fn wakeChunk(cx: usize, cy: usize) void {
    chunk_next[cy * CHUNKS_X + cx] = 1;
}

inline fn wakeCell(x: usize, y: usize) void {
    const cx = x / CHUNK_SIZE;
    const cy = y / CHUNK_SIZE;
    chunk_next[cy * CHUNKS_X + cx] = 1;
    const lx = x % CHUNK_SIZE;
    const ly = y % CHUNK_SIZE;
    if (lx == 0 and cx > 0) chunk_next[cy * CHUNKS_X + (cx - 1)] = 1;
    if (lx == CHUNK_SIZE - 1 and cx + 1 < CHUNKS_X) chunk_next[cy * CHUNKS_X + (cx + 1)] = 1;
    if (ly == 0 and cy > 0) chunk_next[(cy - 1) * CHUNKS_X + cx] = 1;
    if (ly == CHUNK_SIZE - 1 and cy + 1 < CHUNKS_Y) chunk_next[(cy + 1) * CHUNKS_X + cx] = 1;
}

fn wakeAllChunks() void {
    for (0..CHUNK_COUNT) |i| {
        chunk_active[i] = 1;
        chunk_next[i] = 1;
    }
}

fn setCell(x: usize, y: usize, mat: u8, t: u8, lf: u8) void {
    const i = idx(x, y);
    materials[i] = mat;
    color_var[i] = randByte();
    temp[i] = t;
    charge[i] = 0;
    life[i] = lf;
    cell_clock[i] = step_clock;
    wakeCell(x, y);
}

fn setCellInitial(x: usize, y: usize, mat: u8) void {
    if (x >= GRID_W or y >= GRID_H) return;
    const i = idx(x, y);
    materials[i] = mat;
    color_var[i] = randByte();
    temp[i] = switch (mat) {
        MAT_LAVA => 255,
        MAT_FIRE => 235,
        MAT_EMBER => 220,
        else => 0,
    };
    charge[i] = 0;
    life[i] = switch (mat) {
        MAT_WOOD => 180 +| (randByte() & 63),
        MAT_FIRE => 24 +| (randByte() & 31),
        MAT_SMOKE => 120 +| (randByte() & 95),
        MAT_STEAM => 90 +| (randByte() & 63),
        MAT_EMBER => 90 +| (randByte() & 80),
        MAT_OIL => 110 +| (randByte() & 45),
        MAT_ACID => 140 +| (randByte() & 60),
        else => 0,
    };
    cell_clock[i] = 0;
    wakeCell(x, y);
}

inline fn swapCells(x1: usize, y1: usize, x2: usize, y2: usize) void {
    const idx1 = idx(x1, y1);
    const idx2 = idx(x2, y2);

    const tm = materials[idx1];
    materials[idx1] = materials[idx2];
    materials[idx2] = tm;

    const tc = color_var[idx1];
    color_var[idx1] = color_var[idx2];
    color_var[idx2] = tc;

    const tt = temp[idx1];
    temp[idx1] = temp[idx2];
    temp[idx2] = tt;

    const tq = charge[idx1];
    charge[idx1] = charge[idx2];
    charge[idx2] = tq;

    const tl = life[idx1];
    life[idx1] = life[idx2];
    life[idx2] = tl;

    cell_clock[idx1] = step_clock;
    cell_clock[idx2] = step_clock;
    wakeCell(x1, y1);
    wakeCell(x2, y2);
}

fn pushEvent(code: f32, x: f32, y: f32, intensity: f32) void {
    const ci: usize = @intFromFloat(code);
    if (ci < evt_cooldown.len) {
        if (evt_cooldown[ci] > 0) return;
        evt_cooldown[ci] = switch (ci) {
            2, 3, 4, 6, 7 => 14,
            12, 14 => 6,
            else => 2,
        };
    }
    if (event_count >= MAX_EVENTS) return;
    const base = event_count * EVENT_STRIDE;
    events[base + 0] = code;
    events[base + 1] = x;
    events[base + 2] = y;
    events[base + 3] = intensity;
    event_count += 1;
}

fn addBolt(x0: f32, y0: f32, x1: f32, y1: f32, intensity: f32, thickness: f32) void {
    if (bolt_count >= MAX_BOLTS) return;
    const base = bolt_count * BOLT_STRIDE;
    bolts[base + 0] = x0;
    bolts[base + 1] = y0;
    bolts[base + 2] = x1;
    bolts[base + 3] = y1;
    bolts[base + 4] = intensity;
    bolts[base + 5] = thickness;
    bolt_count += 1;
}

fn addJaggedBolt(x0: f32, y0: f32, x1: f32, y1: f32, segments: usize, jitter: f32, intensity: f32, thickness: f32, allow_branch: bool) void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = @sqrt(dx * dx + dy * dy);
    if (dist < 1.0) return;
    const nx = -dy / dist;
    const ny = dx / dist;

    var px = x0;
    var py = y0;
    const segs = @max(@as(usize, 2), segments);
    for (1..segs + 1) |s| {
        const t = @as(f32, @floatFromInt(s)) / @as(f32, @floatFromInt(segs));
        var tx = x0 + dx * t;
        var ty = y0 + dy * t;
        if (s < segs) {
            const env = 1.0 - @abs(t * 2.0 - 1.0) * 0.45;
            const off = (randFloat() * 2.0 - 1.0) * jitter * env;
            tx += nx * off;
            ty += ny * off;
        }
        addBolt(px, py, tx, ty, intensity, thickness);

        if (allow_branch and s >= 2 and s < segs and (nextRand() & 3) == 0) {
            const ang_off = (randFloat() - 0.5) * 1.4;
            const bdist = dist * (0.22 + randFloat() * 0.24);
            const base_ang = @as(f32, @floatFromInt(@as(i32, 0))) + atan2Approx(dy, dx) + ang_off;
            const bx = tx + @cos(base_ang) * bdist;
            const by = ty + @sin(base_ang) * bdist;
            addJaggedBolt(tx, ty, bx, by, 3, jitter * 0.55, intensity * 0.78, thickness * 0.7, false);
        }
        px = tx;
        py = ty;
    }
}

fn atan2Approx(y: f32, x: f32) f32 {
    const pi: f32 = 3.14159265;
    if (x == 0.0) {
        if (y > 0.0) return pi * 0.5;
        if (y < 0.0) return -pi * 0.5;
        return 0.0;
    }
    const z = y / x;
    const az = @abs(z);
    var a: f32 = 0.0;
    if (az <= 1.0) {
        a = z / (1.0 + 0.28 * z * z);
        if (x < 0.0) {
            a = if (y < 0.0) a - pi else a + pi;
        }
    } else {
        a = (if (z > 0.0) pi * 0.5 else -pi * 0.5) - z / (z * z + 0.28);
    }
    return a;
}

fn addLight(x: f32, y: f32, r: f32, g: f32, b: f32, radius: f32) void {
    if (light_count >= MAX_LIGHTS) return;
    const base = light_count * LIGHT_STRIDE;
    lights[base + 0] = x;
    lights[base + 1] = y;
    lights[base + 2] = r;
    lights[base + 3] = g;
    lights[base + 4] = b;
    lights[base + 5] = radius;
    light_count += 1;
}

fn triggerFlashLight(x: f32, y: f32, r: f32, g: f32, b: f32, intensity: f32) void {
    if (intensity >= flash_light_intensity) {
        flash_light_x = x;
        flash_light_y = y;
        flash_light_r = r;
        flash_light_g = g;
        flash_light_b = b;
        flash_light_intensity = intensity;
    }
}

// ============================================================================
// Cavern Generator (Crafted Multi-Zone Subterranean Layout)
// ============================================================================

fn hash2(x: i32, y: i32, seed: u32) u32 {
    var h: u32 = @bitCast(x *% 374761393 +% y *% 668265263);
    h ^= seed *% 1442695041;
    h = (h ^ (h >> 13)) *% 1274126177;
    return h ^ (h >> 16);
}

fn fillRectMat(x0: usize, y0: usize, x1: usize, y1: usize, mat: u8) void {
    const sx = @min(x0, GRID_W);
    const ex = @min(x1, GRID_W);
    const sy = @min(y0, GRID_H);
    const ey = @min(y1, GRID_H);
    for (sy..ey) |y| {
        for (sx..ex) |x| {
            setCellInitial(x, y, mat);
        }
    }
}

fn fillRectBg(x0: usize, y0: usize, x1: usize, y1: usize, bg: u8) void {
    const sx = @min(x0, GRID_W);
    const ex = @min(x1, GRID_W);
    const sy = @min(y0, GRID_H);
    const ey = @min(y1, GRID_H);
    for (sy..ey) |y| {
        for (sx..ex) |x| {
            bg_wall[idx(x, y)] = bg;
        }
    }
}

fn spawnEntity(etype: f32, x: f32, y: f32, hp: f32, facing: f32) void {
    for (0..MAX_ENTITIES) |slot| {
        const base = slot * ENT_STRIDE;
        if (entities[base + 0] == ENT_NONE) {
            entities[base + 0] = etype;
            entities[base + 1] = x;
            entities[base + 2] = y;
            entities[base + 3] = 0.0;
            entities[base + 4] = 0.0;
            entities[base + 5] = hp;
            entities[base + 6] = hp;
            entities[base + 7] = 0.0;
            entities[base + 8] = randFloat() * 4.0;
            entities[base + 9] = 0.0;
            entities[base + 10] = facing;
            entities[base + 11] = 0.0;
            return;
        }
    }
}

fn spawnProjectile(ptype: f32, x: f32, y: f32, vx: f32, vy: f32, max_life: f32, aux: f32) void {
    for (0..MAX_PROJ) |slot| {
        const base = slot * PROJ_STRIDE;
        if (projectiles[base + 7] == 0.0) {
            projectiles[base + 0] = ptype;
            projectiles[base + 1] = x;
            projectiles[base + 2] = y;
            projectiles[base + 3] = vx;
            projectiles[base + 4] = vy;
            projectiles[base + 5] = max_life;
            projectiles[base + 6] = aux;
            projectiles[base + 7] = 1.0;
            return;
        }
    }
}

export fn initCavern(seed: u32) void {
    rng_state = if (seed == 0) 0x5A17C0DE else seed ^ 0xA531BEEF;
    tick_count = 0;
    step_clock = 1;
    event_count = 0;
    bolt_count = 0;
    light_count = 0;
    camera_shake = 0.0;
    flash_light_intensity = 0.0;

    for (0..CELL_COUNT) |i| {
        materials[i] = MAT_EMPTY;
        color_var[i] = randByte();
        temp[i] = 0;
        charge[i] = 0;
        life[i] = 0;
        bg_wall[i] = BG_VOID;
        cell_clock[i] = 0;
    }
    for (0..entities.len) |i| entities[i] = 0.0;
    for (0..projectiles.len) |i| projectiles[i] = 0.0;
    for (0..bolts.len) |i| bolts[i] = 0.0;
    for (0..events.len) |i| events[i] = 0.0;
    for (0..evt_cooldown.len) |i| evt_cooldown[i] = 0;

    // 1. Background cavern architecture (pillars, arches, brick walls, stalactites)
    // Upper stalactite silhouette band
    for (0..GRID_W) |x| {
        const fx = @as(f32, @floatFromInt(x));
        const stal_h: usize = @intFromFloat(52.0 + @sin(fx * 0.09) * 18.0 + @sin(fx * 0.23) * 10.0 + @cos(fx * 0.035) * 14.0);
        for (0..@min(stal_h, GRID_H)) |y| {
            bg_wall[idx(x, y)] = BG_STALACTITE;
        }
    }

    // Background stone pillars (matching preview central pillar + left pillar)
    fillRectBg(46, 46, 62, 152, BG_PILLAR);
    fillRectBg(222, 42, 240, 154, BG_PILLAR);
    // Decorative pillar capitals
    fillRectBg(218, 42, 244, 49, BG_PILLAR);
    fillRectBg(218, 146, 244, 152, BG_PILLAR);

    // Background recessed stone brick masonry behind cistern, right wall, and lower vault
    fillRectBg(100, 168, 258, 269, BG_BRICK);
    fillRectBg(334, 34, 477, 269, BG_BRICK);
    fillRectBg(4, 146, 108, 269, BG_ROCK);

    // 2. Cavern Ceiling (craggy stone vault + hanging moss on left)
    for (0..GRID_W) |x| {
        const fx = @as(f32, @floatFromInt(x));
        var ceil_y: f32 = 34.0 + @sin(fx * 0.035) * 10.0 + @cos(fx * 0.11) * 5.0;
        if (x < 115) {
            // Left arch sweeps slightly lower over alchemist ledge
            ceil_y += (115.0 - fx) * 0.24;
        } else if (x > 250 and x < 395) {
            // High smoke dome above bridge
            ceil_y -= 14.0;
        } else if (x >= 395) {
            // Right masonry ceiling descends slightly
            ceil_y += (fx - 395.0) * 0.16;
        }
        const cy: usize = @intFromFloat(@max(8.0, @min(78.0, ceil_y)));
        for (3..cy) |y| {
            setCellInitial(x, y, MAT_STONE);
        }
        // Hanging moss along left ceiling underside
        if (x >= 10 and x <= 116) {
            const mh = hash2(@intCast(x), 17, seed) % 14;
            if (mh > 5) {
                for (0..@min(mh - 4, 9)) |dy| {
                    if (cy + dy < GRID_H - 4) {
                        setCellInitial(x, cy + dy, MAT_MOSS_STONE);
                    }
                }
            }
            if (cy >= 5) {
                setCellInitial(x, cy - 1, MAT_MOSS_STONE);
                setCellInitial(x, cy - 2, MAT_MOSS_STONE);
            }
        }
        // Occasional sharp ceiling stalactite spikes in center
        if (x >= 145 and x <= 290 and (x % 37 == 0)) {
            const spike_len: usize = 8 + (hash2(@intCast(x), 99, seed) % 12);
            for (0..spike_len) |dy| {
                const half_w: usize = (spike_len - dy) / 3;
                const sx = if (x > half_w) x - half_w else 3;
                const ex = @min(GRID_W - 4, x + half_w + 1);
                for (sx..ex) |xx| {
                    if (cy + dy < GRID_H - 4) setCellInitial(xx, cy + dy, MAT_STONE);
                }
            }
        }
    }

    // 3. Left Cracked Mossy Ledge (x = 3..106, y = 148..268)
    for (3..107) |x| {
        const fx = @as(f32, @floatFromInt(x));
        const bump: i32 = @intFromFloat(@sin(fx * 0.14) * 2.0);
        const top_y: usize = @intCast(148 + bump);
        const edge_recess: usize = if (x > 99) (x - 99) * 2 else 0;
        for (top_y + edge_recess / 2..269) |y| {
            setCellInitial(x, y, MAT_STONE);
        }
        // Lush mossy cap
        for (top_y - 3..top_y + 2) |y| {
            if (x < 103) setCellInitial(x, y, MAT_MOSS_STONE);
        }
        // Decorative hanging moss tendrils on ledge overhang
        if (x >= 96 and x <= 104 and (hash2(@intCast(x), 301, seed) & 1) == 0) {
            const vlen = 4 + (hash2(@intCast(x), 307, seed) % 9);
            for (0..vlen) |dy| {
                setCellInitial(x, top_y + 3 + dy, MAT_MOSS_STONE);
            }
        }
    }
    // Loose sand rubble pile on far left slope
    for (4..42) |x| {
        const h: usize = (42 - x) * 2 / 3;
        const base_y: usize = 144;
        for (0..h) |dy| {
            if (base_y > dy + 4) {
                setCellInitial(x, base_y - dy, MAT_SAND);
            }
        }
    }

    // 4. Central Flooded Cistern (x = 108..224, floor y = 240..268, water y = 172..239)
    // Cistern stone floor & mossy brick lip
    fillRectMat(104, 240, 260, 269, MAT_STONE);
    for (108..224) |x| {
        if ((hash2(@intCast(x), 55, seed) % 5) == 0) {
            setCellInitial(x, 239, MAT_MOSS_STONE);
        }
    }
    // Central dividing masonry pier (x = 224..256, y = 148..268)
    for (224..257) |x| {
        const top_y: usize = if (x < 228 or x > 252) 150 else 147;
        for (top_y..269) |y| {
            setCellInitial(x, y, MAT_STONE);
        }
        for (top_y - 3..top_y + 2) |y| {
            setCellInitial(x, y, MAT_MOSS_STONE);
        }
    }
    // Fill central pool with shimmering water
    fillRectMat(107, 172, 224, 240, MAT_WATER);

    // 5. Sloping Wooden Bridge spanning Central-Right Chasm (x = 254..352)
    // From (254, 150) down-right to (350, 198)
    for (254..352) |x| {
        const t = @as(f32, @floatFromInt(x - 254)) / 98.0;
        const by: usize = @intFromFloat(150.0 + t * 48.0);
        // Main wooden deck planks (5px thick)
        for (0..5) |dy| {
            setCellInitial(x, by + dy, MAT_WOOD);
        }
        // Wooden handrail above deck
        if (x > 256 and x < 348) {
            setCellInitial(x, by - 9, MAT_WOOD);
            setCellInitial(x, by - 8, MAT_WOOD);
            // Vertical railing posts every 18px
            if ((x - 254) % 18 < 2) {
                for (1..9) |dy| {
                    setCellInitial(x, by - dy, MAT_WOOD);
                }
            }
        }
        // Diagonal timber cross-braces underneath
        if ((x - 254) % 24 < 3 and by + 11 < GRID_H - 4) {
            for (5..12) |dy| {
                setCellInitial(x, by + dy, MAT_WOOD);
            }
        }
    }

    // Chasm floor & stepped ruined landing under bridge (x = 256..348)
    fillRectMat(256, 256, 352, 269, MAT_STONE);
    // Ruined stepped stone pier where bridge lands
    fillRectMat(328, 222, 354, 269, MAT_STONE);
    fillRectMat(344, 198, 356, 224, MAT_STONE);
    // Moss accents on chasm wall
    for (256..270) |x| {
        setCellInitial(x, 225 + (x - 256) / 3, MAT_MOSS_STONE);
    }

    // 6. Right-Side Ancient Masonry Wall & Broken Metal Lava Pipe
    // Right solid dungeon brick wall (x = 456..477)
    fillRectMat(456, 36, 477, 269, MAT_STONE);
    // Upper-right masonry housing around pipe (x = 428..477, y = 44..148)
    fillRectMat(428, 44, 477, 152, MAT_STONE);

    // Broken Metal Pipe jutting left from masonry (x = 382..442, y = 56..82)
    // Outer metal barrel
    fillRectMat(382, 56, 442, 62, MAT_METAL);
    fillRectMat(395, 76, 442, 82, MAT_METAL);
    // Curved metal nozzle cap on left mouth
    fillRectMat(380, 56, 385, 80, MAT_METAL);
    // Indestructible backing inside top pipe rim so lava stays directed downward
    fillRectMat(382, 56, 438, 59, MAT_BEDROCK);
    // Clear inner hollow of pipe & seed slender pouring molten lava stream
    fillRectMat(385, 62, 430, 76, MAT_EMPTY);
    fillRectMat(386, 68, 394, 78, MAT_LAVA);
    // Slender initial pouring lava ribbon from pipe down to flat catch-hearth
    var ly: usize = 80;
    while (ly < 139) : (ly += 2) {
        setCellInitial(389, ly, MAT_LAVA);
        if ((ly & 2) == 0) setCellInitial(390, ly, MAT_LAVA);
    }

    // 7. Mid-Right Glossy Oil Basin & Contained Molten Lava Hearth (x = 346..430, y = 145..153)
    fillRectMat(346, 145, 432, 153, MAT_STONE);
    // Destructible wooden hatch under oil basin so fire/bombs breach smoothly into the barrel vault
    fillRectMat(356, 146, 372, 153, MAT_WOOD);
    // Left rim of oil basin
    fillRectMat(346, 134, 351, 145, MAT_STONE);
    // Right rim of lava hearth
    fillRectMat(414, 132, 428, 145, MAT_STONE);
    // Tall thick stone divider wall keeping molten lava safely separate from oil basin until breached!
    fillRectMat(378, 128, 384, 146, MAT_STONE);
    // Flat molten lava hearth pool on right of divider (plenty of headroom below y=128)
    fillRectMat(384, 140, 414, 145, MAT_LAVA);
    // Rich glossy black oil basin on left of divider (intact on boot/reset!)
    fillRectMat(351, 136, 378, 145, MAT_OIL);

    // 8. Lower-Right Gunpowder Barrel Vault & Stepped Stone Stairs to Relic Vault
    // Vault mid-floor (destructible brick floor separating barrel chamber from deep relic vault!)
    fillRectMat(354, 224, 428, 232, MAT_STONE);
    // Scattered dark gunpowder pile under the barrel!
    for (374..416) |x| {
        const dist_c = if (x > 395) x - 395 else 395 - x;
        const h: usize = if (dist_c < 20) (20 - dist_c) / 3 + 1 else 0;
        for (0..h) |dy| {
            setCellInitial(x, 223 - dy, MAT_GUNPOWDER);
        }
    }
    // Stepped ancient brick stairs descending on the far right (matching preview!)
    fillRectMat(428, 206, 456, 232, MAT_STONE);
    fillRectMat(438, 196, 456, 208, MAT_STONE);
    fillRectMat(446, 186, 456, 198, MAT_STONE);

    // Lower Treasure / Exit Vault floor (y = 260..269)
    fillRectMat(348, 260, 476, 269, MAT_STONE);
    // Clear lower treasure chamber interior cleanly
    fillRectMat(354, 232, 455, 260, MAT_EMPTY);
    // Decorative stone arch pillars inside lower chamber
    fillRectBg(356, 232, 456, 260, BG_BRICK);

    // 9. Indestructible Outer Bedrock Border Frame (3px thick)
    fillRectMat(0, 0, GRID_W, 3, MAT_BEDROCK);
    fillRectMat(0, GRID_H - 3, GRID_W, GRID_H, MAT_BEDROCK);
    fillRectMat(0, 0, 3, GRID_H, MAT_BEDROCK);
    fillRectMat(GRID_W - 3, 0, GRID_W, GRID_H, MAT_BEDROCK);

    // 10. Initialize Hooded Pixel Alchemist on Left Mossy Overlook (matches preview stance!)
    player_state[0] = 94.0; // x
    player_state[1] = 144.0; // y (feet)
    player_state[2] = 0.0; // vx
    player_state[3] = 0.0; // vy
    player_state[4] = 100.0; // hp
    player_state[5] = 100.0; // max_hp
    player_state[6] = 0.0; // invuln
    player_state[7] = 1.0; // facing right
    player_state[8] = 180.0; // aim_x
    player_state[9] = 195.0; // aim_y
    player_state[10] = 1.0; // hover_fuel
    player_state[11] = 1.0; // grounded
    player_state[12] = 0.0; // active_spell (VOLT)
    player_state[13] = 0.0; // cast_cd
    player_state[14] = 0.0; // anim_phase
    player_state[15] = 0.0; // relic_found

    // 11. Spawn Entities
    // Pixel Slime in central flooded water pool
    spawnEntity(ENT_SLIME, 146.0, 238.0, 65.0, 1.0);
    // Mechanical Spider in central flooded water pool
    spawnEntity(ENT_SPIDER, 198.0, 238.0, 75.0, -1.0);
    // Powder Barrel #1 in right cavern chamber (matching preview!)
    spawnEntity(ENT_BARREL, 396.0, 217.0, 25.0, 1.0);
    // Powder Barrel #2 near ruined bridge landing for chain blasts
    spawnEntity(ENT_BARREL, 336.0, 221.0, 25.0, 1.0);
    // Mechanical Spider #2 guarding the lower treasure vault
    spawnEntity(ENT_SPIDER, 378.0, 258.0, 75.0, 1.0);
    // Arcane Relic in lower-right treasure alcove
    spawnEntity(ENT_RELIC, 438.0, 254.0, 999.0, 1.0);

    wakeAllChunks();
    updateDynamicLights();
    updateStats();
}

// ============================================================================
// Sandbox Brush & Spell Selection
// ============================================================================

export fn setActiveSpell(spell: u8) void {
    if (spell <= SPELL_OIL) {
        player_state[12] = @floatFromInt(spell);
    }
}

export fn paintMaterial(cx: i32, cy: i32, mat: u8, radius: i32) void {
    const r: i32 = @max(@as(i32, 1), @min(@as(i32, 18), radius));
    const r2 = r * r;
    var dy: i32 = -r;
    while (dy <= r) : (dy += 1) {
        var dx: i32 = -r;
        while (dx <= r) : (dx += 1) {
            if (dx * dx + dy * dy > r2) continue;
            const px = cx + dx;
            const py = cy + dy;
            if (px < 3 or py < 3 or px >= @as(i32, GRID_W) - 3 or py >= @as(i32, GRID_H) - 3) continue;
            const ux: usize = @intCast(px);
            const uy: usize = @intCast(py);
            const i = idx(ux, uy);
            if (materials[i] == MAT_BEDROCK) continue;
            // Powder & liquids get organic scatter when radius > 2
            if (r > 2 and (mat == MAT_SAND or mat == MAT_GUNPOWDER or mat == MAT_WATER or mat == MAT_OIL or mat == MAT_FIRE or mat == MAT_ACID)) {
                if ((nextRand() & 3) == 0) continue;
            }
            if (mat == MAT_EMPTY) {
                materials[i] = MAT_EMPTY;
                temp[i] = 0;
                charge[i] = 0;
                life[i] = 0;
                wakeCell(ux, uy);
            } else {
                setCellInitial(ux, uy, mat);
            }
        }
    }
}

// ============================================================================
// Explosions & Electrification Core Mechanics
// ============================================================================

pub fn explode(cx_f: f32, cy_f: f32, radius: i32, is_gunpowder: bool) void {
    const cx: i32 = @intFromFloat(cx_f);
    const cy: i32 = @intFromFloat(cy_f);
    const r: i32 = @max(@as(i32, 6), @min(@as(i32, 34), radius));
    const r_f = @as(f32, @floatFromInt(r));

    camera_shake = @min(9.0, camera_shake + r_f * 0.28);
    triggerFlashLight(cx_f, cy_f, 1.0, 0.72, 0.25, 2.2);
    if (is_gunpowder) {
        pushEvent(EVT_GUNPOWDER_DETONATED, cx_f, cy_f, r_f);
    } else {
        pushEvent(EVT_BOMB_EXPLODE, cx_f, cy_f, r_f);
    }

    var chained_powder: usize = 0;
    var chain_x: f32 = 0.0;
    var chain_y: f32 = 0.0;

    var dy: i32 = -r - 3;
    while (dy <= r + 3) : (dy += 1) {
        var dx: i32 = -r - 3;
        while (dx <= r + 3) : (dx += 1) {
            const px = cx + dx;
            const py = cy + dy;
            if (px < 3 or py < 3 or px >= @as(i32, GRID_W) - 3 or py >= @as(i32, GRID_H) - 3) continue;
            const d2 = @as(f32, @floatFromInt(dx * dx + dy * dy));
            // Jagged organic crater rim via angular hash perturbation
            const noise = @as(f32, @floatFromInt(hash2(px, py, tick_count) & 15)) / 15.0;
            const eff_r = r_f * (0.78 + noise * 0.36);
            if (d2 > eff_r * eff_r) continue;

            const ux: usize = @intCast(px);
            const uy: usize = @intCast(py);
            const i = idx(ux, uy);
            const m = materials[i];
            if (m == MAT_BEDROCK) continue;

            const dist = @sqrt(d2);
            const norm = dist / eff_r;

            if (m == MAT_GUNPOWDER) {
                chained_powder += 1;
                chain_x += @floatFromInt(px);
                chain_y += @floatFromInt(py);
            }

            // Metal resists outer blast rim, destroyed near core
            if (m == MAT_METAL and norm > 0.58) {
                temp[i] = 220;
                wakeCell(ux, uy);
                continue;
            }

            if (norm < 0.74) {
                const roll = randByte();
                if (roll < 110) {
                    setCell(ux, uy, MAT_FIRE, 250, 14 + (roll & 31));
                } else if (roll < 175) {
                    setCell(ux, uy, MAT_SMOKE, 100, 95 + (roll & 63));
                } else if (roll < 205 and m == MAT_STONE) {
                    setCell(ux, uy, MAT_EMBER, 235, 65 + (roll & 47));
                } else {
                    setCell(ux, uy, MAT_EMPTY, 0, 0);
                }
            } else {
                // Scorch rim & crumble edge into hot rubble/fire
                if (m == MAT_WOOD or m == MAT_OIL or m == MAT_MOSS_STONE) {
                    temp[i] = 240;
                    if (m == MAT_MOSS_STONE) materials[i] = MAT_STONE;
                    wakeCell(ux, uy);
                } else if (m == MAT_STONE and (randByte() & 3) == 0) {
                    setCell(ux, uy, MAT_SAND, 160, 0);
                } else if (m == MAT_EMPTY and (randByte() & 2) == 0) {
                    setCell(ux, uy, MAT_SMOKE, 90, 90 + (randByte() & 63));
                } else {
                    temp[i] = @max(temp[i], 190);
                    wakeCell(ux, uy);
                }
            }
        }
    }

    // Launch flying glowing debris chunks outward
    const debris_n: usize = @min(14, @as(usize, @intCast(r)) / 2 + 4);
    for (0..debris_n) |k| {
        const ang = (@as(f32, @floatFromInt(k)) / @as(f32, @floatFromInt(debris_n))) * 6.283185 + (randFloat() - 0.5) * 0.4;
        const spd = 2.0 + randFloat() * 3.4;
        spawnProjectile(
            PROJ_DEBRIS,
            cx_f + @cos(ang) * 4.0,
            cy_f + @sin(ang) * 4.0,
            @cos(ang) * spd,
            @sin(ang) * spd - 1.5,
            0.55 + randFloat() * 0.65,
            if ((k & 1) == 0) 1.0 else 0.0,
        );
    }

    // Damage & knock back entities (and trigger nearby barrels!)
    const blast_ent_r = r_f * 1.85;
    for (0..MAX_ENTITIES) |slot| {
        const base = slot * ENT_STRIDE;
        const et = entities[base + 0];
        if (et == ENT_NONE or et == ENT_RELIC) continue;
        const ex = entities[base + 1];
        const ey = entities[base + 2] - 6.0;
        const edx = ex - cx_f;
        const edy = ey - cy_f;
        const dist = @sqrt(edx * edx + edy * edy);
        if (dist < blast_ent_r) {
            const falloff = 1.0 - (dist / blast_ent_r);
            const dmg = 78.0 * falloff + 12.0;
            entities[base + 5] -= dmg;
            entities[base + 9] = 0.25;
            if (dist > 0.5) {
                entities[base + 3] += (edx / dist) * (4.2 * falloff);
                entities[base + 4] += (edy / dist) * (4.2 * falloff) - 1.8 * falloff;
            }
        }
    }

    // Mild player blast knockback/damage if very close
    const pdx = player_state[0] - cx_f;
    const pdy = (player_state[1] - 7.0) - cy_f;
    const pdist = @sqrt(pdx * pdx + pdy * pdy);
    if (pdist < r_f * 1.35) {
        const falloff = 1.0 - (pdist / (r_f * 1.35));
        if (pdist > 0.5) {
            player_state[2] += (pdx / pdist) * (3.5 * falloff);
            player_state[3] += (pdy / pdist) * (3.0 * falloff) - 1.5 * falloff;
        }
        damagePlayer(18.0 * falloff);
    }

    // Secondary chain boom if lots of gunpowder ignited inside crater
    if (chained_powder >= 12 and !is_gunpowder) {
        const avg_x = chain_x / @as(f32, @floatFromInt(chained_powder));
        const avg_y = chain_y / @as(f32, @floatFromInt(chained_powder));
        explode(avg_x, avg_y, @min(26, r + 4), true);
    }
}

pub fn electrifyAt(sx: i32, sy: i32, initial_charge: u8) bool {
    if (!inBounds(sx, sy)) return false;
    var found_seed: i32 = -1;
    var seed_x: usize = 0;
    var seed_y: usize = 0;

    // Look in a small 5px radius for conductive water/metal
    var dy: i32 = -5;
    while (dy <= 5) : (dy += 1) {
        var dx: i32 = -5;
        while (dx <= 5) : (dx += 1) {
            const px = sx + dx;
            const py = sy + dy;
            if (!inBounds(px, py)) continue;
            const ux: usize = @intCast(px);
            const uy: usize = @intCast(py);
            const m = materials[idx(ux, uy)];
            if (isConductive(m)) {
                seed_x = ux;
                seed_y = uy;
                found_seed = 1;
                break;
            }
        }
        if (found_seed > 0) break;
    }

    if (found_seed < 0) return false;

    // Fast BFS flood burst through connected water/metal (up to BFS_CAP cells)
    bfs_stamp_id +%= 1;
    if (bfs_stamp_id == 0) {
        for (0..CELL_COUNT) |i| bfs_seen_stamp[i] = 0;
        bfs_stamp_id = 1;
    }

    var head: usize = 0;
    var tail: usize = 0;
    const start_i = idx(seed_x, seed_y);
    bfs_queue[tail] = @intCast(start_i);
    tail += 1;
    bfs_seen_stamp[start_i] = bfs_stamp_id;
    charge[start_i] = initial_charge;
    wakeCell(seed_x, seed_y);

    var electrified_water_count: usize = 0;
    const dirs = [4][2]i32{ .{ 1, 0 }, .{ -1, 0 }, .{ 0, 1 }, .{ 0, -1 } };

    while (head < tail and head < BFS_CAP) {
        const cur: usize = bfs_queue[head];
        head += 1;
        const cx: i32 = @intCast(cur % GRID_W);
        const cy: i32 = @intCast(cur / GRID_W);
        const cur_q = charge[cur];
        if (materials[cur] == MAT_WATER) electrified_water_count += 1;

        for (dirs) |d| {
            const nx = cx + d[0];
            const ny = cy + d[1];
            if (!inBounds(nx, ny)) continue;
            const nux: usize = @intCast(nx);
            const nuy: usize = @intCast(ny);
            const ni = idx(nux, nuy);
            const nm = materials[ni];

            if (isConductive(nm)) {
                const decay: u8 = if (nm == MAT_METAL) 1 else 2;
                const next_q: u8 = if (cur_q > 48) cur_q - decay else 48;
                if (next_q > charge[ni]) {
                    charge[ni] = next_q;
                    wakeCell(nux, nuy);
                }
                if (bfs_seen_stamp[ni] != bfs_stamp_id and tail < BFS_CAP) {
                    bfs_seen_stamp[ni] = bfs_stamp_id;
                    bfs_queue[tail] = @intCast(ni);
                    tail += 1;
                }
            } else if (nm == MAT_OIL or nm == MAT_GUNPOWDER) {
                // Electric sparks ignite adjacent oil & gunpowder!
                temp[ni] = 245;
                wakeCell(nux, nuy);
            }
        }
    }

    if (electrified_water_count > 8) {
        pushEvent(EVT_WATER_ELECTRIFIED, @floatFromInt(seed_x), @floatFromInt(seed_y), 1.0);
        // Shoot dramatic underwater branching lightning bolts to every enemy in/touching electrified pool!
        for (0..MAX_ENTITIES) |slot| {
            const base = slot * ENT_STRIDE;
            const et = entities[base + 0];
            if (et != ENT_SLIME and et != ENT_SPIDER) continue;
            const ex: i32 = @intFromFloat(entities[base + 1]);
            const ey: i32 = @intFromFloat(entities[base + 2] - 5.0);
            if (!inBounds(ex, ey)) continue;

            const x0: usize = @intCast(@max(@as(i32, 0), ex - 2));
            const x1: usize = @intCast(@min(@as(i32, GRID_W) - 1, ex + 2));
            const y0: usize = @intCast(@max(@as(i32, 0), ey - 2));
            const y1: usize = @intCast(@min(@as(i32, GRID_H) - 1, ey + 4));
            var near_charged = false;
            var ny = y0;
            while (ny <= y1 and !near_charged) : (ny += 1) {
                var nx = x0;
                while (nx <= x1) : (nx += 1) {
                    if (charge[idx(nx, ny)] > 16) {
                        near_charged = true;
                        break;
                    }
                }
            }

            if (near_charged) {
                addJaggedBolt(@floatFromInt(seed_x), @floatFromInt(seed_y), entities[base + 1], entities[base + 2] - 5.0, 6, 9.0, 1.0, 1.8, true);
                const shock_dmg: f32 = if (et == ENT_SPIDER) 52.0 else 36.0;
                entities[base + 5] -= shock_dmg;
                entities[base + 9] = 0.38;
                entities[base + 4] -= 1.2;
                pushEvent(EVT_ENEMY_ZAP, entities[base + 1], entities[base + 2] - 5.0, 1.0);
            }
        }
        // Add decorative aquatic arc across water surface if no enemies left
        const rx = @as(f32, @floatFromInt(seed_x)) + (randFloat() - 0.5) * 44.0;
        const ry = @as(f32, @floatFromInt(seed_y)) + 16.0 + randFloat() * 24.0;
        addJaggedBolt(@floatFromInt(seed_x), @floatFromInt(seed_y), rx, ry, 5, 7.5, 0.9, 1.3, true);
    }

    return true;
}

// ============================================================================
// Cellular Automata Simulation Step
// ============================================================================

fn tryIgniteNeighbor(nx: usize, ny: usize, heat: u8) void {
    const ni = idx(nx, ny);
    const nm = materials[ni];
    if (nm == MAT_WOOD or nm == MAT_OIL or nm == MAT_GUNPOWDER or nm == MAT_MOSS_STONE) {
        if (temp[ni] < heat) {
            temp[ni] = @intCast(@min(@as(u16, 255), @as(u16, temp[ni]) + @as(u16, heat)));
            wakeCell(nx, ny);
        }
    }
}

fn stepCell(x: usize, y: usize) void {
    const i = idx(x, y);
    if (cell_clock[i] == step_clock) return;
    const m = materials[i];
    if (m == MAT_EMPTY or m == MAT_BEDROCK) return;

    // 1. Electric charge conduction & decay
    if (charge[i] > 0) {
        const q = charge[i];
        if (isConductive(m) and q > 18) {
            const decay: u8 = if (m == MAT_METAL) 2 else 4;
            const spread_q: u8 = if (q > decay) q - decay else 0;
            const ncoords = [4][2]i32{ .{ 1, 0 }, .{ -1, 0 }, .{ 0, 1 }, .{ 0, -1 } };
            for (ncoords) |d| {
                const nx = @as(i32, @intCast(x)) + d[0];
                const ny = @as(i32, @intCast(y)) + d[1];
                if (!inBounds(nx, ny)) continue;
                const ux: usize = @intCast(nx);
                const uy: usize = @intCast(ny);
                const ni = idx(ux, uy);
                const nm = materials[ni];
                if (isConductive(nm) and (charge[ni] +| 4) < spread_q) {
                    charge[ni] = spread_q;
                    wakeCell(ux, uy);
                } else if (q > 80 and (nm == MAT_OIL or nm == MAT_GUNPOWDER)) {
                    temp[ni] = 250;
                    wakeCell(ux, uy);
                }
            }
        }
        // Decay charge over time
        charge[i] = if (q > 9) q - 9 else 0;
        wakeCell(x, y);
    }

    // 2. Material-specific rules
    switch (m) {
        MAT_SAND => {
            if (temp[i] > 2) {
                temp[i] -= 2;
                wakeCell(x, y);
            }
            if (y + 1 < GRID_H) {
                const below_m = materials[idx(x, y + 1)];
                if (isPassableForSand(below_m)) {
                    swapCells(x, y, x, y + 1);
                    return;
                }
                const dir: i32 = if ((nextRand() & 1) == 0) 1 else -1;
                const d1x = @as(i32, @intCast(x)) + dir;
                const d2x = @as(i32, @intCast(x)) - dir;
                if (inBounds(d1x, @intCast(y + 1)) and isPassableForSand(materials[idx(@intCast(d1x), y + 1)])) {
                    swapCells(x, y, @intCast(d1x), y + 1);
                    return;
                }
                if (inBounds(d2x, @intCast(y + 1)) and isPassableForSand(materials[idx(@intCast(d2x), y + 1)])) {
                    swapCells(x, y, @intCast(d2x), y + 1);
                    return;
                }
            }
        },

        MAT_GUNPOWDER => {
            if (temp[i] >= 120 or charge[i] > 40) {
                // Chain detonation!
                setCell(x, y, MAT_FIRE, 255, 20);
                explode(@floatFromInt(x), @floatFromInt(y), 14, true);
                return;
            }
            // Check immediate fire/lava contact
            if (y > 0 and (materials[idx(x, y - 1)] == MAT_FIRE or materials[idx(x, y - 1)] == MAT_LAVA or materials[idx(x, y - 1)] == MAT_EMBER)) {
                temp[i] = 200;
                wakeCell(x, y);
                return;
            }
            // Fall like sand
            if (y + 1 < GRID_H) {
                const below_m = materials[idx(x, y + 1)];
                if (isPassableForSand(below_m)) {
                    swapCells(x, y, x, y + 1);
                    return;
                }
                const dir: i32 = if ((nextRand() & 1) == 0) 1 else -1;
                const d1x = @as(i32, @intCast(x)) + dir;
                const d2x = @as(i32, @intCast(x)) - dir;
                if (inBounds(d1x, @intCast(y + 1)) and isPassableForSand(materials[idx(@intCast(d1x), y + 1)])) {
                    swapCells(x, y, @intCast(d1x), y + 1);
                    return;
                }
                if (inBounds(d2x, @intCast(y + 1)) and isPassableForSand(materials[idx(@intCast(d2x), y + 1)])) {
                    swapCells(x, y, @intCast(d2x), y + 1);
                    return;
                }
            }
        },

        MAT_WATER => {
            if (temp[i] > 4) {
                temp[i] -= 4;
                wakeCell(x, y);
            }
            // Buoyancy: Oil floats above water!
            if (y + 1 < GRID_H and materials[idx(x, y + 1)] == MAT_OIL) {
                swapCells(x, y, x, y + 1);
                return;
            }
            // Extinguish fire / cool lava around water
            const n4 = [4][2]i32{ .{ 0, -1 }, .{ 1, 0 }, .{ -1, 0 }, .{ 0, 1 } };
            for (n4) |d| {
                const nx = @as(i32, @intCast(x)) + d[0];
                const ny = @as(i32, @intCast(y)) + d[1];
                if (!inBounds(nx, ny)) continue;
                const ux: usize = @intCast(nx);
                const uy: usize = @intCast(ny);
                const nm = materials[idx(ux, uy)];
                if (nm == MAT_FIRE or nm == MAT_EMBER) {
                    setCell(ux, uy, MAT_STEAM, 90, 75 + (randByte() & 47));
                } else if (nm == MAT_LAVA) {
                    setCell(ux, uy, MAT_STONE, 140, 0);
                    setCell(x, y, MAT_STEAM, 110, 95 + (randByte() & 63));
                    pushEvent(EVT_LAVA_WATER_STEAM, @floatFromInt(x), @floatFromInt(y), 1.0);
                    return;
                }
            }
            // Flow down, diagonal, or fast horizontal dispersion (up to 4px)
            if (y + 1 < GRID_H and isPassableForLiquid(materials[idx(x, y + 1)])) {
                swapCells(x, y, x, y + 1);
                return;
            }
            const dir: i32 = if ((nextRand() & 1) == 0) 1 else -1;
            const dx1 = @as(i32, @intCast(x)) + dir;
            const dx2 = @as(i32, @intCast(x)) - dir;
            if (y + 1 < GRID_H) {
                if (inBounds(dx1, @intCast(y + 1)) and isPassableForLiquid(materials[idx(@intCast(dx1), y + 1)])) {
                    swapCells(x, y, @intCast(dx1), y + 1);
                    return;
                }
                if (inBounds(dx2, @intCast(y + 1)) and isPassableForLiquid(materials[idx(@intCast(dx2), y + 1)])) {
                    swapCells(x, y, @intCast(dx2), y + 1);
                    return;
                }
            }
            // Horizontal flow with dispersion rate 4
            var dist: i32 = 1;
            var best_x: i32 = @intCast(x);
            while (dist <= 4) : (dist += 1) {
                const tx = @as(i32, @intCast(x)) + dir * dist;
                if (!inBounds(tx, @intCast(y))) break;
                const tm = materials[idx(@intCast(tx), y)];
                if (isPassableForLiquid(tm)) {
                    best_x = tx;
                } else {
                    break;
                }
            }
            if (best_x != @as(i32, @intCast(x))) {
                swapCells(x, y, @intCast(best_x), y);
                return;
            }
            if (inBounds(dx2, @intCast(y)) and isPassableForLiquid(materials[idx(@intCast(dx2), y)])) {
                swapCells(x, y, @intCast(dx2), y);
                return;
            }
        },

        MAT_OIL => {
            // Ignition check
            if (temp[i] >= 110) {
                pushEvent(EVT_OIL_IGNITED, @floatFromInt(x), @floatFromInt(y), 1.0);
                // Spread heat fiercely to neighboring oil & wood
                const n4 = [4][2]i32{ .{ 1, 0 }, .{ -1, 0 }, .{ 0, -1 }, .{ 0, 1 } };
                for (n4) |d| {
                    const nx = @as(i32, @intCast(x)) + d[0];
                    const ny = @as(i32, @intCast(y)) + d[1];
                    if (inBounds(nx, ny)) tryIgniteNeighbor(@intCast(nx), @intCast(ny), 180);
                }
                if (y > 0 and materials[idx(x, y - 1)] == MAT_EMPTY) {
                    setCell(x, y - 1, MAT_FIRE, 245, 32 + (randByte() & 27));
                    if (y > 4 and materials[idx(x, y - 2)] == MAT_EMPTY) {
                        setCell(x, y - 2, if ((randByte() & 2) == 0) MAT_SMOKE else MAT_FIRE, 180, 165 + (randByte() & 63));
                    }
                }
                if (life[i] > 5) {
                    life[i] -= 5;
                    temp[i] = 220;
                    wakeCell(x, y);
                } else {
                    if ((randByte() & 1) == 0) {
                        setCell(x, y, MAT_FIRE, 240, 34 + (randByte() & 27));
                    } else {
                        setCell(x, y, MAT_SMOKE, 145, 175 + (randByte() & 70));
                    }
                    return;
                }
            }
            // Float up above water!
            if (y > 0 and materials[idx(x, y - 1)] == MAT_WATER) {
                swapCells(x, y, x, y - 1);
                return;
            }
            // Liquid flow (slightly more viscous than water)
            if (y + 1 < GRID_H and isPassableForLiquid(materials[idx(x, y + 1)])) {
                swapCells(x, y, x, y + 1);
                return;
            }
            const dir: i32 = if ((nextRand() & 1) == 0) 1 else -1;
            const dx1 = @as(i32, @intCast(x)) + dir;
            const dx2 = @as(i32, @intCast(x)) - dir;
            if (y + 1 < GRID_H) {
                if (inBounds(dx1, @intCast(y + 1)) and isPassableForLiquid(materials[idx(@intCast(dx1), y + 1)])) {
                    swapCells(x, y, @intCast(dx1), y + 1);
                    return;
                }
                if (inBounds(dx2, @intCast(y + 1)) and isPassableForLiquid(materials[idx(@intCast(dx2), y + 1)])) {
                    swapCells(x, y, @intCast(dx2), y + 1);
                    return;
                }
            }
            var dist: i32 = 1;
            var best_x: i32 = @intCast(x);
            while (dist <= 3) : (dist += 1) {
                const tx = @as(i32, @intCast(x)) + dir * dist;
                if (!inBounds(tx, @intCast(y))) break;
                if (isPassableForLiquid(materials[idx(@intCast(tx), y)])) {
                    best_x = tx;
                } else break;
            }
            if (best_x != @as(i32, @intCast(x))) {
                swapCells(x, y, @intCast(best_x), y);
                return;
            }
            if (inBounds(dx2, @intCast(y)) and isPassableForLiquid(materials[idx(@intCast(dx2), y)])) {
                swapCells(x, y, @intCast(dx2), y);
                return;
            }
        },

        MAT_LAVA => {
            temp[i] = 255;
            // Heat & ignite adjacent materials, react with water
            const n4 = [4][2]i32{ .{ 1, 0 }, .{ -1, 0 }, .{ 0, 1 }, .{ 0, -1 } };
            for (n4) |d| {
                const nx = @as(i32, @intCast(x)) + d[0];
                const ny = @as(i32, @intCast(y)) + d[1];
                if (!inBounds(nx, ny)) continue;
                const ux: usize = @intCast(nx);
                const uy: usize = @intCast(ny);
                const ni = idx(ux, uy);
                const nm = materials[ni];
                if (nm == MAT_WATER) {
                    setCell(ux, uy, MAT_STEAM, 120, 100 + (randByte() & 63));
                    setCell(x, y, MAT_STONE, 160, 0);
                    pushEvent(EVT_LAVA_WATER_STEAM, @floatFromInt(x), @floatFromInt(y), 1.0);
                    return;
                } else if (nm == MAT_OIL or nm == MAT_WOOD or nm == MAT_GUNPOWDER or nm == MAT_MOSS_STONE) {
                    temp[ni] = 250;
                    wakeCell(ux, uy);
                } else if (nm == MAT_METAL or nm == MAT_STONE) {
                    if (temp[ni] < 130) {
                        temp[ni] = temp[ni] +| 8;
                        wakeCell(ux, uy);
                    }
                }
            }
            // Gentle smoke wisps above open molten lava (no stray sparks crossing divider)
            if (y > 0 and materials[idx(x, y - 1)] == MAT_EMPTY) {
                const r = randByte();
                if (r == 0) {
                    setCell(x, y - 1, MAT_SMOKE, 115, 135 + (randByte() & 63));
                }
            }

            // Viscous molten flow that levels flat into a glowing pool instead of stacking into a cone
            if (y + 1 < GRID_H and isPassableForLiquid(materials[idx(x, y + 1)])) {
                swapCells(x, y, x, y + 1);
                return;
            }
            const dir: i32 = if ((nextRand() & 1) == 0) 1 else -1;
            const dx1 = @as(i32, @intCast(x)) + dir;
            const dx2 = @as(i32, @intCast(x)) - dir;
            if (y + 1 < GRID_H) {
                if (inBounds(dx1, @intCast(y + 1)) and isPassableForLiquid(materials[idx(@intCast(dx1), y + 1)])) {
                    swapCells(x, y, @intCast(dx1), y + 1);
                    return;
                }
                if (inBounds(dx2, @intCast(y + 1)) and isPassableForLiquid(materials[idx(@intCast(dx2), y + 1)])) {
                    swapCells(x, y, @intCast(dx2), y + 1);
                    return;
                }
            }
            if ((tick_count & 1) == 0) {
                var dist: i32 = 1;
                var best_x: i32 = @intCast(x);
                while (dist <= 2) : (dist += 1) {
                    const tx = @as(i32, @intCast(x)) + dir * dist;
                    if (!inBounds(tx, @intCast(y))) break;
                    if (isPassableForLiquid(materials[idx(@intCast(tx), y)])) {
                        best_x = tx;
                    } else break;
                }
                if (best_x != @as(i32, @intCast(x))) {
                    swapCells(x, y, @intCast(best_x), y);
                    return;
                }
                if (inBounds(dx2, @intCast(y)) and isPassableForLiquid(materials[idx(@intCast(dx2), y)])) {
                    swapCells(x, y, @intCast(dx2), y);
                    return;
                }
            }
            if ((randByte() & 15) == 0) wakeCell(x, y);
        },

        MAT_WOOD => {
            if (temp[i] >= 130) {
                pushEvent(EVT_WOOD_IGNITED, @floatFromInt(x), @floatFromInt(y), 1.0);
                // Burn! Emit dense cohesive flame tongues & billowing smoke puffs
                if ((randByte() & 1) == 0) {
                    const n4 = [4][2]i32{ .{ 0, -1 }, .{ 1, 0 }, .{ -1, 0 }, .{ 0, 1 } };
                    for (n4) |d| {
                        const nx = @as(i32, @intCast(x)) + d[0];
                        const ny = @as(i32, @intCast(y)) + d[1];
                        if (!inBounds(nx, ny)) continue;
                        const ux: usize = @intCast(nx);
                        const uy: usize = @intCast(ny);
                        const nm = materials[idx(ux, uy)];
                        if (nm == MAT_EMPTY) {
                            if (d[1] == -1) {
                                setCell(ux, uy, MAT_FIRE, 245, 32 + (randByte() & 27));
                                // Spawn a cohesive 2nd flame pixel & upper smoke puff
                                if (uy > 4 and materials[idx(ux, uy - 1)] == MAT_EMPTY) {
                                    if ((randByte() & 3) == 0) {
                                        setCell(ux, uy - 1, MAT_SMOKE, 145, 185 + (randByte() & 63));
                                    } else {
                                        setCell(ux, uy - 1, MAT_FIRE, 235, 24 + (randByte() & 23));
                                    }
                                }
                            } else if ((randByte() & 3) == 0) {
                                setCell(ux, uy, MAT_SMOKE, 130, 175 + (randByte() & 63));
                            }
                        } else if (nm == MAT_WATER) {
                            temp[i] = 20;
                            setCell(ux, uy, MAT_STEAM, 90, 80);
                            return;
                        } else {
                            tryIgniteNeighbor(ux, uy, 80);
                        }
                    }
                }
                if (life[i] > 2) {
                    life[i] -|= 1 + (randByte() & 1);
                    temp[i] = temp[i] +| 2;
                    wakeCell(x, y);
                } else {
                    // Collapse into falling burning ember!
                    setCell(x, y, MAT_EMBER, 240, 60 + (randByte() & 63));
                }
            } else if (temp[i] > 0) {
                temp[i] -= 1;
                wakeCell(x, y);
            }
        },

        MAT_MOSS_STONE => {
            if (temp[i] >= 120) {
                // Scorch moss off to bare stone + puff of smoke
                materials[i] = MAT_STONE;
                if (y > 0 and materials[idx(x, y - 1)] == MAT_EMPTY) {
                    setCell(x, y - 1, MAT_FIRE, 210, 14);
                }
                wakeCell(x, y);
            } else if (temp[i] > 0) {
                temp[i] -= 1;
                wakeCell(x, y);
            }
        },

        MAT_STONE, MAT_METAL => {
            if (temp[i] > 0) {
                temp[i] -= 1;
                wakeCell(x, y);
            }
        },

        MAT_EMBER => {
            temp[i] = 235;
            // Trail fire & ignite flammables
            if (y > 0 and materials[idx(x, y - 1)] == MAT_EMPTY and (randByte() & 3) == 0) {
                setCell(x, y - 1, MAT_FIRE, 230, 12 + (randByte() & 15));
            }
            if (y + 1 < GRID_H) {
                tryIgniteNeighbor(x, y + 1, 180);
            }
            if (life[i] <= 2) {
                if ((randByte() & 2) == 0) {
                    setCell(x, y, MAT_SMOKE, 90, 95 + (randByte() & 47));
                } else {
                    setCell(x, y, MAT_EMPTY, 0, 0);
                }
                return;
            }
            life[i] -= 2;
            wakeCell(x, y);
            // Fall like sand
            if (y + 1 < GRID_H) {
                const bm = materials[idx(x, y + 1)];
                if (bm == MAT_WATER) {
                    setCell(x, y, MAT_STEAM, 90, 75);
                    return;
                }
                if (isPassableForSand(bm)) {
                    swapCells(x, y, x, y + 1);
                    return;
                }
                const dir: i32 = if ((nextRand() & 1) == 0) 1 else -1;
                const d1x = @as(i32, @intCast(x)) + dir;
                if (inBounds(d1x, @intCast(y + 1)) and isPassableForSand(materials[idx(@intCast(d1x), y + 1)])) {
                    swapCells(x, y, @intCast(d1x), y + 1);
                    return;
                }
            }
        },

        MAT_FIRE => {
            if (life[i] <= 2) {
                if ((randByte() & 1) == 0) {
                    setCell(x, y, MAT_SMOKE, 130, 165 + (randByte() & 75));
                } else {
                    setCell(x, y, MAT_EMPTY, 0, 0);
                }
                return;
            }
            life[i] -|= 1 + (randByte() & 1);
            temp[i] = @intCast(@min(@as(u16, 255), @as(u16, 150) + @as(u16, life[i]) * 2));
            wakeCell(x, y);

            // Ignite neighbors
            const n4 = [4][2]i32{ .{ 0, -1 }, .{ 1, 0 }, .{ -1, 0 }, .{ 0, 1 } };
            for (n4) |d| {
                const nx = @as(i32, @intCast(x)) + d[0];
                const ny = @as(i32, @intCast(y)) + d[1];
                if (!inBounds(nx, ny)) continue;
                const ux: usize = @intCast(nx);
                const uy: usize = @intCast(ny);
                const nm = materials[idx(ux, uy)];
                if (nm == MAT_WATER) {
                    setCell(x, y, MAT_STEAM, 90, 75);
                    return;
                } else {
                    tryIgniteNeighbor(ux, uy, 140);
                }
            }

            // Cohesive flame tongues rising with gentle wave curl
            if (y > 3) {
                const wave_dir: i32 = if ((((y / 6) + (tick_count / 6)) & 1) == 0) 1 else -1;
                const drift: i32 = if ((randByte() & 3) == 0) wave_dir else 0;
                const tx = @as(i32, @intCast(x)) + drift;
                if (inBounds(tx, @intCast(y - 1))) {
                    const tm = materials[idx(@intCast(tx), y - 1)];
                    if (tm == MAT_EMPTY or tm == MAT_SMOKE) {
                        swapCells(x, y, @intCast(tx), y - 1);
                        return;
                    }
                }
                if (materials[idx(x, y - 1)] == MAT_EMPTY) {
                    swapCells(x, y, x, y - 1);
                    return;
                }
            }
        },

        MAT_SMOKE => {
            if (life[i] <= 1) {
                setCell(x, y, MAT_EMPTY, 0, 0);
                return;
            }
            if ((tick_count & 1) == 0) life[i] -= 1;
            if (temp[i] > 0 and (tick_count & 1) == 0) temp[i] -= 1;
            wakeCell(x, y);

            // Rise coherently in billowing plumes (spatial curl field prevents single-pixel scatter!)
            if (y > 3 and (tick_count & 1) == 0) {
                const curl_band = ((y / 12) + (x / 18) + (tick_count / 16)) & 3;
                const drift: i32 = if (curl_band == 0) 1 else if (curl_band == 2) -1 else 0;
                const tx = @as(i32, @intCast(x)) + drift;
                if (inBounds(tx, @intCast(y - 1)) and materials[idx(@intCast(tx), y - 1)] == MAT_EMPTY) {
                    swapCells(x, y, @intCast(tx), y - 1);
                    return;
                }
                if (materials[idx(x, y - 1)] == MAT_EMPTY) {
                    swapCells(x, y, x, y - 1);
                    return;
                }
                // Billow sideways along cavern ceiling!
                const side: i32 = if (drift != 0) drift else if ((x & 1) == 0) 1 else -1;
                const sx = @as(i32, @intCast(x)) + side;
                if (inBounds(sx, @intCast(y)) and materials[idx(@intCast(sx), y)] == MAT_EMPTY) {
                    swapCells(x, y, @intCast(sx), y);
                    return;
                }
            }
        },

        MAT_STEAM => {
            if (life[i] <= 1) {
                setCell(x, y, MAT_EMPTY, 0, 0);
                return;
            }
            life[i] -= 1;
            wakeCell(x, y);
            if (y > 3) {
                const jitter: i32 = @as(i32, @intCast(randRange(3))) - 1;
                const tx = @as(i32, @intCast(x)) + jitter;
                if (inBounds(tx, @intCast(y - 1)) and (materials[idx(@intCast(tx), y - 1)] == MAT_EMPTY or materials[idx(@intCast(tx), y - 1)] == MAT_SMOKE)) {
                    swapCells(x, y, @intCast(tx), y - 1);
                    return;
                }
                const side: i32 = if ((nextRand() & 1) == 0) 1 else -1;
                const sx = @as(i32, @intCast(x)) + side;
                if (inBounds(sx, @intCast(y)) and materials[idx(@intCast(sx), y)] == MAT_EMPTY) {
                    swapCells(x, y, @intCast(sx), y);
                    return;
                }
            }
        },

        MAT_ACID => {
            // Corrode adjacent solid materials (except BEDROCK and ACID)
            if ((randByte() & 7) == 0) {
                const n4 = [4][2]i32{ .{ 0, 1 }, .{ 1, 0 }, .{ -1, 0 }, .{ 0, -1 } };
                for (n4) |d| {
                    const nx = @as(i32, @intCast(x)) + d[0];
                    const ny = @as(i32, @intCast(y)) + d[1];
                    if (!inBounds(nx, ny)) continue;
                    const ux: usize = @intCast(nx);
                    const uy: usize = @intCast(ny);
                    const nm = materials[idx(ux, uy)];
                    if (nm == MAT_STONE or nm == MAT_MOSS_STONE or nm == MAT_WOOD or nm == MAT_METAL or nm == MAT_SAND) {
                        setCell(ux, uy, MAT_STEAM, 40, 45 + (randByte() & 31));
                        pushEvent(EVT_ACID_CORRODE, @floatFromInt(ux), @floatFromInt(uy), 1.0);
                        if (life[i] > 28) {
                            life[i] -= 28;
                            wakeCell(x, y);
                        } else {
                            setCell(x, y, MAT_STEAM, 40, 35);
                            return;
                        }
                        break;
                    }
                }
            }
            // Flow like water
            if (y + 1 < GRID_H and isPassableForLiquid(materials[idx(x, y + 1)])) {
                swapCells(x, y, x, y + 1);
                return;
            }
            const dir: i32 = if ((nextRand() & 1) == 0) 1 else -1;
            const dx1 = @as(i32, @intCast(x)) + dir;
            const dx2 = @as(i32, @intCast(x)) - dir;
            if (y + 1 < GRID_H) {
                if (inBounds(dx1, @intCast(y + 1)) and isPassableForLiquid(materials[idx(@intCast(dx1), y + 1)])) {
                    swapCells(x, y, @intCast(dx1), y + 1);
                    return;
                }
                if (inBounds(dx2, @intCast(y + 1)) and isPassableForLiquid(materials[idx(@intCast(dx2), y + 1)])) {
                    swapCells(x, y, @intCast(dx2), y + 1);
                    return;
                }
            }
            if (inBounds(dx1, @intCast(y)) and isPassableForLiquid(materials[idx(@intCast(dx1), y)])) {
                swapCells(x, y, @intCast(dx1), y);
                return;
            }
            if (inBounds(dx2, @intCast(y)) and isPassableForLiquid(materials[idx(@intCast(dx2), y)])) {
                swapCells(x, y, @intCast(dx2), y);
                return;
            }
        },

        else => {},
    }
}

fn stepGrid() u32 {
    // Swap active/next dirty chunks
    for (0..CHUNK_COUNT) |c| {
        chunk_active[c] = chunk_next[c];
        chunk_next[c] = 0;
    }

    var active_cnt: u32 = 0;
    const flip_x = (tick_count & 1) == 1;

    // Bottom-to-top chunk iteration for natural gravity with single-pass clock guard
    var cy_rev: usize = CHUNKS_Y;
    while (cy_rev > 0) {
        cy_rev -= 1;
        const cy = cy_rev;
        const y_start = cy * CHUNK_SIZE;
        const y_end = y_start + CHUNK_SIZE;

        var cx_i: usize = 0;
        while (cx_i < CHUNKS_X) : (cx_i += 1) {
            const cx = if (flip_x) (CHUNKS_X - 1 - cx_i) else cx_i;
            if (chunk_active[cy * CHUNKS_X + cx] == 0) continue;
            active_cnt += 1;

            const x_start = cx * CHUNK_SIZE;
            const x_end = x_start + CHUNK_SIZE;

            var y_rev = y_end;
            while (y_rev > y_start) {
                y_rev -= 1;
                const y = y_rev;
                const row_flip = ((tick_count + y) & 1) == 1;
                var x_i: usize = 0;
                while (x_i < CHUNK_SIZE) : (x_i += 1) {
                    const x = if (row_flip) (x_end - 1 - x_i) else (x_start + x_i);
                    stepCell(x, y);
                }
            }
        }
    }

    return active_cnt;
}

// ============================================================================
// World Spawners (Broken Lava Pipe & Hearth Cap)
// ============================================================================

fn stepWorldSpawners() void {
    // Steady slender molten lava pour from the broken ancient pipe nozzle (x=389..390, y=79)
    if (tick_count % 7 == 0) {
        const px: usize = if (((tick_count / 7) & 1) == 0) 389 else 390;
        if (materials[idx(px, 79)] == MAT_EMPTY) {
            setCellInitial(px, 79, MAT_LAVA);
        }
    }
    // Exact steady-state drain at the far bottom-right hearth corner so lava stays a flat glowing pool
    // and never piles into a cone or spills over the tall divider into the glossy oil basin!
    if (tick_count % 5 == 0) {
        if (materials[idx(390, 139)] == MAT_LAVA or materials[idx(396, 139)] == MAT_LAVA or materials[idx(404, 140)] == MAT_LAVA) {
            for (408..414) |dx| {
                if (materials[idx(dx, 144)] == MAT_LAVA) {
                    setCell(dx, 144, MAT_EMPTY, 0, 0);
                    break;
                }
            }
        }
    }
}

// ============================================================================
// Player Physics, Collision & Spell Casting
// ============================================================================

fn actorOverlapsSolid(cx: f32, feet_y: f32, half_w: f32, height: f32) bool {
    const x0: i32 = @intFromFloat(@floor(cx - half_w));
    const x1: i32 = @intFromFloat(@floor(cx + half_w));
    const y0: i32 = @intFromFloat(@floor(feet_y - height));
    const y1: i32 = @intFromFloat(@floor(feet_y - 1.0));
    var y = y0;
    while (y <= y1) : (y += 1) {
        var x = x0;
        while (x <= x1) : (x += 1) {
            if (!inBounds(x, y)) return true;
            if (isSolidForActor(materials[idx(@intCast(x), @intCast(y))])) return true;
        }
    }
    return false;
}

fn damagePlayer(amount: f32) void {
    if (player_state[6] > 0.0 or player_state[4] <= 0.0) return;
    player_state[4] = @max(0.0, player_state[4] - amount);
    player_state[6] = 0.65;
    camera_shake = @min(7.0, camera_shake + 2.8);
    pushEvent(EVT_PLAYER_HURT, player_state[0], player_state[1] - 7.0, 1.0);
}

fn getWandTip() [2]f32 {
    const px = player_state[0];
    const feet_y = player_state[1];
    const facing: f32 = if (player_state[7] >= 0.0) 1.0 else -1.0;
    const shoulder_x = px + facing * 3.0;
    const shoulder_y = feet_y - 14.0;
    var dx = player_state[8] - shoulder_x;
    var dy = player_state[9] - shoulder_y;
    const dist = @sqrt(dx * dx + dy * dy);
    if (dist > 0.01) {
        dx /= dist;
        dy /= dist;
    } else {
        dx = facing;
        dy = -0.35;
    }
    // Tall raised diagonal staff tip held cleanly above shoulder/head height (matches preview!)
    const wx = px + facing * 5.0 + dx * 6.0;
    const wy = @min(feet_y - 13.0, shoulder_y - 1.5 + dy * 5.0);
    return .{ wx, wy };
}

fn castActiveSpell() void {
    const spell: u8 = @intFromFloat(player_state[12]);
    const tip = getWandTip();
    const wx = tip[0];
    const wy = tip[1];
    const ax = player_state[8];
    const ay = player_state[9];
    var dx = ax - wx;
    var dy = ay - wy;
    const dist = @sqrt(dx * dx + dy * dy);
    if (dist > 0.01) {
        dx /= dist;
        dy /= dist;
    } else {
        dx = player_state[7];
        dy = 0.0;
    }

    switch (spell) {
        SPELL_VOLT => {
            player_state[13] = 0.26;
            sim_stats[7] = 0.26;
            pushEvent(EVT_VOLT_CAST, wx, wy, 1.0);
            camera_shake = @min(5.0, camera_shake + 1.4);

            // Raycast up to 220px to find water, metal, solid, or enemy hit
            var hit_x = wx + dx * 180.0;
            var hit_y = wy + dy * 180.0;
            var hit_water_or_metal = false;
            var step_i: usize = 1;
            while (step_i <= 220) : (step_i += 2) {
                const rx = wx + dx * @as(f32, @floatFromInt(step_i));
                const ry = wy + dy * @as(f32, @floatFromInt(step_i));
                const ix: i32 = @intFromFloat(rx);
                const iy: i32 = @intFromFloat(ry);
                if (!inBounds(ix, iy)) {
                    hit_x = rx;
                    hit_y = ry;
                    break;
                }
                const m = materials[idx(@intCast(ix), @intCast(iy))];
                if (isConductive(m)) {
                    hit_x = rx;
                    hit_y = ry;
                    hit_water_or_metal = true;
                    break;
                }
                if (isSolidForActor(m) or m == MAT_OIL) {
                    // Forgiving caster-ledge clearance: if aiming downward past our own feet lip
                    // in the first 24px where open air/water lies ahead, let the arc clear the lip
                    if (step_i <= 26 and dy > 0.15 and @as(f32, @floatFromInt(iy)) >= player_state[1] - 1.0 and @as(f32, @floatFromInt(iy)) <= player_state[1] + 8.0) {
                        continue;
                    }
                    hit_x = rx;
                    hit_y = ry;
                    // Ignite oil/gunpowder on strike!
                    if (m == MAT_OIL or m == MAT_GUNPOWDER) {
                        temp[idx(@intCast(ix), @intCast(iy))] = 250;
                        wakeCell(@intCast(ix), @intCast(iy));
                    }
                    break;
                }
                // Check direct enemy hit
                var hit_ent = false;
                for (0..MAX_ENTITIES) |slot| {
                    const base = slot * ENT_STRIDE;
                    const et = entities[base + 0];
                    if (et != ENT_SLIME and et != ENT_SPIDER and et != ENT_BARREL) continue;
                    const edx = entities[base + 1] - rx;
                    const edy = (entities[base + 2] - 6.0) - ry;
                    if (edx * edx + edy * edy < 95.0) {
                        hit_x = entities[base + 1];
                        hit_y = entities[base + 2] - 6.0;
                        const dmg: f32 = if (et == ENT_SPIDER) 45.0 else 30.0;
                        entities[base + 5] -= dmg;
                        entities[base + 9] = 0.35;
                        pushEvent(EVT_ENEMY_ZAP, hit_x, hit_y, 1.0);
                        hit_ent = true;
                        break;
                    }
                }
                if (hit_ent) break;
            }

            addJaggedBolt(wx, wy, hit_x, hit_y, 9, 8.5, 1.0, 2.0, true);
            triggerFlashLight(hit_x, hit_y, 0.38, 0.92, 1.0, 1.8);

            if (hit_water_or_metal) {
                _ = electrifyAt(@intFromFloat(hit_x), @intFromFloat(hit_y), 255);
            } else {
                // Check if strike is near water anyway
                _ = electrifyAt(@intFromFloat(hit_x), @intFromFloat(hit_y), 240);
            }
        },

        SPELL_SPARK => {
            player_state[13] = 0.16;
            sim_stats[7] = 0.16;
            pushEvent(EVT_SPARK_CAST, wx, wy, 1.0);
            spawnProjectile(PROJ_SPARK, wx, wy, dx * 5.2, dy * 5.2, 1.4, 0.0);
            triggerFlashLight(wx, wy, 1.0, 0.62, 0.18, 0.9);
        },

        SPELL_BOMB => {
            player_state[13] = 0.55;
            sim_stats[7] = 0.55;
            pushEvent(EVT_BOMB_CAST, wx, wy, 1.0);
            spawnProjectile(PROJ_BOMB, wx, wy, dx * 3.8 + player_state[2] * 0.3, dy * 3.8 - 1.2, 1.25, 0.0);
        },

        SPELL_OIL => {
            player_state[13] = 0.36;
            sim_stats[7] = 0.36;
            pushEvent(EVT_BOMB_CAST, wx, wy, 0.7);
            spawnProjectile(PROJ_OIL_FLASK, wx, wy, dx * 4.1 + player_state[2] * 0.25, dy * 4.1 - 1.3, 2.0, 0.0);
        },

        else => {},
    }
}

fn stepPlayer(input_mask: u32, aim_x: f32, aim_y: f32) void {
    const dt: f32 = 1.0 / 60.0;
    var x = player_state[0];
    var y = player_state[1];
    var vx = player_state[2];
    var vy = player_state[3];

    player_state[8] = aim_x;
    player_state[9] = aim_y;
    if (aim_x < x - 1.0) player_state[7] = -1.0 else if (aim_x > x + 1.0) player_state[7] = 1.0;

    if (player_state[6] > 0.0) player_state[6] = @max(0.0, player_state[6] - dt);
    if (player_state[13] > 0.0) player_state[13] = @max(0.0, player_state[13] - dt);

    // Dead state freezes controls
    if (player_state[4] <= 0.0) return;

    const in_water = inBounds(@intFromFloat(x), @intFromFloat(y - 5.0)) and
        materials[idx(@intCast(@as(i32, @intFromFloat(x))), @intCast(@as(i32, @intFromFloat(y - 5.0))))] == MAT_WATER;

    const move_accel: f32 = if (in_water) 0.26 else 0.42;
    const max_spd: f32 = if (in_water) 1.35 else 1.95;

    if ((input_mask & IN_LEFT) != 0) {
        vx = @max(-max_spd, vx - move_accel);
        player_state[14] += 0.22;
    } else if ((input_mask & IN_RIGHT) != 0) {
        vx = @min(max_spd, vx + move_accel);
        player_state[14] += 0.22;
    } else {
        vx *= 0.72;
        if (@abs(vx) < 0.05) vx = 0.0;
    }

    const grounded = player_state[11] > 0.5;
    if (grounded or in_water) {
        player_state[10] = @min(1.0, player_state[10] + dt * 2.4);
    }

    if ((input_mask & IN_JUMP) != 0) {
        if (grounded) {
            vy = -3.35;
            player_state[11] = 0.0;
        } else if (in_water) {
            vy = @max(-2.1, vy - 0.34);
        } else if (player_state[10] > 0.02) {
            // Smooth Noita-style levitation hover!
            vy = @max(-2.15, vy - 0.30);
            player_state[10] = @max(0.0, player_state[10] - dt * 1.15);
            // Tiny golden-cyan levitation dust puff under boots
            const fx: i32 = @intFromFloat(x + (randFloat() - 0.5) * 4.0);
            const fy: i32 = @intFromFloat(y + 1.0);
            if (inBounds(fx, fy) and materials[idx(@intCast(fx), @intCast(fy))] == MAT_EMPTY and (tick_count & 3) == 0) {
                setCell(@intCast(fx), @intCast(fy), MAT_STEAM, 40, 14);
            }
        }
    }

    // Gravity
    const grav: f32 = if (in_water) 0.08 else 0.17;
    const max_fall: f32 = if (in_water) 1.8 else 4.2;
    vy = @min(max_fall, vy + grav);

    const half_w: f32 = 3.2;
    const height: f32 = 13.0;

    // Horizontal movement with smooth 4px auto-step-up!
    if (vx != 0.0) {
        const next_x = x + vx;
        if (!actorOverlapsSolid(next_x, y, half_w, height)) {
            x = next_x;
        } else {
            var stepped = false;
            var step_h: f32 = 1.0;
            while (step_h <= 4.0) : (step_h += 1.0) {
                if (!actorOverlapsSolid(next_x, y - step_h, half_w, height)) {
                    x = next_x;
                    y -= step_h;
                    stepped = true;
                    break;
                }
            }
            if (!stepped) vx = 0.0;
        }
    }

    // Vertical movement (sub-stepped 1px at a time so never tunnels through planks!)
    var new_grounded: f32 = 0.0;
    const v_steps: usize = @max(@as(usize, 1), @as(usize, @intFromFloat(@abs(vy) + 0.99)));
    const step_vy = vy / @as(f32, @floatFromInt(v_steps));
    for (0..v_steps) |_| {
        const next_y = y + step_vy;
        if (!actorOverlapsSolid(x, next_y, half_w, height)) {
            y = next_y;
        } else {
            if (step_vy > 0.0) new_grounded = 1.0;
            vy = 0.0;
            break;
        }
    }
    if (new_grounded == 0.0 and vy >= 0.0 and actorOverlapsSolid(x, y + 1.0, half_w, height)) {
        new_grounded = 1.0;
    }

    // Clamp inside arena
    x = @max(8.0, @min(@as(f32, GRID_W) - 8.0, x));
    y = @max(18.0, @min(@as(f32, GRID_H) - 5.0, y));

    player_state[0] = x;
    player_state[1] = y;
    player_state[2] = vx;
    player_state[3] = vy;
    player_state[11] = new_grounded;

    // Environmental hazard checks (lava, acid, fire)
    const cx_i: i32 = @intFromFloat(x);
    const cy_i: i32 = @intFromFloat(y - 4.0);
    if (inBounds(cx_i, cy_i)) {
        const body_m = materials[idx(@intCast(cx_i), @intCast(cy_i))];
        const foot_y = @min(@as(i32, GRID_H) - 1, cy_i + 4);
        const foot_m = materials[idx(@intCast(cx_i), @intCast(foot_y))];
        if (body_m == MAT_LAVA or foot_m == MAT_LAVA) {
            damagePlayer(18.0);
            player_state[3] = -2.2;
        } else if (body_m == MAT_ACID or foot_m == MAT_ACID) {
            damagePlayer(12.0);
        } else if (body_m == MAT_FIRE) {
            damagePlayer(6.0);
        }
    }

    // Cast active spell
    if ((input_mask & IN_CAST) != 0 and player_state[13] <= 0.0) {
        castActiveSpell();
    }
}

// ============================================================================
// Entities & Projectiles
// ============================================================================

fn stepEntities() void {
    const dt: f32 = 1.0 / 60.0;

    for (0..MAX_ENTITIES) |slot| {
        const base = slot * ENT_STRIDE;
        const et = entities[base + 0];
        if (et == ENT_NONE) continue;

        var x = entities[base + 1];
        var y = entities[base + 2];
        var vx = entities[base + 3];
        var vy = entities[base + 4];
        var hp = entities[base + 5];
        var timer = entities[base + 8] + dt;
        if (entities[base + 9] > 0.0) entities[base + 9] = @max(0.0, entities[base + 9] - dt);

        if (et == ENT_RELIC) {
            // Bob gently & check player collection
            entities[base + 8] = timer;
            const dx = player_state[0] - x;
            const dy = (player_state[1] - 7.0) - (y - 6.0);
            if (dx * dx + dy * dy < 225.0 and player_state[4] > 0.0) {
                entities[base + 0] = ENT_NONE;
                player_state[15] = 1.0;
                pushEvent(EVT_RELIC_FOUND, x, y - 6.0, 1.0);
                triggerFlashLight(x, y - 6.0, 1.0, 0.88, 0.35, 2.2);
                // Golden celebratory sparks
                for (0..12) |k| {
                    const ang = @as(f32, @floatFromInt(k)) * 0.5236;
                    spawnProjectile(PROJ_DEBRIS, x, y - 6.0, @cos(ang) * 2.4, @sin(ang) * 2.4 - 1.5, 0.7, 1.0);
                }
            }
            continue;
        }

        const ix: i32 = @intFromFloat(x);
        const iy: i32 = @intFromFloat(y - 4.0);
        var in_water = false;
        if (inBounds(ix, iy)) {
            const ci = idx(@intCast(ix), @intCast(iy));
            const cm = materials[ci];
            const cq = charge[ci];
            in_water = (cm == MAT_WATER);

            if (cm == MAT_LAVA or cm == MAT_FIRE or cm == MAT_EMBER) {
                hp -= if (et == ENT_BARREL) 4.0 else 1.2;
                entities[base + 9] = 0.2;
            } else if (cm == MAT_ACID) {
                hp -= 1.5;
                entities[base + 9] = 0.2;
            } else if (cq > 22 and (et == ENT_SLIME or et == ENT_SPIDER)) {
                hp -= if (et == ENT_SPIDER) 2.2 else 1.4;
                entities[base + 9] = 0.25;
                if ((tick_count & 7) == 0) {
                    pushEvent(EVT_ENEMY_ZAP, x, y - 5.0, 0.7);
                }
            }
            // Check barrel heat around perimeter
            if (et == ENT_BARREL and y > 8.0) {
                const top_i = idx(@intCast(ix), @intCast(@max(0, iy - 6)));
                if (materials[top_i] == MAT_FIRE or materials[top_i] == MAT_LAVA or materials[top_i] == MAT_EMBER or temp[top_i] > 170) {
                    hp -= 3.5;
                    entities[base + 9] = 0.2;
                }
            }
        }

        // Death / Barrel detonation check
        if (hp <= 0.0) {
            entities[base + 0] = ENT_NONE;
            if (et == ENT_BARREL) {
                explode(x, y - 6.0, 24, true);
            } else {
                pushEvent(EVT_ENEMY_DIE, x, y - 5.0, 1.0);
                // Pop into elemental droplets / sparks
                const pop_mat: u8 = if (et == ENT_SLIME) MAT_ACID else MAT_EMBER;
                for (0..8) |k| {
                    const ang = @as(f32, @floatFromInt(k)) * 0.7854;
                    const px: i32 = @intFromFloat(x + @cos(ang) * 4.0);
                    const py: i32 = @intFromFloat(y - 5.0 + @sin(ang) * 4.0);
                    if (inBounds(px, py) and materials[idx(@intCast(px), @intCast(py))] == MAT_EMPTY) {
                        setCellInitial(@intCast(px), @intCast(py), pop_mat);
                    }
                }
                if (et == ENT_SPIDER) {
                    spawnProjectile(PROJ_DEBRIS, x, y - 5.0, -1.6, -2.4, 0.6, 1.0);
                    spawnProjectile(PROJ_DEBRIS, x, y - 5.0, 1.6, -2.2, 0.6, 1.0);
                }
            }
            continue;
        }

        // AI & Physics
        if (et == ENT_SLIME) {
            // Periodic cute slime hop/bob
            if (timer > 1.35) {
                timer = 0.0;
                const dir: f32 = if (x < 126.0) 1.0 else if (x > 206.0) -1.0 else if ((nextRand() & 1) == 0) 1.0 else -1.0;
                entities[base + 10] = dir;
                const hop_vx: f32 = if (in_water) 0.75 else 1.1;
                const hop_vy: f32 = if (in_water) -1.35 else -2.3;
                vx = dir * hop_vx;
                vy = hop_vy;
            }
            vx *= 0.94;
            const slime_g: f32 = if (in_water) 0.06 else 0.14;
            vy = @min(@as(f32, 2.2), vy + slime_g);
        } else if (et == ENT_SPIDER) {
            // Skitter briskly along floor, reversing at walls or edges
            const dir = if (entities[base + 10] >= 0.0) @as(f32, 1.0) else @as(f32, -1.0);
            const spd: f32 = if (in_water) 0.55 else 0.95;
            const sp_g: f32 = if (in_water) 0.09 else 0.16;
            vx = dir * spd;
            vy = @min(@as(f32, 2.8), vy + sp_g);
            if (timer > 2.6) {
                timer = 0.0;
                if ((nextRand() & 2) == 0) entities[base + 10] = -dir;
            }
        } else if (et == ENT_BARREL) {
            vx *= 0.85;
            vy = @min(@as(f32, 3.5), vy + 0.16);
        }

        const hw: f32 = if (et == ENT_BARREL) 5.0 else 5.5;
        const eh: f32 = if (et == ENT_BARREL) 12.0 else 9.0;

        // Horizontal collision
        if (vx != 0.0) {
            const nx = x + vx;
            if (!actorOverlapsSolid(nx, y, hw, eh)) {
                x = nx;
            } else if (!actorOverlapsSolid(nx, y - 2.0, hw, eh)) {
                x = nx;
                y -= 2.0;
            } else {
                if (et == ENT_SPIDER or et == ENT_SLIME) {
                    entities[base + 10] = -entities[base + 10];
                }
                vx = -vx * 0.4;
            }
        }

        // Vertical collision
        const prev_vy = vy;
        const ny = y + vy;
        if (!actorOverlapsSolid(x, ny, hw, eh)) {
            y = ny;
        } else {
            // Dropping a barrel hard can detonate it!
            if (et == ENT_BARREL and prev_vy > 2.6) {
                hp = 0.0;
            }
            vy = 0.0;
        }

        // Player contact damage from hostile foes
        if ((et == ENT_SLIME or et == ENT_SPIDER) and player_state[4] > 0.0) {
            const pdx = player_state[0] - x;
            const pdy = (player_state[1] - 6.0) - (y - 5.0);
            if (pdx * pdx + pdy * pdy < 110.0) {
                damagePlayer(10.0);
                player_state[2] += if (pdx >= 0.0) 2.2 else -2.2;
                player_state[3] = -1.8;
            }
        }

        entities[base + 1] = @max(8.0, @min(@as(f32, GRID_W) - 8.0, x));
        entities[base + 2] = @max(14.0, @min(@as(f32, GRID_H) - 5.0, y));
        entities[base + 3] = vx;
        entities[base + 4] = vy;
        entities[base + 5] = hp;
        entities[base + 8] = timer;
    }
}

fn hasClearShot(x0: f32, y0: f32, x1: f32, y1: f32) bool {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps: usize = @max(@as(usize, 1), @as(usize, @intFromFloat(@ceil(@max(@abs(dx), @abs(dy))))));
    for (1..steps) |s| {
        const t = @as(f32, @floatFromInt(s)) / @as(f32, @floatFromInt(steps));
        const sx: i32 = @intFromFloat(x0 + dx * t);
        const sy: i32 = @intFromFloat(y0 + dy * t);
        if (!inBounds(sx, sy)) return false;
        if (isHardSolid(materials[idx(@intCast(sx), @intCast(sy))])) return false;
    }
    return true;
}

fn stepProjectiles() void {
    const dt: f32 = 1.0 / 60.0;

    for (0..MAX_PROJ) |slot| {
        const base = slot * PROJ_STRIDE;
        if (projectiles[base + 7] == 0.0) continue;

        const pt = projectiles[base + 0];
        const x = projectiles[base + 1];
        const y = projectiles[base + 2];
        var vx = projectiles[base + 3];
        var vy = projectiles[base + 4];
        const lf = projectiles[base + 5] - dt;

        if (lf <= 0.0) {
            if (pt == PROJ_BOMB) {
                explode(x, y, 21, false);
            }
            projectiles[base + 7] = 0.0;
            continue;
        }

        // Gravity per projectile type
        if (pt == PROJ_SPARK) {
            vy += 0.03;
        } else if (pt == PROJ_BOMB) {
            vy += 0.16;
        } else if (pt == PROJ_OIL_FLASK) {
            vy += 0.15;
        } else if (pt == PROJ_DEBRIS) {
            vy += 0.15;
        }

        // Once-per-tick trail particles before sub-stepping movement
        if (pt == PROJ_SPARK) {
            const tx: i32 = @intFromFloat(x);
            const ty: i32 = @intFromFloat(y);
            if (inBounds(tx, ty) and materials[idx(@intCast(tx), @intCast(ty))] == MAT_EMPTY and (tick_count & 1) == 0) {
                setCell(@intCast(tx), @intCast(ty), MAT_FIRE, 240, 12 + (randByte() & 15));
            }
        } else if (pt == PROJ_BOMB) {
            const fx: i32 = @intFromFloat(x);
            const fy: i32 = @intFromFloat(y - 3.0);
            if (inBounds(fx, fy) and materials[idx(@intCast(fx), @intCast(fy))] == MAT_EMPTY and (tick_count & 1) == 0) {
                setCell(@intCast(fx), @intCast(fy), MAT_FIRE, 230, 8);
            }
        } else if (pt == PROJ_DEBRIS) {
            const dx_i: i32 = @intFromFloat(x);
            const dy_i: i32 = @intFromFloat(y);
            if (inBounds(dx_i, dy_i) and materials[idx(@intCast(dx_i), @intCast(dy_i))] == MAT_EMPTY and (tick_count & 1) == 0) {
                const trail: u8 = if (projectiles[base + 6] > 0.5) MAT_FIRE else MAT_SMOKE;
                setCell(@intCast(dx_i), @intCast(dy_i), trail, 180, 14);
            }
        }

        const steps: usize = @max(@as(usize, 1), @as(usize, @intFromFloat(@ceil(@max(@abs(vx), @abs(vy))))));
        const step_vx = vx / @as(f32, @floatFromInt(steps));
        const step_vy = vy / @as(f32, @floatFromInt(steps));

        var cur_x = x;
        var cur_y = y;
        var alive = true;
        var water_dragged = false;

        for (0..steps) |_| {
            const prev_x = cur_x;
            const prev_y = cur_y;
            const nx = cur_x + step_vx;
            const ny = cur_y + step_vy;
            const ix: i32 = @intFromFloat(nx);
            const iy: i32 = @intFromFloat(ny);

            if (!inBounds(ix, iy)) {
                projectiles[base + 7] = 0.0;
                alive = false;
                break;
            }

            const hit_m = materials[idx(@intCast(ix), @intCast(iy))];

            if (pt == PROJ_SPARK) {
                const hit_cell = isSolidForActor(hit_m) or isLiquid(hit_m);
                var hit_ent = false;
                if (!hit_cell) {
                    for (0..MAX_ENTITIES) |es| {
                        const eb = es * ENT_STRIDE;
                        const et = entities[eb + 0];
                        if (et == ENT_NONE or et == ENT_RELIC) continue;
                        const ex = entities[eb + 1];
                        const ey = entities[eb + 2] - 6.0;
                        const edx = ex - nx;
                        const edy = ey - ny;
                        if (edx * edx + edy * edy < 90.0 and hasClearShot(nx, ny, ex, ey)) {
                            entities[eb + 5] -= 26.0;
                            entities[eb + 9] = 0.3;
                            hit_ent = true;
                            break;
                        }
                    }
                }
                if (hit_ent or hit_cell) {
                    if (hit_m == MAT_WATER) {
                        var dy: i32 = -4;
                        while (dy <= 4) : (dy += 1) {
                            var dx: i32 = -4;
                            while (dx <= 4) : (dx += 1) {
                                if (dx * dx + dy * dy > 16) continue;
                                const px = ix + dx;
                                const py = iy + dy;
                                if (!inBounds(px, py)) continue;
                                const ux: usize = @intCast(px);
                                const uy: usize = @intCast(py);
                                const ci = idx(ux, uy);
                                const pm = materials[ci];
                                if (pm == MAT_WATER) {
                                    setCell(ux, uy, MAT_STEAM, 95, 85 + (randByte() & 63));
                                } else if (pm != MAT_EMPTY and pm != MAT_BEDROCK and pm != MAT_STEAM) {
                                    if (temp[ci] < 85) {
                                        temp[ci] = 85;
                                        wakeCell(ux, uy);
                                    }
                                }
                            }
                        }
                        pushEvent(EVT_WATER_SPLASH, nx, ny, 0.8);
                    } else {
                        // Burst of fire & ignite nearby oil/wood/gunpowder
                        var dy: i32 = -5;
                        while (dy <= 5) : (dy += 1) {
                            var dx: i32 = -5;
                            while (dx <= 5) : (dx += 1) {
                                if (dx * dx + dy * dy > 25) continue;
                                const px = ix + dx;
                                const py = iy + dy;
                                if (!inBounds(px, py)) continue;
                                const ux: usize = @intCast(px);
                                const uy: usize = @intCast(py);
                                const pm = materials[idx(ux, uy)];
                                if (pm == MAT_EMPTY) {
                                    if ((randByte() & 1) == 0) setCell(ux, uy, MAT_FIRE, 250, 22 + (randByte() & 23));
                                } else {
                                    tryIgniteNeighbor(ux, uy, 230);
                                }
                            }
                        }
                        triggerFlashLight(nx, ny, 1.0, 0.58, 0.16, 1.4);
                    }
                    projectiles[base + 7] = 0.0;
                    alive = false;
                    break;
                }
            } else if (pt == PROJ_BOMB) {
                // Instant detonate on lava, enemy, or barrel!
                if (hit_m == MAT_LAVA) {
                    explode(nx, ny, 22, false);
                    projectiles[base + 7] = 0.0;
                    alive = false;
                    break;
                }
                if (!isSolidForActor(hit_m)) {
                    var hit_target = false;
                    for (0..MAX_ENTITIES) |es| {
                        const eb = es * ENT_STRIDE;
                        const et = entities[eb + 0];
                        if (et == ENT_NONE or et == ENT_RELIC) continue;
                        const ex = entities[eb + 1];
                        const ey = entities[eb + 2] - 6.0;
                        const edx = ex - nx;
                        const edy = ey - ny;
                        if (edx * edx + edy * edy < 85.0 and hasClearShot(nx, ny, ex, ey)) {
                            hit_target = true;
                            break;
                        }
                    }
                    if (hit_target) {
                        explode(nx, ny, 22, false);
                        projectiles[base + 7] = 0.0;
                        alive = false;
                        break;
                    }
                }
                // Bounce off solid terrain
                if (isSolidForActor(hit_m)) {
                    const prev_ix: i32 = @intFromFloat(prev_x);
                    const prev_iy: i32 = @intFromFloat(prev_y);
                    const hit_x = inBounds(ix, prev_iy) and
                        isSolidForActor(materials[idx(@intCast(ix), @intCast(prev_iy))]);
                    const hit_y = inBounds(prev_ix, iy) and
                        isSolidForActor(materials[idx(@intCast(prev_ix), @intCast(iy))]);
                    if (hit_x) vx = -vx * 0.52;
                    if (hit_y) {
                        vy = -vy * 0.48;
                        vx *= 0.78;
                    }
                    if (!hit_x and !hit_y) {
                        vx = -vx * 0.5;
                        vy = -vy * 0.5;
                    }
                    break;
                } else if (hit_m == MAT_WATER and !water_dragged) {
                    water_dragged = true;
                    vx *= 0.90;
                    vy *= 0.88;
                }
            } else if (pt == PROJ_OIL_FLASK) {
                if (isSolidForActor(hit_m) or isLiquid(hit_m)) {
                    // Shatter and splash rich puddle of glossy OIL!
                    pushEvent(EVT_OIL_SPLASH, nx, ny, 1.0);
                    var dy: i32 = -8;
                    while (dy <= 6) : (dy += 1) {
                        var dx: i32 = -9;
                        while (dx <= 9) : (dx += 1) {
                            if (dx * dx + dy * dy > 78) continue;
                            const px = ix + dx;
                            const py = iy + dy;
                            if (px < 3 or py < 3 or px >= @as(i32, GRID_W) - 3 or py >= @as(i32, GRID_H) - 3) continue;
                            const ux: usize = @intCast(px);
                            const uy: usize = @intCast(py);
                            const pm = materials[idx(ux, uy)];
                            if (pm == MAT_EMPTY or pm == MAT_WATER) {
                                if ((randByte() & 3) != 0) setCellInitial(ux, uy, MAT_OIL);
                            }
                        }
                    }
                    projectiles[base + 7] = 0.0;
                    alive = false;
                    break;
                }
            } else if (pt == PROJ_DEBRIS) {
                if (isSolidForActor(hit_m) or hit_m == MAT_WATER) {
                    const lx: i32 = @intFromFloat(prev_x);
                    const ly: i32 = @intFromFloat(prev_y);
                    if (inBounds(lx, ly) and materials[idx(@intCast(lx), @intCast(ly))] == MAT_EMPTY) {
                        setCellInitial(@intCast(lx), @intCast(ly), if (projectiles[base + 6] > 0.5) MAT_EMBER else MAT_SAND);
                    }
                    projectiles[base + 7] = 0.0;
                    alive = false;
                    break;
                }
            }

            cur_x = nx;
            cur_y = ny;
        }

        if (alive) {
            projectiles[base + 1] = cur_x;
            projectiles[base + 2] = cur_y;
            projectiles[base + 3] = vx;
            projectiles[base + 4] = vy;
            projectiles[base + 5] = lf;
        }
    }
}

// ============================================================================
// Lightning Decay & Dynamic Light Gathering for WebGL2
// ============================================================================

fn decayBolts() void {
    var write_i: usize = 0;
    for (0..bolt_count) |r| {
        const rb = r * BOLT_STRIDE;
        const next_int = bolts[rb + 4] - 0.052;
        if (next_int > 0.03) {
            const wb = write_i * BOLT_STRIDE;
            bolts[wb + 0] = bolts[rb + 0];
            bolts[wb + 1] = bolts[rb + 1];
            bolts[wb + 2] = bolts[rb + 2];
            bolts[wb + 3] = bolts[rb + 3];
            bolts[wb + 4] = next_int;
            bolts[wb + 5] = bolts[rb + 5];
            write_i += 1;
        }
    }
    bolt_count = write_i;
}

fn updateDynamicLights() void {
    light_count = 0;

    // 1. Alchemist raised staff crystal tip glow (colored by active spell!)
    const tip = getWandTip();
    const spell: u8 = @intFromFloat(player_state[12]);
    switch (spell) {
        SPELL_VOLT => addLight(tip[0], tip[1], 0.34, 0.92, 1.0, 78.0),
        SPELL_SPARK => addLight(tip[0], tip[1], 1.0, 0.56, 0.16, 74.0),
        SPELL_BOMB => addLight(tip[0], tip[1], 1.0, 0.45, 0.22, 66.0),
        else => addLight(tip[0], tip[1], 0.95, 0.78, 0.35, 66.0),
    }

    // 2. Transient explosion / lightning flash light
    if (flash_light_intensity > 0.05) {
        addLight(
            flash_light_x,
            flash_light_y,
            flash_light_r * flash_light_intensity,
            flash_light_g * flash_light_intensity,
            flash_light_b * flash_light_intensity,
            135.0,
        );
        flash_light_intensity *= 0.84;
    } else {
        flash_light_intensity = 0.0;
    }

    // 3. Broken lava pipe mouth, lava hearth & atmospheric subterranean pool/ruin bounce lights
    const flicker = 0.92 + 0.08 * @sin(@as(f32, @floatFromInt(tick_count)) * 0.25);
    addLight(390.0, 76.0, 0.95 * flicker, 0.38 * flicker, 0.08, 92.0);
    addLight(395.0, 138.0, 0.95 * flicker, 0.40 * flicker, 0.09, 126.0);
    // Cool subterranean caustic light over central flooded cistern
    addLight(166.0, 178.0, 0.20, 0.58, 0.78, 118.0);
    // Warm flickering ember glow near wooden bridge & powder vault
    addLight(320.0, 176.0, 0.56 * flicker, 0.30 * flicker, 0.10, 108.0);
    addLight(396.0, 204.0, 0.50 * flicker, 0.26 * flicker, 0.09, 86.0);

    // 4. Lightning bolt midpoint lights (up to 3 bright cyan pools)
    if (bolt_count > 0) {
        var added: usize = 0;
        var b: usize = 0;
        while (b < bolt_count and added < 3) : (b += @max(@as(usize, 1), bolt_count / 3)) {
            const bb = b * BOLT_STRIDE;
            const mx = (bolts[bb + 0] + bolts[bb + 2]) * 0.5;
            const my = (bolts[bb + 1] + bolts[bb + 3]) * 0.5;
            const inten = bolts[bb + 4] * 1.15;
            addLight(mx, my, 0.32 * inten, 0.92 * inten, 1.0 * inten, 118.0);
            added += 1;
        }
    }

    // 5. Entity lights (Relic golden aura, Slime subtle emerald luminescence)
    for (0..MAX_ENTITIES) |slot| {
        const base = slot * ENT_STRIDE;
        const et = entities[base + 0];
        if (et == ENT_RELIC) {
            const pulse = 0.9 + 0.15 * @sin(@as(f32, @floatFromInt(tick_count)) * 0.12);
            addLight(entities[base + 1], entities[base + 2] - 6.0, 1.0 * pulse, 0.82 * pulse, 0.28 * pulse, 92.0);
        } else if (et == ENT_SLIME) {
            addLight(entities[base + 1], entities[base + 2] - 5.0, 0.22, 0.95, 0.42, 52.0);
        }
    }

    // 6. Active bright projectiles (firebolts, bombs, embers)
    for (0..MAX_PROJ) |slot| {
        if (light_count >= MAX_LIGHTS - 4) break;
        const base = slot * PROJ_STRIDE;
        if (projectiles[base + 7] == 0.0) continue;
        const pt = projectiles[base + 0];
        if (pt == PROJ_SPARK) {
            addLight(projectiles[base + 1], projectiles[base + 2], 1.0, 0.56, 0.15, 76.0);
        } else if (pt == PROJ_BOMB) {
            addLight(projectiles[base + 1], projectiles[base + 2] - 3.0, 1.0, 0.52, 0.18, 48.0);
        }
    }

    // 7. Sample active fiery/electrified grid hotspots across chunks so burning bridges & pools light walls!
    var cy: usize = 0;
    while (cy < CHUNKS_Y and light_count < MAX_LIGHTS) : (cy += 2) {
        var cx: usize = 0;
        while (cx < CHUNKS_X and light_count < MAX_LIGHTS) : (cx += 2) {
            const sx = cx * CHUNK_SIZE + 8;
            const sy = cy * CHUNK_SIZE + 8;
            const si = idx(sx, sy);
            const sm = materials[si];
            if (sm == MAT_FIRE or sm == MAT_EMBER) {
                addLight(@floatFromInt(sx), @floatFromInt(sy), 1.0, 0.55, 0.14, 96.0);
            } else if (sm == MAT_WATER and charge[si] > 28) {
                const q = @as(f32, @floatFromInt(charge[si])) / 255.0;
                addLight(@floatFromInt(sx), @floatFromInt(sy), 0.26 * q, 0.92 * q, 1.0 * q, 82.0);
            } else if (sm == MAT_ACID) {
                addLight(@floatFromInt(sx), @floatFromInt(sy), 0.32, 0.98, 0.22, 54.0);
            }
        }
    }
}

fn updateStats() void {
    var alive: f32 = 0.0;
    for (0..MAX_ENTITIES) |slot| {
        const et = entities[slot * ENT_STRIDE];
        if (et == ENT_SLIME or et == ENT_SPIDER) alive += 1.0;
    }
    sim_stats[0] = @floatFromInt(tick_count);
    sim_stats[2] = camera_shake;
    sim_stats[3] = @floatFromInt(event_count);
    sim_stats[4] = @floatFromInt(bolt_count);
    sim_stats[5] = @floatFromInt(light_count);
    sim_stats[6] = alive;
}

// ============================================================================
// Main Simulation Entry Point (Called Once Per Frame at 60Hz)
// ============================================================================

export fn step(input_mask: u32, aim_x: f32, aim_y: f32) void {
    tick_count +%= 1;
    step_clock +%= 1;
    if (step_clock == 0) {
        for (0..CELL_COUNT) |i| cell_clock[i] = 0;
        step_clock = 1;
    }

    event_count = 0;
    for (0..evt_cooldown.len) |i| {
        if (evt_cooldown[i] > 0) evt_cooldown[i] -= 1;
    }

    camera_shake *= 0.84;
    if (camera_shake < 0.08) camera_shake = 0.0;

    decayBolts();
    stepWorldSpawners();
    stepPlayer(input_mask, aim_x, aim_y);
    stepProjectiles();
    stepEntities();
    const active_chunks = stepGrid();

    updateDynamicLights();
    sim_stats[1] = @floatFromInt(active_chunks);
    updateStats();
}

// ============================================================================
// Zig Unit Tests (run via `zig test wasm/sim.zig`)
// ============================================================================

fn clearTestWorld() void {
    rng_state = 0x12345678;
    tick_count = 0;
    step_clock = 1;
    event_count = 0;
    bolt_count = 0;
    for (0..CELL_COUNT) |i| {
        materials[i] = MAT_EMPTY;
        color_var[i] = 0;
        temp[i] = 0;
        charge[i] = 0;
        life[i] = 0;
        cell_clock[i] = 0;
    }
    for (0..entities.len) |i| entities[i] = 0.0;
    for (0..projectiles.len) |i| projectiles[i] = 0.0;
    wakeAllChunks();
}

fn stepGridOnly(ticks: usize) void {
    for (0..ticks) |_| {
        tick_count +%= 1;
        step_clock +%= 1;
        if (step_clock == 0) {
            for (0..CELL_COUNT) |i| cell_clock[i] = 0;
            step_clock = 1;
        }
        _ = stepGrid();
    }
}

test "sand falls under gravity and lands on stone floor" {
    const testing = @import("std").testing;
    clearTestWorld();
    // Place stone floor at y = 40
    for (10..30) |x| setCellInitial(x, 40, MAT_STONE);
    // Drop a grain of sand at (20, 20)
    setCellInitial(20, 20, MAT_SAND);

    stepGridOnly(30);

    try testing.expectEqual(MAT_EMPTY, materials[idx(20, 20)]);
    try testing.expectEqual(MAT_SAND, materials[idx(20, 39)]);
}

test "water spreads horizontally across a flat stone basin" {
    const testing = @import("std").testing;
    clearTestWorld();
    for (10..50) |x| setCellInitial(x, 60, MAT_STONE);
    // Build small vertical column of water at x=30
    for (48..60) |y| setCellInitial(30, y, MAT_WATER);

    stepGridOnly(25);

    // Water should have flattened horizontally so cells left and right of x=30 now contain water
    var spread_count: usize = 0;
    for (15..45) |x| {
        if (materials[idx(x, 59)] == MAT_WATER) spread_count += 1;
    }
    try testing.expect(spread_count >= 8);
}

test "oil floats above water due to density swap" {
    const testing = @import("std").testing;
    clearTestWorld();
    // Create narrow sealed tube x=20
    setCellInitial(19, 30, MAT_STONE);
    setCellInitial(21, 30, MAT_STONE);
    setCellInitial(19, 31, MAT_STONE);
    setCellInitial(21, 31, MAT_STONE);
    setCellInitial(19, 32, MAT_STONE);
    setCellInitial(20, 32, MAT_STONE);
    setCellInitial(21, 32, MAT_STONE);

    // Put water on top of oil
    setCellInitial(20, 30, MAT_WATER);
    setCellInitial(20, 31, MAT_OIL);

    stepGridOnly(5);

    try testing.expectEqual(MAT_OIL, materials[idx(20, 30)]);
    try testing.expectEqual(MAT_WATER, materials[idx(20, 31)]);
}

test "water + volt propagates electric charge across connected pool" {
    const testing = @import("std").testing;
    clearTestWorld();
    // Create a horizontal strip of connected water from x=40..70 at y=50
    for (40..70) |x| {
        setCellInitial(x, 50, MAT_WATER);
        setCellInitial(x, 51, MAT_STONE);
    }

    const ok = electrifyAt(42, 50, 255);
    try testing.expect(ok);
    // Charge should have propagated across the connected pool
    try testing.expect(charge[idx(42, 50)] > 100);
    try testing.expect(charge[idx(62, 50)] > 40);
}

test "fire ignites wood and oil into flames and smoke" {
    const testing = @import("std").testing;
    clearTestWorld();
    // Place wooden platform & oil pool next to fire
    for (20..36) |x| {
        setCellInitial(x, 80, MAT_STONE);
        setCellInitial(x, 79, MAT_WOOD);
    }
    for (24..32) |x| {
        setCellInitial(x, 78, MAT_OIL);
    }
    setCellInitial(27, 77, MAT_FIRE);
    temp[idx(27, 78)] = 220;
    temp[idx(27, 79)] = 220;

    stepGridOnly(35);

    var hot_or_burning: usize = 0;
    for (18..38) |x| {
        for (60..80) |y| {
            const m = materials[idx(x, y)];
            if (m == MAT_FIRE or m == MAT_SMOKE or m == MAT_EMBER or temp[idx(x, y)] > 100) {
                hot_or_burning += 1;
            }
        }
    }
    try testing.expect(hot_or_burning >= 6);
}

test "explosion carves a jagged stone crater and consumes gunpowder" {
    const testing = @import("std").testing;
    clearTestWorld();
    // Solid stone block from x=100..150, y=100..150 with embedded gunpowder pocket
    for (100..150) |x| {
        for (100..150) |y| {
            setCellInitial(x, y, MAT_STONE);
        }
    }
    for (122..129) |x| {
        for (122..129) |y| {
            setCellInitial(x, y, MAT_GUNPOWDER);
        }
    }

    explode(125.0, 125.0, 16, false);

    // Core should no longer be solid stone or gunpowder
    var carved: usize = 0;
    for (118..132) |x| {
        for (118..132) |y| {
            const m = materials[idx(x, y)];
            if (m != MAT_STONE and m != MAT_GUNPOWDER) carved += 1;
        }
    }
    try testing.expect(carved >= 120);
}

test "lava reacts with water to produce stone and steam" {
    const testing = @import("std").testing;
    clearTestWorld();
    for (50..60) |x| setCellInitial(x, 70, MAT_STONE);
    setCellInitial(55, 69, MAT_WATER);
    setCellInitial(55, 68, MAT_LAVA);

    stepGridOnly(3);

    var has_stone_or_steam = false;
    for (53..58) |x| {
        for (64..70) |y| {
            const m = materials[idx(x, y)];
            if (m == MAT_STONE or m == MAT_STEAM) has_stone_or_steam = true;
        }
    }
    try testing.expect(has_stone_or_steam);
}

test "acid corrodes stone into empty or steam" {
    const testing = @import("std").testing;
    clearTestWorld();
    for (60..70) |x| {
        setCellInitial(x, 80, MAT_STONE);
        setCellInitial(x, 81, MAT_BEDROCK);
    }
    for (62..68) |x| {
        for (76..80) |y| setCellInitial(x, y, MAT_ACID);
    }

    stepGridOnly(40);

    var corroded: usize = 0;
    for (60..70) |x| {
        if (materials[idx(x, 80)] != MAT_STONE) corroded += 1;
    }
    try testing.expect(corroded >= 2);
}

test "full cavern simulation runs 120 ticks with spell casts without panic" {
    const testing = @import("std").testing;
    initCavern(42);
    // Cast VOLT into the central water pool
    setActiveSpell(SPELL_VOLT);
    step(IN_CAST, 165.0, 200.0);
    // Walk right and jump, cast SPARK, BOMB, OIL
    for (0..40) |_| step(IN_RIGHT, 280.0, 175.0);
    setActiveSpell(SPELL_SPARK);
    step(IN_CAST, 300.0, 170.0);
    for (0..30) |_| step(0, 380.0, 190.0);
    setActiveSpell(SPELL_BOMB);
    step(IN_CAST, 390.0, 200.0);
    for (0..50) |_| step(0, 390.0, 200.0);
    try testing.expect(tick_count == 123);
    try testing.expect(player_state[0] > 94.0);
}

test "volt cast from spawn ledge clears ledge and electrifies central water pool and foes" {
    const testing = @import("std").testing;
    initCavern(1337);
    // Let player settle for 10 ticks at default spawn
    for (0..10) |_| step(0, 172.0, 205.0);
    const slime_hp_before = entities[0 * ENT_STRIDE + 5];
    const spider_hp_before = entities[1 * ENT_STRIDE + 5];

    // Cast VOLT straight from spawn aimed at central water pool (172, 205)
    setActiveSpell(SPELL_VOLT);
    step(IN_CAST, 172.0, 205.0);

    var saw_electrified = false;
    for (0..event_count) |ei| {
        if (events[ei * EVENT_STRIDE] == EVT_WATER_ELECTRIFIED) saw_electrified = true;
    }
    try testing.expect(saw_electrified);
    try testing.expect(bolt_count >= 10);
    try testing.expect(entities[0 * ENT_STRIDE + 5] < slime_hp_before or entities[1 * ENT_STRIDE + 5] < spider_hp_before);

    // Also verify walking left to x=84 still clears the mossy ledge when aiming into pool
    initCavern(1337);
    player_state[0] = 84.0;
    setActiveSpell(SPELL_VOLT);
    step(IN_CAST, 172.0, 205.0);
    var saw_electrified_back = false;
    for (0..event_count) |ei| {
        if (events[ei * EVENT_STRIDE] == EVT_WATER_ELECTRIFIED) saw_electrified_back = true;
    }
    try testing.expect(saw_electrified_back);
}

test "cavern stays calm for 180 ticks without premature oil or wood ignition" {
    const testing = @import("std").testing;
    initCavern(1337);
    for (0..180) |_| {
        step(0, 180.0, 195.0);
        for (0..event_count) |ei| {
            const code = events[ei * EVENT_STRIDE];
            try testing.expect(code != EVT_OIL_IGNITED);
            try testing.expect(code != EVT_WOOD_IGNITED);
        }
    }
    // Verify glossy black oil pool remains intact in x=351..378, y=135..145
    var oil_cells: usize = 0;
    for (350..379) |x| {
        for (134..146) |y| {
            if (materials[idx(x, y)] == MAT_OIL) oil_cells += 1;
        }
    }
    try testing.expect(oil_cells >= 180);
}

test "PROJ_SPARK hitting water converts water to steam while keeping stone and metal intact" {
    const testing = @import("std").testing;
    clearTestWorld();

    // Shallow basin floor of MAT_STONE + MAT_METAL pipe rim under/beside MAT_WATER
    fillRectMat(50, 101, 70, 105, MAT_STONE);
    fillRectMat(58, 98, 63, 101, MAT_METAL);
    fillRectMat(52, 99, 58, 101, MAT_WATER);
    fillRectMat(58, 97, 64, 98, MAT_WATER);

    var stone_before: usize = 0;
    var metal_before: usize = 0;
    for (45..75) |x| {
        for (92..108) |y| {
            const m = materials[idx(x, y)];
            if (m == MAT_STONE) stone_before += 1;
            if (m == MAT_METAL) metal_before += 1;
        }
    }

    // Fire PROJ_SPARK downward into the water right at the stone/metal junction
    spawnProjectile(PROJ_SPARK, 57.0, 96.0, 0.0, 4.2, 1.0, 0.0);
    stepProjectiles();

    try testing.expectEqual(@as(f32, 0.0), projectiles[7]);

    var stone_after: usize = 0;
    var metal_after: usize = 0;
    var steam_after: usize = 0;
    for (45..75) |x| {
        for (92..108) |y| {
            const m = materials[idx(x, y)];
            if (m == MAT_STONE) stone_after += 1;
            if (m == MAT_METAL) metal_after += 1;
            if (m == MAT_STEAM) steam_after += 1;
        }
    }

    try testing.expect(steam_after >= 6);
    try testing.expectEqual(stone_before, stone_after);
    try testing.expectEqual(metal_before, metal_after);
}

test "electrifyAt shocks enemy in connected pool without damaging enemy in disconnected water pool" {
    const testing = @import("std").testing;
    clearTestWorld();

    // Pool A (x=30..60, y=120..126) and Pool B (x=62..92, y=120..126) separated by stone wall at x=60..62
    fillRectMat(28, 126, 94, 130, MAT_STONE);
    fillRectMat(28, 118, 30, 126, MAT_STONE);
    fillRectMat(60, 116, 62, 126, MAT_STONE);
    fillRectMat(92, 118, 94, 126, MAT_STONE);
    fillRectMat(30, 120, 60, 126, MAT_WATER);
    fillRectMat(62, 120, 92, 126, MAT_WATER);

    // Enemy 0 in Pool A, Enemy 1 in disconnected Pool B
    spawnEntity(ENT_SLIME, 45.0, 125.0, 65.0, 1.0);
    spawnEntity(ENT_SLIME, 77.0, 125.0, 65.0, -1.0);

    const ok = electrifyAt(35, 122, 255);
    try testing.expect(ok);

    // Pool A enemy must be shocked; Pool B must stay uncharged and its enemy unharmed
    try testing.expect(entities[0 * ENT_STRIDE + 5] < 65.0);
    try testing.expectEqual(@as(u8, 0), charge[idx(77, 122)]);
    try testing.expectEqual(@as(f32, 65.0), entities[1 * ENT_STRIDE + 5]);
}

test "fast PROJ_SPARK collides with 2px-wide vertical MAT_WOOD barrier instead of tunneling" {
    const testing = @import("std").testing;
    clearTestWorld();

    // 2px-wide vertical wooden barrier at x=103..105
    fillRectMat(103, 80, 105, 120, MAT_WOOD);
    // Enemy behind the barrier that would be hit if spark tunneled past x=104
    spawnEntity(ENT_SPIDER, 112.0, 106.0, 75.0, -1.0);

    // Spawn fast PROJ_SPARK (vx = 5.2) just left of the 2px barrier
    spawnProjectile(PROJ_SPARK, 100.0, 100.0, 5.2, 0.0, 1.0, 0.0);
    stepProjectiles();

    // Must collide with the barrier on the first tick and never damage the spider behind it
    try testing.expectEqual(@as(f32, 0.0), projectiles[7]);
    try testing.expectEqual(@as(f32, 75.0), entities[0 * ENT_STRIDE + 5]);

    var heated_wood: usize = 0;
    for (103..105) |x| {
        for (95..106) |y| {
            if (materials[idx(x, y)] == MAT_WOOD and temp[idx(x, y)] >= 130) {
                heated_wood += 1;
            }
        }
    }
    try testing.expect(heated_wood > 0);
}
