import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';

const spec = {
  type: 'hysteria2',
  label: 'Hysteria2',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'password', type: 'password', required: true, grid: 6 },
    { key: 'up_mbps', type: 'number', grid: 3 },
    { key: 'down_mbps', type: 'number', grid: 3 },
    { key: 'obfs_type', type: 'select', defaultValue: '', options: ['', 'salamander'], grid: 6 },
    { key: 'obfs_password', type: 'password', grid: 6 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'password', 'up_mbps', 'down_mbps', 'obfs', 'tls'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    password: obj.password || '',
    up_mbps: obj.up_mbps ? Number(obj.up_mbps) : undefined,
    down_mbps: obj.down_mbps ? Number(obj.down_mbps) : undefined,
    obfs_type: obj.obfs?.type || '',
    obfs_password: obj.obfs?.password || '',
  };
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `Hy2-${config.server}`,
    type: 'hysteria2',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'server', 'port', 'password', 'up', 'down', 'obfs', 'obfs-password', ...MIHOMO_TLS_KEYS];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    password: obj.password || '',
    up_mbps: obj.up ? parseInt(String(obj.up), 10) : undefined,
    down_mbps: obj.down ? parseInt(String(obj.down), 10) : undefined,
    obfs_type: obj.obfs || '',
    obfs_password: obj['obfs-password'] || '',
  };
  const tls = parseMihomoTls(obj);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `Hy2-${config.server}`,
    type: 'hysteria2',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = { type: 'hysteria2', tag: node.name, server: c.server, server_port: Number(c.server_port), password: c.password };
  if (c.up_mbps) out.up_mbps = Number(c.up_mbps);
  if (c.down_mbps) out.down_mbps = Number(c.down_mbps);
  if (c.obfs_type) out.obfs = { type: c.obfs_type, password: c.obfs_password || '' };
  const tls = buildSingBoxTls(c.tls);
  if (tls) out.tls = tls;
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = { name: node.name, type: 'hysteria2', server: c.server, port: Number(c.server_port), password: c.password };
  if (c.up_mbps) out.up = `${c.up_mbps} Mbps`;
  if (c.down_mbps) out.down = `${c.down_mbps} Mbps`;
  if (c.obfs_type) {
    out.obfs = c.obfs_type;
    if (c.obfs_password) out['obfs-password'] = c.obfs_password;
  }
  applyMihomoTls(out, c.tls);
  return out;
}

export default { type: 'hysteria2', aliases: ['hy2'], spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
