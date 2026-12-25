/**
 * Shared route helpers for ownership checks, optional label validation, and cache keys.
 */

import { validateLabels } from '@subscript/core';
import { generateRandomToken } from '../crypto/encryption.js';

export function isOwnerUser(user) {
  return Boolean(user?.isOwner || user?.role === 'owner');
}

export function canModifyOwnedRow(user, row) {
  if (!row) return false;
  const ownerId = row.owner_id !== undefined ? row.owner_id : row.ownerId;
  if (isOwnerUser(user)) return ownerId === null || ownerId === user.id;
  return ownerId === user.id;
}

export function resolveOwnerId(user, scope) {
  return isOwnerUser(user) && scope !== 'private' ? null : user.id;
}

/**
 * Validate labels when supplied (or return existing JSON when omitted).
 */
export function resolveOptionalLabels(labels, fallbackJson = '{}') {
  if (labels === undefined) {
    return { valid: true, labelsJson: fallbackJson || '{}' };
  }
  const res = validateLabels(labels);
  if (!res.valid) {
    return { valid: false, error: res.errors.join('; ') };
  }
  return { valid: true, labelsJson: JSON.stringify(res.labels) };
}

export function parseBoundedInt(val, defaultVal, minVal) {
  const num = Number(val);
  const resolved = Number.isFinite(num) && num > 0 ? Math.floor(num) : defaultVal;
  return Math.max(minVal, resolved);
}

/**
 * Build public/private cache key fields for remote scripts and overrides.
 */
export function resolveCacheKeyPair(cacheKey, prefix, existingRow = null) {
  if (existingRow && cacheKey === undefined) {
    return {
      cacheKey: existingRow.cache_key,
      cacheKeyPublic: existingRow.cache_key_public,
    };
  }
  const explicit = String(cacheKey || '').trim();
  if (explicit) {
    return { cacheKey: explicit, cacheKeyPublic: 1 };
  }
  return { cacheKey: `${prefix}_${generateRandomToken(18)}`, cacheKeyPublic: 0 };
}
