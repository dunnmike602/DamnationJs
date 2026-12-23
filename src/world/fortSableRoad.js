import * as THREE from 'three';
import { Group } from 'three';
import { loadGlb } from '../core/glbCache.js';
import { sableAssetUrl } from '../environment/sableAssetUrls.js';
import { fortSableTerrainBounds } from './fortSable.js';

export const fortSableRoadUrls = ['sable_main_road.glb', 'sable_secondary_roads.glb', 'sable_tracks.glb']
  .map(sableAssetUrl);

/** Road meshes that are drawn. The straight main road stays loaded for grading, and the curved gate roads are the driven surfaces. */
const VISIBLE_ROADS = new Set(['southwest-tarmac', 'east-tarmac', 'maze-track', 'desert-track']);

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
        if (VISIBLE_ROADS.has(object.name) && material.opacity >= (material.alphaTest || 0)) {
          applyRoadSurface(material, object.name === 'maze-track' || object.name === 'desert-track');
          applyRoadEndFade(material);
        }
      }
    });
    group.add(scene);
  }
  return group;
}
