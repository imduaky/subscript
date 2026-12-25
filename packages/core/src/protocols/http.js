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
  const consumed = ['type', 'tag', 'server', 'server_port', 'username', 'password', 'path', 'headers', 'tls'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    username: obj.username || '',
    password: obj.password || '',
    path: obj.path || '',
  };
  if (obj.headers && typeof obj.headers === 'object' && !Array.isArray(obj.headers) && Object.keys(obj.headers).length > 0) {
    config.headers = structuredClone(obj.headers);
  }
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
  const consumed = ['name', 'type', 'server', 'port', 'username', 'password', 'headers', ...MIHOMO_TLS_KEYS];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    username: obj.username || '',
    password: obj.password || '',
  };
  if (obj.headers && typeof obj.headers === 'object' && !Array.isArray(obj.headers) && Object.keys(obj.headers).length > 0) {
    config.headers = structuredClone(obj.headers);
  }
  const tls = parseMihomoTls(obj, { implicitTls: false });
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `HTTP-${config.server}`,
    type: 'http',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const out = { type: 'http', tag: node.name, server: c.server, server_port: Number(c.server_port) };
  if (c.username) out.username = c.username;
  if (c.password) out.password = c.password;
  if (c.path) out.path = c.path;
  if (c.headers && typeof c.headers === 'object' && !Array.isArray(c.headers) && Object.keys(c.headers).length > 0) {
    out.headers = structuredClone(c.headers);
  }
  const tls = buildSingBoxTls(c.tls, { version: ctx?.version });
  if (tls) out.tls = tls;
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = { name: node.name, type: 'http', server: c.server, port: Number(c.server_port) };
  if (c.username) out.username = c.username;
  if (c.password) out.password = c.password;
  if (c.headers && typeof c.headers === 'object' && !Array.isArray(c.headers) && Object.keys(c.headers).length > 0) {
    out.headers = structuredClone(c.headers);
  }
  applyMihomoTls(out, c.tls, {
    sniField: 'sni',
    emitTlsFlag: true,
    supportsReality: false,
    supportsClientFingerprint: false,
  });
  return out;
}

export default { type: 'http', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
