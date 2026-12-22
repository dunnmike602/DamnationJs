/**
 * Canonical keyboard / mouse action registry for DUSTLINE.
 * Installation preference (localStorage); not part of game saves.
 */

export const STORAGE_KEY = 'damnation-key-bindings';
const STORAGE_VERSION = 7;
const PREVIOUS_NEUTRAL_DEFAULT = 'Space';
const PREVIOUS_ENGINE_DEFAULT = 'KeyI';
const PREVIOUS_PAUSE_DEFAULTS = Object.freeze(['Backslash', 'F1', '']);
const PREVIOUS_SEARCHLIGHT_DEFAULTS = Object.freeze({
  searchlightPitchUp: 'F2',
  searchlightPitchDown: 'F3',
});
const PREVIOUS_SPIN_DEFAULTS = Object.freeze(['F1', '']);

/** @typedef {'keyboard' | 'mouse'} BindingKind */
/** @typedef {'GENERAL' | 'VEHICLE' | 'CAMERA' | 'INTERACTION' | 'ON_FOOT'} BindingGroup */

/**
 * @typedef {object} KeyActionDef
 * @property {string} id
 * @property {string} label
 * @property {BindingGroup} group
 * @property {string} code  Keyboard event.code or Mouse0|Mouse1|Mouse2|MouseWheel
 * @property {string[]} [aliases] Fixed secondary codes (not remapped separately)
 * @property {BindingKind} [kind]
 */

