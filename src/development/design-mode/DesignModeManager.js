import { Box3, Box3Helper, Matrix4, MOUSE, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { ObjectPicker, ObjectSelection } from './ObjectSelection.js';
import { DeveloperOverlay } from './DeveloperOverlay.js';
import { commitCollision } from './DesignCollision.js';
import { copyDetailsText } from './CopyDetails.js';
import { GlbPlacement } from './GlbPlacement.js';
import { deleteSelection } from './DeleteSelection.js';
import { codeFor } from '../../input/KeyBindingsRuntime.js';
import { BASE_OFFSET } from '../../world/fortSableScale.js';

const TOOLS = { Digit1: 'translate', Digit2: 'rotate', Digit3: 'scale' };
const REVIEW_ORDER = ['follow', 'top', 'iso'];
const { x: BASE_X, z: BASE_Z } = BASE_OFFSET;
const REVIEW_POSES = {
  top: { up: [0, 0, 1], position: [BASE_X, 344, BASE_Z], look: [BASE_X, 4, BASE_Z] },
  iso: { up: [0, 1, 0], position: [BASE_X + 168, 148, BASE_Z - 196], look: [BASE_X, 6, BASE_Z] },
};
const IDENTITY = new Matrix4();
const MIN_SCALE = 0.0001;
const MAX_SCALE = 100000;

function clearGameplayInput(game) {
  const { input, cameraRig } = game;
  for (const set of [input.keys, input.held, input.edges, input.released]) set.clear();
  input.clearGamepadHolds();
  input.clearAxes();
  input.clearPadCombatActions();
  input.gamepad.disarmTriggers();
  input.gamepad.syncEdges();
  for (const pointerId of cameraRig.pointers.keys()) {
    if (game.container.hasPointerCapture?.(pointerId)) game.container.releasePointerCapture(pointerId);
  }
  cameraRig.pointers.clear();
}

export class DesignModeManager {
  constructor(game, input) {
    this.game = game;
    this.input = input;
    this.active = false;
    this.picker = new ObjectPicker(game.scene);
    this.importer = new GlbPlacement(game.scene);
    this.overlay = new DeveloperOverlay({
      setMode: (mode) => this.setTool(mode),
      importFile: (file) => this.importGlb(file),
      previewTime: (minute) => this.previewTime(minute),
      remove: () => this.deleteSelected(),
      copy: () => {
        if (!this.selection) return;
        try {
          void this.overlay.showCopy(copyDetailsText(this.selection));
        } catch (error) {
          this.overlay.closeMenu();
          this.overlay.message(`Could not read the selection: ${error.message}`);
        }
      },
    });
    this.camera = game.cameraRig.camera.clone();
    this.controls = new TransformControls(this.camera);
    this.controls.setSize(0.82);
    this.helper = this.controls.getHelper();
    this.helper.userData.designIgnore = true;
    this.box = new Box3();
    this.outline = new Box3Helper(this.box, 0x6bebff);
    this.outline.userData.designIgnore = true;
    this.outline.material.depthTest = false;
    this.outline.material.transparent = true;
    this.outline.material.toneMapped = false;
    this.outline.renderOrder = 1000;
    this.outline.visible = false;
    this.controls.addEventListener('mouseDown', () => {
      if (!this.selection) return;
      this.orbit.enabled = false;
      this.input.cameraMovement.clear();
      this.edit = this.selection.begin();
      this.edit.uniformScale = this.controls.mode === 'scale' && this.controls.axis === 'XYZ';
      this.overlay.message('');
    });
    this.controls.addEventListener('objectChange', () => this.updateTransform());
    this.controls.addEventListener('mouseUp', () => {
      this.finishTransform();
      this.orbit.enabled = true;
    });
  }

  canEnter() {
    const game = this.game;
    return game.playing && !game.gamePaused && !game.menu?.visible
      && !game.gameMenu?.visible && !game.gameUi?.isOpen?.();
  }

  toggle() {
    if (this.active) this.exit();
    else if (this.canEnter()) this.enter();
  }

  enter() {
    this.active = true;
    this.game.world?.setEditing?.(true);
    if (import.meta.env.DEV) window.__sableReview = this;
    this.input.suspendHeldKeys(this.game.input);
    clearGameplayInput(this.game);
    document.exitPointerLock?.();
    const source = this.game.cameraRig.camera;
    this.camera.copy(source, false);
    source.updateWorldMatrix(true, false);
    source.matrixWorld.decompose(this.camera.position, this.camera.quaternion, this.camera.scale);
    this.camera.up.copy(source.up);
    const viewPosition = this.camera.position.clone();
    const viewQuaternion = this.camera.quaternion.clone();
    const direction = new Vector3(0, 0, -1).applyQuaternion(viewQuaternion);
    this.orbit = new OrbitControls(this.camera);
    this.orbit.mouseButtons = { LEFT: null, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.ROTATE };
    this.orbit.minDistance = 0.1;
    this.orbit.maxDistance = 900;
    this.orbit.target.copy(viewPosition).addScaledVector(direction, 12);
    this.overlay.setTimeOfDay(Math.floor(this.game.world.time.hour * 60));
    this.overlay.show();
    this.syncViewport();
    this.game.scene.add(this.outline, this.helper);
    const viewport = this.overlay.viewport;
    this.controls.connect(viewport);
    this.orbit.connect(viewport);
    this.orbit.addEventListener('change', () => { this.placementDirty = true; });
    this.orbit.update();
    // OrbitControls aims at the world origin when it is created. Restore the gameplay view.
    this.camera.position.copy(viewPosition);
    this.camera.quaternion.copy(viewQuaternion);
    this.camera.updateMatrixWorld(true);
    this.review = 'follow';
    this.reviewPose = null;
    this.pointerEvents = new AbortController();
    const opts = { signal: this.pointerEvents.signal };
    viewport.addEventListener('blur', () => this.input.cameraMovement.clear(), opts);
    viewport.addEventListener('pointerdown', (event) => {
      viewport.focus({ preventScroll: true });
      this.overlay.closeMenu();
      this.pointer = { id: event.pointerId, button: event.button, x: event.clientX, y: event.clientY,
        onGizmo: this.controls.dragging };
    }, opts);
    viewport.addEventListener('pointerup', (event) => this.pointerUp(event), opts);
    viewport.addEventListener('pointercancel', () => this.cancelPointer(), opts);
    viewport.addEventListener('pointermove', (event) => {
      if (!this.importer.preview) return;
      this.placementPointer = { clientX: event.clientX, clientY: event.clientY };
      this.placementDirty = true;
    }, opts);
    viewport.addEventListener('pointerleave', () => {
      this.placementPointer = null;
      this.importer.showAt(null);
    }, opts);
    for (const type of ['dragover', 'drop']) {
      this.overlay.root.addEventListener(type, (event) => {
        if (!Array.from(event.dataTransfer?.types ?? []).includes('Files')) return;
        event.preventDefault();
        if (type !== 'drop' || event.target !== viewport) return;
        const files = event.dataTransfer.files;
        if (files.length !== 1) {
          this.overlay.message('Drop one .glb file at a time.');
          return;
        }
        viewport.focus({ preventScroll: true });
        void this.importGlb(files[0], { clientX: event.clientX, clientY: event.clientY });
      }, opts);
    }
  }

  pointerUp(event) {
    const pointer = this.pointer;
    this.pointer = null;
    if (!pointer || pointer.id !== event.pointerId || pointer.onGizmo
      || Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 5) return;
    if (pointer.button !== 0 && pointer.button !== 2) return;
    if (this.importer.preview) {
      if (pointer.button === 0 && !this.placeImport(event)) {
        this.overlay.message('Aim at a visible surface, then click to place the model. Esc cancels.');
      }
      return;
    }
    const hit = this.picker.at(event, this.overlay.viewport.getBoundingClientRect(), this.camera, event.altKey);
    if (pointer.button === 0) this.select(hit);
    else if (this.selection?.covers(hit)) {
      this.overlay.openMenu(event.clientX, event.clientY, this.deleteReason());
    }
  }

  deleteReason() {
    const target = this.selection?.target;
    if (!target) return '';
    if (target === this.game.world?.terrain?.mesh) return 'The game requires its terrain.';
    if (target === this.game.truck?.object) return 'The game requires its player vehicle.';
    return '';
  }

  deleteSelected() {
    if (!this.active || !this.selection || this.deleteReason()) return;
    const { name } = this.selection;
    this.overlay.closeMenu();
    this.cancelPointer();
    if (!deleteSelection(this.selection, this.game.physics, this.importer)) return;
    this.select(null);
    this.game.mapRendering?.renderer?.invalidate?.();
    if (this.game.worldProbe) this.game.worldProbe.probeKeyValid = false;
    this.overlay.message(`${name} removed from the scene.`);
  }

  async importGlb(file, dropPoint = null) {
    if (!this.active) return;
    this.cancelPointer();
    this.select(null);
    this.placementPointer = dropPoint;
    const request = {};
    this.importRequest = request;
    this.overlay.message(`Loading ${file.name}…`);
    try {
      const preview = await this.importer.load(file);
      if (this.importRequest !== request || !preview) return;
      if (dropPoint && this.placeImport(dropPoint)) return;
      this.overlay.message(`Click a surface to place ${file.name}. Esc cancels.`);
      this.placementDirty = true;
    } catch (error) {
      if (this.importRequest === request) this.overlay.message(`Cannot import ${file.name}: ${error.message}`);
    } finally {
      if (this.importRequest === request) this.importRequest = null;
    }
  }

  placementPoint(event) {
    return this.picker.surfaceAt(event, this.overlay.viewport.getBoundingClientRect(), this.camera);
  }

  placeImport(event) {
    const placed = this.importer.place(this.placementPoint(event));
    if (!placed) return false;
    this.placementPointer = null;
    this.select(new ObjectSelection({ object: placed }));
    this.game.mapRendering?.renderer?.invalidate?.();
    this.overlay.message(`${placed.name} placed. The model has no collision until it is configured in the project.`);
    return true;
  }

  cancelImport() {
    this.importRequest = null;
    this.placementPointer = null;
    this.importer.cancel();
  }

  cancelPointer() {
    if (!this.active) return;
    const viewport = this.overlay.viewport;
    if (this.pointer && viewport.hasPointerCapture?.(this.pointer.id)) {
      viewport.releasePointerCapture(this.pointer.id);
    }
    this.pointer = null;
    this.finishTransform();
    this.controls.pointerUp(null);
    // Leaving Design Mode disposes the orbit controls before the overlay hides.
    // Hiding the overlay restores focus, and the focus change can call this method.
    if (this.orbit) this.orbit.enabled = true;
  }

  select(selection) {
    if (this.selection?.matches(selection)) return;
    this.finishTransform();
    this.controls.detach();
    this.selection?.detach();
    this.selection = selection;
    this.overlay.closePanel(false);
    this.overlay.message('');
    if (selection) this.controls.attach(selection.attach());
    this.refreshSelection();
  }

  refreshSelection() {
    this.outline.visible = !!this.selection && !this.selection.bounds(this.box).isEmpty();
    this.overlay.updateSelection(this.selection, this.controls.object);
  }

  updateTransform() {
    const object = this.controls.object;
    if (!this.edit || !object) return;
    if (this.controls.mode === 'scale') {
      if (this.edit.uniformScale) {
        const sizes = this.edit.scale.toArray().map(Math.abs);
        const min = MIN_SCALE / Math.min(...sizes);
        const max = MAX_SCALE / Math.max(...sizes);
        const requested = object.scale.x / this.edit.scale.x;
        const factor = Number.isFinite(requested) ? Math.min(max, Math.max(min, requested)) : 1;
        object.scale.copy(this.edit.scale).multiplyScalar(factor);
      } else {
        for (const axis of ['x', 'y', 'z']) {
          if (!Number.isFinite(object.scale[axis])) object.scale[axis] = this.edit.scale[axis];
          const sign = Math.sign(this.edit.scale[axis]) || 1;
          object.scale[axis] = sign * Math.min(MAX_SCALE, Math.max(MIN_SCALE, sign * object.scale[axis]));
        }
      }
    }
    if (![...object.position, ...object.quaternion].every(Number.isFinite)) {
      object.position.copy(this.edit.position);
      object.quaternion.copy(this.edit.rotation);
    }
    object.updateMatrix();
    object.updateWorldMatrix(true, true);
    const delta = object.matrixWorld.clone().multiply(this.edit.world.clone().invert());
    this.selection.applyParts(this.edit, delta);
    this.refreshSelection();
  }

  finishTransform() {
    if (!this.edit) return;
    const edit = this.edit;
    const object = this.controls.object;
    this.edit = null;
    const binding = this.selection.binding;
    const delta = object.matrixWorld.clone().multiply(edit.world.clone().invert());
    if (delta.elements.every((value, i) => Math.abs(value - IDENTITY.elements[i]) < 1e-8)) return;
    try {
      commitCollision(this.game.physics, binding, delta);
      binding?.afterTransform?.(delta, edit);
      this.game.mapRendering?.renderer?.invalidate?.();
      if (binding?.notice) this.overlay.message(binding.notice);
    } catch (error) {
      object.position.copy(edit.position);
      object.quaternion.copy(edit.rotation);
      object.scale.copy(edit.scale);
      object.updateMatrix();
      object.updateWorldMatrix(true, true);
      this.selection.applyParts(edit, new Matrix4());
      this.refreshSelection();
      this.overlay.message(`Transform not applied: ${error.message}`);
    }
  }

  setTool(mode) {
    if (this.controls.dragging) return;
    this.controls.setMode(mode);
    this.overlay.setTool(mode);
  }

  previewTime(minute) {
    if (!this.active || !Number.isInteger(minute) || minute < 0 || minute >= 1440) return;
    const { world } = this.game;
    // Keep the campaign clock and simulation paused while the renderer previews another hour.
    this.timePreviewFocus ??= world.sky.sun.target.position.clone();
    world.updateLighting({ hour: minute / 60 }, this.timePreviewFocus);
    this.overlay.setTimeOfDay(minute);
  }

  restoreTimePreview() {
    if (!this.timePreviewFocus) return;
    const { world } = this.game;
    world.updateLighting(world.time, this.timePreviewFocus);
    this.timePreviewFocus = null;
  }

  handleKey(event) {
    if (event.code === 'Tab') {
      this.overlay.cycleFocus(event.shiftKey);
      return true;
    }
    if (event.code === 'Escape') {
      if (this.importRequest || this.importer.preview) {
        this.cancelImport();
        this.overlay.message('Import cancelled.');
      } else if (!this.overlay.panel.hidden) this.overlay.closePanel();
      else if (!this.overlay.menu.hidden) this.overlay.closeMenu();
      else this.select(null);
      return true;
    }
    if (event.target !== this.overlay.viewport || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.code === 'KeyB') this.cycleReview();
    else if (event.code === codeFor('resetVehicle')) this.resetVehicle();
    else if (TOOLS[event.code]) this.setTool(TOOLS[event.code]);
    else if (event.code === 'KeyF' && this.selection) {
      const center = this.box.getCenter(new Vector3());
      if (!this.outline.visible) this.controls.object.getWorldPosition(center);
      const radius = Math.max(0.4, this.box.getSize(new Vector3()).length() / 2);
      const distance = radius * 1.25 / Math.tan(this.camera.fov * Math.PI / 360);
      const direction = this.camera.getWorldDirection(new Vector3());
      this.orbit.target.copy(center);
      this.camera.position.copy(center).addScaledVector(direction, -Math.min(distance, 870));
      this.orbit.update();
    } else return false;
    return true;
  }

  /** Put the truck back at its spawn. Design Mode is the only place this key resets the vehicle. */
  resetVehicle() {
    const { truck, state } = this.game;
    if (!truck?.physics?.reset) return;
    truck.physics.reset();
    truck.sync?.(1);
    if (state) state.districtId = 'fort-sable';
    this.game.mapRendering?.renderer?.invalidate?.();
  }

  /** Cycle the design camera through the saved view, the top overview, and the angled overview. */
  cycleReview() {
    if (!this.active || !this.orbit) return;
    if (this.review === 'follow') {
      this.reviewPose = {
        position: this.camera.position.clone(),
        quaternion: this.camera.quaternion.clone(),
        up: this.camera.up.clone(),
        target: this.orbit.target.clone(),
      };
    }
    const index = Math.max(0, REVIEW_ORDER.indexOf(this.review));
    this.review = REVIEW_ORDER[(index + 1) % REVIEW_ORDER.length];
    if (this.review === 'follow' && this.reviewPose) {
      this.camera.position.copy(this.reviewPose.position);
      this.camera.quaternion.copy(this.reviewPose.quaternion);
      this.camera.up.copy(this.reviewPose.up);
      this.orbit.target.copy(this.reviewPose.target);
    } else {
      const pose = REVIEW_POSES[this.review];
      this.camera.up.set(...pose.up);
      this.camera.position.set(...pose.position);
      this.orbit.target.set(...pose.look);
      this.camera.lookAt(this.orbit.target);
    }
    this.camera.updateMatrixWorld(true);
    this.orbit.update();
  }

  syncViewport() {
    const rect = this.game.renderer.renderer.domElement.getBoundingClientRect();
    this.overlay.resize(rect);
    const aspect = rect.width / Math.max(1, rect.height);
    if (aspect > 0 && this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }

  render(dt) {
    if (!this.active) return false;
    this.syncViewport();
    if (!this.controls.dragging && this.input.cameraMovement.update(dt, this.camera, this.orbit.target)) {
      this.orbit.update();
      this.placementDirty = true;
    }
    if (this.importer.preview && this.placementPointer && this.placementDirty) {
      const now = performance.now();
      if (now >= (this.nextPlacementProbe ?? 0)) {
        this.nextPlacementProbe = now + 50;
        this.placementDirty = false;
        this.importer.showAt(this.placementPoint(this.placementPointer));
      }
    }
    const { world } = this.game;
    world?.streamView?.(world.terrain.focus, this.camera);
    this.game.renderer.render(this.game.scene, this.camera);
    return true;
  }

  exit() {
    if (!this.active) return;
    this.game.world?.setEditing?.(false);
    if (window.__sableReview === this) delete window.__sableReview;
    this.input.cameraMovement.clear();
    this.cancelImport();
    this.cancelPointer();
    this.select(null);
    this.pointerEvents.abort();
    this.controls.disconnect();
    this.orbit.dispose();
    this.orbit = null;
    this.helper.removeFromParent();
    this.outline.removeFromParent();
    this.restoreTimePreview();
    this.overlay.hide();
    clearGameplayInput(this.game);
    this.review = 'follow';
    this.reviewPose = null;
    this.active = false;
  }

  dispose() {
    this.exit();
    this.importer.dispose();
    if (this.controls.domElement) this.controls.dispose();
    else this.helper.dispose();
    this.outline.geometry.dispose();
    this.outline.material.dispose();
    this.overlay.dispose();
    this.input.dispose();
  }
}
