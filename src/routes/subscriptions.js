import crypto from 'node:crypto';
import net from 'node:net';
import { validateLabels } from '@subscript/core';
import { generateRandomToken } from '../crypto/encryption.js';
import { executeScriptPipeline } from '../sandbox/runner.js';
import { isPrivateOrReservedIp, safeFetchText } from '../sandbox/ssrf.js';
import { resolveOptionalLabels, serializeFastifyRequest } from './helpers.js';

function parseSubscriptionLimits({ expiresAt, maxUses }) {
  const parsedExpires =
    expiresAt === null || expiresAt === '' || expiresAt === undefined ? null : Number(expiresAt);
  if (parsedExpires !== null && (Number.isNaN(parsedExpires) || parsedExpires <= 0)) {
    return { valid: false, error: 'Invalid expiration timestamp' };
  }
  const parsedMaxUses =
    maxUses === null || maxUses === '' || maxUses === undefined ? null : Number(maxUses);
  if (parsedMaxUses !== null && (!Number.isInteger(parsedMaxUses) || parsedMaxUses < 1)) {
    return { valid: false, error: 'Max uses must be a positive integer' };
  }
  return { valid: true, expiresAt: parsedExpires, maxUses: parsedMaxUses };
}

function formatLinkRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    pipelineId: row.pipeline_id || null,
    name: row.name,
    labels: JSON.parse(row.labels_json || '{}'),
    token: row.token,
    configValues: JSON.parse(row.config_values_json || '{}'),
    expiresAt: row.expires_at,
    maxUses: row.max_uses,
    usedCount: row.used_count,
    enabled: Boolean(row.enabled),
    securityAudit: Boolean(row.security_audit),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function resolveScriptsForLink(db, user, pipelineId) {
  if (pipelineId) {
    const accessible = db.listAccessiblePipelines(user);
    const found = accessible.find((p) => p.id === pipelineId && p.kind === 'request');
    if (found) return db.resolvePipelineScripts(found);
  }
  return db.listUserPipelineScripts(user.id).filter((s) => s.enabled);
}

