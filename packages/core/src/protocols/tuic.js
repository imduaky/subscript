import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';

export const TUIC_CONGESTION_CONTROLS = ['cubic', 'new_reno', 'bbr'];
export const TUIC_UDP_RELAY_MODES = ['native', 'quic'];

function parseDurationToMs(val) {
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
  let total = 0;
  let matched = false;
  let lastIndex = 0;
  let m;
  while ((m = tokenRe.exec(s)) !== null) {
    if (m.index !== lastIndex) return undefined;
    lastIndex = tokenRe.lastIndex;
    matched = true;
    const num = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'ms') total += num;
    else if (unit === 's') total += num * 1000;
    else if (unit === 'm') total += num * 60_000;
    else if (unit === 'h') total += num * 3_600_000;
  }
  if (!matched || lastIndex !== s.length || total <= 0) return undefined;
  return Math.round(total);
}

function formatMsToDuration(val) {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val === 'string' && /[a-z]/i.test(val)) return val.trim();
  const ms = Number(val);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  if (ms % 1000 === 0) return `${ms / 1000}s`;
  return `${Math.round(ms)}ms`;
}

const spec = {
  type: 'tuic',
  label: 'TUIC',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'uuid', type: 'password', required: true, grid: 6 },
    { key: 'password', type: 'password', grid: 6 },
    { key: 'token', type: 'password', grid: 6 },
    { key: 'congestion_control', type: 'select', defaultValue: 'bbr', options: TUIC_CONGESTION_CONTROLS, grid: 4 },
    { key: 'udp_relay_mode', type: 'select', defaultValue: 'native', options: TUIC_UDP_RELAY_MODES, grid: 4 },
    { key: 'udp_over_stream', type: 'boolean', defaultValue: false, grid: 4 },
    { key: 'zero_rtt_handshake', type: 'boolean', defaultValue: false, grid: 4 },
    { key: 'heartbeat', type: 'string', grid: 4 },
    { key: 'network', type: 'select', defaultValue: '', options: ['', 'tcp', 'udp'], grid: 4 },
  ],
};

function parseSingBox(obj) {
  const consumed = [
    'type',
    'tag',
    'server',
    'server_port',
    'uuid',
    'password',
    'congestion_control',
    'udp_relay_mode',
    'udp_over_stream',
    'zero_rtt_handshake',
    'heartbeat',
    'network',
    'tls',
  ];
  const udpOverStream = Boolean(obj.udp_over_stream);
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    uuid: obj.uuid || '',
    password: obj.password || '',
    // Sing-box defaults omitted `congestion_control` to `cubic`
    congestion_control: obj.congestion_control || 'cubic',
    udp_relay_mode: udpOverStream ? '' : obj.udp_relay_mode || 'native',
    udp_over_stream: udpOverStream,
    zero_rtt_handshake: Boolean(obj.zero_rtt_handshake),
  };
  if (obj.heartbeat) config.heartbeat = String(obj.heartbeat);
  if (obj.network) config.network = obj.network;
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `TUIC-${config.server}`,
    type: 'tuic',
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
    'token',
    'uuid',
    'password',
    'congestion-controller',
    'udp-relay-mode',
    'reduce-rtt',
    'heartbeat-interval',
    'disable-sni',
    ...MIHOMO_TLS_KEYS,
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    uuid: obj.uuid || '',
    password: obj.password || '',
    congestion_control: obj['congestion-controller'] || 'bbr',
    udp_relay_mode: obj['udp-relay-mode'] || 'native',
    zero_rtt_handshake: Boolean(obj['reduce-rtt']),
  };
  if (obj.token) config.token = String(obj.token);
  const heartbeat = formatMsToDuration(obj['heartbeat-interval']);
  if (heartbeat) config.heartbeat = heartbeat;
  const tls = parseMihomoTls(obj, { implicitTls: true });
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `TUIC-${config.server}`,
    type: 'tuic',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const out = { type: 'tuic', tag: node.name, server: c.server, server_port: Number(c.server_port), uuid: c.uuid };
  if (c.password) out.password = c.password;
  if (c.congestion_control) out.congestion_control = c.congestion_control;
  // `udp_over_stream` and `udp_relay_mode` are mutually exclusive in Sing-box
  if (c.udp_over_stream) {
    out.udp_over_stream = true;
  } else if (c.udp_relay_mode) {
    out.udp_relay_mode = c.udp_relay_mode;
  }
  if (c.zero_rtt_handshake) out.zero_rtt_handshake = true;
  if (c.heartbeat) out.heartbeat = String(c.heartbeat);
  if (c.network) out.network = c.network;
  out.tls = buildSingBoxTls(c.tls, { version: ctx?.version, forceEnabled: true });
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = {
    name: node.name,
    type: 'tuic',
    server: c.server,
    port: Number(c.server_port),
  };
  // TUIC v4 uses `token` without `uuid`/`password`; TUIC v5 uses `uuid` + `password`
  if (c.token && !c.uuid) {
    out.token = c.token;
  } else {
    out.uuid = c.uuid;
    out.password = c.password || '';
  }
  out['congestion-controller'] = c.congestion_control || 'bbr';
  out['udp-relay-mode'] = c.udp_relay_mode || 'native';
  if (c.zero_rtt_handshake) out['reduce-rtt'] = true;
  if (c.heartbeat) {
    const ms = parseDurationToMs(c.heartbeat);
    if (ms !== undefined) out['heartbeat-interval'] = ms;
  }
  applyMihomoTls(out, c.tls, {
    sniField: 'sni',
    emitTlsFlag: false,
    supportsReality: false,
    supportsClientFingerprint: false,
    supportsDisableSni: true,
  });
  return out;
}

export default { type: 'tuic', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
