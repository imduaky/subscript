import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createEncryptionLayer } from '../src/crypto/encryption.js';
import { createDatabase } from '../src/db/database.js';
import { executeScriptPipeline } from '../src/sandbox/runner.js';
import { createGeoIpService } from '../src/services/geoip.js';

function setupDb() {
  const enc = createEncryptionLayer(crypto.randomBytes(32));
  const db = createDatabase(':memory:', enc, {
    ownerUsername: 'admin',
    ownerPassword: 'password123',
  });
  const ownerRow = db.raw.prepare(`SELECT * FROM users WHERE username = 'admin'`).get();
  const owner = { id: ownerRow.id, username: ownerRow.username, role: 'owner', isOwner: true };
  return { db, owner };
}

test('full js-yaml v4, lib.ip + GeoIP CCA2, lib.region, lib.jsonc, lib.crypto, lib.url work inside isolated-vm', async () => {
  const { db, owner } = setupDb();
  const mockGeoip = {
    country(ip) {
      if (ip === '1.1.1.1') return 'AU';
      if (ip === '8.8.8.8') return 'US';
      if (ip === '203.80.96.10') return 'HK';
      return null;
    },
    lookup(ip) {
      if (ip === '203.80.96.10') {
        return {
          ip,
          countryCode: 'HK',
          country: 'Hong Kong',
          continentCode: 'AS',
          continent: 'Asia',
          asn: 'AS4515',
          asName: 'PCCW',
          asDomain: 'pccw.com',
        };
      }
      return null;
    },
  };

  try {
    const script = {
      id: 'rich-lib-test',
      ownerId: null,
      name: 'Rich Lib Test',
      code: `
        export async function produce({ lib, response }) {
          // 1. Full js-yaml v4 (no safeLoad/safeDump!)
          const yamlObj = lib.yaml.load('name: test\\nitems:\\n  - 1\\n  - 2\\n');
          const yamlMulti = lib.yaml.loadAll('---\\na: 1\\n---\\nb: 2\\n');
          const yamlOut = lib.yaml.dump({ ok: true });
          const hasSafeLoad = typeof lib.yaml.safeLoad === 'function';
          const hasSafeDump = typeof lib.yaml.safeDump === 'function';
          const hasSchema = typeof lib.yaml.Schema === 'function' && Boolean(lib.yaml.JSON_SCHEMA);

          // 2. lib.ip: Address4, Address6, cidr-tools, parse, cidr, inCidr, isPrivate, country (CCA2), geo
          const a4 = new lib.ip.Address4('192.168.1.10/24');
          const a6 = new lib.ip.Address6('2001:db8::1/64');
          const cidrInfo = lib.ip.cidr('10.0.0.5/24');
          const mergedCidrs = lib.ip.mergeCidr(['10.0.0.0/25', '10.0.0.128/25']);
          const inNet = lib.ip.inCidr('10.0.0.99', '10.0.0.0/24');
          const notInNet = lib.ip.inCidr('10.0.1.1', '10.0.0.0/24');
          const privCheck = lib.ip.isPrivate('192.168.1.1') && !lib.ip.isPrivate('1.1.1.1');
          const cca2Hk = lib.ip.country('203.80.96.10');
          const geoHk = lib.ip.geo('203.80.96.10');
          const cca2Priv = lib.ip.country('127.0.0.1');

          // 3. lib.region
          const hk3 = lib.region.cca2ToCca3(cca2Hk);
          const hk2 = lib.region.cca3ToCca2('HKG');
          const hkFlag = lib.region.flag('HK');
          const hkZh = lib.region.name('HK', 'zh');
          const detected = lib.region.detect('香港 IEPL 01');
          const notDetected = lib.region.detect('Fast PLUS Node');

          // 4. lib.jsonc
          const jsoncParsed = lib.jsonc.parse('{ /* comment */ "log": { "level": "info" }, // trailing\\n }');

          // 5. lib.crypto
          const sha256 = lib.crypto.sha256('hello');
          const hmac = lib.crypto.hmac('sha256', 'secret-key', 'payload');
          const v5 = lib.crypto.uuidv5('example.com', 'dns');
          const b64u = lib.crypto.base64UrlDecode(lib.crypto.base64UrlEncode('hello+world/test='));
          const hex = lib.crypto.hexDecode(lib.crypto.hexEncode('SubScript'));

          // 6. lib.url
          const parsedUrl = lib.url.parse('https://example.com:8443/sub/abc?override=true&tag=hk#top');
          const formattedUrl = lib.url.format({
            protocol: 'https:',
            hostname: 'example.com',
            pathname: '/sub/abc',
            query: { a: '1', b: 'two' },
          });

          response.send({
            yamlObj,
            yamlMulti,
            yamlOut,
            hasSafeLoad,
            hasSafeDump,
            hasSchema,
            a4Start: a4.startAddress().address,
            a6Start: a6.startAddress().address,
            cidrInfo,
            mergedCidrs,
            inNet,
            notInNet,
            privCheck,
            cca2Hk,
            geoHk,
            cca2Priv,
            hk3,
            hk2,
            hkFlag,
            hkZh,
            detected,
            notDetected,
            jsoncParsed,
            sha256,
            hmacLen: hmac.length,
            v5,
            b64u,
            hex,
            parsedUrl,
            formattedUrl,
          });
        }
      `,
    };

    const { response } = await executeScriptPipeline({
      scripts: [script],
      user: owner,
      db,
      options: { geoip: mockGeoip },
    });

    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /application\/json/);
    const body = JSON.parse(response.body);

    assert.deepEqual(body.yamlObj, { name: 'test', items: [1, 2] });
    assert.deepEqual(body.yamlMulti, [{ a: 1 }, { b: 2 }]);
    assert.ok(body.yamlOut.includes('ok: true'));
    assert.equal(body.hasSafeLoad, false, 'js-yaml v4 safeLoad must be removed');
    assert.equal(body.hasSafeDump, false, 'js-yaml v4 safeDump must be removed');
    assert.equal(body.hasSchema, true);

    assert.equal(body.a4Start, '192.168.1.0');
    assert.equal(body.a6Start, '2001:0db8:0000:0000:0000:0000:0000:0000');
    assert.equal(body.cidrInfo.network, '10.0.0.0');
    assert.equal(body.cidrInfo.end, '10.0.0.255');
    assert.equal(body.cidrInfo.size, 256);
    assert.deepEqual(body.mergedCidrs, ['10.0.0.0/24']);
    assert.equal(body.inNet, true);
    assert.equal(body.notInNet, false);
    assert.equal(body.privCheck, true);
    assert.equal(body.cca2Hk, 'HK');
    assert.equal(body.geoHk.asn, 'AS4515');
    assert.equal(body.cca2Priv, null);

    assert.equal(body.hk3, 'HKG');
    assert.equal(body.hk2, 'HK');
    assert.equal(body.hkFlag, '🇭🇰');
    assert.ok(body.hkZh.includes('香港'));
    assert.equal(body.detected.cca2, 'HK');
    assert.equal(body.detected.cca3, 'HKG');
    assert.equal(body.notDetected, null);

    assert.deepEqual(body.jsoncParsed, { log: { level: 'info' } });
    assert.equal(body.sha256, '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
    assert.equal(body.hmacLen, 64);
    assert.equal(body.v5, 'cfbff0d1-9375-5685-968c-48ce8b15ae17');
    assert.equal(body.b64u, 'hello+world/test=');
    assert.equal(body.hex, 'SubScript');

    assert.equal(body.parsedUrl.hostname, 'example.com');
    assert.equal(body.parsedUrl.query.override, 'true');
    assert.equal(body.formattedUrl, 'https://example.com/sub/abc?a=1&b=two');
  } finally {
    db.close();
  }
});

