import crypto from 'node:crypto';
import { validateLabels } from '@subscript/core';
import { isOwnerUser, canModifyOwnedRow, resolveOwnerId, resolveOptionalLabels } from './helpers.js';

export function registerSecretRoutes(app, { db, auth }) {
  app.get('/api/secrets', { preHandler: auth.requireAuth }, async (request) => {
    const rows = isOwnerUser(request.user)
        ? db.raw
            .prepare(
              `SELECT id, owner_id, key_name, description, labels_json, created_at, updated_at
               FROM secrets WHERE owner_id IS NULL OR owner_id = ? ORDER BY created_at ASC`,
            )
            .all(request.user.id)
        : db.raw
            .prepare(
              `SELECT id, owner_id, key_name, description, labels_json, created_at, updated_at
               FROM secrets WHERE owner_id = ? ORDER BY created_at ASC`,
            )
            .all(request.user.id);

    return {
      secrets: rows.map((r) => ({
        id: r.id,
        keyName: r.key_name,
        description: r.description,
        labels: JSON.parse(r.labels_json || '{}'),
        isPrivate: r.owner_id !== null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    };
  });

  app.post('/api/secrets', { preHandler: auth.requireAuth }, async (request, reply) => {
    const { keyName, value, description = '', labels = {}, scope } = request.body || {};
    const cleanKey = String(keyName || '').trim();
    if (!cleanKey) return reply.code(400).send({ error: 'keyName is required' });
    if (value === undefined || value === null || String(value) === '') {
      return reply.code(400).send({ error: 'value is required' });
    }
    const labelRes = validateLabels(labels);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.errors.join('; ') });

    const ownerId = resolveOwnerId(request.user, scope);
    const encrypted = db.encryption.encryptString(String(value));
    const cleanLabels = JSON.stringify(labelRes.labels);
    const now = Date.now();

    const existing = ownerId === null
      ? db.raw.prepare(`SELECT id FROM secrets WHERE owner_id IS NULL AND key_name = ?`).get(cleanKey)
      : db.raw.prepare(`SELECT id FROM secrets WHERE owner_id = ? AND key_name = ?`).get(ownerId, cleanKey);

    if (existing) {
      db.raw
        .prepare(
          `UPDATE secrets SET encrypted_value = ?, description = ?, labels_json = ?, updated_at = ? WHERE id = ?`,
        )
        .run(encrypted, String(description), cleanLabels, now, existing.id);
      return { id: existing.id, keyName: cleanKey, isPrivate: ownerId !== null, updated: true };
    }

    const id = crypto.randomUUID();
    db.raw
      .prepare(
        `INSERT INTO secrets (id, owner_id, key_name, encrypted_value, description, labels_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, ownerId, cleanKey, encrypted, String(description), cleanLabels, now, now);

    return reply.code(201).send({ id, keyName: cleanKey, isPrivate: ownerId !== null });
  });

  app.put('/api/secrets/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM secrets WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Secret not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to modify this secret' });
    }

    const { value, description, labels } = request.body || {};
    const labelRes = resolveOptionalLabels(labels, row.labels_json);
    if (!labelRes.valid) return reply.code(400).send({ error: labelRes.error });
    const nextDesc = description !== undefined ? String(description) : row.description;
    const nextLabels = labelRes.labelsJson;
    const nextEncrypted =
      value !== undefined && value !== null && String(value) !== ''
        ? db.encryption.encryptString(String(value))
        : row.encrypted_value;

    db.raw
      .prepare(
        `UPDATE secrets SET encrypted_value = ?, description = ?, labels_json = ?, updated_at = ? WHERE id = ?`,
      )
      .run(nextEncrypted, nextDesc, nextLabels, Date.now(), row.id);

    const updated = db.raw
      .prepare(`SELECT id, owner_id, key_name, description, labels_json, created_at, updated_at FROM secrets WHERE id = ?`)
      .get(row.id);
    return {
      secret: {
        id: updated.id,
        keyName: updated.key_name,
        description: updated.description,
        labels: JSON.parse(updated.labels_json || '{}'),
        isPrivate: updated.owner_id !== null,
        createdAt: updated.created_at,
        updatedAt: updated.updated_at,
      },
    };
  });

  app.delete('/api/secrets/:id', { preHandler: auth.requireAuth }, async (request, reply) => {
    const row = db.raw.prepare(`SELECT * FROM secrets WHERE id = ?`).get(request.params.id);
    if (!row) return reply.code(404).send({ error: 'Secret not found' });
    if (!canModifyOwnedRow(request.user, row)) {
      return reply.code(403).send({ error: 'Not allowed to delete this secret' });
    }

    db.raw.prepare(`DELETE FROM secrets WHERE id = ?`).run(row.id);
    return { ok: true };
  });
}
