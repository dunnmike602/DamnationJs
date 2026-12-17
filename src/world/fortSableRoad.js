import * as THREE from 'three';
import { makeRng } from '../environment/rng.js';
import { terrainHeight, terrainNoise } from '../environment/terrainHeight.js';
import { ROAD, TRUCK_SPAWN } from './fortSable.js';
import { PLACEMENTS } from './fortSableLayout.js';

const SAND = new THREE.Color('#e6d2ae');
const ASPHALT = new THREE.Color('#f3f0ea');
const CRACK = new THREE.Color('#b7b1a8');
const STEP = 2;

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function blacktopTexture({ centerMarks = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const rng = makeRng(0x0b1ac0);

  context.fillStyle = '#3c3d40';
  context.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 4200; i += 1) {
    const shade = 48 + rng() * 28;
    context.fillStyle = `rgba(${shade}, ${shade}, ${shade - 2}, 0.28)`;
    context.fillRect(rng() * 256, rng() * 512, 2, 2);
  }

  context.fillStyle = 'rgba(196, 174, 138, 0.34)';
  context.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 2800; i += 1) {
    const shade = 150 + rng() * 40;
    context.fillStyle = `rgba(${shade}, ${shade - 18}, ${shade - 42}, ${0.08 + rng() * 0.16})`;
    context.fillRect(rng() * 256, rng() * 512, 2, 2);
  }

  const dust = context.createLinearGradient(0, 0, 256, 0);
  dust.addColorStop(0, 'rgba(198, 176, 140, 0.46)');
  dust.addColorStop(0.2, 'rgba(198, 176, 140, 0.12)');
  dust.addColorStop(0.8, 'rgba(198, 176, 140, 0.12)');
  dust.addColorStop(1, 'rgba(198, 176, 140, 0.46)');
  context.fillStyle = dust;
  context.fillRect(0, 0, 256, 512);

  context.strokeStyle = 'rgba(16, 16, 16, 0.7)';
  context.lineWidth = 1.3;
  for (let i = 0; i < 8; i += 1) {
    context.beginPath();
    let x = 28 + rng() * 200;
    let y = rng() * 512;
    context.moveTo(x, y);
    for (let step = 0; step < 5; step += 1) {
      x += (rng() - 0.5) * 34;
      y += 14 + rng() * 26;
      context.lineTo(x, y);
    }
    context.stroke();
  }

  if (centerMarks) {
    for (let y = 18; y < 512; y += 72) {
      const wear = rng();
      if (wear > 0.84) continue;
      context.globalAlpha = wear > 0.68 ? 0.4 : 0.94;
      context.fillStyle = '#f4f4f2';
      context.fillRect(123, y, 10, 38);
    }
    context.globalAlpha = 1;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function gravelTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const rng = makeRng(0x6e11a1);

  context.fillStyle = '#8d8376';
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8000; i += 1) {
    const shade = 118 + rng() * 36;
    context.fillStyle = `rgba(${shade}, ${shade - 8}, ${shade - 18}, 0.32)`;
    context.fillRect(rng() * 512, rng() * 512, 2, 2);
  }
  for (let i = 0; i < 220; i += 1) {
    const shade = 132 + rng() * 40;
    context.fillStyle = `rgba(${shade}, ${shade - 7}, ${shade - 16}, 0.4)`;
    context.beginPath();
    context.ellipse(
      rng() * 512,
      rng() * 512,
      1.6 + rng() * 3.2,
      1.1 + rng() * 2.2,
      rng() * Math.PI,
      0,
      Math.PI * 2,
    );
    context.fill();
  }

  context.fillStyle = 'rgba(196, 174, 138, 0.28)';
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 1800; i += 1) {
    const shade = 168 + rng() * 36;
    context.fillStyle = `rgba(${shade}, ${shade - 16}, ${shade - 38}, ${0.06 + rng() * 0.12})`;
    context.fillRect(rng() * 512, rng() * 512, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sandCover(x, z) {
  const broad = terrainNoise((x + z) * 0.012, 3.1);
  const detail = terrainNoise(z * 0.034 + 20, x * 0.034 + 9.4);
  const sheet = 0.42 + (broad * 0.6 + detail * 0.4) * 0.18;
  const drift = smoothstep(0.4, 0.86, terrainNoise(x * 0.028 + z * 0.02, z * 0.028 + 8)) * 0.16;
  return sheet + drift;
}

function rectOf(record) {
  return {
    id: record.id,
    minX: record.position.x - record.size.x / 2,
    maxX: record.position.x + record.size.x / 2,
    minZ: record.position.z - record.size.z / 2,
    maxZ: record.position.z + record.size.z / 2,
    wobble: record.id.startsWith('patrol') ? 0.22 : 0.4,
  };
}

function overlaps(a, b) {
  return a.minX < b.maxX - 0.05
    && a.maxX > b.minX + 0.05
    && a.minZ < b.maxZ - 0.05
    && a.maxZ > b.minZ + 0.05;
}

function inside(rect, x, z, pad) {
  return x > rect.minX - pad && x < rect.maxX + pad && z > rect.minZ - pad && z < rect.maxZ + pad;
}

function wearPatches(rect) {
  const rng = makeRng(hashString(`road-wear:${rect.id}`));
  const spanX = rect.maxX - rect.minX;
  const spanZ = rect.maxZ - rect.minZ;
  const longZ = spanZ >= spanX;
  const length = Math.max(spanX, spanZ);
  const count = Math.max(2, Math.round(length / (rect.id === 'apron' ? 40 : 28)));
  const patches = [];
  const add = (x, z, alongRadius, acrossRadius) => {
    if (Math.hypot(x - TRUCK_SPAWN.x, z - TRUCK_SPAWN.z) < 11) return;
    if (Math.abs(x) < 3.2 && z > -146 && z < -128) return;
    patches.push({
      x,
      z,
      rx: longZ ? acrossRadius : alongRadius,
      rz: longZ ? alongRadius : acrossRadius,
    });
  };
  if (rect.id === 'access') {
    for (const z of [-510, -460, -410, -360, -320, -252, -228, -204]) {
      const side = rng() < 0.5 ? -1 : 1;
      const towardEdge = rng() < 0.35 ? 0.4 : 2.1 + rng() * 2.4;
      add(side * towardEdge, z, 2.8 + rng() * 2.4, 1.8 + rng() * 1.6);
    }
  }
  for (let i = 0; i < count; i += 1) {
    const along = 0.08 + rng() * 0.84;
    const across = 0.16 + rng() * 0.68;
    const x = longZ ? rect.minX + across * spanX : rect.minX + along * spanX;
    const z = longZ ? rect.minZ + along * spanZ : rect.minZ + across * spanZ;
    add(x, z, 2.2 + rng() * 2.8, 1.5 + rng() * 1.8);
  }
  return patches;
}

function inPatch(patches, x, z) {
  for (const patch of patches) {
    const dx = (x - patch.x) / patch.rx;
    const dz = (z - patch.z) / patch.rz;
    if (dx * dx + dz * dz <= 1) return true;
  }
  return false;
}

function samples(min, max, step = STEP) {
  const count = Math.max(1, Math.round((max - min) / step));
  const values = [];
  for (let i = 0; i <= count; i += 1) values.push(min + ((max - min) * i) / count);
  return values;
}

function appendRibbon(rect, blockers, positions, colors, uvs, indices, breaks) {
  const step = rect.regular || rect.gravel ? 1 : STEP;
  const xs = samples(rect.minX, rect.maxX, step);
  const zs = samples(rect.minZ, rect.maxZ, step);
  const color = new THREE.Color();
  const dust = new THREE.Color('#c4b49a');
  const base = positions.length / 3;
  const columns = xs.length;
  const patches = rect.gravel ? [] : wearPatches(rect);
  const width = Math.max(0.001, rect.maxX - rect.minX);

  for (const patch of patches) {
    breaks.push({ x: patch.x, z: patch.z, scale: Math.max(patch.rx, patch.rz) * (rect.regular ? 0.55 : 1) });
  }
  if (rect.id === 'medical-apron') {
    const rng = makeRng(hashString('medical-apron-debris'));
    const count = 18;
    for (let i = 0; i < count; i += 1) {
      breaks.push({
        x: rect.minX + 0.12 * (rect.maxX - rect.minX) + rng() * 0.76 * (rect.maxX - rect.minX),
        z: rect.minZ + 0.12 * (rect.maxZ - rect.minZ) + rng() * 0.76 * (rect.maxZ - rect.minZ),
        scale: 0.9 + rng() * 1.4,
      });
    }
  }

  for (let iz = 0; iz < zs.length; iz += 1) {
    for (let ix = 0; ix < xs.length; ix += 1) {
      const edgeX = Math.min(ix, xs.length - 1 - ix) / Math.max(1, (xs.length - 1) / 2);
      const edgeZ = Math.min(iz, zs.length - 1 - iz) / Math.max(1, (zs.length - 1) / 2);
      const edge = 1 - Math.min(edgeX, edgeZ);
      let x = xs[ix];
      let z = zs[iz];
      if (rect.wobble) {
        const shift = (terrainNoise(z * 0.17, ix * 1.7) - 0.5) * rect.wobble * smoothstep(0.35, 1, edge);
        if (rect.maxX - rect.minX >= rect.maxZ - rect.minZ) z += shift;
        else x += shift;
      }
      const y = terrainHeight(x, z) + 0.035;
      positions.push(x, y, z);

      if (rect.regular) {
        const alongZ = rect.maxZ - rect.minZ >= rect.maxX - rect.minX;
        const across = alongZ ? 1 - edgeX : 1 - edgeZ;
        const sand = Math.min(0.9, sandCover(x, z) * 1.2 + smoothstep(0.42, 1, across) * 0.22);
        const crack = smoothstep(0.72, 0.94, terrainNoise(x * 0.33 + 2, z * 0.19)) * 0.2;
        color.setRGB(1, 1, 1).lerp(dust, sand).multiplyScalar(1 - crack);
        const spanAcross = alongZ ? width : Math.max(0.001, rect.maxZ - rect.minZ);
        const acrossUv = alongZ ? (x - rect.minX) / spanAcross : (z - rect.minZ) / spanAcross;
        const alongUv = alongZ ? (z - rect.minZ) / 16 : (x - rect.minX) / 16;
        uvs.push(rect.pad ? 0.08 + acrossUv * 0.28 : acrossUv, alongUv);
      } else if (rect.gravel) {
        const alongZ = rect.maxZ - rect.minZ >= rect.maxX - rect.minX;
        const across = alongZ ? 1 - edgeX : 1 - edgeZ;
        const sand = Math.min(0.72, sandCover(x, z) + smoothstep(0.5, 1, across) * 0.1);
        const tone = 0.94 + terrainNoise(x * 0.11, z * 0.11) * 0.06;
        color.setRGB(tone, tone * 0.98, tone * 0.93).lerp(dust, sand);
        uvs.push(x / 3, z / 3);
      } else {
        const sandPatch = smoothstep(0.58, 0.84, terrainNoise(x * 0.11, z * 0.11));
        const stain = Math.max(smoothstep(0.45, 1, edge), sandPatch * 0.8);
        const crack = smoothstep(0.72, 0.9, terrainNoise(x * 0.47 + 3, z * 0.31));
        color.copy(ASPHALT).lerp(CRACK, crack * (1 - smoothstep(0.45, 1, edge)) * 0.55);
        color.lerp(SAND, stain);
        uvs.push(x / 10, z / 10);
      }
      colors.push(color.r, color.g, color.b);
    }
  }

  for (let iz = 0; iz < zs.length - 1; iz += 1) {
    for (let ix = 0; ix < xs.length - 1; ix += 1) {
      const x = (xs[ix] + xs[ix + 1]) / 2;
      const z = (zs[iz] + zs[iz + 1]) / 2;
      // No pad: a half-step halo was skipping spur tris past the earlier slab and leaving sand gaps at T-joins.
      if (blockers.some((blocker) => inside(blocker, x, z, 0))) continue;
      const edgeX = Math.min(x - rect.minX, rect.maxX - x) / ((rect.maxX - rect.minX) * 0.5);
      const edgeZ = Math.min(z - rect.minZ, rect.maxZ - z) / ((rect.maxZ - rect.minZ) * 0.5);
      const nearEdge = Math.min(edgeX, edgeZ) < 0.2;
      const clearOfSpawn = Math.hypot(x - TRUCK_SPAWN.x, z - TRUCK_SPAWN.z) > 16;
      const open = !rect.regular && !rect.gravel;
      const crumbled = open && clearOfSpawn && nearEdge && terrainNoise(x * 0.41, z * 0.41) > 0.62;
      if (rect.regular && !rect.pad && clearOfSpawn && nearEdge && breaks.length < 140 && terrainNoise(x * 1.7, z * 1.1) > 0.8) {
        breaks.push({ x, z, scale: 0.85 + terrainNoise(x * 0.9, z * 0.7) * 0.55 });
      }
      if (crumbled || (open && clearOfSpawn && inPatch(patches, x, z))) {
        if (crumbled && breaks.length < 90 && terrainNoise(x * 1.9, z * 1.3) > 0.78) {
          breaks.push({ x, z, scale: 1.15 });
        }
        continue;
      }
      const a = base + iz * columns + ix;
      indices.push(a, a + 1, a + columns, a + 1, a + columns + 1, a + columns);
    }
  }
}

function finishMesh(positions, colors, uvs, indices, breaks, map, name, roughness, offset) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const normals = geometry.attributes.normal;
  let facing = 0;
  for (let i = 0; i < normals.count; i += 8) facing += normals.getY(i);
  if (facing < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const swap = indices[i];
      indices[i] = indices[i + 1];
      indices[i + 1] = swap;
    }
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
  }

  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      map,
      vertexColors: true,
      roughness,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: offset,
      polygonOffsetUnits: offset,
    }),
  );
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.userData.breaks = breaks;
  return mesh;
}

