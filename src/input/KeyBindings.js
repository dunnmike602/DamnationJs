/**
 * Canonical keyboard / mouse action registry for DUSTLINE.
 * Installation preference (localStorage); not part of game saves.
 */

export const STORAGE_KEY = 'damnation-key-bindings';
const STORAGE_VERSION = 1;
const PREVIOUS_ENGINE_DEFAULT = 'KeyI';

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
  { id: 'pauseMenu', label: 'Pause Menu', group: 'GENERAL', code: 'Escape' },
  { id: 'togglePause', label: 'Toggle Pause', group: 'GENERAL', code: 'Backslash' },
  { id: 'fieldKit', label: 'Field Kit (Inventory / Map)', group: 'GENERAL', code: 'Tab' },
  { id: 'quickSave', label: 'Quick Save', group: 'GENERAL', code: 'KeyQ' },
  { id: 'navSize', label: 'Cycle Nav Size', group: 'GENERAL', code: 'KeyH' },
  { id: 'mute', label: 'Mute Audio', group: 'GENERAL', code: 'KeyM' },
  { id: 'navZoomIn', label: 'Nav Zoom In', group: 'GENERAL', code: 'Equal', aliases: ['NumpadAdd'] },
  { id: 'navZoomOut', label: 'Nav Zoom Out', group: 'GENERAL', code: 'Minus', aliases: ['NumpadSubtract'] },
  { id: 'timeBack', label: 'Time −1 Hour', group: 'GENERAL', code: 'BracketLeft' },
  { id: 'timeForward', label: 'Time +1 Hour', group: 'GENERAL', code: 'BracketRight' },

  // VEHICLE / shared movement (same physical keys as on foot where shared today)
  { id: 'moveForward', label: 'Accelerate / Move Forward', group: 'VEHICLE', code: 'KeyW' },
  { id: 'brake', label: 'Brake / Move Back', group: 'VEHICLE', code: 'KeyS' },
  { id: 'reverse', label: 'Reverse / Move Back Alt', group: 'VEHICLE', code: 'KeyX' },
  { id: 'steerLeft', label: 'Steer / Turn Left', group: 'VEHICLE', code: 'KeyA' },
  { id: 'steerRight', label: 'Steer / Turn Right', group: 'VEHICLE', code: 'KeyD' },
  { id: 'handbrakeJump', label: 'Jump', group: 'VEHICLE', code: 'Space' },
  { id: 'park', label: 'Park', group: 'VEHICLE', code: 'KeyP' },
  { id: 'neutral', label: 'Neutral', group: 'VEHICLE', code: 'Space' },
  { id: 'engine', label: 'Toggle Engine', group: 'VEHICLE', code: 'KeyE' },
  { id: 'headlights', label: 'Toggle Headlights', group: 'VEHICLE', code: 'KeyL' },
  { id: 'exitVehicle', label: 'Exit Vehicle', group: 'VEHICLE', code: 'KeyU' },
  { id: 'cruise', label: 'Toggle Cruise', group: 'VEHICLE', code: 'KeyZ' },
  { id: 'rightVehicle', label: 'Upright / Nudge Truck', group: 'VEHICLE', code: 'KeyG' },
  { id: 'resetVehicle', label: 'Reset Vehicle', group: 'VEHICLE', code: 'KeyR' },
  { id: 'fireWeapon', label: 'Fire Weapon', group: 'VEHICLE', code: 'KeyF' },
  { id: 'aimLeft', label: 'Aim Left', group: 'VEHICLE', code: 'ArrowLeft' },
  { id: 'aimRight', label: 'Aim Right', group: 'VEHICLE', code: 'ArrowRight' },
  { id: 'aimUp', label: 'Aim Up', group: 'VEHICLE', code: 'ArrowUp' },
  { id: 'aimDown', label: 'Aim Down', group: 'VEHICLE', code: 'ArrowDown' },
  { id: 'searchlightToggle', label: 'Searchlight On / Off', group: 'VEHICLE', code: 'Home' },
  { id: 'searchlightSpin', label: 'Searchlight Spin', group: 'VEHICLE', code: 'F1' },
  { id: 'searchlightYawLeft', label: 'Searchlight Yaw Left', group: 'VEHICLE', code: 'Insert' },
  { id: 'searchlightYawRight', label: 'Searchlight Yaw Right', group: 'VEHICLE', code: 'Delete' },
  { id: 'searchlightPitchUp', label: 'Searchlight Pitch Up', group: 'VEHICLE', code: 'F2' },
  { id: 'searchlightPitchDown', label: 'Searchlight Pitch Down', group: 'VEHICLE', code: 'F3' },

  // CAMERA
  { id: 'cameraReset', label: 'Camera Reset / Level Look', group: 'CAMERA', code: 'KeyC' },
  { id: 'cycleReview', label: 'Cycle Camera Review', group: 'CAMERA', code: 'KeyB' },
  { id: 'displayMode', label: 'Exterior / Cockpit', group: 'CAMERA', code: 'KeyV' },
  { id: 'cabinSeat1', label: 'Cockpit: Driver View', group: 'CAMERA', code: 'Digit1', aliases: ['Numpad1'] },
  { id: 'cabinSeat2', label: 'Cockpit: Left Window', group: 'CAMERA', code: 'Digit2', aliases: ['Numpad2'] },
  { id: 'cabinSeat3', label: 'Cockpit: Passenger View', group: 'CAMERA', code: 'Digit3', aliases: ['Numpad3'] },
  { id: 'cabinSeat4', label: 'Cockpit: Right Window', group: 'CAMERA', code: 'Digit4', aliases: ['Numpad4'] },
  { id: 'cabinSeat5', label: 'Cockpit: POV_3 View', group: 'CAMERA', code: 'Digit5', aliases: ['Numpad5'] },
  { id: 'look', label: 'Look / Click Interact', group: 'CAMERA', code: 'Mouse0', kind: 'mouse' },
  { id: 'panCamera', label: 'Pan Camera', group: 'CAMERA', code: 'Mouse1', kind: 'mouse' },
  { id: 'zoom', label: 'Zoom Camera', group: 'CAMERA', code: 'MouseWheel', kind: 'mouse' },

  // INTERACTION
  { id: 'confirmPrompt', label: 'Confirm Prompt', group: 'INTERACTION', code: 'KeyY' },
  { id: 'cancelPrompt', label: 'Cancel Prompt / Neutral (when driving)', group: 'INTERACTION', code: 'KeyN' },
  { id: 'hudTarget', label: 'Toggle Aim Reticle', group: 'INTERACTION', code: 'KeyT' },

  // ON FOOT (pace separate from vehicle reset; same default KeyR)
  { id: 'togglePace', label: 'Toggle Walk / Run', group: 'ON_FOOT', code: 'KeyR' },
]);

