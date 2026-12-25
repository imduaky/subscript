/**
 * Shared Transport (ws, grpc, http, httpupgrade, quic) conversion & parsing module.
 */

export const TRANSPORT_TYPES = ['', 'ws', 'grpc', 'http', 'httpupgrade', 'quic'];

export function buildSingBoxTransport(transport) {
  if (!transport || !transport.type) return undefined;
  const out = { type: transport.type };
  if (transport.type === 'ws' || transport.type === 'httpupgrade') {
    if (transport.path) out.path = transport.path;
    if (transport.host) out.headers = { Host: transport.host };
  } else if (transport.type === 'grpc') {
    if (transport.service_name) out.service_name = transport.service_name;
  } else if (transport.type === 'http') {
    if (transport.path) out.path = transport.path;
    if (transport.host) out.host = [transport.host];
  }
  return out;
}

export function parseSingBoxTransport(raw) {
  if (!raw || !raw.type) return undefined;
  return {
    type: raw.type,
    path: raw.path || '',
    host: raw.headers?.Host || (Array.isArray(raw.host) ? raw.host[0] : raw.host) || '',
    service_name: raw.service_name || '',
  };
}

export function applyMihomoTransport(out, transport) {
  if (!transport || !transport.type) return;
  out.network = transport.type;
  if (transport.type === 'ws') {
    out['ws-opts'] = {
      path: transport.path || '/',
      ...(transport.host ? { headers: { Host: transport.host } } : {}),
    };
  } else if (transport.type === 'grpc') {
    out['grpc-opts'] = {
      'grpc-service-name': transport.service_name || '',
    };
  } else if (transport.type === 'http') {
    out['http-opts'] = {
      path: [transport.path || '/'],
      ...(transport.host ? { headers: { Host: [transport.host] } } : {}),
    };
  }
}

export function parseMihomoTransport(obj) {
  if (!obj.network || obj.network === 'tcp') return undefined;
  const wsOpts = obj['ws-opts'] || {};
  const grpcOpts = obj['grpc-opts'] || {};
  const httpOpts = obj['http-opts'] || {};
  return {
    type: obj.network,
    path: wsOpts.path || (Array.isArray(httpOpts.path) ? httpOpts.path[0] : httpOpts.path) || '',
    host:
      wsOpts.headers?.Host ||
      (Array.isArray(httpOpts.headers?.Host) ? httpOpts.headers.Host[0] : httpOpts.headers?.Host) ||
      '',
    service_name: grpcOpts['grpc-service-name'] || '',
  };
}

export const MIHOMO_TRANSPORT_KEYS = ['network', 'ws-opts', 'grpc-opts', 'http-opts'];
