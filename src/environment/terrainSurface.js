import * as THREE from 'three';
import { sampleSableTerrain } from './sableTerrainData.js';
import rockData from './assets/sable_rock_placement.json';
import { DENSE_SAND_METRES, DENSE_SAND_PARS } from './denseSandMaterial.js';

import sandDiffuseUrl from './assets/terrain/dense_sand_diff_1k.jpg';
import sandNormalUrl from './assets/terrain/dense_sand_nor_gl_1k.jpg';
import sandArmUrl from './assets/terrain/dense_sand_arm_1k.jpg';
import gravelDiffuseUrl from './assets/terrain/gravelly_sand_diff_1k.jpg';
import gravelNormalUrl from './assets/terrain/gravelly_sand_nor_gl_1k.jpg';
import gravelArmUrl from './assets/terrain/gravelly_sand_arm_1k.jpg';
import dirtDiffuseUrl from './assets/terrain/dirt_diff_1k.jpg';
import dirtNormalUrl from './assets/terrain/dirt_nor_gl_1k.jpg';
import dirtArmUrl from './assets/terrain/dirt_arm_1k.jpg';
import rockDiffuseUrl from './assets/terrain/worn_rock_natural_01_diff_1k.jpg';
import rockNormalUrl from './assets/terrain/worn_rock_natural_01_nor_gl_1k.jpg';
import rockArmUrl from './assets/terrain/worn_rock_natural_01_arm_1k.jpg';

export const rockTextureUrls = {
  diffuse: rockDiffuseUrl,
  normal: rockNormalUrl,
  arm: rockArmUrl,
  sandDiffuse: sandDiffuseUrl,
};

// Linear-space mean colours. Detail is divided by these values so that the
// authored terrain colour stays in place and the texture adds surface detail.
const MEAN_COLOR = {
  sand: new THREE.Vector3(0.2935, 0.2184, 0.1268),
  gravel: new THREE.Vector3(0.2912, 0.1614, 0.0758),
  dirt: new THREE.Vector3(0.1260, 0.0858, 0.0492),
  rock: new THREE.Vector3(0.3968, 0.2761, 0.1449),
};

const MASK_SIZE = 2048;

