import { DoubleSide, Matrix4, Mesh, NoBlending, Raycaster, Scene, ShaderMaterial, Vector2, Vector3 } from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';

const PANEL_WIDTH = 528;
const PANEL_MARGIN = 8;
const EPSILON = 1e-5;

export function dashboardScale(width, height, contentWidth, contentHeight) {
  if (!(contentWidth > 0 && contentHeight > 0)) return 1;
  return Math.max(0, Math.min(1, (width - 2 * PANEL_MARGIN) / contentWidth,
    (height - 2 * PANEL_MARGIN) / contentHeight));
}

/** Fit the width, then stretch only the height so the dash fills the panel. */
export function dashboardStretch(width, height, contentWidth, contentHeight) {
  if (!(contentWidth > 0 && contentHeight > 0)) return { scaleX: 1, scaleY: 1 };
  const availW = Math.max(0, width - 2 * PANEL_MARGIN);
  const availH = Math.max(0, height - 2 * PANEL_MARGIN);
  return {
    scaleX: Math.max(0, Math.min(1, availW / contentWidth)),
    scaleY: Math.max(0, availH / contentHeight),
  };
}

/** Find the centre and axes of a rectangular screen from its UVs and vertices. */
export function dashboardPlane(mesh) {
  const positions = mesh?.geometry?.attributes?.position;
  const uvs = mesh?.geometry?.attributes?.uv;
  if (!positions || !uvs || positions.count !== uvs.count) return null;
  const { index } = mesh.geometry;
  const point = (i) => new Vector3().fromBufferAttribute(positions, i);
  const uv = (i) => new Vector2().fromBufferAttribute(uvs, i);
  const min = new Vector2(Infinity, Infinity);
  const max = new Vector2(-Infinity, -Infinity);
  for (let i = 0; i < uvs.count; i += 1) {
    const p = uv(i);
    min.min(p);
    max.max(p);
  }
  const mid = min.clone().add(max).multiplyScalar(0.5);
  for (let i = 0; i + 2 < (index?.count ?? positions.count); i += 3) {
    const [a, b, c] = [i, i + 1, i + 2].map((j) => index ? index.getX(j) : j);
    const origin = uv(a);
    const s = uv(b).sub(origin);
    const t = uv(c).sub(origin);
    const det = s.x * t.y - s.y * t.x;
    if (Math.abs(det) < EPSILON) continue;
    const p = point(a);
    const e = point(b).sub(p);
    const f = point(c).sub(p);
    const u = e.clone().multiplyScalar(t.y).addScaledVector(f, -s.y).divideScalar(det);
    const v = f.clone().multiplyScalar(s.x).addScaledVector(e, -t.x).divideScalar(det);
    if (u.lengthSq() < EPSILON ** 2 || v.lengthSq() < EPSILON ** 2) continue;
    const centre = p.addScaledVector(u, mid.x - origin.x).addScaledVector(v, mid.y - origin.y);
    const x = u.multiplyScalar(max.x - min.x);
    const y = v.multiplyScalar(max.y - min.y);
    // Reject non-affine UVs or non-planar geometry instead of projecting a distorted panel.
    for (let j = 0; j < positions.count; j += 1) {
      const st = uv(j);
      const expected = centre.clone()
        .addScaledVector(x, (st.x - mid.x) / (max.x - min.x))
        .addScaledVector(y, (st.y - mid.y) / (max.y - min.y));
      if (expected.distanceTo(point(j)) > Math.max(x.length(), y.length()) * 0.001) return null;
    }
    return { centre, x, y };
  }
  return null;
}

function isDepthSurface(hit) {
  const { object } = hit;
  for (let parent = object; parent; parent = parent.parent) {
    if (!parent.visible) return false;
  }
  const mat = Array.isArray(object.material) ? object.material[hit.face?.materialIndex] : object.material;
  return mat?.visible && mat.depthWrite && mat.opacity > 0;
}

/** Displays the existing DOM through the screen-shaped opening in the WebGL canvas. */
export class CockpitDashboard {
  static create(options) {
    const plane = dashboardPlane(options.screen);
    if (!plane || !options.dashboard?.parentNode) return null;
    const display = new CockpitDashboard(options, plane);
    if (display.align()) return display;
    display.dispose();
    return null;
  }

