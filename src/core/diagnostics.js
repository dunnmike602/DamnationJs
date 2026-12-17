/**
 * Diagnostic details for the fatal error report: browser, system, display, graphics,
 * performance, storage, input devices and recent console messages.
 *
 * `collectDiagnostics()` is synchronous and reads the present values.
 * `collectAsyncDiagnostics()` reads the values that a browser gives only through a promise.
 * Every read is protected, so one missing browser feature never removes the other details.
 */

const UNAVAILABLE = 'unavailable';
const ASYNC_TIMEOUT_MS = 2000;
const CONSOLE_LIMIT = 30;
const CONSOLE_TEXT_LIMIT = 300;

/** @type {{ time: string, level: string, text: string }[]} */
const consoleLog = [];
let consoleInstalled = false;

/**
 * Read a value and never throw.
 * @template T
 * @param {() => T} read
 * @param {unknown} [fallback]
 */
function safe(read, fallback = UNAVAILABLE) {
  try {
    const value = read();
    return value === undefined || value === null || value === '' ? fallback : value;
  } catch {
    return fallback;
  }
}

/** @param {number} bytes */
function megabytes(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Keep the last console warnings and errors for the report. */
export function installConsoleCapture() {
  if (consoleInstalled || typeof console === 'undefined') return;
  consoleInstalled = true;
  for (const level of /** @type {const} */ (['warn', 'error'])) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      try {
        const text = args
          .map((value) => {
            if (value instanceof Error) return `${value.name}: ${value.message}`;
            if (typeof value === 'string') return value;
            try {
              return JSON.stringify(value);
            } catch {
              return String(value);
            }
          })
          .join(' ')
          .slice(0, CONSOLE_TEXT_LIMIT);
        consoleLog.push({ time: new Date().toISOString(), level, text });
        if (consoleLog.length > CONSOLE_LIMIT) consoleLog.shift();
      } catch {
        /* The log must never stop a console call. */
      }
      original(...args);
    };
  }
}

/** @returns {Record<string, string>} The recent warnings and errors, oldest first. */
function recentConsole() {
  const result = {};
  consoleLog.forEach((entry, index) => {
    // Whole number keys keep their numeric order in an object.
    result[String(index + 1)] = `${entry.time} ${entry.level}: ${entry.text}`;
  });
  return result;
}

/** @returns {Record<string, string>} */
function browserSection() {
  const nav = navigator;
  const data = /** @type {any} */ (nav).userAgentData;
  const connection = /** @type {any} */ (nav).connection;
  return {
    'User agent': nav.userAgent,
    Platform: String(safe(() => data?.platform ?? nav.platform)),
    'Browser brands': String(safe(() => data.brands.map((b) => `${b.brand} ${b.version}`).join(', '))),
    Mobile: String(safe(() => data.mobile)),
    Vendor: String(safe(() => nav.vendor)),
    Language: String(safe(() => nav.languages?.join(', ') ?? nav.language)),
    'Logical processors': String(safe(() => nav.hardwareConcurrency)),
    'Device memory (GB, rounded)': String(safe(() => /** @type {any} */ (nav).deviceMemory)),
    'Touch points': String(safe(() => nav.maxTouchPoints)),
    'Cookies enabled': String(safe(() => nav.cookieEnabled)),
    Online: String(safe(() => nav.onLine)),
    Connection: String(safe(
      () => `${connection.effectiveType}, ${connection.downlink} Mbit/s, ${connection.rtt} ms round trip`
        + `${connection.saveData ? ', data saver on' : ''}`,
    )),
    'Time zone': String(safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone)),
    'UTC offset (minutes)': String(new Date().getTimezoneOffset() * -1),
    'Page visibility': String(safe(() => document.visibilityState)),
    'Page has focus': String(safe(() => document.hasFocus())),
    'Secure context': String(safe(() => window.isSecureContext)),
    'Cross-origin isolated': String(safe(() => window.crossOriginIsolated)),
  };
}

