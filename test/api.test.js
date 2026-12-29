import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';

async function createTestServer(extra = {}) {
  return createApp({
    dbPath: ':memory:',
    encryptionKey: crypto.randomBytes(32),
    serveStaticFrontend: false,
    ...extra,
  });
}

test('end-to-end API flow: Pipelines, UserGroup label auto-inheritance, anonymous listings, debug endpoint, and subscription limits', async () => {
  const { app, db } = await createTestServer({ resetRootPassword: 'root-emergency-token' });
  try {
    // 1. Health reports rootResetEnabled without leaking the token
    const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(healthRes.json().rootResetEnabled, true);

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'owner', password: 'ownerpassword' },
    });
    assert.equal(setupRes.statusCode, 201);
    const ownerHeaders = { authorization: `Bearer ${setupRes.json().token}` };

    // 2. Owner creates JS override, labeled nodes (including anonymous override), NodeGroup with labelSelector, Script & Pipeline
    const ovRes = await app.inject({
      method: 'POST',
      url: '/api/overrides',
      headers: ownerHeaders,
      payload: {
        name: 'SB-JS-Tag',
        target: 'sing-box',
        format: 'js',
        content: `export default function(node, { labels }) {
          return { ...node, tag: (labels.location || 'XX') + '-' + node.tag };
        }`,
      },
    });
    assert.equal(ovRes.statusCode, 201);
    const overrideId = ovRes.json().override.id;

    const node1Res = await app.inject({
      method: 'POST',
      url: '/api/nodes',
      headers: ownerHeaders,
      payload: {
        name: 'Node-A',
        type: 'shadowsocks',
        labels: { location: 'SGP', transport: 'HKG' },
        config: { server: '9.9.9.9', server_port: 8388, method: '2022-blake3-aes-128-gcm', password: 'secret' },
        overrides: { 'sing-box': overrideId },
        anonymousOverrides: {
          'sing-box': { format: 'json', content: { routing_mark: 77 } },
        },
      },
    });
    assert.equal(node1Res.statusCode, 201);
    const node1Id = node1Res.json().node.id;

    // Anonymous override listing toggle
    const ovNormal = await app.inject({ method: 'GET', url: '/api/overrides', headers: ownerHeaders });
    const ovWithAnon = await app.inject({
      method: 'GET',
      url: '/api/overrides?includeAnonymous=true',
      headers: ownerHeaders,
    });
    assert.equal(ovNormal.json().overrides.length, 1);
    assert.equal(ovWithAnon.json().overrides.length, 2);
    assert.equal(ovWithAnon.json().overrides[1].isAnonymous, true);

    const scriptRes = await app.inject({
      method: 'POST',
      url: '/api/scripts',
      headers: ownerHeaders,
      payload: {
        name: 'Base Sing-box',
        code: `
          export const configure = () => ({
            enable_override: {
              defaultValue: false,
              name: 'Enable Override',
              requestControl: { enabled: true, query: 'override' },
            },
          });
          export async function produce({ lib, config, user, prev, response }) {
            const sb = lib.createSingBox();
            const outbounds = sb.produce(user.proxies(), { enableOverride: config.enable_override });
            response.write({ prefix: prev.prefix || 'none', version: sb.version, outbounds }, { contentType: 'application/json' });
            return { outbounds };
          }
        `,
      },
    });
    assert.equal(scriptRes.statusCode, 201);
    const globalScriptId = scriptRes.json().script.id;

    // Standalone Pipeline + Preview Schema
    const pipeRes = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: ownerHeaders,
      payload: {
        name: 'Default Sing-box Pipeline',
        steps: [{ scriptId: globalScriptId, enabled: true }],
      },
    });
    assert.equal(pipeRes.statusCode, 201);
    const pipelineId = pipeRes.json().pipeline.id;

    const previewSchemaRes = await app.inject({
      method: 'POST',
      url: '/api/pipelines/preview-schema',
      headers: ownerHeaders,
      payload: { pipelineId },
    });
    assert.equal(previewSchemaRes.statusCode, 200);
    assert.ok(previewSchemaRes.json().scripts[0].configureSchema.enable_override);

    // 3. Create user Alice (auto-generated password) and UserGroup using label selector + pipelineId
    const userRes = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: ownerHeaders,
      payload: { username: 'alice', lifetime: true },
    });
    assert.equal(userRes.statusCode, 201);
    const aliceId = userRes.json().user.id;
    const aliceInitialPassword = userRes.json().initialPassword;

    const ugRes = await app.inject({
      method: 'POST',
      url: '/api/user-groups',
      headers: ownerHeaders,
      payload: {
        name: 'VIP-Label-Driven',
        nodeLabelSelector: 'location=SGP',
        userIds: [aliceId],
        nodeIds: [],
        nodeGroupIds: [],
        pipelineIds: [pipelineId],
      },
    });
    assert.equal(ugRes.statusCode, 201);

    // Adding a new global node with location=SGP later automatically grants it to Alice!
    await app.inject({
      method: 'POST',
      url: '/api/nodes',
      headers: ownerHeaders,
      payload: {
        name: 'Node-Auto-SGP',
        type: 'trojan',
        labels: { location: 'SGP' },
        config: { server: '7.7.7.7', server_port: 443, password: 'pw' },
      },
    });

    // 4. Owner resets Alice's password, Alice logs in with reset password
    const resetUserRes = await app.inject({
      method: 'POST',
      url: `/api/users/${aliceId}/reset-password`,
      headers: ownerHeaders,
    });
    assert.equal(resetUserRes.statusCode, 200);
    const resetPw = resetUserRes.json().initialPassword;
    assert.notEqual(resetPw, aliceInitialPassword);

    const aliceLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: resetPw },
    });
    assert.equal(aliceLogin.statusCode, 200);
    const aliceHeaders = { authorization: `Bearer ${aliceLogin.json().token}` };

    // Verify Alice automatically inherited BOTH location=SGP nodes via UserGroup label selector
    const aliceNodes = await app.inject({ method: 'GET', url: '/api/nodes', headers: aliceHeaders });
    assert.equal(aliceNodes.json().nodes.length, 2);

    // 5. Alice creates a 1-use subscription bound to the inherited Pipeline and debugs it first
    const linkRes = await app.inject({
      method: 'POST',
      url: '/api/subscriptions',
      headers: aliceHeaders,
      payload: { name: 'Alice Sub', pipelineId, maxUses: 1 },
    });
    assert.equal(linkRes.statusCode, 201);
    const linkId = linkRes.json().link.id;
    const subToken = linkRes.json().link.token;

    // Debug endpoint simulates HTTP + requestControl without consuming used_count
    const debugRes = await app.inject({
      method: 'POST',
      url: `/api/subscriptions/${linkId}/debug`,
      headers: aliceHeaders,
      payload: {
        query: { override: 'true' },
        userAgent: 'SFA/1.14.2 (Android)',
        securityAudit: true,
      },
    });
    assert.equal(debugRes.statusCode, 200);
    const dbg = debugRes.json();
    assert.equal(dbg.response.statusCode, 200);
    assert.ok(dbg.request.url.includes('override=true'));
    const parsedDbgBody = JSON.parse(dbg.response.body);
    assert.equal(parsedDbgBody.version, '1.14.2');
    assert.ok(parsedDbgBody.outbounds.some((o) => o.tag === 'SGP-Node-A' && o.routing_mark === 77));

    // Actual fetch still succeeds because debug did NOT increment used_count
    const fetch1 = await app.inject({
      method: 'GET',
      url: `/sub/${subToken}?override=true`,
      headers: { 'user-agent': 'SFA/1.14.2 (Android)' },
    });
    assert.equal(fetch1.statusCode, 200);
    // Second actual fetch -> 410 Gone
    const fetch2 = await app.inject({ method: 'GET', url: `/sub/${subToken}` });
    assert.equal(fetch2.statusCode, 410);

    // 6. Emergency root password reset via SUBSCRIPT_RESET_ROOT_PASSWORD
    const badReset = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-root-password',
      payload: { resetToken: 'wrong', newPassword: 'new-owner-password' },
    });
    assert.equal(badReset.statusCode, 403);

    const goodReset = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-root-password',
      payload: { resetToken: 'root-emergency-token', newPassword: 'new-owner-password' },
    });
    assert.equal(goodReset.statusCode, 200);

    const ownerRelogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'owner', password: 'new-owner-password' },
    });
    assert.equal(ownerRelogin.statusCode, 200);

    // Cache refresh API works
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/cache/refresh',
      headers: ownerHeaders,
      payload: {},
    });
    assert.equal(refreshRes.statusCode, 200);
    assert.equal(refreshRes.json().ok, true);
  } finally {
    await app.close();
  }
});