function buildRibbonMesh(ribbons, map, name, roughness, blockers = [], offset = -1) {
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];
  const breaks = [];
  const built = [...blockers];
  for (const rect of ribbons) {
    const blockers = built.filter((earlier) => overlaps(earlier, rect));
    appendRibbon(rect, blockers, positions, colors, uvs, indices, breaks);
    built.push(rect);
  }
  return finishMesh(positions, colors, uvs, indices, breaks, map, name, roughness, offset);
}

export function buildFortSableRoad() {
  const ring = PLACEMENTS.find((record) => record.id === 'parade-road-s');
  // Stop at the outer edge of the south parade road; do not run onto it.
  const drive = {
    id: 'drive',
    minX: ROAD.x - ROAD.halfWidth,
    maxX: ROAD.x + ROAD.halfWidth,
    minZ: ROAD.fromZ,
    maxZ: ring.position.z - ring.size.z / 2,
    wobble: 0,
    regular: true,
  };
  const roads = PLACEMENTS.filter((record) => record.type === 'road').map((record) => {
    const rect = rectOf(record);
    rect.regular = true;
    rect.wobble = 0;
    if (record.pad) rect.pad = true;
    return rect;
  });

  const approach = buildRibbonMesh([drive], blacktopTexture({ centerMarks: true }), 'fort-sable-drive', 0.9, [], -3);
  // Treat the drive as an earlier ribbon so base roads don't double-draw the overlap.
  const base = buildRibbonMesh(roads, blacktopTexture({ centerMarks: false }), 'fort-sable-base-roads', 0.9, [drive], -1);
  const group = new THREE.Group();
  group.name = 'fort-sable-road';
  group.add(approach, base);
  group.userData.breaks = [
    ...approach.userData.breaks,
    ...base.userData.breaks,
  ];
  return group;
}
