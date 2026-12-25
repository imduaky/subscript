import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls } from '../common/tls.js';

const spec = {
  type: 'shadowtls',
  label: 'ShadowTLS',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'version', type: 'select', defaultValue: 3, options: [1, 2, 3], grid: 4 },
    { key: 'password', type: 'password', grid: 8 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'version', 'password', 'tls'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    version: Number(obj.version || 3),
    password: obj.password || '',
  };
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `ShadowTLS-${config.server}`,
    type: 'shadowtls',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = { type: 'shadowtls', tag: node.name, server: c.server, server_port: Number(c.server_port), version: Number(c.version || 3) };
  if (c.password) out.password = c.password;
  const tls = buildSingBoxTls(c.tls);
  if (tls) out.tls = tls;
  return out;
}

export default { type: 'shadowtls', spec, parseSingBox, toSingBox, toMihomo: () => null };
