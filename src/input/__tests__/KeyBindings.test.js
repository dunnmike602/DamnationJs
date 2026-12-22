import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_KEY_BINDINGS,
  KEY_ACTIONS,
  STORAGE_KEY,
  findConflict,
  formatBindingLabel,
  groupedKeyActions,
  normalizeKeyBindings,
  reassignBinding,
  saveKeyBindings,
  loadKeyBindings,
} from '../KeyBindings.js';
import {
  getActiveKeyBindings,
  setActiveKeyBindings,
  codeFor,
} from '../KeyBindingsRuntime.js';
import {
  abandonKeyBindings,
  beginKeyBindingsSession,
  commitKeyBindings,
  endKeyBindingsSession,
  getDraftKeyBindings,
  isKeyBindingsDirty,
  resetDraftToDefaults,
  trySetDraftBinding,
  applyDraftReassign,
  clearDraftBinding,
} from '../KeyBindingsSession.js';

/** @type {Map<string, string>} */
const memoryStore = new Map();

function installMemoryStorage() {
  memoryStore.clear();
  globalThis.localStorage = {
    getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
    setItem: (key, value) => { memoryStore.set(key, String(value)); },
    removeItem: (key) => { memoryStore.delete(key); },
  };
}

describe('KeyBindings', () => {
  beforeEach(() => {
    installMemoryStorage();
    setActiveKeyBindings({ ...DEFAULT_KEY_BINDINGS }, { persist: false });
    endKeyBindingsSession();
  });

  it('normalizes unknown and missing ids to defaults', () => {
    expect(normalizeKeyBindings(null)).toEqual(DEFAULT_KEY_BINDINGS);
    expect(normalizeKeyBindings({ moveForward: 'KeyE' }).moveForward).toBe('KeyE');
    expect(normalizeKeyBindings({ moveForward: 'KeyE' }).brake).toBe('KeyS');
  });

  it('formats keycap labels', () => {
    expect(formatBindingLabel('KeyW')).toBe('W');
    expect(formatBindingLabel('Space')).toBe('SPACE');
    expect(formatBindingLabel('Mouse0')).toBe('LEFT MOUSE');
    expect(formatBindingLabel('MouseWheel')).toBe('MOUSE WHEEL');
    expect(formatBindingLabel('F1')).toBe('F1');
    expect(formatBindingLabel('PageUp')).toBe('PAGE UP');
    expect(formatBindingLabel('PageDown')).toBe('PAGE DOWN');
    expect(formatBindingLabel('ArrowLeft')).toBe('ARROW LEFT');
    expect(formatBindingLabel('ArrowRight')).toBe('ARROW RIGHT');
    expect(formatBindingLabel('ArrowUp')).toBe('ARROW UP');
    expect(formatBindingLabel('ArrowDown')).toBe('ARROW DOWN');
    expect(formatBindingLabel('Insert')).toBe('INS');
    expect(formatBindingLabel('Delete')).toBe('DEL');
    expect(formatBindingLabel('')).toBe('—');
  });

  it('detects conflicts and reassigns', () => {
    const map = { ...DEFAULT_KEY_BINDINGS };
    expect(findConflict(map, 'KeyW', 'brake')?.id).toBe('moveForward');
    expect(findConflict(map, 'KeyW', 'moveForward')).toBeNull();
    const next = reassignBinding(map, 'brake', 'KeyW');
    expect(next.brake).toBe('KeyW');
    expect(next.moveForward).toBe('KeyS');
  });

  it('persists and loads', () => {
    saveKeyBindings({ ...DEFAULT_KEY_BINDINGS, mute: 'KeyJ' });
    expect(loadKeyBindings().mute).toBe('KeyJ');
  });

  it('omits the old time shortcuts from Controls and ignores their saved assignments', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      timeBack: 'KeyJ', timeForward: 'BracketRight', mute: 'BracketLeft',
    }));
    const ids = groupedKeyActions().flatMap(({ actions }) => actions.map(({ id }) => id));
    const bindings = loadKeyBindings();
    for (const id of ['timeBack', 'timeForward']) {
      expect(ids).not.toContain(id);
      expect(bindings).not.toHaveProperty(id);
    }
    expect(bindings.mute).toBe('BracketLeft');
  });

  it('lists separate on-foot and vehicle movement bindings', () => {
    const foot = groupedKeyActions().find(({ group }) => group === 'ON_FOOT');
    const vehicle = groupedKeyActions().find(({ group }) => group === 'TRUCK_EXTERNAL');
    expect(foot.actions.slice(0, 5).map(({ label, code }) => [label, code])).toEqual([
      ['Forward', 'KeyW'],
      ['Backward', 'KeyS'],
      ['Left', 'KeyA'],
      ['Right', 'KeyD'],
      ['Jump', 'Space'],
    ]);
    expect(vehicle.actions.slice(0, 5).map(({ label, code }) => [label, code])).toEqual([
      ['Forward', 'KeyW'],
      ['Reverse', 'KeyX'],
      ['Steer Left', 'KeyA'],
      ['Steer Right', 'KeyD'],
      ['Brake', 'KeyS'],
    ]);
    expect(vehicle.actions.some(({ id }) => id === 'handbrakeJump')).toBe(false);
  });

  it('lets on-foot and vehicle controls share a key and keeps each remap separate', () => {
    const map = { ...DEFAULT_KEY_BINDINGS };
    expect(findConflict(map, 'KeyW', 'footForward')).toBeNull();
    expect(findConflict(map, 'KeyW', 'moveForward')).toBeNull();
    const next = reassignBinding(map, 'footForward', 'KeyK');
    expect(next.footForward).toBe('KeyK');
    expect(next.moveForward).toBe('KeyW');
  });

  it('copies an older shared movement remap onto the on-foot bindings', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      moveForward: 'KeyK',
      brake: 'KeyJ',
      steerLeft: 'KeyU',
      steerRight: 'KeyI',
    }));
    expect(loadKeyBindings()).toMatchObject({
      moveForward: 'KeyK',
      brake: 'KeyJ',
      footForward: 'KeyK',
      footBackward: 'KeyJ',
      footLeft: 'KeyU',
      footRight: 'KeyI',
    });
  });

  it('lists Player - On Foot first and General last', () => {
    const groups = groupedKeyActions();
    expect(groups.map(({ label }) => label)).toEqual([
      'Player - On Foot', 'Truck - External', 'Truck - Internal', 'General',
    ]);
  });

  it('lists every keyboard action on the controls screen except the hidden bindings', () => {
    const hidden = new Set(['look', 'confirmPrompt', 'cancelPrompt', 'resetVehicle']);
    const shown = new Set(groupedKeyActions().flatMap(({ actions }) => actions.map(({ id }) => id)));
    expect(KEY_ACTIONS.map(({ id }) => id).filter((id) => !shown.has(id)).sort()).toEqual([...hidden].sort());
    expect(DEFAULT_KEY_BINDINGS).toMatchObject({
      look: 'Mouse0',
      confirmPrompt: 'KeyY',
      cancelPrompt: 'KeyN',
      resetVehicle: 'KeyR',
    });
  });

  it('puts the relevant camera controls inside each play view', () => {
    const groups = Object.fromEntries(groupedKeyActions().map((group) => [group.group, group]));
    const labels = (group) => groups[group].actions.map(({ id, label }) => [id, label]);
    expect(labels('ON_FOOT')).toEqual(expect.arrayContaining([
      ['zoom', 'Zoom Camera'],
      ['cameraReset', 'Reset Camera'],
    ]));
    expect(labels('TRUCK_EXTERNAL')).toEqual(expect.arrayContaining([
      ['engine', 'Engine On/Off'],
      ['headlights', 'Head(Tail)Lights On/Off'],
      ['rightVehicle', 'Upright'],
      ['panCamera', 'Pan Camera'],
      ['zoom', 'Zoom Camera'],
      ['cameraReset', 'Reset Camera'],
      ['displayMode', 'Toggle Exterior / Cockpit'],
    ]));
    expect(labels('TRUCK_INTERNAL')).toEqual(expect.arrayContaining([
      ['engine', 'Engine On/Off'],
      ['headlights', 'Head(Tail)Lights On/Off'],
      ['rightVehicle', 'Upright'],
      ['zoom', 'Zoom Camera'],
      ['cameraReset', 'Reset View'],
      ['displayMode', 'Toggle Exterior / Cockpit'],
      ['cabinSeat5', 'Cockpit: Dashboard View'],
    ]));
    expect(groups.ON_FOOT.actions.some(({ id }) => id === 'look')).toBe(false);
    expect(groups.TRUCK_EXTERNAL.actions.some(({ id }) => id === 'look' || id === 'resetVehicle')).toBe(false);
    expect(groups.TRUCK_INTERNAL.actions.some(({ id }) => id === 'look' || id === 'resetVehicle')).toBe(false);
    expect(groups.GENERAL.actions.some(({ id }) => id === 'confirmPrompt' || id === 'cancelPrompt')).toBe(false);
    expect(groups.TRUCK_EXTERNAL.actions.some(({ id }) => id === 'cycleReview')).toBe(false);
    expect(groups.TRUCK_INTERNAL.actions.some(({ id }) => id === 'panCamera' || id === 'cycleReview')).toBe(false);
    expect(KEY_ACTIONS.some(({ id }) => id === 'cycleReview')).toBe(false);
    expect(groups.GENERAL.actions.some(({ id }) => id === 'cameraReset' || id === 'look')).toBe(false);
  });

  it('lists E as the default engine binding in Truck - External', () => {
    const vehicle = groupedKeyActions().find(({ group }) => group === 'TRUCK_EXTERNAL');
    expect(vehicle.actions.find(({ id }) => id === 'engine').code).toBe('KeyE');
    expect(loadKeyBindings().engine).toBe('KeyE');
  });

  it('lists Toggle Target on T', () => {
    const truck = groupedKeyActions().find(({ group }) => group === 'TRUCK_EXTERNAL');
    expect(truck.actions.find(({ id }) => id === 'hudTarget')).toMatchObject({
      code: 'KeyT',
      label: 'Toggle Target',
    });
  });

  it('keeps Neutral and Cancel Prompt on N', () => {
    const vehicle = groupedKeyActions().find(({ group }) => group === 'TRUCK_EXTERNAL');
    expect(vehicle.actions.find(({ id }) => id === 'neutral').code).toBe('KeyN');
    expect(loadKeyBindings()).toMatchObject({
      neutral: 'KeyN',
      cancelPrompt: 'KeyN',
    });
    expect(findConflict({ ...DEFAULT_KEY_BINDINGS }, 'KeyN', 'neutral')).toBeNull();
  });

  it('moves the old Space Neutral default onto N', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 6,
      neutral: 'Space',
      cancelPrompt: 'KeyN',
    }));
    expect(loadKeyBindings()).toMatchObject({
      neutral: 'KeyN',
      cancelPrompt: 'KeyN',
    });
  });

  it('updates the old engine default and keeps other saved bindings', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ engine: 'KeyI', mute: 'KeyJ' }));
    expect(loadKeyBindings()).toMatchObject({ engine: 'KeyE', mute: 'KeyJ' });
  });

  it('keeps an existing custom binding for E or a remapped engine key', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ engine: 'KeyI', mute: 'KeyE' }));
    expect(loadKeyBindings()).toMatchObject({ engine: 'KeyI', mute: 'KeyE' });
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ engine: 'KeyJ' }));
    expect(loadKeyBindings().engine).toBe('KeyJ');
  });

  it('allows I to be assigned explicitly after the default change', () => {
    saveKeyBindings({ ...DEFAULT_KEY_BINDINGS, engine: 'KeyI' });
    expect(loadKeyBindings().engine).toBe('KeyI');
  });

  it('lists pause on Escape, F1 as toggle pause, and keeps spin on F2', () => {
    const general = groupedKeyActions().find(({ group }) => group === 'GENERAL');
    const vehicle = groupedKeyActions().find(({ group }) => group === 'TRUCK_EXTERNAL');
    expect(general.actions.find(({ id }) => id === 'pauseMenu')).toMatchObject({
      code: 'Escape',
      label: 'Menu',
    });
    expect(general.actions.find(({ id }) => id === 'togglePause')).toMatchObject({
      code: 'F1',
      label: 'Pause',
    });
    expect(general.actions.find(({ id }) => id === 'fieldKit')).toMatchObject({
      code: 'Tab',
      label: 'Field Kit',
    });
    expect(vehicle.actions.find(({ id }) => id === 'searchlightSpin').code).toBe('F2');
    expect(vehicle.actions.find(({ id }) => id === 'searchlightYawLeft').code).toBe('Insert');
    expect(vehicle.actions.find(({ id }) => id === 'searchlightYawRight').code).toBe('Delete');
    expect(vehicle.actions.find(({ id }) => id === 'searchlightPitchUp').code).toBe('PageUp');
    expect(vehicle.actions.find(({ id }) => id === 'searchlightPitchDown').code).toBe('PageDown');
    expect(loadKeyBindings()).toMatchObject({
      pauseMenu: 'Escape',
      togglePause: 'F1',
      searchlightSpin: 'F2',
      searchlightPitchUp: 'PageUp',
      searchlightPitchDown: 'PageDown',
    });
  });

  it('moves the old F-key searchlight defaults and the old pause key', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      togglePause: 'Backslash',
      searchlightSpin: 'F1',
      searchlightPitchUp: 'F2',
      searchlightPitchDown: 'F3',
      mute: 'KeyJ',
    }));
    expect(loadKeyBindings()).toMatchObject({
      togglePause: 'F1',
      searchlightSpin: 'F2',
      searchlightPitchUp: 'PageUp',
      searchlightPitchDown: 'PageDown',
      mute: 'KeyJ',
    });
  });

  it('restores F1 as the pause toggle after the unbound default', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 4,
      togglePause: '',
      pauseMenu: 'Escape',
    }));
    expect(loadKeyBindings().togglePause).toBe('F1');
    expect(loadKeyBindings().pauseMenu).toBe('Escape');
  });

  it('assigns F2 to searchlight spin when the previous default left it unbound', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 2,
      searchlightSpin: '',
      searchlightPitchUp: 'PageUp',
      searchlightPitchDown: 'PageDown',
    }));
    expect(loadKeyBindings().searchlightSpin).toBe('F2');
  });

  it('keeps a custom searchlight or pause remap', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      togglePause: 'KeyJ',
      searchlightSpin: 'KeyK',
      searchlightPitchUp: 'KeyO',
      searchlightPitchDown: 'F3',
    }));
    expect(loadKeyBindings()).toMatchObject({
      togglePause: 'KeyJ',
      searchlightSpin: 'KeyK',
      searchlightPitchUp: 'KeyO',
      searchlightPitchDown: 'PageDown',
    });
  });
});