/** @returns {Record<string, string>} */
function displaySection() {
  const media = (query) => safe(() => window.matchMedia(query).matches, false);
  const orientation = safe(() => `${screen.orientation.type} (${screen.orientation.angle} degrees)`);
  const viewport = /** @type {VisualViewport | undefined} */ (window.visualViewport);
  return {
    Screen: `${screen.width}x${screen.height}`,
    'Screen available': `${screen.availWidth}x${screen.availHeight}`,
    'Colour depth': `${screen.colorDepth} bit`,
    'Device pixel ratio': String(window.devicePixelRatio),
    'Window inner size': `${window.innerWidth}x${window.innerHeight}`,
    'Window outer size': `${window.outerWidth}x${window.outerHeight}`,
    'Window position': `${safe(() => window.screenX, 0)},${safe(() => window.screenY, 0)}`,
    'Page zoom (visual viewport scale)': String(safe(() => viewport?.scale)),
    Orientation: String(orientation),
    Fullscreen: String(safe(() => !!document.fullscreenElement, false)),
    'Colour gamut': ['rec2020', 'p3', 'srgb'].find((gamut) => media(`(color-gamut: ${gamut})`)) || UNAVAILABLE,
    'High dynamic range': String(media('(dynamic-range: high)')),
    'Reduced motion': String(media('(prefers-reduced-motion: reduce)')),
    'Colour scheme': media('(prefers-color-scheme: dark)') ? 'dark' : 'light',
    Pointer: media('(pointer: coarse)') ? 'coarse' : media('(pointer: fine)') ? 'fine' : UNAVAILABLE,
    'Hover support': String(media('(hover: hover)')),
  };
}

/**
 * Describe the graphics driver with a temporary WebGL context.
 * @returns {Record<string, string>}
 */
function graphicsSection() {
  /** @type {Record<string, string>} */
  const result = {};
  let canvas = null;
  let gl = null;
  let version = 'WebGL 2';
  try {
    canvas = document.createElement('canvas');
    gl = canvas.getContext('webgl2');
    if (!gl) {
      version = 'WebGL 1';
      gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    }
  } catch {
    gl = null;
  }
  if (!gl) {
    result['WebGL'] = 'A WebGL context could not be created. Graphics may be unavailable or the contexts are exhausted.';
    return result;
  }
  const context = /** @type {WebGL2RenderingContext} */ (gl);
  const param = (name) => safe(() => context.getParameter(context[name]));
  const debugInfo = safe(() => context.getExtension('WEBGL_debug_renderer_info'), null);
  result.API = version;
  result['Context lost'] = String(context.isContextLost());
  result['Driver version'] = String(param('VERSION'));
  result['Shading language'] = String(param('SHADING_LANGUAGE_VERSION'));
  result.Vendor = String(param('VENDOR'));
  result.Renderer = String(param('RENDERER'));
  if (debugInfo) {
    result['GPU vendor (unmasked)'] = String(safe(() => context.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)));
    result['GPU (unmasked)'] = String(safe(() => context.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)));
  }
  result['Max texture size'] = String(param('MAX_TEXTURE_SIZE'));
  result['Max cube map size'] = String(param('MAX_CUBE_MAP_TEXTURE_SIZE'));
  result['Max render buffer size'] = String(param('MAX_RENDERBUFFER_SIZE'));
  result['Max viewport'] = String(safe(() => Array.from(context.getParameter(context.MAX_VIEWPORT_DIMS)).join('x')));
  result['Max texture units (fragment, combined)'] = `${param('MAX_TEXTURE_IMAGE_UNITS')}, ${param('MAX_COMBINED_TEXTURE_IMAGE_UNITS')}`;
  result['Max vertex attributes'] = String(param('MAX_VERTEX_ATTRIBS'));
  result['Max varying vectors'] = String(param('MAX_VARYING_VECTORS'));
  result['Max vertex uniform vectors'] = String(param('MAX_VERTEX_UNIFORM_VECTORS'));
  result['Max fragment uniform vectors'] = String(param('MAX_FRAGMENT_UNIFORM_VECTORS'));
  result['Max samples (anti-aliasing)'] = String(param('MAX_SAMPLES'));
  result['Max draw buffers'] = String(param('MAX_DRAW_BUFFERS'));
  result['Max 3D texture size'] = String(param('MAX_3D_TEXTURE_SIZE'));
  result['Max uniform buffer bindings'] = String(param('MAX_UNIFORM_BUFFER_BINDINGS'));
  const anisotropy = safe(() => context.getExtension('EXT_texture_filter_anisotropic'), null);
  result['Max anisotropy'] = anisotropy
    ? String(safe(() => context.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))
    : UNAVAILABLE;
  const attributes = safe(() => context.getContextAttributes(), null);
  if (attributes) {
    result['Default attributes'] = Object.entries(attributes).map(([k, v]) => `${k}=${v}`).join(' ');
  }
  const extensions = safe(() => context.getSupportedExtensions() ?? [], []);
  result['Extension count'] = String(extensions.length);
  result.Extensions = extensions.join(' ') || UNAVAILABLE;
  // Free the temporary context at once, because a browser allows only a few at a time.
  safe(() => context.getExtension('WEBGL_lose_context')?.loseContext());
  return result;
}

