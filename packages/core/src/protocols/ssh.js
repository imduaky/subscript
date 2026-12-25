import { extractUnknownFields } from '../common/merge.js';

const spec = {
  type: 'ssh',
  label: 'SSH',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: false,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', defaultValue: 22, required: true, grid: 4 },
    { key: 'user', type: 'string', defaultValue: 'root', grid: 6 },
    { key: 'password', type: 'password', grid: 6 },
    { key: 'private_key', type: 'multiline', grid: 12 },
    { key: 'private_key_passphrase', type: 'password', grid: 6 },
    { key: 'client_version', type: 'string', grid: 6 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'user', 'password', 'private_key', 'private_key_passphrase', 'client_version'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 22),
    user: obj.user || 'root',
    password: obj.password || '',
    private_key: obj.private_key || '',
    private_key_passphrase: obj.private_key_passphrase || '',
    client_version: obj.client_version || '',
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `SSH-${config.server}`,
    type: 'ssh',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'server', 'port', 'username', 'password', 'private-key', 'private-key-passphrase'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 22),
    user: obj.username || 'root',
    password: obj.password || '',
    private_key: obj['private-key'] || '',
    private_key_passphrase: obj['private-key-passphrase'] || '',
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `SSH-${config.server}`,
    type: 'ssh',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = { type: 'ssh', tag: node.name, server: c.server, server_port: Number(c.server_port || 22) };
  if (c.user) out.user = c.user;
  if (c.password) out.password = c.password;
  if (c.private_key) out.private_key = c.private_key;
  if (c.private_key_passphrase) out.private_key_passphrase = c.private_key_passphrase;
  if (c.client_version) out.client_version = c.client_version;
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = { name: node.name, type: 'ssh', server: c.server, port: Number(c.server_port || 22), username: c.user || 'root' };
  if (c.password) out.password = c.password;
  if (c.private_key) out['private-key'] = c.private_key;
  if (c.private_key_passphrase) out['private-key-passphrase'] = c.private_key_passphrase;
  return out;
}

export default { type: 'ssh', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
