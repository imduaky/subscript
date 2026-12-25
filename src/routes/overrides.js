import crypto from 'node:crypto';
import yaml from 'js-yaml';
import {
  TARGET_PLATFORMS,
  compareVersions,
  getTargetPlatform,
  getPlatformVersions,
  classifyPlatformVersionChannel,
  isValidTargetPlatformId,
  validateLabels,
} from '@subscript/core';
import { safeFetchText } from '../sandbox/ssrf.js';
import {
  canModifyOwnedRow,
  parseBoundedInt,
  resolveOwnerId,
  resolveOptionalLabels,
  resolveCacheKeyPair,
} from './helpers.js';

function validateAndEncryptOverride(db, format, content, sourceType) {
  if (sourceType === 'remote') {
    return { encrypted: db.encryption.encryptString('') };
  }
  if (format === 'js') {
    const code = String(content || '').trim();
    if (!code) return { error: 'JS override code is required' };
    return { encrypted: db.encryption.encryptString(code) };
  }
  let obj = content;
  if (typeof content === 'string') {
    obj = yaml.load(content);
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { error: 'JSON/YAML override content must be a valid object' };
  }
  return { encrypted: db.encryption.encryptJson(obj) };
}

function parseReleaseTagVersion(tagName) {
  const clean = String(tagName || '')
    .trim()
    .replace(/^v/i, '');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(clean)) return null;
  return clean;
}

