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
    corsOrigin:
      merged.corsOrigin !== undefined
        ? merged.corsOrigin
        : process.env.SUBSCRIPT_CORS_ORIGIN || true,
    serveStaticFrontend:
      merged.serveStaticFrontend !== undefined
        ? Boolean(merged.serveStaticFrontend)
        : process.env.SUBSCRIPT_SERVE_FRONTEND !== 'false',
    allowUserPrivateProxy:
      merged.allowUserPrivateProxy !== undefined
        ? Boolean(merged.allowUserPrivateProxy)
        : process.env.SUBSCRIPT_ALLOW_USER_PRIVATE_PROXY === 'true',
    subscriptionSchedulerIntervalMs: (() => {
      const raw =
        merged.subscriptionSchedulerIntervalMs !== undefined
          ? Number(merged.subscriptionSchedulerIntervalMs)
          : Number(process.env.SUBSCRIPT_SCHEDULER_INTERVAL_MS ?? 30000);
      return Number.isFinite(raw) ? raw : 30000;
    })(),
  };
}
