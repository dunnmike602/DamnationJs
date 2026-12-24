import {
  Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  SRGBColorSpace, Vector3,
} from 'three';

/** Distance in metres from the fort at which one simple mesh replaces its models. */
export const STAND_IN_SHOW_METRES = 340;
/** The models come back at this distance, so the two do not switch back and forth. */
export const STAND_IN_HIDE_METRES = 300;
/** Parts with a smaller radius than this cover about one pixel at the switch distance. */
const SMALLEST_RADIUS = 0.6;
/** Largest shape error in metres: about one pixel at the switch distance. */
const SHAPE_ERROR = 0.35;
/** Textures are read at this size, which leaves only their broad colours. */
const COLOR_PIXELS = 16;
const FULL_VIEW = Math.tan((58 * Math.PI) / 360);

const pixelCache = new Map();

/** Small copy of a texture as sRGB bytes, or null when it has no readable image. */
function texturePixels(texture) {
  const image = texture?.image;
  if (!image?.width || typeof document === 'undefined') return null;
  if (pixelCache.has(texture)) return pixelCache.get(texture);
  let pixels = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = COLOR_PIXELS;
    canvas.height = COLOR_PIXELS;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, COLOR_PIXELS, COLOR_PIXELS);
    pixels = context.getImageData(0, 0, COLOR_PIXELS, COLOR_PIXELS).data;
  } catch {
    // The part keeps its plain material colour.
  }
  pixelCache.set(texture, pixels);
  return pixels;
}

function skipped(mesh, root) {
  for (let node = mesh; node && node !== root; node = node.parent) {
    if (node.userData.designIgnore || node.userData.colliderOutline) return true;
  }
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  // Wire mesh, glass and light cones are close to invisible at this distance.
  return !material || material.visible === false || material.transparent || material.alphaTest > 0;
}

/**
 * Build one simple mesh from the models below `root`.
 * This is a generator: it yields after every part, so the work can be spread over frames.
 * It uses the live models, so it always matches the present layout of the fort.
 * @param {import('three').Object3D} root
 * @param {{ simplifySloppy: Function, getScale: Function }} simplifier
 * @returns {Generator<undefined, Mesh>}
 */
export function* buildStandIn(root, simplifier) {
  root.updateWorldMatrix(true, true);
  const meshes = [];
  root.traverse((child) => {
    if (child.isMesh && !child.isSkinnedMesh && child.geometry?.attributes.position && !skipped(child, root)) {
      meshes.push(child);
    }
  });
  const positions = [];
  const colors = [];
  const indices = [];
  const matrix = new Matrix4();
  const point = new Vector3();
  const color = new Color();

  for (const mesh of meshes) {
    const { geometry } = mesh;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const { position, uv } = geometry.attributes;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const copies = mesh instanceof InstancedMesh ? mesh.count : 1;
    for (let copy = 0; copy < copies; copy += 1) {
      if (copies > 1 || mesh.isInstancedMesh) {
        mesh.getMatrixAt(copy, matrix);
        matrix.premultiply(mesh.matrixWorld);
      } else matrix.copy(mesh.matrixWorld);
      if (geometry.boundingSphere.radius * matrix.getMaxScaleOnAxis() < SMALLEST_RADIUS) continue;

      const world = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i += 1) {
        point.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(world, i * 3);
      }
      const source = geometry.index
        ? Uint32Array.from(geometry.index.array)
        : Uint32Array.from({ length: position.count }, (_, i) => i);
      const [simple] = simplifier.simplifySloppy(
        source, world, 3, null, 0, SHAPE_ERROR / Math.max(simplifier.getScale(world, 3), 1e-3),
      );

      const pixels = uv ? texturePixels(material.map) : null;
      const numbers = new Map();
      for (const vertex of simple) {
        let number = numbers.get(vertex);
        if (number === undefined) {
          number = positions.length / 3;
          numbers.set(vertex, number);
          positions.push(world[vertex * 3], world[vertex * 3 + 1], world[vertex * 3 + 2]);
          color.setRGB(1, 1, 1);
          if (pixels) {
            const wrap = (value) => Math.min(COLOR_PIXELS - 1, Math.floor((value - Math.floor(value)) * COLOR_PIXELS));
            const v = wrap(uv.getY(vertex));
            const at = ((material.map.flipY ? COLOR_PIXELS - 1 - v : v) * COLOR_PIXELS + wrap(uv.getX(vertex))) * 4;
            color.setRGB(pixels[at] / 255, pixels[at + 1] / 255, pixels[at + 2] / 255, SRGBColorSpace);
          }
          if (material.color) color.multiply(material.color);
          colors.push(color.r, color.g, color.b);
        }
        indices.push(number);
      }
      yield;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1));
  geometry.computeBoundingSphere();
  pixelCache.clear();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({
    vertexColors: true, flatShading: true, side: DoubleSide, roughness: 1, metalness: 0,
  }));
  mesh.name = 'fort-stand-in';
  mesh.matrixAutoUpdate = false;
  mesh.userData.designIgnore = true;
  return mesh;
}

