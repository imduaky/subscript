import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxMux, buildMihomoSmux, parseMihomoSmux } from '../common/mux.js';
import { buildSingBoxUot, parseSingBoxUot, buildMihomoUot } from '../common/uot.js';

export const SHADOWSOCKS_METHODS = [
  '2022-blake3-aes-128-gcm',
  '2022-blake3-aes-256-gcm',
  '2022-blake3-chacha20-poly1305',
  'aes-128-gcm',
  'aes-192-gcm',
  'aes-256-gcm',
  'chacha20-ietf-poly1305',
  'xchacha20-ietf-poly1305',
  'none',
];

const spec = {
  type: 'shadowsocks',
  label: 'Shadowsocks',
  category: 'proxy',
  supportsMux: true,
  supportsUot: true,
  supportsTls: false,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'password', type: 'password', required: true, grid: 4 },
    { key: 'secondary_password', type: 'optional_password', toggleKey: 'enable_secondary_password', grid: 4 },
    { key: 'method', type: 'select', required: true, defaultValue: '2022-blake3-aes-128-gcm', options: SHADOWSOCKS_METHODS, grid: 4 },
    { key: 'plugin', type: 'string', grid: 6 },
    { key: 'plugin_opts', type: 'string', grid: 6 },
    { key: 'network', type: 'select', defaultValue: '', options: ['', 'tcp', 'udp'], grid: 4 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'method', 'password', 'plugin', 'plugin_opts', 'network', 'multiplex', 'udp_over_tcp'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    method: obj.method || '2022-blake3-aes-128-gcm',
    password: obj.password || '',
  };
  if (typeof config.password === 'string' && config.password.includes(':') && config.method.startsWith('2022-')) {
    const [p1, p2] = config.password.split(':');
    if (p1 && p2) {
      config.password = p1;
      config.enable_secondary_password = true;
      config.secondary_password = p2;
    }
  }
  if (obj.plugin) config.plugin = obj.plugin;
  if (obj.plugin_opts) config.plugin_opts = obj.plugin_opts;
  if (obj.network) config.network = obj.network;
  if (obj.multiplex?.enabled) config.multiplex = structuredClone(obj.multiplex);
  const uot = parseSingBoxUot(obj.udp_over_tcp);
  if (uot) config.udp_over_tcp = uot;

  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `SS-${config.server}`,
    type: 'shadowsocks',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'server', 'port', 'cipher', 'password', 'plugin', 'plugin-opts', 'udp', 'udp-over-tcp', 'smux'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    method: obj.cipher || '2022-blake3-aes-128-gcm',
    password: obj.password || '',
  };
  if (obj.plugin) config.plugin = obj.plugin;
  if (obj['plugin-opts']) {
    config.plugin_opts = typeof obj['plugin-opts'] === 'string' ? obj['plugin-opts'] : JSON.stringify(obj['plugin-opts']);
  }
  if (obj['udp-over-tcp']) config.udp_over_tcp = { enabled: true, version: 2 };
  const mux = parseMihomoSmux(obj.smux);
  if (mux) config.multiplex = mux;

  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `SS-${config.server}`,
    type: 'shadowsocks',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = {
    type: 'shadowsocks',
    tag: node.name,
    server: c.server,
    server_port: Number(c.server_port),
    method: c.method,
    password: c.enable_secondary_password && c.secondary_password ? `${c.password}:${c.secondary_password}` : c.password,
  };
  if (c.plugin) out.plugin = c.plugin;
  if (c.plugin_opts) out.plugin_opts = c.plugin_opts;
  if (c.network) out.network = c.network;
  if (c.udp_over_tcp?.enabled) {
    out.udp_over_tcp = buildSingBoxUot(c.udp_over_tcp);
  } else if (c.multiplex?.enabled) {
    out.multiplex = buildSingBoxMux(c.multiplex);
  }
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = {
    name: node.name,
    type: 'ss',
    server: c.server,
    port: Number(c.server_port),
    cipher: c.method,
    password: c.enable_secondary_password && c.secondary_password ? `${c.password}:${c.secondary_password}` : c.password,
    udp: true,
  };
  if (c.plugin) out.plugin = c.plugin;
  if (c.udp_over_tcp?.enabled) {
    out['udp-over-tcp'] = buildMihomoUot(c.udp_over_tcp);
  } else if (c.multiplex?.enabled) {
    out.smux = buildMihomoSmux(c.multiplex);
  }
  return out;
}

export default { type: 'shadowsocks', aliases: ['ss'], spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
