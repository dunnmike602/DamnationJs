import * as THREE from 'three';
import { Group } from 'three';
import { loadGlb } from '../core/glbCache.js';
import { sableAssetUrl } from '../environment/sableAssetUrls.js';
import { terrainBounds } from './fortSable.js';

export const fortSableRoadUrls = ['sable_main_road.glb', 'sable_secondary_roads.glb', 'sable_tracks.glb']
  .map(sableAssetUrl);

/** Road meshes that are drawn. The other road meshes are hidden, and the terrain colour shows those roads. */
const VISIBLE_ROADS = new Set(['main-road', 'western-vehicle-track', 'east-patrol']);

const fadeUniform = { value: null };
const fadeReady = { value: 0 };
const bounds = terrainBounds();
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
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        material.polygonOffset = true;
        material.polygonOffsetFactor = -1;
        material.polygonOffsetUnits = -2;
        if (VISIBLE_ROADS.has(object.name) && material.opacity >= (material.alphaTest || 0)) {
          applyRoadEndFade(material);
        }
      }
    });
    group.add(scene);
  }
  return group;
}
