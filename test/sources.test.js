import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { fetchSubscriptionText, validateProxyUrl } from '../src/sandbox/proxyFetch.js';

const TEST_KEY = crypto.randomBytes(32);

function startServer(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(server.address().port);
    });
  });
}

function closeServer(server) {
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
  return new Promise((resolve) => server.close(() => resolve()));
}

test('fetchSubscriptionText supports HTTP proxy auth and SOCKS5 RFC 1929 auth', async () => {
  // 1. Local target HTTP server returning Mihomo YAML + Subscription-Userinfo header
  const targetServer = http.createServer((req, res) => {
    res.writeHead(200, {
      'content-type': 'text/yaml; charset=utf-8',
      'subscription-userinfo': 'upload=1024; download=2048; total=1048576; expire=1900000000',
      'x-echo-ua': req.headers['user-agent'] || '',
    });
    res.end('proxies:\n  - name: "HK-Proxy"\n    type: ss\n    server: 1.1.1.1\n    port: 443\n    cipher: aes-128-gcm\n    password: pw\n');
  });
  const targetPort = await startServer(targetServer);

  // 2. Local HTTP forward proxy requiring Basic auth
  const expectedAuth = `Basic ${Buffer.from('puser:ppass').toString('base64')}`;
  let httpProxyHits = 0;
  const httpProxy = http.createServer((req, res) => {
    if (req.headers['proxy-authorization'] !== expectedAuth) {
      res.writeHead(407);
      res.end('Proxy auth required');
      return;
    }
    httpProxyHits += 1;
    const parsed = new URL(req.url);
    const upstream = http.request(
      {
        host: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: req.method,
        headers: { 'user-agent': req.headers['user-agent'] || '' },
      },
      (upRes) => {
        res.writeHead(upRes.statusCode, upRes.headers);
        upRes.pipe(res);
      },
    );
    upstream.end();
  });
  const httpProxyPort = await startServer(httpProxy);

  // 3. Minimal SOCKS5 proxy requiring username/password auth (RFC 1929)
  let socks5Hits = 0;
  const socks5Sockets = new Set();
  const socks5Proxy = net.createServer((client) => {
    socks5Sockets.add(client);
    client.on('close', () => socks5Sockets.delete(client));
    let stage = 'greeting';
    let buf = Buffer.alloc(0);
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'greeting' && buf.length >= 2) {
        const nMethods = buf[1];
        if (buf.length < 2 + nMethods) return;
        buf = buf.subarray(2 + nMethods);
        stage = 'auth';
        client.write(Buffer.from([0x05, 0x02])); // Select username/password
      }
      if (stage === 'auth' && buf.length >= 2) {
        const uLen = buf[1];
        if (buf.length < 2 + uLen + 1) return;
        const pLen = buf[2 + uLen];
        if (buf.length < 3 + uLen + pLen) return;
        const u = buf.subarray(2, 2 + uLen).toString('utf8');
        const p = buf.subarray(3 + uLen, 3 + uLen + pLen).toString('utf8');
        buf = buf.subarray(3 + uLen + pLen);
        if (u !== 'suser' || p !== 'spass') {
          client.end(Buffer.from([0x01, 0x01]));
          return;
        }
        stage = 'request';
        client.write(Buffer.from([0x01, 0x00]));
      }
      if (stage === 'request' && buf.length >= 4) {
        const atyp = buf[3];
        let destHost = '';
        let offset = 4;
        if (atyp === 0x01) {
          if (buf.length < 10) return;
          destHost = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`;
          offset = 8;
        } else if (atyp === 0x03) {
          if (buf.length < 5) return;
          const dLen = buf[4];
          if (buf.length < 5 + dLen + 2) return;
          destHost = buf.subarray(5, 5 + dLen).toString('utf8');
          offset = 5 + dLen;
        } else {
          client.destroy();
          return;
        }
        const destPort = buf.readUInt16BE(offset);
        const remaining = buf.subarray(offset + 2);
        stage = 'tunnel';
        client.off('data', onData);
        socks5Hits += 1;

        const remote = net.connect(destPort, destHost, () => {
          client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          if (remaining.length > 0) remote.write(remaining);
          client.pipe(remote);
          remote.pipe(client);
        });
        remote.on('error', () => client.destroy());
      }
    };
    client.on('data', onData);
  });
  const socks5Port = await startServer(socks5Proxy);

  try {
    // HTTP proxy with credentials
    const httpRes = await fetchSubscriptionText(`http://127.0.0.1:${targetPort}/sub`, {
      proxyUrl: `http://puser:ppass@127.0.0.1:${httpProxyPort}`,
      allowPrivateProxy: true,
      allowPrivateTarget: true,
      userAgent: 'clash.meta/1.19.12',
    });
    assert.equal(httpRes.status, 200);
    assert.equal(httpProxyHits, 1);
    assert.equal(httpRes.headers['x-echo-ua'], 'clash.meta/1.19.12');
    assert.ok(httpRes.headers['subscription-userinfo'].includes('total=1048576'));
    assert.ok(httpRes.text.includes('HK-Proxy'));

    // SOCKS5 proxy with RFC 1929 credentials
    const socksRes = await fetchSubscriptionText(`http://127.0.0.1:${targetPort}/sub`, {
      proxyUrl: `socks5://suser:spass@127.0.0.1:${socks5Port}`,
      allowPrivateProxy: true,
      allowPrivateTarget: true,
      userAgent: 'sing-box/1.14.1',
    });
    assert.equal(socksRes.status, 200);
    assert.equal(socks5Hits, 1);
    assert.equal(socksRes.headers['x-echo-ua'], 'sing-box/1.14.1');
    assert.ok(socksRes.text.includes('HK-Proxy'));

    // SSRF guard rejects private proxy URL when allowPrivateProxy is false
    await assert.rejects(
      () =>
        fetchSubscriptionText('https://example.com/sub', {
          proxyUrl: `socks5://127.0.0.1:${socks5Port}`,
          allowPrivateProxy: false,
        }),
      /private|reserved|local/i,
    );
  } finally {
    for (const s of socks5Sockets) s.destroy();
    await Promise.all([closeServer(targetServer), closeServer(httpProxy), closeServer(socks5Proxy)]);
  }
});

