import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';
import { compareVersions } from '../common/ua.js';

/**
 * Parse a bandwidth string or number into integer Mbps (minimum 1 when positive).
 * Supports `"1 Gbps"` -> `1000`, `"100 Mbps"` -> `100`, `"500 Kbps"` -> `1`, `"50"` -> `50`.
 */
function parseBandwidthMbps(val) {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.max(1, Math.round(val)) : undefined;
  }
  const str = String(val).trim();
  if (!str) return undefined;
  const match = str.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z/]*)$/);
  if (!match) return undefined;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const rawUnit = match[2] || '';
  const unit = rawUnit.toLowerCase();

  let mbps;
  if (rawUnit === 'GBps' || rawUnit === 'GB/s') mbps = num * 8000;
  else if (rawUnit === 'MBps' || rawUnit === 'MB/s') mbps = num * 8;
  else if (rawUnit === 'KBps' || rawUnit === 'KB/s') mbps = (num * 8) / 1000;
  else if (rawUnit === 'Bps' || rawUnit === 'B/s') mbps = (num * 8) / 1_000_000;
  else if (unit === '' || unit === 'mbps' || unit === 'm' || unit === 'mb/s') mbps = num;
  else if (unit === 'gbps' || unit === 'g' || unit === 'gb/s') mbps = num * 1000;
  else if (unit === 'tbps' || unit === 't' || unit === 'tb/s') mbps = num * 1_000_000;
  else if (unit === 'kbps' || unit === 'k' || unit === 'kb/s') mbps = num / 1000;
  else if (unit === 'bps' || unit === 'b' || unit === 'b/s') mbps = num / 1_000_000;
  else mbps = num;

  return Math.max(1, Math.round(mbps));
}

function parseDurationToSeconds(val) {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.round(val) : undefined;
  }
  const s = String(val).trim();
  if (!s) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n > 0 ? Math.round(n) : undefined;
  }
  const tokenRe = /(\d+(?:\.\d+)?)(ms|s|m|h)/gi;
  let totalSec = 0;
  let matched = false;
  let lastIndex = 0;
  let m;
  while ((m = tokenRe.exec(s)) !== null) {
    if (m.index !== lastIndex) return undefined;
    lastIndex = tokenRe.lastIndex;
    matched = true;
    const num = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'ms') totalSec += num / 1000;
    else if (unit === 's') totalSec += num;
    else if (unit === 'm') totalSec += num * 60;
    else if (unit === 'h') totalSec += num * 3600;
  }
  if (!matched || lastIndex !== s.length || totalSec <= 0) return undefined;
  return Math.max(1, Math.round(totalSec));
}

function formatSecondsToDuration(val) {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val === 'string' && /[a-z]/i.test(val)) return val.trim();
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return '';
  return `${Math.round(num)}s`;
}

function normalizeServerPortsList(val) {
  const rawList = Array.isArray(val)
    ? val
    : typeof val === 'string'
      ? val.split(/[,/]+/)
      : [];
  return rawList.map((p) => String(p).trim()).filter(Boolean);
}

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
    { key: 'obfs_type', type: 'select', defaultValue: '', options: ['', 'salamander', 'gecko'], grid: 6 },
    { key: 'obfs_password', type: 'password', grid: 6 },
    { key: 'server_ports', type: 'string', grid: 4 },
    { key: 'hop_interval', type: 'string', grid: 4 },
    { key: 'network', type: 'select', defaultValue: '', options: ['', 'tcp', 'udp'], grid: 4 },
  ],
};

