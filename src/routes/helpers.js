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

/**
 * Snapshot sandbox-safe FastifyRequest properties without exposing host sockets or server internals.
 */
export function serializeFastifyRequest(req, overrides = {}) {
  const base = req && typeof req === 'object' ? req : {};
  const rawHeaders = overrides.headers !== undefined ? overrides.headers : base.headers || {};
  const headers = {};
  for (const [k, v] of Object.entries(rawHeaders || {})) {
    if (v === undefined) continue;
    headers[String(k).toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
  }

  const rawIp = overrides.ip !== undefined ? overrides.ip : base.ip ?? '';
  const ip = String(rawIp || '').replace(/^::ffff:/, '');
  const rawIps = overrides.ips !== undefined ? overrides.ips : base.ips;
  const ips = Array.isArray(rawIps)
    ? rawIps.map((x) => String(x || '').replace(/^::ffff:/, ''))
    : [];

  const url = String(overrides.url !== undefined ? overrides.url : base.url || '/');
  const originalUrl = String(
    overrides.originalUrl !== undefined ? overrides.originalUrl : base.originalUrl || url,
  );

  return {
    id: String(overrides.id !== undefined ? overrides.id : base.id || ''),
    method: String(overrides.method !== undefined ? overrides.method : base.method || 'GET').toUpperCase(),
    url,
    originalUrl,
    protocol: String(overrides.protocol !== undefined ? overrides.protocol : base.protocol || 'http'),
    hostname: String(overrides.hostname !== undefined ? overrides.hostname : base.hostname || ''),
    host: String(overrides.host !== undefined ? overrides.host : base.host || headers.host || ''),
    port: overrides.port !== undefined ? overrides.port : base.port ?? null,
    ip,
    ips,
    headers,
    query:
      overrides.query !== undefined
        ? overrides.query && typeof overrides.query === 'object'
          ? { ...overrides.query }
          : {}
        : base.query && typeof base.query === 'object'
          ? { ...base.query }
          : {},
    params:
      overrides.params !== undefined
        ? overrides.params && typeof overrides.params === 'object'
          ? { ...overrides.params }
          : {}
        : base.params && typeof base.params === 'object'
          ? { ...base.params }
          : {},
    cookies:
      overrides.cookies !== undefined
        ? overrides.cookies && typeof overrides.cookies === 'object'
          ? { ...overrides.cookies }
          : {}
        : base.cookies && typeof base.cookies === 'object'
          ? { ...base.cookies }
          : {},
  };
}
