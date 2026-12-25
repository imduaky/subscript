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
    // Sing-box `option/shadowtls.go` defaults omitted `version` to 1
    version: Number(obj.version || 1),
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

function toSingBox(node, ctx) {
  const c = node.config || {};
  const version = Number(c.version || 1);
  const out = {
    type: 'shadowtls',
    tag: node.name,
    server: c.server,
    server_port: Number(c.server_port),
    version,
  };
  // ShadowTLS v1 does not accept `password` in sing-box
  if (version >= 2 && c.password) out.password = c.password;
  // Sing-box requires TLS to be enabled on shadowtls outbound
  out.tls = buildSingBoxTls(c.tls, { version: ctx?.version, forceEnabled: true });
  return out;
}

export default { type: 'shadowtls', spec, parseSingBox, toSingBox, toMihomo: () => null };
