import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls } from '../common/tls.js';

const spec = {
  type: 'naive',
  label: 'Naive',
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
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'username', 'password', 'tls'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    username: obj.username || '',
    password: obj.password || '',
  };
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `Naive-${config.server}`,
    type: 'naive',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = { type: 'naive', tag: node.name, server: c.server, server_port: Number(c.server_port) };
  if (c.username) out.username = c.username;
  if (c.password) out.password = c.password;
  const tls = buildSingBoxTls(c.tls);
  if (tls) out.tls = tls;
  return out;
}

export default { type: 'naive', spec, parseSingBox, toSingBox, toMihomo: () => null };
