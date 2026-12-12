import {
  BOLT_STRIDE,
  ENT,
  ENT_STRIDE,
  GRID_H,
  GRID_W,
  LIGHT_STRIDE,
  MAX_ENTITIES,
  MAX_LIGHTS,
  MAX_PROJ,
  PROJ,
  PROJ_STRIDE,
  type SandSim,
} from './wasm.ts';

const HALF_W = GRID_W / 2; // 240
const HALF_H = GRID_H / 2; // 136
const QUARTER_W = GRID_W / 4; // 120
const QUARTER_H = GRID_H / 4; // 68

// ============================================================================
// GLSL ES 3.00 Shaders
// ============================================================================

const FULLSCREEN_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

// Pass 1: Procedural Pixel Art Cellular Scene + Emissive Mask (MRT)
// Renders in simulation coordinates (gl_FragCoord.y == 0 is TOP of cavern!)
const SCENE_FRAG = `#version 300 es
precision highp float;

uniform sampler2D uMatTex;
uniform sampler2D uVarTex;
uniform sampler2D uTempTex;
uniform sampler2D uChargeTex;
uniform sampler2D uBgTex;
uniform float uTime;

layout(location = 0) out vec4 outScene;
layout(location = 1) out vec4 outEmit;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

int fetchMat(ivec2 p) {
  ivec2 c = clamp(p, ivec2(0), ivec2(${GRID_W - 1}, ${GRID_H - 1}));
  return int(floor(texelFetch(uMatTex, c, 0).r * 255.0 + 0.5));
}

bool isSolid(int m) {
  return m == 1 || m == 2 || m == 4 || m == 13 || m == 15;
}

vec3 shadeBackground(ivec2 p) {
  int bg = int(floor(texelFetch(uBgTex, p, 0).r * 255.0 + 0.5));
  vec2 fp = vec2(p);
  float n = hash21(floor(fp * 0.5));
  float gradY = fp.y / ${GRID_H}.0;

  // Base moody indigo cavern abyss
  vec3 col = mix(vec3(0.055, 0.075, 0.125), vec3(0.025, 0.035, 0.068), gradY);

  if (bg == 4) {
    // Distant cavern stalactite silhouettes
    float ridge = 0.5 + 0.5 * sin(fp.x * 0.14 + sin(fp.y * 0.06));
    col = mix(vec3(0.075, 0.095, 0.15), vec3(0.11, 0.135, 0.20), ridge * 0.65);
  } else if (bg == 1) {
    // Recessed cave rock wall
    col = vec3(0.095, 0.11, 0.15) * (0.86 + n * 0.26);
  } else if (bg == 2) {
    // Ancient dungeon brick masonry behind excavated chambers
    int row = p.y / 7;
    int shift = (row & 1) * 7;
    int bx = (p.x + shift) % 14;
    int by = p.y % 7;
    bool mortar = (bx == 0 || by == 0);
    float bVar = hash21(vec2(float((p.x + shift) / 14), float(row)));
    vec3 brick = mix(vec3(0.11, 0.125, 0.165), vec3(0.175, 0.185, 0.225), bVar);
    if (by == 1) brick *= 1.12;
    col = mortar ? vec3(0.048, 0.056, 0.08) : brick;
  } else if (bg == 3) {
    // Tall carved dungeon pillar with vertical shading
    float pxLocal = mod(fp.x, 18.0) / 18.0;
    float cyl = 1.0 - abs(pxLocal - 0.5) * 1.45;
    bool seam = (p.y % 12 == 0);
    col = mix(vec3(0.095, 0.11, 0.15), vec3(0.21, 0.225, 0.265), clamp(cyl, 0.0, 1.0));
    if (seam) col *= 0.65;
  }

  // Subtle ambient occlusion next to foreground solids
  int occ = 0;
  if (isSolid(fetchMat(p + ivec2(0, -2)))) occ++;
  if (isSolid(fetchMat(p + ivec2(0, 2)))) occ++;
  if (isSolid(fetchMat(p + ivec2(-2, 0)))) occ++;
  if (isSolid(fetchMat(p + ivec2(2, 0)))) occ++;
  col *= (1.0 - float(occ) * 0.14);

  return col;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int m = fetchMat(p);
  float cv = texelFetch(uVarTex, p, 0).r;
  float tp = texelFetch(uTempTex, p, 0).r;
  float q = texelFetch(uChargeTex, p, 0).r;
  vec2 fp = vec2(p);

  vec3 bgCol = shadeBackground(p);
  vec3 col = bgCol;
  vec3 emit = vec3(0.0);

  if (m == 0) {
    // Empty cavern air — check immediate fire/smoke neighbors for cohesive flame tongues & billowing smoke clouds
    int fN = 0;
    int sN = 0;
    float sHeat = 0.0;
    ivec2 offs[8] = ivec2[8](
      ivec2(0, -1), ivec2(0, 1), ivec2(-1, 0), ivec2(1, 0),
      ivec2(-1, -1), ivec2(1, -1), ivec2(-1, 1), ivec2(1, 1)
    );
    for (int k = 0; k < 8; k++) {
      ivec2 np = clamp(p + offs[k], ivec2(0), ivec2(${GRID_W - 1}, ${GRID_H - 1}));
      int nm = int(floor(texelFetch(uMatTex, np, 0).r * 255.0 + 0.5));
      if (nm == 8 || nm == 14) {
        fN++;
      } else if (nm == 9) {
        sN++;
        sHeat += texelFetch(uTempTex, np, 0).r;
      }
    }
    if (fN >= 2) {
      float fAmt = clamp(float(fN) * 0.22, 0.25, 0.85);
      vec3 outerFlame = vec3(0.92, 0.24, 0.04);
      col = mix(bgCol, outerFlame, fAmt);
      emit = outerFlame * (fAmt * 0.55);
    } else if (sN >= 2) {
      float avgH = sHeat / float(sN);
      float puff = clamp(float(sN) * 0.14, 0.24, 0.72);
      vec3 puffCol = mix(vec3(0.19, 0.18, 0.21), vec3(0.38, 0.33, 0.29), clamp(avgH * 1.4, 0.0, 1.0));
      col = mix(bgCol, puffCol, puff);
    }
    outScene = vec4(col, 1.0);
    outEmit = vec4(emit, 1.0);
    return;
  }

  int mUp = fetchMat(p + ivec2(0, -1));
  int mDown = fetchMat(p + ivec2(0, 1));
  int mLeft = fetchMat(p + ivec2(-1, 0));
  int mRight = fetchMat(p + ivec2(1, 0));

  if (m == 1) {
    // STONE / CARVED BRICK
    int row = p.y / 8;
    int shift = (row & 1) * 7;
    int bx = (p.x + shift) % 14;
    int by = p.y % 8;
    bool mortar = (bx == 0 || by == 0);
    float bHash = hash21(vec2(float((p.x + shift) / 14), float(row)));
    vec3 base = mix(vec3(0.28, 0.30, 0.34), vec3(0.45, 0.44, 0.46), bHash * 0.72 + cv * 0.28);
    // Warm sandstone tint on right ruin zone
    float rightZone = smoothstep(260.0, 420.0, fp.x);
    base = mix(base, base * vec3(1.10, 1.00, 0.88), rightZone);
    if (mortar) base *= 0.48;
    // Cracked organic crevices
    if (hash21(floor(fp * 0.35)) > 0.92) base *= 0.58;
    // Exposed top & side highlights
    if (mUp == 0 || mUp == 5) base = mix(base, vec3(0.68, 0.71, 0.75), 0.38);
    if (mDown == 0) base *= 0.72;
    if (mLeft == 0) base *= 1.08;
    if (mRight == 0) base *= 0.88;
    // Glowing scorch heat
    if (tp > 0.32) {
      float glow = smoothstep(0.32, 0.95, tp);
      vec3 hot = mix(vec3(0.85, 0.24, 0.04), vec3(1.0, 0.65, 0.16), glow);
      base = mix(base, hot, glow * 0.68);
      emit = hot * glow * 0.55;
    }
    col = base;
  } else if (m == 2) {
    // MOSS_STONE
    float tuft = hash21(fp);
    vec3 mossDark = vec3(0.15, 0.31, 0.11);
    vec3 mossMid = vec3(0.28, 0.50, 0.17);
    vec3 mossBright = vec3(0.49, 0.74, 0.24);
    col = mix(mossDark, mossMid, cv * 0.7 + tuft * 0.3);
    if (mUp == 0) col = mix(col, mossBright, 0.72);
    if (mDown == 0) col = mix(col, vec3(0.22, 0.44, 0.15), 0.5);
    if (tp > 0.3) col = mix(col, vec3(0.55, 0.28, 0.08), tp);
  } else if (m == 3) {
    // SAND / RUBBLE
    vec3 s1 = vec3(0.46, 0.40, 0.31);
    vec3 s2 = vec3(0.68, 0.59, 0.44);
    col = mix(s1, s2, cv);
    if (mUp == 0) col *= 1.15;
    if (tp > 0.4) {
      emit = vec3(0.95, 0.42, 0.08) * (tp - 0.4);
      col += emit * 0.5;
    }
  } else if (m == 4) {
    // WOOD (planks + grain + charring)
    float grain = sin(fp.x * 0.35 + fp.y * 0.75 + cv * 3.0) * 0.5 + 0.5;
    vec3 wood = mix(vec3(0.32, 0.19, 0.10), vec3(0.56, 0.35, 0.19), grain * 0.65 + cv * 0.35);
    if ((p.x + p.y) % 11 == 0) wood *= 0.74;
    if (mUp == 0) wood *= 1.16;
    if (tp > 0.25) {
      float charAmt = smoothstep(0.25, 0.7, tp);
      wood = mix(wood, vec3(0.11, 0.07, 0.06), charAmt);
      if (tp > 0.52) {
        float ember = smoothstep(0.52, 0.98, tp) * (0.7 + 0.3 * sin(uTime * 14.0 + cv * 18.0));
        vec3 ec = vec3(1.0, 0.45, 0.08) * ember;
        wood += ec;
        emit = ec * 0.85;
      }
    }
    col = wood;
  } else if (m == 5) {
    // WATER (translucent shimmering cerulean + readable localized electric arcs!)
    float ripple = sin(fp.x * 0.22 + uTime * 3.2 + fp.y * 0.15) * 0.5 + 0.5;
    float depth = clamp((fp.y - 170.0) / 72.0, 0.0, 1.0);
    vec3 waterCol = mix(vec3(0.14, 0.54, 0.74), vec3(0.07, 0.28, 0.46), depth);
    waterCol += vec3(0.05, 0.12, 0.16) * ripple;
    // Bright shimmering surface meniscus
    if (mUp == 0 || mUp == 10) {
      float foam = 0.6 + 0.4 * sin(fp.x * 0.45 - uTime * 5.0);
      waterCol = mix(waterCol, vec3(0.56, 0.90, 1.0), 0.62 * foam);
      emit += vec3(0.08, 0.26, 0.38) * foam;
    }
    col = mix(bgCol, waterCol, 0.72);
    // Electrified water: keep translucent dark cyan-blue so sharp white-cyan lightning arcs & foes pop!
    if (q > 0.08) {
      float spark = hash21(fp + floor(uTime * 24.0));
      float vein = smoothstep(0.92, 0.99, spark) * q;
      float surfRim = (mUp == 0) ? q * 0.55 : 0.0;
      vec3 cyanTint = vec3(0.16, 0.78, 0.96);
      col = mix(col, cyanTint, clamp(q * 0.26 + surfRim * 0.45, 0.0, 0.55));
      col = mix(col, vec3(0.92, 0.99, 1.0), vein * 0.85);
      emit += cyanTint * (q * 0.18 + surfRim * 0.45) + vec3(0.75, 0.98, 1.0) * (vein * 0.72);
    }
  } else if (m == 6) {
    // OIL (glossy pitch-black hydrocarbon with crisp specular sheen)
    vec3 oil = mix(vec3(0.025, 0.02, 0.022), vec3(0.075, 0.055, 0.045), cv);
    if (mUp == 0 || mUp == 8) {
      float sheen = 0.55 + 0.45 * sin(fp.x * 0.34 + uTime * 2.4);
      oil += vec3(0.28, 0.22, 0.18) * sheen;
    }
    if (tp > 0.35) {
      float ign = smoothstep(0.35, 0.95, tp);
      vec3 glow = vec3(0.98, 0.38, 0.06) * ign;
      oil += glow * 0.8;
      emit = glow * 0.72;
    }
    col = oil;
  } else if (m == 7) {
    // LAVA (deep molten orange-red magma with hot golden inner core veins)
    float wave = sin(fp.y * 0.24 - uTime * 5.8 + cv * 4.5) * 0.5 + 0.5;
    float vein = sin(fp.x * 0.42 + fp.y * 0.18 - uTime * 4.4) * 0.5 + 0.5;
    float core = clamp(wave * 0.55 + vein * 0.45, 0.0, 1.0);
    float hotStreak = pow(core, 2.7);
    vec3 cCrust = vec3(0.58, 0.09, 0.02);
    vec3 cMagma = vec3(0.96, 0.32, 0.03);
    vec3 cCore = vec3(1.0, 0.84, 0.30);
    col = mix(cCrust, cMagma, smoothstep(0.05, 0.75, core));
    col = mix(col, cCore, hotStreak * 0.85);
    emit = col * 0.56 + cCore * (hotStreak * 0.42);
  } else if (m == 8) {
    // FIRE (cohesive layered flames: golden-yellow core -> fiery orange body -> crimson tips)
    int fPeers = 0;
    if (mUp == 8) fPeers++;
    if (mDown == 8 || mDown == 4 || mDown == 6) fPeers++;
    if (mLeft == 8) fPeers++;
    if (mRight == 8) fPeers++;
    float flk = hash21(fp + floor(uTime * 18.0));
    float density = clamp(float(fPeers) * 0.25 + tp * 0.35 + flk * 0.18 - 0.15, 0.0, 1.0);
    vec3 fTip = vec3(0.84, 0.16, 0.03);
    vec3 fMid = vec3(1.0, 0.46, 0.05);
    vec3 fCore = vec3(1.0, 0.90, 0.42);
    col = density < 0.55 ? mix(fTip, fMid, density / 0.55) : mix(fMid, fCore, (density - 0.55) / 0.45);
    emit = col * mix(0.48, 0.86, density);
  } else if (m == 9) {
    // SMOKE (sculpted billowing warm-lit pixel clouds)
    int sPeers = 0;
    if (mUp == 9) sPeers++;
    if (mDown == 9) sPeers++;
    if (mLeft == 9) sPeers++;
    if (mRight == 9) sPeers++;
    float dens = float(sPeers) * 0.25;
    vec3 crown = vec3(0.18, 0.17, 0.20);
    vec3 body = vec3(0.34, 0.30, 0.28);
    vec3 underlit = vec3(0.56, 0.42, 0.30);
    vec3 smokeCol = mix(crown, body, clamp(dens * 0.75 + cv * 0.35, 0.0, 1.0));
    // Underside of smoke clouds catches warm fire/lava light
    float warmBias = smoothstep(0.20, 0.65, tp) * (mDown == 0 || mDown == 8 ? 1.0 : 0.6);
    smokeCol = mix(smokeCol, underlit, warmBias * 0.68);
    col = mix(bgCol, smokeCol, mix(0.66, 0.90, dens));
  } else if (m == 10) {
    // STEAM
    vec3 st = mix(vec3(0.58, 0.72, 0.80), vec3(0.84, 0.93, 0.98), cv);
    col = mix(bgCol, st, 0.58);
  } else if (m == 11) {
    // GUNPOWDER
    vec3 gp = mix(vec3(0.14, 0.13, 0.16), vec3(0.28, 0.26, 0.30), cv);
    if (cv > 0.88) gp += vec3(0.16, 0.13, 0.05);
    col = gp;
  } else if (m == 12) {
    // ACID (glowing corrosive emerald)
    float bub = 0.5 + 0.5 * sin(fp.x * 0.4 + fp.y * 0.3 - uTime * 8.0 + cv * 6.0);
    col = mix(vec3(0.18, 0.72, 0.12), vec3(0.65, 1.0, 0.32), bub);
    emit = col * 0.85;
  } else if (m == 13) {
    // METAL (riveted dark dungeon iron)
    float band = 0.5 + 0.5 * sin(fp.y * 0.42);
    vec3 met = mix(vec3(0.18, 0.21, 0.27), vec3(0.38, 0.43, 0.51), band * 0.65 + cv * 0.25);
    if ((p.x % 8 == 0) && (p.y % 6 == 0)) met *= 1.25;
    if (mUp == 0) met *= 1.18;
    if (tp > 0.22) {
      float hot = smoothstep(0.22, 0.85, tp);
      vec3 glow = vec3(1.0, 0.40, 0.06) * hot;
      met = mix(met, glow, hot * 0.72);
      emit += glow * 0.75;
    }
    if (q > 0.08) {
      vec3 ec = vec3(0.45, 0.95, 1.0) * q;
      met += ec * 0.85;
      emit += ec;
    }
    col = met;
  } else if (m == 14) {
    // EMBER
    float flk = 0.7 + 0.3 * sin(uTime * 18.0 + cv * 15.0);
    col = mix(vec3(1.0, 0.35, 0.06), vec3(1.0, 0.92, 0.45), flk);
    emit = col * 1.15;
  } else if (m == 15) {
    // BEDROCK frame
    int row = p.y / 6;
    bool seam = ((p.x + (row & 1) * 6) % 12 == 0) || (p.y % 6 == 0);
    col = seam ? vec3(0.08, 0.10, 0.14) : mix(vec3(0.13, 0.16, 0.22), vec3(0.19, 0.22, 0.29), cv);
  }

  outScene = vec4(col, 1.0);
  outEmit = vec4(emit, 1.0);
}
`;

