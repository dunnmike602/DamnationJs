import { warmLightPrograms, whenIdle } from './lightWarmup.js';

/* Shader warm-up that runs in the background. */

/**
 * Compile the shaders for every combination of truck lights and for the map pass.
 * Call this once after the menu is visible. It runs in the background, one step for
 * each idle period, so the first use of a light does not stall a frame.
 */
export async function warmLighting(game) {
  if (game.lightingWarm) return;
  game.lightingWarm = true;
  const gl = game.renderer.renderer;
  const camera = game.cameraRig.camera;
  const truck = game.truck;
  try {
    await warmLightPrograms({
      groups: [
        [...(truck.spots || []), ...(truck.tailLights?.map(({ point }) => point) ?? [])],
        truck.brakeLights?.map(({ point }) => point) ?? [],
        truck.searchlight?.emitters.map(({ spot }) => spot) ?? [],
        truck.cabinLight ? [truck.cabinLight] : [],
      ],
      compile: () => gl.compileAsync(game.scene, camera),
      idle: whenIdle,
    });
    await game.mapRendering?.renderer?.compileAsync?.(game.scene);
  } catch (error) {
    console.warn('Lighting shader warm-up failed; the first use compiles them.', error);
  }
}