test('Subscription Sources end-to-end: docs/examples/subscribe/{mihomo,sing-box}.js, auto/manual modes, caching, NodeGroup & UserGroup grants', async () => {
  const mihomoExampleCode = fs.readFileSync(
    path.resolve(process.cwd(), 'docs/examples/subscribe/mihomo.js'),
    'utf8',
  );
  const singboxExampleCode = fs.readFileSync(
    path.resolve(process.cwd(), 'docs/examples/subscribe/sing-box.js'),
    'utf8',
  );

  const mihomoSubYaml = `
proxies:
  - name: "香港 01"
    type: ss
    server: hk1.example.com
    port: 8388
    cipher: aes-128-gcm
    password: secret
  - name: "Disable-Node"
    type: trojan
    server: dis.example.com
    port: 443
    password: pw
`;

  const singboxSubJson = JSON.stringify({
    outbounds: [
      {
        type: 'shadowsocks',
        tag: '香港 Sing',
        server: 'hk-sb.example.com',
        server_port: 8388,
        method: 'aes-128-gcm',
        password: 'pw',
      },
      {
        type: 'trojan',
        tag: 'Disable Sing',
        server: 'dis-sb.example.com',
        server_port: 443,
        password: 'pw',
      },
    ],
  });

  let mockFetchCalls = 0;
  const mockSourceFetch = async (url, opts) => {
    mockFetchCalls += 1;
    if (url.includes('mihomo-auto')) {
      return {
        status: 200,
        statusText: 'OK',
        ok: true,
        url,
        headers: {
          'content-type': 'text/yaml',
          'subscription-userinfo': 'upload=100; download=200; total=5000',
          'x-used-proxy': opts.proxyUrl || '',
        },
        text: mihomoSubYaml,
      };
    }
    return {
      status: 200,
      statusText: 'OK',
      ok: true,
      url,
      headers: { 'content-type': 'application/json' },
      text: singboxSubJson,
    };
  };

  const { app, scheduler } = await createApp({
    dbPath: ':memory:',
    encryptionKey: TEST_KEY,
    logger: false,
    serveStaticFrontend: false,
    subscriptionSchedulerIntervalMs: 0, // driven manually in test
    sourceFetchImpl: mockSourceFetch,
  });

  try {
    // 1. Setup Owner
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'admin', password: 'password123' },
    });
    assert.equal(setupRes.statusCode, 201);
    const ownerCookie = setupRes.headers['set-cookie'];

    // 2. Create a regular user (alice) and another ungranted user (bob)
    const aliceCreate = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: ownerCookie },
      payload: { username: 'alice' },
    });
    assert.equal(aliceCreate.statusCode, 201);
    const aliceUser = aliceCreate.json().user;
    const aliceLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: aliceCreate.json().initialPassword },
    });
    const aliceCookie = aliceLogin.headers['set-cookie'];

    const bobCreate = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: ownerCookie },
      payload: { username: 'bob' },
    });
    const bobLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'bob', password: bobCreate.json().initialPassword },
    });
    const bobCookie = bobLogin.headers['set-cookie'];

    // Non-owner cannot use private proxy URL by default
    const badProxyRes = await app.inject({
      method: 'POST',
      url: '/api/sources',
      headers: { cookie: aliceCookie },
      payload: {
        name: 'Alice-Blocked-Proxy',
        mode: 'manual_fetch',
        url: 'https://airport.example.com/sub',
        proxyUrl: 'socks5://127.0.0.1:1080',
      },
    });
    assert.equal(badProxyRes.statusCode, 400);

    // 3. Owner creates Auto-Pull Mihomo Subscription Source with local proxy (allowed for Owner)
    //    and binds exact `docs/examples/subscribe/mihomo.js` as anonymous script!
    const mhSrcCreate = await app.inject({
      method: 'POST',
      url: '/api/sources',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Airport-Mihomo',
        mode: 'auto',
        url: 'https://airport.example.com/mihomo-auto',
        proxyUrl: 'socks5://127.0.0.1:7890',
        autoIntervalSec: 3600,
        cacheEnabled: true,
        cacheTtl: 300,
        labels: { Provider: 'AirportA' },
        scriptBinding: { mode: 'anonymous', anonymousCode: mihomoExampleCode },
      },
    });
    assert.equal(mhSrcCreate.statusCode, 201);
    const mhSource = mhSrcCreate.json().source;
    assert.equal(mhSource.format, ''); // Not fetched yet

    // Create a Manual-Fetch source (should NOT be touched by scheduler.tick())
    const mfSrcCreate = await app.inject({
      method: 'POST',
      url: '/api/sources',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Manual-Fetch-Src',
        mode: 'manual_fetch',
        url: 'https://airport.example.com/singbox-manual',
        scriptBinding: { mode: 'none' },
      },
    });
    assert.equal(mfSrcCreate.statusCode, 201);
    const mfSource = mfSrcCreate.json().source;

    // Run scheduler tick -> only auto-mode source is fetched, format auto-detected & pinned!
    const tickRes = await scheduler.tick({ fetchImpl: mockSourceFetch });
    assert.equal(tickRes.refreshed, 1);
    assert.equal(mockFetchCalls, 1);

    const mhAfterTick = await app.inject({
      method: 'GET',
      url: `/api/sources/${mhSource.id}`,
      headers: { cookie: ownerCookie },
    });
    assert.equal(mhAfterTick.json().source.format, 'mihomo');
    assert.equal(mhAfterTick.json().source.fetchResponse.status, 200);
    assert.ok(mhAfterTick.json().source.fetchResponse.headers['subscription-userinfo'].includes('total=5000'));

    // Second tick within interval skips already-fresh source
    const tickRes2 = await scheduler.tick({ fetchImpl: mockSourceFetch });
    assert.equal(tickRes2.refreshed, 0);

    // Manual fetch endpoint works for manual_fetch mode and parses without script (beginner zero-code mode)
    const manualFetchRes = await app.inject({
      method: 'POST',
      url: `/api/sources/${mfSource.id}/fetch`,
      headers: { cookie: ownerCookie },
      payload: {},
    });
    assert.equal(manualFetchRes.statusCode, 200);
    assert.equal(manualFetchRes.json().source.format, 'sing-box');

    const zeroCodePreview = await app.inject({
      method: 'POST',
      url: '/api/sources/preview',
      headers: { cookie: ownerCookie },
      payload: { sourceId: mfSource.id },
    });
    assert.equal(zeroCodePreview.statusCode, 200);
    assert.equal(zeroCodePreview.json().nodes.length, 2);
    assert.equal(zeroCodePreview.json().nodes[0].name, '香港 Sing');

    // 4. Create Manual-Input Sing-box Subscription Source using exact `docs/examples/subscribe/sing-box.js`
    //    and verify response === null for manual input + unrecognized format warning!
    const unrecognizedCreate = await app.inject({
      method: 'POST',
      url: '/api/sources',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Custom-Unknown',
        mode: 'manual_input',
        url: 'https://reference-only.example.com',
        rawContent: 'custom-unrecognized-format-payload',
      },
    });
    assert.equal(unrecognizedCreate.statusCode, 201);
    assert.equal(unrecognizedCreate.json().needsManualFormat, true);
    assert.equal(unrecognizedCreate.json().source.format, '');

    const sbSrcCreate = await app.inject({
      method: 'POST',
      url: '/api/sources',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Manual-SingBox',
        mode: 'manual_input',
        url: 'https://display-only.example.com/sb',
        rawContent: singboxSubJson,
        scriptBinding: { mode: 'anonymous', anonymousCode: singboxExampleCode },
      },
    });
    assert.equal(sbSrcCreate.statusCode, 201);
    const sbSource = sbSrcCreate.json().source;
    assert.equal(sbSource.format, 'sing-box');
    assert.equal(sbSource.fetchResponse, null);

    // Live Preview on both example scripts verifies labels from docs/examples/subscribe/*.js
    const mhPreview = await app.inject({
      method: 'POST',
      url: '/api/sources/preview',
      headers: { cookie: ownerCookie },
      payload: { sourceId: mhSource.id },
    });
    assert.equal(mhPreview.statusCode, 200);
    const mhPreviewNodes = mhPreview.json().nodes;
    assert.equal(mhPreviewNodes.length, 2);
    assert.equal(mhPreviewNodes[0].labels.Location, 'HKG');
    assert.equal(mhPreviewNodes[0].labels.Provider, 'AirportA');
    assert.equal(mhPreviewNodes[1].labels.Enabled, 'false');

    const sbPreview = await app.inject({
      method: 'POST',
      url: '/api/sources/preview',
      headers: { cookie: ownerCookie },
      payload: { sourceId: sbSource.id },
    });
    assert.equal(sbPreview.statusCode, 200);
    assert.equal(sbPreview.json().nodes[0].labels.Location, 'HKG');
    assert.equal(sbPreview.json().nodes[1].labels.Enabled, 'false');

    // 5. Verify context (`response` vs `null`) + request-time cache control (cacheEnabled true vs false)
    const responseInspectScript = `
export default function (content, { lib, platform, response }) {
  const cfg = lib.yaml.load(content);
  const nodes = lib.createMihomo().parse(cfg.proxies || []);
  const stamp = String(Date.now()) + '-' + lib.uuid().slice(0, 6);
  const hasResp = response !== null && response.status === 200 ? 'yes' : 'no';
  return nodes.map((n) => {
    n.labels.RunStamp = stamp;
    n.labels.HasResp = hasResp;
    n.labels.Platform = platform;
    return n;
  });
}
`;
    const cachedSrcRes = await app.inject({
      method: 'POST',
      url: '/api/sources',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Cache-Test-Source',
        mode: 'manual_fetch',
        url: 'https://airport.example.com/mihomo-auto',
        cacheEnabled: true,
        cacheTtl: 300,
        scriptBinding: { mode: 'anonymous', anonymousCode: responseInspectScript },
        fetchNow: true,
      },
    });
    assert.equal(cachedSrcRes.statusCode, 201);
    const cachedSrc = cachedSrcRes.json().source;

    // 6. NodeGroup references Subscription Source + filters out `Enabled=false` via node_group script!
    const ngRes = await app.inject({
      method: 'POST',
      url: '/api/groups',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Airport-Enabled-Group',
        subscriptionIds: [mhSource.id],
        scriptBinding: {
          mode: 'anonymous',
          anonymousCode: `export default function(nodes) { return nodes.filter((n) => n.labels?.Enabled !== "false"); }`,
        },
      },
    });
    assert.equal(ngRes.statusCode, 201);
    const nodeGroup = ngRes.json().group;
    assert.deepEqual(nodeGroup.subscriptionIds, [mhSource.id]);

    // Selector node referencing that NodeGroup
    const selRes = await app.inject({
      method: 'POST',
      url: '/api/nodes',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Auto-Selector',
        type: 'selector',
        config: { members: [{ kind: 'group', id: nodeGroup.id }] },
      },
    });
    assert.equal(selRes.statusCode, 201);
    const selectorNode = selRes.json().node;

    // Request script & Pipeline
    const reqScriptRes = await app.inject({
      method: 'POST',
      url: '/api/scripts',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Main-Req',
        scriptType: 'request',
        code: `
export async function produce({ lib, user, response }) {
  const proxies = user.proxies();
  const sb = lib.createSingBox();
  const outbounds = sb.produce(proxies, { enableOverride: true });
  response.write(JSON.stringify({ proxies, outbounds }), { contentType: 'application/json' });
}
`,
      },
    });
    assert.equal(reqScriptRes.statusCode, 201);
    const reqPipeRes = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Main-Pipe',
        kind: 'request',
        steps: [{ scriptId: reqScriptRes.json().script.id, enabled: true }],
      },
    });
    assert.equal(reqPipeRes.statusCode, 201);
    const reqPipe = reqPipeRes.json().pipeline;

    // Grant Alice access via UserGroup: Selector node + NodeGroup + cachedSrc + Pipeline
    const ugRes = await app.inject({
      method: 'POST',
      url: '/api/user-groups',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'VIP-Users',
        userIds: [aliceUser.id],
        nodeIds: [selectorNode.id],
        nodeGroupIds: [nodeGroup.id],
        subscriptionIds: [cachedSrc.id],
        pipelineIds: [reqPipe.id],
      },
    });
    assert.equal(ugRes.statusCode, 201);
    assert.deepEqual(ugRes.json().userGroup.subscriptionIds, [cachedSrc.id]);

    // Security check: Alice can see cachedSrc metadata but NOT Owner's secret URL / proxyUrl / rawContent / upstream URL or headers!
    const aliceSrcDetail = await app.inject({
      method: 'GET',
      url: `/api/sources/${cachedSrc.id}`,
      headers: { cookie: aliceCookie },
    });
    assert.equal(aliceSrcDetail.statusCode, 200);
    assert.equal(aliceSrcDetail.json().source.canEdit, false);
    assert.equal(aliceSrcDetail.json().source.url, undefined);
    assert.equal(aliceSrcDetail.json().source.rawContent, undefined);
    assert.equal(aliceSrcDetail.json().source.fetchResponse?.url, undefined);
    assert.equal(aliceSrcDetail.json().source.fetchResponse?.headers?.['x-used-proxy'], undefined);
    assert.ok(aliceSrcDetail.json().source.fetchResponse?.headers?.['subscription-userinfo']);

    // Security check: Non-owner cannot wipe global cache or execute ungranted private/global scripts
    const aliceWipeCache = await app.inject({
      method: 'POST',
      url: '/api/cache/refresh',
      headers: { cookie: aliceCookie },
      payload: {},
    });
    assert.equal(aliceWipeCache.statusCode, 403);

    // Owner creates an ungranted global request script -> Bob must NOT be able to test or put it in a pipeline
    const secretReqScript = await app.inject({
      method: 'POST',
      url: '/api/scripts',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Owner-Only-Req',
        scriptType: 'request',
        code: `export function produce({ response }) { response.write("SECRET"); }`,
      },
    });
    assert.equal(secretReqScript.statusCode, 201);
    const secretScriptId = secretReqScript.json().script.id;

    const bobTestUngranted = await app.inject({
      method: 'POST',
      url: '/api/scripts/test',
      headers: { cookie: bobCookie },
      payload: { scriptId: secretScriptId },
    });
    assert.equal(bobTestUngranted.statusCode, 403);

    const bobCreatePipeUngranted = await app.inject({
      method: 'POST',
      url: '/api/pipelines',
      headers: { cookie: bobCookie },
      payload: {
        name: 'Bob-Steal-Pipe',
        kind: 'request',
        steps: [{ scriptId: secretScriptId, enabled: true }],
      },
    });
    assert.equal(bobCreatePipeUngranted.statusCode, 400);

    // Security check: Subscription node IDs are always namespaced so they cannot collide with manual DB node UUIDs
    const spoofPreview = await app.inject({
      method: 'POST',
      url: '/api/sources/preview',
      headers: { cookie: ownerCookie },
      payload: {
        name: 'Spoof-Check',
        mode: 'manual_input',
        format: 'mihomo',
        rawContent: mihomoSubYaml,
        scriptBinding: {
          mode: 'anonymous',
          anonymousCode: `export default function(content, { lib }) {
            const nodes = lib.createMihomo().parse(lib.yaml.load(content).proxies);
            nodes[0].nodeMeta.id = "${selectorNode.id}";
            return nodes;
          }`,
        },
      },
    });
    assert.equal(spoofPreview.statusCode, 200);
    assert.ok(spoofPreview.json().nodes[0].nodeMeta.id.startsWith('subnode:'));
    assert.notEqual(spoofPreview.json().nodes[0].nodeMeta.id, selectorNode.id);

    // Bob has NO grants -> sees 0 sources
    const bobSources = await app.inject({
      method: 'GET',
      url: '/api/sources',
      headers: { cookie: bobCookie },
    });
    assert.equal(bobSources.json().sources.length, 0);

    // Alice creates a subscription link and pulls it twice -> cache hit preserves identical RunStamp!
    const linkRes = await app.inject({
      method: 'POST',
      url: '/api/subscriptions',
      headers: { cookie: aliceCookie },
      payload: { name: 'Alice-Sub', pipelineId: reqPipe.id },
    });
    assert.equal(linkRes.statusCode, 201);
    const token = linkRes.json().link.token;

    const pull1 = await app.inject({ method: 'GET', url: `/sub/${token}` });
    assert.equal(pull1.statusCode, 200);
    const body1 = pull1.json();

    // Selector expanded NodeGroup's subscription source AND filtered out Disable-Node!
    const selectorOut = body1.outbounds.find((o) => o.tag === 'Auto-Selector');
    assert.ok(selectorOut);
    assert.deepEqual(selectorOut.outbounds, ['香港 01']);

    // cachedSrc passed real HTTP response to subscribe script
    const cachedNode1 = body1.proxies.find((p) => p.nodeMeta?.subscriptionId === cachedSrc.id);
    assert.ok(cachedNode1);
    assert.equal(cachedNode1.labels.HasResp, 'yes');
    assert.equal(cachedNode1.labels.Platform, 'mihomo');
    const firstStamp = cachedNode1.labels.RunStamp;

    // Second request hits cache -> exact same RunStamp!
    const pull2 = await app.inject({ method: 'GET', url: `/sub/${token}` });
    const cachedNode2 = pull2.json().proxies.find((p) => p.nodeMeta?.subscriptionId === cachedSrc.id);
    assert.equal(cachedNode2.labels.RunStamp, firstStamp);

    // Disable caching on cachedSrc -> two requests produce DIFFERENT RunStamps!
    await app.inject({
      method: 'PUT',
      url: `/api/sources/${cachedSrc.id}`,
      headers: { cookie: ownerCookie },
      payload: { cacheEnabled: false },
    });
    const pull3 = await app.inject({ method: 'GET', url: `/sub/${token}` });
    const pull4 = await app.inject({ method: 'GET', url: `/sub/${token}` });
    const stamp3 = pull3.json().proxies.find((p) => p.nodeMeta?.subscriptionId === cachedSrc.id).labels.RunStamp;
    const stamp4 = pull4.json().proxies.find((p) => p.nodeMeta?.subscriptionId === cachedSrc.id).labels.RunStamp;
    assert.notEqual(stamp3, stamp4);

    // 7. Inline preview endpoint for Anonymous Script Workspace (node & node_group)
    const inlineNodePreview = await app.inject({
      method: 'POST',
      url: '/api/scripts/preview-inline',
      headers: { cookie: ownerCookie },
      payload: {
        kind: 'node',
        code: `export default function(node, { targetPlatform }) { node.name = node.name + '-' + targetPlatform; return node; }`,
        node: {
          name: 'TestNode',
          type: 'shadowsocks',
          config: { server: '1.1.1.1', server_port: 443, method: 'aes-128-gcm', password: 'pw' },
        },
        targetPlatform: 'mihomo',
      },
    });
    assert.equal(inlineNodePreview.statusCode, 200);
    assert.equal(inlineNodePreview.json().node.name, 'TestNode-mihomo');

    // Inline JS override preview for CodeWorkspaceDialog
    const inlineOverridePreview = await app.inject({
      method: 'POST',
      url: '/api/scripts/preview-inline',
      headers: { cookie: ownerCookie },
      payload: {
        kind: 'override',
        code: `export default function(node, { rawNode, targetPlatform }) { node.detour = rawNode.name + ':' + targetPlatform; return node; }`,
        node: {
          name: 'RelayNode',
          type: 'shadowsocks',
          config: { server: '1.1.1.1', server_port: 443, method: 'aes-128-gcm', password: 'pw' },
        },
        targetPlatform: 'sing-box',
      },
    });
    assert.equal(inlineOverridePreview.statusCode, 200);
    assert.equal(inlineOverridePreview.json().node.detour, 'RelayNode:sing-box');
  } finally {
    await app.close();
  }
});

