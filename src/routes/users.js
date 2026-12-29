import crypto from 'node:crypto';
import { validateLabels, normalizeLabels } from '@subscript/core';
import { hashPassword, generateStrongPassword } from '../crypto/encryption.js';
import { resolveOptionalLabels } from './helpers.js';

function assignUserGroups(db, userId, userGroupIds, replace = false) {
  if (!Array.isArray(userGroupIds)) return;
  if (replace) {
    db.raw.prepare(`DELETE FROM user_group_members WHERE user_id = ?`).run(userId);
  }
  const ins = db.raw.prepare(
    `INSERT OR IGNORE INTO user_group_members (user_group_id, user_id) VALUES (?, ?)`,
  );
  for (const gid of userGroupIds) {
    const gRow = db.raw.prepare(`SELECT id FROM user_groups WHERE id = ?`).get(gid);
    if (gRow) ins.run(gid, userId);
  }
}

function parseExpiration({ lifetime, expiresAt }) {
  if (lifetime === true) return { ok: true, expiresAt: null };
  if (expiresAt === null || expiresAt === undefined || expiresAt === '') {
    return { ok: true, expiresAt: null };
  }
  const ts = Number(expiresAt);
  if (Number.isNaN(ts) || ts <= 0) {
    return { ok: false, error: 'expiresAt must be a valid positive timestamp in milliseconds' };
  }
  return { ok: true, expiresAt: ts };
}