test('user expiration auto-archives account, blocks login/sub, supports restore, and purges all user data', async () => {
  const { app, db } = await createTestServer();
  try {
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'owner', password: 'ownerpassword' },
    });
    const ownerHeaders = { authorization: `Bearer ${setupRes.json().token}` };

    const scriptRes = await app.inject({
      method: 'POST',
      url: '/api/scripts',
      headers: ownerHeaders,
      payload: {
        name: 'Simple',
        code: `export async function produce({ response }) { response.write('ok'); }`,
      },
    });
    const pipeRes = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: ownerHeaders,
      payload: { name: 'Simple Pipe', steps: [{ scriptId: scriptRes.json().script.id, enabled: true }] },
    });
    const pipelineId = pipeRes.json().pipeline.id;

    const bobRes = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: ownerHeaders,
      payload: { username: 'bob', lifetime: false, expiresAt: Date.now() + 3600 * 1000 },
    });
    const bobId = bobRes.json().user.id;
    const bobInitialPw = bobRes.json().initialPassword;

    await app.inject({
      method: 'POST',
      url: '/api/user-groups',
      headers: ownerHeaders,
      payload: { name: 'Standard', userIds: [bobId], pipelineIds: [pipelineId] },
    });

    const bobLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'bob', password: bobInitialPw },
    });
    const bobHeaders = { authorization: `Bearer ${bobLogin.json().token}` };

    await app.inject({
      method: 'POST',
      url: '/api/nodes',
      headers: bobHeaders,
      payload: {
        name: 'Bob-Private',
        type: 'trojan',
        config: { server: '1.2.3.4', server_port: 443, password: 'pw' },
      },
    });
    const subRes = await app.inject({
      method: 'POST',
      url: '/api/subscriptions',
      headers: bobHeaders,
      payload: { name: 'Bob Sub', pipelineId },
    });
    const bobSubToken = subRes.json().link.token;

    // Expire Bob
    db.raw.prepare(`UPDATE users SET expires_at = ? WHERE id = ?`).run(Date.now() - 1000, bobId);

    assert.equal((await app.inject({ method: 'GET', url: '/api/auth/me', headers: bobHeaders })).statusCode, 401);
    assert.equal(
      (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'bob', password: bobInitialPw } }))
        .statusCode,
      403,
    );
    assert.equal((await app.inject({ method: 'GET', url: `/sub/${bobSubToken}` })).statusCode, 403);

    // Restore Bob
    const restoreRes = await app.inject({
      method: 'POST',
      url: `/api/users/${bobId}/restore`,
      headers: ownerHeaders,
      payload: { lifetime: true },
    });
    assert.equal(restoreRes.statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: `/sub/${bobSubToken}` })).statusCode, 200);

    // Archive and Purge
    await app.inject({ method: 'POST', url: `/api/users/${bobId}/archive`, headers: ownerHeaders });
    const purgeRes = await app.inject({
      method: 'POST',
      url: '/api/users/purge-archived',
      headers: ownerHeaders,
    });
    assert.equal(purgeRes.json().purgedCount, 1);
    assert.equal(db.raw.prepare(`SELECT COUNT(*) AS c FROM nodes WHERE owner_id = ?`).get(bobId).c, 0);
  } finally {
    await app.close();
  }
});

