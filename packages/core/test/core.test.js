import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORTED_NODE_TYPES,
  validateAndNormalizeNode,
  deepMerge,
  detectCycles,
  parseImportText,
  detectSubscriptionFormat,
  createSingBoxProducer,
  createMihomoProducer,
  matchesLabelSelector,
  matchesSearchQuery,
  filterByQuery,
  validateLabels,
  normalizeLabels,
  sortItemsByLabels,
  parseUserAgent,
  parseSingBoxUa,
  parseMihomoUa,
  parseSemver,
  compareVersions,
  matchesVersionRange,
  parseVersionRangeBounds,
  formatVersionRangeBounds,
} from '../src/index.js';

test('supports all 21 modular Phase 1 node, endpoint, and logical group types', () => {
  assert.equal(SUPPORTED_NODE_TYPES.length, 21);
  assert.ok(SUPPORTED_NODE_TYPES.includes('wireguard'));
  assert.ok(SUPPORTED_NODE_TYPES.includes('tailscale'));
  assert.ok(SUPPORTED_NODE_TYPES.includes('selector'));
  assert.ok(SUPPORTED_NODE_TYPES.includes('urltest'));
  assert.ok(!SUPPORTED_NODE_TYPES.includes('tun'));
});

test('WireGuard supports full interface config and multiple peers in Sing-box & Mihomo', () => {
  const { valid, node } = validateAndNormalizeNode({
    name: 'WG-Multi',
    type: 'wireguard',
    labels: { location: 'SGP', transport: 'WG' },
    config: {
      address: ['10.0.0.2/32', 'fd00::2/128'],
      private_key: 'priv-key-1',
      listen_port: 51820,
      mtu: 1408,
      peers: [
        { address: '1.1.1.1', port: 51820, public_key: 'pub-1', allowed_ips: ['0.0.0.0/0'], reserved: '1,2,3' },
        { address: '2.2.2.2', port: 51821, public_key: 'pub-2', allowed_ips: ['::/0'], persistent_keepalive_interval: 25 },
      ],
    },
  });
  assert.equal(valid, true);
  assert.equal(node.config.peers.length, 2);

  const sb = createSingBoxProducer({ version: '1.14.1' }).produceSplit([node]);
  assert.equal(sb.endpoints.length, 1);
  assert.equal(sb.endpoints[0].peers.length, 2);
  assert.deepEqual(sb.endpoints[0].peers[0].reserved, [1, 2, 3]);
  assert.equal(sb.endpoints[0].peers[1].persistent_keepalive_interval, 25);

  const mh = createMihomoProducer({ version: '1.19.0' }).produceSplit([node]);
  assert.equal(mh.proxies[0].peers.length, 2);
});

test('Parser preserves unmapped source fields inside anonymousOverrides and reapplies them', () => {
  const sbJson = JSON.stringify({
    outbounds: [
      {
        type: 'shadowsocks',
        tag: 'SS-Custom',
        server: '1.1.1.1',
        server_port: 8388,
        method: 'aes-128-gcm',
        password: 'pw',
        detour: 'upstream-relay',
        routing_mark: 255,
      },
    ],
  });
  const parsed = parseImportText(sbJson);
  assert.equal(parsed.nodes.length, 1);
  assert.deepEqual(parsed.nodes[0].anonymousOverrides['sing-box'].content, {
    detour: 'upstream-relay',
    routing_mark: 255,
  });

  // Override order: Anonymous applied first, then Named override overrides it
  const overridesById = {
    'ov-named': {
      target: 'sing-box',
      format: 'js',
      content: `export default function(node, { version }) { return { ...node, detour: 'named-override-' + version }; }`,
    },
  };
  parsed.nodes[0].overrides['sing-box'] = 'ov-named';

  const out = createSingBoxProducer({ version: '1.14.1' }).produce(parsed.nodes, {
    enableOverride: true,
    overridesById,
  });
  assert.equal(out[0].routing_mark, 255, 'Anonymous override field preserved');
  assert.equal(out[0].detour, 'named-override-1.14.1', 'Named JS override applied after anonymous override');
});

