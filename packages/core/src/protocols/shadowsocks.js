import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxMux, parseSingBoxMux, buildMihomoSmux, parseMihomoSmux } from '../common/mux.js';
import {
  buildSingBoxUot,
  parseSingBoxUot,
  applyMihomoUot,
  parseMihomoUot,
  MIHOMO_UOT_KEYS,
} from '../common/uot.js';

export const SHADOWSOCKS_METHODS = [
  '2022-blake3-aes-128-gcm',
  '2022-blake3-aes-256-gcm',
  '2022-blake3-chacha20-poly1305',
  'aes-128-gcm',
  'aes-192-gcm',
  'aes-256-gcm',
  'chacha20-ietf-poly1305',
  'xchacha20-ietf-poly1305',
  'aes-128-ctr',
  'aes-192-ctr',
  'aes-256-ctr',
  'aes-128-cfb',
  'aes-192-cfb',
  'aes-256-cfb',
  'rc4-md5',
  'chacha20-ietf',
  'xchacha20',
  'none',
];

const PLUGIN_OPT_STRING_KEYS = new Set([
  'password',
  'host',
  'obfs-host',
  'path',
  'mode',
  'obfs',
  'sni',
  'servername',
  'version-hint',
  'restls-script',
]);

/**
 * Split SS-2022 multi-PSK password at the LAST colon so 3+ key EIH chains (`iPSK1:iPSK2:uPSK`)
 * keep the full prefix in `password` and only the final user PSK in `secondary_password`.
 */
function splitSs2022Password(config) {
  if (typeof config.password !== 'string' || !config.method.startsWith('2022-')) return;
  const lastColon = config.password.lastIndexOf(':');
  if (lastColon > 0 && lastColon < config.password.length - 1) {
    const prefix = config.password.slice(0, lastColon);
    const suffix = config.password.slice(lastColon + 1);
    config.password = prefix;
    config.enable_secondary_password = true;
    config.secondary_password = suffix;
  }
}

function serializePluginOpts(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const parts = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === false) continue;
    if (v === true) {
      parts.push(k);
    } else if (typeof v === 'object') {
      parts.push(`${k}=${JSON.stringify(v)}`);
    } else {
      parts.push(`${k}=${String(v)}`);
    }
  }
  return parts.join(';');
}

function parsePluginOptsToObject(raw) {
  if (!raw) return undefined;
  if (typeof raw === 'object') return structuredClone(raw);
  const str = String(raw).trim();
  if (!str) return undefined;
  if (str.startsWith('{') && str.endsWith('}')) {
    try {
      const parsed = JSON.parse(str);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // Fall through to SIP003 semicolon parsing
    }
  }
  const obj = {};
  const segments = str.split(/(?<!\\);/);
  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) {
      const key = trimmed.replace(/\\([;=\\])/g, '$1');
      if (key) obj[key] = true;
      continue;
    }
    const key = trimmed.slice(0, eqIdx).trim().replace(/\\([;=\\])/g, '$1');
    const valStr = trimmed.slice(eqIdx + 1).trim().replace(/\\([;=\\])/g, '$1');
    if (!key) continue;
    if (!PLUGIN_OPT_STRING_KEYS.has(key)) {
      if (valStr === 'true') {
        obj[key] = true;
        continue;
      }
      if (valStr === 'false') {
        obj[key] = false;
        continue;
      }
      if (/^\d+$/.test(valStr)) {
        obj[key] = Number(valStr);
        continue;
      }
    }
    obj[key] = valStr;
  }
  return Object.keys(obj).length > 0 ? obj : undefined;
}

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
  splitSs2022Password(config);
  if (obj.plugin) config.plugin = obj.plugin;
  if (obj.plugin_opts) config.plugin_opts = obj.plugin_opts;
  if (obj.network) config.network = obj.network;
  const mux = parseSingBoxMux(obj.multiplex);
  if (mux) config.multiplex = mux;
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
  const consumed = [
    'name',
    'type',
    'server',
    'port',
    'cipher',
    'password',
    'plugin',
    'plugin-opts',
    'udp',
    'smux',
    ...MIHOMO_UOT_KEYS,
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    method: obj.cipher || '2022-blake3-aes-128-gcm',
    password: obj.password || '',
  };
  splitSs2022Password(config);
  if (obj.plugin) config.plugin = obj.plugin;
  if (obj['plugin-opts']) {
    if (typeof obj['plugin-opts'] === 'object') {
      config.plugin_opts = serializePluginOpts(obj['plugin-opts']);
      config.plugin_opts_obj = structuredClone(obj['plugin-opts']);
    } else {
      config.plugin_opts = String(obj['plugin-opts']);
    }
  }
  if (obj.udp === false) config.network = 'tcp';
  const uot = parseMihomoUot(obj);
  if (uot) config.udp_over_tcp = uot;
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
  if (c.plugin_opts) {
    out.plugin_opts = c.plugin_opts;
  } else if (c.plugin_opts_obj) {
    const serialized = serializePluginOpts(c.plugin_opts_obj);
    if (serialized) out.plugin_opts = serialized;
  }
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
    udp: c.network !== 'tcp',
  };
  if (c.plugin) {
    out.plugin = c.plugin;
    const pluginOpts =
      c.plugin_opts_obj &&
      (!c.plugin_opts || c.plugin_opts === serializePluginOpts(c.plugin_opts_obj))
        ? structuredClone(c.plugin_opts_obj)
        : parsePluginOptsToObject(c.plugin_opts);
    if (pluginOpts && Object.keys(pluginOpts).length > 0) {
      out['plugin-opts'] = pluginOpts;
    }
  }
  if (c.udp_over_tcp?.enabled) {
    applyMihomoUot(out, c.udp_over_tcp);
  } else if (c.multiplex?.enabled) {
    out.smux = buildMihomoSmux(c.multiplex);
  }
  return out;
}

export default { type: 'shadowsocks', aliases: ['ss'], spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
