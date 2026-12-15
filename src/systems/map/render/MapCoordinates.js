/**
 * Shared world ↔ map helpers. World Y is height; maps use the XZ plane.
 * Screen convention: +Z (north) toward the top of a north-up view.
 */
export const MapCoordinates = {
  /**
   * @param {number} worldX
   * @param {number} worldZ
   * @param {{ centerX: number, centerZ: number, halfExtent: number, width: number, height: number }} view
   */
  worldToPixel(worldX, worldZ, view) {
    const mpp = (view.halfExtent * 2) / Math.min(view.width, view.height);
    return {
      x: view.width * 0.5 + (worldX - view.centerX) / mpp,
      y: view.height * 0.5 - (worldZ - view.centerZ) / mpp,
    };
  },

  /**
   * @param {number} px
   * @param {number} py
   * @param {{ centerX: number, centerZ: number, halfExtent: number, width: number, height: number }} view
   */
  pixelToWorld(px, py, view) {
    const mpp = (view.halfExtent * 2) / Math.min(view.width, view.height);
    return {
      x: view.centerX + (px - view.width * 0.5) * mpp,
      z: view.centerZ - (py - view.height * 0.5) * mpp,
    };
  },

  /**
   * Half-extent for a zoom factor (1 = default).
   * @param {number} baseHalf
   * @param {number} zoom
   */
  halfExtentForZoom(baseHalf, zoom) {
    const z = Number.isFinite(zoom) && zoom > 0.01 ? zoom : 1;
    return baseHalf / z;
  },
};