test('universal labels across users, userGroups, secrets, remote overrides, and platform versions endpoint', async () => {
  const { app } = await createTestServer();
  try {
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'owner', password: 'ownerpassword' },
    });
    const ownerHeaders = { authorization: `Bearer ${setupRes.json().token}` };

    // Create labeled user, userGroup, secret, and remote override
    const uRes = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: ownerHeaders,
      payload: { username: 'carol', lifetime: true, labels: { team: 'ops', tier: 'vip' } },
    });
    assert.equal(uRes.statusCode, 201);
    assert.deepEqual(uRes.json().user.labels, { team: 'ops', tier: 'vip' });

    const ugRes = await app.inject({
      method: 'POST',
      url: '/api/user-groups',
      headers: ownerHeaders,
      payload: { name: 'OpsGroup', labels: { env: 'prod' } },
    });
    assert.equal(ugRes.statusCode, 201);
    assert.deepEqual(ugRes.json().userGroup.labels, { env: 'prod' });

    const secRes = await app.inject({
      method: 'POST',
      url: '/api/secrets',
      headers: ownerHeaders,
      payload: { keyName: 'API_KEY', value: 's3cr3t', labels: { scope: 'billing' } },
    });
    assert.equal(secRes.statusCode, 201);
    const secList = await app.inject({ method: 'GET', url: '/api/secrets', headers: ownerHeaders });
    assert.deepEqual(secList.json().secrets[0].labels, { scope: 'billing' });

    const remoteOvRes = await app.inject({
      method: 'POST',
      url: '/api/overrides',
      headers: ownerHeaders,
      payload: {
        name: 'Remote-SB',
        target: 'sing-box',
        format: 'js',
        sourceType: 'remote',
        remoteUrl: 'https://example.com/override.js',
        versionRange: '1.11.0 - *',
        labels: { channel: 'stable' },
      },
    });
    assert.equal(remoteOvRes.statusCode, 201);
    assert.equal(remoteOvRes.json().override.sourceType, 'remote');
    assert.equal(remoteOvRes.json().override.versionRange, '1.11.0 - *');
    assert.deepEqual(remoteOvRes.json().override.labels, { channel: 'stable' });

    const verRes = await app.inject({
      method: 'GET',
      url: '/api/platforms/sing-box/versions',
      headers: ownerHeaders,
    });
    assert.equal(verRes.statusCode, 200);
    assert.ok(verRes.json().versions.includes('1.14.1'));

    // Strict K8s label validation rejects spaces
    const badLabelRes = await app.inject({
      method: 'POST',
      url: '/api/secrets',
      headers: ownerHeaders,
      payload: { keyName: 'BAD_LBL', value: 'v', labels: { 'has space': 'nope' } },
    });
    assert.equal(badLabelRes.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('Owner UserGroup replaces static role and Pipelines enforce request vs override homogeneity', async () => {
  const { app } = await createTestServer();
  try {
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'rootadmin', password: 'ownerpassword' },
    });
    assert.equal(setupRes.statusCode, 201);
    const rootId = setupRes.json().user.id;
    const ownerHeaders = { authorization: `Bearer ${setupRes.json().token}` };

    // Built-in Owner UserGroup exists with rootadmin as member and cannot be deleted
    const ugList = await app.inject({ method: 'GET', url: '/api/user-groups', headers: ownerHeaders });
    const ownerGroup = ugList.json().userGroups.find((g) => g.isOwnerGroup);
    assert.ok(ownerGroup);
    assert.ok(ownerGroup.userIds.includes(rootId));

    const delOwnerGroup = await app.inject({
      method: 'DELETE',
      url: `/api/user-groups/${ownerGroup.id}`,
      headers: ownerHeaders,
    });
    assert.equal(delOwnerGroup.statusCode, 400);

    // Cannot remove the last member of Owner UserGroup
    const emptyOwnerGroup = await app.inject({
      method: 'PUT',
      url: `/api/user-groups/${ownerGroup.id}`,
      headers: ownerHeaders,
      payload: { userIds: [] },
    });
    assert.equal(emptyOwnerGroup.statusCode, 400);

    // Promote a new user by adding them to the Owner UserGroup
    const u2Res = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: ownerHeaders,
      payload: { username: 'secondadmin', userGroupIds: [ownerGroup.id] },
    });
    assert.equal(u2Res.statusCode, 201);
    assert.equal(u2Res.json().user.isOwner, true);
    const u2Login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'secondadmin', password: u2Res.json().initialPassword },
    });
    assert.equal(u2Login.json().user.isOwner, true);
    const u2Headers = { authorization: `Bearer ${u2Login.json().token}` };
    // Second admin can access Owner-only /api/users endpoint
    assert.equal((await app.inject({ method: 'GET', url: '/api/users', headers: u2Headers })).statusCode, 200);

    // Create a Request Script and a Named Override
    const sRes = await app.inject({
      method: 'POST',
      url: '/api/scripts',
      headers: ownerHeaders,
      payload: {
        name: 'ReqScript',
        code: `export async function produce({ lib, user, response }) {
          const out = lib.createSingBox().produce(user.proxies(), { enableOverride: true });
          response.write(JSON.stringify(out));
        }`,
      },
    });
    const scriptId = sRes.json().script.id;

    const ovRes = await app.inject({
      method: 'POST',
      url: '/api/overrides',
      headers: ownerHeaders,
      payload: {
        name: 'OvOne',
        target: 'sing-box',
        format: 'json',
        content: { domain_strategy: 'ipv4_only' },
      },
    });
    const overrideId = ovRes.json().override.id;

    // Override Pipeline accepts named overrides, rejects anonymous IDs and request scripts
    const badAnonPipe = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: ownerHeaders,
      payload: { name: 'BadAnon', kind: 'override', steps: [{ scriptId: 'anon:node:1:sing-box:0' }] },
    });
    assert.equal(badAnonPipe.statusCode, 400);

    const badMixedPipe = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: ownerHeaders,
      payload: { name: 'BadMixed', kind: 'override', steps: [{ scriptId }] },
    });
    assert.equal(badMixedPipe.statusCode, 400);

    const ovPipeRes = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: ownerHeaders,
      payload: { name: 'GoodOvPipe', kind: 'override', steps: [{ scriptId: overrideId, enabled: true }] },
    });
    assert.equal(ovPipeRes.statusCode, 201);
    const ovPipeId = ovPipeRes.json().pipeline.id;

    const reqPipeRes = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: ownerHeaders,
      payload: { name: 'GoodReqPipe', kind: 'request', steps: [{ scriptId, enabled: true }] },
    });
    assert.equal(reqPipeRes.statusCode, 201);
    const reqPipeId = reqPipeRes.json().pipeline.id;

    // Owner UserGroup can be assigned a Request Pipeline!
    const assignRes = await app.inject({
      method: 'PUT',
      url: `/api/user-groups/${ownerGroup.id}`,
      headers: ownerHeaders,
      payload: { pipelineIds: [reqPipeId] },
    });
    assert.equal(assignRes.statusCode, 200);
    assert.deepEqual(assignRes.json().userGroup.pipelineIds, [reqPipeId]);

    // Node binding multiple anonymous overrides + Override Pipeline executes cleanly in sandbox
    await app.inject({
      method: 'POST',
      url: '/api/nodes',
      headers: ownerHeaders,
      payload: {
        name: 'PipeNode',
        type: 'shadowsocks',
        config: { server: '1.1.1.1', server_port: 8388, method: 'aes-128-gcm', password: 'pw' },
        anonymousOverrides: {
          'sing-box': [
            { format: 'json', content: { routing_mark: 11 } },
            { format: 'json', content: { detour: 'hop-1' } },
          ],
        },
        overrides: { 'sing-box': { overrideIds: [], pipelineIds: [ovPipeId] } },
      },
    });

    const testRun = await app.inject({
      method: 'POST',
      url: `/api/pipelines/${reqPipeId}/test`,
      headers: ownerHeaders,
      payload: {},
    });
    assert.equal(testRun.statusCode, 200);
    const produced = JSON.parse(testRun.json().response.body);
    assert.equal(produced[0].routing_mark, 11);
    assert.equal(produced[0].detour, 'hop-1');
    assert.equal(produced[0].domain_strategy, 'ipv4_only');
  } finally {
    await app.close();
  }
});

