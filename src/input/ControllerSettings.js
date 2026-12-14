const STORAGE_KEY = 'damnation-controller';

/** @typedef {object} ControllerSettingsData
 * @property {boolean} enabled
 * @property {number} leftDeadzone
 * @property {number} rightDeadzone
 * @property {number} cameraSensitivity
 * @property {boolean} invertY
 * @property {number} triggerThreshold
 * @property {boolean} vibrationEnabled
 * @property {Record<string, unknown>} bindings
 */

/** @type {ControllerSettingsData} */
export const DEFAULT_CONTROLLER_SETTINGS = Object.freeze({
  enabled: true,
  leftDeadzone: 0.15,
  rightDeadzone: 0.12,
  cameraSensitivity: 1,
  invertY: false,
  triggerThreshold: 0.35,
  vibrationEnabled: true,
  bindings: {},
});

function clamp01(value, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/**
 * @param {Partial<ControllerSettingsData> | null | undefined} raw
 * @returns {ControllerSettingsData}
 */
export function normalizeControllerSettings(raw) {
  const base = { ...DEFAULT_CONTROLLER_SETTINGS, ...(raw || {}) };
  return {
    enabled: base.enabled !== false,
    leftDeadzone: clamp01(base.leftDeadzone, DEFAULT_CONTROLLER_SETTINGS.leftDeadzone),
    rightDeadzone: clamp01(base.rightDeadzone, DEFAULT_CONTROLLER_SETTINGS.rightDeadzone),
    cameraSensitivity: typeof base.cameraSensitivity === 'number' && Number.isFinite(base.cameraSensitivity)
      ? Math.min(4, Math.max(0.1, base.cameraSensitivity))
      : DEFAULT_CONTROLLER_SETTINGS.cameraSensitivity,
    invertY: !!base.invertY,
    triggerThreshold: clamp01(base.triggerThreshold, DEFAULT_CONTROLLER_SETTINGS.triggerThreshold),
    vibrationEnabled: base.vibrationEnabled !== false,
    bindings: base.bindings && typeof base.bindings === 'object' ? { ...base.bindings } : {},
  };
}

export function loadControllerSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeControllerSettings(null);
    return normalizeControllerSettings(JSON.parse(raw));
  } catch {
    return normalizeControllerSettings(null);
  }
}

/** @param {ControllerSettingsData} settings */
export function saveControllerSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeControllerSettings(settings)));
  } catch {
    /* ignore quota / private mode */
  }
}
