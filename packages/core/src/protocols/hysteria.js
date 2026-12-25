import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';

/**
 * Parse a bandwidth string or number into integer Mbps (minimum 1 when positive).
 * Supports `"1 Gbps"` -> `1000`, `"100 Mbps"` -> `100`, `"500 Kbps"` -> `1`, `"50"` -> `50`.
 */
function parseBandwidthMbps(val) {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.max(1, Math.round(val)) : undefined;
  }
  const str = String(val).trim();
  if (!str) return undefined;
  const match = str.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z/]*)$/);
  if (!match) return undefined;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const rawUnit = match[2] || '';
  const unit = rawUnit.toLowerCase();

  let mbps;
  if (rawUnit === 'GBps' || rawUnit === 'GB/s') mbps = num * 8000;
  else if (rawUnit === 'MBps' || rawUnit === 'MB/s') mbps = num * 8;
  else if (rawUnit === 'KBps' || rawUnit === 'KB/s') mbps = (num * 8) / 1000;
  else if (rawUnit === 'Bps' || rawUnit === 'B/s') mbps = (num * 8) / 1_000_000;
  else if (unit === '' || unit === 'mbps' || unit === 'm' || unit === 'mb/s') mbps = num;
  else if (unit === 'gbps' || unit === 'g' || unit === 'gb/s') mbps = num * 1000;
  else if (unit === 'tbps' || unit === 't' || unit === 'tb/s') mbps = num * 1_000_000;
  else if (unit === 'kbps' || unit === 'k' || unit === 'kb/s') mbps = num / 1000;
  else if (unit === 'bps' || unit === 'b' || unit === 'b/s') mbps = num / 1_000_000;
  else mbps = num;

  return Math.max(1, Math.round(mbps));
}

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