export function registerOverrideRoutes(app, { db, auth }) {
  /**
   * Fetch supported release versions by channel (`stable` | `testing` | `all`) for a target platform.
   * Filters out versions older than the 2-year cutoff (`minSupportedVersion`) and restricts pre-releases
   * exclusively to the platform's active testing minor line (e.g. Sing-box `1.15.x`).
   */
  app.get('/api/platforms/:target/versions', { preHandler: auth.requireAuth }, async (request, reply) => {
    const targetId = String(request.params.target || '').trim().toLowerCase();
    const platform = getTargetPlatform(targetId);
    if (!platform) {
      return reply.code(404).send({ error: `Unknown target platform: ${targetId}` });
    }

    const rawChannel = String(request.query?.channel || 'stable').trim().toLowerCase();
    const requestedChannel =
      rawChannel === 'all'
        ? 'all'
        : platform.supportedChannels.includes(rawChannel)
          ? rawChannel
          : platform.defaultChannel || 'stable';

    const fallbackChannels = {
      stable: getPlatformVersions(targetId, 'stable'),
      ...(platform.supportedChannels.includes('testing')
        ? { testing: getPlatformVersions(targetId, 'testing') }
        : {}),
    };

    const pickForChannel = (channelsObj) => {
      if (requestedChannel === 'all') {
        return [...(channelsObj.testing || []), ...(channelsObj.stable || [])];
      }
      return channelsObj[requestedChannel] || channelsObj.stable || [];
    };

    const cacheKey = `platform_versions_v2:${targetId}`;
    const cachedText = db.getCache(cacheKey);
    if (cachedText !== null) {
      try {
        const parsed = JSON.parse(cachedText);
        if (parsed && Array.isArray(parsed.stable) && parsed.stable.length > 0) {
          return {
            target: targetId,
            channel: requestedChannel,
            defaultChannel: platform.defaultChannel,
            supportedChannels: platform.supportedChannels,
            minSupportedVersion: platform.minSupportedVersion,
            channels: parsed,
            versions: pickForChannel(parsed),
            source: 'cache',
          };
        }
      } catch {
        // ignore corrupted cache entry
      }
    }

    let mergedChannels = { ...fallbackChannels };
    let source = 'builtin';
    if (platform.githubRepo) {
      try {
        const url = `https://api.github.com/repos/${platform.githubRepo}/releases?per_page=60`;
        const res = await safeFetchText(url, {
          timeoutMs: 6000,
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'SubScript-Server/1.0',
          },
        });
        if (res.ok) {
          const releases = JSON.parse(res.text);
          if (Array.isArray(releases)) {
            const liveStable = [];
            const liveTesting = [];
            for (const r of releases) {
              const ver = parseReleaseTagVersion(r.tag_name);
              if (!ver) continue;
              const cls = classifyPlatformVersionChannel(targetId, ver);
              if (cls === 'stable' && !r.prerelease) liveStable.push(ver);
              else if (cls === 'testing') liveTesting.push(ver);
            }
            if (liveStable.length > 0 || liveTesting.length > 0) {
              const sortDesc = (arr) =>
                Array.from(new Set(arr)).sort((a, b) => compareVersions(b, a));
              mergedChannels = {
                stable: sortDesc([...liveStable, ...fallbackChannels.stable]),
                ...(platform.supportedChannels.includes('testing')
                  ? {
                      testing: sortDesc([...liveTesting, ...(fallbackChannels.testing || [])]),
                    }
                  : {}),
              };
              source = 'github';
              db.setCache(cacheKey, JSON.stringify(mergedChannels), 6 * 3600 * 1000);
            }
          }
        }
      } catch {
        // Graceful offline fallback
      }
    }

    return {
      target: targetId,
      channel: requestedChannel,
      defaultChannel: platform.defaultChannel,
      supportedChannels: platform.supportedChannels,
      minSupportedVersion: platform.minSupportedVersion,
      channels: mergedChannels,
      versions: pickForChannel(mergedChannels),
      source,
    };
  });

  app.get('/api/platforms', { preHandler: auth.requireAuth }, async () => {
    return { platforms: TARGET_PLATFORMS };
  });

  app.get('/api/overrides', { preHandler: auth.requireAuth }, async (request) => {
    const includeAnonymous =
      request.query?.includeAnonymous === 'true' || request.query?.includeAnonymous === '1';

    const rows = db.raw
      .prepare(
        `SELECT * FROM overrides WHERE owner_id IS NULL OR owner_id = ? ORDER BY created_at ASC`,
      )
      .all(request.user.id);

    const overrides = rows.map((row) => ({
      ...db.hydrateOverride(row),
      isAnonymous: false,
      canEdit: canModifyOwnedRow(request.user, row),
    }));

    if (includeAnonymous) {
      const nodes = db.listAccessibleNodes(request.user);
      for (const node of nodes) {
        for (const [target, rawSpec] of Object.entries(node.anonymousOverrides || {})) {
          const list = Array.isArray(rawSpec) ? rawSpec : [rawSpec];
          list.forEach((spec, idx) => {
            if (!spec) return;
            const suffix = list.length > 1 ? `#${idx + 1}` : '';
            overrides.push({
              id: `anon:node:${node.id}:${target}:${idx}`,
              name: `anon:${node.name}:${target}${suffix}`,
              target,
              format: spec.format || 'json',
              versionRange: '',
              sourceType: spec.sourceType || 'inline',
              remoteUrl: spec.remoteUrl || '',
              labels: node.labels || {},
              content: spec.content,
              isPrivate: node.isPrivate,
              isAnonymous: true,
              sourceNodeId: node.id,
              sourceNodeName: node.name,
              canEdit: false,
              createdAt: node.createdAt,
              updatedAt: node.updatedAt,
            });
          });
        }
      }
    }

    return { overrides };
  });

  app.post('/api/overrides', { preHandler: auth.requireAuth }, async (request, reply) => {
    const {
      name,
      target,
      format = 'json',
      versionRange = '',
      sourceType = 'inline',
      remoteUrl = '',
      cacheEnabled = true,
      cacheTtl = 300,
      cacheKey = '',
      labels = {},
      content,
      scope,
    } = request.body || {};

    const cleanName = String(name || '').trim();
    const cleanTarget = String(target || '').trim().toLowerCase();
    if (!cleanName) return reply.code(400).send({ error: 'Override name is required' });
    if (!isValidTargetPlatformId(cleanTarget)) {
      return reply.code(400).send({ error: 'Invalid target platform identifier' });
    }
    if (!['json', 'yaml', 'js'].includes(format)) {
      return reply.code(400).send({ error: 'format must be "json", "yaml", or "js"' });
    }
    if (sourceType !== 'inline' && sourceType !== 'remote') {
      return reply.code(400).send({ error: 'sourceType must be "inline" or "remote"' });
    }

    const cleanUrl = String(remoteUrl || '').trim();
    if (sourceType === 'remote' && !cleanUrl) {
      return reply.code(400).send({ error: 'remoteUrl is required for remote overrides' });
    }

    const encRes = validateAndEncryptOverride(db, format, content, sourceType);
    if (encRes.error) return reply.code(400).send({ error: encRes.error });

    const { cacheKey: internalCacheKey, cacheKeyPublic } = resolveCacheKeyPair(cacheKey, 'priv_ov');

    const labelRes = validateLabels(labels);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.errors.join('; ') });

    const ownerId = resolveOwnerId(request.user, scope);
    const id = crypto.randomUUID();
    const now = Date.now();
    const cleanLabels = labelRes.labels;

    db.raw
      .prepare(
        `INSERT INTO overrides
          (id, owner_id, name, target, format, version_range, source_type, remote_url, cache_enabled, cache_ttl, cache_key, cache_key_public, labels_json, encrypted_content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        ownerId,
        cleanName,
        cleanTarget,
        format,
        String(versionRange || '').trim(),
        sourceType,
        cleanUrl,
        cacheEnabled ? 1 : 0,
        parseBoundedInt(cacheTtl, 300, 10),
        internalCacheKey,
        cacheKeyPublic,
        JSON.stringify(cleanLabels),
        encRes.encrypted,
        now,
        now,
      );

    const row = db.raw.prepare(`SELECT * FROM overrides WHERE id = ?`).get(id);
    return reply
      .code(201)
      .send({ override: { ...db.hydrateOverride(row), isAnonymous: false, canEdit: true } });
  });

  app.put('/api/overrides/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM overrides WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Override not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to modify this override' });
    }

    const {
      name,
      target,
      format,
      versionRange,
      sourceType,
      remoteUrl,
      cacheEnabled,
      cacheTtl,
      cacheKey,
      labels,
      content,
    } = request.body || {};

    const cleanName = String(name || row.name).trim();
    const cleanTarget = String(target || row.target).trim().toLowerCase();
    const cleanFormat = format || row.format || 'json';
    const cleanVersionRange = versionRange !== undefined ? String(versionRange).trim() : row.version_range;
    const nextSourceType = sourceType || row.source_type || 'inline';
    const nextUrl = remoteUrl !== undefined ? String(remoteUrl).trim() : row.remote_url || '';
    const nextCacheEnabled = cacheEnabled !== undefined ? (cacheEnabled ? 1 : 0) : row.cache_enabled;
    const nextCacheTtl =
      cacheTtl !== undefined ? parseBoundedInt(cacheTtl, row.cache_ttl || 300, 10) : row.cache_ttl;
    const labelRes = resolveOptionalLabels(labels, row.labels_json);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.error });
    const nextLabels = labelRes.labelsJson;

    if (!isValidTargetPlatformId(cleanTarget)) {
      return reply.code(400).send({ error: 'Invalid target platform identifier' });
    }
    if (!['json', 'yaml', 'js'].includes(cleanFormat)) {
      return reply.code(400).send({ error: 'format must be "json", "yaml", or "js"' });
    }
    if (nextSourceType !== 'inline' && nextSourceType !== 'remote') {
      return reply.code(400).send({ error: 'sourceType must be "inline" or "remote"' });
    }
    if (nextSourceType === 'remote' && !nextUrl) {
      return reply.code(400).send({ error: 'remoteUrl is required for remote overrides' });
    }

    const { cacheKey: nextCacheKey, cacheKeyPublic: nextCacheKeyPublic } = resolveCacheKeyPair(
      cacheKey,
      'priv_ov',
      row,
    );

    const encRes = validateAndEncryptOverride(db, cleanFormat, content, nextSourceType);
    if (encRes.error) return reply.code(400).send({ error: encRes.error });

    db.raw
      .prepare(
        `UPDATE overrides
         SET name = ?, target = ?, format = ?, version_range = ?, source_type = ?, remote_url = ?,
             cache_enabled = ?, cache_ttl = ?, cache_key = ?, cache_key_public = ?, labels_json = ?,
             encrypted_content = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        cleanName,
        cleanTarget,
        cleanFormat,
        cleanVersionRange,
        nextSourceType,
        nextUrl,
        nextCacheEnabled,
        nextCacheTtl,
        nextCacheKey,
        nextCacheKeyPublic,
        nextLabels,
        encRes.encrypted,
        Date.now(),
        row.id,
      );

    if (row.cache_key) db.clearCache(row.cache_key);

    const updated = db.raw.prepare(`SELECT * FROM overrides WHERE id = ?`).get(row.id);
    return { override: { ...db.hydrateOverride(updated), isAnonymous: false, canEdit: true } };
  });

  app.delete('/api/overrides/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM overrides WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Override not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to delete this override' });
    }
    if (row.cache_key) db.clearCache(row.cache_key);
    db.raw.prepare(`DELETE FROM overrides WHERE id = ?`).run(row.id);
    return { ok: true };
  });
}