/** @type {readonly KeyActionDef[]} */
export const KEY_ACTIONS = Object.freeze([
  // GENERAL
  { id: 'pauseMenu', label: 'Menu', group: 'GENERAL', code: 'Escape' },
  { id: 'togglePause', label: 'Pause', group: 'GENERAL', code: 'F1' },
  { id: 'fieldKit', label: 'Field Kit', group: 'GENERAL', code: 'Tab' },
  { id: 'quickSave', label: 'Quick Save', group: 'GENERAL', code: 'KeyQ' },
  { id: 'navSize', label: 'Cycle Nav Size', group: 'GENERAL', code: 'KeyH' },
  { id: 'mute', label: 'Mute Audio', group: 'GENERAL', code: 'KeyM' },
  { id: 'navZoomIn', label: 'Nav Zoom In', group: 'GENERAL', code: 'Equal', aliases: ['NumpadAdd'] },
  { id: 'navZoomOut', label: 'Nav Zoom Out', group: 'GENERAL', code: 'Minus', aliases: ['NumpadSubtract'] },

  // VEHICLE
  { id: 'moveForward', label: 'Forward', group: 'VEHICLE', code: 'KeyW' },
  { id: 'reverse', label: 'Reverse', group: 'VEHICLE', code: 'KeyX' },
  { id: 'steerLeft', label: 'Steer Left', group: 'VEHICLE', code: 'KeyA' },
  { id: 'steerRight', label: 'Steer Right', group: 'VEHICLE', code: 'KeyD' },
  { id: 'brake', label: 'Brake', group: 'VEHICLE', code: 'KeyS' },
  { id: 'park', label: 'Park', group: 'VEHICLE', code: 'KeyP' },
  { id: 'neutral', label: 'Neutral', group: 'VEHICLE', code: 'KeyN' },
  { id: 'engine', label: 'Engine On/Off', group: 'VEHICLE', code: 'KeyE' },
  { id: 'headlights', label: 'Head(Tail)Lights On/Off', group: 'VEHICLE', code: 'KeyL' },
  { id: 'exitVehicle', label: 'Exit Vehicle', group: 'VEHICLE', code: 'KeyU' },
  { id: 'cruise', label: 'Toggle Cruise', group: 'VEHICLE', code: 'KeyZ' },
  { id: 'rightVehicle', label: 'Upright', group: 'VEHICLE', code: 'KeyG' },
  { id: 'resetVehicle', label: 'Reset Vehicle', group: 'VEHICLE', code: 'KeyR' },
  { id: 'fireWeapon', label: 'Fire Weapon', group: 'VEHICLE', code: 'KeyF' },
  { id: 'aimLeft', label: 'Aim Left', group: 'VEHICLE', code: 'ArrowLeft' },
  { id: 'aimRight', label: 'Aim Right', group: 'VEHICLE', code: 'ArrowRight' },
  { id: 'aimUp', label: 'Aim Up', group: 'VEHICLE', code: 'ArrowUp' },
  { id: 'aimDown', label: 'Aim Down', group: 'VEHICLE', code: 'ArrowDown' },
  { id: 'searchlightToggle', label: 'Searchlight On / Off', group: 'VEHICLE', code: 'Home' },
  { id: 'searchlightSpin', label: 'Searchlight Spin', group: 'VEHICLE', code: 'F2' },
  { id: 'searchlightYawLeft', label: 'Searchlight Yaw Left', group: 'VEHICLE', code: 'Insert' },
  { id: 'searchlightYawRight', label: 'Searchlight Yaw Right', group: 'VEHICLE', code: 'Delete' },
  { id: 'searchlightPitchUp', label: 'Searchlight Pitch Up', group: 'VEHICLE', code: 'PageUp' },
  { id: 'searchlightPitchDown', label: 'Searchlight Pitch Down', group: 'VEHICLE', code: 'PageDown' },

  // CAMERA
  { id: 'cameraReset', label: 'Reset Camera', group: 'CAMERA', code: 'KeyC' },
  { id: 'displayMode', label: 'Toggle Exterior / Cockpit', group: 'CAMERA', code: 'KeyV' },
  { id: 'cabinSeat1', label: 'Cockpit: Driver View', group: 'CAMERA', code: 'Digit1', aliases: ['Numpad1'] },
  { id: 'cabinSeat2', label: 'Cockpit: Left Window', group: 'CAMERA', code: 'Digit2', aliases: ['Numpad2'] },
  { id: 'cabinSeat3', label: 'Cockpit: Passenger View', group: 'CAMERA', code: 'Digit3', aliases: ['Numpad3'] },
  { id: 'cabinSeat4', label: 'Cockpit: Right Window', group: 'CAMERA', code: 'Digit4', aliases: ['Numpad4'] },
  { id: 'cabinSeat5', label: 'Cockpit: Dashboard View', group: 'CAMERA', code: 'Digit5', aliases: ['Numpad5'] },
  { id: 'look', label: 'Look / Click Interact', group: 'CAMERA', code: 'Mouse0', kind: 'mouse' },
  { id: 'panCamera', label: 'Pan Camera', group: 'CAMERA', code: 'Mouse1', kind: 'mouse' },
  { id: 'zoom', label: 'Zoom Camera', group: 'CAMERA', code: 'MouseWheel', kind: 'mouse' },

  // INTERACTION
  { id: 'confirmPrompt', label: 'Confirm Prompt', group: 'INTERACTION', code: 'KeyY' },
  { id: 'cancelPrompt', label: 'Cancel Prompt', group: 'INTERACTION', code: 'KeyN' },
  { id: 'hudTarget', label: 'Toggle Target', group: 'INTERACTION', code: 'KeyT' },

  // ON FOOT (pace separate from vehicle reset; same default KeyR)
  { id: 'footForward', label: 'Forward', group: 'ON_FOOT', code: 'KeyW' },
  { id: 'footBackward', label: 'Backward', group: 'ON_FOOT', code: 'KeyS' },
  { id: 'footLeft', label: 'Left', group: 'ON_FOOT', code: 'KeyA' },
  { id: 'footRight', label: 'Right', group: 'ON_FOOT', code: 'KeyD' },
  { id: 'handbrakeJump', label: 'Jump', group: 'ON_FOOT', code: 'Space' },
  { id: 'togglePace', label: 'Toggle Walk / Run', group: 'ON_FOOT', code: 'KeyR' },
]);

/** On-foot movement copied from the old shared vehicle keys when a save has no separate foot bindings. */
const FOOT_FROM_VEHICLE = Object.freeze({
  footForward: 'moveForward',
  footBackward: 'brake',
  footLeft: 'steerLeft',
  footRight: 'steerRight',
});

/** @type {Readonly<Record<string, string>>} */
export const DEFAULT_KEY_BINDINGS = Object.freeze(
  Object.fromEntries(KEY_ACTIONS.map((action) => [action.id, action.code])),
);

