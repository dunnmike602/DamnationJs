import * as THREE from 'three';

/** Poly Haven Dense Sand reference width. One texture tile covers this many metres. */
export const DENSE_SAND_METRES = 1.8;

const TEXTURE_ROOT = `${import.meta.env.BASE_URL}textures/Dense%20Sand/`;

function configureTexture(texture, srgb) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.flipY = false;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

let denseSandTexturesPromise = null;

export async function loadDenseSandTextures() {
  if (!denseSandTexturesPromise) {
    denseSandTexturesPromise = loadDenseSandTexturesUncached().catch((error) => {
      denseSandTexturesPromise = null;
      throw error;
    });
  }
  return denseSandTexturesPromise;
}

async function loadDenseSandTexturesUncached() {
  const imageLoader = new THREE.TextureLoader();
  const [map, normalMap, roughnessMap, aoMap, displacementMap] = await Promise.all([
    imageLoader.loadAsync(`${TEXTURE_ROOT}dense_sand_diff_2k.jpg`),
    imageLoader.loadAsync(`${TEXTURE_ROOT}dense_sand_nor_gl_2k.png`),
    imageLoader.loadAsync(`${TEXTURE_ROOT}dense_sand_rough_2k.png`),
    imageLoader.loadAsync(`${TEXTURE_ROOT}dense_sand_ao_2k.jpg`),
    imageLoader.loadAsync(`${TEXTURE_ROOT}dense_sand_disp_2k.png`),
  ]);
  const textures = {
    map: configureTexture(map, true),
    normalMap: configureTexture(normalMap, false),
    roughnessMap: configureTexture(roughnessMap, false),
    aoMap: configureTexture(aoMap, false),
    displacementMap: configureTexture(displacementMap, false),
  };
  return textures;
}

export const DENSE_SAND_PARS = /* glsl */ `
uniform sampler2D denseSandMap;
uniform sampler2D denseSandNormalMap;
uniform sampler2D denseSandRoughnessMap;
uniform sampler2D denseSandAoMap;
uniform float denseSandReady;
uniform float denseSandScale;

float denseSandHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

vec2 denseSandHash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

void denseSandHexGrid(vec2 uv, out vec3 weights, out vec2 v1, out vec2 v2, out vec2 v3) {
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

mat2 denseSandHexRotation(vec2 vertex) {
  float angle = denseSandHash2(vertex).x * 6.2831853;
  float c = cos(angle);
  float s = sin(angle);
  return mat2(c, -s, s, c);
}

vec2 denseSandHexUv(vec2 uv, vec2 vertex, mat2 rotation) {
  return rotation * uv + denseSandHash2(vertex + 17.0);
}

vec3 denseSandHexRgb(sampler2D tex, vec2 uv) {
  vec3 weights = vec3(1.0, 0.0, 0.0);
  vec2 v1 = vec2(0.0);
  vec2 v2 = vec2(0.0);
  vec2 v3 = vec2(0.0);
  denseSandHexGrid(uv * 0.23, weights, v1, v2, v3);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  mat2 r1 = denseSandHexRotation(v1);
  mat2 r2 = denseSandHexRotation(v2);
  mat2 r3 = denseSandHexRotation(v3);
  vec3 c1 = textureGrad(tex, denseSandHexUv(uv, v1, r1), r1 * dx, r1 * dy).rgb;
  vec3 c2 = textureGrad(tex, denseSandHexUv(uv, v2, r2), r2 * dx, r2 * dy).rgb;
  vec3 c3 = textureGrad(tex, denseSandHexUv(uv, v3, r3), r3 * dx, r3 * dy).rgb;
  return c1 * weights.x + c2 * weights.y + c3 * weights.z;
}

vec3 denseSandHexNormal(vec2 uv) {
  vec3 weights = vec3(1.0, 0.0, 0.0);
  vec2 v1 = vec2(0.0);
  vec2 v2 = vec2(0.0);
  vec2 v3 = vec2(0.0);
  denseSandHexGrid(uv * 0.23, weights, v1, v2, v3);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  mat2 r1 = denseSandHexRotation(v1);
  mat2 r2 = denseSandHexRotation(v2);
  mat2 r3 = denseSandHexRotation(v3);
  vec3 n1 = textureGrad(denseSandNormalMap, denseSandHexUv(uv, v1, r1), r1 * dx, r1 * dy).xyz * 2.0 - 1.0;
  vec3 n2 = textureGrad(denseSandNormalMap, denseSandHexUv(uv, v2, r2), r2 * dx, r2 * dy).xyz * 2.0 - 1.0;
  vec3 n3 = textureGrad(denseSandNormalMap, denseSandHexUv(uv, v3, r3), r3 * dx, r3 * dy).xyz * 2.0 - 1.0;
  n1.xy = transpose(r1) * n1.xy;
  n2.xy = transpose(r2) * n2.xy;
  n3.xy = transpose(r3) * n3.xy;
  return normalize(n1 * weights.x + n2 * weights.y + n3 * weights.z);
}

vec3 denseSandTriWeights(vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0));
  return w / max(w.x + w.y + w.z, 1e-4);
}

vec3 denseSandTriRgb(sampler2D tex, vec3 p, vec3 w) {
  vec3 result = denseSandHexRgb(tex, p.xz * denseSandScale);
  if (w.y <= 0.82) {
    result = denseSandHexRgb(tex, p.zy * denseSandScale) * w.x
      + result * w.y
      + denseSandHexRgb(tex, p.xy * denseSandScale) * w.z;
  }
  return result;
}

vec3 denseSandTriNormal(vec3 p, vec3 n, vec3 w) {
  vec3 ty = denseSandHexNormal(p.xz * denseSandScale);
  vec3 tx = ty;
  vec3 tz = ty;
  if (w.y <= 0.82) {
    tx = denseSandHexNormal(p.zy * denseSandScale);
    tz = denseSandHexNormal(p.xy * denseSandScale);
  }
  tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x);
  ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y);
  tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
  return normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
}
`;

