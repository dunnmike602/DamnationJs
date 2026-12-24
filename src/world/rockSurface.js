import * as THREE from 'three';

const SUBDIVISION_LEVELS = 1;

/**
 * Shape variants made from each source rock.
 * 0: rounded boulder.
 * 1: flat, wide slab with a fractured top.
 * 2: taller rock with broken sides.
 * 3: rock with several fractured faces and smooth shading.
 */
export const ROCK_VARIANTS = [
  { id: 0, subdivision: 1, fractured: false, heightScale: 1, widthScale: 1, topFlatten: 0, taper: 0, cuts: 0, noise: 1 },
  { id: 1, subdivision: 1, fractured: false, heightScale: 0.72, widthScale: 1.08, topFlatten: 0.55, taper: 0.05, cuts: 2, noise: 0.8 },
  { id: 2, subdivision: 1, fractured: false, heightScale: 1.12, widthScale: 0.9, topFlatten: 0.12, taper: 0.22, cuts: 3, noise: 1.15 },
  { id: 3, subdivision: 1, fractured: false, heightScale: 0.9, widthScale: 1, topFlatten: 0.25, taper: 0.1, cuts: 4, noise: 0.7 },
];

function weld(geometry) {
  const position = geometry.attributes.position;
  const color = geometry.attributes.color;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  const lookup = new Map();
  const positions = [];
  const colors = [];
  const faces = [];
  const remap = new Uint32Array(position.count);

  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const key = `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)}`;
    let id = lookup.get(key);
    if (id === undefined) {
      id = positions.length / 3;
      lookup.set(key, id);
      positions.push(x, y, z);
      if (color) colors.push(color.getX(i), color.getY(i), color.getZ(i));
    }
    remap[i] = id;
  }

  for (let i = 0; i < count; i += 3) {
    const a = remap[index ? index.getX(i) : i];
    const b = remap[index ? index.getX(i + 1) : i + 1];
    const c = remap[index ? index.getX(i + 2) : i + 2];
    if (a !== b && b !== c && c !== a) faces.push(a, b, c);
  }
  return { positions, colors, faces };
}

function edgeKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/** One Loop subdivision step on a closed triangle mesh. */
function subdivide({ positions, colors, faces }) {
  const vertexCount = positions.length / 3;
  const edges = new Map();
  const neighbors = Array.from({ length: vertexCount }, () => new Set());

  for (let i = 0; i < faces.length; i += 3) {
    const tri = [faces[i], faces[i + 1], faces[i + 2]];
    for (let k = 0; k < 3; k += 1) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      const opposite = tri[(k + 2) % 3];
      const key = edgeKey(a, b);
      let edge = edges.get(key);
      if (!edge) {
        edge = { a: Math.min(a, b), b: Math.max(a, b), opposite: [], point: -1 };
        edges.set(key, edge);
      }
      edge.opposite.push(opposite);
      neighbors[a].add(b);
      neighbors[b].add(a);
    }
  }

  const nextPositions = [];
  const nextColors = [];
  const hasColor = colors.length === positions.length;
  const read = (source, index) => [source[index * 3], source[index * 3 + 1], source[index * 3 + 2]];

  for (let v = 0; v < vertexCount; v += 1) {
    const ring = [...neighbors[v]];
    const n = ring.length;
    const beta = n === 3
      ? 0.1875
      : (1 / n) * (0.625 - (0.375 + 0.25 * Math.cos((2 * Math.PI) / n)) ** 2);
    const p = read(positions, v);
    const sum = [0, 0, 0];
    for (const other of ring) {
      const q = read(positions, other);
      sum[0] += q[0];
      sum[1] += q[1];
      sum[2] += q[2];
    }
    const weight = 1 - n * beta;
    nextPositions.push(
      weight * p[0] + beta * sum[0],
      weight * p[1] + beta * sum[1],
      weight * p[2] + beta * sum[2],
    );
    if (hasColor) nextColors.push(...read(colors, v));
  }

  for (const edge of edges.values()) {
    const a = read(positions, edge.a);
    const b = read(positions, edge.b);
    let point;
    if (edge.opposite.length === 2) {
      const c = read(positions, edge.opposite[0]);
      const d = read(positions, edge.opposite[1]);
      point = [0, 1, 2].map((axis) => 0.375 * (a[axis] + b[axis]) + 0.125 * (c[axis] + d[axis]));
    } else {
      point = [0, 1, 2].map((axis) => 0.5 * (a[axis] + b[axis]));
    }
    edge.point = nextPositions.length / 3;
    nextPositions.push(...point);
    if (hasColor) {
      const ca = read(colors, edge.a);
      const cb = read(colors, edge.b);
      nextColors.push(0.5 * (ca[0] + cb[0]), 0.5 * (ca[1] + cb[1]), 0.5 * (ca[2] + cb[2]));
    }
  }

  const nextFaces = [];
  const point = (a, b) => edges.get(edgeKey(a, b)).point;
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i];
    const b = faces[i + 1];
    const c = faces[i + 2];
    const ab = point(a, b);
    const bc = point(b, c);
    const ca = point(c, a);
    nextFaces.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
  }
  return { positions: nextPositions, colors: nextColors, faces: nextFaces };
}