export function createRockInfluenceTexture(bounds, placements = rockData.placements) {
  const data = new Uint8Array(MASK_SIZE * MASK_SIZE * 4);
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  const metresPerPixelX = spanX / MASK_SIZE;
  const metresPerPixelZ = spanZ / MASK_SIZE;

  for (const placement of placements) {
    const radius = Math.max(0.35, placement.scale * (placement.type === 'stones' ? 0.7 : 1.05));
    const sandReach = radius + Math.max(0.45, placement.scale * 0.9);
    const gravelReach = radius + Math.max(0.8, placement.scale * 1.8);
    const reach = gravelReach;
    const minX = Math.max(0, Math.floor((placement.x - reach - bounds.minX) / metresPerPixelX));
    const maxX = Math.min(MASK_SIZE - 1, Math.ceil((placement.x + reach - bounds.minX) / metresPerPixelX));
    const minZ = Math.max(0, Math.floor((placement.z - reach - bounds.minZ) / metresPerPixelZ));
    const maxZ = Math.min(MASK_SIZE - 1, Math.ceil((placement.z + reach - bounds.minZ) / metresPerPixelZ));
    const strength = placement.type === 'stones' ? 0.45 : 1;

    for (let pz = minZ; pz <= maxZ; pz += 1) {
      const z = bounds.minZ + (pz + 0.5) * metresPerPixelZ;
      for (let px = minX; px <= maxX; px += 1) {
        const x = bounds.minX + (px + 0.5) * metresPerPixelX;
        const distance = Math.hypot(x - placement.x, z - placement.z);
        if (distance > reach) continue;
        const sand = (1 - THREE.MathUtils.smoothstep(distance, radius * 0.55, sandReach)) * strength;
        const gravel = (1 - THREE.MathUtils.smoothstep(distance, radius * 0.7, gravelReach))
          * THREE.MathUtils.smoothstep(distance, radius * 0.25, radius * 0.8)
          * strength;
        // Contact shading darkens the ground directly beside the rock.
        const contact = (1 - THREE.MathUtils.smoothstep(distance, radius * 0.75, radius + Math.max(0.25, placement.scale * 0.45)))
          * strength;
        const index = (pz * MASK_SIZE + px) * 4;
        data[index] = Math.max(data[index], Math.round(THREE.MathUtils.clamp(sand, 0, 1) * 255));
        data[index + 1] = Math.max(data[index + 1], Math.round(THREE.MathUtils.clamp(gravel, 0, 1) * 255));
        data[index + 2] = Math.max(data[index + 2], Math.round(THREE.MathUtils.clamp(contact, 0, 1) * 255));
        data[index + 3] = 255;
      }
    }
  }

  const texture = new THREE.DataTexture(data, MASK_SIZE, MASK_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.flipY = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function addTerrainSurfaceAttributes(geometry) {
  const position = geometry.attributes.position;
  const surface = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    surface[i * 4] = sampleSableTerrain(x, z, 1);
    surface[i * 4 + 1] = sampleSableTerrain(x, z, 2);
    surface[i * 4 + 2] = sampleSableTerrain(x, z, 3);
    surface[i * 4 + 3] = sampleSableTerrain(x, z, 4);
  }
  geometry.setAttribute('terrainSurface', new THREE.BufferAttribute(surface, 4));
}

async function loadTexture(loader, url, srgb, anisotropy) {
  const texture = await loader.loadAsync(url);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function imagePixels(image, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, size, size);
  return context.getImageData(0, 0, size, size).data;
}

function textureArray(images, size, srgb, anisotropy) {
  const data = new Uint8Array(size * size * 4 * images.length);
  images.forEach((image, layer) => {
    data.set(imagePixels(image, size), layer * size * size * 4);
  });
  const texture = new THREE.DataArrayTexture(data, size, size, images.length);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export async function loadTerrainDetailTextures(anisotropy = 8) {
  const loader = new THREE.TextureLoader();
  const order = ['sand', 'gravel', 'dirt', 'rock'];
  const sets = {
    sand: [sandDiffuseUrl, sandNormalUrl, sandArmUrl],
    gravel: [gravelDiffuseUrl, gravelNormalUrl, gravelArmUrl],
    dirt: [dirtDiffuseUrl, dirtNormalUrl, dirtArmUrl],
    rock: [rockDiffuseUrl, rockNormalUrl, rockArmUrl],
  };
  const loaded = {};
  await Promise.all(order.map(async (name) => {
    const [diffuse, normal, arm] = sets[name];
    const [map, normalMap, armMap] = await Promise.all([
      loadTexture(loader, diffuse, true, anisotropy),
      loadTexture(loader, normal, false, anisotropy),
      loadTexture(loader, arm, false, anisotropy),
    ]);
    loaded[name] = { map, normalMap, armMap };
  }));
  const size = 1024;
  // Texture arrays keep the four surface materials within the texture-unit limit.
  const arrays = {
    color: textureArray(order.map((name) => loaded[name].map.image), size, true, anisotropy),
    normal: textureArray(order.map((name) => loaded[name].normalMap.image), size, false, anisotropy),
    arm: textureArray(order.map((name) => loaded[name].armMap.image), size, false, anisotropy),
  };
  for (const name of order) {
    loaded[name].map.dispose();
    loaded[name].normalMap.dispose();
    loaded[name].armMap.dispose();
  }
  return { ...loaded, arrays };
}

const VERTEX_PARS = /* glsl */ `
attribute vec4 terrainSurface;
varying vec3 vTerrainWorld;
varying vec3 vTerrainWorldNormal;
varying vec4 vTerrainSurface;
varying vec2 vTerrainUv;
`;

const VERTEX_BODY = /* glsl */ `
vTerrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
vTerrainSurface = terrainSurface;
vTerrainUv = uv;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2DArray detailColorArray;
uniform sampler2DArray detailNormalArray;
uniform sampler2DArray detailArmArray;
uniform sampler2D rockInfluenceMap;
uniform vec3 sandMean;
uniform vec3 gravelMean;
uniform vec3 dirtMean;
uniform vec3 rockMean;
uniform float detailReady;
${DENSE_SAND_PARS}

varying vec3 vTerrainWorld;
varying vec3 vTerrainWorldNormal;
varying vec4 vTerrainSurface;
varying vec2 vTerrainUv;

float terrainHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float terrainNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(terrainHash(i), terrainHash(i + vec2(1.0, 0.0)), u.x),
    mix(terrainHash(i + vec2(0.0, 1.0)), terrainHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

vec3 triWeights(vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0));
  return w / max(w.x + w.y + w.z, 1e-4);
}

vec3 hexNormal(float layer, vec2 uv, float strength);

vec3 triNormal(float layer, vec3 p, vec3 n, vec3 w, float scale, float strength) {
  vec3 ty = hexNormal(layer, p.xz * scale, strength);
  vec3 tx = ty;
  vec3 tz = ty;
  if (w.y <= 0.82) {
    tx = hexNormal(layer, p.zy * scale, strength);
    tz = hexNormal(layer, p.xy * scale, strength);
  }
  tx.xy *= strength;
  ty.xy *= strength;
  tz.xy *= strength;
  tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x);
  ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y);
  tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
  return normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
}

vec2 rotateUv(vec2 uv, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y);
}

vec2 terrainHash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

void hexGrid(vec2 uv, out vec3 weights, out vec2 v1, out vec2 v2, out vec2 v3) {
  uv *= 3.4641016;
  const mat2 toSkewed = mat2(1.0, 0.0, -0.57735027, 1.15470054);
  vec2 skewed = toSkewed * uv;
  vec2 base = floor(skewed);
  vec3 temp = vec3(fract(skewed), 0.0);
  temp.z = 1.0 - temp.x - temp.y;
  if (temp.z > 0.0) {
    weights = vec3(temp.z, temp.y, temp.x);
    v1 = base;
    v2 = base + vec2(0.0, 1.0);
    v3 = base + vec2(1.0, 0.0);
  } else {
    weights = vec3(-temp.z, 1.0 - temp.y, 1.0 - temp.x);
    v1 = base + vec2(1.0, 1.0);
    v2 = base + vec2(1.0, 0.0);
    v3 = base + vec2(0.0, 1.0);
  }
  weights = pow(weights, vec3(5.0));
  weights /= max(weights.x + weights.y + weights.z, 1e-4);
}

mat2 hexRotation(vec2 vertex) {
  float angle = terrainHash2(vertex).x * 6.2831853;
  float c = cos(angle);
  float s = sin(angle);
  return mat2(c, -s, s, c);
}

vec2 hexUv(vec2 uv, vec2 vertex, mat2 rotation) {
  return rotation * uv + terrainHash2(vertex + 17.0);
}

vec3 hexColor(sampler2DArray tex, float layer, vec2 uv) {
  vec3 weights = vec3(1.0, 0.0, 0.0);
  vec2 v1 = vec2(0.0);
  vec2 v2 = vec2(0.0);
  vec2 v3 = vec2(0.0);
  hexGrid(uv * 0.23, weights, v1, v2, v3);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  mat2 r1 = hexRotation(v1);
  mat2 r2 = hexRotation(v2);
  mat2 r3 = hexRotation(v3);
  vec3 c1 = textureGrad(tex, vec3(hexUv(uv, v1, r1), layer), r1 * dx, r1 * dy).rgb;
  vec3 c2 = textureGrad(tex, vec3(hexUv(uv, v2, r2), layer), r2 * dx, r2 * dy).rgb;
  vec3 c3 = textureGrad(tex, vec3(hexUv(uv, v3, r3), layer), r3 * dx, r3 * dy).rgb;
  return c1 * weights.x + c2 * weights.y + c3 * weights.z;
}

vec3 hexNormal(float layer, vec2 uv, float strength) {
  vec3 weights = vec3(1.0, 0.0, 0.0);
  vec2 v1 = vec2(0.0);
  vec2 v2 = vec2(0.0);
  vec2 v3 = vec2(0.0);
  hexGrid(uv * 0.23, weights, v1, v2, v3);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  mat2 r1 = hexRotation(v1);
  mat2 r2 = hexRotation(v2);
  mat2 r3 = hexRotation(v3);
  vec3 n1 = textureGrad(detailNormalArray, vec3(hexUv(uv, v1, r1), layer), r1 * dx, r1 * dy).xyz * 2.0 - 1.0;
  vec3 n2 = textureGrad(detailNormalArray, vec3(hexUv(uv, v2, r2), layer), r2 * dx, r2 * dy).xyz * 2.0 - 1.0;
  vec3 n3 = textureGrad(detailNormalArray, vec3(hexUv(uv, v3, r3), layer), r3 * dx, r3 * dy).xyz * 2.0 - 1.0;
  n1.xy = transpose(r1) * n1.xy;
  n2.xy = transpose(r2) * n2.xy;
  n3.xy = transpose(r3) * n3.xy;
  vec3 n = n1 * weights.x + n2 * weights.y + n3 * weights.z;
  n.xy *= strength;
  return normalize(n);
}

vec3 sampleTriColor(sampler2DArray tex, float layer, vec3 p, vec3 w, float scale) {
  vec3 result = hexColor(tex, layer, p.xz * scale);
  if (w.y <= 0.82) {
    result = hexColor(tex, layer, p.zy * scale) * w.x
      + result * w.y
      + hexColor(tex, layer, p.xy * scale) * w.z;
  }
  return result;
}

vec3 antiTileColor(float layer, vec3 p, vec3 w, float scale, float blend) {
  return sampleTriColor(detailColorArray, layer, p, w, scale);
}

float luminanceOf(vec3 color) {
  return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

struct TerrainLayers {
  vec4 weights;
  vec3 color;
  vec3 normal;
  float roughness;
  float ao;
  float ripple;
};

TerrainLayers terrainLayers;

vec4 terrainWeights() {
  float dirt = clamp(vTerrainSurface.x, 0.0, 1.0);
  float stone = clamp(vTerrainSurface.y, 0.0, 1.0);
  float deposit = clamp(vTerrainSurface.z, 0.0, 1.0);
  float slope = 1.0 - clamp(vTerrainWorldNormal.y, 0.0, 1.0);
  vec2 influence = texture2D(rockInfluenceMap, vTerrainUv).rg;
  float patchNoise = terrainNoise(vTerrainWorld.xz * 0.045);

  // Stone values below 0.5 are open, gently sloped ground. Dunes and flats there stay pure Dense Sand.
  float stoneRock = smoothstep(0.5, 0.8, stone + (patchNoise - 0.5) * 0.1) * 0.95;
  float rock = clamp(max(stoneRock, smoothstep(0.32, 0.62, slope + (patchNoise - 0.5) * 0.12)), 0.0, 1.0);
  // Gravel appears only in authored washes and close to rocks.
  float gravel = clamp(max(deposit * 0.75, influence.y * 0.35), 0.0, 1.0);
  float packed = dirt;
  float sand = 1.0;

  rock *= 1.0 - packed * 0.85;
  gravel *= (1.0 - rock) * (1.0 - packed * 0.7);
  sand *= (1.0 - rock) * (1.0 - gravel) * (1.0 - packed);
  packed *= (1.0 - rock);

  vec4 weights = vec4(sand, gravel, packed, rock);
  return weights / max(weights.x + weights.y + weights.z + weights.w, 1e-4);
}

void computeTerrainLayers(vec3 baseWorldNormal) {
  vec3 p = vTerrainWorld;
  vec3 n = normalize(baseWorldNormal);
  vec3 w = triWeights(n);
  vec4 weights = terrainWeights();
  float macro = terrainNoise(p.xz * 0.021) * 0.65 + terrainNoise(p.xz * 0.083 + 4.7) * 0.35;
  float sunSand = smoothstep(0.38, 0.74, terrainNoise(p.xz * 0.016 + 2.4));
  float tileBlend = smoothstep(0.25, 0.75, macro) * 0.55;

  vec3 sandColor = antiTileColor(0.0, p, w, 0.45454545454545453, tileBlend) / sandMean;
  vec3 gravelColor = antiTileColor(1.0, p, w, 0.4, tileBlend) / gravelMean;
  vec3 dirtColor = antiTileColor(2.0, p, w, 0.4166666666666667, tileBlend) / dirtMean;
  vec3 rockColor = sampleTriColor(detailColorArray, 3.0, p, w, 0.35714285714285715) / rockMean;

  vec3 detail = sandColor * weights.x + gravelColor * weights.y + dirtColor * weights.z + rockColor * weights.w;
  float detailLuma = luminanceOf(detail);
  detail = mix(vec3(detailLuma), detail, 0.45);
  detail = clamp(detail, vec3(0.45), vec3(1.65));

  vec2 influence = texture2D(rockInfluenceMap, vTerrainUv).rg;
  float accumulation = influence.x * (1.0 - weights.w) * (1.0 - weights.z * 0.6);
  detail *= 1.0 + accumulation * 0.10;
  detail *= 0.90 + macro * 0.18;
  vec3 sandTone = mix(vec3(0.90, 0.82, 0.70), vec3(1.08, 1.02, 0.92), sunSand);
  detail *= mix(vec3(1.0), sandTone, weights.x * 0.55);
  detail *= mix(1.0, 0.88, weights.z * 0.4);

  vec3 sandN = triNormal(0.0, p, n, w, 0.45454545454545453, 0.75);
  vec3 gravelN = triNormal(1.0, p, n, w, 0.4, 1.0);
  vec3 dirtN = triNormal(2.0, p, n, w, 0.4166666666666667, 0.8);
  vec3 rockN = triNormal(3.0, p, n, w, 0.35714285714285715, 1.0);
  vec3 detailNormal = normalize(sandN * weights.x + gravelN * weights.y + dirtN * weights.z + rockN * weights.w);

  vec3 sandArm = sampleTriColor(detailArmArray, 0.0, p, w, 0.45454545454545453);
  vec3 gravelArm = sampleTriColor(detailArmArray, 1.0, p, w, 0.4);
  vec3 dirtArm = sampleTriColor(detailArmArray, 2.0, p, w, 0.4166666666666667);
  vec3 rockArm = sampleTriColor(detailArmArray, 3.0, p, w, 0.35714285714285715);
  vec3 arm = sandArm * weights.x + gravelArm * weights.y + dirtArm * weights.z + rockArm * weights.w;

  terrainLayers.weights = weights;
  terrainLayers.color = detail;
  terrainLayers.normal = detailNormal;
  terrainLayers.roughness = arm.g;
  terrainLayers.ao = arm.r;
  terrainLayers.ripple = weights.x * (1.0 - influence.y * 0.5);
}
`;

const COLOR_BODY = /* glsl */ `
if (detailReady > 0.5) {
  vec3 baseWorldNormal = normalize(vTerrainWorldNormal);
  computeTerrainLayers(baseWorldNormal);
  diffuseColor.rgb *= terrainLayers.color;
  if (denseSandReady > 0.5) {
    vec3 denseWeights = denseSandTriWeights(normalize(vTerrainWorldNormal));
    vec3 denseColor = denseSandTriRgb(denseSandMap, vTerrainWorld, denseWeights);
    diffuseColor.rgb = mix(diffuseColor.rgb, denseColor, terrainLayers.weights.x);
  }
}
`;

const ROUGHNESS_BODY = /* glsl */ `
if (detailReady > 0.5) {
  roughnessFactor = clamp(mix(roughnessFactor, terrainLayers.roughness, 0.72), 0.55, 1.0);
  if (denseSandReady > 0.5) {
    vec3 denseWeights = denseSandTriWeights(normalize(vTerrainWorldNormal));
    float denseRough = denseSandTriRgb(denseSandRoughnessMap, vTerrainWorld, denseWeights).g;
    roughnessFactor = mix(roughnessFactor, denseRough, terrainLayers.weights.x);
  }
}
`;

const NORMAL_BODY = /* glsl */ `
if (detailReady > 0.5) {
  vec3 currentWorld = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  vec3 detailWorld = terrainLayers.normal;

  // Wind ripples on loose sand. Noise bends the ripple lines so that they do not form a regular grid.
  vec2 wind = normalize(vec2(0.82, 0.57));
  vec2 rp = vTerrainWorld.xz;
  float warp = (terrainNoise(rp * 0.18) - 0.5) * 5.0 + (terrainNoise(rp * 0.71 + 3.0) - 0.5) * 1.2;
  float ripplePhase = dot(rp, wind) * 7.5 + warp;
  float rippleSlope = cos(ripplePhase) * 0.16 * terrainLayers.ripple;
  float rippleMask = smoothstep(0.35, 0.7, terrainNoise(rp * 0.035 + 8.0));
  rippleSlope *= rippleMask;
  vec2 across = wind;
  detailWorld = normalize(detailWorld + vec3(across.x, 0.0, across.y) * rippleSlope);

  float distanceFade = 1.0 - smoothstep(35.0, 140.0, length(vViewPosition));
  float normalStrength = mix(0.35, 0.9, distanceFade);
  vec3 blended = normalize(mix(currentWorld, normalize(currentWorld + (detailWorld - normalize(vTerrainWorldNormal)) * 1.0), normalStrength));
  if (denseSandReady > 0.5) {
    vec3 denseNormal = denseSandTriNormal(vTerrainWorld, normalize(vTerrainWorldNormal), denseSandTriWeights(normalize(vTerrainWorldNormal)));
    blended = normalize(mix(blended, denseNormal, terrainLayers.weights.x));
  }
  normal = normalize((viewMatrix * vec4(blended, 0.0)).xyz);
}
`;

const AO_BODY = /* glsl */ `
if (detailReady > 0.5) {
  float detailAo = mix(1.0, terrainLayers.ao, 0.65);
  float contactShade = 1.0 - texture2D(rockInfluenceMap, vTerrainUv).b * 0.32;
  if (denseSandReady > 0.5) {
    vec3 denseWeights = denseSandTriWeights(normalize(vTerrainWorldNormal));
    float denseAo = denseSandTriRgb(denseSandAoMap, vTerrainWorld, denseWeights).r;
    detailAo = mix(detailAo, denseAo, terrainLayers.weights.x);
  }
  reflectedLight.indirectDiffuse *= detailAo * contactShade;
  reflectedLight.directDiffuse *= mix(1.0, contactShade, 0.6);
}
`;

function denseSandFallbackTexture() {
  const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

export function applyTerrainSurfaceMaterial(material, textures, influenceTexture, denseSand = null) {
  const fallback = denseSand ? null : denseSandFallbackTexture();
  const uniforms = {
    detailColorArray: { value: textures.arrays.color },
    detailNormalArray: { value: textures.arrays.normal },
    detailArmArray: { value: textures.arrays.arm },
    rockInfluenceMap: { value: influenceTexture },
    sandMean: { value: MEAN_COLOR.sand },
    gravelMean: { value: MEAN_COLOR.gravel },
    dirtMean: { value: MEAN_COLOR.dirt },
    rockMean: { value: MEAN_COLOR.rock },
    detailReady: { value: 1 },
    denseSandMap: { value: denseSand?.map ?? fallback },
    denseSandNormalMap: { value: denseSand?.normalMap ?? fallback },
    denseSandRoughnessMap: { value: denseSand?.roughnessMap ?? fallback },
    denseSandAoMap: { value: denseSand?.aoMap ?? fallback },
    denseSandReady: { value: denseSand ? 1 : 0 },
    denseSandScale: { value: 1 / DENSE_SAND_METRES },
  };

  material.userData.terrainSurface = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${COLOR_BODY}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${ROUGHNESS_BODY}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${NORMAL_BODY}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${AO_BODY}`);
  };
  material.customProgramCacheKey = () => 'sable-terrain-surface-v6';
  material.needsUpdate = true;
}