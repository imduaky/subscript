/**
 * SQLite storage layer powered by Node 26 native `node:sqlite` (DatabaseSync).
 * - Sensitive fields (nodes, overrides, secrets) are stored as AES-256-GCM ciphertexts.
 * - Target platforms on overrides support `*` (universal) + open target platform strings.
 * - Scripts are categorized by `script_type`: 'request' | 'node_group' | 'node'.
 * - Pipelines support 4 mutually exclusive kinds: 'request' | 'node_group' | 'node' | 'override'.
 * - Single-script & anonymous-script bindings synthesize ephemeral/anonymous Pipelines so
 *   upper execution layers always operate on a single uniform Pipeline abstraction.
 * - Subscription links record detailed per-request access logs (`subscription_access_logs`).
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { matchesLabelSelector, normalizeLabels, normalizeScriptBinding } from '@subscript/core';
import { hashPassword } from '../crypto/encryption.js';

export const SYSTEM_OWNER_GROUP_ID = 'system-owner-group';
export const SCRIPT_TYPES = ['request', 'node_group', 'node', 'subscribe'];
export const PIPELINE_KINDS = ['request', 'node_group', 'node', 'override', 'subscribe'];
export const SUBSCRIPTION_SOURCE_MODES = ['auto', 'manual_fetch', 'manual_input'];

function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function createDatabase(dbPath, encryption, options = {}) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner', 'user')),
      display_mode TEXT NOT NULL DEFAULT 'grouped' CHECK(display_mode IN ('grouped', 'separate')),
      labels_json TEXT NOT NULL DEFAULT '{}',
      expires_at INTEGER NULL,
      archived_at INTEGER NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nodes (
      id TEXT PRIMARY KEY,
      owner_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      labels_json TEXT NOT NULL DEFAULT '{}',
      sort_order INTEGER NOT NULL DEFAULT 0,
      encrypted_payload TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_nodes_owner ON nodes(owner_id);

    CREATE TABLE IF NOT EXISTS node_groups (
      id TEXT PRIMARY KEY,
      owner_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      labels_json TEXT NOT NULL DEFAULT '{}',
      node_ids_json TEXT NOT NULL DEFAULT '[]',
      subscription_ids_json TEXT NOT NULL DEFAULT '[]',
      label_selector TEXT NOT NULL DEFAULT '',
      overrides_json TEXT NOT NULL DEFAULT '{}',
      script_binding_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_node_groups_owner ON node_groups(owner_id);

    -- Upstream Subscription Sources (auto-pull, manual-fetch with optional proxy, or manual-input)
    CREATE TABLE IF NOT EXISTS subscription_sources (
      id TEXT PRIMARY KEY,
      owner_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      labels_json TEXT NOT NULL DEFAULT '{}',
      mode TEXT NOT NULL DEFAULT 'auto' CHECK(mode IN ('auto', 'manual_fetch', 'manual_input')),
      format TEXT NOT NULL DEFAULT '',
      auto_interval_sec INTEGER NOT NULL DEFAULT 3600,
      user_agent TEXT NOT NULL DEFAULT '',
      script_binding_json TEXT NOT NULL DEFAULT '{}',
      cache_enabled INTEGER NOT NULL DEFAULT 1,
      cache_ttl INTEGER NOT NULL DEFAULT 300,
      content_hash TEXT NOT NULL DEFAULT '',
      last_fetched_at INTEGER NULL,
      last_fetch_status TEXT NOT NULL DEFAULT 'idle',
      last_fetch_error TEXT NOT NULL DEFAULT '',
      content_updated_at INTEGER NULL,
      encrypted_payload TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sub_sources_owner ON subscription_sources(owner_id);
    CREATE INDEX IF NOT EXISTS idx_sub_sources_mode ON subscription_sources(mode);

    -- Open target platform string ('*' for universal, or 'sing-box', 'mihomo', ...)
    CREATE TABLE IF NOT EXISTS overrides (
      id TEXT PRIMARY KEY,
      owner_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      target TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'json' CHECK(format IN ('json', 'yaml', 'js')),
      version_range TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'inline' CHECK(source_type IN ('inline', 'remote')),
      remote_url TEXT NOT NULL DEFAULT '',
      cache_enabled INTEGER NOT NULL DEFAULT 1,
      cache_ttl INTEGER NOT NULL DEFAULT 300,
      cache_key TEXT NOT NULL DEFAULT '',
      cache_key_public INTEGER NOT NULL DEFAULT 0,
      labels_json TEXT NOT NULL DEFAULT '{}',
      encrypted_content TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_overrides_owner ON overrides(owner_id);

    CREATE TABLE IF NOT EXISTS secrets (
      id TEXT PRIMARY KEY,
      owner_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
      key_name TEXT NOT NULL,
      encrypted_value TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      labels_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_secrets_scope_key
      ON secrets(COALESCE(owner_id, '__global__'), key_name);

    -- Partitioned Script Library: 'request' | 'node_group' | 'node' | 'subscribe'
    CREATE TABLE IF NOT EXISTS scripts (
      id TEXT PRIMARY KEY,
      owner_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      script_type TEXT NOT NULL DEFAULT 'request' CHECK(script_type IN ('request', 'node_group', 'node', 'subscribe')),
      description TEXT NOT NULL DEFAULT '',
      labels_json TEXT NOT NULL DEFAULT '{}',
      source_type TEXT NOT NULL DEFAULT 'inline' CHECK(source_type IN ('inline', 'remote')),
      code TEXT NOT NULL DEFAULT '',
      remote_url TEXT NOT NULL DEFAULT '',
      cache_enabled INTEGER NOT NULL DEFAULT 1,
      cache_ttl INTEGER NOT NULL DEFAULT 300,
      cache_key TEXT NOT NULL DEFAULT '',
      cache_key_public INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scripts_owner ON scripts(owner_id);

    -- Standalone Pipeline resource: 5 mutually exclusive kinds ('request' | 'node_group' | 'node' | 'override' | 'subscribe')
    CREATE TABLE IF NOT EXISTS pipelines (
      id TEXT PRIMARY KEY,
      owner_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'request' CHECK(kind IN ('request', 'node_group', 'node', 'override', 'subscribe')),
      description TEXT NOT NULL DEFAULT '',
      labels_json TEXT NOT NULL DEFAULT '{}',
      steps_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pipelines_owner ON pipelines(owner_id);

    -- UserGroup tables: central authorization layer (including built-in Owner UserGroup)
    CREATE TABLE IF NOT EXISTS user_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '',
      labels_json TEXT NOT NULL DEFAULT '{}',
      node_label_selector TEXT NOT NULL DEFAULT '',
      is_owner_group INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_group_members (
      user_group_id TEXT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (user_group_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS user_group_node_grants (
      user_group_id TEXT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
      node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
      PRIMARY KEY (user_group_id, node_id)
    );

    CREATE TABLE IF NOT EXISTS user_group_node_group_grants (
      user_group_id TEXT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
      node_group_id TEXT NOT NULL REFERENCES node_groups(id) ON DELETE CASCADE,
      PRIMARY KEY (user_group_id, node_group_id)
    );

    CREATE TABLE IF NOT EXISTS user_group_pipeline_grants (
      user_group_id TEXT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
      pipeline_id TEXT NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
      PRIMARY KEY (user_group_id, pipeline_id)
    );

    CREATE TABLE IF NOT EXISTS user_group_subscription_grants (
      user_group_id TEXT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
      subscription_source_id TEXT NOT NULL REFERENCES subscription_sources(id) ON DELETE CASCADE,
      PRIMARY KEY (user_group_id, subscription_source_id)
    );

    CREATE TABLE IF NOT EXISTS subscription_links (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pipeline_id TEXT NULL REFERENCES pipelines(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      labels_json TEXT NOT NULL DEFAULT '{}',
      token TEXT NOT NULL UNIQUE,
      config_values_json TEXT NOT NULL DEFAULT '{}',
      expires_at INTEGER NULL,
      max_uses INTEGER NULL,
      used_count INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      security_audit INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sub_links_user ON subscription_links(user_id);

    CREATE TABLE IF NOT EXISTS subscription_access_logs (
      id TEXT PRIMARY KEY,
      link_id TEXT NOT NULL REFERENCES subscription_links(id) ON DELETE CASCADE,
      ip TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      status_code INTEGER NOT NULL DEFAULT 200,
      query_json TEXT NOT NULL DEFAULT '{}',
      requested_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sub_logs_link_time ON subscription_access_logs(link_id, requested_at DESC);

    CREATE TABLE IF NOT EXISTS cache_entries (
      cache_key TEXT PRIMARY KEY,
      value_text TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  // Safe schema evolution for pre-release local dev DBs
  ensureColumn(db, 'scripts', 'script_type', `TEXT NOT NULL DEFAULT 'request'`);
  ensureColumn(db, 'node_groups', 'script_binding_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn(db, 'node_groups', 'subscription_ids_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'user_groups', 'color', `TEXT NOT NULL DEFAULT ''`);

  // Upgrade scripts CHECK constraint if an existing dev SQLite file predates 'subscribe' script type
  const scriptsSql = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'scripts'`)
    .get()?.sql;
  if (scriptsSql && !scriptsSql.includes("'subscribe'")) {
    db.exec(`PRAGMA foreign_keys = OFF;`);
    db.exec(`
      CREATE TABLE scripts_v2 (
        id TEXT PRIMARY KEY,
        owner_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        script_type TEXT NOT NULL DEFAULT 'request' CHECK(script_type IN ('request', 'node_group', 'node', 'subscribe')),
        description TEXT NOT NULL DEFAULT '',
        labels_json TEXT NOT NULL DEFAULT '{}',
        source_type TEXT NOT NULL DEFAULT 'inline' CHECK(source_type IN ('inline', 'remote')),
        code TEXT NOT NULL DEFAULT '',
        remote_url TEXT NOT NULL DEFAULT '',
        cache_enabled INTEGER NOT NULL DEFAULT 1,
        cache_ttl INTEGER NOT NULL DEFAULT 300,
        cache_key TEXT NOT NULL DEFAULT '',
        cache_key_public INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO scripts_v2 (id, owner_id, name, script_type, description, labels_json, source_type, code, remote_url, cache_enabled, cache_ttl, cache_key, cache_key_public, created_at, updated_at)
      SELECT id, owner_id, name, script_type, description, labels_json, source_type, code, remote_url, cache_enabled, cache_ttl, cache_key, cache_key_public, created_at, updated_at FROM scripts;
      DROP TABLE scripts;
      ALTER TABLE scripts_v2 RENAME TO scripts;
      CREATE INDEX IF NOT EXISTS idx_scripts_owner ON scripts(owner_id);
    `);
    db.exec(`PRAGMA foreign_keys = ON;`);
  }

  // Upgrade pipelines CHECK constraint if an existing dev SQLite file predates 'subscribe' kind
  const pipeSql = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'pipelines'`)
    .get()?.sql;
  if (pipeSql && (!pipeSql.includes('node_group') || !pipeSql.includes("'subscribe'"))) {
    db.exec(`PRAGMA foreign_keys = OFF;`);
    db.exec(`
      CREATE TABLE pipelines_v2 (
        id TEXT PRIMARY KEY,
        owner_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'request' CHECK(kind IN ('request', 'node_group', 'node', 'override', 'subscribe')),
        description TEXT NOT NULL DEFAULT '',
        labels_json TEXT NOT NULL DEFAULT '{}',
        steps_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO pipelines_v2 (id, owner_id, name, kind, description, labels_json, steps_json, created_at, updated_at)
      SELECT id, owner_id, name, kind, description, labels_json, steps_json, created_at, updated_at FROM pipelines;
      DROP TABLE pipelines;
      ALTER TABLE pipelines_v2 RENAME TO pipelines;
      CREATE INDEX IF NOT EXISTS idx_pipelines_owner ON pipelines(owner_id);
    `);
    db.exec(`PRAGMA foreign_keys = ON;`);
  }

  // Ensure built-in Owner UserGroup exists
  const ensureOwnerGroup = () => {
    const existing = db.prepare(`SELECT id FROM user_groups WHERE is_owner_group = 1 LIMIT 1`).get();
    let ownerGroupId = existing?.id;
    if (!ownerGroupId) {
      const byName = db.prepare(`SELECT id FROM user_groups WHERE name = 'Owner' LIMIT 1`).get();
      if (byName) {
        db.prepare(`UPDATE user_groups SET is_owner_group = 1 WHERE id = ?`).run(byName.id);
        ownerGroupId = byName.id;
      } else {
        const now = Date.now();
        ownerGroupId = SYSTEM_OWNER_GROUP_ID;
        db.prepare(
          `INSERT INTO user_groups (id, name, description, labels_json, node_label_selector, is_owner_group, created_at, updated_at)
           VALUES (?, 'Owner', 'System administrator group', '{}', '', 1, ?, ?)`,
        ).run(ownerGroupId, now, now);
      }
    }

    const legacyOwners = db.prepare(`SELECT id FROM users WHERE role = 'owner'`).all();
    const insMember = db.prepare(
      `INSERT OR IGNORE INTO user_group_members (user_group_id, user_id) VALUES (?, ?)`,
    );
    for (const u of legacyOwners) insMember.run(ownerGroupId, u.id);
    return ownerGroupId;
  };

  const ownerGroupId = ensureOwnerGroup();

  const getOwnerGroupId = () => {
    const row = db.prepare(`SELECT id FROM user_groups WHERE is_owner_group = 1 LIMIT 1`).get();
    return row?.id || ownerGroupId;
  };

  const isUserOwner = (userId) => {
    if (!userId) return false;
    const row = db
      .prepare(
        `SELECT 1 AS found FROM user_group_members m
         INNER JOIN user_groups ug ON ug.id = m.user_group_id
         WHERE m.user_id = ? AND ug.is_owner_group = 1
         LIMIT 1`,
      )
      .get(userId);
    return Boolean(row);
  };

  const countOwnerMembers = () => {
    const row = db
      .prepare(
        `SELECT COUNT(DISTINCT m.user_id) AS cnt FROM user_group_members m
         INNER JOIN user_groups ug ON ug.id = m.user_group_id
         WHERE ug.is_owner_group = 1`,
      )
      .get();
    return Number(row?.cnt || 0);
  };

  if (options.ownerUsername && options.ownerPassword) {
    if (countOwnerMembers() === 0) {
      const now = Date.now();
      const uid = crypto.randomUUID();
      db.prepare(
        `INSERT INTO users (id, username, password_hash, role, display_mode, created_at, updated_at)
         VALUES (?, ?, ?, 'owner', 'grouped', ?, ?)`,
      ).run(
        uid,
        options.ownerUsername.trim(),
        hashPassword(options.ownerPassword),
        now,
        now,
      );
      db.prepare(
        `INSERT OR IGNORE INTO user_group_members (user_group_id, user_id) VALUES (?, ?)`,
      ).run(getOwnerGroupId(), uid);
    }
  }

  const syncExpiredUsers = () => {
    const now = Date.now();
    db.prepare(
      `UPDATE users
       SET archived_at = ?, updated_at = ?
       WHERE id NOT IN (
         SELECT m.user_id FROM user_group_members m
         INNER JOIN user_groups ug ON ug.id = m.user_group_id
         WHERE ug.is_owner_group = 1
       )
         AND archived_at IS NULL
         AND expires_at IS NOT NULL
         AND expires_at <= ?`,
    ).run(now, now, now);
  };

  const hydrateNode = (row) => {
    if (!row) return null;
    const payload = encryption.decryptJson(row.encrypted_payload);
    return {
      id: row.id,
      ownerId: row.owner_id,
      isPrivate: row.owner_id !== null,
      name: row.name,
      type: row.type,
      labels: normalizeLabels(JSON.parse(row.labels_json || '{}')),
      sortOrder: Number(row.sort_order || 0),
      config: payload.config || {},
      overrides: payload.overrides || {},
      anonymousOverrides: payload.anonymousOverrides || {},
      scriptBinding: normalizeScriptBinding(payload.scriptBinding),
      notes: payload.notes || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  const hydrateOverride = (row) => {
    if (!row) return null;
    const format = row.format || 'json';
    const sourceType = row.source_type || 'inline';
    let content = '';
    if (sourceType === 'inline' && row.encrypted_content) {
      content =
        format === 'js'
          ? encryption.decryptString(row.encrypted_content)
          : encryption.decryptJson(row.encrypted_content);
    }
    return {
      id: row.id,
      ownerId: row.owner_id,
      isPrivate: row.owner_id !== null,
      name: row.name,
      target: row.target,
      format,
      versionRange: row.version_range || '',
      sourceType,
      remoteUrl: row.remote_url || '',
      cacheEnabled: row.cache_enabled !== 0,
      cacheTtl: Number(row.cache_ttl || 300),
      cacheKey: row.cache_key_public ? row.cache_key : '',
      internalCacheKey: row.cache_key || '',
      cacheKeyPublic: Boolean(row.cache_key_public),
      labels: normalizeLabels(JSON.parse(row.labels_json || '{}')),
      content,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  const hydrateScript = (row) => {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      isPrivate: row.owner_id !== null,
      name: row.name,
      scriptType: row.script_type || 'request',
      description: row.description || '',
      labels: normalizeLabels(JSON.parse(row.labels_json || '{}')),
      sourceType: row.source_type || 'inline',
      code: row.code || '',
      remoteUrl: row.remote_url || '',
      cacheEnabled: Boolean(row.cache_enabled),
      cacheTtl: Number(row.cache_ttl || 300),
      cacheKey: row.cache_key_public ? row.cache_key : '',
      internalCacheKey: row.cache_key || '',
      cacheKeyPublic: Boolean(row.cache_key_public),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  const hydratePipeline = (row) => {
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      isPrivate: row.owner_id !== null,
      name: row.name,
      kind: row.kind || 'request',
      description: row.description || '',
      labels: normalizeLabels(JSON.parse(row.labels_json || '{}')),
      steps: JSON.parse(row.steps_json || '[]'),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  const hydrateGroup = (row, allNodesForExpansion = null) => {
    if (!row) return null;
    const staticNodeIds = JSON.parse(row.node_ids_json || '[]');
    const subscriptionIds = JSON.parse(row.subscription_ids_json || '[]');
    const labelSelector = row.label_selector || '';
    let resolvedNodeIds = [...staticNodeIds];

    if (labelSelector && Array.isArray(allNodesForExpansion)) {
      const seen = new Set(resolvedNodeIds);
      for (const n of allNodesForExpansion) {
        if (!seen.has(n.id) && matchesLabelSelector(n.labels, labelSelector)) {
          seen.add(n.id);
          resolvedNodeIds.push(n.id);
        }
      }
    }

    let rawBinding = {};
    try {
      rawBinding = JSON.parse(row.script_binding_json || '{}');
    } catch {
      rawBinding = {};
    }

    return {
      id: row.id,
      ownerId: row.owner_id,
      isPrivate: row.owner_id !== null,
      name: row.name,
      labels: normalizeLabels(JSON.parse(row.labels_json || '{}')),
      nodeIds: staticNodeIds,
      resolvedNodeIds,
      subscriptionIds: Array.isArray(subscriptionIds) ? subscriptionIds : [],
      labelSelector,
      overrides: JSON.parse(row.overrides_json || '{}'),
      scriptBinding: normalizeScriptBinding(rawBinding),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  const checkIsOwner = (user) =>
    Boolean(user?.isOwner || user?.role === 'owner' || isUserOwner(user?.id));

  const sanitizeFetchResponse = (fr, includeSecrets) => {
    if (!fr || typeof fr !== 'object') return null;
    if (includeSecrets) return fr;
    const safeHeaders = {};
    const userinfo = fr.headers?.['subscription-userinfo'];
    if (userinfo !== undefined) {
      safeHeaders['subscription-userinfo'] = userinfo;
    }
    return {
      status: fr.status,
      statusText: fr.statusText || '',
      ok: Boolean(fr.ok),
      fetchedAt: fr.fetchedAt ?? null,
      ...(Object.keys(safeHeaders).length > 0 ? { headers: safeHeaders } : {}),
    };
  };

  const hydrateSubscriptionSource = (
    row,
    { includeSecrets = false, includeDiagnostics = includeSecrets } = {},
  ) => {
    if (!row) return null;
    const payload = row.encrypted_payload ? encryption.decryptJson(row.encrypted_payload) : {};
    let rawBinding = {};
    try {
      rawBinding = JSON.parse(row.script_binding_json || '{}');
    } catch {
      rawBinding = {};
    }
    const rawContent = typeof payload.rawContent === 'string' ? payload.rawContent : '';
    const base = {
      id: row.id,
      ownerId: row.owner_id,
      isPrivate: row.owner_id !== null,
      name: row.name,
      labels: normalizeLabels(JSON.parse(row.labels_json || '{}')),
      mode: row.mode || 'auto',
      format: row.format || '',
      autoIntervalSec: Number(row.auto_interval_sec || 3600),
      userAgent: row.user_agent || '',
      scriptBinding: normalizeScriptBinding(rawBinding),
      cacheEnabled: row.cache_enabled !== 0,
      cacheTtl: Number(row.cache_ttl || 300),
      contentHash: row.content_hash || '',
      lastFetchedAt: row.last_fetched_at ?? null,
      lastFetchStatus: row.last_fetch_status || 'idle',
      lastFetchError: includeDiagnostics ? row.last_fetch_error || '' : '',
      contentUpdatedAt: row.content_updated_at ?? null,
      hasContent: rawContent.length > 0,
      contentLength: rawContent.length,
      hasProxy: Boolean(payload.proxyUrl),
      fetchResponse: sanitizeFetchResponse(payload.fetchResponse, includeSecrets),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    if (includeSecrets) {
      return {
        ...base,
        url: payload.url || '',
        proxyUrl: payload.proxyUrl || '',
        headers: payload.headers && typeof payload.headers === 'object' ? payload.headers : {},
        rawContent,
      };
    }
    return base;
  };

  const isSubscriptionSourceAccessible = (user, sourceId) => {
    if (!user || !sourceId) return false;
    const row = db
      .prepare(`SELECT id, owner_id FROM subscription_sources WHERE id = ?`)
      .get(sourceId);
    if (!row) return false;
    const isOwner = checkIsOwner(user);
    if (isOwner) return row.owner_id === null || row.owner_id === user.id;
    if (row.owner_id === user.id) return true;
    if (row.owner_id !== null) return false;

    const directGrant = db
      .prepare(
        `SELECT 1 FROM user_group_subscription_grants g
         INNER JOIN user_group_members m ON m.user_group_id = g.user_group_id
         WHERE m.user_id = ? AND g.subscription_source_id = ? LIMIT 1`,
      )
      .get(user.id, sourceId);
    if (directGrant) return true;

    const grantedGroupRows = db
      .prepare(
        `SELECT DISTINCT ng.subscription_ids_json FROM node_groups ng
         INNER JOIN user_group_node_group_grants g ON g.node_group_id = ng.id
         INNER JOIN user_group_members m ON m.user_group_id = g.user_group_id
         WHERE m.user_id = ? AND ng.owner_id IS NULL`,
      )
      .all(user.id);
    for (const gRow of grantedGroupRows) {
      try {
        const subIds = JSON.parse(gRow.subscription_ids_json || '[]');
        if (Array.isArray(subIds) && subIds.includes(sourceId)) return true;
      } catch {
        // ignore
      }
    }
    return false;
  };

  const listAccessibleSubscriptionSources = (user, { includeSecrets = false } = {}) => {
    const isOwner = checkIsOwner(user);
    const hydrateForUser = (row) => {
      const canEdit = isOwner
        ? row.owner_id === null || row.owner_id === user.id
        : row.owner_id === user.id;
      return hydrateSubscriptionSource(row, {
        includeSecrets,
        includeDiagnostics: includeSecrets || canEdit,
      });
    };
    if (isOwner) {
      return db
        .prepare(
          `SELECT * FROM subscription_sources WHERE owner_id IS NULL OR owner_id = ? ORDER BY created_at ASC`,
        )
        .all(user.id)
        .map(hydrateForUser);
    }

    const sourceMap = new Map();
    const privateRows = db
      .prepare(`SELECT * FROM subscription_sources WHERE owner_id = ? ORDER BY created_at ASC`)
      .all(user.id);
    for (const row of privateRows) {
      sourceMap.set(row.id, hydrateForUser(row));
    }

    const grantedGlobalRows = db
      .prepare(
        `SELECT DISTINCT ss.* FROM subscription_sources ss
         INNER JOIN user_group_subscription_grants g ON g.subscription_source_id = ss.id
         INNER JOIN user_group_members m ON m.user_group_id = g.user_group_id
         WHERE m.user_id = ? AND ss.owner_id IS NULL
         ORDER BY ss.created_at ASC`,
      )
      .all(user.id);
    for (const row of grantedGlobalRows) {
      sourceMap.set(row.id, hydrateForUser(row));
    }

    // Also inherit global subscription sources referenced by granted global NodeGroups
    const grantedGroupRows = db
      .prepare(
        `SELECT DISTINCT ng.subscription_ids_json FROM node_groups ng
         INNER JOIN user_group_node_group_grants g ON g.node_group_id = ng.id
         INNER JOIN user_group_members m ON m.user_group_id = g.user_group_id
         WHERE m.user_id = ? AND ng.owner_id IS NULL`,
      )
      .all(user.id);
    const getGlobalSource = db.prepare(
      `SELECT * FROM subscription_sources WHERE id = ? AND owner_id IS NULL`,
    );
    for (const gRow of grantedGroupRows) {
      let subIds = [];
      try {
        subIds = JSON.parse(gRow.subscription_ids_json || '[]');
      } catch {
        subIds = [];
      }
      for (const sid of subIds) {
        if (!sourceMap.has(sid)) {
          const sRow = getGlobalSource.get(sid);
          if (sRow) sourceMap.set(sRow.id, hydrateForUser(sRow));
        }
      }
    }

    return Array.from(sourceMap.values()).sort((a, b) => a.createdAt - b.createdAt);
  };

  const listAccessibleNodes = (user) => {
    const isOwner = checkIsOwner(user);
    if (isOwner) {
      return db
        .prepare(
          `SELECT * FROM nodes WHERE owner_id IS NULL OR owner_id = ? ORDER BY sort_order ASC, created_at ASC`,
        )
        .all(user.id)
        .map(hydrateNode);
    }

    const allGlobalNodes = db
      .prepare(`SELECT * FROM nodes WHERE owner_id IS NULL ORDER BY sort_order ASC, created_at ASC`)
      .all()
      .map(hydrateNode);
    const globalById = new Map(allGlobalNodes.map((n) => [n.id, n]));
    const nodeMap = new Map();

    const privateRows = db
      .prepare(`SELECT * FROM nodes WHERE owner_id = ? ORDER BY sort_order ASC, created_at ASC`)
      .all(user.id);
    for (const row of privateRows) nodeMap.set(row.id, hydrateNode(row));

    const directIds = db
      .prepare(
        `SELECT DISTINCT g.node_id FROM user_group_node_grants g
         INNER JOIN user_group_members m ON m.user_group_id = g.user_group_id
         WHERE m.user_id = ?`,
      )
      .all(user.id)
      .map((r) => r.node_id);
    for (const nid of directIds) {
      if (globalById.has(nid)) nodeMap.set(nid, globalById.get(nid));
    }

    const ugSelectors = db
      .prepare(
        `SELECT DISTINCT ug.node_label_selector FROM user_groups ug
         INNER JOIN user_group_members m ON m.user_group_id = ug.id
         WHERE m.user_id = ? AND ug.node_label_selector != ''`,
      )
      .all(user.id)
      .map((r) => r.node_label_selector);
    for (const selector of ugSelectors) {
      for (const n of allGlobalNodes) {
        if (!nodeMap.has(n.id) && matchesLabelSelector(n.labels, selector)) {
          nodeMap.set(n.id, n);
        }
      }
    }

    const grantedGroupRows = db
      .prepare(
        `SELECT DISTINCT ng.* FROM node_groups ng
         INNER JOIN user_group_node_group_grants g ON g.node_group_id = ng.id
         INNER JOIN user_group_members m ON m.user_group_id = g.user_group_id
         WHERE m.user_id = ? AND ng.owner_id IS NULL`,
      )
      .all(user.id);
    for (const gRow of grantedGroupRows) {
      for (const nid of JSON.parse(gRow.node_ids_json || '[]')) {
        if (globalById.has(nid)) nodeMap.set(nid, globalById.get(nid));
      }
      if (gRow.label_selector) {
        for (const n of allGlobalNodes) {
          if (!nodeMap.has(n.id) && matchesLabelSelector(n.labels, gRow.label_selector)) {
            nodeMap.set(n.id, n);
          }
        }
      }
    }

    return Array.from(nodeMap.values()).sort(
      (a, b) => (a.sortOrder - b.sortOrder) || (a.createdAt - b.createdAt),
    );
  };

  const listAccessibleGroups = (user) => {
    const isOwner = checkIsOwner(user);
    const accessibleNodes = listAccessibleNodes(user);
    const rows = isOwner
      ? db
          .prepare(
            `SELECT * FROM node_groups WHERE owner_id IS NULL OR owner_id = ? ORDER BY created_at ASC`,
          )
          .all(user.id)
      : db
          .prepare(
            `SELECT DISTINCT ng.* FROM node_groups ng
             WHERE ng.owner_id = ?
                OR ng.id IN (
                  SELECT g.node_group_id FROM user_group_node_group_grants g
                  INNER JOIN user_group_members m ON m.user_group_id = g.user_group_id
                  WHERE m.user_id = ?
                )
             ORDER BY ng.created_at ASC`,
          )
          .all(user.id, user.id);

    return rows.map((row) => {
      const hydrated = hydrateGroup(row, accessibleNodes);
      return { ...hydrated, nodeIds: hydrated.resolvedNodeIds, staticNodeIds: hydrated.nodeIds };
    });
  };

  const listAccessibleOverridesMap = (user) => {
    const rows = db
      .prepare(`SELECT * FROM overrides WHERE owner_id IS NULL OR owner_id = ?`)
      .all(user.id);
    const map = {};
    for (const row of rows) map[row.id] = hydrateOverride(row);
    return map;
  };

  const listAccessiblePipelines = (user) => {
    const isOwner = checkIsOwner(user);
    const rows = isOwner
      ? db
          .prepare(
            `SELECT * FROM pipelines WHERE owner_id IS NULL OR owner_id = ? ORDER BY created_at ASC`,
          )
          .all(user.id)
      : db
          .prepare(
            `SELECT DISTINCT p.* FROM pipelines p
             WHERE p.owner_id = ?
                OR (p.kind IN ('override', 'node_group', 'node', 'subscribe') AND p.owner_id IS NULL)
                OR p.id IN (
                  SELECT g.pipeline_id FROM user_group_pipeline_grants g
                  INNER JOIN user_group_members m ON m.user_group_id = g.user_group_id
                  WHERE m.user_id = ?
                )
             ORDER BY p.created_at ASC`,
          )
          .all(user.id, user.id);
    return rows.map((r) => ({
      ...hydratePipeline(r),
      canEdit: isOwner ? r.owner_id === null || r.owner_id === user.id : r.owner_id === user.id,
    }));
  };

  const listAccessibleOverridePipelinesMap = (user) => {
    const all = listAccessiblePipelines(user).filter((p) => p.kind === 'override');
    const map = {};
    for (const p of all) map[p.id] = p;
    return map;
  };

  /**
   * Resolve a script-based Pipeline (`request`, `node_group`, or `node`) into ordered script records.
   */
  const resolvePipelineScripts = (pipeline) => {
    if (!pipeline || pipeline.kind === 'override') return [];
    const stmt = db.prepare(`SELECT * FROM scripts WHERE id = ?`);
    const result = [];
    for (const step of pipeline.steps || []) {
      if (step.enabled === false) continue;
      if (step.inlineScript) {
        result.push({ ...step.inlineScript, enabled: true });
        continue;
      }
      const row = stmt.get(step.scriptId);
      if (row) result.push({ ...hydrateScript(row), enabled: true });
    }
    return result;
  };

  /**
   * Synthesize a uniform executable Pipeline from a `scriptBinding`
   * (`{ mode: 'none' | 'script' | 'pipeline' | 'anonymous', scriptId, pipelineId, anonymousCode }`).
   * Single scripts and inline anonymous scripts are wrapped in an anonymous Pipeline so upper
   * execution layers ONLY deal with Pipeline APIs.
   */
  const isScriptAccessible = (user, scriptRow) => {
    if (!scriptRow || !user) return false;
    if (checkIsOwner(user)) {
      return scriptRow.owner_id === null || scriptRow.owner_id === user.id;
    }
    if (scriptRow.owner_id === user.id) return true;
    if (scriptRow.owner_id !== null) return false;
    const type = scriptRow.script_type || 'request';
    if (type === 'node_group' || type === 'node' || type === 'subscribe') return true;
    const pipelines = listAccessiblePipelines(user);
    return pipelines.some((p) => (p.steps || []).some((st) => st.scriptId === scriptRow.id));
  };

  const synthesizeExecutablePipeline = (
    binding,
    { kind, user, ownerId = null, namePrefix = 'anon' } = {},
  ) => {
    const norm = normalizeScriptBinding(binding);
    if (norm.mode === 'none') return null;

    if (norm.mode === 'pipeline' && norm.pipelineId) {
      const accessible = listAccessiblePipelines(user);
      const found = accessible.find((p) => p.id === norm.pipelineId && (!kind || p.kind === kind));
      return found || null;
    }

    if (norm.mode === 'script' && norm.scriptId) {
      const row = db.prepare(`SELECT * FROM scripts WHERE id = ?`).get(norm.scriptId);
      if (!row) return null;
      if (kind && row.script_type !== kind) return null;
      if (user && !isScriptAccessible(user, row)) return null;
      return {
        id: `anon:pipeline:script:${row.id}`,
        name: `anon:${namePrefix}:${row.name}`,
        kind: kind || row.script_type || 'request',
        isAnonymous: true,
        steps: [{ scriptId: row.id, enabled: true }],
      };
    }

    if (norm.mode === 'anonymous' && norm.anonymousCode && norm.anonymousCode.trim()) {
      const syntheticId = `anon:script:${namePrefix}`;
      return {
        id: `anon:pipeline:${namePrefix}`,
        name: `anon:${namePrefix}`,
        kind: kind || 'node_group',
        isAnonymous: true,
        steps: [
          {
            scriptId: syntheticId,
            enabled: true,
            inlineScript: {
              id: syntheticId,
              ownerId,
              isPrivate: ownerId !== null,
              name: `anon:${namePrefix}`,
              scriptType: kind || 'node_group',
              sourceType: 'inline',
              code: norm.anonymousCode,
              enabled: true,
            },
          },
        ],
      };
    }

    return null;
  };

  const getSecretForExecution = (user, keyName, { allowGlobal = false } = {}) => {
    const userRow = db
      .prepare(`SELECT encrypted_value FROM secrets WHERE owner_id = ? AND key_name = ?`)
      .get(user.id, keyName);
    if (userRow) return encryption.decryptString(userRow.encrypted_value);
    if (checkIsOwner(user) || allowGlobal) {
      const globalRow = db
        .prepare(`SELECT encrypted_value FROM secrets WHERE owner_id IS NULL AND key_name = ?`)
        .get(keyName);
      if (globalRow) return encryption.decryptString(globalRow.encrypted_value);
    }
    return null;
  };

  const listUserPipelineScripts = (userId) => {
    const userRow = db.prepare(`SELECT id FROM users WHERE id = ?`).get(userId);
    if (!userRow) return [];

    const grantedRequestPipelines = db
      .prepare(
        `SELECT DISTINCT p.* FROM pipelines p
         INNER JOIN user_group_pipeline_grants g ON g.pipeline_id = p.id
         INNER JOIN user_group_members m ON m.user_group_id = g.user_group_id
         WHERE m.user_id = ? AND p.kind = 'request'
         ORDER BY p.created_at ASC`,
      )
      .all(userId)
      .map(hydratePipeline);
    if (grantedRequestPipelines.length > 0) {
      return resolvePipelineScripts(grantedRequestPipelines[0]);
    }

    const pipelines = listAccessiblePipelines({
      id: userRow.id,
      isOwner: isUserOwner(userRow.id),
      role: isUserOwner(userRow.id) ? 'owner' : 'user',
    }).filter((p) => p.kind === 'request');
    if (pipelines.length > 0) {
      return resolvePipelineScripts(pipelines[0]);
    }
    return [];
  };

  const recordSubscriptionAccess = ({ linkId, ip, userAgent, statusCode, query }) => {
    const id = crypto.randomUUID();
    const now = Date.now();
    db.prepare(
      `INSERT INTO subscription_access_logs (id, link_id, ip, user_agent, status_code, query_json, requested_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      linkId,
      String(ip || ''),
      String(userAgent || ''),
      Number(statusCode || 200),
      JSON.stringify(query || {}),
      now,
    );
    // Prune older entries beyond latest 500 per link
    db.prepare(
      `DELETE FROM subscription_access_logs
       WHERE link_id = ? AND id NOT IN (
         SELECT id FROM subscription_access_logs WHERE link_id = ? ORDER BY requested_at DESC LIMIT 500
       )`,
    ).run(linkId, linkId);
  };

  const listSubscriptionAccessLogs = (linkId, limit = 100) => {
    const rows = db
      .prepare(
        `SELECT * FROM subscription_access_logs WHERE link_id = ? ORDER BY requested_at DESC LIMIT ?`,
      )
      .all(linkId, Math.max(1, Math.min(500, Number(limit || 100))));
    return rows.map((r) => ({
      id: r.id,
      linkId: r.link_id,
      ip: r.ip,
      userAgent: r.user_agent,
      statusCode: Number(r.status_code || 200),
      query: JSON.parse(r.query_json || '{}'),
      requestedAt: r.requested_at,
    }));
  };

  const getCache = (cacheKey) => {
    const row = db
      .prepare(`SELECT value_text, expires_at FROM cache_entries WHERE cache_key = ?`)
      .get(String(cacheKey));
    if (row && row.expires_at >= Date.now()) {
      return row.value_text;
    }
    return null;
  };

  const setCache = (cacheKey, valueText, ttlMs) => {
    const now = Date.now();
    const expiresAt = now + Math.max(1000, Number(ttlMs || 300000));
    db.prepare(
      `INSERT INTO cache_entries (cache_key, value_text, expires_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(cache_key) DO UPDATE SET
         value_text = excluded.value_text,
         expires_at = excluded.expires_at,
         updated_at = excluded.updated_at`,
    ).run(String(cacheKey), String(valueText), expiresAt, now);
  };

  const clearCache = (cacheKey = '') => {
    if (cacheKey) {
      const res = db.prepare(`DELETE FROM cache_entries WHERE cache_key = ?`).run(String(cacheKey));
      return Number(res.changes || 0);
    }
    const res = db.prepare(`DELETE FROM cache_entries`).run();
    return Number(res.changes || 0);
  };

  const clearCacheByPrefix = (prefix) => {
    if (!prefix) return 0;
    const escaped = String(prefix).replace(/[\\%_]/g, '\\$&');
    const res = db
      .prepare(`DELETE FROM cache_entries WHERE cache_key LIKE ? ESCAPE '\\'`)
      .run(`${escaped}%`);
    return Number(res.changes || 0);
  };

  const getEncryptedCache = (cacheKey) => {
    const cipher = getCache(cacheKey);
    if (cipher === null) return null;
    try {
      return encryption.decryptJson(cipher);
    } catch {
      return null;
    }
  };

  const setEncryptedCache = (cacheKey, valueObj, ttlMs) => {
    const cipher = encryption.encryptJson(valueObj);
    setCache(cacheKey, cipher, ttlMs);
  };

  const clearSubscriptionSourceCache = (sourceId) => {
    if (!sourceId) return 0;
    const res = db
      .prepare(`DELETE FROM cache_entries WHERE cache_key LIKE ?`)
      .run(`sub_src:${String(sourceId)}:%`);
    return Number(res.changes || 0);
  };

  return {
    raw: db,
    encryption,
    getOwnerGroupId,
    isUserOwner,
    countOwnerMembers,
    syncExpiredUsers,
    hydrateNode,
    hydrateOverride,
    hydrateScript,
    hydratePipeline,
    hydrateGroup,
    hydrateSubscriptionSource,
    isSubscriptionSourceAccessible,
    isScriptAccessible,
    listAccessibleNodes,
    listAccessibleGroups,
    listAccessibleSubscriptionSources,
    listAccessibleOverridesMap,
    listAccessibleOverridePipelinesMap,
    listAccessiblePipelines,
    resolvePipelineScripts,
    synthesizeExecutablePipeline,
    getSecretForExecution,
    listUserPipelineScripts,
    recordSubscriptionAccess,
    listSubscriptionAccessLogs,
    getCache,
    setCache,
    getEncryptedCache,
    setEncryptedCache,
    clearCache,
    clearCacheByPrefix,
    clearSubscriptionSourceCache,
    close() {
      db.close();
    },
  };
}