function hash3(x, y, z, seed) {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, y, z, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fade = (t) => t * t * (3 - 2 * t);
  const tx = fade(x - x0);
  const ty = fade(y - y0);
  const tz = fade(z - z0);
  const lerp = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash3(x0 + i, y0 + j, z0 + k, seed);
  const x00 = lerp(c(0, 0, 0), c(1, 0, 0), tx);
  const x10 = lerp(c(0, 1, 0), c(1, 1, 0), tx);
  const x01 = lerp(c(0, 0, 1), c(1, 0, 1), tx);
  const x11 = lerp(c(0, 1, 1), c(1, 1, 1), tx);
  return lerp(lerp(x00, x10, ty), lerp(x01, x11, ty), tz) * 2 - 1;
}

function fractalNoise(x, y, z, seed) {
  return valueNoise(x, y, z, seed) * 0.62
    + valueNoise(x * 2.03 + 11.7, y * 2.03 + 3.1, z * 2.03 + 7.9, seed + 1) * 0.27
    + valueNoise(x * 4.11 + 5.3, y * 4.11 + 17.2, z * 4.11 + 1.4, seed + 2) * 0.11;
}

function fitToSourceBounds(geometry, sourceBox) {
  const position = geometry.attributes.position;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const sourceSize = sourceBox.getSize(new THREE.Vector3());
  const sourceCenter = sourceBox.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const sx = sourceSize.x / Math.max(size.x, 1e-6);
  const sy = sourceSize.y / Math.max(size.y, 1e-6);
  const sz = sourceSize.z / Math.max(size.z, 1e-6);
  for (let i = 0; i < position.count; i += 1) {
    const x = sourceCenter.x + (position.getX(i) - center.x) * sx;
    const z = sourceCenter.z + (position.getZ(i) - center.z) * sz;
    const y = sourceBox.min.y + (position.getY(i) - box.min.y) * sy;
    position.setXYZ(i, x, Math.max(y, sourceBox.min.y), z);
  }
  position.needsUpdate = true;
}

function fracturePlanes(sourceBox, count, seed) {
  const size = sourceBox.getSize(new THREE.Vector3());
  const center = sourceBox.getCenter(new THREE.Vector3());
  const planes = [];
  for (let i = 0; i < count; i += 1) {
    const angle = hash3(i, 3, 7, seed) * Math.PI * 2;
    const tilt = 0.15 + hash3(i, 5, 11, seed) * (i === 0 ? 0.75 : 0.55);
    const normal = new THREE.Vector3(
      Math.cos(angle) * Math.cos(tilt),
      Math.sin(tilt),
      Math.sin(angle) * Math.cos(tilt),
    ).normalize();
    const reach = Math.abs(normal.x) * size.x * 0.5
      + Math.abs(normal.y) * size.y * 0.5
      + Math.abs(normal.z) * size.z * 0.5;
    const depth = 0.62 + hash3(i, 9, 13, seed) * 0.2;
    planes.push({ normal, offset: normal.dot(center) + reach * depth });
  }
  return planes;
}

