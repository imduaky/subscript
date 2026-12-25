import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Writable } from 'node:stream';
import { createEncryptionLayer } from '../src/crypto/encryption.js';
import { createDatabase } from '../src/db/database.js';
import { assertSafePublicUrl, isPrivateOrReservedIp } from '../src/sandbox/ssrf.js';
import { inspectScriptConfigure, executeScriptPipeline } from '../src/sandbox/runner.js';
import { buildFastifyLoggerOption } from '../src/logger.js';

function setupTestDb() {
  const enc = createEncryptionLayer(crypto.randomBytes(32));
  const db = createDatabase(':memory:', enc, {
    ownerUsername: 'admin',
    ownerPassword: 'password123',
  });
  const ownerRow = db.raw.prepare(`SELECT * FROM users WHERE username = 'admin'`).get();
  const owner = { id: ownerRow.id, username: ownerRow.username, role: 'owner' };

  const now = Date.now();
  const ovId = crypto.randomUUID();
  db.raw
    .prepare(
      `INSERT INTO overrides (id, owner_id, name, target, format, version_range, encrypted_content, created_at, updated_at)
       VALUES (?, NULL, 'SB-JS-Ov', 'sing-box', 'js', '>=1.12.0', ?, ?, ?)`,
    )
    .run(
      ovId,
      enc.encryptString(`export default function(node, { version, labels }) {
        return { ...node, custom_from_named_js: version + ':' + (labels.location || '') };
      }`),
      now,
      now,
    );

  db.raw
    .prepare(
      `INSERT INTO nodes (id, owner_id, name, type, labels_json, sort_order, encrypted_payload, created_at, updated_at)
       VALUES (?, NULL, 'SGP-SS', 'shadowsocks', ?, 0, ?, ?, ?)`,
    )
    .run(
      crypto.randomUUID(),
      JSON.stringify({ location: 'SGP', transport: 'HKG' }),
      enc.encryptJson({
        config: { server: '1.2.3.4', server_port: 8388, method: 'aes-128-gcm', password: 'pw' },
        overrides: { 'sing-box': ovId },
        anonymousOverrides: {
          'sing-box': { format: 'json', content: { routing_mark: 100, custom_from_named_js: 'anon-first' } },
        },
      }),
      now,
      now,
    );

  db.raw
    .prepare(
      `INSERT INTO secrets (id, owner_id, key_name, encrypted_value, description, created_at, updated_at)
       VALUES (?, NULL, 'tailscale-id', ?, 'TS tag', ?, ?)`,
    )
    .run(crypto.randomUUID(), enc.encryptString('global-ts-01'), now, now);

  return { db, owner };
}

test('logger defaults to console pretty format and switches to JSON when requested', () => {
  let consoleOut = '';
  const consoleSink = new Writable({
    write(chunk, _enc, cb) {
      consoleOut += chunk.toString();
      cb();
    },
  });
  const optConsole = buildFastifyLoggerOption({ format: 'console', stream: consoleSink });
  optConsole.stream.write(JSON.stringify({ level: 30, time: Date.now(), msg: 'hello world' }));
  assert.ok(consoleOut.includes('[INFO'));
  assert.ok(consoleOut.includes('hello world'));

  const optJson = buildFastifyLoggerOption({ format: 'json' });
  assert.equal(optJson.stream, undefined);
});

test('SSRF protection blocks localhost, private IPs, and cloud metadata endpoints', async () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
  await assert.rejects(() => assertSafePublicUrl('http://127.0.0.1:3000/api/health'));
  await assert.rejects(() => assertSafePublicUrl('http://169.254.169.254/latest/meta-data/'));
});