test('Automatic cycle detection triggers during production', () => {
  const nodes = [
    { id: 's1', name: 'Select-A', type: 'selector', config: { members: [{ kind: 'node', id: 's2' }] } },
    { id: 's2', name: 'Select-B', type: 'urltest', config: { members: [{ kind: 'node', id: 's1' }] } },
  ];
  assert.equal(detectCycles(nodes, []).hasCycle, true);
  assert.throws(
    () => createSingBoxProducer().produce(nodes),
    /Cycle detected/,
  );

  const withWarn = createSingBoxProducer().produceSplit(nodes, { allowCycleWarning: true });
  assert.equal(withWarn.cycles.length, 1);
});

test('K8s label selector matching and UA parsing work accurately', () => {
  const labels = { transport: 'HKG', location: 'SGP', tier: 'pro' };
  assert.equal(matchesLabelSelector(labels, 'location=SGP,transport=HKG'), true);
  assert.equal(matchesLabelSelector(labels, 'location!=US,tier'), true);
  assert.equal(matchesLabelSelector(labels, 'location=JP'), false);
  assert.equal(matchesLabelSelector(labels, '!tier'), false);

  const ua1 = parseUserAgent('SFA/1.12.3 (123; sing-box 1.12.3; language zh_CN)');
  assert.equal(ua1.target, 'sing-box');
  assert.equal(ua1.client, 'SFA');
  assert.equal(ua1.versionString, '1.12.3');
  assert.equal(ua1.platform, 'android');
  assert.equal(ua1.isZhCN, true);

  const sbFromUa = createSingBoxProducer({ ua: 'SFM (sing-box 1.14.0-alpha.26; language zh-Hans-CN)' });
  assert.equal(sbFromUa.version, '1.14.0-alpha.26');
  assert.equal(sbFromUa.ua.SFM, true);
  assert.equal(sbFromUa.ua.isZhCN, true);
  assert.equal(sbFromUa.ua.version.alphaVersion, 26);

  const mhFl = createMihomoProducer({ ua: 'FlClash/v0.8.80 clash-verge Platform/android' });
  assert.equal(mhFl.ua.isFlClash, true);
  assert.equal(mhFl.ua.isClashVergeRev, false);
  assert.equal(mhFl.ua.platform, 'android');
  assert.equal(mhFl.ua.appVersion.full, '0.8.80');

  const mhCv = parseMihomoUa('clash-verge/v2.4.0');
  assert.equal(mhCv.isClashVergeRev, true);
  assert.equal(mhCv.appVersion.full, '2.4.0');

  const mhCore = createMihomoProducer({ ua: 'mihomo/v1.19.12' });
  assert.equal(mhCore.ua.isMihomoCore, true);
  assert.equal(mhCore.version, '1.19.12');

  const sb114 = parseSingBoxUa('SFD (sing-box 1.14.1; language zh_TW)');
  assert.equal(sb114.SFD, true);
  assert.equal(sb114.platform, 'daemon');
  assert.equal(sb114.isZhTW, true);
  assert.equal(parseSemver('1.14.0-alpha.26').alphaVersion, 26);

  assert.equal(compareVersions('1.14.0', '1.12.9'), 1);
  assert.equal(compareVersions('1.12.0', '1.12.0'), 0);
});

test('deepMerge prevents prototype pollution', () => {
  const merged = deepMerge(
    { a: 1, nested: { x: 1, y: 2 } },
    JSON.parse('{"nested":{"y":9,"z":3},"__proto__":{"polluted":true}}'),
  );
  assert.deepEqual(merged.nested, { x: 1, y: 9, z: 3 });
  assert.equal(({}).polluted, undefined);
});

