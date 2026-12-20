import { CatmullRomCurve3, Vector3 } from 'three';
import sable from '../../environment/assets/sable_grid.json';

const routes = sable.roads.filter(({ allowCompound, surfaceOnly }) => !allowCompound || surfaceOnly)
  .map(({ points, width }) => ({
    width,
    points: points.length === 2 ? points : new CatmullRomCurve3(
      points.map(({ x, z }) => new Vector3(x, 0, z)),
      false,
      'centripetal',
    ).getPoints(Math.ceil(points.length * 12)),
  }));

/** Draw exported approaches and supplemental painted spurs. Other roads have separate map layers. */
export function drawFortSableApproaches(ctx, worldToPixel, metresPerPixel, color) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  ctx.strokeStyle = color;
  for (const { points, width } of routes) {
    ctx.lineWidth = Math.max(0.75, width / metresPerPixel);
    ctx.beginPath();
    points.forEach(({ x, z }, i) => {
      const pixel = worldToPixel(x, z);
      if (i === 0) ctx.moveTo(pixel.x, pixel.y);
      else ctx.lineTo(pixel.x, pixel.y);
    });
    ctx.stroke();
  }
  ctx.restore();
}
