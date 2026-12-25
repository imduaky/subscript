import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';
import { buildSingBoxTransport, parseSingBoxTransport, applyMihomoTransport, parseMihomoTransport, MIHOMO_TRANSPORT_KEYS } from '../common/transport.js';
import { buildSingBoxMux, parseSingBoxMux, buildMihomoSmux, parseMihomoSmux } from '../common/mux.js';

const spec = {
  type: 'trojan',
  label: 'Trojan',
  category: 'proxy',
  supportsMux: true,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: true,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'password', type: 'password', required: true, grid: 6 },
    { key: 'network', type: 'select', defaultValue: '', options: ['', 'tcp', 'udp'], grid: 6 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'server', 'server_port', 'password', 'network', 'tls', 'transport', 'multiplex'];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    password: obj.password || '',
    network: obj.network || '',
  };
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const transport = parseSingBoxTransport(obj.transport);
  if (transport) config.transport = transport;
  const mux = parseSingBoxMux(obj.multiplex);
  if (mux) config.multiplex = mux;

  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `Trojan-${config.server}`,
    type: 'trojan',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'server', 'port', 'password', 'udp', 'smux', ...MIHOMO_TLS_KEYS, ...MIHOMO_TRANSPORT_KEYS];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    password: obj.password || '',
  };
  if (obj.udp === false) config.network = 'tcp';
  const tls = parseMihomoTls(obj, { implicitTls: true });
  if (tls) config.tls = tls;
  const transport = parseMihomoTransport(obj);
  if (transport) config.transport = transport;
  const mux = parseMihomoSmux(obj.smux);
  if (mux) config.multiplex = mux;

  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `Trojan-${config.server}`,
    type: 'trojan',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const out = {
    type: 'trojan',
    tag: node.name,
    server: c.server,
    server_port: Number(c.server_port),
    password: c.password,
  };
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
  const out = {
    name: node.name,
    type: 'trojan',
    server: c.server,
    port: Number(c.server_port),
    password: c.password,
    udp: c.network !== 'tcp',
  };
  applyMihomoTls(out, c.tls, { sniField: 'sni', emitTlsFlag: false, supportsReality: true });
  applyMihomoTransport(out, c.transport, { tlsEnabled: true, allowedNetworks: ['ws', 'grpc'] });
  const smux = buildMihomoSmux(c.multiplex);
  if (smux) out.smux = smux;
  return out;
}

export default { type: 'trojan', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
