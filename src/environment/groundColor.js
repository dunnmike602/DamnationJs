import * as THREE from 'three';
import { sampleSableTerrain } from './sableTerrainData.js';

const sand = new THREE.Color('#c5a372');
const packed = new THREE.Color('#947f6d');
const rock = new THREE.Color('#685e55');
const sediment = new THREE.Color('#9d836b');

export function paintGround(x, z, target) {
  const dirt = sampleSableTerrain(x, z, 1);
  const stone = sampleSableTerrain(x, z, 2);
  const deposit = sampleSableTerrain(x, z, 3);
  const variation = sampleSableTerrain(x, z, 4);
  return target.copy(sand).lerp(sediment, deposit * 0.72).lerp(rock, stone * 0.92).lerp(packed, dirt)
    .multiplyScalar(1 + variation * (0.12 - 0.055 * dirt));
}
