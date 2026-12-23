import * as THREE from 'three';
import { rockTextureUrls } from '../environment/terrainSurface.js';

const ROCK_MEAN = new THREE.Vector3(0.3968, 0.2761, 0.1449);
const SAND_MEAN = new THREE.Vector3(0.2935, 0.2184, 0.1268);
const SAND_TINT = new THREE.Color('#c5a372');
const ROCK_TINT = new THREE.Color('#a48b70');

export async function loadRockMaterialTextures(anisotropy = 8) {
  const loader = new THREE.TextureLoader();
  const load = async (url, srgb) => {
    const texture = await loader.loadAsync(url);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = anisotropy;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };
  const [map, normalMap, armMap, sandMap] = await Promise.all([
    load(rockTextureUrls.diffuse, true),
    load(rockTextureUrls.normal, false),
    load(rockTextureUrls.arm, false),
    load(rockTextureUrls.sandDiffuse, true),
  ]);
  return { map, normalMap, armMap, sandMap };
}

const VERTEX_PARS = /* glsl */ `
varying vec3 vRockPosition;
varying vec3 vRockNormal;
varying float vRockHeight;
`;

const VERTEX_BODY = /* glsl */ `
vec4 rockPosition = vec4(position, 1.0);
vec3 rockNormal = objectNormal;
#ifdef USE_INSTANCING
  rockPosition = instanceMatrix * rockPosition;
  rockNormal = mat3(instanceMatrix) * objectNormal;
#endif
vRockPosition = (modelMatrix * rockPosition).xyz;
rockNormal = mat3(modelMatrix) * rockNormal;
vRockNormal = normalize(rockNormal);
vRockHeight = position.y;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D rockDetailMap;
uniform sampler2D rockDetailNormalMap;
uniform sampler2D rockDetailArmMap;
uniform sampler2D rockSandMap;
uniform vec3 rockDetailMean;
uniform vec3 rockSandMean;
uniform vec3 rockTint;
uniform vec3 rockSandTint;
uniform float rockHeight;

varying vec3 vRockPosition;
varying vec3 vRockNormal;
varying float vRockHeight;

vec3 rockTriWeights(vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0));
  return w / max(w.x + w.y + w.z, 1e-4);
}

vec3 rockTriColor(sampler2D tex, vec3 p, vec3 w, float scale) {
  return texture2D(tex, p.zy * scale).rgb * w.x
    + texture2D(tex, p.xz * scale).rgb * w.y
    + texture2D(tex, p.xy * scale).rgb * w.z;
}

vec3 rockTriNormal(sampler2D tex, vec3 p, vec3 n, vec3 w, float scale) {
  vec3 tx = texture2D(tex, p.zy * scale).xyz * 2.0 - 1.0;
  vec3 ty = texture2D(tex, p.xz * scale).xyz * 2.0 - 1.0;
  vec3 tz = texture2D(tex, p.xy * scale).xyz * 2.0 - 1.0;
  tx.xy *= 1.25;
  ty.xy *= 1.25;
  tz.xy *= 1.25;
  tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x);
  ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y);
  tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
  return normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
}

float rockLuminance(vec3 color) {
  return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

vec3 rockDetailColor;
vec3 rockDetailNormal;
vec3 rockDetailArm;
float rockSandAmount;
`;

const PREPARE = /* glsl */ `
{
  vec3 n = normalize(vRockNormal);
  vec3 w = rockTriWeights(n);
  vec3 p = vRockPosition;
  float scale = 0.625;
  vec3 color = rockTriColor(rockDetailMap, p, w, scale) / rockDetailMean;
  float luma = rockLuminance(color);
  color = mix(vec3(luma), color, 0.75);
  color = vec3(1.0) + (color - vec3(1.0)) * 1.35;
  // Reduce the yellow lichen spots so that the rock matches the desert stone.
  float yellow = clamp((color.g - color.b) * 2.5 - 0.35, 0.0, 1.0) * clamp((color.r - color.b) * 1.5, 0.0, 1.0);
  color = mix(color, vec3(luma) * vec3(1.04, 0.98, 0.9), yellow * 0.7);

  float relativeHeight = clamp(vRockHeight / max(rockHeight, 1e-3), 0.0, 1.0);
  float upward = smoothstep(0.25, 0.85, n.y);
  rockSandAmount = (1.0 - smoothstep(0.02, 0.32, relativeHeight)) * 0.72;
  rockSandAmount = max(rockSandAmount, upward * smoothstep(0.45, 1.0, relativeHeight) * 0.18);
  vec3 sand = rockTriColor(rockSandMap, p, w, 0.7692307692307693) / rockSandMean;
  sand = mix(vec3(rockLuminance(sand)), sand, 0.4);

  rockDetailColor = mix(rockTint * clamp(color, vec3(0.5), vec3(1.55)), rockSandTint * clamp(sand, vec3(0.55), vec3(1.45)), rockSandAmount);
  rockDetailNormal = rockTriNormal(rockDetailNormalMap, p, n, w, scale);
  rockDetailArm = rockTriColor(rockDetailArmMap, p, w, scale);
}
`;

export function createRockMaterial(sourceMaterial, textures, height) {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0,
    vertexColors: false,
  });
  material.name = sourceMaterial?.name ? `${sourceMaterial.name}-surface` : 'desert-rock-surface';

  const uniforms = {
    rockDetailMap: { value: textures.map },
    rockDetailNormalMap: { value: textures.normalMap },
    rockDetailArmMap: { value: textures.armMap },
    rockSandMap: { value: textures.sandMap },
    rockDetailMean: { value: ROCK_MEAN },
    rockSandMean: { value: SAND_MEAN },
    rockTint: { value: new THREE.Vector3(ROCK_TINT.r, ROCK_TINT.g, ROCK_TINT.b) },
    rockSandTint: { value: new THREE.Vector3(SAND_TINT.r, SAND_TINT.g, SAND_TINT.b) },
    rockHeight: { value: height },
  };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${PREPARE}\ndiffuseColor.rgb *= rockDetailColor;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(rockDetailArm.g, 0.6, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 currentWorld = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  vec3 instanceNormal = normalize(vRockNormal);
  vec3 perturbed = normalize(currentWorld + (rockDetailNormal - instanceNormal));
  normal = normalize((viewMatrix * vec4(normalize(mix(currentWorld, perturbed, 0.85)), 0.0)).xyz);
}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= mix(1.0, rockDetailArm.r, 0.7);`);
  };
  material.customProgramCacheKey = () => `desert-rock-surface-${height.toFixed(3)}`;
  return material;
}
