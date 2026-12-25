import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxUot, parseSingBoxUot } from '../common/uot.js';
import { applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';

const spec = {
  type: 'socks',
  label: 'SOCKS',
  category: 'proxy',
  supportsMux: false,
  supportsUot: true,
  supportsTls: true,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'version', type: 'select', defaultValue: '5', options: ['4', '4a', '5'], grid: 4 },
    { key: 'network', type: 'select', defaultValue: '', options: ['', 'tcp', 'udp'], grid: 4 },
    { key: 'username', type: 'string', grid: 4 },
    { key: 'password', type: 'password', grid: 4 },
  ],
};

function parseSingBox(obj) {
  const consumed = [
    'type',
    'tag',
    'server',
    'server_port',
    'version',
    'network',
    'username',
    'password',
    'udp_over_tcp',
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    version: String(obj.version || '5'),
    network: obj.network || '',
    username: obj.username || '',
    password: obj.password || '',
  };
  const uot = parseSingBoxUot(obj.udp_over_tcp);
  if (uot) config.udp_over_tcp = uot;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `SOCKS-${config.server}`,
    type: 'socks',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'server', 'port', 'username', 'password', 'udp', ...MIHOMO_TLS_KEYS];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    version: '5',
    network: obj.udp === false ? 'tcp' : '',
    username: obj.username || '',
    password: obj.password || '',
  };
  const tls = parseMihomoTls(obj, { implicitTls: false });
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `SOCKS-${config.server}`,
    type: 'socks',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const version = c.version ? String(c.version) : '';
  const isSocks4 = version === '4' || version === '4a';
  const out = { type: 'socks', tag: node.name, server: c.server, server_port: Number(c.server_port) };
  if (version) out.version = version;
  if (c.network) out.network = c.network;
  if (c.username) out.username = c.username;
  // SOCKS4/4a only supports userid (`username`), not `password` or `udp_over_tcp`
  if (!isSocks4) {
    if (c.password) out.password = c.password;
    const uot = buildSingBoxUot(c.udp_over_tcp);
    if (uot) out.udp_over_tcp = uot;
  }
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const version = String(c.version || '');
  // Mihomo only supports SOCKS5, not SOCKS4/4a
  if (version === '4' || version === '4a') return null;
  const out = {
    name: node.name,
    type: 'socks5',
    server: c.server,
    port: Number(c.server_port),
    udp: c.network !== 'tcp',
  };
  if (c.username) out.username = c.username;
  if (c.password) out.password = c.password;
  applyMihomoTls(out, c.tls, { sniField: 'sni', emitTlsFlag: true, supportsReality: false });
  return out;
}

export default { type: 'socks', aliases: ['socks5'], spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
