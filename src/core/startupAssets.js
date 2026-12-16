import { prefetchGlb } from './glbCache.js';
import { truckModelUrls } from '../vehicle/Truck.js';
import { fortSableModelUrls } from '../world/fortSableBlockout.js';
import { desertModelUrls } from '../world/desertProps.js';

/**
 * Start the download and parse of every startup model, in the order that the loaders use them.
 * Call this as early as possible. The loaders then find the files ready or in progress.
 */
export function prefetchStartupModels() {
  prefetchGlb([
    ...truckModelUrls(),
    ...fortSableModelUrls(),
    ...desertModelUrls(),
  ]);
}