function formatUserRow(db, row) {
  const userGroups = db.raw
    .prepare(
      `SELECT ug.id, ug.name, ug.color, ug.is_owner_group FROM user_groups ug
       INNER JOIN user_group_members m ON m.user_group_id = ug.id
       WHERE m.user_id = ?`,
    )
    .all(row.id)
    .map((ug) => ({
      id: ug.id,
      name: ug.name,
      color: ug.color || '',
      isOwnerGroup: Boolean(ug.is_owner_group),
    }));

  const isOwner = userGroups.some((ug) => ug.isOwnerGroup);

  return {
    id: row.id,
    username: row.username,
    isOwner,
    role: isOwner ? 'owner' : 'user',
    displayMode: row.display_mode,
    labels: normalizeLabels(JSON.parse(row.labels_json || '{}')),
    lifetime: row.expires_at === null,
    expiresAt: row.expires_at,
    archivedAt: row.archived_at,
    status: row.archived_at !== null ? 'archived' : 'active',
    userGroups,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function registerUserRoutes(app, { db, auth }) {
  app.get('/api/users', { preHandler: auth.requireOwner }, async () => {
    db.syncExpiredUsers();
    const rows = db.raw
      .prepare(
        `SELECT id, username, display_mode, labels_json, expires_at, archived_at, created_at, updated_at
         FROM users ORDER BY archived_at IS NOT NULL ASC, created_at ASC`,
      )
      .all();
    return { users: rows.map((r) => formatUserRow(db, r)) };
  });

  app.post('/api/users', { preHandler: auth.requireOwner }, async (request, reply) => {
    const {
      username,
      lifetime = true,
      expiresAt = null,
      labels = {},
      userGroupIds = [],
    } = request.body || {};

    const cleanUser = String(username || '').trim();
    if (cleanUser.length < 2) {
      return reply.code(400).send({ error: 'Username (>=2 chars) is required' });
    }
    const existing = db.raw.prepare(`SELECT id FROM users WHERE username = ?`).get(cleanUser);
    if (existing) return reply.code(409).send({ error: 'Username already exists' });

    const labelRes = validateLabels(labels);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.errors.join('; ') });

    const expRes = parseExpiration({ lifetime, expiresAt });
    if (!expRes.ok) return reply.code(400).send({ error: expRes.error });

    const initialPassword = generateStrongPassword(20);
    const id = crypto.randomUUID();
    const now = Date.now();
    const ownerGroupId = db.getOwnerGroupId();
    const willBeOwner = Array.isArray(userGroupIds) && userGroupIds.includes(ownerGroupId);
    const effectiveExpiresAt = willBeOwner ? null : expRes.expiresAt;
    const archivedAt =
      !willBeOwner && effectiveExpiresAt !== null && effectiveExpiresAt <= now ? now : null;

    db.raw
      .prepare(
        `INSERT INTO users (id, username, password_hash, role, display_mode, labels_json, expires_at, archived_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'grouped', ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        cleanUser,
        hashPassword(initialPassword),
        willBeOwner ? 'owner' : 'user',
        JSON.stringify(labelRes.labels),
        effectiveExpiresAt,
        archivedAt,
        now,
        now,
      );

    assignUserGroups(db, id, userGroupIds, false);

    const created = db.raw.prepare(`SELECT * FROM users WHERE id = ?`).get(id);
    return reply.code(201).send({
      user: formatUserRow(db, created),
      initialPassword,
    });
  });

  app.put('/api/users/:id', { preHandler: auth.requireOwner }, async (request, reply) => {
    db.syncExpiredUsers();
    const row = db.raw.prepare(`SELECT * FROM users WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'User not found' });

    const { lifetime, expiresAt, labels, userGroupIds } = request.body || {};
    const ownerGroupId = db.getOwnerGroupId();
    const currentlyOwner = db.isUserOwner(row.id);

    const labelRes = resolveOptionalLabels(labels, row.labels_json);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.error });

    // Update UserGroup memberships if supplied (guards against removing the last Owner!)
    let nextIsOwner = currentlyOwner;
    if (Array.isArray(userGroupIds)) {
      const includesOwner = userGroupIds.includes(ownerGroupId);
      if (currentlyOwner && !includesOwner && db.countOwnerMembers() <= 1) {
        return reply.code(400).send({ error: 'Cannot remove the last member of the Owner group' });
      }
      assignUserGroups(db, row.id, userGroupIds, true);
      nextIsOwner = db.isUserOwner(row.id);
    }

    const nextLabels = labelRes.labelsJson;
    const now = Date.now();

    if (nextIsOwner) {
      db.raw
        .prepare(
          `UPDATE users SET role = 'owner', labels_json = ?, expires_at = NULL, archived_at = NULL, updated_at = ? WHERE id = ?`,
        )
        .run(nextLabels, now, row.id);
      const updated = db.raw.prepare(`SELECT * FROM users WHERE id = ?`).get(row.id);
      return { user: formatUserRow(db, updated) };
    }

    let nextExpiresAt = row.expires_at;
    if (lifetime !== undefined || expiresAt !== undefined) {
      const expRes = parseExpiration({
        lifetime: lifetime !== undefined ? lifetime : expiresAt === null,
        expiresAt,
      });
      if (!expRes.ok) return reply.code(400).send({ error: expRes.error });
      nextExpiresAt = expRes.expiresAt;
    }

    const nextArchivedAt =
      nextExpiresAt !== null && nextExpiresAt <= now ? row.archived_at || now : row.archived_at;

    db.raw
      .prepare(
        `UPDATE users SET role = 'user', labels_json = ?, expires_at = ?, archived_at = ?, updated_at = ? WHERE id = ?`,
      )
      .run(nextLabels, nextExpiresAt, nextArchivedAt, now, row.id);

    const updated = db.raw.prepare(`SELECT * FROM users WHERE id = ?`).get(row.id);
    return { user: formatUserRow(db, updated) };
  });

  app.post('/api/users/:id/archive', { preHandler: auth.requireOwner }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM users WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'User not found' });
    if (db.isUserOwner(row.id)) {
      return reply.code(400).send({ error: 'Cannot archive a member of the Owner UserGroup' });
    }
    const now = Date.now();
    db.raw
      .prepare(`UPDATE users SET archived_at = ?, updated_at = ? WHERE id = ?`)
      .run(row.archived_at || now, now, row.id);
    const updated = db.raw.prepare(`SELECT * FROM users WHERE id = ?`).get(row.id);
    return { user: formatUserRow(db, updated) };
  });

  app.post('/api/users/:id/restore', { preHandler: auth.requireOwner }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM users WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'User not found' });

    const body = request.body || {};
    const now = Date.now();
    let nextExpiresAt = row.expires_at;

    if (body.lifetime !== undefined || body.expiresAt !== undefined) {
      const expRes = parseExpiration({ lifetime: body.lifetime, expiresAt: body.expiresAt });
      if (!expRes.ok) return reply.code(400).send({ error: expRes.error });
      if (expRes.expiresAt !== null && expRes.expiresAt <= now) {
        return reply.code(400).send({ error: 'Restored expiration time must be in the future' });
      }
      nextExpiresAt = expRes.expiresAt;
    } else if (nextExpiresAt !== null && nextExpiresAt <= now) {
      nextExpiresAt = null;
    }

    db.raw
      .prepare(`UPDATE users SET archived_at = NULL, expires_at = ?, updated_at = ? WHERE id = ?`)
      .run(nextExpiresAt, now, row.id);

    const updated = db.raw.prepare(`SELECT * FROM users WHERE id = ?`).get(row.id);
    return { user: formatUserRow(db, updated) };
  });

  app.post('/api/users/purge-archived', { preHandler: auth.requireOwner }, async () => {
    db.syncExpiredUsers();
    const res = db.raw
      .prepare(
        `DELETE FROM users
         WHERE archived_at IS NOT NULL
           AND id NOT IN (
             SELECT m.user_id FROM user_group_members m
             INNER JOIN user_groups ug ON ug.id = m.user_group_id
             WHERE ug.is_owner_group = 1
           )`,
      )
      .run();
    return { ok: true, purgedCount: Number(res.changes || 0) };
  });

  app.post('/api/users/:id/reset-password', { preHandler: auth.requireOwner }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT id, username FROM users WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'User not found' });
    if (db.isUserOwner(row.id) && row.id === request.user.id) {
      return reply.code(400).send({ error: 'Use self-service password change for your own account' });
    }
    const newPassword = generateStrongPassword(20);
    db.raw
      .prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`)
      .run(hashPassword(newPassword), Date.now(), row.id);
    return { ok: true, username: row.username, initialPassword: newPassword };
  });

  app.delete('/api/users/:id', { preHandler: auth.requireOwner }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT id FROM users WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'User not found' });
    if (db.isUserOwner(row.id) && db.countOwnerMembers() <= 1) {
      return reply.code(400).send({ error: 'Cannot delete the last member of the Owner UserGroup' });
    }
    db.raw.prepare(`DELETE FROM users WHERE id = ?`).run(row.id);
    return { ok: true };
  });
}
