import crypto from 'node:crypto';
import {
  validateLabels,
  isValidTargetPlatformId,
  normalizeScriptBinding,
} from '@subscript/core';

import { canModifyOwnedRow, resolveOwnerId, resolveOptionalLabels } from './helpers.js';

function normalizeGroupOverrides(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [target, val] of Object.entries(raw)) {
    if (!isValidTargetPlatformId(target)) continue;
    if (val) out[target] = val;
  }
  return out;
}

function validateUniqueAccessibleNodeIds(rawIds, accessibleNodes) {
  const accessibleNodeIds = new Set(accessibleNodes.map((n) => n.id));
  const uniqueNodeIds = [];
  for (const id of rawIds) {
    const sid = String(id || '').trim();
    if (!accessibleNodeIds.has(sid)) {
      return {
        valid: false,
        error: `Invalid or inaccessible node ID "${sid}". Node groups cannot contain other node groups.`,
      };
    }
    if (!uniqueNodeIds.includes(sid)) uniqueNodeIds.push(sid);
  }
  return { valid: true, nodeIds: uniqueNodeIds };
}

function validateUniqueAccessibleSubscriptionIds(rawIds, accessibleSources) {
  const accessibleIds = new Set(accessibleSources.map((s) => s.id));
  const uniqueIds = [];
  for (const id of rawIds || []) {
    const sid = String(id || '').trim();
    if (!sid) continue;
    if (!accessibleIds.has(sid)) {
      return {
        valid: false,
        error: `Invalid or inaccessible subscription source ID "${sid}".`,
      };
    }
    if (!uniqueIds.includes(sid)) uniqueIds.push(sid);
  }
  return { valid: true, subscriptionIds: uniqueIds };
}

export function registerGroupRoutes(app, { db, auth }) {
  app.get('/api/groups', { preHandler: auth.requireAuth }, async (request) => {
    const groups = db.listAccessibleGroups(request.user).map((g) => ({
      ...g,
      canEdit: canModifyOwnedRow(request.user, g),
    }));
    return { groups };
  });

  app.post('/api/groups', { preHandler: auth.requireAuth }, async (request, reply) => {
    const {
      name,
      nodeIds = [],
      subscriptionIds = [],
      labelSelector = '',
      overrides = {},
      scriptBinding = { mode: 'none' },
      labels = {},
      scope,
    } = request.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) return reply.code(400).send({ error: 'Group name is required' });
    const labelRes = validateLabels(labels);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.errors.join('; ') });
    if (!Array.isArray(nodeIds)) {
      return reply.code(400).send({ error: 'nodeIds must be an array of single-node IDs' });
    }
    if (!Array.isArray(subscriptionIds)) {
      return reply.code(400).send({ error: 'subscriptionIds must be an array of subscription source IDs' });
    }

    const accessibleNodes = db.listAccessibleNodes(request.user);
    const idRes = validateUniqueAccessibleNodeIds(nodeIds, accessibleNodes);
    if (!idRes.valid) return reply.code(400).send({ error: idRes.error });

    const accessibleSources = db.listAccessibleSubscriptionSources(request.user);
    const subIdRes = validateUniqueAccessibleSubscriptionIds(subscriptionIds, accessibleSources);
    if (!subIdRes.valid) return reply.code(400).send({ error: subIdRes.error });

    const ownerId = resolveOwnerId(request.user, scope);
    const id = crypto.randomUUID();
    const now = Date.now();
    const cleanBinding = normalizeScriptBinding(scriptBinding);

    db.raw
      .prepare(
        `INSERT INTO node_groups (id, owner_id, name, labels_json, node_ids_json, subscription_ids_json, label_selector, overrides_json, script_binding_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        ownerId,
        cleanName,
        JSON.stringify(labelRes.labels),
        JSON.stringify(idRes.nodeIds),
        JSON.stringify(subIdRes.subscriptionIds),
        String(labelSelector || '').trim(),
        JSON.stringify(normalizeGroupOverrides(overrides)),
        JSON.stringify(cleanBinding),
        now,
        now,
      );

    const row = db.raw.prepare(`SELECT * FROM node_groups WHERE id = ?`).get(id);
    const hydrated = db.hydrateGroup(row, accessibleNodes);
    return reply.code(201).send({
      group: { ...hydrated, nodeIds: hydrated.resolvedNodeIds, staticNodeIds: hydrated.nodeIds, canEdit: true },
    });
  });

  app.put('/api/groups/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM node_groups WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Node group not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to modify this group' });
    }

    const { name, nodeIds, subscriptionIds, labelSelector, overrides, scriptBinding, labels } =
      request.body || {};
    const cleanName = String(name ?? row.name).trim();
    if (!cleanName) return reply.code(400).send({ error: 'Group name is required' });
    const labelRes = resolveOptionalLabels(labels, row.labels_json);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.error });

    const accessibleNodes = db.listAccessibleNodes(request.user);
    const rawIds = Array.isArray(nodeIds) ? nodeIds : JSON.parse(row.node_ids_json || '[]');
    const idRes = validateUniqueAccessibleNodeIds(rawIds, accessibleNodes);
    if (!idRes.valid) return reply.code(400).send({ error: idRes.error });

    const accessibleSources = db.listAccessibleSubscriptionSources(request.user);
    const rawSubIds = Array.isArray(subscriptionIds)
      ? subscriptionIds
      : JSON.parse(row.subscription_ids_json || '[]');
    const subIdRes = validateUniqueAccessibleSubscriptionIds(rawSubIds, accessibleSources);
    if (!subIdRes.valid) return reply.code(400).send({ error: subIdRes.error });

    const nextSelector =
      labelSelector !== undefined ? String(labelSelector).trim() : row.label_selector || '';
    const nextBinding =
      scriptBinding !== undefined
        ? JSON.stringify(normalizeScriptBinding(scriptBinding))
        : row.script_binding_json || '{}';
    const nextLabels = labelRes.labelsJson;
    const nextOverrides =
      overrides !== undefined
        ? JSON.stringify(normalizeGroupOverrides(overrides))
        : row.overrides_json || '{}';

    db.raw
      .prepare(
        `UPDATE node_groups
         SET name = ?, labels_json = ?, node_ids_json = ?, subscription_ids_json = ?, label_selector = ?, overrides_json = ?, script_binding_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        cleanName,
        nextLabels,
        JSON.stringify(idRes.nodeIds),
        JSON.stringify(subIdRes.subscriptionIds),
        nextSelector,
        nextOverrides,
        nextBinding,
        Date.now(),
        row.id,
      );

    const updated = db.raw.prepare(`SELECT * FROM node_groups WHERE id = ?`).get(row.id);
    const hydrated = db.hydrateGroup(updated, accessibleNodes);
    return {
      group: { ...hydrated, nodeIds: hydrated.resolvedNodeIds, staticNodeIds: hydrated.nodeIds, canEdit: true },
    };
  });

  app.delete('/api/groups/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM node_groups WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Node group not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to delete this group' });
    }
    db.raw.prepare(`DELETE FROM node_groups WHERE id = ?`).run(row.id);
    return { ok: true };
  });
}