test('Full TLS / uTLS / Reality / ECH fields round-trip in Sing-box and Mihomo and parser supports explicit format', () => {
  const rawVless = {
    type: 'vless',
    tag: 'VL-Reality',
    server: '1.2.3.4',
    server_port: 443,
    uuid: '11111111-1111-1111-1111-111111111111',
    flow: 'xtls-rprx-vision',
    tls: {
      enabled: true,
      disable_sni: false,
      server_name: 'www.microsoft.com',
      insecure: false,
      alpn: ['h2', 'http/1.1'],
      min_version: '1.2',
      max_version: '1.3',
      utls: { enabled: true, fingerprint: 'chrome' },
      reality: { enabled: true, public_key: 'pub-reality-key', short_id: 'ab12cd' },
      ech: { enabled: true, pq_signature_schemes_enabled: true, config: ['ech-cfg-1'] },
    },
  };
  const parsed = parseImportText(JSON.stringify(rawVless), { format: 'sing-box' });
  assert.equal(parsed.nodes.length, 1);
  const node = parsed.nodes[0];
  assert.equal(node.config.tls.min_version, '1.2');
  assert.equal(node.config.tls.reality.public_key, 'pub-reality-key');
  assert.equal(node.config.tls.ech.enabled, true);

  const sbOut = createSingBoxProducer({ version: '1.14.1' }).produce([node]);
  assert.deepEqual(sbOut[0].tls.alpn, ['h2', 'http/1.1']);
  assert.equal(sbOut[0].tls.min_version, '1.2');
  assert.equal(sbOut[0].tls.max_version, '1.3');
  assert.equal(sbOut[0].tls.utls.fingerprint, 'chrome');
  assert.equal(sbOut[0].tls.reality.short_id, 'ab12cd');
  assert.equal(sbOut[0].tls.ech.pq_signature_schemes_enabled, true);

  const mhOut = createMihomoProducer({ version: '1.19.0' }).produce([node]);
  assert.equal(mhOut[0]['client-fingerprint'], 'chrome');
  assert.equal(mhOut[0]['reality-opts']['public-key'], 'pub-reality-key');
});

test('Unified search & label expression engine supports wildcards, negation, and parenthesized boolean expressions', () => {
  const items = [
    { name: 'HK-SG-HK', type: 'shadowsocks', labels: { location: 'HKG-SGP-HKG', tier: 'pro' } },
    { name: 'SG-Direct', type: 'vless', labels: { location: 'SGP', tier: 'std' } },
    { name: 'Unlabeled-Node', type: 'trojan', labels: {} },
  ];

  // Existence & absence wildcards
  assert.deepEqual(
    filterByQuery(items, 'location=*').map((x) => x.name),
    ['HK-SG-HK', 'SG-Direct'],
  );
  assert.deepEqual(
    filterByQuery(items, 'location!=*').map((x) => x.name),
    ['Unlabeled-Node'],
  );

  // Parenthesized compound expression: starts with HKG, ends with HKG, contains SGP
  assert.deepEqual(
    filterByQuery(items, '(location^=HKG && location$=HKG && location~=SGP)').map((x) => x.name),
    ['HK-SG-HK'],
  );

  // Combined plain keyword + OR expression
  assert.deepEqual(
    filterByQuery(items, 'vless (location=SGP || location=JP)').map((x) => x.name),
    ['SG-Direct'],
  );

  // Plain text search without '='
  assert.equal(matchesSearchQuery(items[2], 'trojan'), true);
  assert.equal(matchesSearchQuery(items[2], 'vmess'), false);
});

test('Canonical min - max version range formatting and matching with * wildcard', () => {
  assert.equal(formatVersionRangeBounds('1.11.0', '*'), '1.11.0 - *');
  assert.equal(formatVersionRangeBounds('*', '*'), '');
  assert.deepEqual(parseVersionRangeBounds('1.11.0 - *'), { min: '1.11.0', max: '*' });
  assert.deepEqual(parseVersionRangeBounds('>=1.11.0'), { min: '1.11.0', max: '*' });

  assert.equal(matchesVersionRange('1.14.1', '1.11.0 - *'), true);
  assert.equal(matchesVersionRange('1.10.5', '1.11.0 - *'), false);
  assert.equal(matchesVersionRange('1.12.0', '1.11.0 - 1.13.0'), true);
  assert.equal(matchesVersionRange('1.14.0', '1.11.0 - 1.13.0'), false);
  assert.equal(matchesVersionRange('1.11.4', '* - 1.12.0'), true);
});

