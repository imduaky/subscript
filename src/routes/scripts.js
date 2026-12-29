import crypto from 'node:crypto';
import { validateLabels } from '@subscript/core';
import { SCRIPT_TYPES } from '../db/database.js';
import {
  inspectScriptConfigure,
  executeScriptPipeline,
  executeNodeGroupPipeline,
  previewNodeScript,
  previewOverrideScript,
} from '../sandbox/runner.js';
import { resolveScriptSource } from '../sandbox/remoteScript.js';
import {
  isOwnerUser,
  canModifyOwnedRow,
  parseBoundedInt,
  resolveOwnerId,
  resolveOptionalLabels,
  resolveCacheKeyPair,
  serializeFastifyRequest,
} from './helpers.js';

export function registerScriptRoutes(app, { db, auth, config, geoip = null }) {
  app.get('/api/scripts', { preHandler: auth.requireAuth }, async (request) => {
    const includeAnonymous =
      request.query?.includeAnonymous === 'true' || request.query?.includeAnonymous === '1';
    const typeFilter = String(request.query?.scriptType || '').trim();
    const isOwner = isOwnerUser(request.user);

    const rows = db.raw
      .prepare(`SELECT * FROM scripts WHERE owner_id IS NULL OR owner_id = ? ORDER BY created_at ASC`)
      .all(request.user.id);

    let visibleRows = rows;
    if (!isOwner) {
      const pipelines = db.listAccessiblePipelines(request.user);
      const allowedGlobalIds = new Set();
      for (const p of pipelines) {
        for (const step of p.steps || []) allowedGlobalIds.add(step.scriptId);
      }
      visibleRows = rows.filter(
        (r) =>
          r.owner_id === request.user.id ||
          r.script_type === 'node_group' ||
          r.script_type === 'node' ||
          r.script_type === 'subscribe' ||
          allowedGlobalIds.has(r.id),
      );
    }

    if (typeFilter && SCRIPT_TYPES.includes(typeFilter)) {
      visibleRows = visibleRows.filter((r) => (r.script_type || 'request') === typeFilter);
    }

    const scripts = [];
    for (const r of visibleRows) {
      const hydrated = db.hydrateScript(r);
      let configureSchema = {};
      let schemaError = null;
      if (hydrated.scriptType === 'request') {
        try {
          const src = await resolveScriptSource(hydrated, db, { timeoutMs: 5000 });
          configureSchema = await inspectScriptConfigure(src, {
            memoryLimitMb: config.sandboxMemoryLimitMb,
            timeoutMs: 5000,
          });
        } catch (err) {
          schemaError = err.message;
        }
      }
      scripts.push({
        ...hydrated,
        isAnonymous: false,
        canEdit: canModifyOwnedRow(request.user, r),
        configureSchema,
        schemaError,
      });
    }

    if (includeAnonymous) {
      if (!typeFilter || typeFilter === 'node_group') {
        const groups = db.listAccessibleGroups(request.user);
        for (const g of groups) {
          if (g.scriptBinding?.mode === 'anonymous' && g.scriptBinding.anonymousCode?.trim()) {
            scripts.push({
              id: `anon:group:${g.id}`,
              name: `anon:group:${g.name}`,
              scriptType: 'node_group',
              description: `Anonymous filter script bound to NodeGroup "${g.name}"`,
              labels: g.labels || {},
              sourceType: 'inline',
              code: g.scriptBinding.anonymousCode,
              isPrivate: g.isPrivate,
              isAnonymous: true,
              canEdit: false,
              configureSchema: {},
              createdAt: g.createdAt,
              updatedAt: g.updatedAt,
            });
          }
        }
      }
      if (!typeFilter || typeFilter === 'node') {
        const nodes = db.listAccessibleNodes(request.user);
        for (const n of nodes) {
          if (n.scriptBinding?.mode === 'anonymous' && n.scriptBinding.anonymousCode?.trim()) {
            scripts.push({
              id: `anon:node:script:${n.id}`,
              name: `anon:node:${n.name}`,
              scriptType: 'node',
              description: `Anonymous node script bound to Node "${n.name}"`,
              labels: n.labels || {},
              sourceType: 'inline',
              code: n.scriptBinding.anonymousCode,
              isPrivate: n.isPrivate,
              isAnonymous: true,
              canEdit: false,
              configureSchema: {},
              createdAt: n.createdAt,
              updatedAt: n.updatedAt,
            });
          }
        }
      }
      if (!typeFilter || typeFilter === 'subscribe') {
        const sources = db.listAccessibleSubscriptionSources(request.user);
        for (const s of sources) {
          if (s.scriptBinding?.mode === 'anonymous' && s.scriptBinding.anonymousCode?.trim()) {
            scripts.push({
              id: `anon:source:script:${s.id}`,
              name: `anon:source:${s.name}`,
              scriptType: 'subscribe',
              description: `Anonymous subscribe script bound to Source "${s.name}"`,
              labels: s.labels || {},
              sourceType: 'inline',
              code: s.scriptBinding.anonymousCode,
              isPrivate: s.isPrivate,
              isAnonymous: true,
              canEdit: false,
              configureSchema: {},
              createdAt: s.createdAt,
              updatedAt: s.updatedAt,
            });
          }
        }
      }
    }

    return { scripts };
  });

  app.post('/api/scripts', { preHandler: auth.requireAuth }, async (request, reply) => {
    const {
      name,
      scriptType = 'request',
      description = '',
      labels = {},
      sourceType = 'inline',
      code = '',
      remoteUrl = '',
      cacheEnabled = true,
      cacheTtl = 300,
      cacheKey = '',
      scope,
    } = request.body || {};

    const cleanName = String(name || '').trim();
    if (!cleanName) return reply.code(400).send({ error: 'Script name is required' });
    if (!SCRIPT_TYPES.includes(scriptType)) {
      return reply.code(400).send({ error: `scriptType must be one of: ${SCRIPT_TYPES.join(', ')}` });
    }
    const labelRes = validateLabels(labels);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.errors.join('; ') });
    if (sourceType !== 'inline' && sourceType !== 'remote') {
      return reply.code(400).send({ error: 'sourceType must be "inline" or "remote"' });
    }

    const cleanCode = String(code || '');
    const cleanUrl = String(remoteUrl || '').trim();
    if (sourceType === 'inline' && !cleanCode.trim()) {
      return reply.code(400).send({ error: 'Script code is required for inline scripts' });
    }
    if (sourceType === 'remote' && !cleanUrl) {
      return reply.code(400).send({ error: 'remoteUrl is required for remote scripts' });
    }

    const { cacheKey: internalCacheKey, cacheKeyPublic } = resolveCacheKeyPair(cacheKey, 'priv');

    let configureSchema = {};
    if (sourceType === 'inline' && scriptType === 'request') {
      try {
        configureSchema = await inspectScriptConfigure(cleanCode, {
          memoryLimitMb: config.sandboxMemoryLimitMb,
          timeoutMs: 5000,
        });
      } catch (err) {
        return reply.code(400).send({ error: `Script validation failed: ${err.message}` });
      }
    }

    const ownerId = resolveOwnerId(request.user, scope);
    const id = crypto.randomUUID();
    const now = Date.now();

    db.raw
      .prepare(
        `INSERT INTO scripts
          (id, owner_id, name, script_type, description, labels_json, source_type, code, remote_url, cache_enabled, cache_ttl, cache_key, cache_key_public, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        ownerId,
        cleanName,
        scriptType,
        String(description),
        JSON.stringify(labelRes.labels),
        sourceType,
        cleanCode,
        cleanUrl,
        cacheEnabled ? 1 : 0,
        parseBoundedInt(cacheTtl, 300, 10),
        internalCacheKey,
        cacheKeyPublic,
        now,
        now,
      );

    const row = db.raw.prepare(`SELECT * FROM scripts WHERE id = ?`).get(id);
    return reply.code(201).send({
      script: {
        ...db.hydrateScript(row),
        isAnonymous: false,
        canEdit: true,
        configureSchema,
      },
    });
  });

  app.put('/api/scripts/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM scripts WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Script not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to modify this script' });
    }

    const {
      name,
      scriptType,
      description,
      labels,
      sourceType,
      code,
      remoteUrl,
      cacheEnabled,
      cacheTtl,
      cacheKey,
    } = request.body || {};

    const cleanName = String(name ?? row.name).trim();
    const nextScriptType = scriptType || row.script_type || 'request';
    if (!SCRIPT_TYPES.includes(nextScriptType)) {
      return reply.code(400).send({ error: `scriptType must be one of: ${SCRIPT_TYPES.join(', ')}` });
    }
    const cleanDesc = String(description ?? row.description);
    const labelRes = resolveOptionalLabels(labels, row.labels_json);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.error });
    const nextLabels = labelRes.labelsJson;
    const nextSourceType = sourceType || row.source_type || 'inline';
    const nextCode = code !== undefined ? String(code) : row.code;
    const nextUrl = remoteUrl !== undefined ? String(remoteUrl).trim() : row.remote_url;
    const nextCacheEnabled = cacheEnabled !== undefined ? (cacheEnabled ? 1 : 0) : row.cache_enabled;
    const nextCacheTtl =
      cacheTtl !== undefined ? parseBoundedInt(cacheTtl, row.cache_ttl || 300, 10) : row.cache_ttl;

    const { cacheKey: nextCacheKey, cacheKeyPublic: nextCacheKeyPublic } = resolveCacheKeyPair(
      cacheKey,
      'priv',
      row,
    );

    let configureSchema = {};
    if (nextSourceType === 'inline' && nextScriptType === 'request') {
      try {
        configureSchema = await inspectScriptConfigure(nextCode, {
          memoryLimitMb: config.sandboxMemoryLimitMb,
          timeoutMs: 5000,
        });
      } catch (err) {
        return reply.code(400).send({ error: `Script validation failed: ${err.message}` });
      }
    }

    db.raw
      .prepare(
        `UPDATE scripts
         SET name = ?, script_type = ?, description = ?, labels_json = ?, source_type = ?, code = ?, remote_url = ?,
             cache_enabled = ?, cache_ttl = ?, cache_key = ?, cache_key_public = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        cleanName,
        nextScriptType,
        cleanDesc,
        nextLabels,
        nextSourceType,
        nextCode,
        nextUrl,
        nextCacheEnabled,
        nextCacheTtl,
        nextCacheKey,
        nextCacheKeyPublic,
        Date.now(),
        row.id,
      );

    if (row.cache_key) db.clearCache(row.cache_key);

    const updated = db.raw.prepare(`SELECT * FROM scripts WHERE id = ?`).get(row.id);
    return {
      script: {
        ...db.hydrateScript(updated),
        isAnonymous: false,
        canEdit: true,
        configureSchema,
      },
    };
  });

  app.delete('/api/scripts/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM scripts WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Script not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to delete this script' });
    }
    if (row.cache_key) db.clearCache(row.cache_key);
    db.raw.prepare(`DELETE FROM scripts WHERE id = ?`).run(row.id);
    return { ok: true };
  });

  app.post('/api/scripts/test', { preHandler: auth.requireAuth }, async (request, reply) => {
    const {
      code,
      scriptId,
      pipelineId,
      configValues = {},
      query = {},
      headers = {},
      securityAudit = config.defaultSecurityAudit,
    } = request.body || {};

    let pipeline = null;
    if (typeof code === 'string' && code.trim()) {
      pipeline = db.synthesizeExecutablePipeline(
        { mode: 'anonymous', anonymousCode: code },
        {
          kind: 'request',
          user: request.user,
          ownerId: isOwnerUser(request.user) ? null : request.user.id,
          namePrefix: 'draft-test',
        },
      );
    } else if (pipelineId) {
      pipeline = db.synthesizeExecutablePipeline(
        { mode: 'pipeline', pipelineId },
        { kind: 'request', user: request.user },
      );
      if (!pipeline) {
        return reply.code(403).send({ error: 'Pipeline not found or not accessible' });
      }
    } else if (scriptId) {
      pipeline = db.synthesizeExecutablePipeline(
        { mode: 'script', scriptId },
        { kind: 'request', user: request.user },
      );
      if (!pipeline) {
        return reply.code(403).send({ error: 'Script not found or not accessible' });
      }
    }

    const scriptsToRun = pipeline
      ? db.resolvePipelineScripts(pipeline)
      : db.listUserPipelineScripts(request.user.id).filter((s) => s.enabled);

    if (scriptsToRun.length === 0) {
      return reply.code(400).send({ error: 'No enabled scripts to test' });
    }

    try {
      return await executeScriptPipeline({
        scripts: scriptsToRun,
        user: request.user,
        db,
        request: serializeFastifyRequest(request, {
          query,
          headers: { 'user-agent': request.headers['user-agent'] || '', ...headers },
        }),
        savedConfigValues: configValues,
        options: {
          pipelineId: pipeline?.id || pipelineId || '',
          memoryLimitMb: config.sandboxMemoryLimitMb,
          timeoutMs: config.sandboxTimeoutMs,
          securityAudit: Boolean(securityAudit),
          allowUserPrivateDns: Boolean(config.allowUserPrivateDns),
          geoip,
        },
      });
    } catch (err) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/scripts/preview-inline', { preHandler: auth.requireAuth }, async (request, reply) => {
    const {
      kind = 'node',
      code = '',
      node = null,
      group = null,
      nodes = [],
      targetPlatform = 'sing-box',
      version = '',
    } = request.body || {};

    if (!String(code || '').trim()) {
      return reply.code(400).send({ error: 'Script code is required' });
    }

    const start = Date.now();
    try {
      if (kind === 'node') {
        if (!node || typeof node !== 'object') {
          return reply.code(400).send({ error: 'Sample node is required for node script preview' });
        }
        const res = await previewNodeScript({
          code,
          node,
          targetPlatform,
          version,
          user: request.user,
          db,
          options: {
            memoryLimitMb: config.sandboxMemoryLimitMb,
            timeoutMs: Math.min(config.sandboxTimeoutMs, 10000),
            allowUserPrivateDns: Boolean(config.allowUserPrivateDns),
            geoip,
          },
        });
        return { ...res, durationMs: Date.now() - start };
      }

      if (kind === 'node_group') {
        const audit = { enabled: true, permissions: [], accessedUrls: [], logs: [], executedScripts: [] };
        const pipe = db.synthesizeExecutablePipeline(
          { mode: 'anonymous', anonymousCode: code },
          {
            kind: 'node_group',
            user: request.user,
            ownerId: isOwnerUser(request.user) ? null : request.user.id,
            namePrefix: 'preview-group',
          },
        );
        const filtered = await executeNodeGroupPipeline({
          pipeline: pipe,
          group: group || { id: 'preview', name: 'Preview', labels: {} },
          memberNodes: Array.isArray(nodes) ? nodes : [],
          user: request.user,
          db,
          audit,
          options: {
            memoryLimitMb: config.sandboxMemoryLimitMb,
            timeoutMs: Math.min(config.sandboxTimeoutMs, 10000),
            allowUserPrivateDns: Boolean(config.allowUserPrivateDns),
            geoip,
          },
        });
        return { nodes: filtered, logs: audit.logs, durationMs: Date.now() - start };
      }

      if (kind === 'override') {
        if (!node || typeof node !== 'object') {
          return reply.code(400).send({ error: 'Sample node is required for override preview' });
        }
        const res = await previewOverrideScript({
          code,
          node,
          targetPlatform,
          version,
          groups: db.listAccessibleGroups(request.user),
          user: request.user,
          db,
          options: {
            memoryLimitMb: config.sandboxMemoryLimitMb,
            timeoutMs: Math.min(config.sandboxTimeoutMs, 10000),
            allowUserPrivateDns: Boolean(config.allowUserPrivateDns),
            geoip,
          },
        });
        return { ...res, durationMs: Date.now() - start };
      }

      return reply.code(400).send({ error: `Unsupported preview kind: ${kind}` });
    } catch (err) {
      return reply.code(400).send({ error: err.message, durationMs: Date.now() - start });
    }
  });

  app.post('/api/cache/refresh', { preHandler: auth.requireAuth }, async (request, reply) => {
    const cleanKey = String(request.body?.cacheKey || '').trim();
    if (!isOwnerUser(request.user)) {
      if (!cleanKey) {
        return reply.code(403).send({ error: 'Only administrators can clear the entire cache' });
      }
      const userPrefix = `${request.user.id}:`;
      const ownScript = db.raw
        .prepare(`SELECT id FROM scripts WHERE owner_id = ? AND cache_key = ? LIMIT 1`)
        .get(request.user.id, cleanKey);
      const ownOverride = db.raw
        .prepare(`SELECT id FROM overrides WHERE owner_id = ? AND cache_key = ? LIMIT 1`)
        .get(request.user.id, cleanKey);
      if (!cleanKey.startsWith(userPrefix) && !ownScript && !ownOverride) {
        return reply.code(403).send({ error: 'Not allowed to clear this cache key' });
      }
    }
    const cleared = db.clearCache(cleanKey);
    return { ok: true, cleared };
  });
}