test('isolated-vm supports unified APIs, lib.UA, auto version detection, labels filter, and in-sandbox JS overrides', async () => {
  const { db, owner } = setupTestDb();
  try {
    const s1 = {
      id: 's1',
      ownerId: null,
      name: 'SingBox Builder',
      code: `
        export const configure = () => ({
          enable_override: {
            defaultValue: false,
            name: 'Override',
            requestControl: { enabled: true, query: 'override' },
          },
        });
        export async function produce({ lib, config, user, ua, response, logger }) {
          logger.info('UA parsed', ua.client, ua.versionString);
          const sb = lib.createSingBox();
          const sgpProxies = user.proxies({ labels: 'location=SGP,transport=HKG' });
          const outbounds = sb.produce(sgpProxies, { enableOverride: config.enable_override });
          response.write({ ua, detectedVersion: sb.version, outbounds }, { contentType: 'application/json' });
        }
      `,
    };

    const { response, audit } = await executeScriptPipeline({
      scripts: [s1],
      user: owner,
      db,
      request: {
        query: { override: 'true' },
        headers: { 'user-agent': 'sing-box/1.13.2 (Linux)' },
      },
      options: { securityAudit: true },
    });

    assert.equal(response.statusCode, 200);
    const body = JSON.parse(response.body);
    assert.equal(body.ua.client, 'sing-box');
    assert.equal(body.detectedVersion, '1.13.2');
    assert.equal(body.outbounds.length, 1);
    assert.equal(body.outbounds[0].routing_mark, 100, 'Anonymous override applied first');
    assert.equal(
      body.outbounds[0].custom_from_named_js,
      '1.13.2:SGP',
      'Named JS override ran in isolate after anonymous override with auto-detected UA version',
    );
    assert.ok(audit.permissions.includes('override.js:sing-box'));
  } finally {
    db.close();
  }
});

test('createHTTPFetcher rejects untrusted requests unless .trust() is explicitly called', async () => {
  const { db, owner } = setupTestDb();
  try {
    const untrustedScript = {
      id: 'u1',
      ownerId: null,
      name: 'Untrusted HTTP',
      code: `
        export async function produce({ lib, response }) {
          const text = await lib.createHttpFetcher().get('https://example.com/data').ret();
          response.write(text);
        }
      `,
    };

    await assert.rejects(
      () =>
        executeScriptPipeline({
          scripts: [untrustedScript],
          user: owner,
          db,
          options: {
            fetchImpl: async () => ({ ok: true, status: 200, url: 'https://example.com/data', text: 'hello' }),
          },
        }),
      /trust\(\)/,
    );

    const trustedScript = {
      id: 'u2',
      ownerId: null,
      name: 'Trusted HTTP',
      code: `
        export async function produce({ lib, response }) {
          const text = await lib.createHttpFetcher({ timeout: 5000 }).get('https://example.com/data').trust().ret();
          response.write(text);
        }
      `,
    };

    const { response, audit } = await executeScriptPipeline({
      scripts: [trustedScript],
      user: owner,
      db,
      options: {
        securityAudit: true,
        fetchImpl: async () => ({ ok: true, status: 200, url: 'https://example.com/data', text: 'trusted-ok' }),
      },
    });
    assert.equal(response.body, 'trusted-ok');
    assert.equal(audit.accessedUrls.length, 1);
  } finally {
    db.close();
  }
});

test('sandbox isolates host process and blocks external import statements', async () => {
  const { db, owner } = setupTestDb();
  try {
    await assert.rejects(
      () => inspectScriptConfigure(`import fs from 'node:fs'; export async function produce() {}`),
      /not allowed/,
    );
    const { response } = await executeScriptPipeline({
      scripts: [
        {
          id: 'esc',
          ownerId: null,
          name: 'Escape Check',
          code: `export async function produce({ response }) {
            response.write({ hasProcess: typeof process !== 'undefined', hasRequire: typeof require !== 'undefined' });
          }`,
        },
      ],
      user: owner,
      db,
    });
    assert.deepEqual(JSON.parse(response.body), { hasProcess: false, hasRequire: false });
  } finally {
    db.close();
  }
});

