import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';

export const TUIC_CONGESTION_CONTROLS = ['cubic', 'new_reno', 'bbr'];
export const TUIC_UDP_RELAY_MODES = ['native', 'quic'];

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
    { key: 'congestion_control', type: 'select', defaultValue: 'bbr', options: TUIC_CONGESTION_CONTROLS, grid: 4 },
    { key: 'udp_relay_mode', type: 'select', defaultValue: 'native', options: TUIC_UDP_RELAY_MODES, grid: 4 },
    { key: 'zero_rtt_handshake', type: 'boolean', defaultValue: false, grid: 4 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'uuid', 'password', 'congestion_control', 'udp_relay_mode', 'zero_rtt_handshake', 'tls'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    uuid: obj.uuid || '',
    password: obj.password || '',
    congestion_control: obj.congestion_control || 'bbr',
    udp_relay_mode: obj.udp_relay_mode || 'native',
    zero_rtt_handshake: Boolean(obj.zero_rtt_handshake),
  };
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
  const consumed = ['name', 'type', 'server', 'port', 'uuid', 'password', 'congestion-controller', 'udp-relay-mode', 'reduce-rtt', ...MIHOMO_TLS_KEYS];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    uuid: obj.uuid || '',
    password: obj.password || '',
    congestion_control: obj['congestion-controller'] || 'bbr',
    udp_relay_mode: obj['udp-relay-mode'] || 'native',
    zero_rtt_handshake: Boolean(obj['reduce-rtt']),
  };
  const tls = parseMihomoTls(obj);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `TUIC-${config.server}`,
    type: 'tuic',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = { type: 'tuic', tag: node.name, server: c.server, server_port: Number(c.server_port), uuid: c.uuid };
  if (c.password) out.password = c.password;
  if (c.congestion_control) out.congestion_control = c.congestion_control;
  if (c.udp_relay_mode) out.udp_relay_mode = c.udp_relay_mode;
  if (c.zero_rtt_handshake) out.zero_rtt_handshake = true;
  const tls = buildSingBoxTls(c.tls);
  if (tls) out.tls = tls;
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = {
    name: node.name,
    type: 'tuic',
    server: c.server,
    port: Number(c.server_port),
    uuid: c.uuid,
    password: c.password || '',
    'congestion-controller': c.congestion_control || 'bbr',
    'udp-relay-mode': c.udp_relay_mode || 'native',
  };
  if (c.zero_rtt_handshake) out['reduce-rtt'] = true;
  applyMihomoTls(out, c.tls);
  return out;
}

export default { type: 'tuic', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