// Pass 2: Pixel Sprites & Branching Lightning Quads (MRT to sceneTex + emitTex)
const SPRITE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aColor;
layout(location = 2) in float aEmit;

out vec4 vColor;
out float vEmit;

void main() {
  vec2 ndc = vec2((aPos.x / ${GRID_W}.0) * 2.0 - 1.0, (aPos.y / ${GRID_H}.0) * 2.0 - 1.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vColor = aColor;
  vEmit = aEmit;
}
`;

const SPRITE_FRAG = `#version 300 es
precision highp float;
in vec4 vColor;
in float vEmit;
layout(location = 0) out vec4 outScene;
layout(location = 1) out vec4 outEmit;
void main() {
  outScene = vColor;
  outEmit = vec4(vColor.rgb * vEmit, vColor.a);
}
`;

// Pass 3A: 2D Dynamic Raymarched Shadow-Occluded Lighting (240x136)
const LIGHT_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
uniform sampler2D uMatTex;
uniform int uLightCount;
uniform vec4 uLightPosRad[${MAX_LIGHTS}];
uniform vec3 uLightCol[${MAX_LIGHTS}];

out vec4 outLight;

bool blocksLight(vec2 simPos) {
  ivec2 ip = clamp(ivec2(simPos), ivec2(0), ivec2(${GRID_W - 1}, ${GRID_H - 1}));
  int m = int(floor(texelFetch(uMatTex, ip, 0).r * 255.0 + 0.5));
  return m == 1 || m == 2 || m == 4 || m == 13 || m == 15;
}

void main() {
  vec2 pos = vUv * vec2(${GRID_W}.0, ${GRID_H}.0);
  vec3 totalLight = vec3(0.0);

  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec2 lpos = uLightPosRad[i].xy;
    float rad = uLightPosRad[i].z;
    vec2 diff = lpos - pos;
    float dist = length(diff);
    if (dist > rad) continue;

    float normD = dist / rad;
    float atten = pow(1.0 - normD, 1.85);

    // 2D shadow raymarch (10 samples) allowing gentle rim penetration into walls
    float vis = 1.0;
    if (dist > 5.0) {
      vec2 stepVec = diff / 10.0;
      vec2 sampleP = pos + stepVec * 0.65;
      float blocked = 0.0;
      for (int s = 0; s < 9; s++) {
        if (blocksLight(sampleP)) {
          blocked += 1.0;
          if (blocked >= 2.0) break;
        }
        sampleP += stepVec;
      }
      // 0 hits = full light; 1 hit = soft rim glow; 2+ hits = deep cavern shadow
      vis = (blocked < 0.5) ? 1.0 : ((blocked < 1.5) ? 0.42 : 0.10);
    }

    totalLight += uLightCol[i] * atten * vis;
  }

  outLight = vec4(min(totalLight, vec3(2.8)), 1.0);
}
`;

// Pass 3B: Separable 9-tap Gaussian Blur for Velvet Emissive Bloom
const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 outColor;

void main() {
  vec3 sum = texture(uTex, vUv).rgb * 0.227027;
  sum += texture(uTex, vUv + uDir * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv - uDir * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv + uDir * 3.230769).rgb * 0.070270;
  sum += texture(uTex, vUv - uDir * 3.230769).rgb * 0.070270;
  outColor = vec4(sum, 1.0);
}
`;

// Pass 4: Final Composite (Crisp NEAREST Pixel Art + Occluded 2D Lighting + Multi-Tier Bloom)
const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSceneTex;
uniform sampler2D uEmitTex;
uniform sampler2D uLightTex;
uniform sampler2D uBloomTightTex;
uniform sampler2D uBloomWideTex;
uniform vec2 uShakeUv;

out vec4 fragColor;

void main() {
  // Flip Y once here so sim y=0 is at the TOP of the browser viewport
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y) + uShakeUv;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    fragColor = vec4(0.02, 0.025, 0.04, 1.0);
    return;
  }

  vec3 scene = texture(uSceneTex, uv).rgb;
  vec3 emit = texture(uEmitTex, uv).rgb;
  vec3 light = texture(uLightTex, uv).rgb;
  vec3 bloomTight = texture(uBloomTightTex, uv).rgb;
  vec3 bloomWide = texture(uBloomWideTex, uv).rgb;

  // Ambient subterranean moonlight/cavern bounce + dynamic shadow-occluded light
  vec3 ambient = vec3(0.24, 0.28, 0.36);
  vec3 lit = scene * (ambient + light * 1.55);

  // Add blazing self-emissive pixels + balanced warm/cyan additive bloom
  vec3 hdr = lit + emit * 0.80 + bloomTight * 0.40 + bloomWide * 0.46;

  // Subtle atmospheric cavern vignette
  vec2 vigP = vUv * 2.0 - 1.0;
  float vig = 1.0 - dot(vigP * vec2(0.55, 0.65), vigP * vec2(0.55, 0.65)) * 0.34;
  hdr *= clamp(vig, 0.68, 1.0);

  // Crisp filmic tone curve preserving saturated electric cyan & molten lava whites
  vec3 mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14);
  fragColor = vec4(clamp(mapped, 0.0, 1.0), 1.0);
}
`;

// ============================================================================
// WebGL2 Helper Utilities
// ============================================================================

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('Failed to create WebGL2 shader');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile error:\n${log}`);
  }
  return sh;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to create WebGL2 program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link error:\n${log}`);
  }
  return prog;
}