/** @returns {Record<string, string>} */
function performanceSection() {
  const memory = /** @type {any} */ (performance).memory;
  const navigation = safe(() => performance.getEntriesByType('navigation')[0], null);
  const result = {
    'Time since page start': `${Math.round(performance.now() / 1000)} s`,
    'JS heap used': memory ? megabytes(memory.usedJSHeapSize) : UNAVAILABLE,
    'JS heap allocated': memory ? megabytes(memory.totalJSHeapSize) : UNAVAILABLE,
    'JS heap limit': memory ? megabytes(memory.jsHeapSizeLimit) : UNAVAILABLE,
    'Page load (domContentLoaded)': navigation ? `${Math.round(navigation.domContentLoadedEventEnd)} ms` : UNAVAILABLE,
    'Navigation type': navigation ? navigation.type : UNAVAILABLE,
    'Resources loaded': String(safe(() => performance.getEntriesByType('resource').length)),
  };
  return result;
}

/** @returns {Record<string, string>} Names and sizes of stored keys. Values are not included. */
function storageSection() {
  /** @type {Record<string, string>} */
  const result = {};
  try {
    let total = 0;
    const keys = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key == null) continue;
      const length = (localStorage.getItem(key) ?? '').length;
      total += key.length + length;
      keys.push([key, length]);
    }
    result['Local storage keys'] = String(keys.length);
    result['Local storage size'] = `${total} characters (about ${megabytes(total * 2)})`;
    keys.sort((a, b) => b[1] - a[1]);
    for (const [key, length] of keys.slice(0, 12)) result[`  ${key}`] = `${length} characters`;
  } catch (error) {
    result['Local storage'] = `unavailable (${error instanceof Error ? error.message : String(error)})`;
  }
  result['Session storage keys'] = String(safe(() => sessionStorage.length));
  return result;
}

/** @returns {Record<string, string>} */
function inputSection() {
  const result = {};
  const pads = safe(() => Array.from(navigator.getGamepads()).filter(Boolean), []);
  result['Game controllers'] = String(pads.length);
  pads.forEach((pad, index) => {
    result[`  Controller ${index + 1}`] = `${pad.id} (mapping: ${pad.mapping || 'none'}, `
      + `${pad.buttons.length} buttons, ${pad.axes.length} axes)`;
  });
  return result;
}

/**
 * Read all details that are available at once.
 * @returns {Record<string, Record<string, string>>}
 */
