import { Camera } from './Camera.js';
import { mapQualityFor } from '../systems/map/render/MapConfiguration.js';

/* The viewport, the display mode and the video quality. */

export function resize(game) {
  const width = Math.max(1, game.container.clientWidth || window.innerWidth);
  const height = Math.max(1, game.container.clientHeight || window.innerHeight);
  // Cabin: max 1440 tall, same aspect as the window, centred with black borders.
  const view = game.cameraRig.displayMode === 'cockpit'
    ? Camera.fitCabinViewport(width, height)
    : {
      width,
      height,
      offsetX: 0,
      offsetY: 0,
      containerWidth: width,
      containerHeight: height,
    };
  game.cameraRig.resize(view.width, view.height);
  game.renderer.setView(view);
}

export function setDisplayMode(game, mode) {
  let next = mode === 'cockpit' ? 'cockpit' : 'exterior';
  // Interior only while driving — on foot forces exterior.
  if (next === 'cockpit' && (game.player.active || game.leaveSeq)) {
    next = 'exterior';
  }
  game.cameraRig.setDisplayMode(next);
  game.truck.setCockpitPresentation(next === 'cockpit');
  game.truck.syncExteriorInterior(next === 'exterior' && game.player.active);
  if (next === 'cockpit') game.truck.cabinView?.activate(game.cameraRig);
  else game.truck.cabinView?.deactivate(game.cameraRig);
  game.renderer.setDisplayMode(next);
  game.hud.setDisplayMode(next);
  game.resize();
  game.snapCamera = true;
}

export function toggleDisplayMode(game) {
  if (game.player.active || game.leaveSeq) {
    if (game.cameraRig.displayMode === 'cockpit') game.setDisplayMode('exterior');
    return;
  }
  const next = game.cameraRig.displayMode === 'cockpit' ? 'exterior' : 'cockpit';
  game.setDisplayMode(next);
}

/**
 * Set the detail tier from the effective render scale: map capture size and rate,
 * and the distance at which small model parts are hidden.
 * @param {number} scale  Effective render scale, 0-1.
 */
export function applyDetailTier(game, scale) {
  game.renderScaleNow = scale;
  const tier = mapQualityFor(scale);
  game.mapRendering?.setQuality(tier);
  game.world?.setDetailTier(tier);
}

/**
 * Apply render scale, shadow quality, and the frame rate limit.
 * Antialiasing is fixed when the renderer is created, so it is not applied here.
 * @param {import('../systems/VideoSettings.js').VideoSettingsData} settings
 */
export function applyVideoQuality(game, settings) {
  // Render Scale is the ceiling. Auto Quality may lower it while playing.
  const scale = game.autoQuality.configure({
    enabled: settings.autoQuality,
    ceiling: settings.renderScale / 100,
    frameLimit: settings.frameLimit,
  });
  game.renderer?.setRenderScale(scale);
  game.applyDetailTier(scale);
  game.perfStats?.setRenderScale(scale, game.autoQuality.enabled);
  game.renderer?.setShadowsEnabled(settings.shadows !== 'off');
  game.world?.sky?.setShadowQuality(settings.shadows);
  game.frameInterval = settings.frameLimit > 0 ? 1000 / settings.frameLimit : 0;
  game.nextFrameAt = 0;
}
