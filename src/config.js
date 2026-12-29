/**
 * Backend configuration loader supporting environment variables and optional JSON config file.
 * Supports:
 * - SUBSCRIPT_ENCRYPTION_KEY (Base64 encoded 32 bytes) or SUBSCRIPT_ENCRYPTION_KEY_FILE (32-byte binary file)
 * - SUBSCRIPT_LOGGER_FORMAT=console|json (default: console)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function loadConfigFile(filePath) {
  if (!filePath) return {};
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Configuration file not found: ${resolved}`);
  }
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}

export function resolveEncryptionKey(options = {}) {
  // Explicit caller options take precedence over process.env so tests and programmatic
  // callers passing encryptionKeyFile are not overridden by an ambient SUBSCRIPT_ENCRYPTION_KEY.
  const hasExplicitOpt = Boolean(options.encryptionKeyBase64 || options.encryptionKeyFile);
  const base64Key = hasExplicitOpt
    ? options.encryptionKeyBase64
    : process.env.SUBSCRIPT_ENCRYPTION_KEY;
  if (base64Key) {
    const buf = Buffer.from(base64Key.trim(), 'base64');
    if (buf.length !== 32) {
      throw new Error(
        `SUBSCRIPT_ENCRYPTION_KEY must decode to exactly 32 bytes (got ${buf.length} bytes)`,
      );
    }
    return buf;
  }

  const keyFile = hasExplicitOpt
    ? options.encryptionKeyFile
    : process.env.SUBSCRIPT_ENCRYPTION_KEY_FILE;
  if (keyFile) {
    const resolved = path.resolve(keyFile);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Encryption key file not found: ${resolved}`);
    }
    const buf = fs.readFileSync(resolved);
    if (buf.length !== 32) {
      throw new Error(
        `Binary encryption key file must be exactly 32 bytes (got ${buf.length} bytes)`,
      );
    }
    return buf;
  }

  throw new Error(
    'Master encryption key is required. Set SUBSCRIPT_ENCRYPTION_KEY (base64 32 bytes) or SUBSCRIPT_ENCRYPTION_KEY_FILE (path to 32-byte binary file).',
  );
}

export const DEFAULT_CORS_ALLOWED_HOSTS = ['sub.duaky.com', '127.0.0.1', 'localhost'];

function parseCorsOrigin(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return [...DEFAULT_CORS_ALLOWED_HOSTS];
  }
  if (typeof raw === 'boolean') return raw;
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean);
  }
  const s = String(raw).trim();
  const lower = s.toLowerCase();
  if (lower === 'true' || s === '*') return true;
  if (lower === 'false') return false;
  return s
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Build a `@fastify/cors` `origin` option from `config.corsOrigin`.
 * Supports boolean, wildcard `*`, exact origins (`https://sub.example.com`),
 * bare hostnames (`sub.duaky.com`, `localhost`, `127.0.0.1`), and wildcard subdomains (`*.duaky.com`).
 */
export function buildCorsOriginMatcher(corsOrigin) {
  if (corsOrigin === true || corsOrigin === false) return corsOrigin;
  const rules = Array.isArray(corsOrigin) ? corsOrigin : parseCorsOrigin(corsOrigin);
  if (rules === true || rules === false) return rules;
  if (!Array.isArray(rules) || rules.length === 0) return false;

  const normalizedRules = rules.map((r) => String(r || '').trim().toLowerCase()).filter(Boolean);

  return (origin, cb) => {
    // Allow requests without an Origin header (same-origin, curl, native proxy clients)
    if (!origin) return cb(null, true);
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      return cb(null, false);
    }
    const reqOrigin = parsed.origin.toLowerCase();
    const reqHost = parsed.hostname.toLowerCase();

    const allowed = normalizedRules.some((rule) => {
      if (rule === '*') return true;
      if (rule.includes('://')) {
        return reqOrigin === rule.replace(/\/+$/, '');
      }
      if (rule.startsWith('*.')) {
        const suffix = rule.slice(2);
        return reqHost === suffix || reqHost.endsWith(`.${suffix}`);
      }
      return reqHost === rule;
    });
    return cb(null, allowed);
  };
}

function parseTrustProxy(raw) {
  if (raw === undefined || raw === null || raw === '') return false;
  if (typeof raw === 'boolean' || typeof raw === 'number' || Array.isArray(raw)) return raw;
  const s = String(raw).trim();
  const lower = s.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  if (/^\d+$/.test(s)) return Number(s);
  if (s.includes(',')) {
    return s.split(',').map((x) => x.trim()).filter(Boolean);
  }
  return s;
}

