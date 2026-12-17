/* The world cursor of each frame: the mouse hover and the pad aim. */

/**
 * On-foot pad interact aim: fixed screen centre (gameplay).
 * Left stick is walk only; Field Kit and map keep their own free cursor.
 * @param {number} [_dt=0]
 */
export function syncPadAimCursor(game, _dt = 0) {
  const want = !!(
    game.playing
    && game.player.active
    && !game.leaveSeq
    && !game.gamePaused
    && !game.menu?.visible
    && !game.gameUi?.isOpen?.()
    && game.input.activeDevice === 'gamepad'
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

  // Gameplay: keep the pip centred. Do not steer it with the move stick.
  game.padAim.resetToCentre();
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
  game.flushWorldHover();
  game.syncPadAimCursor(dt);
}
