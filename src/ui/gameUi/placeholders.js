/**
 * Explicit placeholder content for Game UI screens until live systems exist.
 * Do not treat these as authoritative gameplay data.
 */

/** @typedef {'Weapons' | 'Equipment' | 'Consumables' | 'Medical' | 'Vehicle' | 'Miscellaneous'} ItemCategory */

/**
 * @typedef {object} PlaceholderItem
 * @property {string} id
 * @property {string} name
 * @property {ItemCategory} category
 * @property {number} qty
 * @property {string} description
 * @property {number} [weightKg]
 * @property {boolean} placeholder
 */

/** @type {readonly PlaceholderItem[]} */
export const PLACEHOLDER_INVENTORY = Object.freeze([
  {
    id: 'ph-ration',
    name: 'Field Ration Pack',
    category: 'Consumables',
    qty: 2,
    weightKg: 0.8,
    description: 'Placeholder ration entry. Not linked to survival systems.',
    placeholder: true,
  },
  {
    id: 'ph-bandage',
    name: 'Trauma Bandage',
    category: 'Medical',
    qty: 4,
    weightKg: 0.1,
    description: 'Placeholder medical entry. No healing logic is attached.',
    placeholder: true,
  },
  {
    id: 'ph-kit',
    name: 'Tool Roll',
    category: 'Equipment',
    qty: 1,
    weightKg: 2.4,
    description: 'Placeholder equipment entry for layout testing.',
    placeholder: true,
  },
  {
    id: 'ph-spare',
    name: 'Spare Mag (Empty)',
    category: 'Weapons',
    qty: 1,
    weightKg: 0.3,
    description: 'Placeholder. Live ammo comes from the combatant weapon rack.',
    placeholder: true,
  },
  {
    id: 'ph-fuel-can',
    name: 'Jerry Can (Empty)',
    category: 'Vehicle',
    qty: 1,
    weightKg: 1.5,
    description: 'Placeholder vehicle gear. Fuel uses the truck tank system.',
    placeholder: true,
  },
  {
    id: 'ph-scrap',
    name: 'Scrap Plate',
    category: 'Miscellaneous',
    qty: 3,
    weightKg: 1.2,
    description: 'Placeholder salvage entry.',
    placeholder: true,
  },
]);

export const PLACEHOLDER_CARRY_CAP_KG = 40;

/**
 * @typedef {object} PlaceholderMission
 * @property {string} id
 * @property {string} title
 * @property {string} description
 * @property {string} status
 * @property {string[]} objectives
 * @property {string} [location]
 * @property {boolean} placeholder
 */

/** @type {readonly PlaceholderMission[]} */
export const PLACEHOLDER_AVAILABLE_MISSIONS = Object.freeze([
  {
    id: 'ph-recon',
    title: 'Perimeter Recon',
    description: 'Placeholder briefing. Walk the south fence line and report clear.',
    status: 'available',
    objectives: ['Reach the south gate', 'Survey the approach road', 'Return to HQ'],
    location: 'Main Gate',
    placeholder: true,
  },
  {
    id: 'ph-supply',
    title: 'Supply Run',
    description: 'Placeholder logistics job. No delivery system is wired yet.',
    status: 'available',
    objectives: ['Collect crate marker', 'Deliver to armoury apron'],
    location: 'Armoury',
    placeholder: true,
  },
]);

/**
 * Character vitals that are not implemented in gameplay.
 * @type {Readonly<Record<string, { label: string, value: string, placeholder: boolean }>>}
 */
export const PLACEHOLDER_VITALS = Object.freeze({
  health: { label: 'Health', value: '—', placeholder: true },
  stamina: { label: 'Stamina', value: '—', placeholder: true },
  hunger: { label: 'Hunger', value: '—', placeholder: true },
  thirst: { label: 'Thirst', value: '—', placeholder: true },
  temperature: { label: 'Temperature', value: '—', placeholder: true },
});