/** @type {Readonly<Record<string, KeyActionDef>>} */
export const KEY_ACTION_BY_ID = Object.freeze(
  Object.fromEntries(KEY_ACTIONS.map((action) => [action.id, action])),
);

export const GROUP_ORDER = Object.freeze(['ON_FOOT', 'VEHICLE', 'CAMERA', 'INTERACTION', 'GENERAL']);

export const GROUP_LABELS = Object.freeze({
  GENERAL: 'General',
  VEHICLE: 'Vehicle Controls',
  CAMERA: 'Camera',
  INTERACTION: 'Interaction',
  ON_FOOT: 'Player - On Foot',
});

const MOUSE_CODES = new Set(['Mouse0', 'Mouse1', 'Mouse2', 'MouseWheel']);

/**
 * @param {string} code
 * @returns {boolean}
 */
export function isMouseBinding(code) {
  return MOUSE_CODES.has(code);
}

/**
 * @param {string} code
 * @returns {number | null} Pointer button index, or null for wheel / non-mouse
 */
export function mouseButtonIndex(code) {
  if (code === 'Mouse0') return 0;
  if (code === 'Mouse1') return 1;
  if (code === 'Mouse2') return 2;
  return null;
}

/**
 * Human-readable keycap label.
 * @param {string} code
 */
export function formatBindingLabel(code) {
  if (!code || typeof code !== 'string') return '—';
  if (code === 'Mouse0') return 'LEFT MOUSE';
  if (code === 'Mouse1') return 'MIDDLE MOUSE';
  if (code === 'Mouse2') return 'RIGHT MOUSE';
  if (code === 'MouseWheel') return 'MOUSE WHEEL';
  if (code === 'Space') return 'SPACE';
  if (code === 'Escape') return 'ESC';
  if (code === 'Backslash') return '\\';
  if (code === 'Insert') return 'INS';
  if (code === 'Delete') return 'DEL';
  if (code === 'PageUp') return 'PAGE UP';
  if (code === 'PageDown') return 'PAGE DOWN';
  if (code === 'Equal') return '=';
  if (code === 'Minus') return '-';
  if (code === 'BracketLeft') return '[';
  if (code === 'BracketRight') return ']';
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Arrow')) return `ARROW ${code.slice(5).toUpperCase()}`;
  if (code.startsWith('Numpad')) return `NUM ${code.slice(6).toUpperCase()}`;
  return code.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();
}

/**
 * Codes that must not be assigned (browser / OS reserved).
 * @param {string} code
 */
export function isForbiddenBindingCode(code) {
  if (!code || typeof code !== 'string') return true;
  if (code === 'MetaLeft' || code === 'MetaRight' || code === 'OSLeft' || code === 'OSRight') return true;
  if (code.startsWith('Lang')) return true;
  return false;
}

/**
 * @param {Partial<Record<string, string>> | null | undefined} raw
 * @returns {Record<string, string>}
 */
export function normalizeKeyBindings(raw) {
  /** @type {Record<string, string>} */
  const next = { ...DEFAULT_KEY_BINDINGS };
  if (!raw || typeof raw !== 'object') return next;
  for (const action of KEY_ACTIONS) {
    const value = raw[action.id];
    if (typeof value !== 'string') continue;
    // Empty string = intentionally unbound.
    if (value === '') {
      next[action.id] = '';
      continue;
    }
    if (!isForbiddenBindingCode(value)) next[action.id] = value;
  }
  return next;
}

export function loadKeyBindings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeKeyBindings(null);
    const stored = JSON.parse(raw);
    const bindings = normalizeKeyBindings(stored);
    if (stored && typeof stored === 'object' && stored.version === undefined) {
      // Old settings saved default bindings alongside custom ones. Update the old
      // engine default only when E is free, without replacing an explicit remap.
      const engineDefault = DEFAULT_KEY_BINDINGS.engine;
      if (bindings.engine === PREVIOUS_ENGINE_DEFAULT || stored.engine == null) {
        bindings.engine = findConflict(bindings, engineDefault, 'engine')
          ? PREVIOUS_ENGINE_DEFAULT
          : engineDefault;
      }
    }
    if (stored && typeof stored === 'object' && stored.version !== STORAGE_VERSION) {
      migrateSearchlightAndPauseDefaults(bindings, stored);
      migrateNeutralDefault(bindings, stored);
    }
    migrateSplitFootBindings(bindings, stored);
    return bindings;
  } catch {
    return normalizeKeyBindings(null);
  }
}