test('global lib.cache vs hook-style lib.createCache isolation and explicit TTL support', async () => {
  const { db, owner } = setupDb();
  try {
    const s1 = {
      id: 'cache-script-1',
      ownerId: null,
      name: 'Script 1',
      code: `
        export async function produce({ lib }) {
          await lib.cache.set('shared-key', { from: 's1' }, { ttl: 60 });
          const priv = lib.createCache('my-ns', { ttl: 30 });
          await priv.set('same-key', { secret: 'only-s1' }, { ttl: 15 });
          const pipeCache = lib.createCache('pipe-ns', { scope: 'pipeline', ttl: 60 });
          await pipeCache.set('pipe-key', 'from-s1-pipeline', 45);
          return { s1Priv: await priv.get('same-key') };
        }
      `,
    };
    const s2 = {
      id: 'cache-script-2',
      ownerId: null,
      name: 'Script 2',
      code: `
        export async function produce({ lib, prev, response }) {
          const shared = await lib.cache.get('shared-key');
          const priv = lib.createCache('my-ns');
          const privHitFromS1 = await priv.get('same-key');
          await priv.set('same-key', { secret: 'only-s2' }, { ttl: 10 });
          const privAfterSet = await priv.get('same-key');
          const clearedCount = await priv.clear();
          const privAfterClear = await priv.get('same-key');

          const pipeCache = lib.createCache('pipe-ns', { scope: 'pipeline' });
          const pipeHit = await pipeCache.get('pipe-key');

          const chainRes = await lib.cache.chain({ ttl: 30 })
            .get('k1', async () => 'val1', { ttl: 5 })
            .get('k2', async () => ({ n: 2 }))
            .resolve();

          response.send({
            s1Priv: prev.s1Priv,
            shared,
            privHitFromS1,
            privAfterSet,
            clearedCount,
            privAfterClear,
            pipeHit,
            chainRes,
          });
        }
      `,
    };

    const { response } = await executeScriptPipeline({
      scripts: [s1, s2],
      user: owner,
      db,
      options: { pipelineId: 'pipe-cache-test' },
    });

    const body = JSON.parse(response.body);
    assert.deepEqual(body.s1Priv, { secret: 'only-s1' });
    assert.deepEqual(body.shared, { from: 's1' });
    assert.equal(body.privHitFromS1, null, 'Script-scoped createCache must be isolated between scripts');
    assert.deepEqual(body.privAfterSet, { secret: 'only-s2' });
    assert.equal(body.clearedCount, 1);
    assert.equal(body.privAfterClear, null);
    assert.equal(body.pipeHit, 'from-s1-pipeline', 'Pipeline-scoped createCache is shared within the same pipeline');
    assert.deepEqual(body.chainRes, { k1: 'val1', k2: { n: 2 } });
  } finally {
    db.close();
  }
});

