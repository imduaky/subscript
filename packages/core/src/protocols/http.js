import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';

const spec = {
  type: 'http',
  label: 'HTTP',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'username', type: 'string', grid: 6 },
    { key: 'password', type: 'password', grid: 6 },
    { key: 'path', type: 'string', grid: 12 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'username', 'password', 'path', 'tls'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    username: obj.username || '',
    password: obj.password || '',
    path: obj.path || '',
  };
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `HTTP-${config.server}`,
    type: 'http',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'server', 'port', 'username', 'password', ...MIHOMO_TLS_KEYS];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    username: obj.username || '',
    password: obj.password || '',
  };
  const tls = parseMihomoTls(obj);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `HTTP-${config.server}`,
    type: 'http',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = { type: 'http', tag: node.name, server: c.server, server_port: Number(c.server_port) };
  if (c.username) out.username = c.username;
  if (c.password) out.password = c.password;
  if (c.path) out.path = c.path;
  const tls = buildSingBoxTls(c.tls);
  if (tls) out.tls = tls;
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = { name: node.name, type: 'http', server: c.server, port: Number(c.server_port) };
  if (c.username) out.username = c.username;
  if (c.password) out.password = c.password;
  applyMihomoTls(out, c.tls);
  return out;
}

export default { type: 'http', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
