import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';
import { buildSingBoxTransport, parseSingBoxTransport, applyMihomoTransport, parseMihomoTransport, MIHOMO_TRANSPORT_KEYS } from '../common/transport.js';
import { buildSingBoxMux, parseSingBoxMux, buildMihomoSmux, parseMihomoSmux } from '../common/mux.js';

const spec = {
  type: 'vless',
  label: 'VLESS',
  category: 'proxy',
  supportsMux: true,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: true,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'uuid', type: 'password', required: true, grid: 6 },
    { key: 'flow', type: 'select', defaultValue: '', options: ['', 'xtls-rprx-vision'], grid: 3 },
    { key: 'packet_encoding', type: 'select', defaultValue: 'xudp', options: ['', 'packetaddr', 'xudp'], grid: 3 },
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
    'flow',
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
    flow: obj.flow || '',
    // Preserve explicit "" as disabled rather than falling back to Sing-box's default 'xudp'
    packet_encoding: obj.packet_encoding !== undefined && obj.packet_encoding !== null
      ? String(obj.packet_encoding)
      : 'xudp',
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
    name: obj.tag || `VLESS-${config.server}`,
    type: 'vless',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'server', 'port', 'uuid', 'flow', 'packet-encoding', 'udp', 'smux', ...MIHOMO_TLS_KEYS, ...MIHOMO_TRANSPORT_KEYS];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    uuid: obj.uuid || '',
    flow: obj.flow || '',
    // In Mihomo, omitted packet-encoding means raw UDP ("")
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
    name: obj.name || `VLESS-${config.server}`,
    type: 'vless',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const out = {
    type: 'vless',
    tag: node.name,
    server: c.server,
    server_port: Number(c.server_port),
    uuid: c.uuid,
  };
  if (c.flow) out.flow = c.flow;
  if (c.packet_encoding !== undefined && c.packet_encoding !== null) {
    out.packet_encoding = c.packet_encoding;
  }
  if (c.network) out.network = c.network;
  const tls = buildSingBoxTls(c.tls, { version: ctx?.version });
  if (tls) out.tls = tls;
  const transport = buildSingBoxTransport(c.transport);
  if (transport) out.transport = transport;
  // Sing-box rejects multiplex when flow (e.g. xtls-rprx-vision) is enabled
  if (!c.flow) {
    const mux = buildSingBoxMux(c.multiplex);
    if (mux) out.multiplex = mux;
  }
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = {
    name: node.name,
    type: 'vless',
    server: c.server,
    port: Number(c.server_port),
    uuid: c.uuid,
    udp: c.network !== 'tcp',
  };
  if (c.flow) out.flow = c.flow;
  if (c.packet_encoding) out['packet-encoding'] = c.packet_encoding;
  applyMihomoTls(out, c.tls, { sniField: 'servername', emitTlsFlag: true, supportsReality: true });
  applyMihomoTransport(out, c.transport, { tlsEnabled: Boolean(c.tls?.enabled) });
  // Mihomo also rejects smux when flow (e.g. xtls-rprx-vision) is enabled
  if (!c.flow) {
    const smux = buildMihomoSmux(c.multiplex);
    if (smux) out.smux = smux;
  }
  return out;
}

export default { type: 'vless', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
