import { prefetchGlb } from './glbCache.js';
import { audioMixer } from '../audio/AudioMixer.js';
import { truckModelUrls, truckSoundUrls } from '../vehicle/Truck.js';
import { fortSableModelUrls } from '../world/fortSableBlockout.js';
import { fortSableRoadUrls } from '../world/fortSableRoad.js';
import { fortSableRockUrls } from '../world/fortSableLandscape.js';

/**
 * Start the download and parse of every startup model, in the order that the loaders use them.
 * Call this as early as possible. The loaders then find the files ready or in progress.
 */
export function prefetchStartupModels() {
  prefetchGlb([
    ...truckModelUrls(),
    ...fortSableRoadUrls,
    ...fortSableModelUrls(),
    ...fortSableRockUrls,
  ]);
}

/** Decode the truck sounds while the models and the scene are still loading. */
export function prefetchStartupSounds() {
  for (const url of truckSoundUrls()) {
    audioMixer.decodeUrl(url).catch(() => {});
  }
}