export function registerSubscriptionRoutes(app, { db, auth, config, geoip = null }) {
  app.get('/api/subscriptions', { preHandler: auth.requireAuth }, async (request) => {
    const rows = db.raw
      .prepare(`SELECT * FROM subscription_links WHERE user_id = ? ORDER BY created_at DESC`)
      .all(request.user.id);
    return { links: rows.map(formatLinkRow) };
  });

  app.get('/api/subscriptions/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw
      .prepare(`SELECT * FROM subscription_links WHERE id = ? AND user_id = ?`)
      .get(request.params.id, request.user.id);
    if (!row) return reply.code(404).send({ error: 'Subscription link not found' });
    return { link: formatLinkRow(row) };
  });

  app.get('/api/subscriptions/:id/logs', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw
      .prepare(`SELECT id FROM subscription_links WHERE id = ? AND user_id = ?`)
      .get(request.params.id, request.user.id);
    if (!row) return reply.code(404).send({ error: 'Subscription link not found' });
    const limit = Number(request.query?.limit || 100);
    return { logs: db.listSubscriptionAccessLogs(row.id, limit) };
  });

  /**
   * Rotate subscription link token immediately to revoke leaked/stolen links.
   * Optionally resets `used_count` when `resetUsedCount: true` is passed.
   */
  app.post('/api/subscriptions/:id/reset-token', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw
      .prepare(`SELECT * FROM subscription_links WHERE id = ? AND user_id = ?`)
      .get(request.params.id, request.user.id);
    if (!row) return reply.code(404).send({ error: 'Subscription link not found' });

    const { resetUsedCount = false } = request.body || {};
    const newToken = generateRandomToken(24);
    const now = Date.now();
    if (resetUsedCount) {
      db.raw
        .prepare(`UPDATE subscription_links SET token = ?, used_count = 0, updated_at = ? WHERE id = ?`)
        .run(newToken, now, row.id);
    } else {
      db.raw
        .prepare(`UPDATE subscription_links SET token = ?, updated_at = ? WHERE id = ?`)
        .run(newToken, now, row.id);
    }
    const updated = db.raw.prepare(`SELECT * FROM subscription_links WHERE id = ?`).get(row.id);
    return { link: formatLinkRow(updated) };
  });

  /**
   * Resolve IP geolocation via `https://api.ip.sb/geoip/<ip>` with 24h SQLite cache.
   * Private/loopback IPs return a clean local-network descriptor without outbound requests.
   */
  app.get('/api/ip-geo', { preHandler: auth.requireAuth }, async (request, reply) => {
    const rawIp = String(request.query?.ip || '')
      .trim()
      .replace(/^::ffff:/, '');
    if (!rawIp || net.isIP(rawIp) === 0) {
      return reply.code(400).send({ error: 'Valid IP address is required' });
    }

    if (isPrivateOrReservedIp(rawIp)) {
      return {
        ip: rawIp,
        isPrivate: true,
        country: 'Local / Private',
        region: '',
        city: '',
        isp: '',
        organization: '',
        source: 'local',
      };
    }

    const cacheKey = `ip_geo:${rawIp}`;
    const cachedText = db.getCache(cacheKey);
    if (cachedText !== null) {
      try {
        return { ...JSON.parse(cachedText), source: 'cache' };
      } catch {
        // ignore corrupted cache
      }
    }

    try {
      const res = await safeFetchText(`https://api.ip.sb/geoip/${encodeURIComponent(rawIp)}`, {
        timeoutMs: 6000,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SubScript-Server/1.0',
        },
      });
      if (!res.ok) {
        return reply.code(502).send({ error: `IP geolocation service returned HTTP ${res.status}` });
      }
      const data = JSON.parse(res.text);
      const geo = {
        ip: data.ip || rawIp,
        isPrivate: false,
        country: data.country || '',
        countryCode: data.country_code || '',
        region: data.region || '',
        city: data.city || '',
        isp: data.isp || '',
        organization: data.organization || '',
        asn: data.asn || null,
        timezone: data.timezone || '',
      };
      db.setCache(cacheKey, JSON.stringify(geo), 24 * 3600 * 1000);

      return { ...geo, source: 'geoip' };
    } catch (err) {
      return reply.code(502).send({ error: `IP geolocation lookup failed: ${err.message}` });
    }
  });

  app.post('/api/subscriptions', { preHandler: auth.requireAuth }, async (request, reply) => {
    const {
      name,
      pipelineId = null,
      labels = {},
      configValues = {},
      expiresAt = null,
      maxUses = null,
      enabled = true,
      securityAudit = false,
    } = request.body || {};

    const cleanName = String(name || '').trim();
    if (!cleanName) return reply.code(400).send({ error: 'Subscription link name is required' });
    const labelRes = validateLabels(labels);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.errors.join('; ') });

    const limitsRes = parseSubscriptionLimits({ expiresAt, maxUses });
    if (!limitsRes.valid) return reply.code(400).send({ error: limitsRes.error });
    const parsedExpires = limitsRes.expiresAt;
    const parsedMaxUses = limitsRes.maxUses;

    let resolvedPipelineId = pipelineId || null;
    if (resolvedPipelineId) {
      const accessible = db.listAccessiblePipelines(request.user);
      if (!accessible.some((p) => p.id === resolvedPipelineId && p.kind === 'request')) {
        return reply.code(400).send({ error: 'Selected request pipeline is not accessible' });
      }
    }

    const id = crypto.randomUUID();
    const token = generateRandomToken(24);
    const now = Date.now();

    db.raw
      .prepare(
        `INSERT INTO subscription_links
          (id, user_id, pipeline_id, name, labels_json, token, config_values_json, expires_at, max_uses, used_count, enabled, security_audit, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      )
      .run(
        id,
        request.user.id,
        resolvedPipelineId,
        cleanName,
        JSON.stringify(labelRes.labels),
        token,
        JSON.stringify(configValues || {}),
        parsedExpires,
        parsedMaxUses,
        enabled ? 1 : 0,
        securityAudit ? 1 : 0,
        now,
        now,
      );

    const row = db.raw.prepare(`SELECT * FROM subscription_links WHERE id = ?`).get(id);
    return reply.code(201).send({ link: formatLinkRow(row) });
  });

  app.put('/api/subscriptions/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw
      .prepare(`SELECT * FROM subscription_links WHERE id = ? AND user_id = ?`)
      .get(request.params.id, request.user.id);
    if (!row) return reply.code(404).send({ error: 'Subscription link not found' });

    const { name, pipelineId, labels, configValues, expiresAt, maxUses, enabled, securityAudit } =
      request.body || {};
    const now = Date.now();

    const nextName = name !== undefined ? String(name).trim() : row.name;
    if (!nextName) return reply.code(400).send({ error: 'Subscription link name is required' });

    let nextPipelineId = row.pipeline_id;
    if (pipelineId !== undefined) {
      nextPipelineId = pipelineId || null;
      if (nextPipelineId) {
        const accessible = db.listAccessiblePipelines(request.user);
        if (!accessible.some((p) => p.id === nextPipelineId && p.kind === 'request')) {
          return reply.code(400).send({ error: 'Selected request pipeline is not accessible' });
        }
      }
    }

    const labelRes = resolveOptionalLabels(labels, row.labels_json);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.error });
    const nextLabels = labelRes.labelsJson;
    const nextConfig =
      configValues !== undefined ? JSON.stringify(configValues) : row.config_values_json;

    let nextExpires = row.expires_at;
    let nextMaxUses = row.max_uses;
    if (expiresAt !== undefined || maxUses !== undefined) {
      const limitsRes = parseSubscriptionLimits({
        expiresAt: expiresAt !== undefined ? expiresAt : row.expires_at,
        maxUses: maxUses !== undefined ? maxUses : row.max_uses,
      });
      if (!limitsRes.valid) return reply.code(400).send({ error: limitsRes.error });
      if (expiresAt !== undefined) nextExpires = limitsRes.expiresAt;
      if (maxUses !== undefined) nextMaxUses = limitsRes.maxUses;
    }
    const nextEnabled = enabled !== undefined ? (enabled ? 1 : 0) : row.enabled;
    const nextAudit = securityAudit !== undefined ? (securityAudit ? 1 : 0) : row.security_audit;

    db.raw
      .prepare(
        `UPDATE subscription_links
         SET name = ?, pipeline_id = ?, labels_json = ?, config_values_json = ?, expires_at = ?, max_uses = ?, enabled = ?, security_audit = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextName,
        nextPipelineId,
        nextLabels,
        nextConfig,
        nextExpires,
        nextMaxUses,
        nextEnabled,
        nextAudit,
        now,
        row.id,
      );

    const updated = db.raw.prepare(`SELECT * FROM subscription_links WHERE id = ?`).get(row.id);
    return { link: formatLinkRow(updated) };
  });

  app.delete('/api/subscriptions/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const res = db.raw
      .prepare(`DELETE FROM subscription_links WHERE id = ? AND user_id = ?`)
      .run(request.params.id, request.user.id);
    if (res.changes === 0) return reply.code(404).send({ error: 'Subscription link not found' });
    return { ok: true };
  });

  /**
   * Simulate full subscription HTTP execution for debugging WITHOUT incrementing `used_count` or access logs.
   */
  app.post('/api/subscriptions/:id/debug', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw
      .prepare(`SELECT * FROM subscription_links WHERE id = ? AND user_id = ?`)
      .get(request.params.id, request.user.id);
    if (!row) return reply.code(404).send({ error: 'Subscription link not found' });

    const {
      configValues,
      query = {},
      headers = {},
      userAgent = '',
      securityAudit = true,
      bypassCache = false,
    } = request.body || {};

    const scripts = resolveScriptsForLink(db, request.user, row.pipeline_id);
    if (scripts.length === 0) {
      return reply.code(400).send({ error: 'No enabled scripts configured in pipeline' });
    }

    const simulatedHeaders = {
      ...(userAgent ? { 'user-agent': String(userAgent) } : {}),
      ...headers,
    };
    const effectiveSavedConfig =
      configValues && typeof configValues === 'object'
        ? configValues
        : JSON.parse(row.config_values_json || '{}');

    const qs = new URLSearchParams(
      Object.entries(query || {}).map(([k, v]) => [k, String(v)]),
    ).toString();
    const simulatedUrl = `/sub/${row.token}${qs ? `?${qs}` : ''}`;
    const simulatedRequest = serializeFastifyRequest(request, {
      method: 'GET',
      url: simulatedUrl,
      originalUrl: simulatedUrl,
      query,
      headers: simulatedHeaders,
      params: { token: row.token },
    });

    const start = Date.now();
    try {
      const { response, audit } = await executeScriptPipeline({
        scripts,
        user: request.user,
        db,
        request: simulatedRequest,
        savedConfigValues: effectiveSavedConfig,
        options: {
          pipelineId: row.pipeline_id || '',
          memoryLimitMb: config.sandboxMemoryLimitMb,
          timeoutMs: config.sandboxTimeoutMs,
          securityAudit: Boolean(securityAudit),
          bypassCache: Boolean(bypassCache),
          allowUserPrivateDns: Boolean(config.allowUserPrivateDns),
          geoip,
        },
      });
      const bodyStr = String(response.body ?? '');

      return {
        request: {
          method: 'GET',
          url: simulatedUrl,
          ip: simulatedRequest.ip,
          query,
          headers: simulatedHeaders,
        },
        response: {
          statusCode: response.statusCode || 200,
          headers: response.headers || {},
          body: bodyStr,
          byteLength: Buffer.byteLength(bodyStr, 'utf8'),
        },
        audit,
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.get('/sub/:token', async (request, reply) => {
    db.syncExpiredUsers();
    const clientIp = String(request.ip || '').replace(/^::ffff:/, '');
    const clientUa = String(request.headers?.['user-agent'] || '');

    const row = db.raw
      .prepare(`SELECT * FROM subscription_links WHERE token = ?`)
      .get(request.params.token);
    if (!row) return reply.code(404).send({ error: 'Subscription link not found' });

    const logAccess = (statusCode) => {
      db.recordSubscriptionAccess({
        linkId: row.id,
        ip: clientIp,
        userAgent: clientUa,
        statusCode,
        query: request.query || {},
      });
    };

    if (!row.enabled) {
      logAccess(403);
      return reply.code(403).send({ error: 'Subscription link is disabled' });
    }
    if (row.expires_at !== null && row.expires_at <= Date.now()) {
      logAccess(410);
      return reply.code(410).send({ error: 'Subscription link has expired' });
    }

    const userRow = db.raw
      .prepare(`SELECT id, username, display_mode, archived_at FROM users WHERE id = ?`)
      .get(row.user_id);
    if (!userRow) return reply.code(404).send({ error: 'Link owner no longer exists' });
    if (userRow.archived_at !== null) {
      logAccess(403);
      return reply.code(403).send({ error: 'Account is archived' });
    }

    const updateRes = db.raw
      .prepare(
        `UPDATE subscription_links
         SET used_count = used_count + 1, updated_at = ?
         WHERE id = ? AND enabled = 1 AND (max_uses IS NULL OR used_count < max_uses)`,
      )
      .run(Date.now(), row.id);
    if (updateRes.changes === 0) {
      logAccess(410);
      return reply.code(410).send({ error: 'Subscription link usage limit reached' });
    }

    const isOwner = db.isUserOwner(userRow.id);
    const user = {
      id: userRow.id,
      username: userRow.username,
      isOwner,
      role: isOwner ? 'owner' : 'user',
      displayMode: userRow.display_mode,
    };

    const scripts = resolveScriptsForLink(db, user, row.pipeline_id);
    if (scripts.length === 0) {
      logAccess(400);
      return reply.code(400).send({ error: 'No enabled scripts configured for this subscription' });
    }

    try {
      const { response } = await executeScriptPipeline({
        scripts,
        user,
        db,
        request: serializeFastifyRequest(request),
        savedConfigValues: JSON.parse(row.config_values_json || '{}'),
        options: {
          pipelineId: row.pipeline_id || '',
          memoryLimitMb: config.sandboxMemoryLimitMb,
          timeoutMs: config.sandboxTimeoutMs,
          securityAudit: Boolean(row.security_audit),
          allowUserPrivateDns: Boolean(config.allowUserPrivateDns),
          geoip,
        },
      });

      const finalStatus = response.statusCode || 200;
      logAccess(finalStatus);
      for (const [k, v] of Object.entries(response.headers || {})) {
        reply.header(k, v);
      }
      return reply.code(finalStatus).send(response.body ?? '');
    } catch (err) {
      logAccess(500);
      return reply.code(500).send({ error: `Subscription generation failed: ${err.message}` });
    }
  });
}