export function loadConfig(overrides = {}) {
  const fileConfig = loadConfigFile(
    overrides.configFile || process.env.SUBSCRIPT_CONFIG_FILE || '',
  );
  const merged = { ...fileConfig, ...overrides };

  const encryptionKey =
    merged.encryptionKey instanceof Buffer
      ? merged.encryptionKey
      : resolveEncryptionKey(merged);

  const jwtSecret =
    merged.jwtSecret ||
    process.env.SUBSCRIPT_JWT_SECRET ||
    Buffer.from(
      crypto.hkdfSync('sha256', encryptionKey, Buffer.from('subscript-jwt-salt'), Buffer.from('jwt-hs256'), 32),
    ).toString('hex');

  const loggerFormat = String(
    merged.loggerFormat || process.env.SUBSCRIPT_LOGGER_FORMAT || 'console',
  )
    .trim()
    .toLowerCase();

  return {
    port: Number(merged.port || process.env.PORT || 3000),
    host: merged.host || process.env.HOST || '0.0.0.0',
    dbPath: merged.dbPath || process.env.SUBSCRIPT_DB_PATH || './data/subscript.sqlite',
    encryptionKey,
    jwtSecret,
    jwtExpiresInSec: Number(merged.jwtExpiresInSec || process.env.SUBSCRIPT_JWT_TTL || 86400 * 7),
    ownerUsername: merged.ownerUsername || process.env.SUBSCRIPT_OWNER_USERNAME || '',
    ownerPassword: merged.ownerPassword || process.env.SUBSCRIPT_OWNER_PASSWORD || '',
    resetRootPassword:
      merged.resetRootPassword !== undefined
        ? String(merged.resetRootPassword)
        : process.env.SUBSCRIPT_RESET_ROOT_PASSWORD || '',
    sandboxMemoryLimitMb: Number(
      merged.sandboxMemoryLimitMb || process.env.SUBSCRIPT_SANDBOX_MEMORY_MB || 64,
    ),
    sandboxTimeoutMs: Number(
      merged.sandboxTimeoutMs || process.env.SUBSCRIPT_SANDBOX_TIMEOUT_MS || 30000,
    ),
    defaultSecurityAudit:
      merged.defaultSecurityAudit !== undefined
        ? Boolean(merged.defaultSecurityAudit)
        : process.env.SUBSCRIPT_SECURITY_AUDIT === 'true',
    loggerFormat: loggerFormat === 'json' ? 'json' : 'console',
    loggerLevel: merged.loggerLevel || process.env.SUBSCRIPT_LOGGER_LEVEL || 'info',
    corsOrigin: parseCorsOrigin(
      merged.corsOrigin !== undefined ? merged.corsOrigin : process.env.SUBSCRIPT_CORS_ORIGIN,
    ),
    serveStaticFrontend:
      merged.serveStaticFrontend !== undefined
        ? Boolean(merged.serveStaticFrontend)
        : process.env.SUBSCRIPT_SERVE_FRONTEND !== 'false',
    allowUserPrivateProxy:
      merged.allowUserPrivateProxy !== undefined
        ? Boolean(merged.allowUserPrivateProxy)
        : process.env.SUBSCRIPT_ALLOW_USER_PRIVATE_PROXY === 'true',
    allowUserPrivateDns:
      merged.allowUserPrivateDns !== undefined
        ? Boolean(merged.allowUserPrivateDns)
        : process.env.SUBSCRIPT_ALLOW_USER_PRIVATE_DNS === 'true',
    trustProxy: parseTrustProxy(
      merged.trustProxy !== undefined ? merged.trustProxy : process.env.SUBSCRIPT_TRUST_PROXY,
    ),
    ipinfoToken:
      merged.ipinfoToken !== undefined
        ? String(merged.ipinfoToken || '')
        : process.env.SUBSCRIPT_IPINFO_TOKEN || '',
    geoipMmdbPath:
      merged.geoipMmdbPath || process.env.SUBSCRIPT_GEOIP_MMDB_PATH || './data/ipinfo_lite.mmdb',
    geoipBundledMmdbPath:
      merged.geoipBundledMmdbPath ||
      process.env.SUBSCRIPT_GEOIP_BUNDLED_MMDB_PATH ||
      './assets/ipinfo_lite.mmdb',
    geoipMmdbUrl:
      merged.geoipMmdbUrl !== undefined
        ? String(merged.geoipMmdbUrl || '')
        : process.env.SUBSCRIPT_GEOIP_MMDB_URL || '',
    geoipAutoUpdate:
      merged.geoipAutoUpdate !== undefined
        ? Boolean(merged.geoipAutoUpdate)
        : process.env.SUBSCRIPT_GEOIP_AUTO_UPDATE === 'true',
    geoipUpdateIntervalMs: (() => {
      const raw =
        merged.geoipUpdateIntervalMs !== undefined
          ? Number(merged.geoipUpdateIntervalMs)
          : Number(process.env.SUBSCRIPT_GEOIP_UPDATE_INTERVAL_MS ?? 86400000);
      return Number.isFinite(raw) ? raw : 86400000;
    })(),
    subscriptionSchedulerIntervalMs: (() => {
      const raw =
        merged.subscriptionSchedulerIntervalMs !== undefined
          ? Number(merged.subscriptionSchedulerIntervalMs)
          : Number(process.env.SUBSCRIPT_SCHEDULER_INTERVAL_MS ?? 30000);
      return Number.isFinite(raw) ? raw : 30000;
    })(),
  };
}