/**
 * Build a visual copy of a low-polygon rock.
 * The source geometry stays unchanged, so collision can continue to use it.
 * `variant` selects one of the shapes in ROCK_VARIANTS.
 * `simple` leaves out the subdivision: a quarter of the triangles, for distant rocks.
 */
export function createRoundedRockGeometry(source, seed = 1, variant = 0, simple = false) {
  const shape = ROCK_VARIANTS[variant] ?? ROCK_VARIANTS[0];
  let mesh = weld(source);
  for (let level = 0; level < (simple ? 0 : shape.subdivision); level += 1) mesh = subdivide(mesh);

  source.computeBoundingBox();
  const sourceBox = source.boundingBox.clone();
  const sourceSize = sourceBox.getSize(new THREE.Vector3());
  const sourceCenter = sourceBox.getCenter(new THREE.Vector3());

  let geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
  if (mesh.colors.length === mesh.positions.length) {
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(mesh.colors, 3));
  }
  geometry.setIndex(mesh.faces);
  geometry.computeVertexNormals();

  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const amplitude = Math.max(sourceSize.x, sourceSize.y, sourceSize.z) * 0.065 * shape.noise;
  const frequency = 1.7 / Math.max(sourceSize.x, sourceSize.z, 0.01);
  const height = Math.max(sourceSize.y, 0.01);

  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const relativeHeight = (y - sourceBox.min.y) / height;
    const baseMask = THREE.MathUtils.smoothstep(relativeHeight, 0.0, 0.18);
    const noise = fractalNoise(x * frequency, y * frequency, z * frequency, seed + shape.id * 17);
    const offset = noise * amplitude * baseMask;
    position.setXYZ(
      i,
      x + normal.getX(i) * offset,
      y + normal.getY(i) * offset,
      z + normal.getZ(i) * offset,
    );
  }

  // Change the proportions of the variant. The final fit keeps the source bounds.
  for (let i = 0; i < position.count; i += 1) {
    let x = position.getX(i);
    let y = position.getY(i);
    let z = position.getZ(i);
    const relativeHeight = THREE.MathUtils.clamp((y - sourceBox.min.y) / height, 0, 1);
    const taper = 1 - shape.taper * relativeHeight * relativeHeight;
    x = sourceCenter.x + (x - sourceCenter.x) * shape.widthScale * taper;
    z = sourceCenter.z + (z - sourceCenter.z) * shape.widthScale * taper;
    const flattenStart = 0.55;
    if (relativeHeight > flattenStart && shape.topFlatten > 0) {
      const top = (relativeHeight - flattenStart) / (1 - flattenStart);
      y -= (y - (sourceBox.min.y + height * flattenStart)) * shape.topFlatten * top;
    }
    y = sourceBox.min.y + (y - sourceBox.min.y) * shape.heightScale;
    position.setXYZ(i, x, y, z);
  }

  // Cut flat faces into the rock so that some surfaces look fractured.
  if (shape.cuts > 0) {
    const planes = fracturePlanes(sourceBox, shape.cuts, seed + shape.id * 31);
    for (const plane of planes) {
      for (let i = 0; i < position.count; i += 1) {
        const x = position.getX(i);
        const y = position.getY(i);
        const z = position.getZ(i);
        const distance = plane.normal.x * x + plane.normal.y * y + plane.normal.z * z - plane.offset;
        if (distance <= 0) continue;
        position.setXYZ(
          i,
          x - plane.normal.x * distance,
          y - plane.normal.y * distance,
          z - plane.normal.z * distance,
        );
      }
    }
  }

  fitToSourceBounds(geometry, sourceBox);

  if (shape.fractured) {
    // Separate the faces so that fractured surfaces keep sharp edges.
    const flat = geometry.toNonIndexed();
    geometry.dispose();
    geometry = flat;
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.roundedRock = true;
  geometry.userData.rockVariant = shape.id;
  return geometry;
}
