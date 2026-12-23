import * as THREE from 'three';
import { BASE_OFFSET, COMPOUND, HANGARS, HANGAR_FRONT, HANGAR_SIZE, LAYOUT_SCALE } from './fortSableLayout.js';

/** Height of each hidden light above the hangar floor, in metres. */
const LIGHT_HEIGHT = 8.5;

/**
 * Add one hidden light above the centre of each hangar.
 * Each spotlight points down, so the centre of the floor and a truck there receive the light.
 * The lights have no visible fixture and do not cast shadows.
 */
export function addHangarLights(group) {
  for (const { id, z } of HANGARS) {
    const minX = HANGAR_FRONT.x - HANGAR_SIZE[2] + 1.2;
    const maxX = HANGAR_FRONT.x + 2.5;
    const x = (minX + maxX) / 2;
    const centerZ = z * LAYOUT_SCALE + BASE_OFFSET.z;

    const light = new THREE.SpotLight(0xfff1dc, 55, 32, Math.PI / 3.2, 0.65, 1.15);
    light.name = `${id}-centre-light`;
    light.position.set(x, COMPOUND.elevation + LIGHT_HEIGHT, centerZ);
    light.castShadow = false;
    light.target.name = `${id}-centre-light-target`;
    light.target.position.set(x, COMPOUND.elevation, centerZ);
    light.userData.designIgnore = true;
    light.target.userData.designIgnore = true;
    group.add(light, light.target);
  }
}

/** Lamp nodes in bench1.glb, and the point where each beam stops. */
export const WORKBENCH_LAMPS = [
  { lamp: 'LIGHT_1', end: 'LIGHT_END_1' },
  { lamp: 'LIGHT_2', end: 'LIGHT_END_2' },
];

/** Radius of the narrow top of each visible light cone, in metres. */
const CONE_TOP_RADIUS = 0.045;
/**
 * Radius of the wide end of a cone, as a fraction of the beam length.
 * The value keeps the spread that the cones had when they reached the floor.
 */
const CONE_END_SPREAD = 0.2692307692307692;
/**
 * Extra reach of each spotlight beyond its end point, in metres.
 * The surface at the end point stays lit. The light ends before it reaches the floor.
 */
const LIGHT_REACH_PAST_END = 0.12;
const CONE_DOWN = new THREE.Vector3(0, -1, 0);

function coneMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      color: { value: new THREE.Color(0xfff1dc) },
      opacity: { value: 0.16 },
    },
    vertexShader: `
      varying float vAlong;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vAlong = uv.y;
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-viewPosition.xyz);
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      uniform float opacity;
      varying float vAlong;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        // uv.y is 1 at the lamp and 0 at the end of the beam.
        float along = mix(0.25, 1.0, vAlong);
        float edge = abs(dot(normalize(vNormal), normalize(vView)));
        float soft = smoothstep(0.0, 0.65, edge);
        gl_FragColor = vec4(color, opacity * along * soft);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Add a spotlight and a visible light cone at each lamp of the workbench.
 * Each spotlight and cone points from its lamp to the matching end point, and the cone stops at that point.
 * The spotlight range ends just beyond that point, so the light falls on the bench and does not reach the floor.
 * The lights, targets and cones are children of the lamp nodes, so they follow the workbench.
 * @param {THREE.Object3D} bench
 */
export function addWorkbenchLampLights(bench) {
  bench.updateWorldMatrix(true, true);
  const material = coneMaterial();
  for (const { lamp: name, end: endName } of WORKBENCH_LAMPS) {
    const lamp = bench.getObjectByName(name);
    const end = bench.getObjectByName(endName);
    if (!lamp || !end || lamp.getObjectByName(`${name}-light`)) continue;

    const origin = lamp.getWorldPosition(new THREE.Vector3());
    const endPosition = end.getWorldPosition(new THREE.Vector3());
    const direction = endPosition.clone().sub(origin);
    const length = Math.max(direction.length(), 0.05);
    direction.normalize();
    const endRadius = Math.max(CONE_TOP_RADIUS + 0.01, length * CONE_END_SPREAD);
    const angle = Math.atan2(endRadius - CONE_TOP_RADIUS, length);

    const light = new THREE.SpotLight(0xfff1dc, 6, length + LIGHT_REACH_PAST_END, angle, 0.55, 1.4);
    light.name = `${name}-light`;
    light.position.set(0, 0, 0);
    light.castShadow = false;
    light.userData.designIgnore = true;

    light.target.name = `${name}-light-target`;
    light.target.position.copy(lamp.worldToLocal(endPosition.clone()));
    light.target.userData.designIgnore = true;

    // Cancel the lamp transform, then turn the cone from the lamp toward the end point.
    const anchor = new THREE.Group();
    anchor.name = `${name}-cone-anchor`;
    anchor.userData.designIgnore = true;
    const rotation = new THREE.Quaternion().setFromUnitVectors(CONE_DOWN, direction);
    const aimed = new THREE.Matrix4().compose(
      origin,
      rotation,
      new THREE.Vector3(1, 1, 1),
    );
    // Keep the matrix itself. The workbench scale is not uniform, so a position,
    // rotation and scale cannot represent the inverse transform exactly.
    anchor.matrixAutoUpdate = false;
    anchor.matrix.copy(lamp.matrixWorld).invert().multiply(aimed);

    const geometry = new THREE.CylinderGeometry(
      CONE_TOP_RADIUS,
      endRadius,
      length,
      32,
      1,
      true,
    );
    geometry.translate(0, -length / 2, 0);
    const cone = new THREE.Mesh(geometry, material);
    cone.name = `${name}_BEAM`;
    cone.castShadow = false;
    cone.receiveShadow = false;
    cone.raycast = () => {};
    cone.userData.designIgnore = true;
    cone.renderOrder = 2;
    anchor.add(cone);

    lamp.add(light, light.target, anchor);
  }
}
