/**
 * Shared Transport (ws, grpc, http, h2, httpupgrade, xhttp, quic) conversion & parsing module.
 *
 * Key platform differences handled cleanly:
 * - Sing-box `httpupgrade` uses a dedicated top-level string `host` field (NOT `headers.Host`).
 * - Mihomo has NO `network: httpupgrade`; it uses `network: ws` with `ws-opts['v2ray-http-upgrade']: true`.
 * - Mihomo separates `network: h2` (`h2-opts`) from `network: http` (`http-opts`), and supports `network: xhttp` (`xhttp-opts`).
 * - Mihomo does NOT support `network: quic` on VMess/VLESS/Trojan.
 */

export const TRANSPORT_TYPES = ['', 'ws', 'grpc', 'http', 'h2', 'httpupgrade', 'xhttp', 'quic'];

function getHeaderCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== 'object') return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

function omitHeaderCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== 'object') return {};
  const target = name.toLowerCase();
  const out = {};
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== target) out[k] = v;
  }
  return out;
}

export function buildSingBoxTransport(transport) {
  if (!transport || !transport.type) return undefined;
  // Sing-box uses `type: 'http'` for both HTTP/1.1 & HTTP/2 (when TLS is enabled); `xhttp` is not a Sing-box V2Ray transport
  if (transport.type === 'xhttp') return undefined;
  const sbType = transport.type === 'h2' ? 'http' : transport.type;
  const out = { type: sbType };

  if (sbType === 'ws') {
    if (transport.path) out.path = transport.path;
    const headers = { ...(transport.headers || {}) };
    if (transport.host && !getHeaderCaseInsensitive(headers, 'host')) {
      headers.Host = transport.host;
    }
    if (Object.keys(headers).length > 0) out.headers = headers;
    if (transport.max_early_data) out.max_early_data = Number(transport.max_early_data);
    if (transport.early_data_header_name) {
      out.early_data_header_name = transport.early_data_header_name;
    }
  } else if (sbType === 'httpupgrade') {
    // Sing-box `V2RayHTTPUpgradeOptions` has a dedicated top-level `host` string field
    if (transport.host) out.host = Array.isArray(transport.host) ? transport.host[0] : transport.host;
    if (transport.path) out.path = transport.path;
    if (transport.headers && Object.keys(transport.headers).length > 0) {
      out.headers = { ...transport.headers };
    }
  } else if (sbType === 'grpc') {
    if (transport.service_name) out.service_name = transport.service_name;
    if (transport.idle_timeout) out.idle_timeout = transport.idle_timeout;
    if (transport.ping_timeout) out.ping_timeout = transport.ping_timeout;
    if (transport.permit_without_stream) out.permit_without_stream = true;
  } else if (sbType === 'http') {
    if (transport.hosts && Array.isArray(transport.hosts) && transport.hosts.length > 0) {
      out.host = transport.hosts;
    } else if (transport.host) {
      out.host = Array.isArray(transport.host) ? transport.host : [transport.host];
    }
    if (transport.path) out.path = transport.path;
    if (transport.method) out.method = transport.method;
    if (transport.headers && Object.keys(transport.headers).length > 0) {
      out.headers = { ...transport.headers };
    }
    if (transport.idle_timeout) out.idle_timeout = transport.idle_timeout;
    if (transport.ping_timeout) out.ping_timeout = transport.ping_timeout;
  }

  return out;
}

export function parseSingBoxTransport(raw) {
  if (!raw || !raw.type) return undefined;
  const headerHost = getHeaderCaseInsensitive(raw.headers, 'host');
  const hostsArr = Array.isArray(raw.host)
    ? raw.host.map(String).filter(Boolean)
    : raw.host
      ? [String(raw.host)]
      : [];

  const parsed = {
    type: raw.type,
    path: raw.path || '',
    host:
      (Array.isArray(headerHost) ? headerHost[0] : headerHost) ||
      hostsArr[0] ||
      '',
    service_name: raw.service_name || '',
  };

  if (hostsArr.length > 1) parsed.hosts = hostsArr;
  if (raw.headers && typeof raw.headers === 'object') {
    const extra = raw.type === 'ws' ? omitHeaderCaseInsensitive(raw.headers, 'host') : { ...raw.headers };
    if (Object.keys(extra).length > 0) parsed.headers = extra;
  }
  if (raw.max_early_data) parsed.max_early_data = Number(raw.max_early_data);
  if (raw.early_data_header_name) parsed.early_data_header_name = raw.early_data_header_name;
  if (raw.method) parsed.method = raw.method;
  if (raw.idle_timeout) parsed.idle_timeout = raw.idle_timeout;
  if (raw.ping_timeout) parsed.ping_timeout = raw.ping_timeout;
  if (raw.permit_without_stream) parsed.permit_without_stream = true;

  return parsed;
}

