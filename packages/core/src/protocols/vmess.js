import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';
import { buildSingBoxTransport, parseSingBoxTransport, applyMihomoTransport, parseMihomoTransport, MIHOMO_TRANSPORT_KEYS } from '../common/transport.js';
import { buildSingBoxMux, parseSingBoxMux, buildMihomoSmux, parseMihomoSmux } from '../common/mux.js';

export const VMESS_SECURITIES = ['auto', 'none', 'zero', 'aes-128-gcm', 'chacha20-poly1305', 'aes-128-ctr'];

const spec = {
  type: 'vmess',
  label: 'VMess',
  category: 'proxy',
  supportsMux: true,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: true,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'uuid', type: 'password', required: true, grid: 6 },
    { key: 'security', type: 'select', defaultValue: 'auto', options: VMESS_SECURITIES, grid: 3 },
    { key: 'alter_id', type: 'number', defaultValue: 0, grid: 3 },
    { key: 'global_padding', type: 'boolean', defaultValue: false, grid: 4 },
    { key: 'authenticated_length', type: 'boolean', defaultValue: false, grid: 4 },
    { key: 'packet_encoding', type: 'select', defaultValue: '', options: ['', 'packetaddr', 'xudp'], grid: 4 },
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
    'security',
    'alter_id',
    'global_padding',
    'authenticated_length',
    'packet_encoding',
    'network',
    'tls',
    'transport',
    'multiplex',
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    uuid: obj.uuid || '',
    security: obj.security || 'auto',
    alter_id: Number(obj.alter_id || 0),
    global_padding: Boolean(obj.global_padding),
    authenticated_length: Boolean(obj.authenticated_length),
    packet_encoding: obj.packet_encoding || '',
  };
  if (obj.network) config.network = obj.network;
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const transport = parseSingBoxTransport(obj.transport);
  if (transport) config.transport = transport;
  const mux = parseSingBoxMux(obj.multiplex);
  if (mux) config.multiplex = mux;

  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `VMess-${config.server}`,
    type: 'vmess',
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
    'uuid',
    'alterId',
    'cipher',
    'global-padding',
    'authenticated-length',
    'packet-encoding',
    'udp',
    'smux',
    ...MIHOMO_TLS_KEYS,
    ...MIHOMO_TRANSPORT_KEYS,
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    uuid: obj.uuid || '',
    alter_id: Number(obj.alterId || 0),
    security: obj.cipher || 'auto',
    global_padding: Boolean(obj['global-padding']),
    authenticated_length: Boolean(obj['authenticated-length']),
    packet_encoding: obj['packet-encoding'] || '',
  };
  if (obj.udp === false) config.network = 'tcp';
  const tls = parseMihomoTls(obj, { implicitTls: false });
  if (tls) config.tls = tls;
  const transport = parseMihomoTransport(obj);
  if (transport) config.transport = transport;
  const mux = parseMihomoSmux(obj.smux);
  if (mux) config.multiplex = mux;

  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `VMess-${config.server}`,
    type: 'vmess',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const out = {
    type: 'vmess',
    tag: node.name,
    server: c.server,
    server_port: Number(c.server_port),
    uuid: c.uuid,
    security: c.security || 'auto',
    alter_id: Number(c.alter_id || 0),
  };
  if (c.global_padding) out.global_padding = true;
  if (c.authenticated_length) out.authenticated_length = true;
  if (c.packet_encoding) out.packet_encoding = c.packet_encoding;
  if (c.network) out.network = c.network;
  const tls = buildSingBoxTls(c.tls, { version: ctx?.version });
  if (tls) out.tls = tls;
  const transport = buildSingBoxTransport(c.transport);
  if (transport) out.transport = transport;
  const mux = buildSingBoxMux(c.multiplex);
  if (mux) out.multiplex = mux;
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const cipher = !c.security || c.security === 'aes-128-ctr' ? 'auto' : c.security;
  const out = {
    name: node.name,
    type: 'vmess',
    server: c.server,
    port: Number(c.server_port),
    uuid: c.uuid,
    alterId: Number(c.alter_id || 0),
    cipher,
    udp: c.network !== 'tcp',
  };
  if (c.global_padding) out['global-padding'] = true;
  if (c.authenticated_length) out['authenticated-length'] = true;
  if (c.packet_encoding) out['packet-encoding'] = c.packet_encoding;
  applyMihomoTls(out, c.tls, { sniField: 'servername', emitTlsFlag: true, supportsReality: false });
  applyMihomoTransport(out, c.transport, { tlsEnabled: Boolean(c.tls?.enabled) });
  const smux = buildMihomoSmux(c.multiplex);
  if (smux) out.smux = smux;
  return out;
}

export default { type: 'vmess', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
