/**
 * Dedicated encryption, password hashing, and HS256 JWT module.
 * All sensitive backend records (nodes, overrides, secrets) pass through this layer.
 *
 * Ciphertext format: "v1:<base64_iv>:<base64_ciphertext>:<base64_auth_tag>"
 */

import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const FORMAT_VERSION = 'v1';
const IV_BYTES = 12;

/**
 * Create an AES-256-GCM encryption layer bound to a 32-byte master key.
 *
 * @param {Buffer} keyBuffer 32-byte symmetric encryption key
 */
export function createEncryptionLayer(keyBuffer) {
  if (!Buffer.isBuffer(keyBuffer) || keyBuffer.length !== 32) {
    throw new Error('AES-256-GCM requires a 32-byte Buffer key');
  }

  return {
    encryptString(plaintext) {
      const iv = crypto.randomBytes(IV_BYTES);
      const cipher = crypto.createCipheriv(ALGORITHM, keyBuffer, iv);
      const encrypted = Buffer.concat([
        cipher.update(String(plaintext), 'utf8'),
        cipher.final(),
      ]);
      const authTag = cipher.getAuthTag();
      return `${FORMAT_VERSION}:${iv.toString('base64')}:${encrypted.toString('base64')}:${authTag.toString('base64')}`;
    },

    decryptString(encoded) {
      if (typeof encoded !== 'string') {
        throw new Error('Encrypted payload must be a string');
      }
      const parts = encoded.split(':');
      if (parts.length !== 4 || parts[0] !== FORMAT_VERSION) {
        throw new Error('Unsupported or malformed ciphertext format');
      }
      const iv = Buffer.from(parts[1], 'base64');
      const ciphertext = Buffer.from(parts[2], 'base64');
      const authTag = Buffer.from(parts[3], 'base64');

      const decipher = crypto.createDecipheriv(ALGORITHM, keyBuffer, iv);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return decrypted.toString('utf8');
    },

    encryptJson(value) {
      return this.encryptString(JSON.stringify(value));
    },

    decryptJson(encoded) {
      return JSON.parse(this.decryptString(encoded));
    },
  };
}

/**
 * Hash a user password using Node's native scrypt with a 16-byte random salt.
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('base64');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Verify a plaintext password against a stored scrypt hash in constant time.
 */
export function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedB64] = parts;
  const expected = Buffer.from(expectedB64, 'base64');
  const actual = crypto.scryptSync(String(password), salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/**
 * Generate a URL-safe high-entropy random token (for subscription links, IDs, etc.).
 */
export function generateRandomToken(byteLength = 32) {
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * Generate a high-entropy initial password using rejection-free unbiased CSPRNG sampling.
 * Guarantees at least one uppercase, lowercase, digit, and symbol while avoiding ambiguous glyphs (0/O/1/l/I).
 */
export function generateStrongPassword(length = 20) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_=+?';
  const all = upper + lower + digits + symbols;

  const pick = (charset) => charset[crypto.randomInt(0, charset.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  const targetLen = Math.max(16, Number(length || 20));
  while (chars.length < targetLen) {
    chars.push(pick(all));
  }
  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url').toString('utf8');
}

/**
 * Sign a compact HS256 JWT without third-party dependencies.
 */
export function signJwt(payload, secret, expiresInSec = 86400 * 7) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = { ...payload, iat: now, exp: now + expiresInSec };
  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(body))}`;
  const sig = crypto.createHmac('sha256', secret).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

/**
 * Verify and decode an HS256 JWT. Returns null if invalid or expired.
 */
export function verifyJwt(token, secret) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(signingInput).digest();
  const actualSig = Buffer.from(sigB64, 'base64url');
  if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
    return null;
  }
  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64));
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number' && payload.exp < now) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