test('Fastify-aligned request & response (no clientIP/userAgent/writeCode/setHeader) and trustProxy IP resolution', async () => {
  const { app, db } = await createApp({
    dbPath: ':memory:',
    encryptionKey: crypto.randomBytes(32),
    ownerUsername: 'admin',
    ownerPassword: 'password123',
    trustProxy: true,
    subscriptionSchedulerIntervalMs: 0,
  });

  try {
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'password123' },
    });
    const cookie = login.headers['set-cookie'];

    const scriptRes = await app.inject({
      method: 'POST',
      url: '/api/scripts',
      headers: { cookie },
      payload: {
        name: 'Fastify Align Check',
        scriptType: 'request',
        code: `
          export async function produce({ request, response }) {
            response
              .code(201)
              .header('X-Custom-One', 'alpha')
              .headers({ 'X-Custom-Two': 'beta', 'X-Temp': 'drop-me' })
              .removeHeader('x-temp')
              .type('application/json; charset=utf-8');

            response.send({
              ip: request.ip,
              ips: request.ips,
              method: request.method,
              hasClientIP: 'clientIP' in request,
              hasUserAgent: 'userAgent' in request,
              uaHeader: request.headers['user-agent'],
              uaClient: request.ua.client,
              queryFoo: request.query.foo,
              hasTokenParam: Boolean(request.params.token),
              hasWriteCode: typeof response.writeCode === 'function',
              hasSetHeader: typeof response.setHeader === 'function',
              headerOne: response.getHeader('x-custom-one'),
              hasTemp: response.hasHeader('x-temp'),
              statusCode: response.statusCode,
            });
          }
        `,
      },
    });
    assert.equal(scriptRes.statusCode, 201);
    const scriptId = scriptRes.json().script.id;

    const pipeRes = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: { cookie },
      payload: { name: 'Align Pipe', kind: 'request', steps: [{ scriptId, enabled: true }] },
    });
    assert.equal(pipeRes.statusCode, 201);
    const pipelineId = pipeRes.json().pipeline.id;

    const linkRes = await app.inject({
      method: 'POST',
      url: '/api/subscriptions',
      headers: { cookie },
      payload: { name: 'Align Sub', pipelineId },
    });
    assert.equal(linkRes.statusCode, 201);
    const token = linkRes.json().link.token;

    const subRes = await app.inject({
      method: 'GET',
      url: `/sub/${token}?foo=bar`,
      headers: {
        'user-agent': 'sing-box/1.14.1',
        'x-forwarded-for': '203.0.113.88, 10.0.0.1',
      },
    });

    assert.equal(subRes.statusCode, 201);
    assert.equal(subRes.headers['x-custom-one'], 'alpha');
    assert.equal(subRes.headers['x-custom-two'], 'beta');
    assert.equal(subRes.headers['x-temp'], undefined);

    const body = subRes.json();
    assert.equal(body.ip, '203.0.113.88');
    assert.ok(Array.isArray(body.ips) && body.ips.includes('203.0.113.88'));
    assert.equal(body.method, 'GET');
    assert.equal(body.hasClientIP, false, 'request.clientIP must not exist (use Fastify request.ip)');
    assert.equal(body.hasUserAgent, false, 'request.userAgent must not exist (use request.headers["user-agent"])');
    assert.equal(body.uaHeader, 'sing-box/1.14.1');
    assert.equal(body.uaClient, 'sing-box');
    assert.equal(body.queryFoo, 'bar');
    assert.equal(body.hasTokenParam, true);
    assert.equal(body.hasWriteCode, false, 'response.writeCode must be removed');
    assert.equal(body.hasSetHeader, false, 'response.setHeader must be removed');
    assert.equal(body.headerOne, 'alpha');
    assert.equal(body.hasTemp, false);
    assert.equal(body.statusCode, 201);
  } finally {
    await app.close();
  }
});