test('Strict K8s label validation, sorted-key storage, and canonical list sorting', () => {
  // Reject whitespace and invalid characters
  assert.equal(validateLabels({ 'bad key': 'val' }).valid, false);
  assert.equal(validateLabels({ loc: 'bad value' }).valid, false);
  assert.equal(validateLabels({ '-bad': 'ok' }).valid, false);
  assert.equal(validateLabels({ 'app.kubernetes.io/region': 'HKG_01' }).valid, true);

  // Keys stored sorted lexicographically
  const normalized = normalizeLabels({ z: '1', a: '2', m: '3' });
  assert.deepEqual(Object.keys(normalized), ['a', 'm', 'z']);

  // Canonical list sorting: labeled before unlabeled, then sorted (key, value) lexicographical order
  const rows = [
    { name: 'unlabeled', labels: {} },
    { name: 'lod-hkg', labels: { Lod: 'HKG' } },
    { name: 'loc-sgp', labels: { Loc: 'SGP' } },
    { name: 'loc-hkg', labels: { Loc: 'HKG' } },
    { name: 'b-tag', labels: { B: '1' } },
    { name: 'a-tag', labels: { A: '9' } },
  ];
  assert.deepEqual(
    sortItemsByLabels(rows).map((r) => r.name),
    ['a-tag', 'b-tag', 'loc-hkg', 'loc-sgp', 'lod-hkg', 'unlabeled'],
  );
});

test('Multiple anonymous overrides and Override Pipelines expand and apply in order', () => {
  const node = {
    id: 'n1',
    name: 'Multi-Ov',
    type: 'shadowsocks',
    config: { server: '1.1.1.1', server_port: 8388, method: 'aes-128-gcm', password: 'pw' },
    anonymousOverrides: {
      'sing-box': [
        { format: 'json', content: { a: 1, b: 1 } },
        { format: 'json', content: { b: 2, c: 2 } },
      ],
    },
    overrides: {
      'sing-box': { overrideIds: ['ov1'], pipelineIds: ['pipe-ov'] },
    },
  };
  const overridesById = {
    ov1: { target: 'sing-box', format: 'json', content: { c: 3, d: 3 } },
    ov2: { target: 'sing-box', format: 'json', content: { d: 4, e: 4 } },
  };
  const overridePipelinesById = {
    'pipe-ov': { id: 'pipe-ov', kind: 'override', steps: [{ scriptId: 'ov2', enabled: true }] },
  };
  const out = createSingBoxProducer({ version: '1.14.1' }).produce([node], {
    enableOverride: true,
    overridesById,
    overridePipelinesById,
  });
  assert.equal(out[0].a, 1);
  assert.equal(out[0].b, 2);
  assert.equal(out[0].c, 3);
  assert.equal(out[0].d, 4);
  assert.equal(out[0].e, 4);
});

test('Override Pipelines automatically route platform-specific overrides and toInternalNode keeps object minimal', () => {
  const node = {
    id: 'n-route',
    ownerId: 'u1',
    canEdit: true,
    createdAt: 123,
    updatedAt: 456,
    sortOrder: 2,
    name: 'Route-Node',
    type: 'shadowsocks',
    labels: { region: 'HKG' },
    config: { server: '1.1.1.1', server_port: 8388, method: 'aes-128-gcm', password: 'pw' },
    overrides: {
      'sing-box': { overrideIds: [], pipelineIds: ['mixed-pipe'] },
      mihomo: { overrideIds: [], pipelineIds: ['mixed-pipe'] },
    },
  };
  const overridesById = {
    'ov-sb': {
      target: 'sing-box',
      format: 'js',
      content: `export default function(node, { targetPlatform }) {
        return { ...node, routed: 'sb:' + targetPlatform };
      }`,
    },
    'ov-mh': {
      target: 'mihomo',
      format: 'js',
      content: `export default function(node, { targetPlatform }) {
        return { ...node, routed: 'mh:' + targetPlatform };
      }`,
    },
  };
  const overridePipelinesById = {
    'mixed-pipe': {
      id: 'mixed-pipe',
      kind: 'override',
      steps: [
        { scriptId: 'ov-sb', enabled: true },
        { scriptId: 'ov-mh', enabled: true },
      ],
    },
  };

  const sbOut = createSingBoxProducer({ version: '1.14.1' }).produce([node], {
    enableOverride: true,
    overridesById,
    overridePipelinesById,
  });
  assert.equal(sbOut[0].routed, 'sb:sing-box');

  const mhOut = createMihomoProducer({ version: '1.19.12' }).produce([node], {
    enableOverride: true,
    overridesById,
    overridePipelinesById,
  });
  assert.equal(mhOut[0].routed, 'mh:mihomo');
});

