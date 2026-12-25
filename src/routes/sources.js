/**
 * Upstream Subscription Sources (`/api/sources`) routes:
 * - Modes: `auto` (scheduled backend pull), `manual_fetch` (on-demand pull / browser copy-paste),
 *   `manual_input` (decoupled manual content with optional reference URL).
 * - Optional HTTP/HTTPS/SOCKS4/SOCKS5 proxy per source (Owner allowed private/loopback proxy;
 *   non-owner restricted to public proxy unless `config.allowUserPrivateProxy` is enabled).
 * - Automatic format detection (`mihomo` | `sing-box` | `uri` | `internal`) with pinning once detected.
 * - On-demand live preview running built-in parser or `subscribe` script inside `isolated-vm`.
 */

import crypto from 'node:crypto';
import {
  SUBSCRIPTION_FORMATS,
  detectSubscriptionFormat,
  normalizeScriptBinding,
  toInternalNode,
  validateLabels,
} from '@subscript/core';
import { SUBSCRIPTION_SOURCE_MODES } from '../db/database.js';
import { fetchSubscriptionText, validateProxyUrl } from '../sandbox/proxyFetch.js';
import { executeSubscriptionSource } from '../sandbox/runner.js';
import {
  hashSubscriptionContent,
  refreshSubscriptionSource,
} from '../services/subscriptionScheduler.js';
import {
  canModifyOwnedRow,
  isOwnerUser,
  resolveOptionalLabels,
  resolveOwnerId,
} from './helpers.js';

function normalizeHeadersObj(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const key = String(k || '').trim();
    if (!key || v === undefined || v === null) continue;
    out[key] = String(v);
  }
  return out;
}

function validateFormatValue(rawFormat) {
  const fmt = String(rawFormat || '').trim().toLowerCase();
  if (!fmt) return { valid: true, format: '' };
  if (!SUBSCRIPTION_FORMATS.includes(fmt)) {
    return {
      valid: false,
      error: `format must be empty or one of: ${SUBSCRIPTION_FORMATS.join(', ')}`,
    };
  }
  return { valid: true, format: fmt };
}

