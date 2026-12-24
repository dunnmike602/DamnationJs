import * as THREE from 'three';
import { Group } from 'three';
import { loadGlb } from '../core/glbCache.js';
import { sableAssetUrl } from '../environment/sableAssetUrls.js';
import { fortSableTerrainBounds } from './fortSable.js';
import asphaltAlbedo from '../environment/assets/roads/asphalt_albedo.png';
import asphaltNormal from '../environment/assets/roads/asphalt_normal.png';
import asphaltRoughness from '../environment/assets/roads/asphalt_roughness.png';
import gravelAlbedo from '../environment/assets/roads/gravel_albedo.png';
import gravelNormal from '../environment/assets/roads/gravel_normal.png';
import gravelRoughness from '../environment/assets/roads/gravel_roughness.png';
import earthAlbedo from '../environment/assets/roads/earth_albedo.png';
import earthNormal from '../environment/assets/roads/earth_normal.png';
import earthRoughness from '../environment/assets/roads/earth_roughness.png';
import sandAlbedo from '../environment/assets/roads/sand_albedo.png';
import sandNormal from '../environment/assets/roads/sand_normal.png';
import sandRoughness from '../environment/assets/roads/sand_roughness.png';
import trackAlbedo from '../environment/assets/roads/track_albedo.png';
import trackNormal from '../environment/assets/roads/track_normal.png';
import trackRoughness from '../environment/assets/roads/track_roughness.png';

export const fortSableRoadUrls = ['sable_main_road.glb', 'sable_secondary_roads.glb', 'sable_tracks.glb']
  .map(sableAssetUrl);

/** Road meshes that are drawn. The straight main road stays loaded for grading, and the curved gate roads are the driven surfaces. */
const VISIBLE_ROADS = new Set([
  'southwest-tarmac', 'east-tarmac', 'east-tarmac-shoulder', 'east-tarmac-verge',
  'maze-track', 'desert-track', 'desert-track-wheel',
]);

const PROTOTYPE_MATERIALS = {
  'east-tarmac': { family: 'asphalt', roughness: 0.93, normalScale: 1.1 },
  'east-tarmac-shoulder': { family: 'gravel', roughness: 0.96, normalScale: 0.72 },
  'east-tarmac-verge': { family: 'sand', roughness: 0.97, normalScale: 0.42 },
  'desert-track': { family: 'track', roughness: 0.95, normalScale: 1.12 },
  'desert-track-wheel': { family: 'earth', roughness: 0.94, normalScale: 0.85 },
};

const roadTextures = {
  asphalt_albedo: asphaltAlbedo, asphalt_normal: asphaltNormal, asphalt_roughness: asphaltRoughness,
  gravel_albedo: gravelAlbedo, gravel_normal: gravelNormal, gravel_roughness: gravelRoughness,
  earth_albedo: earthAlbedo, earth_normal: earthNormal, earth_roughness: earthRoughness,
  sand_albedo: sandAlbedo, sand_normal: sandNormal, sand_roughness: sandRoughness,
  track_albedo: trackAlbedo, track_normal: trackNormal, track_roughness: trackRoughness,
};
const textureLoader = new THREE.TextureLoader();
const loadedRoadTextures = new Map();

function roadTexture(family, map, color) {
  const key = `${family}_${map}`;
  if (!loadedRoadTextures.has(key)) {
    const url = roadTextures[key];
    if (!url) throw new Error(`Missing road texture: ${key}.`);
    const texture = textureLoader.load(url);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = 8;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    loadedRoadTextures.set(key, texture);
  }
  return loadedRoadTextures.get(key);
}

function applyPrototypeMaterial(mesh) {
  const spec = PROTOTYPE_MATERIALS[mesh.name];
  if (!spec) return false;
  const material = new THREE.MeshStandardMaterial({
    map: roadTexture(spec.family, 'albedo', true),
    normalMap: roadTexture(spec.family, 'normal', false),
    roughnessMap: roadTexture(spec.family, 'roughness', false),
    roughness: spec.roughness,
    metalness: 0,
    normalScale: new THREE.Vector2(spec.normalScale, spec.normalScale),
  });
  mesh.material?.dispose?.();
  mesh.material = material;
  return true;
}

const fadeUniform = { value: null };
const fadeReady = { value: 0 };
const bounds = fortSableTerrainBounds();
const boundsUniform = {
  value: new THREE.Vector4(bounds.minX, bounds.minZ, bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ),
};

/** Supply the road-end fade mask. The terrain material creates this mask with its colour map. */
export function setRoadEndFadeTexture(texture) {
  fadeUniform.value = texture;
  fadeReady.value = texture ? 1 : 0;
}

const VERTEX_PARS = /* glsl */ `
varying vec3 vRoadWorld;
`;

const VERTEX_BODY = /* glsl */ `
vRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D roadEndFadeMap;
uniform float roadEndFadeReady;
uniform vec4 roadEndBounds;
uniform float roadAlphaCutoff;
varying vec3 vRoadWorld;
`;

const FRAGMENT_BODY = /* glsl */ `
// Keep the original alpha mask of the road texture.
if (diffuseColor.a < roadAlphaCutoff) discard;
if (roadEndFadeReady > 0.5) {
  vec2 roadUv = (vRoadWorld.xz - roadEndBounds.xy) / roadEndBounds.zw;
  vec4 roadFade = texture2D(roadEndFadeMap, roadUv);
  float fadeAmount = roadFade.a;
  // Soften the road colour first. Remove the mesh toward the tip so that the
  // terrain colour provides the soft blend without a dark road silhouette.
  float colourBlend = smoothstep(0.0, 0.45, fadeAmount);
  float removal = smoothstep(0.12, 0.55, fadeAmount);
  diffuseColor.rgb = mix(diffuseColor.rgb, roadFade.rgb, colourBlend);
  diffuseColor.a *= 1.0 - removal;
  if (fadeAmount > 0.52 || diffuseColor.a < 0.05) discard;
}
`;