function parseSingBox(obj) {
  const consumed = [
    'type',
    'tag',
    'server',
    'server_port',
    'server_ports',
    'hop_interval',
    'password',
    'up_mbps',
    'down_mbps',
    'obfs',
    'network',
    'tls',
  ];
  const ports = normalizeServerPortsList(obj.server_ports);
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    password: obj.password || '',
    up_mbps: obj.up_mbps ? Number(obj.up_mbps) : undefined,
    down_mbps: obj.down_mbps ? Number(obj.down_mbps) : undefined,
    obfs_type: obj.obfs?.type || '',
    obfs_password: obj.obfs?.password || '',
  };
  if (ports.length > 0) config.server_ports = ports.join(',');
  if (obj.hop_interval) config.hop_interval = String(obj.hop_interval);
  if (obj.network) config.network = obj.network;
  if (obj.obfs?.min_packet_size !== undefined) {
    config.obfs_min_packet_size = Number(obj.obfs.min_packet_size);
  }
  if (obj.obfs?.max_packet_size !== undefined) {
    config.obfs_max_packet_size = Number(obj.obfs.max_packet_size);
  }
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
  const consumed = [
    'name',
    'type',
    'server',
    'port',
    'ports',
    'hop-interval',
    'password',
    'up',
    'down',
    'obfs',
    'obfs-password',
    ...MIHOMO_TLS_KEYS,
  ];
  const ports = normalizeServerPortsList(obj.ports).map((p) => p.replace(/-/g, ':'));
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    password: obj.password || '',
    up_mbps: parseBandwidthMbps(obj.up),
    down_mbps: parseBandwidthMbps(obj.down),
    obfs_type: obj.obfs || '',
    obfs_password: obj['obfs-password'] || '',
  };
  if (ports.length > 0) config.server_ports = ports.join(',');
  const hopInterval = formatSecondsToDuration(obj['hop-interval']);
  if (hopInterval) config.hop_interval = hopInterval;
  const tls = parseMihomoTls(obj, { implicitTls: true });
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `Hy2-${config.server}`,
    type: 'hysteria2',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const singBoxPorts = normalizeServerPortsList(c.server_ports).map((p) => p.replace(/-/g, ':'));
  const supportsPortHopping = !ctx?.version || compareVersions(ctx.version, '1.11.0') >= 0;
  const hasServerPort = Number(c.server_port) > 0;

  const out = { type: 'hysteria2', tag: node.name, server: c.server };
  // Sing-box forbids setting both `server_port` and `server_ports` simultaneously
  if (singBoxPorts.length > 0 && (supportsPortHopping || !hasServerPort)) {
    out.server_ports = singBoxPorts;
    if (c.hop_interval) out.hop_interval = String(c.hop_interval);
  } else {
    out.server_port = Number(c.server_port);
  }
  out.password = c.password;
  if (c.up_mbps) out.up_mbps = Number(c.up_mbps);
  if (c.down_mbps) out.down_mbps = Number(c.down_mbps);
  if (c.obfs_type) {
    const obfs = { type: c.obfs_type };
    if (c.obfs_password || c.obfs_type === 'salamander') {
      obfs.password = c.obfs_password || '';
    }
    if (c.obfs_min_packet_size !== undefined && c.obfs_min_packet_size !== '') {
      obfs.min_packet_size = Number(c.obfs_min_packet_size);
    }
    if (c.obfs_max_packet_size !== undefined && c.obfs_max_packet_size !== '') {
      obfs.max_packet_size = Number(c.obfs_max_packet_size);
    }
    out.obfs = obfs;
  }
  if (c.network) out.network = c.network;
  out.tls = buildSingBoxTls(c.tls, { version: ctx?.version, forceEnabled: true });
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const mihomoPorts = normalizeServerPortsList(c.server_ports)
    .map((p) => p.replace(/:/g, '-'))
    .join(',');

  const out = { name: node.name, type: 'hysteria2', server: c.server };
  if (Number(c.server_port) > 0 || !mihomoPorts) {
    out.port = Number(c.server_port);
  }
  if (mihomoPorts) out.ports = mihomoPorts;
  if (c.hop_interval) {
    const hopSec = parseDurationToSeconds(c.hop_interval);
    if (hopSec !== undefined) out['hop-interval'] = hopSec;
  }
  out.password = c.password;
  if (c.up_mbps) out.up = `${c.up_mbps} Mbps`;
  if (c.down_mbps) out.down = `${c.down_mbps} Mbps`;
  if (c.obfs_type) {
    out.obfs = c.obfs_type;
    if (c.obfs_password) out['obfs-password'] = c.obfs_password;
  }
  applyMihomoTls(out, c.tls, {
    sniField: 'sni',
    emitTlsFlag: false,
    supportsReality: false,
    supportsClientFingerprint: false,
  });
  return out;
}

export default { type: 'hysteria2', aliases: ['hy2'], spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
