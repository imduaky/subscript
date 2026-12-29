/**
 * Standalone Pipeline resource routes.
 * Supports four mutually exclusive Pipeline kinds:
 *   - `request`: ordered named `request` scripts for UserGroups & Subscription Links.
 *   - `node_group`: ordered named `node_group` filter scripts for NodeGroups.
 *   - `node`: ordered named `node` scripts for Single Nodes.
 *   - `override`: ordered named Overrides (`overrides` table) for Nodes & NodeGroups.
 * Anonymous overrides/scripts are strictly rejected from named Pipelines.
 */

import crypto from 'node:crypto';
import { validateLabels } from '@subscript/core';
import { PIPELINE_KINDS } from '../db/database.js';
import { inspectScriptConfigure, executeScriptPipeline } from '../sandbox/runner.js';
import { resolveScriptSource } from '../sandbox/remoteScript.js';
import {
  canModifyOwnedRow,
  isOwnerUser,
  resolveOwnerId,
  resolveOptionalLabels,
  serializeFastifyRequest,
} from './helpers.js';

async function inspectPipelineScriptsSchema(scripts, db, config) {
  const result = [];
  for (const s of scripts) {
    let configureSchema = {};
    let schemaError = null;
    try {
      const code = await resolveScriptSource(s, db, { timeoutMs: 5000 });
      configureSchema = await inspectScriptConfigure(code, {
        memoryLimitMb: config.sandboxMemoryLimitMb,
        timeoutMs: 5000,
      });
    } catch (err) {
      schemaError = err.message;
    }
    result.push({
      id: s.id,
      name: s.name,
      scriptType: s.scriptType,
      description: s.description,
      sourceType: s.sourceType,
      isPrivate: s.isPrivate,
      enabled: s.enabled !== false,
      configureSchema,
      schemaError,
    });
  }
  return result;
}

function validatePipelineSteps(db, user, kind, steps) {
  if (!Array.isArray(steps)) {
    return { valid: false, error: 'steps must be an array' };
  }
  const normalized = [];
  const isOwner = isOwnerUser(user);
  const checkOverride = db.raw.prepare(`SELECT id, owner_id FROM overrides WHERE id = ?`);
  const checkScript = db.raw.prepare(`SELECT id, owner_id, script_type FROM scripts WHERE id = ?`);

  for (const s of steps) {
    const refId = String(s?.scriptId || s?.overrideId || s?.id || '').trim();
    if (!refId) continue;
    if (refId.startsWith('anon:')) {
      return {
        valid: false,
        error: 'Pipelines cannot contain anonymous overrides or anonymous scripts',
      };
    }

    if (kind === 'override') {
      const found = checkOverride.get(refId);
      if (!found || (found.owner_id !== null && found.owner_id !== user.id && !isOwner)) {
        return {
          valid: false,
          error: `Override "${refId}" not found or not accessible`,
        };
      }
    } else {
      const found = checkScript.get(refId);
      if (!found || !db.isScriptAccessible(user, found)) {
        return {
          valid: false,
          error: `Script "${refId}" not found or not accessible`,
        };
      }
      if ((found.script_type || 'request') !== kind) {
        return {
          valid: false,
          error: `Script "${refId}" has type "${found.script_type || 'request'}", which does not match Pipeline kind "${kind}"`,
        };
      }
    }
    normalized.push({ scriptId: refId, enabled: s.enabled !== false });
  }
  return { valid: true, steps: normalized };
}

