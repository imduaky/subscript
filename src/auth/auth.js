/**
 * Authentication helpers supporting both HttpOnly cookies and Authorization Bearer JWTs.
 * Owner privilege is determined dynamically via membership in the built-in `Owner` UserGroup.
 */

import { normalizeLabels } from '@subscript/core';
import { verifyJwt, signJwt } from '../crypto/encryption.js';

export const AUTH_COOKIE_NAME = 'subscript_token';

export function extractToken(request) {
  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (request.cookies && request.cookies[AUTH_COOKIE_NAME]) {
    return request.cookies[AUTH_COOKIE_NAME];
  }
  return null;
}

export function createAuthHelpers(db, config) {
  function buildUserSessionObj(row) {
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
    const isOwner = userGroups.some((ug) => ug.isOwnerGroup) || db.isUserOwner(row.id);
    return {
      id: row.id,
      username: row.username,
      isOwner,
      role: isOwner ? 'owner' : 'user',
      displayMode: row.display_mode,
      labels: normalizeLabels(JSON.parse(row.labels_json || '{}')),
      userGroups,
      lifetime: row.expires_at === null,
      expiresAt: row.expires_at,
      archivedAt: row.archived_at,
      createdAt: row.created_at,
    };
  }

  function authenticateRequest(request) {
    const token = extractToken(request);
    if (!token) return null;
    const payload = verifyJwt(token, config.jwtSecret);
    if (!payload?.sub) return null;
    db.syncExpiredUsers();
    const row = db.raw
      .prepare(
        `SELECT id, username, display_mode, labels_json, expires_at, archived_at, created_at FROM users WHERE id = ?`,
      )
      .get(payload.sub);
    if (!row || row.archived_at !== null) return null;
    return buildUserSessionObj(row);
  }

  function issueSession(reply, user) {
    const isOwner = Boolean(user.isOwner || user.role === 'owner' || db.isUserOwner(user.id));
    const token = signJwt(
      { sub: user.id, username: user.username, isOwner },
      config.jwtSecret,
      config.jwtExpiresInSec,
    );
    reply.setCookie(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: config.jwtExpiresInSec,
    });
    return token;
  }

  function clearSession(reply) {
    reply.clearCookie(AUTH_COOKIE_NAME, { path: '/' });
  }

  async function requireAuth(request, reply) {
    const user = authenticateRequest(request);
    if (!user) {
      return reply.code(401).send({ error: 'Authentication required' });
    }
    request.user = user;
  }

  async function requireOwner(request, reply) {
    const user = authenticateRequest(request);
    if (!user) {
      return reply.code(401).send({ error: 'Authentication required' });
    }
    if (!user.isOwner) {
      return reply.code(403).send({ error: 'Owner UserGroup membership required' });
    }
    request.user = user;
  }

  return {
    authenticateRequest,
    issueSession,
    clearSession,
    requireAuth,
    requireOwner,
  };
}
