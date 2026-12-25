import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';

const spec = {
  type: 'anytls',
  label: 'AnyTLS',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'password', type: 'password', required: true, grid: 6 },
    { key: 'idle_session_check_interval', type: 'string', defaultValue: '30s', grid: 3 },
    { key: 'idle_session_timeout', type: 'string', defaultValue: '30s', grid: 3 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'password', 'idle_session_check_interval', 'idle_session_timeout', 'tls'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    password: obj.password || '',
    idle_session_check_interval: obj.idle_session_check_interval || '30s',
    idle_session_timeout: obj.idle_session_timeout || '30s',
  };
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `AnyTLS-${config.server}`,
    type: 'anytls',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'server', 'port', 'password', 'udp', ...MIHOMO_TLS_KEYS];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    password: obj.password || '',
  };
  const tls = parseMihomoTls(obj);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `AnyTLS-${config.server}`,
    type: 'anytls',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = { type: 'anytls', tag: node.name, server: c.server, server_port: Number(c.server_port), password: c.password };
  if (c.idle_session_check_interval) out.idle_session_check_interval = c.idle_session_check_interval;
  if (c.idle_session_timeout) out.idle_session_timeout = c.idle_session_timeout;
  const tls = buildSingBoxTls(c.tls);
  if (tls) out.tls = tls;
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = { name: node.name, type: 'anytls', server: c.server, port: Number(c.server_port), password: c.password, udp: true };
  applyMihomoTls(out, c.tls);
  return out;
}

export default { type: 'anytls', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
