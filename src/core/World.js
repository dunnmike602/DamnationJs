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
import { SPAWN, terrainBounds } from '../world/fortSable.js';
import { WorldTime } from '../world/WorldTime.js';
import { syncDummyTargets } from '../world/dummyTargets.js';
import { tickRangeScore } from '../world/fortSableRange.js';
import { ensureMovable, syncMovables } from '../world/movable.js';
import { impactEffectManager } from '../ballistics/ImpactEffectManager.js';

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
    this.kit = await loadDesertKit(report);
    await report('Scattering desert clutter…');
    this.content.add(buildRoadClutter(this.kit, this.road.userData.breaks));
    const paradeCactuses = placeParadeCactuses(this.content, this.kit, this.physics);
    if (paradeCactuses) this.paradeCactuses = paradeCactuses;
    this.chunks.focus = { x: SPAWN.x, y: 0, z: SPAWN.z };
    this.chunks.reload();
    ensureMovable(this.scene);
  }

  update(dt, focus, camera) {
    this.sky.update(this.time, focus, camera);
    this.weather.setDaylight(this.sky.daylight);
    this.weather.update(dt, focus, camera);
    const district = districtAt(focus.x, focus.z);
    if (district) {
      if (district.id !== this.state.districtId) {
        this.state.districtId = district.id;
        this.state.discoverDistrict(district.id);
      }
      // HUD title only while inside a named region (see districts.js presentation rules).
      this.districtName = district.name;
    } else {
      // Unnamed land (skirt / outside REGION): clear the HUD title.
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