const ROAD_SURFACE_PARS = /* glsl */ `
uniform float roadSurfaceDirt;
varying vec3 vRoadSurfaceWorld;

float roadHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float roadNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), u.x),
    mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

const ROAD_SURFACE_BODY = /* glsl */ `
{
  vec2 p = vRoadSurfaceWorld.xz;
  float grain = roadNoise(p * 18.0);
  float grit = roadNoise(p * 46.0);
  float sunPatch = roadNoise(p * 0.14 + 3.1);
  float drift = roadNoise(p * 0.21 + 8.4);
  float crack = 1.0 - smoothstep(0.015, 0.055, abs(roadNoise(p * vec2(1.7, 0.35)) - 0.5));
  if (roadSurfaceDirt > 0.5) {
    float rut = 1.0 - smoothstep(0.08, 0.28, abs(roadNoise(p * 0.55) - 0.5));
    diffuseColor.rgb *= 0.94 + 0.12 * grain + 0.06 * grit - 0.06 * rut;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.02, 0.92), drift * 0.25);
  } else {
    float fadeSun = smoothstep(0.45, 0.8, sunPatch);
    float repair = smoothstep(0.62, 0.86, roadNoise(p * 0.09 + 11.0));
    diffuseColor.rgb *= 1.18 + 0.16 * grain + 0.08 * grit;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.08, 1.0), fadeSun * 0.35);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.82, repair * 0.4);
    diffuseColor.rgb *= 1.0 - crack * 0.1;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.05, 0.98, 0.86), drift * 0.22);
  }
}
`;

function applyRoadSurface(material, dirt) {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms.roadSurfaceDirt = { value: dirt ? 1 : 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRoadSurfaceWorld;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvRoadSurfaceWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROAD_SURFACE_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${ROAD_SURFACE_BODY}`);
  };
  const previousKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${previousKey ? previousKey() : ''}|road-surface`;
  material.roughness = dirt ? 0.96 : 0.84;
  material.needsUpdate = true;
}

const ROAD_AGE_PARS = /* glsl */ `
uniform float roadAgeDirt;
varying vec3 vRoadAgeWorld;

float roadAgeHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float roadAgeNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(roadAgeHash(i), roadAgeHash(i + vec2(1.0, 0.0)), u.x),
    mix(roadAgeHash(i + vec2(0.0, 1.0)), roadAgeHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

const ROAD_AGE_BODY = /* glsl */ `
{
  vec2 p = vRoadAgeWorld.xz;
  float bleach = smoothstep(0.38, 0.78, roadAgeNoise(p * 0.045 + 2.4));
  float dust = smoothstep(0.42, 0.8, roadAgeNoise(p * 0.11 + 7.1));
  float drift = smoothstep(0.55, 0.86, roadAgeNoise(p * 0.08 + 13.6));
  if (roadAgeDirt > 0.5) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.57, 0.37), drift * 0.55);
    diffuseColor.rgb *= 0.92 + 0.14 * roadAgeNoise(p * 0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.01, 0.9), bleach * 0.28);
  } else {
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.16, 1.09, 0.98) + vec3(0.035, 0.028, 0.016), bleach * 0.48);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.43, 0.31), dust * 0.32);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.64, 0.52, 0.34), drift * 0.36);
  }
}
`;

function applyRoadAge(material, dirt) {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms.roadAgeDirt = { value: dirt ? 1 : 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoadAgeWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoadAgeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROAD_AGE_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${ROAD_AGE_BODY}`);
  };
  const previousKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${previousKey ? previousKey() : ''}|road-age`;
  material.needsUpdate = true;
}

function applyRoadEndFade(material) {
  const cutoff = material.alphaTest > 0 ? material.alphaTest : 0;
  material.alphaHash = false;
  material.alphaTest = 0;
  material.transparent = true;
  material.depthWrite = true;
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms.roadAlphaCutoff = { value: cutoff };
    shader.uniforms.roadEndFadeMap = fadeUniform;
    shader.uniforms.roadEndFadeReady = fadeReady;
    shader.uniforms.roadEndBounds = boundsUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAGMENT_BODY}`);
  };
  const previousKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${previousKey ? previousKey() : ''}|road-end-fade`;
  material.needsUpdate = true;
}

export async function loadFortSableRoads() {
  const group = new Group();
  group.name = 'fort-sable-roads';
  const roads = await Promise.all(fortSableRoadUrls.map(loadGlb));
  for (const { scene } of roads) {
    scene.traverse((object) => {
      if (!object.isMesh) return;
      object.receiveShadow = true;
      if (object.name === 'main-road') object.visible = false;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        material.polygonOffset = true;
        material.polygonOffsetFactor = -1;
        material.polygonOffsetUnits = -2;
        if (PROTOTYPE_MATERIALS[object.name]) {
          applyPrototypeMaterial(object);
          object.material.polygonOffset = true;
          object.material.polygonOffsetFactor = -1;
          object.material.polygonOffsetUnits = -2;
          applyRoadAge(object.material, object.name === 'desert-track' || object.name === 'desert-track-wheel');
          applyRoadEndFade(object.material);
        } else if (VISIBLE_ROADS.has(object.name) && material.opacity >= (material.alphaTest || 0)) {
          applyRoadSurface(material, object.name === 'maze-track' || object.name === 'desert-track');
          applyRoadEndFade(material);
        }
      }
    });
    group.add(scene);
  }
  return group;
}
