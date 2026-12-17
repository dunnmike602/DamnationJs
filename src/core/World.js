import * as THREE from 'three';
import { Terrain } from '../environment/Terrain.js';
import { Weather } from '../environment/Weather.js';
import { SkyLighting } from '../environment/SkyLighting.js';
import { districtAt, districtById, locationAt } from '../world/districts.js';
import { ChunkStream } from '../world/chunks.js';
import {
  buildDesertChunk,
  buildRoadClutter,
  loadDesertKit,
  placeParadeCactuses,
} from '../world/desertProps.js';
import { buildFortSableBlockout, loadFortSableModels } from '../world/fortSableBlockout.js';
import { buildFortSableRoad } from '../world/fortSableRoad.js';
import { TRUCK_SPAWN, terrainBounds } from '../world/fortSable.js';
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
    this.kit = null;
    this.partCuller = new PartCuller();
    this.terrain = new Terrain(physics, terrainBounds());
    this.sky = new SkyLighting();
    this.weather = new Weather();
    this.content = new THREE.Group();
    this.content.name = 'district-content';
    this.chunks = new ChunkStream(
      physics,
      this.content,
      (key) => buildDesertChunk(key, this.kit, physics),
      terrainBounds(),
    );
    this.road = buildFortSableRoad();
    this.content.add(this.road);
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
    await loadFortSableModels(this.blockout, report);
    this.registerPartCulling();
    this.kit = await loadDesertKit(report);
    await report('Scattering desert clutter…');
    this.content.add(buildRoadClutter(this.kit, this.road.userData.breaks));
    const paradeCactuses = placeParadeCactuses(this.content, this.kit, this.physics);
    if (paradeCactuses) this.paradeCactuses = paradeCactuses;
    this.chunks.focus = { x: TRUCK_SPAWN.x, y: 0, z: TRUCK_SPAWN.z };
    this.chunks.reload();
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
    this.chunks.update(focus);
    syncMovables(this.blockout);
    if (this.paradeCactuses) syncMovables(this.paradeCactuses);
    for (const built of this.chunks.loaded.values()) syncMovables(built.group);
    syncDummyTargets(dt);
    tickRangeScore(dt);
    this.effects?.update(dt);
  }

  refresh(position) {
    this.chunks.focus = { x: position.x, y: position.y, z: position.z };
    this.chunks.reload();
  }
}
