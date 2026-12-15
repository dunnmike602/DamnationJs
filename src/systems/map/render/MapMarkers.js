/**
 * Shared marker drawing helpers for Local Map and HUD overlays.
 */
export const MapMarkers = {
  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} x
   * @param {number} y
   * @param {{
   *   color?: string,
   *   size?: number,
   *   heading?: number | null,
   *   shape?: 'pip' | 'diamond' | 'chevron',
   * }} [opts]
   */
  draw(ctx, x, y, opts = {}) {
    const color = opts.color || '#d4b06a';
    const size = opts.size ?? 5;
    const shape = opts.shape || 'pip';
    ctx.save();
    ctx.translate(x, y);
    if (Number.isFinite(opts.heading)) {
      ctx.rotate(/** @type {number} */ (opts.heading));
    }
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.85)';
    ctx.lineWidth = 1;
    if (shape === 'chevron') {
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(size * 0.7, size * 0.55);
      ctx.lineTo(0, size * 0.2);
      ctx.lineTo(-size * 0.7, size * 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(size, 0);
      ctx.lineTo(0, size);
      ctx.lineTo(-size, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, size, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  },
};