test('partitioned Script Library, 4-kind Pipelines, default internal preview, subscription access logs, ip-geo, and token reset', async () => {
  const { app } = await createTestServer({ trustProxy: true });
  try {
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'owner', password: 'ownerpassword' },
    });
    const ownerHeaders = { authorization: `Bearer ${setupRes.json().token}` };

    // 1. Create a node and verify /api/nodes/preview defaults to internal canonical object with nodeMeta
    const nRes = await app.inject({
      method: 'POST',
      url: '/api/nodes',
      headers: ownerHeaders,
      payload: {
        name: 'Preview-SS',
        type: 'shadowsocks',
        labels: { region: 'HKG' },
        config: { server: '1.1.1.1', server_port: 8388, method: 'aes-128-gcm', password: 'pw' },
      },
    });
    assert.equal(nRes.statusCode, 201);

    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/nodes/preview',
      headers: ownerHeaders,
      payload: {},
    });
    assert.equal(previewRes.statusCode, 200);
    assert.equal(previewRes.json().target, 'internal');
    const previewNode = previewRes.json().result.nodes[0];
    assert.deepEqual(Object.keys(previewNode).sort(), [
      'config',
      'labels',
      'name',
      'nodeMeta',
      'type',
    ]);
    assert.equal(previewNode.labels.region, 'HKG');
    assert.deepEqual(previewNode.nodeMeta.overrides, {});
    assert.deepEqual(previewNode.nodeMeta.anonymousOverrides, {});

    // Batch import of internal objects via POST /api/nodes/import preserves labels & overrides
    const batchImpRes = await app.inject({
      method: 'POST',
      url: '/api/nodes/import',
      headers: ownerHeaders,
      payload: {
        format: 'internal',
        text: JSON.stringify([
          previewNode,
          {
            name: 'Batch-Internal-2',
            type: 'trojan',
            config: { server: '8.8.8.8', server_port: 443, password: 'pw' },
            nodeMeta: { label: { region: 'SGP' } },
          },
        ]),
      },
    });
    assert.equal(batchImpRes.statusCode, 201);
    assert.equal(batchImpRes.json().nodes.length, 2);
    assert.equal(batchImpRes.json().nodes[1].labels.region, 'SGP');

    // Universal '*' target is no longer accepted on Overrides (cross-platform logic belongs in NodeScript)
    const starOv = await app.inject({
      method: 'POST',
      url: '/api/overrides',
      headers: ownerHeaders,
      payload: { name: 'BadStar', target: '*', format: 'json', content: {} },
    });
    assert.equal(starOv.statusCode, 400);

    // 2. Partitioned Script Library (request, node_group, node) + matching 4-kind Pipelines
    const reqScript = await app.inject({
      method: 'POST',
      url: '/api/scripts',
      headers: ownerHeaders,
      payload: {
        name: 'Req-One',
        scriptType: 'request',
        code: `export const configure = () => ({ tag: { defaultValue: 'v1', name: 'Tag' } });
               export async function produce({ config, response }) { response.write('tag=' + config.tag); }`,
      },
    });
    assert.equal(reqScript.statusCode, 201);
    const reqScriptId = reqScript.json().script.id;

    const grpScript = await app.inject({
      method: 'POST',
      url: '/api/scripts',
      headers: ownerHeaders,
      payload: {
        name: 'Filter-One',
        scriptType: 'node_group',
        code: `export default function(nodes) { return nodes; }`,
      },
    });
    assert.equal(grpScript.statusCode, 201);
    const grpScriptId = grpScript.json().script.id;

    // Cross-type step rejected in Pipeline
    const badCross = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: ownerHeaders,
      payload: { name: 'BadCross', kind: 'request', steps: [{ scriptId: grpScriptId }] },
    });
    assert.equal(badCross.statusCode, 400);

    const reqPipe = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: ownerHeaders,
      payload: { name: 'ReqPipe', kind: 'request', steps: [{ scriptId: reqScriptId }] },
    });
    assert.equal(reqPipe.statusCode, 201);
    const reqPipeId = reqPipe.json().pipeline.id;

    // 3. Create Subscription Link with independent config, edit it, fetch it, inspect logs, lookup local ip-geo, and reset token
    const subRes = await app.inject({
      method: 'POST',
      url: '/api/subscriptions',
      headers: ownerHeaders,
      payload: {
        name: 'Phone Sub',
        pipelineId: reqPipeId,
        configValues: { [reqScriptId]: { tag: 'phone-v1' } },
      },
    });
    assert.equal(subRes.statusCode, 201);
    const linkId = subRes.json().link.id;
    const oldToken = subRes.json().link.token;

    // Edit link configValues after creation
    const editRes = await app.inject({
      method: 'PUT',
      url: `/api/subscriptions/${linkId}`,
      headers: ownerHeaders,
      payload: { configValues: { [reqScriptId]: { tag: 'phone-v2' } } },
    });
    assert.equal(editRes.statusCode, 200);

    // Fetch link with forwarded IP & UA
    const fetchRes = await app.inject({
      method: 'GET',
      url: `/sub/${oldToken}`,
      headers: { 'x-forwarded-for': '203.0.113.42', 'user-agent': 'SFM (sing-box 1.14.0; language zh-Hans-CN)' },
    });
    assert.equal(fetchRes.statusCode, 200);
    assert.equal(fetchRes.body, 'tag=phone-v2');

    // Verify access log recorded IP, UA, status, and timestamp
    const logsRes = await app.inject({
      method: 'GET',
      url: `/api/subscriptions/${linkId}/logs`,
      headers: ownerHeaders,
    });
    assert.equal(logsRes.statusCode, 200);
    assert.equal(logsRes.json().logs.length, 1);
    assert.equal(logsRes.json().logs[0].ip, '203.0.113.42');
    assert.equal(logsRes.json().logs[0].statusCode, 200);
    assert.ok(logsRes.json().logs[0].userAgent.includes('SFM'));

    // Local IP geo returns clean local descriptor
    const geoRes = await app.inject({
      method: 'GET',
      url: '/api/ip-geo?ip=127.0.0.1',
      headers: ownerHeaders,
    });
    assert.equal(geoRes.statusCode, 200);
    assert.equal(geoRes.json().isPrivate, true);

    // Reset subscription token invalidates old link and issues working new link
    const resetRes = await app.inject({
      method: 'POST',
      url: `/api/subscriptions/${linkId}/reset-token`,
      headers: ownerHeaders,
      payload: { resetUsedCount: true },
    });
    assert.equal(resetRes.statusCode, 200);
    const newToken = resetRes.json().link.token;
    assert.notEqual(newToken, oldToken);
    assert.equal(resetRes.json().link.usedCount, 0);

    assert.equal((await app.inject({ method: 'GET', url: `/sub/${oldToken}` })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: `/sub/${newToken}` })).statusCode, 200);
  } finally {
    await app.close();
  }
});