export function registerPipelineRoutes(app, { db, auth, config, geoip = null }) {
  app.get('/api/pipelines', { preHandler: auth.requireAuth }, async (request) => {
    const kindFilter = request.query?.kind;
    let pipelines = db.listAccessiblePipelines(request.user);
    if (kindFilter && PIPELINE_KINDS.includes(kindFilter)) {
      pipelines = pipelines.filter((p) => p.kind === kindFilter);
    }
    const enriched = [];
    for (const p of pipelines) {
      if (p.kind === 'request') {
        const resolvedScripts = db.resolvePipelineScripts(p);
        const scriptsMeta = await inspectPipelineScriptsSchema(resolvedScripts, db, config);
        enriched.push({ ...p, scriptsMeta });
      } else {
        enriched.push({ ...p, scriptsMeta: [] });
      }
    }
    return { pipelines: enriched };
  });

  app.post('/api/pipelines', { preHandler: auth.requireAuth }, async (request, reply) => {
    const {
      name,
      kind = 'request',
      description = '',
      labels = {},
      steps = [],
      scope,
    } = request.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) return reply.code(400).send({ error: 'Pipeline name is required' });
    if (!PIPELINE_KINDS.includes(kind)) {
      return reply
        .code(400)
        .send({ error: `Pipeline kind must be one of: ${PIPELINE_KINDS.join(', ')}` });
    }

    const labelRes = validateLabels(labels);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.errors.join('; ') });

    const stepRes = validatePipelineSteps(db, request.user, kind, steps);
    if (!stepRes.valid) return reply.code(400).send({ error: stepRes.error });

    const ownerId = resolveOwnerId(request.user, scope);
    const id = crypto.randomUUID();
    const now = Date.now();

    db.raw
      .prepare(
        `INSERT INTO pipelines (id, owner_id, name, kind, description, labels_json, steps_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        ownerId,
        cleanName,
        kind,
        String(description),
        JSON.stringify(labelRes.labels),
        JSON.stringify(stepRes.steps),
        now,
        now,
      );

    const row = db.raw.prepare(`SELECT * FROM pipelines WHERE id = ?`).get(id);
    const hydrated = db.hydratePipeline(row);
    const scriptsMeta =
      hydrated.kind === 'request'
        ? await inspectPipelineScriptsSchema(db.resolvePipelineScripts(hydrated), db, config)
        : [];
    return reply.code(201).send({ pipeline: { ...hydrated, canEdit: true, scriptsMeta } });
  });

  app.put('/api/pipelines/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM pipelines WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Pipeline not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to modify this pipeline' });
    }

    const { name, kind, description, labels, steps } = request.body || {};
    const cleanName = String(name ?? row.name).trim();
    if (!cleanName) return reply.code(400).send({ error: 'Pipeline name is required' });
    const nextKind = kind || row.kind || 'request';
    if (!PIPELINE_KINDS.includes(nextKind)) {
      return reply
        .code(400)
        .send({ error: `Pipeline kind must be one of: ${PIPELINE_KINDS.join(', ')}` });
    }

    const labelRes = resolveOptionalLabels(labels, row.labels_json);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.error });

    const rawSteps = Array.isArray(steps) ? steps : JSON.parse(row.steps_json || '[]');
    const stepRes = validatePipelineSteps(db, request.user, nextKind, rawSteps);
    if (!stepRes.valid) return reply.code(400).send({ error: stepRes.error });

    const cleanDesc = String(description ?? row.description);
    const nextLabels = labelRes.labelsJson;

    db.raw
      .prepare(
        `UPDATE pipelines SET name = ?, kind = ?, description = ?, labels_json = ?, steps_json = ?, updated_at = ? WHERE id = ?`,
      )
      .run(cleanName, nextKind, cleanDesc, nextLabels, JSON.stringify(stepRes.steps), Date.now(), row.id);

    const updated = db.raw.prepare(`SELECT * FROM pipelines WHERE id = ?`).get(row.id);
    const hydrated = db.hydratePipeline(updated);
    const scriptsMeta =
      hydrated.kind === 'request'
        ? await inspectPipelineScriptsSchema(db.resolvePipelineScripts(hydrated), db, config)
        : [];
    return { pipeline: { ...hydrated, canEdit: true, scriptsMeta } };
  });

  app.delete('/api/pipelines/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM pipelines WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Pipeline not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to delete this pipeline' });
    }
    db.raw.prepare(`DELETE FROM pipelines WHERE id = ?`).run(row.id);
    return { ok: true };
  });

  app.post('/api/pipelines/preview-schema', { preHandler: auth.requireAuth }, async (request, reply) => {
    const { pipelineId, steps } = request.body || {};
    let scriptRecords = [];

    if (pipelineId) {
      const accessible = db.listAccessiblePipelines(request.user);
      const found = accessible.find((p) => p.id === pipelineId);
      if (!found) return reply.code(404).send({ error: 'Pipeline not found' });
      scriptRecords = db.resolvePipelineScripts(found);
    } else if (Array.isArray(steps)) {
      const stmt = db.raw.prepare(`SELECT * FROM scripts WHERE id = ?`);
      for (const st of steps) {
        if (st.enabled === false) continue;
        const r = stmt.get(String(st.scriptId || st.id || ''));
        if (r && db.isScriptAccessible(request.user, r)) {
          scriptRecords.push({ ...db.hydrateScript(r), enabled: true });
        }
      }
    }

    const scriptsMeta = await inspectPipelineScriptsSchema(scriptRecords, db, config);
    return { scripts: scriptsMeta };
  });

  app.post('/api/pipelines/:id/test', { preHandler: auth.requireAuth }, async (request, reply) => {
    const accessible = db.listAccessiblePipelines(request.user);
    const found = accessible.find((p) => p.id === request.params.id);
    if (!found) return reply.code(404).send({ error: 'Pipeline not found' });
    if (found.kind !== 'request') {
      return reply.code(400).send({ error: `Only request Pipelines can be tested directly` });
    }

    const scripts = db.resolvePipelineScripts(found);
    if (scripts.length === 0) {
      return reply.code(400).send({ error: 'Pipeline has no enabled scripts' });
    }

    const { configValues = {}, query = {}, headers = {}, securityAudit = true } = request.body || {};
    try {
      return await executeScriptPipeline({
        scripts,
        user: request.user,
        db,
        request: serializeFastifyRequest(request, {
          query,
          headers: { 'user-agent': request.headers['user-agent'] || '', ...headers },
        }),
        savedConfigValues: configValues,
        options: {
          pipelineId: found.id,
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
}