export function collectDiagnostics() {
  const sections = {
    Browser: browserSection,
    Display: displaySection,
    Graphics: graphicsSection,
    Performance: performanceSection,
    Storage: storageSection,
    Input: inputSection,
    'Recent console warnings and errors': recentConsole,
  };
  /** @type {Record<string, Record<string, string>>} */
  const result = {};
  for (const [name, read] of Object.entries(sections)) {
    try {
      const section = read();
      if (Object.keys(section).length > 0) result[name] = section;
    } catch (error) {
      result[name] = { error: error instanceof Error ? error.message : String(error) };
    }
  }
  return result;
}

/**
 * Wait for a promise, but not longer than the time limit.
 * @template T
 * @param {Promise<T>} promise
 * @returns {Promise<T | null>}
 */
function within(promise) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ASYNC_TIMEOUT_MS)),
  ]).catch(() => null);
}

/**
 * Read the values that need a promise: full browser and Windows version, the graphics adapter
 * from WebGPU, battery and storage quota.
 * @returns {Promise<Record<string, Record<string, string>>>}
 */
export async function collectAsyncDiagnostics() {
  /** @type {Record<string, Record<string, string>>} */
  const result = {};
  const nav = /** @type {any} */ (navigator);

  const system = {};
  const high = await within(nav.userAgentData?.getHighEntropyValues?.([
    'architecture', 'bitness', 'model', 'platform', 'platformVersion', 'uaFullVersion', 'fullVersionList', 'wow64',
  ]) ?? Promise.resolve(null));
  if (high) {
    system.Architecture = `${high.architecture || '?'} ${high.bitness || '?'} bit${high.wow64 ? ' (32 bit process on 64 bit system)' : ''}`;
    system.Platform = String(high.platform || UNAVAILABLE);
    system['Platform version'] = String(high.platformVersion || UNAVAILABLE);
    if (high.platform === 'Windows' && high.platformVersion) {
      const major = Number.parseInt(String(high.platformVersion), 10);
      system['Windows release'] = major >= 13 ? 'Windows 11 or later' : 'Windows 10 or earlier';
    }
    if (high.model) system['Device model'] = String(high.model);
    system['Browser version'] = String(high.uaFullVersion || UNAVAILABLE);
    if (Array.isArray(high.fullVersionList)) {
      system['Browser versions'] = high.fullVersionList.map((b) => `${b.brand} ${b.version}`).join(', ');
    }
  }
  const battery = await within(nav.getBattery?.() ?? Promise.resolve(null));
  if (battery) {
    system.Battery = `${Math.round(battery.level * 100)}%, ${battery.charging ? 'charging' : 'not charging'}`;
  }
  const estimate = await within(nav.storage?.estimate?.() ?? Promise.resolve(null));
  if (estimate) {
    system['Storage quota'] = megabytes(estimate.quota ?? 0);
    system['Storage used'] = megabytes(estimate.usage ?? 0);
  }
  if (Object.keys(system).length > 0) result['System (extra)'] = system;

  const adapter = await within(nav.gpu?.requestAdapter?.({ powerPreference: 'high-performance' }) ?? Promise.resolve(null));
  if (adapter) {
    const info = adapter.info ?? (await within(adapter.requestAdapterInfo?.() ?? Promise.resolve(null))) ?? {};
    const gpu = {
      Vendor: String(info.vendor || UNAVAILABLE),
      Architecture: String(info.architecture || UNAVAILABLE),
      Device: String(info.device || UNAVAILABLE),
      Description: String(info.description || UNAVAILABLE),
      'Fallback adapter': String(safe(() => adapter.isFallbackAdapter)),
      Features: String(safe(() => Array.from(adapter.features).join(' ')) || 'none'),
    };
    const limits = adapter.limits ?? {};
    gpu['Max texture size 2D'] = String(limits.maxTextureDimension2D ?? UNAVAILABLE);
    gpu['Max buffer size'] = limits.maxBufferSize != null ? megabytes(limits.maxBufferSize) : UNAVAILABLE;
    result['Graphics adapter (WebGPU)'] = gpu;
  }
  return result;
}
