import { warmLightPrograms, whenIdle } from './lightWarmup.js';

/* Shader warm-up that runs in the background. */

function truckLightGroups(truck) {
  return {
    driving: [...(truck.spots || []), ...(truck.tailLights?.map(({ point }) => point) ?? [])],
    brakes: truck.brakeLights?.map(({ point }) => point) ?? [],
    search: truck.searchlight?.emitters.map(({ spot }) => spot) ?? [],
    cabin: truck.cabinLight ? [truck.cabinLight] : [],
  };
}

/**
 * Compile headlight and brake-light shaders while the loading screen is still visible.
 * These are the light changes that happen as soon as driving starts.
 */
export async function warmDrivingLights(game) {
  if (game.drivingLightsWarm) return;
  game.drivingLightsWarm = true;
  const gl = game.renderer.renderer;
  const camera = game.cameraRig.camera;
  const lights = truckLightGroups(game.truck);
  try {
    await warmLightPrograms({
      groups: [lights.driving, lights.brakes],
      compile: () => gl.compileAsync(game.scene, camera),
      idle: whenIdle,
      beforeEach: async () => {
        while (game.playing) await whenIdle();
      },
    });
  } catch (error) {
    console.warn('Driving light shader warm-up failed; the first use compiles them.', error);
  }
}

/**
 * Compile the remaining truck-light shaders in the background.
 * The work pauses while the game is being played, so a light-shader compile cannot
 * stall the first seconds of driving.
 */
export async function warmLighting(game) {
  if (game.lightingWarm) return;
  game.lightingWarm = true;
  const gl = game.renderer.renderer;
  const camera = game.cameraRig.camera;
  const lights = truckLightGroups(game.truck);
  const groups = [lights.driving, lights.brakes];
  const drivingGroupCount = groups.filter((group) => group.length > 0).length;
  if (lights.search.length) groups.push(lights.search);
  if (lights.cabin.length) groups.push(lights.cabin);
  try {
    await warmLightPrograms({
      groups,
      compile: () => gl.compileAsync(game.scene, camera),
      idle: whenIdle,
      skip: (flags) => flags.slice(drivingGroupCount).every((on) => !on),
      beforeEach: async () => {
        while (game.playing) await whenIdle();
      },
    });
    await game.mapRendering?.renderer?.compileAsync?.(game.scene);
  } catch (error) {
    console.warn('Lighting shader warm-up failed; the first use compiles them.', error);
  }
}
