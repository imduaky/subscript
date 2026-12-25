import crypto from 'node:crypto';
import { hashPassword, verifyPassword } from '../crypto/encryption.js';

export function registerAuthRoutes(app, { db, auth, config }) {
  app.get('/api/health', async () => {
    return {
      ok: true,
      name: 'SubScript',
      version: '0.1.0',
      initialized: db.countOwnerMembers() > 0,
      rootResetEnabled: Boolean(config?.resetRootPassword),
    };
  });

  /**
   * Emergency Owner password recovery gated by SUBSCRIPT_RESET_ROOT_PASSWORD env var.
   * Resets the password of the primary member of the built-in Owner UserGroup.
   */
  app.post('/api/auth/reset-root-password', async (request, reply) => {
    const expected = String(config?.resetRootPassword || '');
    if (!expected) {
      return reply.code(403).send({ error: 'Root password reset is not enabled on this server' });
    }
    const { resetToken, newPassword } = request.body || {};
    const provided = String(resetToken || '');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      return reply.code(403).send({ error: 'Invalid root reset password token' });
    }
    if (String(newPassword || '').length < 6) {
      return reply.code(400).send({ error: 'New password must be at least 6 characters' });
    }
    const owner = db.raw
      .prepare(
        `SELECT u.id, u.username, u.display_mode FROM users u
         INNER JOIN user_group_members m ON m.user_id = u.id
         INNER JOIN user_groups ug ON ug.id = m.user_group_id
         WHERE ug.is_owner_group = 1
         ORDER BY u.created_at ASC
         LIMIT 1`,
      )
      .get();
    if (!owner) {
      return reply.code(404).send({ error: 'Owner account has not been initialized yet' });
    }

    db.raw
      .prepare(`UPDATE users SET password_hash = ?, archived_at = NULL, updated_at = ? WHERE id = ?`)
      .run(hashPassword(String(newPassword)), Date.now(), owner.id);

    const user = {
      id: owner.id,
      username: owner.username,
      isOwner: true,
      role: 'owner',
      displayMode: owner.display_mode,
    };
    const token = auth.issueSession(reply, user);
    return { ok: true, user, token };
  });

  app.post('/api/auth/setup', async (request, reply) => {
    if (db.countOwnerMembers() > 0) {
      return reply.code(409).send({ error: 'Owner account is already initialized' });
    }
    const { username, password } = request.body || {};
    const cleanUser = String(username || '').trim();
    const cleanPass = String(password || '');
    if (cleanUser.length < 2 || cleanPass.length < 6) {
      return reply
        .code(400)
        .send({ error: 'Username (>=2 chars) and password (>=6 chars) are required' });
    }

    const now = Date.now();
    const id = crypto.randomUUID();
    db.raw
      .prepare(
        `INSERT INTO users (id, username, password_hash, role, display_mode, created_at, updated_at)
         VALUES (?, ?, ?, 'owner', 'grouped', ?, ?)`,
      )
      .run(id, cleanUser, hashPassword(cleanPass), now, now);

    // Add initial administrator to built-in Owner UserGroup
    db.raw
      .prepare(`INSERT OR IGNORE INTO user_group_members (user_group_id, user_id) VALUES (?, ?)`)
      .run(db.getOwnerGroupId(), id);

    const user = { id, username: cleanUser, isOwner: true, role: 'owner', displayMode: 'grouped' };
    const token = auth.issueSession(reply, user);
    return reply.code(201).send({ user, token });
  });

  app.post('/api/auth/login', async (request, reply) => {
    db.syncExpiredUsers();
    const { username, password } = request.body || {};
    const cleanUser = String(username || '').trim();
    const row = db.raw.prepare(`SELECT * FROM users WHERE username = ?`).get(cleanUser);
    if (!row || !verifyPassword(String(password || ''), row.password_hash)) {
      return reply.code(401).send({ error: 'Invalid username or password' });
    }
    if (row.archived_at !== null) {
      return reply.code(403).send({ error: 'Account has expired and is currently archived' });
    }

    const isOwner = db.isUserOwner(row.id);
    const user = {
      id: row.id,
      username: row.username,
      isOwner,
      role: isOwner ? 'owner' : 'user',
      displayMode: row.display_mode,
      lifetime: row.expires_at === null,
      expiresAt: row.expires_at,
    };
    const token = auth.issueSession(reply, user);
    return { user, token };
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    auth.clearSession(reply);
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: auth.requireAuth }, async (request) => {
    return { user: request.user };
  });

  app.patch('/api/auth/me', { preHandler: auth.requireAuth }, async (request, reply) => {
    const { displayMode, currentPassword, newPassword } = request.body || {};
    const now = Date.now();

    if (displayMode !== undefined) {
      if (displayMode !== 'grouped' && displayMode !== 'separate') {
        return reply.code(400).send({ error: 'displayMode must be "grouped" or "separate"' });
      }
      db.raw
        .prepare(`UPDATE users SET display_mode = ?, updated_at = ? WHERE id = ?`)
        .run(displayMode, now, request.user.id);
    }

    if (newPassword !== undefined) {
      if (String(newPassword).length < 6) {
        return reply.code(400).send({ error: 'New password must be at least 6 characters' });
      }
      const row = db.raw.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(request.user.id);
      if (!row || !verifyPassword(String(currentPassword || ''), row.password_hash)) {
        return reply.code(400).send({ error: 'Current password is incorrect' });
      }
      db.raw
        .prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`)
        .run(hashPassword(String(newPassword)), now, request.user.id);
    }

    const updated = db.raw
      .prepare(`SELECT id, username, display_mode FROM users WHERE id = ?`)
      .get(request.user.id);
    const isOwner = db.isUserOwner(updated.id);
    return {
      user: {
        id: updated.id,
        username: updated.username,
        isOwner,
        role: isOwner ? 'owner' : 'user',
        displayMode: updated.display_mode,
      },
    };
  });
}
