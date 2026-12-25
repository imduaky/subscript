/**
 * Safe object merging and unknown-field extraction helpers.
 */

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Prototype-pollution-safe deep merge for plain objects.
 */
export function deepMerge(target, source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return source !== undefined ? structuredClone(source) : structuredClone(target);
  }
  const base =
    target && typeof target === 'object' && !Array.isArray(target)
      ? structuredClone(target)
      : {};

  for (const [key, value] of Object.entries(source)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      base[key] &&
      typeof base[key] === 'object' &&
      !Array.isArray(base[key])
    ) {
      base[key] = deepMerge(base[key], value);
    } else if (value !== undefined) {
      base[key] = structuredClone(value);
    }
  }
  return base;
}

/**
 * Extract unmapped source fields from a raw protocol object so they can be preserved
 * inside the node's target-specific anonymous override without data loss.
 */
export function extractUnknownFields(rawObj, consumedKeys) {
  if (!rawObj || typeof rawObj !== 'object') return null;
  const known = new Set(consumedKeys || []);
  const unknown = {};
  let hasAny = false;
  for (const [k, v] of Object.entries(rawObj)) {
    if (FORBIDDEN_KEYS.has(k) || known.has(k) || v === undefined) continue;
    unknown[k] = structuredClone(v);
    hasAny = true;
  }
  return hasAny ? unknown : null;
}
