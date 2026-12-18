import * as THREE from 'three';
import { Terrain } from '../environment/Terrain.js';
import { Weather } from '../environment/Weather.js';
import { SkyLighting } from '../environment/SkyLighting.js';
import { districtAt, districtById, locationAt } from '../world/districts.js';
import { buildFortSableBlockout, loadFortSableModels } from '../world/fortSableBlockout.js';
import { loadFortSableRoads } from '../world/fortSableRoad.js';
import { fortSableScrub, loadFortSableRocks } from '../world/fortSableLandscape.js';
import { terrainBounds } from '../world/fortSable.js';
import { WorldTime } from '../world/WorldTime.js';
import { syncDummyTargets } from '../world/dummyTargets.js';
import { tickRangeScore } from '../world/fortSableRange.js';
import { ensureMovable, syncMovables } from '../world/movable.js';
import { impactEffectManager } from '../ballistics/ImpactEffectManager.js';
import { PartCuller } from '../world/partCulling.js';

/** Placements that keep every part visible. The player presses the buttons on the switches. */
const PART_CULL_EXCLUDED = new Set(['range-switch', 'hangar-switch', 'hangar-switch-b']);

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
    this.terrain = new Terrain(physics, terrainBounds());
    this.sky = new SkyLighting();
    this.weather = new Weather();
    this.content = new THREE.Group();
    this.content.name = 'district-content';
    this.blockout = buildFortSableBlockout(physics);
    this.content.add(this.blockout);
    this.effects = impactEffectManager;
    this.effects.mount(scene);
    scene.add(this.terrain.mesh, this.content);
    this.sky.apply(scene);
    this.weather.apply(scene);
    this.districtName = districtById(state.districtId)?.name ?? '';
  }

  async loadProps(report = async () => {}) {
    await report('Loading Fort Sable terrain and roads…');
    const [, roads] = await Promise.all([this.terrain.loadMaterials(), loadFortSableRoads()]);
    this.content.add(roads);
    await loadFortSableModels(this.blockout, report);
    this.registerPartCulling();
    await report('Loading desert rocks…');
    this.content.add(await loadFortSableRocks(this.physics));
    ensureMovable(this.scene);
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
      return !PART_CULL_EXCLUDED.has(top.name);
    });
  }

  /** @param {'normal' | 'low'} tier */
  setDetailTier(tier) {
    this.partCuller.setTier(tier);
  }

  update(dt, focus, camera) {
    if (camera) this.partCuller.update(camera.position);
    this.sky.update(this.time, focus, camera);
    this.weather.setDaylight(this.sky.daylight);
    this.weather.update(dt, focus, camera);
    // Focus is the player: on-foot body, or the truck while driving.
    const district = districtAt(focus.x, focus.z);
    if (district) {
      this.state.setDistrictFromPlayerAt(focus.x, focus.z);
      // HUD title only while inside a named region (see districts.js presentation rules).
      this.districtName = district.name;
    } else {
      // Unnamed land (skirt / outside REGION): clear the HUD title.
      // districtId stays as the last named district that contained the player.
      this.districtName = '';
    }
    const location = locationAt(focus.x, focus.z);
    if (location) this.state.discoverLocation(location.id);
    syncMovables(this.blockout);
    syncDummyTargets(dt);
    tickRangeScore(dt);
    this.effects?.update(dt);
  }

  refresh(position) {
    this.partCuller.update(position);
  }
}