test('proxyFetch security: redacts proxy credentials, blocks zip bombs, and strips Authorization across origins', async () => {
  // 1. Proxy password must never be echoed in error messages
  await assert.rejects(
    () => validateProxyUrl('http://user:SuperSecretPass99@bad host:invalid'),
    (err) => !String(err.message).includes('SuperSecretPass99'),
  );

  // 2. Zip bomb (tiny gzip expanding beyond maxBytes) is aborted cleanly via maxOutputLength
  const bombPayload = zlib.gzipSync(Buffer.alloc(256 * 1024, 'A'));
  const bombServer = http.createServer((req, res) => {
    res.writeHead(200, { 'content-encoding': 'gzip', 'content-type': 'text/plain' });
    res.end(bombPayload);
  });
  const bombPort = await startServer(bombServer);

  // Local HTTP forward proxy to exercise proxyFetch's decompressBody path
  const forwardProxy = http.createServer((clientReq, clientRes) => {
    const targetUrl = new URL(clientReq.url);
    const upReq = http.request(
      {
        hostname: targetUrl.hostname,
        port: targetUrl.port,
        path: targetUrl.pathname + targetUrl.search,
        method: clientReq.method,
        headers: clientReq.headers,
      },
      (upRes) => {
        clientRes.writeHead(upRes.statusCode, upRes.headers);
        upRes.pipe(clientRes);
      },
    );
    upReq.end();
  });
  const proxyPort = await startServer(forwardProxy);

  // 3. Cross-origin redirect strips Authorization header
  let receivedAuthOnSecondOrigin = 'NOT_CALLED';
  const secondOrigin = http.createServer((req, res) => {
    receivedAuthOnSecondOrigin = req.headers.authorization || '';
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
  });
  const secondPort = await startServer(secondOrigin);

  const firstOrigin = http.createServer((req, res) => {
    res.writeHead(302, { location: `http://127.0.0.1:${secondPort}/landed` });
    res.end();
  });
  const firstPort = await startServer(firstOrigin);

  try {
    await assert.rejects(
      () =>
        fetchSubscriptionText(`http://127.0.0.1:${bombPort}/bomb`, {
          proxyUrl: `http://127.0.0.1:${proxyPort}`,
          allowPrivateProxy: true,
          allowPrivateTarget: true,
          maxBytes: 16 * 1024,
        }),
      /exceeds/i,
    );

    const redirRes = await fetchSubscriptionText(`http://127.0.0.1:${firstPort}/start`, {
      allowPrivateTarget: true,
      headers: { Authorization: 'Bearer top-secret-token' },
    });
    assert.equal(redirRes.status, 200);
    assert.equal(receivedAuthOnSecondOrigin, '');
  } finally {
    await closeServer(bombServer);
    await closeServer(forwardProxy);
    await closeServer(firstOrigin);
    await closeServer(secondOrigin);
  }
});