test('createGeoIpService disables auto-update by default and rejects corrupt MMDB safely', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'subscript-geoip-'));
  try {
    const mmdbPath = path.join(tmpDir, 'ipinfo_lite.mmdb');
    const svcDefault = createGeoIpService({
      geoipMmdbPath: mmdbPath,
      geoipBundledMmdbPath: path.join(tmpDir, 'missing.mmdb'),
    });
    assert.equal(svcDefault.status().autoUpdateEnabled, false);
    assert.equal(svcDefault.status().loaded, false);
    assert.equal(svcDefault.country('1.1.1.1'), null);

    const svcAuto = createGeoIpService({
      geoipMmdbPath: mmdbPath,
      geoipBundledMmdbPath: path.join(tmpDir, 'missing.mmdb'),
      ipinfoToken: 'fake-token',
    });
    assert.equal(svcAuto.status().autoUpdateEnabled, true);
    await assert.rejects(
      () =>
        svcAuto.updateNow({
          fetchImpl: async () => ({
            ok: true,
            status: 200,
            arrayBuffer: async () => Buffer.from('not-a-valid-mmdb').buffer,
          }),
        }),
      /MMDB|metadata|invalid/i,
    );
    assert.equal(fs.existsSync(mmdbPath), false, 'Corrupt MMDB must never be written to final path');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CORS defaults to sub.duaky.com, 127.0.0.1, localhost and supports custom SUBSCRIPT_CORS_ORIGIN', async () => {
  const { app: defaultApp } = await createApp({
    dbPath: ':memory:',
    encryptionKey: crypto.randomBytes(32),
    subscriptionSchedulerIntervalMs: 0,
  });

  try {
    const okSub = await defaultApp.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://sub.duaky.com' },
    });
    assert.equal(okSub.headers['access-control-allow-origin'], 'https://sub.duaky.com');

    const okLocal = await defaultApp.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'http://localhost:5173' },
    });
    assert.equal(okLocal.headers['access-control-allow-origin'], 'http://localhost:5173');

    const okLoopback = await defaultApp.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'http://127.0.0.1:8080' },
    });
    assert.equal(okLoopback.headers['access-control-allow-origin'], 'http://127.0.0.1:8080');

    const blocked = await defaultApp.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://evil.example.com' },
    });
    assert.equal(blocked.headers['access-control-allow-origin'], undefined);
  } finally {
    await defaultApp.close();
  }

  const { app: customApp } = await createApp({
    dbPath: ':memory:',
    encryptionKey: crypto.randomBytes(32),
    corsOrigin: 'https://panel.example.org,*.trusted.dev',
    subscriptionSchedulerIntervalMs: 0,
  });

  try {
    const okExact = await customApp.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://panel.example.org' },
    });
    assert.equal(okExact.headers['access-control-allow-origin'], 'https://panel.example.org');

    const okWildcard = await customApp.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://app.trusted.dev' },
    });
    assert.equal(okWildcard.headers['access-control-allow-origin'], 'https://app.trusted.dev');

    const blockedDefault = await customApp.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://sub.duaky.com' },
    });
    assert.equal(blockedDefault.headers['access-control-allow-origin'], undefined);
  } finally {
    await customApp.close();
  }
});