const GROUND_VERTEX_PARS = /* glsl */ `
varying vec3 vDenseSandWorld;
varying vec3 vDenseSandNormal;
`;

const GROUND_VERTEX_BODY = /* glsl */ `
vDenseSandWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vDenseSandNormal = normalize(mat3(modelMatrix) * objectNormal);
`;

const GROUND_FRAGMENT_PARS = /* glsl */ `
varying vec3 vDenseSandWorld;
varying vec3 vDenseSandNormal;
${DENSE_SAND_PARS}
`;

/** Cover a sand ground mesh with Dense Sand. Collision and terrain height stay unchanged. */
export function applyDenseSandGroundMaterial(material, textures) {
  material.map = textures.map;
  material.normalMap = textures.normalMap;
  material.roughnessMap = textures.roughnessMap;
  material.aoMap = textures.aoMap;
  material.aoMapIntensity = 0.7;
  material.roughness = 1;
  material.metalness = 0;
  material.color.set(0xffffff);
  material.normalScale = new THREE.Vector2(1, 1);

  const uniforms = {
    denseSandMap: { value: textures.map },
    denseSandNormalMap: { value: textures.normalMap },
    denseSandRoughnessMap: { value: textures.roughnessMap },
    denseSandAoMap: { value: textures.aoMap },
    denseSandReady: { value: 1 },
    denseSandScale: { value: 1 / DENSE_SAND_METRES },
  };
  material.userData.denseSand = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GROUND_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${GROUND_VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', /* glsl */ `
#ifdef USE_MAP
  vec3 denseWeights = denseSandTriWeights(normalize(vDenseSandNormal));
  diffuseColor.rgb *= denseSandTriRgb(denseSandMap, vDenseSandWorld, denseWeights);
#endif
`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
  vec3 denseWeightsR = denseSandTriWeights(normalize(vDenseSandNormal));
  roughnessFactor *= denseSandTriRgb(denseSandRoughnessMap, vDenseSandWorld, denseWeightsR).g;
#endif
`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
#ifdef USE_NORMALMAP
  vec3 denseNormal = normalize(vDenseSandNormal);
  vec3 denseWeightsN = denseSandTriWeights(denseNormal);
  vec3 sampled = denseSandTriNormal(vDenseSandWorld, denseNormal, denseWeightsN);
  normal = normalize((viewMatrix * vec4(sampled, 0.0)).xyz);
#endif
`)
      .replace('#include <aomap_fragment>', /* glsl */ `
#ifdef USE_AOMAP
  vec3 denseWeightsA = denseSandTriWeights(normalize(vDenseSandNormal));
  float ambientOcclusion = denseSandTriRgb(denseSandAoMap, vDenseSandWorld, denseWeightsA).r;
  ambientOcclusion = (ambientOcclusion - 1.0) * aoMapIntensity + 1.0;
  reflectedLight.indirectDiffuse *= ambientOcclusion;
  #if defined(USE_ENVMAP) && defined(STANDARD)
    float dotNV = saturate(dot(geometryNormal, geometryViewDir));
    reflectedLight.indirectSpecular *= computeSpecularOcclusion(dotNV, ambientOcclusion, material.roughness);
  #endif
#endif
`);
  };
  material.customProgramCacheKey = () => 'dense-sand-ground-v1';
  material.needsUpdate = true;
}
