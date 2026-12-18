import { isDeepStrictEqual } from 'node:util';
import { createRoadNetwork } from './roadNetwork.js';
import { createTerrain } from './terrain.js';

const OPTIONAL = new Set(['mainRoad', 'roads', 'rocks', 'terrain.duneZones']);
const blocked = new Set(['__proto__', 'prototype', 'constructor']);
const plain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function assertSafeObject(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, next] of Object.entries(value)) {
    if (blocked.has(key)) throw new Error(`Not a configuration key: ${key}.`);
    assertSafeObject(next);
  }
}

export function revisePreset(preset, patch) {
  if (!plain(patch)) throw new Error('Supply a JSON object with the settings to change.');
  assertSafeObject(patch);
  const changed = [];
  function merge(before, fragment, prefix = '') {
    const result = { ...before };
    for (const [key, value] of Object.entries(fragment)) {
      const field = prefix ? `${prefix}.${key}` : key;
      if (field === 'id' || (!Object.hasOwn(result, key) && !OPTIONAL.has(field))) {
        throw new Error(`Unknown or protected setting: ${field}.`);
      }
      const old = before[key];
      if (value === null && OPTIONAL.has(field)) {
        if (Object.hasOwn(before, key)) {
          delete result[key];
          changed.push({ field, before: old, after: null });
        }
      } else if (plain(value) && plain(old)) {
        result[key] = merge(old, value, field);
      } else {
        if (plain(old) !== plain(value) && old !== undefined ||
            (old !== undefined && (Array.isArray(old) !== Array.isArray(value) || typeof old !== typeof value)) ||
            (value === null && !OPTIONAL.has(field))) {
          throw new Error(`Wrong setting type: ${field}.`);
        }
        if (!isDeepStrictEqual(old, value)) {
          changed.push({ field, before: old ?? null, after: value });
          result[key] = structuredClone(value);
        }
      }
    }
    return result;
  }
  const next = merge(preset, patch);
  if (typeof next.name !== 'string' || !next.name.trim()) throw new Error('Set a non-empty environment name.');
  createRoadNetwork(next, createTerrain(next));
  return { preset: next, changed };
}