/** @type {Readonly<Record<string, string>>} */
export const DEFAULT_KEY_BINDINGS = Object.freeze(
  Object.fromEntries(KEY_ACTIONS.map((action) => [action.id, action.code])),
);

/** @type {Readonly<Record<string, KeyActionDef>>} */
export const KEY_ACTION_BY_ID = Object.freeze(
  Object.fromEntries(KEY_ACTIONS.map((action) => [action.id, action])),
);

export const GROUP_ORDER = Object.freeze(['GENERAL', 'VEHICLE', 'CAMERA', 'INTERACTION', 'ON_FOOT']);

export const GROUP_LABELS = Object.freeze({
  GENERAL: 'General',
  VEHICLE: 'Vehicle Controls',
  CAMERA: 'Camera',
  INTERACTION: 'Interaction',
  ON_FOOT: 'On Foot',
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
  if (code === 'Equal') return '=';
  if (code === 'Minus') return '-';
  if (code === 'BracketLeft') return '[';
  if (code === 'BracketRight') return ']';
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Arrow')) return code.slice(5).toUpperCase();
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
    return bindings;
  } catch {
    return normalizeKeyBindings(null);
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
    if (id !== actionId && next[id] === code) next[id] = previous;
  }
  next[actionId] = code;
  return next;
}

/**
 * Actions grouped for UI (only non-empty groups).
 * @returns {{ group: BindingGroup, label: string, actions: KeyActionDef[] }[]}
 */
export function groupedKeyActions() {
  /** @type {{ group: BindingGroup, label: string, actions: KeyActionDef[] }[]} */
  const groups = [];
  for (const group of GROUP_ORDER) {
    const actions = KEY_ACTIONS.filter((a) => a.group === group);
    if (!actions.length) continue;
    groups.push({ group, label: GROUP_LABELS[group], actions });
  }
  return groups;
}
