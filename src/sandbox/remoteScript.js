/**
 * Remote script & override loader backed by SubScript's internal SQLite cache (`cache_entries`)
 * and guarded by SSRF-safe HTTP fetching.
 */

import yaml from 'js-yaml';
import { safeFetchText } from './ssrf.js';

/**
 * Fetch remote text with optional SQLite cache backing (`cache_entries`).
 */
export async function resolveRemoteText(resource, db, options = {}) {
  const url = String(resource?.remoteUrl || '').trim();
  if (!url) {
    throw new Error(`Remote resource "${resource?.name || 'unknown'}" has an empty remoteUrl`);
  }

  const cacheKey =
    resource.internalCacheKey || resource.cacheKey || `remote_res:${resource.id || url}`;
  const useCache = resource.cacheEnabled !== false && !options.bypassCache;

  if (useCache && db) {
    const cached = db.getCache(cacheKey);
    if (cached !== null) return cached;
  }

  const fetcher = options.fetchImpl || safeFetchText;
  const res = await fetcher(url, { timeoutMs: Math.min(options.timeoutMs || 15000, 25000) });
  if (!res.ok) {
    throw new Error(`Failed to fetch remote resource (${res.status}): ${url}`);
  }

  if (useCache && db) {
    const ttlSec = Math.max(10, Number(resource.cacheTtl || 300));
    db.setCache(cacheKey, res.text, ttlSec * 1000);
  }

  return res.text;
}

/**
 * Resolve the executable JS source code for a script record (inline or remote).
 */
export async function resolveScriptSource(script, db, options = {}) {
  if (!script || script.sourceType !== 'remote') {
    return String(script?.code || '');
  }
  return resolveRemoteText(script, db, options);
}

/**
 * Resolve a named or anonymous override record (inline or remote).
 * Returns a normalized override spec ready for sandbox execution or merging.
 */
export async function resolveOverrideSpec(override, db, options = {}) {
  if (!override) return null;
  if (override.sourceType !== 'remote') {
    return override;
  }
  const text = await resolveRemoteText(override, db, options);
  const format = override.format || 'js';
  if (format === 'js') {
    return { ...override, content: text };
  }
  const parsed = yaml.load(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Remote ${format.toUpperCase()} override "${override.name}" must return an object`);
  }
  return { ...override, content: parsed };
}