export function registerSourceRoutes(app, { db, auth, config, sourceFetchImpl }) {
  app.get('/api/sources', { preHandler: auth.requireAuth }, async (request) => {
    const sources = db.listAccessibleSubscriptionSources(request.user, { includeSecrets: false }).map((s) => ({
      ...s,
      canEdit: canModifyOwnedRow(request.user, s),
    }));
    return { sources };
  });

  app.get('/api/sources/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw
      .prepare(`SELECT * FROM subscription_sources WHERE id = ?`)
      .get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Subscription source not found' });

    const accessible = db.listAccessibleSubscriptionSources(request.user, { includeSecrets: false });
    if (!accessible.some((s) => s.id === row.id)) {
      return reply.code(403).send({ error: 'Not allowed to access this subscription source' });
    }

    const canEdit = canModifyOwnedRow(request.user, row);
    const hydrated = db.hydrateSubscriptionSource(row, { includeSecrets: canEdit });
    return { source: { ...hydrated, canEdit } };
  });

  app.post('/api/sources/detect-format', { preHandler: auth.requireAuth }, async (request) => {
    const { content = '' } = request.body || {};
    const format = detectSubscriptionFormat(String(content || ''));
    return { format, detected: Boolean(format) };
  });

  app.post('/api/sources/fetch-draft', { preHandler: auth.requireAuth }, async (request, reply) => {
    const { url = '', proxyUrl = '', userAgent = '', headers = {} } = request.body || {};
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) return reply.code(400).send({ error: 'Subscription URL is required' });

    const allowPrivateProxy = Boolean(isOwnerUser(request.user) || config.allowUserPrivateProxy);
    const fetcher = sourceFetchImpl || fetchSubscriptionText;

    try {
      const res = await fetcher(cleanUrl, {
        proxyUrl: String(proxyUrl || '').trim(),
        allowPrivateProxy,
        userAgent: String(userAgent || '').trim(),
        headers: normalizeHeadersObj(headers),
        timeoutMs: 25000,
      });
      if (!res.ok) {
        return reply.code(502).send({
          error: `Upstream returned HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`,
          status: res.status,
        });
      }
      const detectedFormat = detectSubscriptionFormat(res.text);
      return {
        rawContent: res.text,
        fetchResponse: {
          status: res.status,
          statusText: res.statusText || '',
          ok: true,
          url: res.url || cleanUrl,
          headers: res.headers || {},
          fetchedAt: Date.now(),
        },
        detectedFormat,
        needsManualFormat: !detectedFormat,
      };
    } catch (err) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/sources', { preHandler: auth.requireAuth }, async (request, reply) => {
    const {
      name,
      mode = 'auto',
      url = '',
      proxyUrl = '',
      userAgent = '',
      headers = {},
      rawContent = '',
      fetchResponse = null,
      format = '',
      autoIntervalSec = 3600,
      scriptBinding = { mode: 'none' },
      cacheEnabled = true,
      cacheTtl = 300,
      labels = {},
      scope,
      fetchNow = false,
    } = request.body || {};

    const cleanName = String(name || '').trim();
    if (!cleanName) return reply.code(400).send({ error: 'Subscription source name is required' });
    if (!SUBSCRIPTION_SOURCE_MODES.includes(mode)) {
      return reply
        .code(400)
        .send({ error: `mode must be one of: ${SUBSCRIPTION_SOURCE_MODES.join(', ')}` });
    }

    const fmtRes = validateFormatValue(format);
    if (!fmtRes.valid) return reply.code(400).send({ error: fmtRes.error });

    const labelRes = validateLabels(labels);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.errors.join('; ') });

    const cleanUrl = String(url || '').trim();
    const cleanProxyUrl = String(proxyUrl || '').trim();
    if (mode === 'auto' && !cleanUrl) {
      return reply.code(400).send({ error: 'Subscription URL is required for auto-pull mode' });
    }

    const allowPrivateProxy = Boolean(isOwnerUser(request.user) || config.allowUserPrivateProxy);
    if (cleanProxyUrl) {
      try {
        await validateProxyUrl(cleanProxyUrl, { allowPrivateProxy });
      } catch (err) {
        return reply.code(400).send({ error: err.message });
      }
    }

    const cleanContent = String(rawContent || '');
    let pinnedFormat = fmtRes.format;
    if (!pinnedFormat && cleanContent.trim()) {
      pinnedFormat = detectSubscriptionFormat(cleanContent);
    }

    const ownerId = resolveOwnerId(request.user, scope);
    const id = crypto.randomUUID();
    const now = Date.now();
    const contentHash = cleanContent ? hashSubscriptionContent(cleanContent) : '';
    const contentUpdatedAt = cleanContent ? now : null;
    const cleanHeaders = normalizeHeadersObj(headers);
    const cleanBinding = normalizeScriptBinding(scriptBinding);
    const intervalSec = Math.max(60, Number(autoIntervalSec || 3600));
    const ttlSec = Math.max(10, Number(cacheTtl || 300));
    const normalizedFetchResp =
      fetchResponse && typeof fetchResponse === 'object' ? fetchResponse : null;

    const encryptedPayload = db.encryption.encryptJson({
      url: cleanUrl,
      proxyUrl: cleanProxyUrl,
      headers: cleanHeaders,
      rawContent: cleanContent,
      fetchResponse: normalizedFetchResp,
    });

    db.raw
      .prepare(
        `INSERT INTO subscription_sources
          (id, owner_id, name, labels_json, mode, format, auto_interval_sec, user_agent, script_binding_json,
           cache_enabled, cache_ttl, content_hash, last_fetched_at, last_fetch_status, last_fetch_error,
           content_updated_at, encrypted_payload, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        ownerId,
        cleanName,
        JSON.stringify(labelRes.labels),
        mode,
        pinnedFormat,
        intervalSec,
        String(userAgent || '').trim(),
        JSON.stringify(cleanBinding),
        cacheEnabled ? 1 : 0,
        ttlSec,
        contentHash,
        normalizedFetchResp?.fetchedAt || null,
        normalizedFetchResp ? 'ok' : 'idle',
        '',
        contentUpdatedAt,
        encryptedPayload,
        now,
        now,
      );

    if (fetchNow && cleanUrl) {
      try {
        const refreshed = await refreshSubscriptionSource(db, config, id, {
          fetchImpl: sourceFetchImpl,
        });
        return reply.code(201).send({
          source: { ...refreshed.source, canEdit: true },
          formatDetected: refreshed.formatDetected,
          needsManualFormat: refreshed.needsManualFormat,
        });
      } catch (err) {
        const row = db.raw.prepare(`SELECT * FROM subscription_sources WHERE id = ?`).get(id);
        return reply.code(201).send({
          source: { ...db.hydrateSubscriptionSource(row, { includeSecrets: true }), canEdit: true },
          fetchError: err.message,
        });
      }
    }

    const row = db.raw.prepare(`SELECT * FROM subscription_sources WHERE id = ?`).get(id);
    const hydrated = db.hydrateSubscriptionSource(row, { includeSecrets: true });
    return reply.code(201).send({
      source: { ...hydrated, canEdit: true },
      formatDetected: Boolean(hydrated.format),
      needsManualFormat: Boolean(cleanContent.trim()) && !hydrated.format,
    });
  });

  app.put('/api/sources/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw
      .prepare(`SELECT * FROM subscription_sources WHERE id = ?`)
      .get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Subscription source not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to modify this subscription source' });
    }

    const existing = db.hydrateSubscriptionSource(row, { includeSecrets: true });
    const {
      name,
      mode,
      url,
      proxyUrl,
      userAgent,
      headers,
      rawContent,
      fetchResponse,
      format,
      autoIntervalSec,
      scriptBinding,
      cacheEnabled,
      cacheTtl,
      labels,
    } = request.body || {};

    const cleanName = name !== undefined ? String(name).trim() : existing.name;
    if (!cleanName) return reply.code(400).send({ error: 'Subscription source name is required' });

    const nextMode = mode !== undefined ? mode : existing.mode;
    if (!SUBSCRIPTION_SOURCE_MODES.includes(nextMode)) {
      return reply
        .code(400)
        .send({ error: `mode must be one of: ${SUBSCRIPTION_SOURCE_MODES.join(', ')}` });
    }

    const labelRes = resolveOptionalLabels(labels, row.labels_json);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.error });

    const nextUrl = url !== undefined ? String(url).trim() : existing.url;
    if (nextMode === 'auto' && !nextUrl) {
      return reply.code(400).send({ error: 'Subscription URL is required for auto-pull mode' });
    }

    const nextProxyUrl = proxyUrl !== undefined ? String(proxyUrl).trim() : existing.proxyUrl;
    const allowPrivateProxy = Boolean(isOwnerUser(request.user) || config.allowUserPrivateProxy);
    if (nextProxyUrl) {
      try {
        await validateProxyUrl(nextProxyUrl, { allowPrivateProxy });
      } catch (err) {
        return reply.code(400).send({ error: err.message });
      }
    }

    const nextContent = rawContent !== undefined ? String(rawContent) : existing.rawContent;
    const contentChanged = nextContent !== existing.rawContent;
    const nextFetchResponse =
      fetchResponse !== undefined
        ? fetchResponse && typeof fetchResponse === 'object'
          ? fetchResponse
          : null
        : contentChanged && nextMode === 'manual_input'
          ? null
          : existing.fetchResponse;

    let nextFormat = existing.format;
    if (format !== undefined) {
      const fmtRes = validateFormatValue(format);
      if (!fmtRes.valid) return reply.code(400).send({ error: fmtRes.error });
      nextFormat = fmtRes.format;
    }
    if (!nextFormat && nextContent.trim()) {
      nextFormat = detectSubscriptionFormat(nextContent);
    }

    const nextHeaders = headers !== undefined ? normalizeHeadersObj(headers) : existing.headers;
    const nextUserAgent =
      userAgent !== undefined ? String(userAgent).trim() : existing.userAgent;
    const nextInterval =
      autoIntervalSec !== undefined
        ? Math.max(60, Number(autoIntervalSec || 3600))
        : existing.autoIntervalSec;
    const nextBinding =
      scriptBinding !== undefined ? normalizeScriptBinding(scriptBinding) : existing.scriptBinding;
    const nextCacheEnabled =
      cacheEnabled !== undefined ? (cacheEnabled ? 1 : 0) : row.cache_enabled;
    const nextCacheTtl =
      cacheTtl !== undefined ? Math.max(10, Number(cacheTtl || 300)) : existing.cacheTtl;

    const now = Date.now();
    const nextContentHash = nextContent ? hashSubscriptionContent(nextContent) : '';
    const nextContentUpdatedAt = contentChanged
      ? nextContent
        ? now
        : null
      : existing.contentUpdatedAt;

    const encryptedPayload = db.encryption.encryptJson({
      url: nextUrl,
      proxyUrl: nextProxyUrl,
      headers: nextHeaders,
      rawContent: nextContent,
      fetchResponse: nextFetchResponse,
    });

    db.raw
      .prepare(
        `UPDATE subscription_sources
         SET name = ?, labels_json = ?, mode = ?, format = ?, auto_interval_sec = ?, user_agent = ?,
             script_binding_json = ?, cache_enabled = ?, cache_ttl = ?, content_hash = ?,
             content_updated_at = ?, encrypted_payload = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        cleanName,
        labelRes.labelsJson,
        nextMode,
        nextFormat,
        nextInterval,
        nextUserAgent,
        JSON.stringify(nextBinding),
        nextCacheEnabled,
        nextCacheTtl,
        nextContentHash,
        nextContentUpdatedAt,
        encryptedPayload,
        now,
        row.id,
      );

    db.clearSubscriptionSourceCache(row.id);

    const updated = db.raw.prepare(`SELECT * FROM subscription_sources WHERE id = ?`).get(row.id);
    const hydrated = db.hydrateSubscriptionSource(updated, { includeSecrets: true });
    return {
      source: { ...hydrated, canEdit: true },
      formatDetected: Boolean(hydrated.format),
      needsManualFormat: Boolean(nextContent.trim()) && !hydrated.format,
    };
  });

  app.delete('/api/sources/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw
      .prepare(`SELECT * FROM subscription_sources WHERE id = ?`)
      .get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Subscription source not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to delete this subscription source' });
    }
    db.clearSubscriptionSourceCache(row.id);
    db.raw.prepare(`DELETE FROM subscription_sources WHERE id = ?`).run(row.id);
    return { ok: true };
  });

  app.post('/api/sources/:id/fetch', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw
      .prepare(`SELECT * FROM subscription_sources WHERE id = ?`)
      .get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Subscription source not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to refresh this subscription source' });
    }
    try {
      const result = await refreshSubscriptionSource(db, config, row.id, {
        redetectFormat: Boolean(request.body?.redetectFormat),
        fetchImpl: sourceFetchImpl,
      });
      return {
        source: { ...result.source, canEdit: true },
        formatDetected: result.formatDetected,
        needsManualFormat: result.needsManualFormat,
      };
    } catch (err) {
      return reply.code(400).send({ error: err.message });
    }
  });

  /**
   * Live-preview parsed internal nodes for a saved subscription source OR an unsaved draft.
   */
  app.post('/api/sources/preview', { preHandler: auth.requireAuth }, async (request, reply) => {
    const {
      sourceId = '',
      name = 'Preview',
      mode = 'manual_input',
      format = '',
      rawContent,
      fetchResponse,
      scriptBinding,
      labels,
      userAgent = '',
      bypassCache = true,
    } = request.body || {};

    let effectiveSource = null;
    if (sourceId) {
      const row = db.raw.prepare(`SELECT * FROM subscription_sources WHERE id = ?`).get(sourceId);
      if (!row) return reply.code(404).send({ error: 'Subscription source not found' });
      const accessible = db.listAccessibleSubscriptionSources(request.user, { includeSecrets: false });
      if (!accessible.some((s) => s.id === row.id)) {
        return reply.code(403).send({ error: 'Not allowed to preview this subscription source' });
      }
      const saved = db.hydrateSubscriptionSource(row, { includeSecrets: true });
      const canEdit = canModifyOwnedRow(request.user, row);
      effectiveSource = {
        ...saved,
        ...(canEdit && name !== undefined ? { name: String(name || saved.name) } : {}),
        ...(canEdit && format !== undefined ? { format: String(format || '') } : {}),
        ...(canEdit && rawContent !== undefined ? { rawContent: String(rawContent || '') } : {}),
        ...(canEdit && fetchResponse !== undefined ? { fetchResponse: fetchResponse ?? null } : {}),
        ...(canEdit && scriptBinding !== undefined
          ? { scriptBinding: normalizeScriptBinding(scriptBinding) }
          : {}),
        ...(canEdit && labels !== undefined ? { labels } : {}),
      };
    } else {
      const contentStr = String(rawContent || '');
      const detected = format ? String(format) : detectSubscriptionFormat(contentStr);
      effectiveSource = {
        id: '',
        ownerId: isOwnerUser(request.user) ? null : request.user.id,
        isPrivate: !isOwnerUser(request.user),
        name: String(name || 'Preview'),
        mode,
        format: detected,
        rawContent: contentStr,
        fetchResponse: fetchResponse && typeof fetchResponse === 'object' ? fetchResponse : null,
        scriptBinding: normalizeScriptBinding(scriptBinding),
        labels: labels && typeof labels === 'object' ? labels : {},
        cacheEnabled: false,
      };
    }

    const start = Date.now();
    const audit = { enabled: true, permissions: [], accessedUrls: [], logs: [], executedScripts: [] };
    try {
      const result = await executeSubscriptionSource({
        source: effectiveSource,
        user: request.user,
        db,
        request: {
          query: {},
          headers: userAgent ? { 'user-agent': String(userAgent) } : {},
        },
        audit,
        options: {
          memoryLimitMb: config.sandboxMemoryLimitMb,
          timeoutMs: config.sandboxTimeoutMs,
          bypassCache: Boolean(bypassCache),
          skipCache: !sourceId || rawContent !== undefined || scriptBinding !== undefined,
        },
      });
      return {
        nodes: result.nodes.map(toInternalNode),
        warnings: result.warnings || [],
        logs: audit.logs,
        fromCache: Boolean(result.fromCache),
        detectedFormat:
          effectiveSource.format || detectSubscriptionFormat(effectiveSource.rawContent || ''),
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return reply.code(400).send({
        error: err.message,
        logs: audit.logs,
        durationMs: Date.now() - start,
      });
    }
  });
}