/**
 * Apply canonical transport settings to a Mihomo proxy object.
 *
 * @param {object} out
 * @param {object} transport
 * @param {{ tlsEnabled?: boolean, allowedNetworks?: string[] }} [opts]
 */
export function applyMihomoTransport(out, transport, opts = {}) {
  if (!transport || !transport.type) return;
  const { tlsEnabled = false, allowedNetworks = null } = opts;

  // Mihomo does not support `network: quic` on VMess/VLESS/Trojan
  if (transport.type === 'quic') return;

  // Determine Mihomo network type:
  // - `httpupgrade` -> `ws` + `ws-opts['v2ray-http-upgrade']: true`
  // - `http` with TLS -> `h2` (`h2-opts`), unless `http` method/http-opts explicitly intended without TLS
  let mhNetwork = transport.type;
  if (transport.type === 'httpupgrade') mhNetwork = 'ws';
  else if (transport.type === 'http' && tlsEnabled && !transport.method) mhNetwork = 'h2';

  if (Array.isArray(allowedNetworks) && !allowedNetworks.includes(mhNetwork)) {
    return;
  }

  out.network = mhNetwork;

  if (transport.type === 'ws' || transport.type === 'httpupgrade') {
    const wsOpts = {
      path: transport.path || '/',
    };
    const headers = { ...(transport.headers || {}) };
    if (transport.host && !getHeaderCaseInsensitive(headers, 'host')) {
      headers.Host = transport.host;
    }
    if (Object.keys(headers).length > 0) wsOpts.headers = headers;
    if (transport.type === 'httpupgrade') {
      wsOpts['v2ray-http-upgrade'] = true;
      if (transport.v2ray_http_upgrade_fast_open) {
        wsOpts['v2ray-http-upgrade-fast-open'] = true;
      }
    }
    if (transport.max_early_data) wsOpts['max-early-data'] = Number(transport.max_early_data);
    if (transport.early_data_header_name) {
      wsOpts['early-data-header-name'] = transport.early_data_header_name;
    }
    out['ws-opts'] = wsOpts;
  } else if (mhNetwork === 'grpc') {
    const grpcOpts = {
      'grpc-service-name': transport.service_name || '',
    };
    if (transport.grpc_user_agent) grpcOpts['grpc-user-agent'] = transport.grpc_user_agent;
    if (transport.ping_interval) grpcOpts['ping-interval'] = transport.ping_interval;
    out['grpc-opts'] = grpcOpts;
  } else if (mhNetwork === 'h2') {
    const h2Opts = {
      path: transport.path || '/',
    };
    const hosts =
      Array.isArray(transport.hosts) && transport.hosts.length > 0
        ? transport.hosts
        : transport.host
          ? [transport.host]
          : [];
    if (hosts.length > 0) h2Opts.host = hosts;
    out['h2-opts'] = h2Opts;
  } else if (mhNetwork === 'http') {
    const httpOpts = {
      path: Array.isArray(transport.paths) && transport.paths.length > 0
        ? transport.paths
        : [transport.path || '/'],
    };
    if (transport.method) httpOpts.method = transport.method;
    const headers = {};
    for (const [k, v] of Object.entries(transport.headers || {})) {
      headers[k] = Array.isArray(v) ? v : [String(v)];
    }
    if (transport.host && !getHeaderCaseInsensitive(headers, 'host')) {
      headers.Host = [transport.host];
    }
    if (Object.keys(headers).length > 0) httpOpts.headers = headers;
    out['http-opts'] = httpOpts;
  } else if (mhNetwork === 'xhttp') {
    const xhttpOpts = { ...(transport.xhttp_opts || {}) };
    if (transport.path) xhttpOpts.path = transport.path;
    if (transport.host) xhttpOpts.host = transport.host;
    out['xhttp-opts'] = xhttpOpts;
  }
}

