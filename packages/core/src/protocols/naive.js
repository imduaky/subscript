import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';
import { buildSingBoxUot, parseSingBoxUot, applyMihomoUot, parseMihomoUot, MIHOMO_UOT_KEYS } from '../common/uot.js';
import { compareVersions } from '../common/ua.js';

const spec = {
  type: 'naive',
  label: 'Naive',
  category: 'proxy',
  supportsMux: false,
  supportsUot: true,
  supportsTls: true,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'username', type: 'string', grid: 6 },
    { key: 'password', type: 'password', grid: 6 },
    { key: 'insecure_concurrency', type: 'number', grid: 4 },
    { key: 'quic', type: 'boolean', defaultValue: false, grid: 4 },
    { key: 'quic_congestion_control', type: 'select', defaultValue: '', options: ['', 'bbr', 'bbr2', 'cubic', 'reno'], grid: 4 },
  ],
};

function parseSingBox(obj) {
  const consumed = [
    'type',
    'tag',
    'server',
    'server_port',
    'username',
    'password',
    'insecure_concurrency',
    'udp_over_tcp',
    'quic',
    'quic_congestion_control',
    'extra_headers',
    'tls',
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    username: obj.username || '',
    password: obj.password || '',
  };
  if (obj.insecure_concurrency !== undefined && Number(obj.insecure_concurrency) > 0) {
    config.insecure_concurrency = Number(obj.insecure_concurrency);
  }
  const uot = parseSingBoxUot(obj.udp_over_tcp);
  if (uot) config.udp_over_tcp = uot;
  if (obj.quic) config.quic = true;
  if (obj.quic_congestion_control) config.quic_congestion_control = obj.quic_congestion_control;
  if (obj.extra_headers && typeof obj.extra_headers === 'object' && Object.keys(obj.extra_headers).length > 0) {
    config.extra_headers = structuredClone(obj.extra_headers);
  }
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `Naive-${config.server}`,
    type: 'naive',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = [
    'name',
    'type',
    'server',
    'port',
    'username',
    'password',
    'protocol',
    'udp',
    ...MIHOMO_UOT_KEYS,
    ...MIHOMO_TLS_KEYS,
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    username: obj.username || '',
    password: obj.password || '',
  };
  if (String(obj.protocol || '').toLowerCase() === 'quic') {
    config.quic = true;
  }
  if (obj.udp === false) config.network = 'tcp';
  const uot = parseMihomoUot(obj);
  if (uot) config.udp_over_tcp = uot;
  const tls = parseMihomoTls(obj, { implicitTls: true });
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `Naive-${config.server}`,
    type: 'naive',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  // Sing-box added `naive` outbound in 1.13.0
  if (ctx?.version && compareVersions(ctx.version, '1.13.0') < 0) return null;
  const c = node.config || {};
  const out = { type: 'naive', tag: node.name, server: c.server, server_port: Number(c.server_port) };
  if (c.username) out.username = c.username;
  if (c.password) out.password = c.password;
  if (Number(c.insecure_concurrency) > 0) out.insecure_concurrency = Number(c.insecure_concurrency);
  const uot = buildSingBoxUot(c.udp_over_tcp);
  if (uot !== undefined) out.udp_over_tcp = uot;
  if (c.quic) out.quic = true;
  if (c.quic_congestion_control) out.quic_congestion_control = c.quic_congestion_control;
  if (c.extra_headers && typeof c.extra_headers === 'object' && Object.keys(c.extra_headers).length > 0) {
    out.extra_headers = structuredClone(c.extra_headers);
  }
  out.tls = buildSingBoxTls(c.tls, { version: ctx?.version, forceEnabled: true, naiveOnly: true });
  return out;
}

function toMihomo(node, ctx) {
  // Mihomo added `naive` outbound in v1.19.36
  if (ctx?.version && compareVersions(ctx.version, '1.19.36') < 0) return null;
  const c = node.config || {};
  const out = {
    name: node.name,
    type: 'naive',
    server: c.server,
    port: Number(c.server_port),
    udp: c.network !== 'tcp',
  };
  if (c.username) out.username = c.username;
  if (c.password) out.password = c.password;
  if (c.quic) out.protocol = 'quic';
  applyMihomoUot(out, c.udp_over_tcp);
  applyMihomoTls(out, c.tls, {
    sniField: 'sni',
    emitTlsFlag: false,
    supportsReality: false,
    supportsClientFingerprint: false,
  });
  return out;
}

export default { type: 'naive', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
