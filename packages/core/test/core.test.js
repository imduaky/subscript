import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORTED_NODE_TYPES,
  toInternalNode,
  validateAndNormalizeNode,
  deepMerge,
  detectCycles,
  parseImportText,
  parseSingBoxNodes,
  parseMihomoNodes,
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
  getPlatformChannels,
  getPlatformVersions,
  getPlatformDefaultVersion,
  classifyPlatformVersionChannel,
  isSupportedPlatformVersion,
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

  const sbLegacyOut = createSingBoxProducer({ version: '1.12.25' }).produce([node]);
  assert.equal(sbLegacyOut[0].tls.ech.pq_signature_schemes_enabled, true);

  const sbOut = createSingBoxProducer({ version: '1.14.11' }).produce([node]);
  assert.deepEqual(sbOut[0].tls.alpn, ['h2', 'http/1.1']);
  assert.equal(sbOut[0].tls.min_version, '1.2');
  assert.equal(sbOut[0].tls.max_version, '1.3');
  assert.equal(sbOut[0].tls.utls.fingerprint, 'chrome');
  assert.equal(sbOut[0].tls.reality.short_id, 'ab12cd');
  // Removed in Sing-box 1.13.0 — must be stripped on >= 1.13.0
  assert.equal(sbOut[0].tls.ech.pq_signature_schemes_enabled, undefined);
  assert.deepEqual(sbOut[0].tls.ech.config, ['ech-cfg-1']);

  const mhOut = createMihomoProducer({ version: '1.19.36' }).produce([node]);
  assert.equal(mhOut[0].servername, 'www.microsoft.com');
  assert.equal(mhOut[0].sni, undefined);
  assert.equal(mhOut[0]['client-fingerprint'], 'chrome');
  assert.equal(mhOut[0]['reality-opts']['public-key'], 'pub-reality-key');
  assert.equal(mhOut[0]['ech-opts'].enable, true);
  assert.equal(mhOut[0]['ech-opts'].config, 'ech-cfg-1');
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

  const internal = toInternalNode(node);
  assert.deepEqual(internal.labels, { region: 'HKG' });
  assert.equal(internal.nodeMeta.id, 'n-route');
  assert.equal(internal.nodeMeta.isPrivate, false);
  assert.deepEqual(internal.nodeMeta.overrides, node.overrides);
  assert.deepEqual(internal.nodeMeta.anonymousOverrides, {});
  assert.equal(internal.overrides, undefined);
  assert.equal(internal.anonymousOverrides, undefined);
  assert.equal(internal.nodeMeta.label, undefined);
  assert.equal(internal.ownerId, undefined);
  assert.equal(internal.canEdit, undefined);
  assert.equal(internal.sortOrder, undefined);

  const sbOut = createSingBoxProducer({ version: '1.14.1' }).produce([internal], {
    enableOverride: true,
    overridesById,
    overridePipelinesById,
  });
  assert.equal(sbOut[0].routed, 'sb:sing-box');

  const mhOut = createMihomoProducer({ version: '1.19.12' }).produce([internal], {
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
      labels: { region: 'HKG' },
      nodeMeta: {
        id: 'old-id',
        isPrivate: false,
        notes: 'imported note',
        overrides: { 'sing-box': 'ov-1' },
        anonymousOverrides: { 'sing-box': { format: 'json', content: { routing_mark: 88 } } },
      },
    },
    {
      name: 'Internal-SG',
      type: 'trojan',
      config: { server: '2.2.2.2', server_port: 443, password: 'pw2' },
      labels: { region: 'SGP' },
      nodeMeta: { overrides: {}, anonymousOverrides: {} },
    },
  ];

  // Auto-detects internal batch JSON
  const autoRes = parseImportText(JSON.stringify(internalBatch));
  assert.equal(autoRes.nodes.length, 2);
  assert.equal(autoRes.nodes[0].name, 'Internal-HK');
  assert.equal(autoRes.nodes[0].labels.region, 'HKG');
  assert.equal(autoRes.nodes[0].notes, 'imported note');
  assert.equal(autoRes.nodes[0].overrides['sing-box'], 'ov-1');
  assert.equal(autoRes.nodes[0].anonymousOverrides['sing-box'].content.routing_mark, 88);
  assert.equal(autoRes.nodes[1].labels.region, 'SGP');

  // Explicit format: 'internal' works on single object too
  const singleRes = parseImportText(JSON.stringify(internalBatch[0]), { format: 'internal' });
  assert.equal(singleRes.nodes.length, 1);
  assert.equal(singleRes.nodes[0].name, 'Internal-HK');
});

