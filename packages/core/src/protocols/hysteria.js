import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';
import { parseBandwidthMbps } from '../common/units.js';

const spec = {
  type: 'hysteria',
  label: 'Hysteria',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'up_mbps', type: 'number', defaultValue: 50, grid: 3 },
    { key: 'down_mbps', type: 'number', defaultValue: 100, grid: 3 },
    { key: 'auth_str', type: 'password', grid: 3 },
    { key: 'obfs', type: 'string', grid: 3 },
    { key: 'network', type: 'select', defaultValue: '', options: ['', 'tcp', 'udp'], grid: 4 },
  ],
};

function parseSingBox(obj) {
  const consumed = [
    'type',
    'tag',
    'server',
    'server_port',
    'up',
    'up_mbps',
    'down',
    'down_mbps',
    'auth_str',
    'obfs',
    'network',
    'tls',
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    up_mbps: obj.up_mbps ? Number(obj.up_mbps) : parseBandwidthMbps(obj.up),
    down_mbps: obj.down_mbps ? Number(obj.down_mbps) : parseBandwidthMbps(obj.down),
    auth_str: obj.auth_str || '',
    obfs: obj.obfs || '',
  };
  if (obj.network) config.network = obj.network;
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `Hysteria-${config.server}`,
    type: 'hysteria',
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
    'up',
    'down',
    'auth-str',
    'auth_str',
    'obfs',
    ...MIHOMO_TLS_KEYS,
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    up_mbps: parseBandwidthMbps(obj.up),
    down_mbps: parseBandwidthMbps(obj.down),
    auth_str: obj['auth-str'] || obj.auth_str || '',
    obfs: obj.obfs || '',
  };
  const tls = parseMihomoTls(obj, { implicitTls: true });
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `Hysteria-${config.server}`,
    type: 'hysteria',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const out = { type: 'hysteria', tag: node.name, server: c.server, server_port: Number(c.server_port) };
  if (c.up_mbps) out.up_mbps = Number(c.up_mbps);
  if (c.down_mbps) out.down_mbps = Number(c.down_mbps);
  if (c.auth_str) out.auth_str = c.auth_str;
  if (c.obfs) out.obfs = c.obfs;
  if (c.network) out.network = c.network;
  out.tls = buildSingBoxTls(c.tls, { version: ctx?.version, forceEnabled: true });
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = { name: node.name, type: 'hysteria', server: c.server, port: Number(c.server_port) };
  if (c.up_mbps) out.up = `${c.up_mbps} Mbps`;
  if (c.down_mbps) out.down = `${c.down_mbps} Mbps`;
  if (c.auth_str) out['auth-str'] = c.auth_str;
  if (c.obfs) out.obfs = c.obfs;
  applyMihomoTls(out, c.tls, {
    sniField: 'sni',
    emitTlsFlag: false,
    supportsReality: false,
    supportsClientFingerprint: false,
  });
  return out;
}

export default { type: 'hysteria', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