describe('KeyBindingsSession', () => {
  beforeEach(() => {
    installMemoryStorage();
    setActiveKeyBindings({ ...DEFAULT_KEY_BINDINGS }, { persist: false });
    endKeyBindingsSession();
  });

  it('is not dirty until draft changes', () => {
    beginKeyBindingsSession();
    expect(isKeyBindingsDirty()).toBe(false);
    trySetDraftBinding('mute', 'KeyJ');
    expect(isKeyBindingsDirty()).toBe(true);
  });

  it('keeps active bindings until commit', () => {
    beginKeyBindingsSession();
    trySetDraftBinding('mute', 'KeyJ');
    expect(codeFor('mute')).toBe('KeyM');
    expect(getDraftKeyBindings().mute).toBe('KeyJ');
    commitKeyBindings();
    expect(codeFor('mute')).toBe('KeyJ');
    expect(getActiveKeyBindings().mute).toBe('KeyJ');
  });

  it('abandon leaves active unchanged', () => {
    beginKeyBindingsSession();
    trySetDraftBinding('mute', 'KeyJ');
    abandonKeyBindings();
    expect(getDraftKeyBindings().mute).toBe('KeyM');
    expect(codeFor('mute')).toBe('KeyM');
  });

  it('reset only updates draft', () => {
    setActiveKeyBindings({ ...DEFAULT_KEY_BINDINGS, mute: 'KeyJ', engine: 'KeyI' }, { persist: true });
    beginKeyBindingsSession();
    resetDraftToDefaults();
    expect(getDraftKeyBindings().mute).toBe('KeyM');
    expect(getDraftKeyBindings().engine).toBe('KeyE');
    expect(codeFor('mute')).toBe('KeyJ');
    expect(codeFor('engine')).toBe('KeyI');
  });

  it('reports conflict without mutating draft', () => {
    beginKeyBindingsSession();
    const result = trySetDraftBinding('mute', 'KeyQ');
    expect(result.ok).toBe(false);
    expect(result.conflict?.id).toBe('quickSave');
    expect(getDraftKeyBindings().mute).toBe('KeyM');
    applyDraftReassign('mute', 'KeyQ');
    expect(getDraftKeyBindings().mute).toBe('KeyQ');
    expect(getDraftKeyBindings().quickSave).toBe('KeyM');
  });

  it('clears a draft binding in the session only', () => {
    beginKeyBindingsSession();
    clearDraftBinding('mute');
    expect(getDraftKeyBindings().mute).toBe('');
    expect(codeFor('mute')).toBe('KeyM');
  });

  it('restores cleared bindings to the previous value on save', () => {
    beginKeyBindingsSession();
    clearDraftBinding('mute');
    expect(getDraftKeyBindings().mute).toBe('');
    commitKeyBindings();
    expect(codeFor('mute')).toBe('KeyM');
  });
});