test('Legacy internal node shape ({ nodeMeta: { label }, overrides, anonymousOverrides }) remains backward-compatible on import and toInternalNode', () => {
  const legacyObj = {
    name: 'Legacy-HK',
    type: 'shadowsocks',
    config: { server: '1.1.1.1', server_port: 8388, method: 'aes-128-gcm', password: 'pw1' },
    overrides: { 'sing-box': 'ov-legacy' },
    anonymousOverrides: { 'sing-box': { format: 'json', content: { routing_mark: 77 } } },
    nodeMeta: { id: 'legacy-id', label: { region: 'HKG' }, notes: 'legacy note' },
  };

  const imported = parseImportText(JSON.stringify(legacyObj));
  assert.equal(imported.nodes.length, 1);
  assert.deepEqual(imported.nodes[0].labels, { region: 'HKG' });
  assert.equal(imported.nodes[0].notes, 'legacy note');
  assert.equal(imported.nodes[0].overrides['sing-box'], 'ov-legacy');
  assert.equal(imported.nodes[0].anonymousOverrides['sing-box'].content.routing_mark, 77);

  const normalized = toInternalNode(legacyObj);
  assert.deepEqual(normalized.labels, { region: 'HKG' });
  assert.equal(normalized.nodeMeta.label, undefined);
  assert.equal(normalized.overrides, undefined);
  assert.equal(normalized.anonymousOverrides, undefined);
  assert.equal(normalized.nodeMeta.overrides['sing-box'], 'ov-legacy');
  assert.equal(normalized.nodeMeta.anonymousOverrides['sing-box'].content.routing_mark, 77);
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

test('createMihomoProducer().parse() and createSingBoxProducer().parse() return internal nodes with top-level labels and overrides inside nodeMeta', () => {
  const mh = createMihomoProducer();
  const mhNodes = mh.parse([
    { name: '香港节点', type: 'ss', server: '1.2.3.4', port: 443, cipher: 'aes-128-gcm', password: 'pw', 'custom-mh': 1 },
  ]);
  assert.equal(mhNodes.length, 1);
  assert.equal(mhNodes[0].name, '香港节点');
  assert.equal(mhNodes[0].type, 'shadowsocks');
  assert.deepEqual(mhNodes[0].labels, {});
  assert.equal(mhNodes[0].nodeMeta.label, undefined);
  assert.equal(mhNodes[0].overrides, undefined);
  assert.equal(mhNodes[0].anonymousOverrides, undefined);
  assert.deepEqual(mhNodes[0].nodeMeta.overrides, {});
  assert.deepEqual(mhNodes[0].nodeMeta.anonymousOverrides.mihomo.content, { 'custom-mh': 1 });
  mhNodes[0].labels.Location = 'HKG';
  assert.equal(mhNodes[0].labels.Location, 'HKG');

  const sb = createSingBoxProducer();
  const sbNodes = sb.parse([
    { type: 'trojan', tag: '香港 Trojan', server: '5.6.7.8', server_port: 443, password: 'pw', routing_mark: 99 },
  ]);
  assert.equal(sbNodes.length, 1);
  assert.equal(sbNodes[0].name, '香港 Trojan');
  assert.equal(sbNodes[0].type, 'trojan');
  assert.deepEqual(sbNodes[0].labels, {});
  assert.equal(sbNodes[0].nodeMeta.label, undefined);
  assert.equal(sbNodes[0].overrides, undefined);
  assert.equal(sbNodes[0].anonymousOverrides, undefined);
  assert.deepEqual(sbNodes[0].nodeMeta.overrides, {});
  assert.deepEqual(sbNodes[0].nodeMeta.anonymousOverrides['sing-box'].content, { routing_mark: 99 });
});

test('Release channels (stable/testing) and 2-year cutoff policy for Sing-box and Mihomo', () => {
  // Sing-box supports stable (>= 1.11.0) and testing (ONLY latest 1.15.x)
  assert.deepEqual(getPlatformChannels('sing-box'), ['stable', 'testing']);
  assert.equal(getPlatformDefaultVersion('sing-box', 'stable'), '1.14.11');
  assert.equal(getPlatformDefaultVersion('sing-box', 'testing'), '1.15.0-beta.6');
  assert.equal(classifyPlatformVersionChannel('sing-box', '1.14.11'), 'stable');
  assert.equal(classifyPlatformVersionChannel('sing-box', '1.11.0'), 'stable');
  assert.equal(classifyPlatformVersionChannel('sing-box', '1.15.0-beta.6'), 'testing');
  assert.equal(classifyPlatformVersionChannel('sing-box', '1.15.0-alpha.1'), 'testing');
  // Rejected: older pre-release lines & versions older than 2 years (< 1.11.0)
  assert.equal(classifyPlatformVersionChannel('sing-box', '1.14.0-alpha.1'), null);
  assert.equal(classifyPlatformVersionChannel('sing-box', '1.10.7'), null);
  assert.equal(isSupportedPlatformVersion('sing-box', '1.9.7'), false);
  assert.equal(compareVersions('1.15.0-beta.6', '1.15.0-beta.5'), 1);
  assert.equal(compareVersions('1.15.0-beta.1', '1.14.11'), 1);

  // Sing-box producer channel option picks testing default when version omitted
  const sbTestProd = createSingBoxProducer({ channel: 'testing' });
  assert.equal(sbTestProd.channel, 'testing');
  assert.equal(sbTestProd.version, '1.15.0-beta.6');

  // Mihomo supports stable ONLY (>= 1.19.0); drops < 1.19.0 and pre-releases
  assert.deepEqual(getPlatformChannels('mihomo'), ['stable']);
  assert.equal(getPlatformDefaultVersion('mihomo', 'stable'), '1.19.36');
  assert.equal(classifyPlatformVersionChannel('mihomo', '1.19.36'), 'stable');
  assert.equal(classifyPlatformVersionChannel('mihomo', '1.19.0'), 'stable');
  assert.equal(classifyPlatformVersionChannel('mihomo', '1.18.10'), null);
  assert.equal(classifyPlatformVersionChannel('mihomo', '1.20.0-alpha.1'), null);
  assert.ok(getPlatformVersions('mihomo', 'stable').every((v) => v.startsWith('1.19.')));
});

test('Sing-box supported version gating (1.11 -> 1.14.11 / 1.15-beta): WireGuard, Tailscale, Block, Direct, AnyTLS, Naive, Snell', () => {
  const wg = validateAndNormalizeNode({
    name: 'WG-Test',
    type: 'wireguard',
    config: {
      address: ['10.0.0.2/32'],
      private_key: 'priv',
      system: true,
      name: 'wg0',
      listen_port: 51820,
      peers: [{ address: '1.2.3.4', port: 51820, public_key: 'pub', reserved: 'AAAA', persistent_keepalive_interval: 25 }],
    },
  }).node;
  const ts = validateAndNormalizeNode({
    name: 'TS-Test',
    type: 'tailscale',
    config: { auth_key: 'tskey-1', hostname: 'node1', accept_routes: false },
  }).node;
  const blk = validateAndNormalizeNode({ name: 'BLK', type: 'block', config: {} }).node;
  const dir = validateAndNormalizeNode({
    name: 'DIR',
    type: 'direct',
    config: { override_address: '1.1.1.1', override_port: 53 },
  }).node;
  const anytls = validateAndNormalizeNode({
    name: 'ANY',
    type: 'anytls',
    config: { server: '1.1.1.1', server_port: 443, password: 'pw' },
  }).node;
  const naive = validateAndNormalizeNode({
    name: 'NAIVE',
    type: 'naive',
    config: {
      server: '1.1.1.1',
      server_port: 443,
      username: 'u',
      password: 'p',
      udp_over_tcp: { enabled: true, version: 2 },
      tls: { enabled: true, server_name: 'naive.example.com', insecure: true, alpn: ['h2'] },
    },
  }).node;
  const snell = validateAndNormalizeNode({
    name: 'SNELL',
    type: 'snell',
    config: { server: '1.1.1.1', server_port: 443, psk: 'psk1', version: 4, obfs_mode: 'http', obfs_host: 'bing.com' },
  }).node;

  const all = [wg, ts, blk, dir, anytls, naive, snell];

  // Sing-box 1.11.15 (minimum supported line): WG in endpoints[], block & direct.override_address present, no tailscale/anytls/naive/snell
  const v111 = createSingBoxProducer({ version: '1.11.15' }).produceSplit(all);
  assert.equal(v111.endpoints.length, 1);
  const wg111 = v111.endpoints.find((e) => e.tag === 'WG-Test');
  assert.ok(wg111);
  assert.deepEqual(wg111.address, ['10.0.0.2/32']);
  assert.equal(wg111.system, true);
  assert.deepEqual(wg111.peers[0].reserved, [0, 0, 0]);
  assert.ok(v111.outbounds.some((o) => o.tag === 'BLK'));
  assert.equal(v111.outbounds.find((o) => o.tag === 'DIR').override_address, '1.1.1.1');
  assert.ok(!v111.outbounds.some((o) => ['ANY', 'NAIVE', 'SNELL'].includes(o.tag)));

  // Sing-box 1.14.11 (stable) & 1.15.0-beta.6 (testing): WG & TS in endpoints[], block omitted, direct.override_address stripped, anytls/naive/snell present
  for (const ver of ['1.14.11', '1.15.0-beta.6']) {
    const out = createSingBoxProducer({ version: ver }).produceSplit(all);
    assert.equal(out.endpoints.length, 2);
    assert.ok(!out.outbounds.some((o) => o.tag === 'BLK'));
    assert.equal(out.outbounds.find((o) => o.tag === 'DIR').override_address, undefined);
    assert.equal(out.outbounds.find((o) => o.tag === 'ANY').tls.enabled, true);

    const naiveOut = out.outbounds.find((o) => o.tag === 'NAIVE');
    assert.equal(naiveOut.tls.server_name, 'naive.example.com');
    assert.equal(naiveOut.tls.insecure, undefined); // Cronet-only TLS
    assert.equal(naiveOut.tls.alpn, undefined);
    assert.deepEqual(naiveOut.udp_over_tcp, { enabled: true, version: 2 });

    const snellOut = out.outbounds.find((o) => o.tag === 'SNELL');
    assert.equal(snellOut.obfs_mode, 'http');
    assert.equal(snellOut.obfs_host, 'bing.com');
    assert.equal(snellOut.obfs, undefined);
  }
});

test('Mihomo stable parity (v1.19.36): TLS sni/servername, httpupgrade, UoT version, SS plugin-opts, TUIC, Hy2, AnyTLS, Tailscale, Naive, Direct, Selector/URLTest', () => {
  // 1. Always-TLS Trojan without sni preserves skip-cert-verify/alpn & emits sni only (no tls: true)
  const trParsed = parseImportText(
    `proxies:\n  - name: TR-1\n    type: trojan\n    server: 1.1.1.1\n    port: 443\n    password: pw\n    skip-cert-verify: true\n    alpn: [h2]\n`,
    { format: 'mihomo' },
  );
  assert.equal(trParsed.nodes[0].config.tls.enabled, true);
  assert.equal(trParsed.nodes[0].config.tls.insecure, true);
  assert.deepEqual(trParsed.nodes[0].config.tls.alpn, ['h2']);
  const trMh = createMihomoProducer({ version: '1.19.36' }).produce(trParsed.nodes)[0];
  assert.equal(trMh.tls, undefined);
  assert.equal(trMh.servername, undefined);
  assert.equal(trMh['skip-cert-verify'], true);

  // 2. HTTPUpgrade cross-platform mapping (Sing-box top-level host <-> Mihomo ws-opts.v2ray-http-upgrade)
  const vlHu = validateAndNormalizeNode({
    name: 'VL-HU',
    type: 'vless',
    config: {
      server: '1.2.3.4',
      server_port: 443,
      uuid: '11111111-1111-1111-1111-111111111111',
      packet_encoding: '',
      tls: { enabled: true, server_name: 'sni.example.com' },
      transport: { type: 'httpupgrade', path: '/hu', host: 'cdn.example.com' },
    },
  }).node;
  const vlSb = createSingBoxProducer({ version: '1.14.11' }).produce([vlHu])[0];
  assert.equal(vlSb.transport.type, 'httpupgrade');
  assert.equal(vlSb.transport.host, 'cdn.example.com');
  assert.equal(vlSb.transport.headers, undefined);
  assert.equal(vlSb.packet_encoding, '');
  const vlMh = createMihomoProducer({ version: '1.19.36' }).produce([vlHu])[0];
  assert.equal(vlMh.network, 'ws');
  assert.equal(vlMh['ws-opts']['v2ray-http-upgrade'], true);
  assert.equal(vlMh['ws-opts'].headers.Host, 'cdn.example.com');
  assert.equal(vlMh.servername, 'sni.example.com');
  assert.equal(vlMh.sni, undefined);

  // 3. Shadowsocks plugin-opts + udp-over-tcp-version + SS-2022 3-key EIH
  const ssParsed = parseImportText(
    `proxies:\n  - name: SS-1\n    type: ss\n    server: 1.1.1.1\n    port: 443\n    cipher: 2022-blake3-aes-128-gcm\n    password: "k1:k2:u3"\n    udp-over-tcp: true\n    udp-over-tcp-version: 2\n    plugin: obfs\n    plugin-opts:\n      mode: tls\n      host: bing.com\n`,
    { format: 'mihomo' },
  );
  assert.equal(ssParsed.nodes[0].config.password, 'k1:k2');
  assert.equal(ssParsed.nodes[0].config.secondary_password, 'u3');
  assert.equal(ssParsed.nodes[0].config.udp_over_tcp.version, 2);
  const ssMh = createMihomoProducer({ version: '1.19.36' }).produce(ssParsed.nodes)[0];
  assert.equal(ssMh.password, 'k1:k2:u3');
  assert.equal(ssMh['udp-over-tcp'], true);
  assert.equal(ssMh['udp-over-tcp-version'], 2);
  assert.deepEqual(ssMh['plugin-opts'], { mode: 'tls', host: 'bing.com' });

  // 4. Hysteria2 port hopping + Gbps bandwidth parsing + TUIC udp_over_stream & v4 token
  const hy2Parsed = parseImportText(
    `proxies:\n  - name: HY2-Hop\n    type: hysteria2\n    server: 1.1.1.1\n    ports: 20000-30000\n    hop-interval: 30\n    password: pw\n    up: 1 Gbps\n    down: 500 Kbps\n`,
    { format: 'mihomo' },
  );
  assert.equal(hy2Parsed.nodes.length, 1);
  assert.equal(hy2Parsed.nodes[0].config.up_mbps, 1000);
  assert.equal(hy2Parsed.nodes[0].config.down_mbps, 1);
  const hy2Sb = createSingBoxProducer({ version: '1.14.11' }).produce(hy2Parsed.nodes)[0];
  assert.deepEqual(hy2Sb.server_ports, ['20000:30000']);
  assert.equal(hy2Sb.server_port, undefined);

  const tuicV4 = parseImportText(
    `proxies:\n  - name: TUIC-v4\n    type: tuic\n    server: 1.1.1.1\n    port: 443\n    token: tok123\n    disable-sni: true\n`,
    { format: 'mihomo' },
  );
  assert.equal(tuicV4.nodes.length, 1);
  const tuicMh = createMihomoProducer({ version: '1.19.36' }).produce(tuicV4.nodes)[0];
  assert.equal(tuicMh.token, 'tok123');
  assert.equal(tuicMh.uuid, undefined);
  assert.equal(tuicMh['disable-sni'], true);

  // 5. Tailscale (>= 1.19.25) & Naive (>= 1.19.36) & Direct & Selector block->REJECT & URLTest tolerance: 0
  const tsNode = validateAndNormalizeNode({
    name: 'TS-MH',
    type: 'tailscale',
    config: { auth_key: 'k', hostname: 'h', accept_routes: false },
  }).node;
  assert.equal(createMihomoProducer({ version: '1.19.20' }).produce([tsNode]).length, 0);
  const tsMh = createMihomoProducer({ version: '1.19.36' }).produce([tsNode])[0];
  assert.equal(tsMh.type, 'tailscale');
  assert.equal(tsMh['accept-routes'], false);

  const dirNode = validateAndNormalizeNode({ name: 'MyDirect', type: 'direct', config: {} }).node;
  const blkNode = validateAndNormalizeNode({ id: 'blk-1', name: 'MyBlock', type: 'block', config: {} }).node;
  const selNode = validateAndNormalizeNode({
    name: 'Pick',
    type: 'selector',
    config: { members: [{ kind: 'node', id: 'blk-1' }, { kind: 'node', id: 'd-1' }], default: 'MyDirect' },
  }).node;
  const dirWithId = { ...dirNode, id: 'd-1' };
  const utNode = validateAndNormalizeNode({
    name: 'Auto',
    type: 'urltest',
    config: { members: [{ kind: 'node', id: 'd-1' }], interval: '1m30s', tolerance: 0 },
  }).node;

  const mhSplit = createMihomoProducer({ version: '1.19.36' }).produceSplit([dirWithId, blkNode, selNode, utNode]);
  assert.equal(mhSplit.proxies.find((p) => p.name === 'MyDirect').type, 'direct');
  assert.deepEqual(mhSplit['proxy-groups'].find((g) => g.name === 'Pick').proxies, ['MyDirect', 'REJECT']);
  const autoGrp = mhSplit['proxy-groups'].find((g) => g.name === 'Auto');
  assert.equal(autoGrp.interval, 90);
  assert.equal(autoGrp.tolerance, 0);
});

test('Core regression: version-gated strategy members, TUIC v4, VLESS smux, Naive/Snell udp, TLS uTLS/PEM, HTTP Host, non-array parser', () => {
  // 1. TUIC v4 (token without uuid) returns null for Sing-box, and is filtered from Selector/URLTest
  const tuicV4 = {
    ...validateAndNormalizeNode({
      name: 'TUIC-v4',
      type: 'tuic',
      config: { server: '1.1.1.1', server_port: 443, token: 'tok-v4' },
    }).node,
    id: 'tuic-v4',
  };
  const anytlsNode = {
    ...validateAndNormalizeNode({
      name: 'AnyTLS-Node',
      type: 'anytls',
      config: { server: '1.1.1.1', server_port: 443, password: 'pw' },
    }).node,
    id: 'anytls-1',
  };
  const naiveNode = {
    ...validateAndNormalizeNode({
      name: 'Naive-Node',
      type: 'naive',
      config: { server: '1.1.1.1', server_port: 443, username: 'u', password: 'p', network: 'tcp' },
    }).node,
    id: 'naive-1',
  };
  const ssNode = {
    ...validateAndNormalizeNode({
      name: 'SS-OK',
      type: 'shadowsocks',
      config: { server: '1.1.1.1', server_port: 8388, method: 'aes-128-gcm', password: 'pw' },
    }).node,
    id: 'ss-1',
  };
  const sel = validateAndNormalizeNode({
    name: 'GroupSel',
    type: 'selector',
    config: {
      members: [
        { kind: 'node', id: 'tuic-v4' },
        { kind: 'node', id: 'anytls-1' },
        { kind: 'node', id: 'naive-1' },
        { kind: 'node', id: 'ss-1' },
      ],
      default: 'AnyTLS-Node',
    },
  }).node;
  const ut = validateAndNormalizeNode({
    name: 'GroupUT',
    type: 'urltest',
    config: {
      members: [
        { kind: 'node', id: 'tuic-v4' },
        { kind: 'node', id: 'anytls-1' },
        { kind: 'node', id: 'naive-1' },
        { kind: 'node', id: 'ss-1' },
      ],
    },
  }).node;

  // Sing-box 1.11.0 drops TUIC v4, AnyTLS (<1.12), and Naive (<1.13); default 'AnyTLS-Node' must also be cleared
  const sb111 = createSingBoxProducer({ version: '1.11.0' }).produce([tuicV4, anytlsNode, naiveNode, ssNode, sel, ut]);
  assert.equal(sb111.find((o) => o.tag === 'TUIC-v4'), undefined);
  const sel111 = sb111.find((o) => o.tag === 'GroupSel');
  assert.deepEqual(sel111.outbounds, ['SS-OK']);
  assert.equal(sel111.default, undefined);
  assert.deepEqual(sb111.find((o) => o.tag === 'GroupUT').outbounds, ['SS-OK']);

  // Mihomo 1.19.30 drops Naive (<1.19.36) from selector/urltest while keeping TUIC v4 & AnyTLS
  const mh11930 = createMihomoProducer({ version: '1.19.30' }).produceSplit([tuicV4, anytlsNode, naiveNode, ssNode, sel, ut]);
  assert.deepEqual(mh11930['proxy-groups'].find((g) => g.name === 'GroupSel').proxies, [
    'AnyTLS-Node',
    'TUIC-v4',
    'SS-OK',
  ]);
  assert.deepEqual(mh11930['proxy-groups'].find((g) => g.name === 'GroupUT').proxies, [
    'TUIC-v4',
    'AnyTLS-Node',
    'SS-OK',
  ]);

  // 2. Naive preserves udp: false across Mihomo round-trip
  const naiveMhOut = createMihomoProducer({ version: '1.19.36' }).produce([naiveNode])[0];
  assert.equal(naiveMhOut.udp, false);
  const naiveReparsed = parseMihomoNodes([naiveMhOut])[0];
  assert.equal(naiveReparsed.config.network, 'tcp');

  // 3. Snell with udp: false emits network: 'tcp' for Sing-box 1.14
  const snellParsed = parseMihomoNodes([
    { name: 'Snell4', type: 'snell', server: '1.1.1.1', port: 443, psk: 'secret', version: 4, udp: false },
  ])[0];
  const snellSb = createSingBoxProducer({ version: '1.14.11' }).produce([snellParsed])[0];
  assert.equal(snellSb.network, 'tcp');

  // 4. VLESS with flow suppresses smux in Mihomo
  const vlessFlow = validateAndNormalizeNode({
    name: 'VLESS-Vision',
    type: 'vless',
    config: {
      server: '1.1.1.1',
      server_port: 443,
      uuid: '11111111-1111-1111-1111-111111111111',
      flow: 'xtls-rprx-vision',
      multiplex: { enabled: true, protocol: 'h2mux' },
    },
  }).node;
  const vlessMh = createMihomoProducer({ version: '1.19.36' }).produce([vlessFlow])[0];
  assert.equal(vlessMh.smux, undefined);

  // 5. TLS utls.enabled === false overrides stale utls_fingerprint, and PEM arrays normalize to string
  const tlsNode = validateAndNormalizeNode({
    name: 'TLS-Test',
    type: 'trojan',
    config: {
      server: '1.1.1.1',
      server_port: 443,
      password: 'pw',
      tls: {
        enabled: true,
        server_name: 'example.com',
        utls_fingerprint: 'chrome',
        utls: { enabled: false, fingerprint: 'chrome' },
        client_certificate: ['-----BEGIN CERTIFICATE-----', 'LINE1', '-----END CERTIFICATE-----'],
      },
      transport: {
        type: 'http',
        path: '/api',
        headers: { Host: 'cdn.example.com', 'X-Custom': 'val' },
      },
    },
  }).node;
  const tlsSb = createSingBoxProducer({ version: '1.14.11' }).produce([tlsNode])[0];
  assert.equal(tlsSb.tls.utls, undefined);
  const tlsMh = createMihomoProducer({ version: '1.19.36' }).produce([tlsNode])[0];
  assert.equal(tlsMh['client-fingerprint'], undefined);
  assert.equal(tlsMh.certificate, '-----BEGIN CERTIFICATE-----\nLINE1\n-----END CERTIFICATE-----');

  // Plain HTTP transport (no TLS) emits Mihomo http-opts with all header values normalized to string[]
  const vmessHttp = validateAndNormalizeNode({
    name: 'VMess-HTTP',
    type: 'vmess',
    config: {
      server: '1.1.1.1',
      server_port: 80,
      uuid: '11111111-1111-1111-1111-111111111111',
      transport: {
        type: 'http',
        path: '/api',
        headers: { Host: 'cdn.example.com', 'X-Custom': 'val' },
      },
    },
  }).node;
  const vmessMh = createMihomoProducer({ version: '1.19.36' }).produce([vmessHttp])[0];
  assert.deepEqual(vmessMh['http-opts'].headers.Host, ['cdn.example.com']);
  assert.deepEqual(vmessMh['http-opts'].headers['X-Custom'], ['val']);

  // 6. Non-array outbounds/proxies in malformed JSON/YAML do not crash parsers
  assert.deepEqual(parseSingBoxNodes({ outbounds: 'not-an-array' }), []);
  assert.deepEqual(parseMihomoNodes({ proxies: { invalid: true } }), []);
  assert.deepEqual(parseImportText('{"outbounds":"bad"}', { format: 'sing-box' }).nodes, []);
  assert.deepEqual(parseImportText('proxies: invalid', { format: 'mihomo' }).nodes, []);
});
