import { HELLHOUND_START_FUEL_L, ODOMETER_START_MILES } from '../systems/Fuel.js';
import { getUnitSystem, METRES_PER_MILE } from '../systems/UnitSystem.js';
import { applyGameSettings } from '../systems/GameSettings.js';
import { loadedPowerState } from '../vehicle/loadedPowerState.js';
import { LEGACY_HELLHOUND_EQUIPMENT } from '../vehicle/VehicleEquipment.js';
import { DoorState, setDoorState, setDoorStates } from '../world/doors.js';
import { restoreMovables, snapshotMovables } from '../world/movable.js';
import { restoreDummyTargets, snapshotDummyTargets } from '../world/dummyTargets.js';
import { restoreRangeScore, snapshotRangeScore } from '../world/fortSableRange.js';
import { restoreHangarDoors, snapshotHangarDoors } from '../world/hangarDoors.js';
import { holdGameAudio, releaseGameAudio } from '../audio/AudioMixer.js';

/** @param {unknown} error */
function describe(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Save and load of the game: it records the live game in the world state, writes the
 * save, and puts a loaded state back into the live game.
 *
 * @typedef {object} GameSaveDeps
 * @property {import('../world/WorldState.js').WorldState} state
 * @property {any} truck
 * @property {any} player
 * @property {any} cameraRig
 * @property {any} hud
 * @property {any} inventory
 * @property {any} world
 * @property {any} input
 * @property {any} physics
 * @property {(mode: string) => void} setDisplayMode  Switch the camera display mode.
 * @property {() => void} hidePrompts  Hide the enter, reset, start and fast travel prompts.
 * @property {() => void} clearLeaveSequence  End the sequence of leaving the truck.
 * @property {() => void} snapCamera  Ask for a camera snap on the next frame.
 * @property {() => ({ x: number, z: number, yaw: number } | null)} getFootPose
 * @property {(pose: { x: number, z: number, yaw: number } | null) => void} setFootPose
 * @property {() => void} refreshMapHideList
 */
export class GameSave {
  /**
   * @param {GameSaveDeps} deps
   */
  constructor(deps) {
    this.deps = deps;
  }

  captureGameSettings() {
    const { state, hud } = this.deps;
    state.setGameSettings({
      unitSystem: getUnitSystem(),
      dashSize: hud.dashSize,
    });
  }

  /** Record the controlled actor, the on-foot pose and the camera in the world state. */
  captureActor() {
    const { state, player, cameraRig: rig } = this.deps;
    const onFoot = player.active && !!player.body;
    /** @type {{ x: number, y: number | null, z: number, yaw: number, pitch: number } | null} */
    let pose = null;
    const lastFootPose = this.deps.getFootPose();
    if (onFoot) {
      const at = player.body.translation();
      pose = {
        x: at.x,
        y: at.y,
        z: at.z,
        yaw: player.yaw,
        pitch: player.pitch,
      };
    } else if (lastFootPose) {
      pose = {
        x: lastFootPose.x,
        y: null,
        z: lastFootPose.z,
        yaw: lastFootPose.yaw,
        pitch: 0,
      };
    }
    state.captureActor({
      mode: onFoot ? 'foot' : 'vehicle',
      pose,
      camera: {
        displayMode: rig.displayMode,
        review: rig.review,
        chaseYaw: rig.chaseYaw,
        pitch: rig.pitch,
        distance: rig.distance,
        fov: rig.camera.fov,
      },
    });
  }

  /**
   * Apply the actor, pose and camera of the loaded state.
   * The truck pose and the world chunks must be ready before this call.
   */
  restoreActor() {
    const { state, truck, player, cameraRig: rig, hud, input, world } = this.deps;
    const camera = state.camera;
    const pose = state.playerPose;

    this.deps.clearLeaveSequence();
    this.deps.setFootPose(null);
    this.deps.hidePrompts();

    if (state.playerMode === 'foot') {
      // Only the driver's door stays open until the next boarding.
      if (truck.model) {
        setDoorStates(truck.model, DoorState.LockedClosed);
        if (truck.isAcquired) setDoorState(truck.model, 'DOOR_L', DoorState.Open);
      }
      if (pose) {
        const ground = world.terrain?.heightAt(pose.x, pose.z);
        const feet = pose.y - player.halfHeight - player.radius;
        // A save from an earlier terrain can put the capsule below this surface.
        const buried = pose.y !== null && feet < ground - 0.1;
        player.spawnAt({
          x: pose.x,
          y: buried ? undefined : pose.y ?? undefined,
          z: pose.z,
          yaw: pose.yaw,
        });
        player.pitch = pose.pitch;
      } else {
        player.spawn(truck);
      }
      hud.setCockpitAvailable(false);
      this.deps.setDisplayMode('exterior');
      rig.onFoot = true;
      input.setProfile('onFoot');
    } else {
      player.standDown();
      if (truck.model) setDoorStates(truck.model, DoorState.LockedClosed, false);
      if (pose) this.deps.setFootPose({ x: pose.x, z: pose.z, yaw: pose.yaw });
      rig.onFoot = false;
      hud.setCockpitAvailable(true);
      this.deps.setDisplayMode(camera?.displayMode ?? 'exterior');
      input.setProfile('vehicle');
    }

    if (camera) {
      if (rig.displayMode !== 'cockpit') {
        // Overview cameras are a Design Mode tool. Gameplay always resumes on follow.
        rig.review = 'follow';
        rig.chaseYaw = camera.chaseYaw;
        rig.pitch = camera.pitch;
        rig.distance = camera.distance;
      }
      if (state.playerMode === 'foot' && camera.fov !== null) {
        rig.camera.fov = camera.fov;
        rig.camera.updateProjectionMatrix();
      }
    }
    rig.placed = false;
    this.deps.snapCamera();
  }

  /** Record the moving parts of the world: doors, targets, moved objects, ammo, truck motion. */
  captureDynamics() {
    const { state, physics, truck, player, world } = this.deps;
    state.captureDynamics({
      hangarDoors: snapshotHangarDoors(world.blockout),
      dummies: snapshotDummyTargets(),
      range: snapshotRangeScore(),
      movables: snapshotMovables(physics.world),
      loadouts: {
        truck: truck.combatant.snapshot(),
        player: player.combatant.snapshot(),
      },
      truck: truck.snapshotDynamics(),
      player: { running: player.running },
    });
  }

  /**
   * Put the moved world objects back. Call before the world chunks refresh,
   * so that chunks which load next get the saved state.
   */
  restoreMovableObjects() {
    const dynamics = this.deps.state.dynamics;
    if (!dynamics?.movables) return;
    restoreMovables(this.deps.physics.world, dynamics.movables);
  }

  /** Put doors, targets, score, ammo and truck motion back. Call after the truck pose is set. */
  restoreDynamics() {
    const { state, truck, player, world } = this.deps;
    const dynamics = state.dynamics;
    restoreHangarDoors(world.blockout, dynamics?.hangarDoors);
    if (!dynamics) return;
    restoreDummyTargets(dynamics.dummies);
    restoreRangeScore(dynamics.range);
    truck.combatant.restore(dynamics.loadouts?.truck ?? null);
    player.combatant.restore(dynamics.loadouts?.player ?? null);
    truck.restoreDynamics(dynamics.truck);
  }

  /** Record the whole live game in the world state. */
  captureAll() {
    const { state, truck, inventory, world, player } = this.deps;
    state.capture(truck, inventory);
    this.captureActor();
    this.captureDynamics();
    // districtId follows the player, not the parked truck alone.
    const onFoot = player.active && player.body;
    const at = onFoot ? player.body.translation() : truck.object.position;
    state.setDistrictFromPlayerAt(at.x, at.z);
    state.timeSeconds = world.time.seconds;
    state.calendarDay = world.time.calendarDay;
    this.captureGameSettings();
  }

  saveProgress() {
    const { hud, state, world } = this.deps;
    const held = holdGameAudio(world?.droneSounds);
    try {
      this.captureAll();
      const saved = state.quickSave();
      if (!saved) hud.flash('Quicksave failed');
      else hud.flash('Quicksaving', null, 450);
      return saved;
    } finally {
      releaseGameAudio(held);
    }
  }

  /**
   * Save the live game after a failure. The save is a new quick save slot, so no
   * earlier save is replaced. It does not show a message, because the display can be the failure.
   * The game can be in a broken state: every step can fail without a new error.
   * @returns {{ data: object | null, stored: boolean, problem: string | null }}
   */
  saveForFailure() {
    const { state } = this.deps;
    /** @type {string | null} */
    let problem = null;
    try {
      this.captureAll();
    } catch (error) {
      // The state keeps the values of the last good capture.
      problem = `Part of the game could not be recorded: ${describe(error)}`;
    }
    /** @type {object | null} */
    let data = null;
    try {
      data = state.toJSON();
    } catch (error) {
      return { data: null, stored: false, problem: `The save could not be built: ${describe(error)}` };
    }
    let stored = false;
    try {
      stored = !!state.saveSystem.quickSave(data);
      if (!stored) problem = problem ?? 'The browser did not store the quick save.';
    } catch (error) {
      problem = problem ?? `The quick save could not be stored: ${describe(error)}`;
    }
    return { data, stored, problem };
  }

  /**
   * @param {string} name
   */
  saveNamedProgress(name) {
    const { hud, state } = this.deps;
    hud.flash('Saving…');
    this.captureAll();
    const saved = state.namedSave(name);
    if (!saved) hud.flash('Save failed');
    else hud.flash('Saved');
    return saved;
  }

  /**
   * @param {string} [slotId] When omitted, loads the newest valid slot (Continue).
   */
  loadProgress(slotId) {
    const { state } = this.deps;
    const ok = slotId
      ? state.loadSlot(slotId)
      : state.load();
    if (!ok) return false;
    return this.applyLoadedState();
  }

  /**
   * Load world data that does not come from a save slot, for example an uploaded save file.
   * No slot is written.
   * @param {object} data
   */
  loadSaveData(data) {
    if (!this.deps.state.applyJSON(data)) return false;
    return this.applyLoadedState();
  }

  /** Put the loaded world state into the live game. */
  applyLoadedState() {
    const { state, truck, player, hud, inventory, world } = this.deps;
    world.time.paused = false;
    world.time.seconds = state.timeSeconds;
    world.time.calendarDay = Math.max(0, Math.floor(state.calendarDay) || 0);
    const { x, y, z } = state.position;
    if (world.terrain) {
      world.terrain.holdOpenDesert = false;
      world.terrain.streamAt(x, z);
      world.physics?.step?.();
    }
    const ground = world.terrain?.heightAt(x, z);
    const position = y < ground
      ? { x, y: Math.max(ground + 0.15, truck.physics.chassisYOnTerrain(x, z)) + 0.2, z }
      : state.position;
    truck.physics.place(position, state.rotation);
    truck.isAcquired = !!state.truckAcquired;
    this.deps.refreshMapHideList();
    // Restore the fuel first: the engine and the gear depend on the fuel of the save,
    // not on the fuel of the game that is running now.
    if (typeof state.fuelLitres === 'number' && Number.isFinite(state.fuelLitres)) {
      truck.fuel.setAmount(state.fuelLitres);
    } else {
      truck.fuel.fill(HELLHOUND_START_FUEL_L);
    }
    const power = loadedPowerState(state, truck.fuel.isEmpty);
    truck.engineOn = power.engineOn;
    truck.setGear(power.gear);
    truck.setHeadlights(!!state.headlightsOn);
    truck.fuel.odometerMetres = Math.max(0, state.odometerMetres || 0);
    if (typeof state.odometerMiles === 'number' && Number.isFinite(state.odometerMiles)) {
      truck.odometerMiles = Math.max(0, state.odometerMiles);
    } else {
      truck.odometerMiles = ODOMETER_START_MILES
        + Math.max(0, state.odometerMetres || 0) / METRES_PER_MILE;
    }
    truck._wasLowFuel = truck.fuel.isLow;
    applyGameSettings(state.gameSettings);
    hud.setDashSize(state.gameSettings.dashSize);
    inventory?.applyJSON(state.inventory);
    if (truck.equipment) {
      if (state.vehicleEquipment && state.vehicleEquipment.vehicleId === truck.equipment.vehicleId) {
        truck.equipment.applySlots(state.vehicleEquipment.slots);
      } else if (!state.vehicleEquipment) {
        // Saves from before the Workshop kept the gun and the searchlight mounted.
        truck.equipment.applySlots(LEGACY_HELLHOUND_EQUIPMENT);
      } else {
        truck.equipment.clear();
      }
      truck.applyEquipmentVisibility?.();
    }
    hud.refreshUnits();
    // Load the terrain around the actor: the player can be far from the truck.
    const focus = state.playerMode === 'foot' && state.playerPose
      ? state.playerPose
      : state.position;
    this.restoreMovableObjects();
    world.refresh({ x: focus.x, y: focus.y ?? state.position.y, z: focus.z });
    this.restoreDynamics();
    truck.applyEquipmentVisibility?.();
    this.restoreActor();
    if (state.dynamics?.player && state.playerMode === 'foot') {
      player.running = state.dynamics.player.running;
    }
    this.deps.snapCamera();
    return true;
  }
}
