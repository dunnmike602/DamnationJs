/* The world cursor of each frame: the mouse hover and the pad aim. */

/** Truck controller cursor speed, in CSS pixels per second at full stick. */
export const PAD_CURSOR_SPEED = 1200;

/**
 * Controller aim. On foot the crosshair stays centred.
 * In the truck the right stick moves that cursor, unless the right stick is clicked.
 * Cockpit uses the same truck cursor as the exterior view.
 * Field Kit and map keep their own free cursor.
 * @param {number} [dt=0]
 */
export function syncPadAimCursor(game, dt = 0) {
  const padStickInTruck = !game.player.active && !!game.input.padStickHeld?.();
  const want = !!(
    game.playing
    && !game.leaveSeq
    && !game.gamePaused
    && !game.menu?.visible
    && !game.gameUi?.isOpen?.()
    && (game.input.activeDevice === 'gamepad' || padStickInTruck)
  );
  game.padAim.sync(want);
  if (!want) {
    if (
      !game.playing
      || game.leaveSeq
      || game.gamePaused
      || game.menu?.visible
      || game.gameUi?.isOpen?.()
    ) {
      game.setWorldCursor(false);
    }
    return;
  }

  if (game.player.active) {
    // On foot the pip stays centred. The look stick turns the player.
    game.padAim.resetToCentre();
  } else if (!game.input.rightStickClick) {
    const step = Math.max(0, dt);
    const stickX = Number.isFinite(game.input.lookStickX) ? game.input.lookStickX : 0;
    const stickY = Number.isFinite(game.input.lookStickY) ? game.input.lookStickY : 0;
    if (stickX !== 0 || stickY !== 0) {
      game.padAim.moveBy(stickX * PAD_CURSOR_SPEED * step, stickY * PAD_CURSOR_SPEED * step);
    }
  }
  game.padAim.applyDom();

  const aim = game.padAim.ndc();
  const over = game.isWorldClickTargetAt(aim.x, aim.y);
  // Over a target the walk and the look are slow, so that the aim point stops on it.
  game.padAim.setOver(over);
  game.setWorldCursor(over, { clientX: game.padAim.x, clientY: game.padAim.y });
}

/**
 * World cursor state for the frame: mouse hover and pad aim.
 * @param {number} [dt=0]
 */
export function syncWorldCursor(game, dt = 0) {
  game.syncPadAimCursor(dt);
  game.flushWorldHover();
}