test('Parser directly imports SubScript internal objects (single & batch) preserving labels and overrides', () => {
  const internalBatch = [
    {
      name: 'Internal-HK',
      type: 'shadowsocks',
      config: { server: '1.1.1.1', server_port: 8388, method: 'aes-128-gcm', password: 'pw1' },
      anonymousOverrides: { 'sing-box': { format: 'json', content: { routing_mark: 88 } } },
      nodeMeta: { id: 'old-id', label: { region: 'HKG' }, notes: 'imported note' },
    },
    {
      name: 'Internal-SG',
      type: 'trojan',
      config: { server: '2.2.2.2', server_port: 443, password: 'pw2' },
      nodeMeta: { label: { region: 'SGP' } },
    },
  ];

  // Auto-detects internal batch JSON
  const autoRes = parseImportText(JSON.stringify(internalBatch));
  assert.equal(autoRes.nodes.length, 2);
  assert.equal(autoRes.nodes[0].name, 'Internal-HK');
  assert.equal(autoRes.nodes[0].labels.region, 'HKG');
  assert.equal(autoRes.nodes[0].notes, 'imported note');
  assert.equal(autoRes.nodes[0].anonymousOverrides['sing-box'].content.routing_mark, 88);
  assert.equal(autoRes.nodes[1].labels.region, 'SGP');

  // Explicit format: 'internal' works on single object too
  const singleRes = parseImportText(JSON.stringify(internalBatch[0]), { format: 'internal' });
  assert.equal(singleRes.nodes.length, 1);
  assert.equal(singleRes.nodes[0].name, 'Internal-HK');
});

test('detectSubscriptionFormat identifies mihomo, sing-box, uri (plain & multiline base64), internal, and unknown', () => {
  const mihomoYaml = `
proxies:
  - name: "香港 01"
    type: ss
    server: hk.example.com
    port: 8388
    cipher: aes-128-gcm
    password: secret
`;
  assert.equal(detectSubscriptionFormat(mihomoYaml), 'mihomo');

  const singboxJson = JSON.stringify({
    outbounds: [
      {
        type: 'shadowsocks',
        tag: 'HK-01',
        server: 'hk.example.com',
        server_port: 8388,
        method: 'aes-128-gcm',
        password: 'secret',
      },
    ],
  });
  assert.equal(detectSubscriptionFormat(singboxJson), 'sing-box');

  const uriText = 'ss://YWVzLTEyOC1nY206c2VjcmV0@hk.example.com:8388#HK-URI';
  assert.equal(detectSubscriptionFormat(uriText), 'uri');

  const multilineB64 = Buffer.from(`${uriText}\n${uriText}`, 'utf8')
    .toString('base64')
    .replace(/(.{20})/g, '$1\n');
  assert.equal(detectSubscriptionFormat(multilineB64), 'uri');
  assert.equal(parseImportText(multilineB64).nodes.length, 2);

  const internalJson = JSON.stringify([
    { name: 'NodeA', type: 'shadowsocks', config: { server: '1.1.1.1', server_port: 443, method: 'aes-128-gcm', password: 'p' } },
  ]);
  assert.equal(detectSubscriptionFormat(internalJson), 'internal');

  assert.equal(detectSubscriptionFormat('this is completely unrecognized plain text 12345'), '');
});

test('createMihomoProducer().parse() and createSingBoxProducer().parse() return internal nodes with nodeMeta', () => {
  const mh = createMihomoProducer();
  const mhNodes = mh.parse([
    { name: '香港节点', type: 'ss', server: '1.2.3.4', port: 443, cipher: 'aes-128-gcm', password: 'pw' },
  ]);
  assert.equal(mhNodes.length, 1);
  assert.equal(mhNodes[0].name, '香港节点');
  assert.equal(mhNodes[0].type, 'shadowsocks');
  assert.deepEqual(mhNodes[0].nodeMeta.label, {});
  mhNodes[0].nodeMeta.label.Location = 'HKG';
  assert.equal(mhNodes[0].nodeMeta.label.Location, 'HKG');

  const sb = createSingBoxProducer();
  const sbNodes = sb.parse([
    { type: 'trojan', tag: '香港 Trojan', server: '5.6.7.8', server_port: 443, password: 'pw' },
  ]);
  assert.equal(sbNodes.length, 1);
  assert.equal(sbNodes[0].name, '香港 Trojan');
  assert.equal(sbNodes[0].type, 'trojan');
  assert.deepEqual(sbNodes[0].nodeMeta.label, {});
});