/**
 * Move the old F-key searchlight defaults and the old pause key onto the current defaults
 * when those actions still use the previous keys.
 * @param {Record<string, string>} bindings
 * @param {Record<string, unknown>} stored
 */
function migrateSearchlightAndPauseDefaults(bindings, stored) {
  for (const [actionId, previous] of Object.entries(PREVIOUS_SEARCHLIGHT_DEFAULTS)) {
    if (bindings[actionId] !== previous && stored[actionId] != null) continue;
    if (stored[actionId] != null && stored[actionId] !== previous) continue;
    const next = DEFAULT_KEY_BINDINGS[actionId];
    if (!findConflict(bindings, next, actionId)) bindings[actionId] = next;
  }
  const spin = bindings.searchlightSpin;
  const storedSpin = stored.searchlightSpin;
  if (
    PREVIOUS_SPIN_DEFAULTS.includes(spin)
    && (storedSpin == null || PREVIOUS_SPIN_DEFAULTS.includes(storedSpin))
    && !findConflict(bindings, DEFAULT_KEY_BINDINGS.searchlightSpin, 'searchlightSpin')
  ) {
    bindings.searchlightSpin = DEFAULT_KEY_BINDINGS.searchlightSpin;
  }
  if (
    PREVIOUS_PAUSE_DEFAULTS.includes(bindings.togglePause)
    && (stored.togglePause == null || PREVIOUS_PAUSE_DEFAULTS.includes(stored.togglePause))
    && !findConflict(bindings, DEFAULT_KEY_BINDINGS.togglePause, 'togglePause')
  ) {
    bindings.togglePause = DEFAULT_KEY_BINDINGS.togglePause;
  }
}

/** @param {Record<string, string>} bindings */
export function saveKeyBindings(bindings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...normalizeKeyBindings(bindings), version: STORAGE_VERSION }));
  } catch {
    /* ignore quota / private mode */
  }
}

/**
 * Move the previous Space Neutral default onto N when Neutral still uses Space.
 * @param {Record<string, string>} bindings
 * @param {Record<string, unknown>} stored
 */
function migrateNeutralDefault(bindings, stored) {
  const storedNeutral = stored.neutral;
  if (bindings.neutral !== PREVIOUS_NEUTRAL_DEFAULT) return;
  if (storedNeutral != null && storedNeutral !== PREVIOUS_NEUTRAL_DEFAULT) return;
  const next = DEFAULT_KEY_BINDINGS.neutral;
  if (!findConflict(bindings, next, 'neutral')) bindings.neutral = next;
}

/**
 * On-foot and vehicle controls are never active together, so they may share a key.
 * Neutral and Cancel Prompt also share N: a prompt cancels first, otherwise N selects Neutral.
 * @param {string} actionId
 * @param {string} otherId
 */
export function keyBindingsShareContext(actionId, otherId) {
  const action = KEY_ACTION_BY_ID[actionId];
  const other = KEY_ACTION_BY_ID[otherId];
  if (!action || !other) return true;
  const sharedNeutralCancel = (actionId === 'neutral' && otherId === 'cancelPrompt')
    || (actionId === 'cancelPrompt' && otherId === 'neutral');
  if (sharedNeutralCancel) return false;
  const split = (action.group === 'ON_FOOT' && other.group === 'VEHICLE')
    || (action.group === 'VEHICLE' && other.group === 'ON_FOOT');
  return !split;
}

/**
 * Copy the previous shared movement keys onto the new on-foot actions.
 * @param {Record<string, string>} bindings
 * @param {Record<string, unknown> | null | undefined} stored
 */
function migrateSplitFootBindings(bindings, stored) {
  if (!stored || typeof stored !== 'object') return;
  for (const [footId, vehicleId] of Object.entries(FOOT_FROM_VEHICLE)) {
    if (typeof stored[footId] === 'string') continue;
    if (typeof stored[vehicleId] === 'string' && stored[vehicleId]) bindings[footId] = bindings[vehicleId];
  }
}

