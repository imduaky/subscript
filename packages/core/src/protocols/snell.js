import { extractUnknownFields } from '../common/merge.js';

const spec = {
  type: 'snell',
  label: 'Snell',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: false,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'psk', type: 'password', required: true, grid: 6 },
    { key: 'version', type: 'select', defaultValue: 4, options: [1, 2, 3, 4], grid: 3 },
    { key: 'obfs_mode', type: 'select', defaultValue: '', options: ['', 'http', 'tls'], grid: 3 },
    { key: 'obfs_host', type: 'string', grid: 6 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'psk', 'version', 'obfs'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    psk: obj.psk || '',
    version: Number(obj.version || 4),
    obfs_mode: obj.obfs?.mode || '',
    obfs_host: obj.obfs?.host || '',
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `Snell-${config.server}`,
    type: 'snell',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'server', 'port', 'psk', 'version', 'obfs-opts'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    psk: obj.psk || '',
    version: Number(obj.version || 4),
    obfs_mode: obj['obfs-opts']?.mode || '',
    obfs_host: obj['obfs-opts']?.host || '',
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `Snell-${config.server}`,
    type: 'snell',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = { type: 'snell', tag: node.name, server: c.server, server_port: Number(c.server_port), psk: c.psk };
  if (c.version) out.version = Number(c.version);
  if (c.obfs_mode) out.obfs = { mode: c.obfs_mode, host: c.obfs_host || '' };
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = { name: node.name, type: 'snell', server: c.server, port: Number(c.server_port), psk: c.psk, version: Number(c.version || 4) };
  if (c.obfs_mode) out['obfs-opts'] = { mode: c.obfs_mode, host: c.obfs_host || '' };
  return out;
}

export default { type: 'snell', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
