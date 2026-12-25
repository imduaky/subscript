import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';
import { buildSingBoxTransport, parseSingBoxTransport, applyMihomoTransport, parseMihomoTransport, MIHOMO_TRANSPORT_KEYS } from '../common/transport.js';
import { buildSingBoxMux, buildMihomoSmux, parseMihomoSmux } from '../common/mux.js';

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
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'uuid', 'flow', 'packet_encoding', 'tls', 'transport', 'multiplex'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    uuid: obj.uuid || '',
    flow: obj.flow || '',
    packet_encoding: obj.packet_encoding || 'xudp',
  };
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const transport = parseSingBoxTransport(obj.transport);
  if (transport) config.transport = transport;
  if (obj.multiplex?.enabled) config.multiplex = structuredClone(obj.multiplex);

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
    packet_encoding: obj['packet-encoding'] || 'xudp',
  };
  const tls = parseMihomoTls(obj);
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

function toSingBox(node) {
  const c = node.config || {};
  const out = {
    type: 'vless',
    tag: node.name,
    server: c.server,
    server_port: Number(c.server_port),
    uuid: c.uuid,
  };
  if (c.flow) out.flow = c.flow;
  if (c.packet_encoding) out.packet_encoding = c.packet_encoding;
  const tls = buildSingBoxTls(c.tls);
  if (tls) out.tls = tls;
  const transport = buildSingBoxTransport(c.transport);
  if (transport) out.transport = transport;
  const mux = buildSingBoxMux(c.multiplex);
  if (mux) out.multiplex = mux;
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
    udp: true,
  };
  if (c.flow) out.flow = c.flow;
  if (c.packet_encoding) out['packet-encoding'] = c.packet_encoding;
  applyMihomoTls(out, c.tls);
  applyMihomoTransport(out, c.transport);
  const smux = buildMihomoSmux(c.multiplex);
  if (smux) out.smux = smux;
  return out;
}

export default { type: 'vless', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
