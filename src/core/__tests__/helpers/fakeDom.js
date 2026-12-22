import { vi } from 'vitest';

/**
 * A small fake DOM for tests that run in the node environment.
 * It supports the calls that the game code makes on elements, the document and the window.
 */

/**
 * @param {Record<string, unknown>} [extra]
 */
export function fakeElement(extra = {}) {
  const classes = new Set();
  /** @type {Record<string, string>} */
  const attributes = {};
  /** @type {Record<string, Function[]>} */
  const listeners = {};
  const element = {
    hidden: false,
    textContent: '',
    clientWidth: 1280,
    clientHeight: 720,
    style: {
      left: '',
      top: '',
      cursor: '',
      setProperty: vi.fn(),
    },
    classes,
    attributes,
    listeners,
    classList: {
      add: (name) => { classes.add(name); },
      remove: (name) => { classes.delete(name); },
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : !!force;
        if (on) classes.add(name);
        else classes.delete(name);
        return on;
      },
    },
    setAttribute: (name, value) => { attributes[name] = String(value); },
    getAttribute: (name) => (name in attributes ? attributes[name] : null),
    addEventListener: (type, handler) => {
      (listeners[type] ||= []).push(handler);
    },
    removeEventListener: (type, handler) => {
      listeners[type] = (listeners[type] || []).filter((entry) => entry !== handler);
    },
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: 1280,
      bottom: 720,
      width: 1280,
      height: 720,
    }),
    /** Call every listener of an event type. */
    emit(type, event = {}) {
      for (const handler of listeners[type] || []) handler(event);
    },
    ...extra,
  };
  return element;
}

/** Selectors that the game looks up in the document. */
const SELECTORS = [
  '#centre-cursor',
  '#interact-hint',
  '#enter-prompt',
  '#enter-yes',
  '#enter-no',
  '#reset-range-prompt',
  '#reset-range-yes',
  '#reset-range-no',
  '#start-exercise-prompt',
  '#start-exercise-yes',
  '#start-exercise-no',
  '#fast-travel-prompt',
  '#fast-travel-yes',
  '#fast-travel-no',
  '#workshop-prompt',
  '#workshop-yes',
  '#workshop-no',
  '[data-fast-travel-label]',
  '#game-paused',
];

/** Elements that start hidden in the page. */
const HIDDEN = new Set([
  '#centre-cursor',
  '#interact-hint',
  '#enter-prompt',
  '#reset-range-prompt',
  '#start-exercise-prompt',
  '#fast-travel-prompt',
  '#workshop-prompt',
  '#game-paused',
]);

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: (key) => { map.delete(key); },
    clear: () => { map.clear(); },
    key: (index) => [...map.keys()][index] ?? null,
    get length() { return map.size; },
  };
}

/**
 * Install the fake document, window and local storage as globals.
 * @returns {{
 *   elements: Record<string, ReturnType<typeof fakeElement>>,
 *   container: ReturnType<typeof fakeElement>,
 *   window: Record<string, any>,
 *   documentElement: ReturnType<typeof fakeElement>,
 *   fireWindow: (type: string, event?: object) => void,
 *   restore: () => void,
 * }}
 */
export function installFakeDom() {
  /** @type {Record<string, ReturnType<typeof fakeElement>>} */
  const elements = {};
  for (const selector of SELECTORS) {
    elements[selector] = fakeElement({ hidden: HIDDEN.has(selector) });
  }
  const documentElement = fakeElement();
  const windowListeners = {};
  const fakeWindow = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: (type, handler) => {
      (windowListeners[type] ||= []).push(handler);
    },
    removeEventListener: (type, handler) => {
      windowListeners[type] = (windowListeners[type] || []).filter((entry) => entry !== handler);
    },
    listeners: windowListeners,
  };
  const fakeDocument = {
    activeElement: null,
    documentElement,
    querySelector: (selector) => elements[selector] ?? null,
    getElementById: (id) => elements[`#${id}`] ?? null,
  };
  const descriptors = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
  };
  setGlobal('document', fakeDocument);
  setGlobal('window', fakeWindow);
  setGlobal('localStorage', memoryStorage());
  return {
    elements,
    container: fakeElement(),
    window: fakeWindow,
    documentElement,
    fireWindow(type, event = {}) {
      for (const handler of windowListeners[type] || []) handler(event);
    },
    restore() {
      for (const [name, descriptor] of Object.entries(descriptors)) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
    },
  };
}