export function parseMihomoTransport(obj) {
  if (!obj.network || obj.network === 'tcp') return undefined;
  const net = String(obj.network).toLowerCase();
  const wsOpts = obj['ws-opts'] || {};
  const grpcOpts = obj['grpc-opts'] || {};
  const httpOpts = obj['http-opts'] || {};
  const h2Opts = obj['h2-opts'] || {};
  const xhttpOpts = obj['xhttp-opts'] || {};

  if (net === 'ws') {
    const isHttpUpgrade = Boolean(wsOpts['v2ray-http-upgrade']);
    const hostHeader = getHeaderCaseInsensitive(wsOpts.headers, 'host');
    const extraHeaders = omitHeaderCaseInsensitive(wsOpts.headers, 'host');
    const parsed = {
      type: isHttpUpgrade ? 'httpupgrade' : 'ws',
      path: wsOpts.path || '',
      host: Array.isArray(hostHeader) ? hostHeader[0] || '' : hostHeader || '',
      service_name: '',
    };
    if (Object.keys(extraHeaders).length > 0) parsed.headers = extraHeaders;
    if (wsOpts['v2ray-http-upgrade-fast-open']) parsed.v2ray_http_upgrade_fast_open = true;
    if (wsOpts['max-early-data']) parsed.max_early_data = Number(wsOpts['max-early-data']);
    if (wsOpts['early-data-header-name']) {
      parsed.early_data_header_name = wsOpts['early-data-header-name'];
    }
    return parsed;
  }

  if (net === 'grpc') {
    const parsed = {
      type: 'grpc',
      path: '',
      host: '',
      service_name: grpcOpts['grpc-service-name'] || '',
    };
    if (grpcOpts['grpc-user-agent']) parsed.grpc_user_agent = grpcOpts['grpc-user-agent'];
    if (grpcOpts['ping-interval']) parsed.ping_interval = grpcOpts['ping-interval'];
    return parsed;
  }

  if (net === 'h2') {
    const hosts = Array.isArray(h2Opts.host)
      ? h2Opts.host.map(String).filter(Boolean)
      : h2Opts.host
        ? [String(h2Opts.host)]
        : [];
    const parsed = {
      type: 'h2',
      path: h2Opts.path || '',
      host: hosts[0] || '',
      service_name: '',
    };
    if (hosts.length > 1) parsed.hosts = hosts;
    return parsed;
  }

  if (net === 'http') {
    const paths = Array.isArray(httpOpts.path)
      ? httpOpts.path.map(String).filter(Boolean)
      : httpOpts.path
        ? [String(httpOpts.path)]
        : [];
    const hostHeader = getHeaderCaseInsensitive(httpOpts.headers, 'host');
    const extraHeaders = omitHeaderCaseInsensitive(httpOpts.headers, 'host');
    const parsed = {
      type: 'http',
      path: paths[0] || '',
      host: Array.isArray(hostHeader) ? hostHeader[0] || '' : hostHeader || '',
      service_name: '',
    };
    if (paths.length > 1) parsed.paths = paths;
    if (httpOpts.method) parsed.method = httpOpts.method;
    if (Object.keys(extraHeaders).length > 0) parsed.headers = extraHeaders;
    return parsed;
  }

  if (net === 'xhttp') {
    return {
      type: 'xhttp',
      path: xhttpOpts.path || '',
      host: xhttpOpts.host || '',
      service_name: '',
      xhttp_opts: structuredClone(xhttpOpts),
    };
  }

  return {
    type: net,
    path: '',
    host: '',
    service_name: '',
  };
}

export const MIHOMO_TRANSPORT_KEYS = [
  'network',
  'ws-opts',
  'grpc-opts',
  'http-opts',
  'h2-opts',
  'xhttp-opts',
];