/**
 * Find another action that already uses this code (primary only).
 * @param {Record<string, string>} bindings
 * @param {string} code
 * @param {string} [exceptActionId]
 * @returns {KeyActionDef | null}
 */
export function findConflict(bindings, code, exceptActionId) {
  if (!code) return null;
  for (const action of KEY_ACTIONS) {
    if (action.id === exceptActionId) continue;
    if (exceptActionId && !keyBindingsShareContext(exceptActionId, action.id)) continue;
    if (bindings[action.id] === code) return action;
  }
  return null;
}

/**
 * Assign code to actionId; swap with any other action that held that code.
 * @param {Record<string, string>} bindings
 * @param {string} actionId
 * @param {string} code
 * @returns {Record<string, string>}
 */
export function reassignBinding(bindings, actionId, code) {
  const next = { ...bindings };
  const previous = next[actionId] || '';
  for (const id of Object.keys(next)) {
    if (id !== actionId && next[id] === code && keyBindingsShareContext(actionId, id)) next[id] = previous;
  }
  next[actionId] = code;
  return next;
}

const TRUCK_DRIVE_ROWS = Object.freeze([
  ['moveForward'],
  ['reverse'],
  ['steerLeft'],
  ['steerRight'],
  ['brake'],
  ['park'],
  ['neutral'],
  ['engine'],
  ['headlights'],
  ['exitVehicle'],
  ['cruise'],
  ['rightVehicle'],
  ['fireWeapon'],
  ['aimLeft'],
  ['aimRight'],
  ['aimUp'],
  ['aimDown'],
  ['searchlightToggle'],
  ['searchlightSpin'],
  ['searchlightYawLeft'],
  ['searchlightYawRight'],
  ['searchlightPitchUp'],
  ['searchlightPitchDown'],
  ['hudTarget', 'Toggle Target'],
]);

/**
 * Controls-screen sections. The same action can appear in more than one view.
 * Conflict groups stay on KEY_ACTIONS; this list is display only.
 * @type {readonly { id: string, label: string, rows: readonly (readonly [string, string?])[] }[]}
 */
export const KEY_CONTROL_GROUPS = Object.freeze([
  {
    id: 'ON_FOOT',
    label: 'Player - On Foot',
    rows: Object.freeze([
      ['footForward'],
      ['footBackward'],
      ['footLeft'],
      ['footRight'],
      ['handbrakeJump'],
      ['togglePace'],
      ['zoom', 'Zoom Camera'],
      ['cameraReset', 'Reset Camera'],
    ]),
  },
  {
    id: 'TRUCK_EXTERNAL',
    label: 'Truck - External',
    rows: Object.freeze([
      ...TRUCK_DRIVE_ROWS,
      ['panCamera', 'Pan Camera'],
      ['zoom', 'Zoom Camera'],
      ['cameraReset', 'Reset Camera'],
      ['displayMode'],
    ]),
  },
  {
    id: 'TRUCK_INTERNAL',
    label: 'Truck - Internal',
    rows: Object.freeze([
      ...TRUCK_DRIVE_ROWS,
      ['zoom', 'Zoom Camera'],
      ['cameraReset', 'Reset View'],
      ['displayMode'],
      ['cabinSeat1'],
      ['cabinSeat2'],
      ['cabinSeat3'],
      ['cabinSeat4'],
      ['cabinSeat5'],
    ]),
  },
  {
    id: 'GENERAL',
    label: 'General',
    rows: Object.freeze([
      ['pauseMenu'],
      ['togglePause'],
      ['fieldKit'],
      ['quickSave'],
      ['navSize'],
      ['mute'],
      ['navZoomIn'],
      ['navZoomOut'],
    ]),
  },
]);

/**
 * Actions grouped for the Keyboard / Mouse controls screen.
 * @returns {{ group: string, label: string, actions: KeyActionDef[] }[]}
 */
export function groupedKeyActions() {
  return KEY_CONTROL_GROUPS.map((group) => ({
    group: group.id,
    label: group.label,
    actions: group.rows.map(([id, label]) => {
      const action = KEY_ACTION_BY_ID[id];
      if (!action) return null;
      return label ? Object.freeze({ ...action, label }) : action;
    }).filter(Boolean),
  })).filter((group) => group.actions.length);
}
