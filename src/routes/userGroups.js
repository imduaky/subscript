/**
 * UserGroup management routes (Owner UserGroup members only).
 * Centralizes administrator privilege (via built-in `Owner` UserGroup) and distribution of
 * global single nodes (static + K8s label selector), global node groups, and global request Pipelines.
 */

import crypto from 'node:crypto';
import { validateLabels, normalizeLabels } from '@subscript/core';
import { resolveOptionalLabels } from './helpers.js';

function parseGroupColor(raw) {
  const clean = String(raw ?? '').trim();
  if (!clean) return { valid: true, color: '' };
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return { valid: true, color: clean.toLowerCase() };
  return { valid: false, error: 'User group color must be a valid 6-digit hex color (e.g. #c45882)' };
}

function hydrateUserGroup(db, row) {
  const userIds = db.raw
    .prepare(`SELECT user_id FROM user_group_members WHERE user_group_id = ?`)
    .all(row.id)
    .map((r) => r.user_id);
  const nodeIds = db.raw
    .prepare(`SELECT node_id FROM user_group_node_grants WHERE user_group_id = ?`)
    .all(row.id)
    .map((r) => r.node_id);
  const nodeGroupIds = db.raw
    .prepare(`SELECT node_group_id FROM user_group_node_group_grants WHERE user_group_id = ?`)
    .all(row.id)
    .map((r) => r.node_group_id);
  const pipelineIds = db.raw
    .prepare(`SELECT pipeline_id FROM user_group_pipeline_grants WHERE user_group_id = ?`)
    .all(row.id)
    .map((r) => r.pipeline_id);
  const subscriptionIds = db.raw
    .prepare(`SELECT subscription_source_id FROM user_group_subscription_grants WHERE user_group_id = ?`)
    .all(row.id)
    .map((r) => r.subscription_source_id);

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    color: row.color || '',
    isOwnerGroup: Boolean(row.is_owner_group),
    labels: normalizeLabels(JSON.parse(row.labels_json || '{}')),
    nodeLabelSelector: row.node_label_selector || '',
    userIds,
    nodeIds,
    nodeGroupIds,
    pipelineIds,
    subscriptionIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function saveGroupRelations(
  db,
  groupId,
  { userIds, nodeIds, nodeGroupIds, pipelineIds, subscriptionIds },
) {
  if (Array.isArray(userIds)) {
    db.raw.prepare(`DELETE FROM user_group_members WHERE user_group_id = ?`).run(groupId);
    const ins = db.raw.prepare(
      `INSERT OR IGNORE INTO user_group_members (user_group_id, user_id) VALUES (?, ?)`,
    );
    for (const uid of userIds) {
      const exists = db.raw.prepare(`SELECT id FROM users WHERE id = ?`).get(uid);
      if (exists) ins.run(groupId, uid);
    }
  }

  if (Array.isArray(nodeIds)) {
    db.raw.prepare(`DELETE FROM user_group_node_grants WHERE user_group_id = ?`).run(groupId);
    const ins = db.raw.prepare(
      `INSERT OR IGNORE INTO user_group_node_grants (user_group_id, node_id) VALUES (?, ?)`,
    );
    for (const nid of nodeIds) {
      const exists = db.raw.prepare(`SELECT id FROM nodes WHERE id = ? AND owner_id IS NULL`).get(nid);
      if (exists) ins.run(groupId, nid);
    }
  }

  if (Array.isArray(nodeGroupIds)) {
    db.raw.prepare(`DELETE FROM user_group_node_group_grants WHERE user_group_id = ?`).run(groupId);
    const ins = db.raw.prepare(
      `INSERT OR IGNORE INTO user_group_node_group_grants (user_group_id, node_group_id) VALUES (?, ?)`,
    );
    for (const gid of nodeGroupIds) {
      const exists = db.raw
        .prepare(`SELECT id FROM node_groups WHERE id = ? AND owner_id IS NULL`)
        .get(gid);
      if (exists) ins.run(groupId, gid);
    }
  }

  if (Array.isArray(pipelineIds)) {
    db.raw.prepare(`DELETE FROM user_group_pipeline_grants WHERE user_group_id = ?`).run(groupId);
    const ins = db.raw.prepare(
      `INSERT OR IGNORE INTO user_group_pipeline_grants (user_group_id, pipeline_id) VALUES (?, ?)`,
    );
    for (const pid of pipelineIds) {
      const exists = db.raw
        .prepare(`SELECT id FROM pipelines WHERE id = ? AND owner_id IS NULL AND kind = 'request'`)
        .get(pid);
      if (exists) ins.run(groupId, pid);
    }
  }

  if (Array.isArray(subscriptionIds)) {
    db.raw
      .prepare(`DELETE FROM user_group_subscription_grants WHERE user_group_id = ?`)
      .run(groupId);
    const ins = db.raw.prepare(
      `INSERT OR IGNORE INTO user_group_subscription_grants (user_group_id, subscription_source_id) VALUES (?, ?)`,
    );
    for (const sid of subscriptionIds) {
      const exists = db.raw
        .prepare(`SELECT id FROM subscription_sources WHERE id = ? AND owner_id IS NULL`)
        .get(sid);
      if (exists) ins.run(groupId, sid);
    }
  }
}

export function registerUserGroupRoutes(app, { db, auth }) {
  app.get('/api/user-groups', { preHandler: auth.requireOwner }, async () => {
    const rows = db.raw
      .prepare(`SELECT * FROM user_groups ORDER BY is_owner_group DESC, created_at ASC`)
      .all();
    return { userGroups: rows.map((r) => hydrateUserGroup(db, r)) };
  });

  app.post('/api/user-groups', { preHandler: auth.requireOwner }, async (request, reply) => {
    const {
      name,
      description = '',
      color = '',
      labels = {},
      nodeLabelSelector = '',
      userIds = [],
      nodeIds = [],
      nodeGroupIds = [],
      pipelineIds = [],
      subscriptionIds = [],
    } = request.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) return reply.code(400).send({ error: 'User group name is required' });

    const colorRes = parseGroupColor(color);
    if (!colorRes.valid) return reply.code(400).send({ error: colorRes.error });

    const labelRes = validateLabels(labels);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.errors.join('; ') });

    const existing = db.raw.prepare(`SELECT id FROM user_groups WHERE name = ?`).get(cleanName);
    if (existing) return reply.code(409).send({ error: 'User group name already exists' });

    const id = crypto.randomUUID();
    const now = Date.now();
    db.raw
      .prepare(
        `INSERT INTO user_groups (id, name, description, color, labels_json, node_label_selector, is_owner_group, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        id,
        cleanName,
        String(description),
        colorRes.color,
        JSON.stringify(labelRes.labels),
        String(nodeLabelSelector || '').trim(),
        now,
        now,
      );

    saveGroupRelations(db, id, { userIds, nodeIds, nodeGroupIds, pipelineIds, subscriptionIds });
    const row = db.raw.prepare(`SELECT * FROM user_groups WHERE id = ?`).get(id);
    return reply.code(201).send({ userGroup: hydrateUserGroup(db, row) });
  });

  app.put('/api/user-groups/:id', { preHandler: auth.requireOwner }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM user_groups WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'User group not found' });

    const {
      name,
      description,
      color,
      labels,
      nodeLabelSelector,
      userIds,
      nodeIds,
      nodeGroupIds,
      pipelineIds,
      subscriptionIds,
    } = request.body || {};

    const colorRes = color !== undefined ? parseGroupColor(color) : { valid: true, color: row.color || '' };
    if (!colorRes.valid) return reply.code(400).send({ error: colorRes.error });

    const labelRes = resolveOptionalLabels(labels, row.labels_json);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.error });

    // Protect built-in Owner group from losing its last member
    if (row.is_owner_group && Array.isArray(userIds)) {
      const validIds = userIds.filter((uid) =>
        Boolean(db.raw.prepare(`SELECT id FROM users WHERE id = ? AND archived_at IS NULL`).get(uid)),
      );
      if (validIds.length === 0) {
        return reply
          .code(400)
          .send({ error: 'Owner group must always retain at least one active administrator' });
      }
    }

    const cleanName = name !== undefined ? String(name).trim() : row.name;
    if (!cleanName) return reply.code(400).send({ error: 'User group name is required' });
    const dup = db.raw
      .prepare(`SELECT id FROM user_groups WHERE name = ? AND id != ?`)
      .get(cleanName, row.id);
    if (dup) return reply.code(409).send({ error: 'User group name already exists' });
    const cleanDesc = description !== undefined ? String(description) : row.description;
    const nextLabels = labelRes.labelsJson;
    const cleanSelector =
      nodeLabelSelector !== undefined ? String(nodeLabelSelector).trim() : row.node_label_selector || '';

    db.raw
      .prepare(
        `UPDATE user_groups SET name = ?, description = ?, color = ?, labels_json = ?, node_label_selector = ?, updated_at = ? WHERE id = ?`,
      )
      .run(cleanName, cleanDesc, colorRes.color, nextLabels, cleanSelector, Date.now(), row.id);

    saveGroupRelations(db, row.id, { userIds, nodeIds, nodeGroupIds, pipelineIds, subscriptionIds });
    const updated = db.raw.prepare(`SELECT * FROM user_groups WHERE id = ?`).get(row.id);
    return { userGroup: hydrateUserGroup(db, updated) };
  });

  app.delete('/api/user-groups/:id', { preHandler: auth.requireOwner }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT id, is_owner_group FROM user_groups WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'User group not found' });
    if (row.is_owner_group) {
      return reply.code(400).send({ error: 'Built-in Owner user group cannot be deleted' });
    }
    db.raw.prepare(`DELETE FROM user_groups WHERE id = ?`).run(row.id);
    return { ok: true };
  });
}
