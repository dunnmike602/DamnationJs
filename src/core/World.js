import * as THREE from 'three';
import { Terrain } from '../environment/Terrain.js';
import { Weather } from '../environment/Weather.js';
import { SkyLighting } from '../environment/SkyLighting.js';
import { districtAt, districtById, locationAt } from '../world/districts.js';
import { buildFortSableBlockout, loadFortSableModels } from '../world/fortSableBlockout.js';
import { loadFortSableRoads } from '../world/fortSableRoad.js';
import { loadParadeSand } from '../world/paradeSand.js';
import { fortSableScrub, loadFortSableRocks, loadFortSableScrub } from '../world/fortSableLandscape.js';
import {
  bindNavGridDebug,
  disposeNavGridDebug,
  setNavGridPathProvider,
  updateNavGridDebug,
} from '../ai/navGridDebug.js';
import {
  DRONE_ALTITUDE,
  fortSableDroneContacts,
  loadFortSableDrones,
  updateFortSableDrones,
} from '../world/fortSableDrones.js';
import { terrainBounds } from '../world/fortSable.js';
import { bindRegionBorders } from '../world/regionBorders.js';
import { WorldTime } from '../world/WorldTime.js';
import { syncDummyTargets } from '../world/dummyTargets.js';
import { tickRangeScore } from '../world/fortSableRange.js';
import { ensureMovable, freezeMovables, syncMovables } from '../world/movable.js';
import { impactEffectManager } from '../ballistics/ImpactEffectManager.js';
import { PartCuller } from '../world/partCulling.js';
import { InstanceCuller } from '../world/instanceCulling.js';
import { FortStandIn } from '../world/fortStandIn.js';
import { DroneSoundManager } from '../audio/DroneSoundManager.js';

/** Flight library stays loaded. The patrol itself is switched off until it is needed again. */
const DRONE_FLIGHT = false;

export class World {
  constructor(physics, scene, state) {
    this.physics = physics;
    this.scene = scene;
    this.state = state;
    this.time = new WorldTime({
      calendarDay: Math.max(0, Math.floor(state.calendarDay) || 0),
    });
    this.time.seconds = state.timeSeconds;
    this.scrubPlacement = fortSableScrub;
    this.partCuller = new PartCuller();
    this.instanceCuller = new InstanceCuller();
    /** Roads, sand, rocks and scrub of the Fort Sable square. They need its full ground. */
    this.landProps = [];
    this.terrain = new Terrain(physics, terrainBounds());
    this.terrain.holdOpenDesert = true;
    this.sky = new SkyLighting();
    this.weather = new Weather();
    this.content = new THREE.Group();
    this.content.name = 'district-content';
    this.blockout = buildFortSableBlockout(physics);
    this.content.add(this.blockout);
    this.terrain.onSolidChange = () => this.freezeLooseObjects();
    this.standIn = new FortStandIn(this.content);
    this.effects = impactEffectManager;
    this.effects.mount(scene);
    this.drones = null;
    this.droneSounds = null;
    scene.add(this.terrain.root, this.content);
    bindRegionBorders(scene);
    this.terrain.streamAt(state.position?.x ?? 0, state.position?.z ?? 0);
    this.sky.apply(scene);
    this.sky.update(this.time, state.position);
    this.weather.apply(scene);
    this.districtName = districtById(state.districtId)?.name ?? '';
  }

  async loadProps(report = async () => {}) {
    await report('Loading Fort Sable terrain and roads…');
    const modelsReady = loadFortSableModels(this.blockout, report);
    const rocksReady = loadFortSableRocks(this.physics, this.instanceCuller);
    const scrubReady = loadFortSableScrub(this.instanceCuller);
    modelsReady.catch(() => {});
    rocksReady.catch(() => {});
    scrubReady.catch(() => {});
    const [, roads, paradeSand] = await Promise.all([
      this.terrain.loadMaterials(),
      loadFortSableRoads(),
      loadParadeSand(),
    ]);
    this.content.add(roads);
    this.content.add(paradeSand);
    await modelsReady;
    this.registerPartCulling();
    const rocks = await rocksReady;
    const scrub = await scrubReady;
    this.content.add(rocks, scrub);
    this.landProps = [roads, paradeSand, rocks, scrub];
    await report('Loading patrol drones…');
    try {
      this.drones = await loadFortSableDrones();
      this.content.add(this.drones);
      const droneRoot = this.drones.getObjectByName('drone1')
        ?? this.drones.userData?.drones?.[0]?.root;
      if (droneRoot) {
        try {
          this.droneSounds = new DroneSoundManager({ drone: droneRoot });
          await this.droneSounds.load();
        } catch (error) {
          console.warn('Drone audio could not start.', error);
          this.droneSounds?.dispose();
          this.droneSounds = null;
        }
      }
      const navGrid = this.drones.userData?.navGrid;
      if (navGrid) {
        const groundY = this.terrain.heightAt(0, 0);
        bindNavGridDebug(this.content, navGrid, {
          altitude: groundY + DRONE_ALTITUDE,
        });
        setNavGridPathProvider(() => this.flyerNavDebugPaths());
      }
    } catch (error) {
      console.warn('The Fort Sable patrol drones could not be loaded.', error);
      this.droneSounds?.dispose();
      this.droneSounds = null;
      this.drones = null;
      disposeNavGridDebug();
      setNavGridPathProvider(null);
    }
    ensureMovable(this.scene);
    this.freezeLooseObjects();
  }

  /** Movable objects wait while the ground under them is away. */
  freezeLooseObjects() {
    freezeMovables(this.physics.world, (x, z) => this.terrain.solidAt(x, z));
  }

