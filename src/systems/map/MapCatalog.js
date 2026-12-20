import { NAMED_PLACES, PLACEMENTS } from '../../world/fortSableLayout.js';
import { RANGE_PLACE } from '../../world/fortSableRange.js';

/** @typedef {'player' | 'vehicle' | 'important' | 'mission' | 'medical' | 'fuel' | 'settlement' | 'unknown' | 'danger' | 'military'} MapMarkerCategory */

/**
 * Buildings + marked sub-areas (firing range). District names are not included.
 * Approach flash and Local map labels use this list when the place is discovered.
 * @returns {Array<{ id: string, label: string, x: number, y?: number, z: number, hx: number, hz: number }>}
 */
export function discoverablePlaces() {
  return [...NAMED_PLACES, RANGE_PLACE];
}

/**
 * @param {string} id
 * @param {string | null} label
 * @returns {MapMarkerCategory}
 */
export function categoryForPlace(id, label = null) {
  const key = String(id || '').toLowerCase();
  const text = String(label || '').toLowerCase();
  if (key.includes('medical') || text.includes('hospital')) return 'medical';
  if (key.includes('fuel') || key.includes('gen') || text.includes('fuel')) return 'fuel';
  if (key.includes('bunker') || text.includes('danger')) return 'danger';
  if (
    key.includes('hq')
    || key.includes('armoury')
    || key.includes('barracks')
    || key.includes('tower')
    || key.includes('checkpoint')
    || key.includes('gate')
    || key.includes('hangar')
    || key === 'firing-range'
  ) {
    return 'military';
  }
  if (key.includes('helipad') || key.includes('parade')) return 'important';
  return 'important';
}

/**
 * Static recon catalog from Fort Sable placements (no invented features).
 * @returns {Array<{
 *   id: string,
 *   label: string,
 *   description: string,
 *   category: MapMarkerCategory,
 *   x: number,
 *   z: number,
 *   hx: number,
 *   hz: number,
 * }>}
 */
export function buildLocationCatalog() {
  return discoverablePlaces().map((place) => ({
    id: place.id,
    label: place.label,
    description: descriptionFor(place.id, place.label),
    category: categoryForPlace(place.id, place.label),
    x: place.x,
    z: place.z,
    hx: place.hx,
    hz: place.hz,
  }));
}

/**
 * Building / road footprints for map drawing (real layout only).
 */
export function mapDrawRecords() {
  return PLACEMENTS.filter((record) => {
    if (!record) return false;
    if (record.type === 'prop' || record.type === 'fence') return false;
    const hit = record.collider ?? record;
    return Number.isFinite(hit.size?.x) && Number.isFinite(hit.size?.z);
  });
}

/**
 * @param {string} id
 * @param {string} label
 */
function descriptionFor(id, label) {
  const key = String(id || '').toLowerCase();
  if (key === 'hangar') return 'Vehicle hangars and aprons.';
  if (key === 'firing-range' || String(label || '').toLowerCase().includes('firing')) {
    return 'Live-fire training range.';
  }
  if (key === 'medical' || key.startsWith('medical-')) return 'Field hospital.';
  if (key === 'armoury') return 'Armoury store.';
  if (key === 'barracks' || key.startsWith('barracks-')) return 'Troop barracks.';
  if (key === 'hq') return 'Command headquarters.';
  if (key === 'helipad') return 'Helicopter pad.';
  if (key.includes('bunker')) return 'Hardened bunker.';
  if (key.includes('tower')) return 'Perimeter watch tower.';
  if (key.includes('checkpoint')) return 'Gate checkpoint.';
  if (key === 'parade') return 'Parade ground.';
  if (key === 'generator') return 'Base generator array.';
  return label ? `${label}.` : 'Identified site.';
}

/**
 * Military grid reference (simple MGRS-style local square, not true MGRS).
 * @param {number} x
 * @param {number} z
 * @param {number} [step=100]
 */
export function gridReference(x, z, step = 100) {
  const sx = Math.floor(x / step);
  const sz = Math.floor(z / step);
  const east = String(Math.abs(sx)).padStart(2, '0');
  const north = String(Math.abs(sz)).padStart(2, '0');
  const eSign = sx < 0 ? 'W' : 'E';
  const nSign = sz < 0 ? 'S' : 'N';
  return `${eSign}${east}-${nSign}${north}`;
}
