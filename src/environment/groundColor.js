import * as THREE from 'three';
import { PAD } from '../world/fortSable.js';
import { terrainHeight, terrainNoise, terrainSlope } from './terrainHeight.js';

const sand = new THREE.Color('#c4a06a');
const pale = new THREE.Color('#d8c09a');
const gravel = new THREE.Color('#8d8172');
const rock = new THREE.Color('#6e5d4e');

function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function paintGround(x, z, target) {
  const y = terrainHeight(x, z);
  const slope = terrainSlope(x, z);
  const grit = terrainNoise(x * 0.23, z * 0.19);
  const rockWeight = smoothstep(0.18, 0.55, slope);
  const gravelWeight = (1 - rockWeight) * smoothstep(0.55, 0.85, terrainNoise(x * 0.07 + 4, z * 0.07));
  target.copy(sand).lerp(pale, grit * 0.35 + Math.max(0, (y - 8) * 0.03));
  target.lerp(gravel, gravelWeight * 0.65);
  target.lerp(rock, rockWeight);
  if (Math.abs(x - PAD.centerX) <= PAD.half && Math.abs(z - PAD.centerZ) <= PAD.half) {
    target.lerp(pale, 0.35);
  }
  return target;
}