/** Shows either the models of the fort or its stand-in. */
export class FortStandIn {
  /** @param {import('three').Object3D} parent */
  constructor(parent) {
    this.parent = parent;
    this.mesh = null;
    this.job = null;
    this.far = false;
    this.suspended = false;
    /** Called with the finished mesh, for example to compile its shader before it shows. */
    this.onReady = null;
    /** Models to hide in the distance, with their first layers. */
    this.hidden = [];
  }

  /**
   * @param {import('three').Object3D} root  Gets a stand-in.
   * @param {object} simplifier
   */
  start(root, simplifier) {
    this.root = root;
    this.job = buildStandIn(root, simplifier);
  }

  /**
   * Work on the stand-in for a few milliseconds.
   * @returns {boolean} True on the call that finishes it.
   */
  work(budget = 3) {
    if (!this.job) return false;
    const end = performance.now() + budget;
    do {
      const step = this.job.next();
      if (!step.done) continue;
      this.job = null;
      this.mesh = step.value;
      this.mesh.visible = false;
      this.bounds = new Box3().setFromObject(this.mesh);
      this.parent.add(this.mesh);
      this.onReady?.(this.mesh);
      return true;
    } while (performance.now() < end);
    return false;
  }

  /** Design Mode edits the models, so it always shows them. */
  setSuspended(on) {
    this.suspended = on;
    if (on) this.show(false);
  }

  /**
   * @param {{ position: Vector3, fov?: number }} camera
   * @param {import('three').Object3D[]} [others]  Also hidden in the distance, without a stand-in.
   */
  update(camera, others = []) {
    if (!this.mesh || this.suspended) return;
    // A narrow view enlarges the fort, so the models must stay for longer.
    const zoom = Math.max(1, FULL_VIEW / Math.tan(((camera.fov ?? 58) * Math.PI) / 360));
    const distance = this.bounds.distanceToPoint(camera.position) / zoom;
    if (this.far ? distance < STAND_IN_HIDE_METRES : distance > STAND_IN_SHOW_METRES) this.show(!this.far, others);
  }

  /**
   * The models are hidden with layers, not `visible`. Their lights stay on, because a change in the
   * number of lights compiles every lit shader again, and other systems keep their own `visible` state.
   */
  show(far, others = []) {
    if (far === this.far) return;
    this.far = far;
    this.mesh.visible = far;
    if (!far) {
      for (const { object, mask } of this.hidden) object.layers.mask = mask;
      this.hidden = [];
      return;
    }
    for (const root of [this.root, ...others]) {
      root?.traverse((object) => {
        if (!object.isMesh && !object.isLine && !object.isSprite && !object.isPoints) return;
        this.hidden.push({ object, mask: object.layers.mask });
        object.layers.mask = 0;
      });
    }
  }
}
