import crypto from 'node:crypto';
import {
  TARGET_PLATFORMS,
  validateAndNormalizeNode,
  attachNodeMeta,
  detectCycles,
  parseImportText,
  createSingBoxProducer,
  createMihomoProducer,
  matchesLabelSelector,
} from '@subscript/core';
import { canModifyOwnedRow, resolveOwnerId } from './helpers.js';

function encryptNodePayload(db, node) {
  return db.encryption.encryptJson({
    config: node.config,
    overrides: node.overrides,
    anonymousOverrides: node.anonymousOverrides,
    scriptBinding: node.scriptBinding,
    notes: node.notes,
  });
}

function getCycleWarning(db, user) {
  const cycleCheck = detectCycles(db.listAccessibleNodes(user), db.listAccessibleGroups(user));
  return cycleCheck.hasCycle ? cycleCheck.cycles : null;
}

export function registerNodeRoutes(app, { db, auth }) {
  app.get('/api/nodes', { preHandler: auth.requireAuth }, async (request) => {
    const labelSelector = request.query?.labels || '';
    let nodes = db.listAccessibleNodes(request.user);
    if (labelSelector) {
      nodes = nodes.filter((n) => matchesLabelSelector(n.labels, labelSelector));
    }
    return {
      nodes: nodes.map((n) => ({
        ...n,
        canEdit: canModifyOwnedRow(request.user, n),
      })),
    };
  });

  app.post('/api/nodes', { preHandler: auth.requireAuth }, async (request, reply) => {
    const body = request.body || {};
    const { valid, errors, node } = validateAndNormalizeNode(body);
    if (!valid) {
      return reply.code(400).send({ error: errors.join('; '), errors });
    }

    const ownerId = resolveOwnerId(request.user, body.scope);
    const id = crypto.randomUUID();
    const now = Date.now();
    const maxOrderRow = db.raw
      .prepare(`SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM nodes WHERE owner_id IS ?`)
      .get(ownerId);
    const sortOrder = Number(maxOrderRow?.max_order ?? -1) + 1;

    const encryptedPayload = encryptNodePayload(db, node);

    db.raw
      .prepare(
        `INSERT INTO nodes (id, owner_id, name, type, labels_json, sort_order, encrypted_payload, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        ownerId,
        node.name,
        node.type,
        JSON.stringify(node.labels || {}),
        sortOrder,
        encryptedPayload,
        now,
        now,
      );

    const row = db.raw.prepare(`SELECT * FROM nodes WHERE id = ?`).get(id);
    return reply.code(201).send({
      node: { ...db.hydrateNode(row), canEdit: true },
      cycleWarning: getCycleWarning(db, request.user),
    });
  });

  app.put('/api/nodes/reorder', { preHandler: auth.requireAuth }, async (request, reply) => {
    const { orderedIds } = request.body || {};
    if (!Array.isArray(orderedIds)) {
      return reply.code(400).send({ error: 'orderedIds array is required' });
    }
    const updateStmt = db.raw.prepare(`UPDATE nodes SET sort_order = ?, updated_at = ? WHERE id = ?`);
    const findStmt = db.raw.prepare(`SELECT id, owner_id FROM nodes WHERE id = ?`);
    const now = Date.now();

    orderedIds.forEach((id, idx) => {
      const row = findStmt.get(String(id));
      if (row && canModifyOwnedRow(request.user, row)) {
        updateStmt.run(idx, now, row.id);
      }
    });
    return { ok: true };
  });

  app.put('/api/nodes/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM nodes WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Node not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to modify this node' });
    }

    const { valid, errors, node } = validateAndNormalizeNode(request.body || {});
    if (!valid) {
      return reply.code(400).send({ error: errors.join('; '), errors });
    }

    const now = Date.now();
    const encryptedPayload = encryptNodePayload(db, node);

    db.raw
      .prepare(
        `UPDATE nodes SET name = ?, type = ?, labels_json = ?, encrypted_payload = ?, updated_at = ? WHERE id = ?`,
      )
      .run(node.name, node.type, JSON.stringify(node.labels || {}), encryptedPayload, now, row.id);

    const updated = db.raw.prepare(`SELECT * FROM nodes WHERE id = ?`).get(row.id);
    return {
      node: { ...db.hydrateNode(updated), canEdit: true },
      cycleWarning: getCycleWarning(db, request.user),
    };
  });

  app.delete('/api/nodes/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM nodes WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Node not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to delete this node' });
    }
    db.raw.prepare(`DELETE FROM nodes WHERE id = ?`).run(row.id);
    return { ok: true };
  });

  app.post('/api/nodes/import', { preHandler: auth.requireAuth }, async (request, reply) => {
    const { text, format = 'auto', scope, dryRun } = request.body || {};
    const parsed = parseImportText(text, { format });
    if (dryRun) return parsed;

    const ownerId = resolveOwnerId(request.user, scope);
    const now = Date.now();
    const maxOrderRow = db.raw
      .prepare(`SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM nodes WHERE owner_id IS ?`)
      .get(ownerId);
    let nextOrder = Number(maxOrderRow?.max_order ?? -1) + 1;

    const stmt = db.raw.prepare(
      `INSERT INTO nodes (id, owner_id, name, type, labels_json, sort_order, encrypted_payload, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const created = [];
    for (const n of parsed.nodes) {
      const id = crypto.randomUUID();
      const encryptedPayload = encryptNodePayload(db, n);
      stmt.run(
        id,
        ownerId,
        n.name,
        n.type,
        JSON.stringify(n.labels || {}),
        nextOrder,
        encryptedPayload,
        now,
        now,
      );
      created.push({
        ...n,
        id,
        ownerId,
        sortOrder: nextOrder,
        isPrivate: ownerId !== null,
        canEdit: true,
      });
      nextOrder += 1;
    }

    return reply.code(201).send({
      nodes: created,
      warnings: parsed.warnings,
      cycleWarning: getCycleWarning(db, request.user),
    });
  });

  app.post('/api/nodes/preview', { preHandler: auth.requireAuth }, async (request, reply) => {
    const { target = 'internal', enableOverride = false, nodeIds, version } = request.body || {};
    let nodes = db.listAccessibleNodes(request.user);
    if (Array.isArray(nodeIds) && nodeIds.length > 0) {
      const allowed = new Set(nodeIds);
      nodes = nodes.filter((n) => allowed.has(n.id));
    }
    const groups = db.listAccessibleGroups(request.user);
    const overridesById = db.listAccessibleOverridesMap(request.user);
    const overridePipelinesById = db.listAccessibleOverridePipelinesMap(request.user);
    const ua = request.headers['user-agent'] || '';

    if (target === 'internal') {
      const cycleCheck = detectCycles(nodes, groups);
      return {
        target: 'internal',
        version: 'internal',
        result: {
          nodes: nodes.map(attachNodeMeta),
          cycles: cycleCheck.cycles || [],
        },
      };
    }
    const producerFactories = {
      'sing-box': createSingBoxProducer,
      mihomo: createMihomoProducer,
    };
    const createProducer = producerFactories[target];
    if (createProducer) {
      const producer = createProducer({ version, ua });
      const result = producer.produceSplit(nodes, {
        enableOverride: Boolean(enableOverride),
        groups,
        overridesById,
        overridePipelinesById,
        allowCycleWarning: true,
      });
      return { target, version: producer.version, result };
    }
    const validTargets = ['internal', ...TARGET_PLATFORMS.map((p) => p.id)].join(', ');
    return reply.code(400).send({ error: `Unsupported target. Allowed: ${validTargets}` });
  });
}
