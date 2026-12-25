import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createEncryptionLayer,
  hashPassword,
  verifyPassword,
  signJwt,
  verifyJwt,
  generateStrongPassword,
} from '../src/crypto/encryption.js';
import { resolveEncryptionKey } from '../src/config.js';

test('AES-256-GCM encryption layer encrypts uniquely and detects tampering', () => {
  const key = crypto.randomBytes(32);
  const layer = createEncryptionLayer(key);

  const payload = { server: '1.1.1.1', password: 'top-secret-password' };
  const c1 = layer.encryptJson(payload);
  const c2 = layer.encryptJson(payload);

  assert.notEqual(c1, c2, 'Random IV must produce distinct ciphertexts');
  assert.ok(c1.startsWith('v1:'));
  assert.deepEqual(layer.decryptJson(c1), payload);

  // Tamper ciphertext byte
  const parts = c1.split(':');
  parts[2] = Buffer.from('tampered').toString('base64');
  assert.throws(() => layer.decryptJson(parts.join(':')));
});

test('resolveEncryptionKey supports both base64 env and binary key file', () => {
  const raw = crypto.randomBytes(32);
  const fromB64 = resolveEncryptionKey({ encryptionKeyBase64: raw.toString('base64') });
  assert.deepEqual(fromB64, raw);

  const tmpFile = path.join(os.tmpdir(), `subscript-key-${Date.now()}.bin`);
  fs.writeFileSync(tmpFile, raw);
  try {
    const fromFile = resolveEncryptionKey({ encryptionKeyFile: tmpFile });
    assert.deepEqual(fromFile, raw);
  } finally {
    fs.unlinkSync(tmpFile);
  }

  assert.throws(() => resolveEncryptionKey({ encryptionKeyBase64: Buffer.from('short').toString('base64') }));
});

test('password hashing and HS256 JWT verification work reliably', () => {
  const hash = hashPassword('MySecurePass123');
  assert.equal(verifyPassword('MySecurePass123', hash), true);
  assert.equal(verifyPassword('WrongPass', hash), false);

  const token = signJwt({ sub: 'u1', role: 'owner' }, 'secret-key', 60);
  const decoded = verifyJwt(token, 'secret-key');
  assert.equal(decoded.sub, 'u1');
  assert.equal(decoded.role, 'owner');
  assert.equal(verifyJwt(token, 'wrong-key'), null);

  const pw = generateStrongPassword(20);
  assert.equal(pw.length, 20);
  assert.match(pw, /[A-Z]/);
  assert.match(pw, /[a-z]/);
  assert.match(pw, /[2-9]/);
  assert.match(pw, /[!@#$%^&*\-_=+?]/);
});