  constructor({ screen, dashboard, vehicle, camera, canvas, host, getState, setMounted }, plane) {
    Object.assign(this, { screen, dashboard, vehicle, camera, canvas, host, getState, setMounted, plane });
    this.home = dashboard.parentNode;
    this.sibling = dashboard.nextSibling;
    this.mounted = false;
    this.interactive = false;
    this.cameraPosition = new Vector3();
    this.centre = new Vector3();
    this.x = new Vector3();
    this.y = new Vector3();
    this.normal = new Vector3();
    this.up = new Vector3();
    this.ray = new Raycaster();
    this.ndc = new Vector2();
    this.pointers = new Map();
    this.css = new CSS3DRenderer();
    this.css.domElement.className = 'cockpit-dashboard-layer';
    this.css.domElement.hidden = true;
    host.insertBefore(this.css.domElement, canvas);
    this.panel = new CSS3DObject(document.createElement('div'));
    this.panel.element.className = 'cockpit-dashboard-screen';
    this.panel.element.style.width = `${PANEL_WIDTH}px`;
    this.panel.matrixAutoUpdate = false;
    this.cssScene = new Scene();
    this.cssScene.add(this.panel);
    this.resizeObserver = new ResizeObserver(() => this.fit());
    this.resizeObserver.observe(this.dashboard);
    this.maskScene = new Scene();
    this.mask = new Mesh(screen.geometry, new ShaderMaterial({
      side: DoubleSide,
      blending: NoBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
    }));
    this.mask.layers.mask = screen.layers.mask;
    this.mask.matrixAutoUpdate = false;
    this.maskScene.add(this.mask);
    this.rotation = new Matrix4();

    this.dispatchLever = (lever, type, event) => {
      lever.dispatchEvent(new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: event.pointerId,
        pointerType: event.pointerType || 'mouse',
        isPrimary: true,
        button: event.button,
        buttons: event.buttons,
        clientX: event.clientX,
        clientY: event.clientY,
      }));
    };
    this.down = (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      const target = this.controlAt(event);
      if (!target) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      canvas.setPointerCapture?.(event.pointerId);
      if (target.lever) {
        this.pointers.set(event.pointerId, target.lever);
        target.lever.focus({ preventScroll: true });
        this.dispatchLever(target.lever, 'pointerdown', event);
        return;
      }
      this.pointers.set(event.pointerId, target.button);
      target.button.focus({ preventScroll: true });
    };
    this.moveEvent = (event) => {
      const held = this.pointers.get(event.pointerId);
      if (held?.id !== 'gear-lever') return;
      event.stopImmediatePropagation();
      this.dispatchLever(held, 'pointermove', event);
    };
    this.upEvent = (event) => {
      const held = this.pointers.get(event.pointerId);
      if (!held) return;
      this.pointers.delete(event.pointerId);
      event.stopImmediatePropagation();
      if (held.id === 'gear-lever') {
        this.dispatchLever(held, event.type === 'pointerup' ? 'pointerup' : 'pointercancel', event);
        return;
      }
      const target = event.type === 'pointerup' && this.controlAt(event);
      if (target?.button !== held) return;
      // Preserve the clicked rocker half: .click() on the button would toggle instead.
      target.element.dispatchEvent(new MouseEvent('click', {
        bubbles: true, cancelable: true, detail: 1,
        clientX: event.clientX, clientY: event.clientY,
      }));
    };
    host.addEventListener('pointerdown', this.down, true);
    host.addEventListener('pointermove', this.moveEvent, true);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      host.addEventListener(type, this.upEvent, true);
    }
  }

  align() {
    const { screen, vehicle, plane, centre, x, y, normal, up } = this;
    screen.updateWorldMatrix(true, false);
    centre.copy(plane.centre).applyMatrix4(screen.matrixWorld);
    x.copy(plane.centre).add(plane.x).applyMatrix4(screen.matrixWorld).sub(centre);
    y.copy(plane.centre).add(plane.y).applyMatrix4(screen.matrixWorld).sub(centre);
    const width = x.length();
    const height = y.length();
    if (!(width > EPSILON && height > EPSILON)) return false;
    x.divideScalar(width);
    y.divideScalar(height);
    if (Math.abs(x.dot(y)) > 0.001) return false;
    // Keep the text upright and face the cab. The artist's front face can point into the dash.
    up.set(0, 1, 0).transformDirection(vehicle.matrixWorld);
    if (y.dot(up) < 0) y.negate();
    normal.crossVectors(x, y).normalize();
    up.set(0, 0, -1).transformDirection(vehicle.matrixWorld);
    if (normal.dot(up) < 0) {
      x.negate();
      normal.negate();
    }
    const panelHeight = PANEL_WIDTH * height / width;
    if (Math.abs((this.panelHeight ?? 0) - panelHeight) > 0.01) {
      this.panelHeight = panelHeight;
      this.panel.element.style.height = `${panelHeight}px`;
      this.fit();
    }
    const scale = width / PANEL_WIDTH;
    this.panel.matrix.copy(this.rotation.makeBasis(x, y, normal)).scale(up.setScalar(scale)).setPosition(centre);
    this.panel.matrixWorldNeedsUpdate = true;
    this.mask.matrix.copy(screen.matrixWorld);
    this.mask.matrixWorldNeedsUpdate = true;
    return true;
  }

  setView({ width, height, offsetX = 0, offsetY = 0 }) {
    this.css.setSize(width, height);
    const { style } = this.css.domElement;
    style.left = `${offsetX}px`;
    style.top = `${offsetY}px`;
  }

  fit() {
    if (!this.mounted) return;
    const { offsetWidth, offsetHeight } = this.dashboard;
    const { scaleX, scaleY } = dashboardStretch(PANEL_WIDTH, this.panelHeight, offsetWidth, offsetHeight);
    this.panel.element.style.setProperty('--cockpit-dash-scale-x', String(scaleX));
    this.panel.element.style.setProperty('--cockpit-dash-scale-y', String(scaleY));
  }

  mount(mounted) {
    if (this.mounted === mounted) return;
    this.mounted = mounted;
    if (mounted) this.panel.element.appendChild(this.dashboard);
    else {
      this.home.insertBefore(this.dashboard, this.sibling?.parentNode === this.home ? this.sibling : null);
      this.dashboard.inert = false;
      this.pointers.clear();
    }
    this.setMounted(mounted);
    this.fit();
  }

  prepare(camera) {
    const state = this.getState();
    this.mount(state.mounted);
    camera.getWorldPosition(this.cameraPosition);
    const visible = this.mounted && camera === this.camera && state.visible && this.align()
      && this.normal.dot(this.cameraPosition.sub(this.centre)) > 0;
    this.interactive = visible && state.interactive;
    if (this.mounted) this.dashboard.inert = !this.interactive;
    this.css.domElement.hidden = !visible;
    if (visible) this.css.render(this.cssScene, camera);
    return visible;
  }

  /** Fill only the visible screen pixels with transparent black; retain the main pass depth. */
  reveal(renderer, camera) {
    const autoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      renderer.render(this.maskScene, camera);
    } finally {
      renderer.autoClear = autoClear;
    }
  }

  controlAt(event) {
    if (!this.interactive || !this.getState().interactive || event.target !== this.canvas) return null;
    const element = document.elementsFromPoint(event.clientX, event.clientY)
      .find((el) => this.dashboard.contains(el) && (
        el.closest('button:not(:disabled)') || el.closest('#gear-lever')
      ));
    const lever = element?.closest('#gear-lever') || null;
    const button = lever ? null : element?.closest('button');
    if (!lever && !button) return null;
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return null;
    this.ndc.set((event.clientX - left) * 2 / width - 1, 1 - (event.clientY - top) * 2 / height);
    this.ray.layers.mask = this.camera.layers.mask;
    this.ray.setFromCamera(this.ndc, this.camera);
    // Use the physical polygon, not the rectangular bounds of its projected CSS element.
    this.mask.updateMatrixWorld();
    const hit = this.ray.intersectObject(this.mask, false)[0];
    if (!hit) return null;
    const previousFar = this.ray.far;
    let covered;
    try {
      this.ray.far = hit.distance - 0.001;
      covered = this.ray.intersectObject(this.vehicle, true)
        .some((item) => item.object !== this.screen && isDepthSurface(item));
    } finally {
      this.ray.far = previousFar;
    }
    return covered ? null : { button, element, lever };
  }

  dispose() {
    this.mount(false);
    this.resizeObserver.disconnect();
    this.host.removeEventListener('pointerdown', this.down, true);
    this.host.removeEventListener('pointermove', this.moveEvent, true);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.host.removeEventListener(type, this.upEvent, true);
    }
    this.css.domElement.remove();
    this.mask.material.dispose();
  }
}