  /**
   * Start to build the distant version of the fort. Call this when the menu is up.
   */
  async prepareStandIn() {
    try {
      const { MeshoptSimplifier } = await import('three/examples/jsm/libs/meshopt_simplifier.module.js');
      await MeshoptSimplifier.ready;
      this.standIn.start(this.blockout, MeshoptSimplifier);
    } catch (error) {
      console.warn('The distant version of the fort could not be made. Its models are drawn at every distance.', error);
    }
  }

  /** Design Mode needs every object in its first form, at every distance. */
  setEditing(on) {
    this.instanceCuller.setSuspended(on);
    this.standIn.setSuspended(on);
  }

  /**
   * Ground, small props and the fort around a camera. Design Mode calls this with its own camera.
   * @param {{ x: number, z: number }} focus
   * @param {import('three').PerspectiveCamera | null} camera
   * @param {{ x: number, z: number } | null} [parked]
   */
  streamView(focus, camera, parked = undefined) {
    const view = camera?.position ?? null;
    this.terrain.streamAt(focus.x, focus.z, { view, parked });
    // The ground is more urgent than the distant fort.
    if (this.terrain.work()) this.standIn.work();
    const detail = this.terrain.hasDetail('fort-sable');
    for (const prop of this.landProps) prop.visible = detail;
    if (view && detail) this.instanceCuller.update(view);
    if (camera) this.standIn.update(camera, [this.drones]);
  }

  /** Active flyer A* polylines for the nav-grid debug overlay. */
  flyerNavDebugPaths() {
    const drones = this.drones?.userData?.drones;
    if (!drones?.length) return [];
    const ground = (x, z) => this.terrain?.heightAt?.(x, z) ?? 0;
    return drones.map((drone) => {
      const waypoints = drone.nav?.waypoints;
      if (!waypoints?.length) return [];
      const y = drone.root?.position?.y ?? ground(0, 0) + DRONE_ALTITUDE;
      const path = waypoints.map((point) => ({
        x: point.x,
        y,
        z: point.z,
      }));
      const pos = drone.root?.position;
      if (pos) path.unshift({ x: pos.x, y: pos.y, z: pos.z });
      return path;
    }).filter((path) => path.length > 1);
  }

  /**
   * Hide small parts of the Fort Sable models when they are too far to see.
   * Switches stay out because the player presses them. Movable parts stay out because they move.
   */
  registerPartCulling() {
    this.partCuller.add(this.blockout, (mesh) => {
      if (mesh.userData.movable === true) return false;
      let top = mesh;
      while (top.parent && top.parent !== this.blockout) top = top.parent;
      return top.name !== 'range-switch' && !top.userData.hangarSwitch && !top.userData.debris;
    });
  }

  /** @param {'normal' | 'low'} tier */
  setDetailTier(tier) {
    this.partCuller.setTier(tier);
  }

  updateLighting(time, focus, dt = 0) {
    this.sky.update(time, focus, dt);
    this.weather.setDaylight(this.sky.daylight);
  }

  /**
   * @param {number} dt
   * @param {{ x: number, y?: number, z: number }} focus
   * @param {import('three').Camera | null | undefined} camera
   * @param {object | null} [truck]
   * @param {boolean} [playerActive]
   * @param {{ simulate?: boolean }} [options] `simulate: false` freezes patrol drones (main menu).
   */
  update(dt, focus, camera, truck = null, playerActive = false, options = {}) {
    this.streamView(focus, camera ?? null, truck?.object?.position);
    if (camera) this.partCuller.update(camera.position);
    this.updateLighting(this.time, focus, dt);
    this.weather.update(dt, focus, camera);
    // Focus is the player: on-foot body, or the truck while driving.
    const district = districtAt(focus.x, focus.z);
    if (district) {
      this.state.setDistrictFromPlayerAt(focus.x, focus.z);
      // HUD title only while inside a named region (see districts.js presentation rules).
      this.districtName = district.name;
    } else {
      // Unnamed land (outside every named area): clear the HUD title.
      // districtId stays as the last named district that contained the player.
      this.districtName = '';
    }
    const location = locationAt(focus.x, focus.z);
    if (location) this.state.discoverLocation(location.id);
    syncMovables(this.blockout);
    syncDummyTargets(dt);
    tickRangeScore(dt);
    // Patrol flight is parked for now. The loaded drone stays at its current pose.
    if (DRONE_FLIGHT && this.drones && options.simulate !== false) {
      updateFortSableDrones(this.drones, dt, {
        truck,
        focus,
        playerActive,
        physics: this.physics,
        obstacles: [this.blockout, ...(this.terrain?.loadedMeshes?.() ?? [])].filter(Boolean),
      });
    }
    this.syncDroneSounds(dt, camera, options.simulate !== false);
    updateNavGridDebug();
    this.effects?.update(dt);
  }

  /** Keep drone1 audio on the active camera and follow its propeller state. */
  syncDroneSounds(dt, camera, audible) {
    if (!this.droneSounds) return;
    this.droneSounds.attachCamera(camera);
    const drone = this.drones?.userData?.drones?.[0];
    this.droneSounds.syncProps(!!drone?.started, dt, audible);
  }

  refresh(position) {
    this.terrain.streamAt(position.x, position.z, { view: position });
    this.freezeLooseObjects();
    this.partCuller.update(position);
  }

  /** Hostile contacts for the HUD minimap (drones and later enemies). */
  enemyMapContacts() {
    return this.drones ? fortSableDroneContacts(this.drones) : [];
  }
}
