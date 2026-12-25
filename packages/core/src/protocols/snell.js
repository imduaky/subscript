import { extractUnknownFields } from '../common/merge.js';
import { compareVersions } from '../common/ua.js';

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
    { key: 'version', type: 'select', defaultValue: 4, options: [1, 2, 3, 4, 5, 6], grid: 3 },
    { key: 'obfs_mode', type: 'select', defaultValue: '', options: ['', 'http', 'tls'], grid: 3 },
    { key: 'obfs_host', type: 'string', grid: 6 },
    { key: 'userkey', type: 'string', grid: 6 },
    { key: 'reuse', type: 'boolean', defaultValue: false, grid: 4 },
    { key: 'mode', type: 'select', defaultValue: '', options: ['', 'default', 'unshaped', 'unsafe-raw'], grid: 4 },
    { key: 'network', type: 'select', defaultValue: '', options: ['', 'tcp', 'udp'], grid: 4 },
  ],
};

function parseSingBox(obj) {
  const consumed = [
    'type',
    'tag',
    'server',
    'server_port',
    'psk',
    'version',
    'obfs_mode',
    'obfs_host',
    'obfs',
    'userkey',
    'reuse',
    'mode',
    'network',
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    psk: obj.psk || '',
    version: obj.version !== undefined ? Number(obj.version) : 4,
    obfs_mode: obj.obfs_mode || obj.obfs?.mode || '',
    obfs_host: obj.obfs_host || obj.obfs?.host || '',
  };
  if (obj.userkey) config.userkey = String(obj.userkey);
  if (obj.reuse !== undefined) config.reuse = Boolean(obj.reuse);
  if (obj.mode) config.mode = String(obj.mode);
  if (obj.network) config.network = String(obj.network);
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `Snell-${config.server}`,
    type: 'snell',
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
    'psk',
    'version',
    'udp',
    'obfs-opts',
    'userkey',
    'reuse',
    'mode',
  ];
  const rawObfs = obj['obfs-opts'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    psk: obj.psk || '',
    // Mihomo defaults omitted Snell `version` to 2 (not 4)
    version: obj.version ? Number(obj.version) : 2,
    obfs_mode: rawObfs?.mode || '',
    obfs_host: rawObfs?.host || '',
  };
  if (obj.udp === true) config.udp = true;
  else if (obj.udp === false) config.udp = false;
  if (rawObfs && typeof rawObfs === 'object') {
    const obfsExtra = extractUnknownFields(rawObfs, ['mode', 'host']);
    if (obfsExtra) config.obfs_extra = obfsExtra;
  }
  if (obj.userkey) config.userkey = String(obj.userkey);
  if (obj.reuse !== undefined) config.reuse = Boolean(obj.reuse);
  if (obj.mode) config.mode = String(obj.mode);
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `Snell-${config.server}`,
    type: 'snell',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  // Sing-box introduced Snell outbound in 1.14.0 (supporting only versions 4 and 6)
  if (ctx?.version && compareVersions(ctx.version, '1.14.0') < 0) return null;
  const c = node.config || {};
  const version = Number(c.version || 4);
  if (version !== 4 && version !== 6) return null;

  const out = {
    type: 'snell',
    tag: node.name,
    server: c.server,
    server_port: Number(c.server_port),
    psk: c.psk,
    version,
  };
  if (version === 4) {
    if (c.obfs_mode === 'http' || c.obfs_mode === 'none') {
      out.obfs_mode = c.obfs_mode;
      if (c.obfs_mode === 'http' && c.obfs_host) out.obfs_host = c.obfs_host;
    }
  } else if (version === 6) {
    if (c.userkey) out.userkey = c.userkey;
    if (c.mode) out.mode = c.mode;
  }
  if (c.reuse) out.reuse = true;
  if (c.network) out.network = c.network;
  else if (c.udp === false) out.network = 'tcp';
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const version = Number(c.version || 4);
  const out = {
    name: node.name,
    type: 'snell',
    server: c.server,
    port: Number(c.server_port),
    psk: c.psk,
    version,
  };
  if (c.udp === false || c.network === 'tcp') {
    out.udp = false;
  } else if (c.udp === true || version >= 3) {
    out.udp = true;
  }
  if (c.obfs_mode && c.obfs_mode !== 'none') {
    const obfsOpts = { mode: c.obfs_mode };
    if (c.obfs_host) obfsOpts.host = c.obfs_host;
    if (c.obfs_extra && typeof c.obfs_extra === 'object') {
      for (const [k, v] of Object.entries(c.obfs_extra)) {
        if (k !== 'mode' && k !== 'host' && v !== undefined) {
          obfsOpts[k] = structuredClone(v);
        }
      }
    }
    out['obfs-opts'] = obfsOpts;
  }
  if (c.reuse) out.reuse = true;
  if (c.userkey) out.userkey = c.userkey;
  if (c.mode) out.mode = c.mode;
  return out;
}

export default { type: 'snell', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
