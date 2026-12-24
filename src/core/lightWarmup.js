/**
 * Shader warm-up for lights.
 *
 * Three.js counts only visible lights, and the count is part of the shader key of every lit
 * material. The first frame with a new set of visible lights therefore compiles new shaders
 * and stalls. This module compiles each set of lights in advance.
 */

/**
 * Every on/off combination of the given groups, except the one with all groups off.
 * The scene is already compiled in the all-off state.
 * @param {number} count  Number of groups.
 * @returns {boolean[][]}
 */
export function lightCombinations(count) {
  const combinations = [];
  for (let mask = 1; mask < 2 ** count; mask += 1) {
    const flags = [];
    for (let bit = 0; bit < count; bit += 1) flags.push((mask & (2 ** bit)) !== 0);
    combinations.push(flags);
  }
  return combinations;
}

/**
 * Compile the scene for each combination of light groups.
 *
 * `compile` must read the visible lights in its synchronous part and return a promise.
 * The visibility is restored right after `compile` returns, in the same task. No frame can
 * draw with the temporary visibility. The shader compilation then continues in the background.
 *
 * @param {object} options
 * @param {Array<Array<{ visible: boolean }>>} options.groups  Objects to switch on together.
 * @param {() => Promise<unknown>} options.compile
 * @param {() => Promise<void>} [options.idle]  Called between combinations.
 * @param {() => boolean} [options.cancelled]  Return true to stop early.
 * @returns {Promise<number>} Number of combinations compiled.
 */
export async function warmLightPrograms({ groups, compile, idle, cancelled, beforeEach, skip }) {
  const usable = groups.filter((group) => group.length > 0);
  let compiled = 0;
  for (const flags of lightCombinations(usable.length)) {
    if (skip?.(flags)) continue;
    if (beforeEach) await beforeEach();
    if (cancelled?.()) break;
    const saved = [];
    let pending;
    try {
      usable.forEach((group, index) => {
        for (const object of group) {
          saved.push([object, object.visible]);
          object.visible = flags[index];
        }
      });
      pending = compile();
    } finally {
      for (const [object, visible] of saved) object.visible = visible;
    }
    await pending;
    compiled += 1;
    if (idle) await idle();
  }
  return compiled;
}

/** Resolve when the browser is idle, or after a short time. */
export function whenIdle() {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), { timeout: 400 });
    } else {
      requestAnimationFrame(() => resolve());
    }
  });
}