test('lowerCamelCase lib APIs, nodeMeta exposure + auto-stripping on produce, and remote cached overrides work end-to-end', async () => {
  const { db, owner } = setupTestDb();
  try {
    // Insert a remote JS override pointing to a mocked HTTPS URL
    const remoteOvId = crypto.randomUUID();
    const now = Date.now();
    db.raw
      .prepare(
        `INSERT INTO overrides (id, owner_id, name, target, format, version_range, source_type, remote_url, cache_enabled, cache_ttl, cache_key, cache_key_public, encrypted_content, created_at, updated_at)
         VALUES (?, NULL, 'Remote-SB-JS', 'sing-box', 'js', '1.11.0 - *', 'remote', 'https://example.com/ov.js', 1, 300, 'test_remote_ov', 0, ?, ?, ?)`,
      )
      .run(remoteOvId, db.encryption.encryptString(''), now, now);

    // Attach remote override to a labeled node
    db.raw
      .prepare(
        `INSERT INTO nodes (id, owner_id, name, type, labels_json, sort_order, encrypted_payload, created_at, updated_at)
         VALUES (?, NULL, 'HK-Relay', 'shadowsocks', ?, 1, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        JSON.stringify({ location: 'HKG-SGP-HKG', env: 'prod' }),
        db.encryption.encryptJson({
          config: { server: '2.2.2.2', server_port: 8388, method: 'aes-128-gcm', password: 'pw' },
          overrides: { 'sing-box': remoteOvId },
        }),
        now,
        now,
      );

    let fetchCount = 0;
    const mockFetch = async () => {
      fetchCount += 1;
      return {
        ok: true,
        status: 200,
        url: 'https://example.com/ov.js',
        text: `export default function(node, { version }) { return { ...node, from_remote_ov: version }; }`,
      };
    };

    const script = {
      id: 'camel-meta-test',
      ownerId: null,
      name: 'CamelCase & nodeMeta',
      code: `
        export async function produce({ lib, user, secret, response }) {
          const id = lib.uuid();
          const ua = lib.ua.parse();
          const all = user.proxies();
          const tsSecret = secret.get('tailscale-id');
          const locs = all.map((p) => p.nodeMeta.label.location);
          const matched = lib.label.filter(all, '(location^=HKG && location$=HKG && location~=SGP)');
          const encoded = lib.base64.encode('hello');
          const decoded = lib.base64.decode(encoded);
          const sb = lib.createSingBox();
          const outbounds = sb.produce(matched, { enableOverride: true });
          const yamlText = lib.yaml.dump({ ok: true });
          response.write({
            uuidValid: id.length === 36,
            client: ua.client,
            tsSecret,
            libHasUser: 'user' in lib,
            libHasSecret: 'secret' in lib,
            locs,
            matchedCount: matched.length,
            decoded,
            hasNodeMetaInOutput: Object.prototype.hasOwnProperty.call(outbounds[0], 'nodeMeta'),
            fromRemoteOv: outbounds[0].from_remote_ov,
            yamlOk: yamlText.includes('ok: true'),
          });
        }
      `,
    };

    const res1 = await executeScriptPipeline({
      scripts: [script],
      user: owner,
      db,
      request: { headers: { 'user-agent': 'sing-box/1.14.1' } },
      options: { fetchImpl: mockFetch },
    });
    const body1 = JSON.parse(res1.response.body);
    assert.equal(body1.uuidValid, true);
    assert.equal(body1.client, 'sing-box');
    assert.equal(body1.tsSecret, 'global-ts-01');
    assert.equal(body1.libHasUser, false, 'user is a top-level context arg, not inside pure lib');
    assert.equal(body1.libHasSecret, false, 'secret is a top-level context arg, not inside pure lib');
    assert.ok(body1.locs.includes('HKG-SGP-HKG'));
    assert.equal(body1.matchedCount, 1);
    assert.equal(body1.decoded, 'hello');
    assert.equal(body1.hasNodeMetaInOutput, false, 'nodeMeta must be stripped on produce');
    assert.equal(body1.fromRemoteOv, '1.14.1');
    assert.equal(body1.yamlOk, true);
    assert.equal(fetchCount, 1);

    // Second run uses SQLite cache for the remote override (fetchCount stays 1)
    await executeScriptPipeline({
      scripts: [script],
      user: owner,
      db,
      request: { headers: { 'user-agent': 'sing-box/1.14.1' } },
      options: { fetchImpl: mockFetch },
    });
    assert.equal(fetchCount, 1, 'Remote override should be served from SQLite cache on second run');
  } finally {
    db.close();
  }
});

test('chained response.write accumulation, return null termination, object merge, and non-object return error', async () => {
  const { db, owner } = setupTestDb();
  try {
    // 1. Multiple response.write across chained scripts accumulate + return undefined / {} does NOT terminate + return null DOES terminate
    const s1 = {
      id: 'c1',
      ownerId: null,
      name: 'Step 1',
      code: `export async function produce({ response }) {
        response.write('A');
        response.write('-B');
        return { step1: true, nested: { a: 1 } };
      }`,
    };
    const s2 = {
      id: 'c2',
      ownerId: null,
      name: 'Step 2 (undefined continues)',
      code: `export async function produce({ response }) {
        response.write('-C');
      }`,
    };
    const s3 = {
      id: 'c3',
      ownerId: null,
      name: 'Step 3 (empty obj continues)',
      code: `export async function produce({ response }) {
        response.write('-D');
        return {};
      }`,
    };
    const s4 = {
      id: 'c4',
      ownerId: null,
      name: 'Step 4 (return null terminates)',
      code: `export async function produce({ prev, response }) {
        response.write('-E:' + prev.nested.a);
        return null;
      }`,
    };
    const s5 = {
      id: 'c5',
      ownerId: null,
      name: 'Step 5 (must not execute)',
      code: `export async function produce({ response }) {
        response.write('-SHOULD-NOT-RUN');
      }`,
    };

    const res = await executeScriptPipeline({
      scripts: [s1, s2, s3, s4, s5],
      user: owner,
      db,
    });
    assert.equal(res.response.body, 'A-B-C-D-E:1');

    // 2. Non-object return value throws an error
    const badScript = {
      id: 'bad-ret',
      ownerId: null,
      name: 'Bad Return',
      code: `export async function produce() { return "not-an-object"; }`,
    };
    await assert.rejects(
      () => executeScriptPipeline({ scripts: [badScript], user: owner, db }),
      /invalid type "string"/,
    );
  } finally {
    db.close();
  }
});

test('NodeGroup filter script (docs/examples/node-group/filter.js), direct ua param, and platform create*().ua work end-to-end', async () => {
  const { db, owner } = setupTestDb();
  try {
    const now = Date.now();
    const nKeepId = crypto.randomUUID();
    const nDropId = crypto.randomUUID();
    const selId = crypto.randomUUID();
    const groupId = crypto.randomUUID();

    db.raw
      .prepare(
        `INSERT INTO nodes (id, owner_id, name, type, labels_json, sort_order, encrypted_payload, created_at, updated_at)
         VALUES (?, NULL, ?, 'shadowsocks', '{}', ?, ?, ?, ?)`,
      )
      .run(
        nKeepId,
        'Keep-Node',
        1,
        db.encryption.encryptJson({ config: { server: '1.1.1.1', server_port: 8388, method: 'aes-128-gcm', password: 'pw' } }),
        now,
        now,
      );
    db.raw
      .prepare(
        `INSERT INTO nodes (id, owner_id, name, type, labels_json, sort_order, encrypted_payload, created_at, updated_at)
         VALUES (?, NULL, ?, 'shadowsocks', '{}', ?, ?, ?, ?)`,
      )
      .run(
        nDropId,
        'Disable',
        2,
        db.encryption.encryptJson({ config: { server: '2.2.2.2', server_port: 8388, method: 'aes-128-gcm', password: 'pw' } }),
        now,
        now,
      );

    // NodeGroup with anonymous filter script matching docs/examples/node-group/filter.js
    db.raw
      .prepare(
        `INSERT INTO node_groups (id, owner_id, name, labels_json, node_ids_json, label_selector, overrides_json, script_binding_json, created_at, updated_at)
         VALUES (?, NULL, 'FilteredGroup', '{}', ?, '', '{}', ?, ?, ?)`,
      )
      .run(
        groupId,
        JSON.stringify([nKeepId, nDropId]),
        JSON.stringify({
          mode: 'anonymous',
          anonymousCode: `export default function (nodes, { group, lib }) {
            return nodes.map((n) => (n && n.name !== 'Disable' ? n : null));
          }`,
        }),
        now,
        now,
      );

    // Selector referencing the filtered NodeGroup
    db.raw
      .prepare(
        `INSERT INTO nodes (id, owner_id, name, type, labels_json, sort_order, encrypted_payload, created_at, updated_at)
         VALUES (?, NULL, 'AutoSel', 'selector', '{}', 3, ?, ?, ?)`,
      )
      .run(
        selId,
        db.encryption.encryptJson({ config: { members: [{ kind: 'group', id: groupId }] } }),
        now,
        now,
      );

    const script = {
      id: 'ua-and-group',
      ownerId: null,
      name: 'UA & Filtered Group',
      code: `export async function produce({ lib, user, ua, response }) {
        const sb = lib.createSingBox();
        const mh = lib.createMihomo({ ua: 'FlClash/v0.8.80 clash-verge Platform/macos' });
        const outbounds = sb.produce(user.proxies());
        const sel = outbounds.find((o) => o.tag === 'AutoSel');
        response.write({
          directUaSfm: ua.singBox.SFM,
          sbUaSfm: sb.ua.SFM,
          sbVer: sb.version,
          mhFlClash: mh.ua.isFlClash,
          mhPlatform: mh.ua.platform,
          selectorOutbounds: sel.outbounds,
        });
      }`,
    };

    const res = await executeScriptPipeline({
      scripts: [script],
      user: owner,
      db,
      request: { headers: { 'user-agent': 'SFM (sing-box 1.14.0; language zh-Hans-CN)' } },
    });
    const body = JSON.parse(res.response.body);
    assert.equal(body.directUaSfm, true);
    assert.equal(body.sbUaSfm, true);
    assert.equal(body.sbVer, '1.14.0');
    assert.equal(body.mhFlClash, true);
    assert.equal(body.mhPlatform, 'macos');
    assert.deepEqual(body.selectorOutbounds, ['Keep-Node']);
  } finally {
    db.close();
  }
});

test('NodeScript runs cross-platform with targetPlatform before conversion & platform-specific overrides, and internal object is slim', async () => {
  const { db, owner } = setupTestDb();
  try {
    const now = Date.now();
    const ovSbId = crypto.randomUUID();
    db.raw
      .prepare(
        `INSERT INTO overrides (id, owner_id, name, target, format, version_range, encrypted_content, created_at, updated_at)
         VALUES (?, NULL, 'SB-After', 'sing-box', 'js', '', ?, ?, ?)`,
      )
      .run(
        ovSbId,
        db.encryption.encryptString(`export default function(node) { return { ...node, from_sb_override: true }; }`),
        now,
        now,
      );

    const ovSb2Id = crypto.randomUUID();
    db.raw
      .prepare(
        `INSERT INTO overrides (id, owner_id, name, target, format, version_range, encrypted_content, created_at, updated_at)
         VALUES (?, NULL, 'SB-Mutate-Check', 'sing-box', 'js', '', ?, ?, ?)`,
      )
      .run(
        ovSb2Id,
        db.encryption.encryptString(`export default function(node, { rawNode }) {
          // Verify rawNode is frozen/immutable while node can be mutated in-place without returning
          let rawFrozen = Object.isFrozen(rawNode) && Object.isFrozen(rawNode.config);
          node.raw_was_frozen = rawFrozen;
          node.mutated_in_place = rawNode.name;
        }`),
        now,
        now,
      );

    db.raw
      .prepare(
        `INSERT INTO nodes (id, owner_id, name, type, labels_json, sort_order, encrypted_payload, created_at, updated_at)
         VALUES (?, NULL, 'Cross-Node', 'shadowsocks', ?, 10, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        JSON.stringify({ region: 'JP' }),
        db.encryption.encryptJson({
          config: { server: '3.3.3.3', server_port: 8388, method: 'aes-128-gcm', password: 'pw' },
          overrides: { 'sing-box': [ovSbId, ovSb2Id] },
          scriptBinding: {
            mode: 'anonymous',
            anonymousCode: `export default function(node, { targetPlatform, version }) {
              return { ...node, name: targetPlatform + '-' + node.name + '-' + version };
            }`,
          },
        }),
        now,
        now,
      );

    const script = {
      id: 'node-script-check',
      ownerId: null,
      name: 'NodeScript Cross-Platform',
      code: `export async function produce({ lib, user, response }) {
        const all = user.proxies();
        const cross = all.filter((p) => p.name === 'Cross-Node');
        const internalKeys = Object.keys(cross[0]).sort();
        const sbOut = lib.createSingBox({ version: '1.14.1' }).produce(cross, { enableOverride: true });
        const mhOut = lib.createMihomo({ version: '1.19.12' }).produce(cross, { enableOverride: true });
        response.write({
          internalKeys,
          sbTag: sbOut[0].tag,
          sbOverrideRan: sbOut[0].from_sb_override,
          rawWasFrozen: sbOut[0].raw_was_frozen,
          mutatedInPlace: sbOut[0].mutated_in_place,
          mhName: mhOut[0].name,
        });
      }`,
    };

    const res = await executeScriptPipeline({ scripts: [script], user: owner, db });
    const body = JSON.parse(res.response.body);
    assert.deepEqual(body.internalKeys, [
      'anonymousOverrides',
      'config',
      'name',
      'nodeMeta',
      'overrides',
      'type',
    ]);
    assert.equal(body.sbTag, 'sing-box-Cross-Node-1.14.1');
    assert.equal(body.sbOverrideRan, true);
    assert.equal(body.rawWasFrozen, true, 'rawNode must be deeply frozen (immutable)');
    assert.equal(body.mutatedInPlace, 'sing-box-Cross-Node-1.14.1', 'in-place mutation on mutable node must persist');
    assert.equal(body.mhName, 'mihomo-Cross-Node-1.19.12');
  } finally {
    db.close();
  }
});