function createR8Texture(gl: WebGL2RenderingContext, w: number, h: number): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  return tex;
}

function createColorTexture(gl: WebGL2RenderingContext, w: number, h: number, filter: number): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  return tex;
}

function createFbo(gl: WebGL2RenderingContext, textures: WebGLTexture[]): WebGLFramebuffer {
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  const attachments: number[] = [];
  for (let i = 0; i < textures.length; i++) {
    const att = gl.COLOR_ATTACHMENT0 + i;
    gl.framebufferTexture2D(gl.FRAMEBUFFER, att, gl.TEXTURE_2D, textures[i], 0);
    attachments.push(att);
  }
  gl.drawBuffers(attachments);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error(`Framebuffer incomplete: 0x${status.toString(16)}`);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return fb;
}

// ============================================================================
// Renderer Class
// ============================================================================

const MAX_SPRITE_VERTS = 16384;
const VERT_FLOATS = 7; // x, y, r, g, b, a, emit

export interface CursorOverlay {
  x: number;
  y: number;
  sandbox: boolean;
  brushRadius: number;
  activeSpell: number;
}

export class SandRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly emptyVao: WebGLVertexArrayObject;

  // Programs
  private readonly sceneProg: WebGLProgram;
  private readonly spriteProg: WebGLProgram;
  private readonly lightProg: WebGLProgram;
  private readonly blurProg: WebGLProgram;
  private readonly compositeProg: WebGLProgram;

  // Sim data textures (zero-copy uploads from WASM)
  private readonly matTex: WebGLTexture;
  private readonly varTex: WebGLTexture;
  private readonly tempTex: WebGLTexture;
  private readonly chargeTex: WebGLTexture;
  private readonly bgTex: WebGLTexture;

  // Render targets
  private readonly sceneTex: WebGLTexture;
  private readonly emitTex: WebGLTexture;
  private readonly sceneFbo: WebGLFramebuffer;

  private readonly lightTex: WebGLTexture;
  private readonly lightFbo: WebGLFramebuffer;

  private readonly bloomATex: WebGLTexture;
  private readonly bloomAFbo: WebGLFramebuffer;
  private readonly bloomBTex: WebGLTexture;
  private readonly bloomBFbo: WebGLFramebuffer;

  private readonly wideATex: WebGLTexture;
  private readonly wideAFbo: WebGLFramebuffer;
  private readonly wideBTex: WebGLTexture;
  private readonly wideBFbo: WebGLFramebuffer;

  // Sprite / Lightning batch buffer
  private readonly spriteVao: WebGLVertexArrayObject;
  private readonly spriteVbo: WebGLBuffer;
  private readonly vertData = new Float32Array(MAX_SPRITE_VERTS * VERT_FLOATS);
  private vertCount = 0;

  // Uniform scratch buffers
  private readonly lightPosRad = new Float32Array(MAX_LIGHTS * 4);
  private readonly lightCol = new Float32Array(MAX_LIGHTS * 3);

  // Cached uniform locations
  private readonly uSceneTime: WebGLUniformLocation | null;
  private readonly uLightCount: WebGLUniformLocation | null;
  private readonly uLightPosRad: WebGLUniformLocation | null;
  private readonly uLightCol: WebGLUniformLocation | null;
  private readonly uBlurDir: WebGLUniformLocation | null;
  private readonly uShakeUv: WebGLUniformLocation | null;
  private forceUpload = true;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is required to run SandCore.');
    }
    this.gl = gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    this.emptyVao = gl.createVertexArray()!;

    // Compile shader programs
    this.sceneProg = linkProgram(gl, FULLSCREEN_VERT, SCENE_FRAG);
    this.spriteProg = linkProgram(gl, SPRITE_VERT, SPRITE_FRAG);
    this.lightProg = linkProgram(gl, FULLSCREEN_VERT, LIGHT_FRAG);
    this.blurProg = linkProgram(gl, FULLSCREEN_VERT, BLUR_FRAG);
    this.compositeProg = linkProgram(gl, FULLSCREEN_VERT, COMPOSITE_FRAG);

    // Sim R8 textures
    this.matTex = createR8Texture(gl, GRID_W, GRID_H);
    this.varTex = createR8Texture(gl, GRID_W, GRID_H);
    this.tempTex = createR8Texture(gl, GRID_W, GRID_H);
    this.chargeTex = createR8Texture(gl, GRID_W, GRID_H);
    this.bgTex = createR8Texture(gl, GRID_W, GRID_H);

    // Offscreen FBOs
    this.sceneTex = createColorTexture(gl, GRID_W, GRID_H, gl.NEAREST);
    this.emitTex = createColorTexture(gl, GRID_W, GRID_H, gl.LINEAR);
    this.sceneFbo = createFbo(gl, [this.sceneTex, this.emitTex]);

    this.lightTex = createColorTexture(gl, HALF_W, HALF_H, gl.LINEAR);
    this.lightFbo = createFbo(gl, [this.lightTex]);

    this.bloomATex = createColorTexture(gl, HALF_W, HALF_H, gl.LINEAR);
    this.bloomAFbo = createFbo(gl, [this.bloomATex]);
    this.bloomBTex = createColorTexture(gl, HALF_W, HALF_H, gl.LINEAR);
    this.bloomBFbo = createFbo(gl, [this.bloomBTex]);

    this.wideATex = createColorTexture(gl, QUARTER_W, QUARTER_H, gl.LINEAR);
    this.wideAFbo = createFbo(gl, [this.wideATex]);
    this.wideBTex = createColorTexture(gl, QUARTER_W, QUARTER_H, gl.LINEAR);
    this.wideBFbo = createFbo(gl, [this.wideBTex]);

    // Sprite batch VAO + VBO
    this.spriteVao = gl.createVertexArray()!;
    this.spriteVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.spriteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertData.byteLength, gl.DYNAMIC_DRAW);
    const stride = VERT_FLOATS * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 24);
    gl.bindVertexArray(null);

    // Static sampler bindings
    gl.useProgram(this.sceneProg);
    gl.uniform1i(gl.getUniformLocation(this.sceneProg, 'uMatTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.sceneProg, 'uVarTex'), 1);
    gl.uniform1i(gl.getUniformLocation(this.sceneProg, 'uTempTex'), 2);
    gl.uniform1i(gl.getUniformLocation(this.sceneProg, 'uChargeTex'), 3);
    gl.uniform1i(gl.getUniformLocation(this.sceneProg, 'uBgTex'), 4);
    this.uSceneTime = gl.getUniformLocation(this.sceneProg, 'uTime');

    gl.useProgram(this.lightProg);
    gl.uniform1i(gl.getUniformLocation(this.lightProg, 'uMatTex'), 0);
    this.uLightCount = gl.getUniformLocation(this.lightProg, 'uLightCount');
    this.uLightPosRad = gl.getUniformLocation(this.lightProg, 'uLightPosRad');
    this.uLightCol = gl.getUniformLocation(this.lightProg, 'uLightCol');

    gl.useProgram(this.blurProg);
    gl.uniform1i(gl.getUniformLocation(this.blurProg, 'uTex'), 0);
    this.uBlurDir = gl.getUniformLocation(this.blurProg, 'uDir');

    gl.useProgram(this.compositeProg);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uSceneTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uEmitTex'), 1);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uLightTex'), 2);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uBloomTightTex'), 3);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uBloomWideTex'), 4);
    this.uShakeUv = gl.getUniformLocation(this.compositeProg, 'uShakeUv');
  }

  uploadStaticBackground(sim: SandSim): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID_W, GRID_H, gl.RED, gl.UNSIGNED_BYTE, sim.bgWall);
    this.forceUpload = true;
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const targetW = Math.max(GRID_W, Math.round(rect.width * dpr));
    const targetH = Math.max(GRID_H, Math.round(rect.height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  // --- Pixel-Exact Geometry Batchers ---

  private pushVert(x: number, y: number, r: number, g: number, b: number, a: number, emit: number): void {
    if (this.vertCount >= MAX_SPRITE_VERTS) return;
    const o = this.vertCount * VERT_FLOATS;
    this.vertData[o + 0] = x;
    this.vertData[o + 1] = y;
    this.vertData[o + 2] = r;
    this.vertData[o + 3] = g;
    this.vertData[o + 4] = b;
    this.vertData[o + 5] = a;
    this.vertData[o + 6] = emit;
    this.vertCount++;
  }

  private pushRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a = 1, emit = 0): void {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = x0 + Math.max(1, Math.round(w));
    const y1 = y0 + Math.max(1, Math.round(h));
    this.pushVert(x0, y0, r, g, b, a, emit);
    this.pushVert(x1, y0, r, g, b, a, emit);
    this.pushVert(x1, y1, r, g, b, a, emit);
    this.pushVert(x0, y0, r, g, b, a, emit);
    this.pushVert(x1, y1, r, g, b, a, emit);
    this.pushVert(x0, y1, r, g, b, a, emit);
  }

  private pushLineQuad(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    halfThick: number,
    r: number,
    g: number,
    b: number,
    a: number,
    emit: number,
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.1) return;
    const nx = (-dy / len) * halfThick;
    const ny = (dx / len) * halfThick;
    this.pushVert(x0 - nx, y0 - ny, r, g, b, a, emit);
    this.pushVert(x0 + nx, y0 + ny, r, g, b, a, emit);
    this.pushVert(x1 + nx, y1 + ny, r, g, b, a, emit);
    this.pushVert(x0 - nx, y0 - ny, r, g, b, a, emit);
    this.pushVert(x1 + nx, y1 + ny, r, g, b, a, emit);
    this.pushVert(x1 - nx, y1 - ny, r, g, b, a, emit);
  }

  private buildSpritesAndBolts(sim: SandSim, timeSec: number, cursor: CursorOverlay): void {
    this.vertCount = 0;

    // 1. Entities (Slime, Mechanical Spider, Powder Barrel, Arcane Relic)
    const ents = sim.entities;
    for (let slot = 0; slot < MAX_ENTITIES; slot++) {
      const b = slot * ENT_STRIDE;
      const et = ents[b + 0];
      if (et === ENT.NONE) continue;
      const x = Math.round(ents[b + 1]);
      const y = Math.round(ents[b + 2]);
      const vy = ents[b + 4];
      const timer = ents[b + 8];
      const hurt = ents[b + 9] > 0;
      const facing = ents[b + 10] >= 0 ? 1 : -1;

      if (et === ENT.SLIME) {
        // Translucent glowing emerald pixel slime with squash & stretch
        const squash = Math.abs(vy) > 0.35 ? -1 : Math.round(Math.sin(timeSec * 5.0 + slot) * 0.6);
        const w = 13 + squash;
        const h = 10 - squash;
        const ox = x - Math.floor(w / 2);
        const oy = y - h;
        const r = hurt ? 0.85 : 0.14;
        const g = hurt ? 0.98 : 0.86;
        const bl = hurt ? 1.0 : 0.36;
        const em = hurt ? 1.15 : 0.45;
        // Outer translucent body
        this.pushRect(ox + 1, oy + 2, w - 2, h - 2, r * 0.55, g * 0.65, bl * 0.65, 0.88, em * 0.5);
        this.pushRect(ox + 2, oy + 1, w - 4, h - 1, r, g, bl, 0.86, em);
        this.pushRect(ox + 3, oy, w - 6, 2, r * 1.1, g * 1.1, bl * 1.1, 0.9, em);
        // Glossy specular highlight
        this.pushRect(ox + 3, oy + 2, 3, 2, 0.78, 1.0, 0.84, 0.95, 0.85);
        // Inner core & dark mouth/eyes
        const ex = ox + Math.floor(w / 2) + facing;
        this.pushRect(ex - 3, oy + 4, 2, 2, 0.04, 0.14, 0.08, 1.0, 0);
        this.pushRect(ex + 1, oy + 4, 2, 2, 0.04, 0.14, 0.08, 1.0, 0);
        this.pushRect(ex - 3, oy + 4, 1, 1, 0.85, 1.0, 0.9, 1.0, 0.9);
        this.pushRect(ex + 1, oy + 4, 1, 1, 0.85, 1.0, 0.9, 1.0, 0.9);
        this.pushRect(ex - 1, oy + 7, 3, 1, 0.05, 0.22, 0.10, 0.9, 0);
      } else if (et === ENT.SPIDER) {
        // Mechanical bronze/iron spider with animated scuttling legs
        const legBob = Math.sin(timeSec * 16.0 + slot * 2.0) > 0 ? 1 : 0;
        const cr = hurt ? 0.55 : 0.68;
        const cg = hurt ? 0.96 : 0.58;
        const cb = hurt ? 1.0 : 0.36;
        const em = hurt ? 1.2 : 0.0;
        // 4 articulated dark-bronze legs (left & right pairs)
        this.pushRect(x - 7, y - 5 + legBob, 3, 1, 0.34, 0.28, 0.22, 1, em * 0.5);
        this.pushRect(x - 8, y - 4 + legBob, 1, 4 - legBob, 0.28, 0.22, 0.18, 1, em * 0.5);
        this.pushRect(x - 5, y - 4 + (1 - legBob), 2, 4, 0.42, 0.34, 0.25, 1, em * 0.5);
        this.pushRect(x + 4, y - 5 + (1 - legBob), 3, 1, 0.34, 0.28, 0.22, 1, em * 0.5);
        this.pushRect(x + 7, y - 4 + (1 - legBob), 1, 4 - (1 - legBob), 0.28, 0.22, 0.18, 1, em * 0.5);
        this.pushRect(x + 3, y - 4 + legBob, 2, 4, 0.42, 0.34, 0.25, 1, em * 0.5);
        // Carapace dome
        this.pushRect(x - 4, y - 9, 8, 5, cr, cg, cb, 1, em);
        this.pushRect(x - 3, y - 10, 6, 1, cr * 1.15, cg * 1.15, cb * 1.1, 1, em);
        this.pushRect(x - 4, y - 5, 8, 1, 0.25, 0.22, 0.20, 1, 0);
        // Glowing pale optic eye
        const eyeX = x + (facing > 0 ? 1 : -3);
        this.pushRect(eyeX, y - 8, 2, 2, 0.92, 0.98, 1.0, 1, 1.0);
      } else if (et === ENT.BARREL) {
        // Wooden oak powder barrel with dark iron bands & fuse glow
        const ox = x - 6;
        const oy = y - 13;
        const flash = hurt ? 0.45 : 0.0;
        // Oak stave silhouette
        this.pushRect(ox + 1, oy, 10, 13, 0.48 + flash, 0.27, 0.13, 1, flash);
        this.pushRect(ox, oy + 2, 12, 9, 0.58 + flash, 0.33, 0.16, 1, flash);
        // Vertical stave shading lines
        this.pushRect(ox + 2, oy + 1, 1, 11, 0.34, 0.18, 0.09, 1, 0);
        this.pushRect(ox + 5, oy + 1, 2, 11, 0.72 + flash, 0.44, 0.22, 1, flash * 0.5);
        this.pushRect(ox + 9, oy + 1, 1, 11, 0.34, 0.18, 0.09, 1, 0);
        // Top & bottom iron hoops
        this.pushRect(ox, oy + 2, 12, 2, 0.20, 0.22, 0.26, 1, 0);
        this.pushRect(ox, oy + 9, 12, 2, 0.20, 0.22, 0.26, 1, 0);
        // Bright explosive hazard emblem pixel in center
        this.pushRect(ox + 5, oy + 5, 2, 3, 0.95, 0.45, 0.12, 1, 0.55);
        // Sputtering fuse spark when damaged
        if (ents[b + 5] < ents[b + 6] - 1) {
          const sp = Math.sin(timeSec * 30.0) > 0 ? 1 : 0;
          this.pushRect(x - 1 + sp, oy - 2, 2, 2, 1.0, 0.88, 0.3, 1, 1.4);
        }
      } else if (et === ENT.RELIC) {
        // Floating golden Arcane Core Relic in lower treasure vault
        const bob = Math.round(Math.sin(timer * 3.5) * 2.0);
        const ry = y - 8 + bob;
        // Pedestal shadow glow
        this.pushRect(x - 4, y - 2, 8, 2, 0.52, 0.42, 0.22, 1, 0.2);
        // Diamond golden rune crystal
        this.pushRect(x - 1, ry - 5, 2, 10, 1.0, 0.92, 0.52, 1, 1.35);
        this.pushRect(x - 3, ry - 3, 6, 6, 0.98, 0.76, 0.22, 1, 1.1);
        this.pushRect(x - 4, ry - 1, 8, 2, 0.85, 0.58, 0.14, 1, 0.95);
        this.pushRect(x - 1, ry - 2, 2, 3, 1.0, 1.0, 0.86, 1, 1.5);
        // Orbiting pixel sparkles
        const orbX = x + Math.round(Math.cos(timer * 4.2) * 7.0);
        const orbY = ry + Math.round(Math.sin(timer * 4.2) * 4.0);
        this.pushRect(orbX, orbY, 1, 1, 1.0, 0.95, 0.65, 1, 1.4);
      }
    }

    // 2. Hooded Pixel Alchemist (Dark pointed wizard hood & cloak + tall raised diagonal staff)
    const p = sim.player;
    if (p[4] > 0) {
      const px = Math.round(p[0]);
      const py = Math.round(p[1]);
      const facing = p[7] >= 0 ? 1 : -1;
      const hurtBlink = p[6] > 0 && Math.floor(timeSec * 24) % 2 === 0;
      const walkStep = Math.abs(p[2]) > 0.15 ? Math.round(Math.sin(p[14] * 1.4)) : 0;
      const spell = Math.round(p[12]);

      const cDarkR = hurtBlink ? 0.65 : 0.11;
      const cDarkG = hurtBlink ? 0.22 : 0.14;
      const cDarkB = hurtBlink ? 0.24 : 0.21;
      const cMidR = hurtBlink ? 0.88 : 0.18;
      const cMidG = hurtBlink ? 0.32 : 0.22;
      const cMidB = hurtBlink ? 0.32 : 0.31;

      // Boots
      this.pushRect(px - 3 + walkStep, py - 2, 2, 2, 0.11, 0.08, 0.09, 1, 0);
      this.pushRect(px + 1 - walkStep, py - 2, 2, 2, 0.11, 0.08, 0.09, 1, 0);
      // Dark flared wizard cloak & flowing back hem
      this.pushRect(px - 4 - (facing > 0 ? 1 : 0), py - 5, 10, 3, cDarkR, cDarkG, cDarkB, 1, 0);
      this.pushRect(px - 4, py - 10, 8, 6, cMidR, cMidG, cMidB, 1, 0);
      // Subtle muted teal-slate inner tunic & shoulder rim
      this.pushRect(px - 2, py - 9, 4, 6, 0.17, 0.28, 0.30, 1, 0);
      this.pushRect(px - 3, py - 10, 6, 1, cMidR * 1.35, cMidG * 1.35, cMidB * 1.35, 1, 0);
      // Extended sleeve holding staff
      this.pushRect(px + (facing > 0 ? 2 : -5), py - 10, 3, 2, cMidR, cMidG, cMidB, 1, 0);
      // Pointed dark wizard hood curving back cleanly (17px tall silhouette!)
      this.pushRect(px - 4, py - 15, 8, 5, cDarkR, cDarkG, cDarkB, 1, 0);
      this.pushRect(px - 3, py - 16, 6, 2, cMidR, cMidG, cMidB, 1, 0);
      this.pushRect(px + (facing > 0 ? -4 : 1), py - 17, 3, 2, cDarkR, cDarkG, cDarkB, 1, 0);
      this.pushRect(px + (facing > 0 ? -5 : 3), py - 16, 2, 2, cDarkR, cDarkG, cDarkB, 1, 0);
      // Deep black void inside hood + crisp glowing pinprick eyes
      const faceX = px + (facing > 0 ? -1 : -3);
      this.pushRect(faceX, py - 14, 4, 4, 0.015, 0.015, 0.025, 1, 0);
      this.pushRect(faceX + (facing > 0 ? 1 : 0), py - 13, 1, 1, 0.90, 0.98, 1.0, 1, 0.95);
      this.pushRect(faceX + (facing > 0 ? 3 : 2), py - 13, 1, 1, 0.90, 0.98, 1.0, 1, 0.95);

      // Tall Raised Diagonal Arcane Staff (exact sync with Zig getWandTip()!)
      const shoulderX = px + facing * 3.0;
      const shoulderY = py - 14.0;
      let adx = p[8] - shoulderX;
      let ady = p[9] - shoulderY;
      const ad = Math.hypot(adx, ady) || 1;
      adx /= ad;
      ady /= ad;

      const tipX = px + facing * 5.0 + adx * 6.0;
      const tipY = Math.min(py - 13.0, shoulderY - 1.5 + ady * 5.0);
      const buttX = px + facing * 1.5;
      const buttY = py - 3.5;
      this.pushLineQuad(buttX, buttY, tipX, tipY, 0.72, 0.48, 0.31, 0.17, 1.0, 0.0);

      // Faceted glowing spell crystal atop the tall staff
      let cr = 0.36;
      let cg = 0.94;
      let cb = 1.0;
      if (spell === 1) {
        cr = 1.0;
        cg = 0.56;
        cb = 0.12;
      } else if (spell === 2) {
        cr = 1.0;
        cg = 0.36;
        cb = 0.16;
      } else if (spell === 3) {
        cr = 1.0;
        cg = 0.80;
        cb = 0.30;
      }
      this.pushRect(tipX - 1.5, tipY - 2.0, 3, 4, cr, cg, cb, 1.0, 1.15);
      this.pushRect(tipX - 2.0, tipY - 1.0, 4, 2, cr * 0.85, cg * 0.92, cb, 0.92, 0.9);
      this.pushRect(tipX - 0.5, tipY - 1.0, 1, 2, 1.0, 1.0, 1.0, 1.0, 1.4);
    }

    // 3. Projectiles (Firebolt, Bouncing Bomb, Oil Flask, Flying Debris)
    const projs = sim.projectiles;
    for (let slot = 0; slot < MAX_PROJ; slot++) {
      const b = slot * PROJ_STRIDE;
      if (projs[b + 7] === 0) continue;
      const pt = projs[b + 0];
      const x = projs[b + 1];
      const y = projs[b + 2];

      if (pt === PROJ.SPARK) {
        this.pushRect(x - 2, y - 2, 4, 4, 1.0, 0.52, 0.08, 1.0, 1.3);
        this.pushRect(x - 1, y - 1, 2, 2, 1.0, 0.97, 0.72, 1.0, 1.6);
      } else if (pt === PROJ.BOMB) {
        this.pushRect(x - 3, y - 3, 6, 6, 0.16, 0.18, 0.24, 1.0, 0);
        this.pushRect(x - 2, y - 2, 2, 2, 0.45, 0.48, 0.58, 1.0, 0);
        // Blinking lit fuse spark
        const fuseBlink = Math.sin(timeSec * 36 + slot) > 0;
        this.pushRect(x + 1, y - 5, 2, 2, 1.0, fuseBlink ? 0.95 : 0.45, 0.15, 1.0, 1.45);
      } else if (pt === PROJ.OIL_FLASK) {
        this.pushRect(x - 2, y - 2, 4, 5, 0.58, 0.74, 0.84, 0.92, 0.15);
        this.pushRect(x - 1, y, 2, 2, 0.16, 0.11, 0.08, 1.0, 0);
        this.pushRect(x - 1, y - 3, 2, 1, 0.76, 0.54, 0.30, 1.0, 0);
      } else if (pt === PROJ.DEBRIS) {
        const hot = projs[b + 6] > 0.5;
        if (hot) {
          this.pushRect(x - 1, y - 1, 3, 3, 1.0, 0.56, 0.14, 1.0, 1.2);
        } else {
          this.pushRect(x - 1, y - 1, 3, 3, 0.45, 0.43, 0.41, 1.0, 0.1);
        }
      }
    }

    // 4. Branching Cyan-White Lightning Bolts!
    const boltCount = Math.min(128, Math.floor(sim.stats[4]));
    const bolts = sim.bolts;
    for (let i = 0; i < boltCount; i++) {
      const b = i * BOLT_STRIDE;
      const x0 = bolts[b + 0];
      const y0 = bolts[b + 1];
      const x1 = bolts[b + 2];
      const y1 = bolts[b + 3];
      const inten = bolts[b + 4];
      const thick = bolts[b + 5];
      // Electric cyan outer glow + razor-sharp white-cyan core
      this.pushLineQuad(x0, y0, x1, y1, thick * 1.05, 0.16, 0.84, 1.0, inten * 0.72, 1.25 * inten);
      this.pushLineQuad(x0, y0, x1, y1, thick * 0.46, 0.96, 1.0, 1.0, inten, 1.55 * inten);
    }

    // 5. Crisp Pixel Reticle / Sandbox Brush Ring
    if (cursor.x >= 0 && cursor.y >= 0 && cursor.x < GRID_W && cursor.y < GRID_H) {
      if (cursor.sandbox) {
        const r = cursor.brushRadius;
        const segs = Math.max(12, r * 4);
        for (let s = 0; s < segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          const rx = Math.round(cursor.x + Math.cos(a) * r);
          const ry = Math.round(cursor.y + Math.sin(a) * r);
          this.pushRect(rx, ry, 1, 1, 0.72, 1.0, 0.58, 0.85, 0.55);
        }
      } else {
        const cx = Math.round(cursor.x);
        const cy = Math.round(cursor.y);
        let r = 0.52;
        let g = 0.95;
        let b = 1.0;
        if (cursor.activeSpell === 1) {
          r = 1.0;
          g = 0.65;
          b = 0.2;
        } else if (cursor.activeSpell === 2) {
          r = 1.0;
          g = 0.42;
          b = 0.28;
        } else if (cursor.activeSpell === 3) {
          r = 1.0;
          g = 0.85;
          b = 0.35;
        }
        this.pushRect(cx - 4, cy, 2, 1, r, g, b, 0.8, 0.5);
        this.pushRect(cx + 3, cy, 2, 1, r, g, b, 0.8, 0.5);
        this.pushRect(cx, cy - 4, 1, 2, r, g, b, 0.8, 0.5);
        this.pushRect(cx, cy + 3, 1, 2, r, g, b, 0.8, 0.5);
      }
    }
  }

  render(sim: SandSim, timeSec: number, cursor: CursorOverlay, gridDirty = true): void {
    const gl = this.gl;
    const uploadCells = gridDirty || this.forceUpload;
    this.forceUpload = false;

    // 0. Zero-copy upload of WASM cell buffers via texSubImage2D (skipped on render-only 120Hz+ frames)
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.matTex);
    if (uploadCells) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID_W, GRID_H, gl.RED, gl.UNSIGNED_BYTE, sim.materials);
    }

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.varTex);
    if (uploadCells) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID_W, GRID_H, gl.RED, gl.UNSIGNED_BYTE, sim.colorVar);
    }

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.tempTex);
    if (uploadCells) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID_W, GRID_H, gl.RED, gl.UNSIGNED_BYTE, sim.temp);
    }

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.chargeTex);
    if (uploadCells) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID_W, GRID_H, gl.RED, gl.UNSIGNED_BYTE, sim.charge);
    }

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);

    // 1. Pass 1: Cellular Scene + Emissive Mask (480x272 MRT)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    gl.viewport(0, 0, GRID_W, GRID_H);
    gl.disable(gl.BLEND);
    gl.useProgram(this.sceneProg);
    gl.uniform1f(this.uSceneTime, timeSec);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Pass 2: Pixel Sprites & Branching Lightning onto same 480x272 MRT
    this.buildSpritesAndBolts(sim, timeSec, cursor);
    if (this.vertCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.spriteProg);
      gl.bindVertexArray(this.spriteVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.vertData.subarray(0, this.vertCount * VERT_FLOATS));
      gl.drawArrays(gl.TRIANGLES, 0, this.vertCount);
      gl.disable(gl.BLEND);
    }

    // 3A. Pass 3A: 2D Dynamic Raymarched Shadow-Occluded Lighting (240x136)
    const lightCount = Math.min(MAX_LIGHTS, Math.floor(sim.stats[5]));
    const lBuf = sim.lights;
    for (let i = 0; i < lightCount; i++) {
      const lb = i * LIGHT_STRIDE;
      this.lightPosRad[i * 4 + 0] = lBuf[lb + 0];
      this.lightPosRad[i * 4 + 1] = lBuf[lb + 1];
      this.lightPosRad[i * 4 + 2] = lBuf[lb + 5];
      this.lightPosRad[i * 4 + 3] = 0;
      this.lightCol[i * 3 + 0] = lBuf[lb + 2];
      this.lightCol[i * 3 + 1] = lBuf[lb + 3];
      this.lightCol[i * 3 + 2] = lBuf[lb + 4];
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lightFbo);
    gl.viewport(0, 0, HALF_W, HALF_H);
    gl.useProgram(this.lightProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.matTex);
    gl.uniform1i(this.uLightCount, lightCount);
    gl.uniform4fv(this.uLightPosRad, this.lightPosRad);
    gl.uniform3fv(this.uLightCol, this.lightCol);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 3B. Pass 3B: Two-tier Separable Bloom (Half-Res Tight + Quarter-Res Wide)
    gl.useProgram(this.blurProg);
    gl.activeTexture(gl.TEXTURE0);

    // Tight bloom H: emitTex -> bloomBFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomBFbo);
    gl.viewport(0, 0, HALF_W, HALF_H);
    gl.bindTexture(gl.TEXTURE_2D, this.emitTex);
    gl.uniform2f(this.uBlurDir, 1.35 / HALF_W, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Tight bloom V: bloomBTex -> bloomAFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomAFbo);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomBTex);
    gl.uniform2f(this.uBlurDir, 0, 1.35 / HALF_H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Wide bloom H: bloomATex -> wideBFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.wideBFbo);
    gl.viewport(0, 0, QUARTER_W, QUARTER_H);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomATex);
    gl.uniform2f(this.uBlurDir, 2.2 / QUARTER_W, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Wide bloom V: wideBTex -> wideAFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.wideAFbo);
    gl.bindTexture(gl.TEXTURE_2D, this.wideBTex);
    gl.uniform2f(this.uBlurDir, 0, 2.2 / QUARTER_H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 4. Pass 4: Final Composite to Browser Canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.compositeProg);

    const shake = sim.stats[2];
    let sx = 0;
    let sy = 0;
    if (shake > 0.05) {
      sx = (Math.sin(timeSec * 83.0) * shake) / GRID_W;
      sy = (Math.cos(timeSec * 97.0) * shake) / GRID_H;
    }
    gl.uniform2f(this.uShakeUv, sx, sy);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.emitTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.lightTex);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomATex);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.wideATex);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
