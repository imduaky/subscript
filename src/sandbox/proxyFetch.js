/**
 * Proxy-capable guarded HTTP(S) fetcher supporting direct requests as well as
 * HTTP / HTTPS (`CONNECT`), SOCKS5 / SOCKS5h (RFC 1928 & RFC 1929 auth),
 * and SOCKS4 / SOCKS4a upstream proxies with zero external dependencies.
 *
 * Security model:
 * - Target URLs always enforce HTTP(S) scheme and SSRF protection (blocking loopback,
 *   local hostnames, and private/reserved IPs) on every redirect hop.
 * - Proxy URLs enforce SSRF private-IP checks for non-owner users unless
 *   `allowPrivateProxy` is explicitly granted (e.g. Owner user or env flag
 *   `SUBSCRIPT_ALLOW_USER_PRIVATE_PROXY=true`).
 */

import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import {
  assertSafePublicUrl,
  assertSafeTargetHostname,
  formatByteLimit,
  prepareRedirectHop,
  readFetchBodyWithLimit,
} from './ssrf.js';

const SUPPORTED_PROXY_PROTOCOLS = new Set([
  'http:',
  'https:',
  'socks:',
  'socks5:',
  'socks5h:',
  'socks4:',
  'socks4a:',
]);

/**
 * Validate and normalize an optional proxy URL string.
 * Enforces SSRF check on the proxy host unless `allowPrivateProxy` is true.
 */
export async function validateProxyUrl(rawProxyUrl, { allowPrivateProxy = false, resolveDns } = {}) {
  const cleaned = String(rawProxyUrl || '').trim();
  if (!cleaned) return null;

  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error('Invalid proxy URL format');
  }

  if (!SUPPORTED_PROXY_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(
      `Unsupported proxy protocol "${parsed.protocol}". Supported: http, https, socks5, socks5h, socks4, socks4a`,
    );
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) {
    throw new Error('Proxy URL must include a valid host');
  }

  const defaultPort =
    parsed.protocol === 'https:' ? 443 : parsed.protocol === 'http:' ? 8080 : 1080;
  const port = Number(parsed.port || defaultPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid proxy port: ${parsed.port}`);
  }

  if (!allowPrivateProxy) {
    // Reuse assertSafePublicUrl by mapping proxy scheme to http: for host/DNS check
    const checkUrl = `http://${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}/`;
    await assertSafePublicUrl(checkUrl, { resolveDns });
  }

  return {
    protocol: parsed.protocol,
    host,
    port,
    username: parsed.username ? decodeURIComponent(parsed.username) : '',
    password: parsed.password ? decodeURIComponent(parsed.password) : '',
  };
}

/**
 * Encode an IPv6 literal (including compressed `::` and IPv4-mapped tails) into a 16-byte buffer
 * for SOCKS5 ATYP 0x04 requests.
 */
function ipv6ToBuffer(ip) {
  let clean = String(ip || '').replace(/^\[|\]$/g, '').split('%')[0];
  // Handle IPv4-embedded suffix (e.g. ::ffff:192.0.2.1)
  const lastColon = clean.lastIndexOf(':');
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes('.')) {
    const v4Parts = clean.slice(lastColon + 1).split('.').map(Number);
    if (v4Parts.length === 4 && v4Parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      const hi = ((v4Parts[0] << 8) | v4Parts[1]).toString(16);
      const lo = ((v4Parts[2] << 8) | v4Parts[3]).toString(16);
      clean = `${clean.slice(0, lastColon)}:${hi}:${lo}`;
    }
  }
  const halves = clean.split('::');
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length > 1 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const fillCount = Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array(fillCount).fill('0'), ...right];
  if (groups.length !== 8) {
    throw new Error(`Invalid IPv6 address: ${ip}`);
  }
  const buf = Buffer.alloc(16);
  for (let i = 0; i < 8; i += 1) {
    buf.writeUInt16BE(parseInt(groups[i], 16) || 0, i * 2);
  }
  return buf;
}

function buildBasicProxyAuthHeader(proxy) {
  if (!proxy?.username && !proxy?.password) return '';
  const token = Buffer.from(`${proxy.username || ''}:${proxy.password || ''}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}

const SOCKS5_ERROR_REASONS = {
  0x01: 'general proxy server failure',
  0x02: 'connection not allowed by proxy ruleset',
  0x03: 'network unreachable',
  0x04: 'host unreachable',
  0x05: 'connection refused by destination',
  0x06: 'TTL expired',
  0x07: 'command not supported by proxy',
  0x08: 'address type not supported by proxy',
};

const SOCKS4_ERROR_REASONS = {
  0x5b: 'request rejected or failed',
  0x5c: 'client identd unreachable',
  0x5d: 'client user ID mismatch',
};

/**
 * Validate a subscription target URL.
 * When fetching through a proxy, external hostname DNS resolution is delegated to the proxy
 * (e.g. socks5h / HTTP CONNECT), while strictly blocking non-HTTP(S) schemes, local hostnames,
 * and literal private/reserved IPs.
 */
async function validateTargetUrl(rawUrl, { usingProxy = false, allowPrivateTarget = false, resolveDns } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Disallowed URL protocol: ${parsed.protocol}`);
  }
  if (allowPrivateTarget) {
    return parsed;
  }
  if (!usingProxy) {
    return assertSafePublicUrl(rawUrl, { resolveDns });
  }

  assertSafeTargetHostname(parsed.hostname);
  return parsed;
}

/**
 * Buffered socket reader that supports reading exact byte lengths or header terminators
 * while preserving any unread trailing bytes for subsequent HTTP/TLS protocol layers.
 */
function createSocketReader(socket, deadlineMs) {
  let buffer = Buffer.alloc(0);
  let closed = false;
  let error = null;
  let waiting = null;

  const wake = () => {
    if (!waiting) return;
    const w = waiting;
    waiting = null;
    w();
  };

  const onData = (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    wake();
  };
  const onEnd = () => {
    closed = true;
    wake();
  };
  const onError = (err) => {
    error = err;
    closed = true;
    wake();
  };

  socket.on('data', onData);
  socket.on('end', onEnd);
  socket.on('close', onEnd);
  socket.on('error', onError);

  const waitForData = () =>
    new Promise((resolve, reject) => {
      if (error) return reject(error);
      if (closed) return reject(new Error('Proxy connection closed unexpectedly'));
      const remaining = deadlineMs - Date.now();
      if (remaining <= 0) return reject(new Error('Proxy handshake timed out'));
      const timer = setTimeout(() => {
        waiting = null;
        reject(new Error('Proxy handshake timed out'));
      }, remaining);
      waiting = () => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      };
    });

  return {
    async readExact(n) {
      while (buffer.length < n) {
        if (error) throw error;
        if (closed) throw new Error('Proxy connection closed before completing handshake');
        await waitForData();
      }
      const slice = buffer.subarray(0, n);
      buffer = buffer.subarray(n);
      return slice;
    },
    async readUntil(markerBuf, maxLen = 16384) {
      while (true) {
        const idx = buffer.indexOf(markerBuf);
        if (idx !== -1) {
          const end = idx + markerBuf.length;
          const slice = buffer.subarray(0, end);
          buffer = buffer.subarray(end);
          return slice;
        }
        if (buffer.length > maxLen) {
          throw new Error('Proxy response header exceeded maximum size');
        }
        if (error) throw error;
        if (closed) throw new Error('Proxy connection closed before sending complete headers');
        await waitForData();
      }
    },
    detach() {
      socket.off('data', onData);
      socket.off('end', onEnd);
      socket.off('close', onEnd);
      socket.off('error', onError);
      if (buffer.length > 0) {
        socket.unshift(buffer);
        buffer = Buffer.alloc(0);
      }
    },
  };
}

function connectTcp(host, port, timeoutMs, useTls = false) {
  return new Promise((resolve, reject) => {
    const socket = useTls
      ? tls.connect({ host, port, servername: net.isIP(host) ? undefined : host })
      : net.connect({ host, port });

    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Connection to proxy ${host}:${port} timed out`));
    }, timeoutMs);

    const eventName = useTls ? 'secureConnect' : 'connect';
    socket.once(eventName, () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function writeAll(socket, data) {
  return new Promise((resolve, reject) => {
    socket.write(data, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

async function openSocks5Tunnel(proxy, targetHost, targetPort, deadlineMs) {
  const remaining = Math.max(1000, deadlineMs - Date.now());
  const socket = await connectTcp(proxy.host, proxy.port, remaining, false);
  const reader = createSocketReader(socket, deadlineMs);

  try {
    const hasAuth = Boolean(proxy.username || proxy.password);
    const methods = hasAuth ? [0x00, 0x02] : [0x00];
    await writeAll(socket, Buffer.from([0x05, methods.length, ...methods]));

    const greeting = await reader.readExact(2);
    if (greeting[0] !== 0x05) {
      throw new Error(`Invalid SOCKS5 greeting version: ${greeting[0]}`);
    }
    if (greeting[1] === 0xff) {
      throw new Error('SOCKS5 proxy rejected all authentication methods');
    }

    if (greeting[1] === 0x02) {
      const userBuf = Buffer.from(proxy.username || '', 'utf8');
      const passBuf = Buffer.from(proxy.password || '', 'utf8');
      if (userBuf.length > 255 || passBuf.length > 255) {
        throw new Error('SOCKS5 credentials exceed 255 bytes');
      }
      await writeAll(
        socket,
        Buffer.concat([Buffer.from([0x01, userBuf.length]), userBuf, Buffer.from([passBuf.length]), passBuf]),
      );
      const authResp = await reader.readExact(2);
      if (authResp[1] !== 0x00) {
        throw new Error('SOCKS5 authentication failed');
      }
    } else if (greeting[1] !== 0x00) {
      throw new Error(`Unsupported SOCKS5 auth method selected by server: ${greeting[1]}`);
    }

    // Build CONNECT request (ATYP 0x01 IPv4, 0x03 Domain, 0x04 IPv6)
    let addrPart;
    if (net.isIPv4(targetHost)) {
      addrPart = Buffer.from([0x01, ...targetHost.split('.').map(Number)]);
    } else if (net.isIPv6(targetHost)) {
      addrPart = Buffer.concat([Buffer.from([0x04]), ipv6ToBuffer(targetHost)]);
    } else {
      const hostBuf = Buffer.from(targetHost, 'utf8');
      if (hostBuf.length > 255) throw new Error('Target hostname exceeds 255 bytes for SOCKS5');
      addrPart = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
    }
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);
    await writeAll(socket, Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPart, portBuf]));

    const head = await reader.readExact(4);
    if (head[0] !== 0x05) {
      throw new Error('Unexpected SOCKS5 proxy response');
    }
    if (head[1] !== 0x00) {
      const reason = SOCKS5_ERROR_REASONS[head[1]] || `error code ${head[1]}`;
      throw new Error(`SOCKS5 proxy connection failed: ${reason}`);
    }

    const atyp = head[3];
    if (atyp === 0x01) {
      await reader.readExact(4 + 2);
    } else if (atyp === 0x04) {
      await reader.readExact(16 + 2);
    } else if (atyp === 0x03) {
      const lenBuf = await reader.readExact(1);
      await reader.readExact(lenBuf[0] + 2);
    } else {
      throw new Error(`Unsupported SOCKS5 bind address type: ${atyp}`);
    }

    reader.detach();
    return socket;
  } catch (err) {
    reader.detach();
    socket.destroy();
    throw err;
  }
}

async function openSocks4Tunnel(proxy, targetHost, targetPort, deadlineMs) {
  const remaining = Math.max(1000, deadlineMs - Date.now());
  const socket = await connectTcp(proxy.host, proxy.port, remaining, false);
  const reader = createSocketReader(socket, deadlineMs);

  try {
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);
    const userBuf = Buffer.from(proxy.username || '', 'utf8');

    let reqBuf;
    if (net.isIPv4(targetHost)) {
      const ipBuf = Buffer.from(targetHost.split('.').map(Number));
      reqBuf = Buffer.concat([Buffer.from([0x04, 0x01]), portBuf, ipBuf, userBuf, Buffer.from([0x00])]);
    } else {
      // SOCKS4a domain extension: IP = 0.0.0.1 + domain\0
      const hostBuf = Buffer.from(targetHost, 'utf8');
      reqBuf = Buffer.concat([
        Buffer.from([0x04, 0x01]),
        portBuf,
        Buffer.from([0x00, 0x00, 0x00, 0x01]),
        userBuf,
        Buffer.from([0x00]),
        hostBuf,
        Buffer.from([0x00]),
      ]);
    }

    await writeAll(socket, reqBuf);
    const resp = await reader.readExact(8);
    if (resp[1] !== 0x5a) {
      const reason = SOCKS4_ERROR_REASONS[resp[1]] || `status ${resp[1]}`;
      throw new Error(`SOCKS4 proxy connection failed: ${reason}`);
    }

    reader.detach();
    return socket;
  } catch (err) {
    reader.detach();
    socket.destroy();
    throw err;
  }
}

async function openHttpConnectTunnel(proxy, targetHost, targetPort, deadlineMs) {
  const remaining = Math.max(1000, deadlineMs - Date.now());
  const socket = await connectTcp(proxy.host, proxy.port, remaining, proxy.protocol === 'https:');
  const reader = createSocketReader(socket, deadlineMs);

  try {
    const authority = net.isIPv6(targetHost) ? `[${targetHost}]:${targetPort}` : `${targetHost}:${targetPort}`;
    const lines = [`CONNECT ${authority} HTTP/1.1`, `Host: ${authority}`, 'Proxy-Connection: Keep-Alive'];
    const authHeader = buildBasicProxyAuthHeader(proxy);
    if (authHeader) {
      lines.push(`Proxy-Authorization: ${authHeader}`);
    }
    lines.push('', '');
    await writeAll(socket, lines.join('\r\n'));

    const headerBuf = await reader.readUntil(Buffer.from('\r\n\r\n'));
    const statusLine = headerBuf.toString('utf8').split('\r\n')[0] || '';
    const match = /^HTTP\/\d\.\d\s+(\d{3})/.exec(statusLine);
    const code = match ? Number(match[1]) : 0;
    if (code < 200 || code >= 300) {
      throw new Error(`HTTP proxy CONNECT failed: ${statusLine || 'invalid response'}`);
    }

    reader.detach();
    return socket;
  } catch (err) {
    reader.detach();
    socket.destroy();
    throw err;
  }
}

function upgradeToTls(rawSocket, targetHost, timeoutMs) {
  return new Promise((resolve, reject) => {
    const tlsSocket = tls.connect({
      socket: rawSocket,
      servername: net.isIP(targetHost) ? undefined : targetHost,
    });
    const timer = setTimeout(() => {
      tlsSocket.destroy();
      reject(new Error(`TLS handshake timed out for ${targetHost}`));
    }, timeoutMs);
    tlsSocket.once('secureConnect', () => {
      clearTimeout(timer);
      resolve(tlsSocket);
    });
    tlsSocket.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function decompressBody(buf, encoding, maxBytes) {
  const enc = String(encoding || '').trim().toLowerCase();
  if (!enc || enc === 'identity') return buf;
  const opts = { maxOutputLength: maxBytes };
  try {
    if (enc === 'gzip' || enc === 'x-gzip') return zlib.gunzipSync(buf, opts);
    if (enc === 'deflate') return zlib.inflateSync(buf, opts);
    if (enc === 'br') return zlib.brotliDecompressSync(buf, opts);
  } catch (err) {
    if (err?.code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength/i.test(String(err?.message || ''))) {
      throw new Error(`Decompressed response body exceeds the ${formatByteLimit(maxBytes)} limit`);
    }
    throw err;
  }
  return buf;
}

function normalizeResponseHeaders(rawHeaders) {
  const out = {};
  if (!rawHeaders) return out;
  if (typeof rawHeaders.forEach === 'function') {
    rawHeaders.forEach((v, k) => {
      out[String(k).toLowerCase()] = String(v);
    });
    return out;
  }
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (v === undefined) continue;
    out[String(k).toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  return out;
}

async function performSingleHopOverProxy(targetUrl, proxy, { method, headers, body, timeoutMs, maxBytes }) {
  const deadlineMs = Date.now() + timeoutMs;
  const targetHost = targetUrl.hostname.replace(/^\[|\]$/g, '');
  const isHttpsTarget = targetUrl.protocol === 'https:';
  const targetPort = Number(targetUrl.port || (isHttpsTarget ? 443 : 80));

  const reqHeaders = {
    'accept-encoding': 'gzip, deflate, br',
    ...headers,
  };

  // HTTP proxy forwarding plain HTTP requests (no CONNECT tunnel needed)
  if ((proxy.protocol === 'http:' || proxy.protocol === 'https:') && !isHttpsTarget) {
    const proxyHeaders = { ...reqHeaders, host: targetUrl.host };
    const authHeader = buildBasicProxyAuthHeader(proxy);
    if (authHeader) {
      proxyHeaders['proxy-authorization'] = authHeader;
    }
    const mod = proxy.protocol === 'https:' ? https : http;
    const reqOptions = {
      host: proxy.host,
      port: proxy.port,
      method,
      path: targetUrl.toString(),
      headers: proxyHeaders,
      timeout: timeoutMs,
      ...(proxy.protocol === 'https:' && !net.isIP(proxy.host) ? { servername: proxy.host } : {}),
    };
    return new Promise((resolve, reject) => {
      const req = mod.request(
        reqOptions,
        (res) => collectNodeHttpResponse(res, maxBytes, resolve, reject),
      );
      req.on('timeout', () => {
        req.destroy(new Error(`Proxy HTTP request timed out after ${timeoutMs}ms`));
      });
      req.on('error', reject);
      if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
        req.write(body);
      }
      req.end();
    });
  }

  // Establish raw tunnel socket via HTTP CONNECT / SOCKS5 / SOCKS4
  let tunnelSocket;
  if (proxy.protocol === 'http:' || proxy.protocol === 'https:') {
    tunnelSocket = await openHttpConnectTunnel(proxy, targetHost, targetPort, deadlineMs);
  } else if (proxy.protocol === 'socks4:' || proxy.protocol === 'socks4a:') {
    tunnelSocket = await openSocks4Tunnel(proxy, targetHost, targetPort, deadlineMs);
  } else {
    tunnelSocket = await openSocks5Tunnel(proxy, targetHost, targetPort, deadlineMs);
  }

  let transportSocket = tunnelSocket;
  if (isHttpsTarget) {
    try {
      transportSocket = await upgradeToTls(tunnelSocket, targetHost, Math.max(1000, deadlineMs - Date.now()));
    } catch (err) {
      tunnelSocket.destroy();
      throw err;
    }
  }

  const mod = isHttpsTarget ? https : http;
  const remaining = Math.max(1000, deadlineMs - Date.now());
  return new Promise((resolve, reject) => {
    const req = mod.request(
      {
        hostname: targetHost,
        port: targetPort,
        method,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        headers: { host: targetUrl.host, ...reqHeaders },
        agent: false,
        createConnection: () => transportSocket,
        timeout: remaining,
      },
      (res) => collectNodeHttpResponse(res, maxBytes, resolve, reject),
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Request via proxy timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
      req.write(body);
    }
    req.end();
  });
}

function collectNodeHttpResponse(res, maxBytes, resolve, reject) {
  const chunks = [];
  let total = 0;
  res.on('data', (chunk) => {
    total += chunk.length;
    if (total > maxBytes) {
      res.destroy(new Error(`Response body exceeds the ${formatByteLimit(maxBytes)} limit`));
      return;
    }
    chunks.push(chunk);
  });
  res.on('error', reject);
  res.on('end', () => {
    try {
      const rawBuf = Buffer.concat(chunks);
      const headers = normalizeResponseHeaders(res.headers);
      const finalBuf = decompressBody(rawBuf, headers['content-encoding'], maxBytes);
      if (finalBuf.byteLength > maxBytes) {
        return reject(new Error(`Decompressed response body exceeds the ${formatByteLimit(maxBytes)} limit`));
      }
      resolve({
        status: Number(res.statusCode || 0),
        statusText: String(res.statusMessage || ''),
        ok: res.statusCode >= 200 && res.statusCode < 300,
        headers,
        text: finalBuf.toString('utf8'),
      });
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Fetch remote text directly or through an optional HTTP/HTTPS/SOCKS4/SOCKS5 proxy,
 * returning full response metadata (`status`, `statusText`, `ok`, `url`, `headers`, `text`).
 *
 * @param {string} rawUrl
 * @param {{
 *   proxyUrl?: string,
 *   allowPrivateProxy?: boolean,
 *   allowPrivateTarget?: boolean,
 *   method?: string,
 *   headers?: Record<string, string>,
 *   userAgent?: string,
 *   body?: string,
 *   timeoutMs?: number,
 *   maxRedirects?: number,
 *   maxBytes?: number,
 *   resolveDns?: Function,
 * }} [options]
 */
export async function fetchSubscriptionText(rawUrl, options = {}) {
  const maxRedirects = options.maxRedirects ?? 5;
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024; // 5 MiB cap for large subscriptions
  const timeoutMs = Math.min(Number(options.timeoutMs || 20000), 60000);
  let method = (options.method || 'GET').toUpperCase();
  let body = options.body;

  let headers = {};
  for (const [k, v] of Object.entries(options.headers || {})) {
    if (v !== undefined && v !== null && String(k).trim()) {
      headers[String(k).toLowerCase()] = String(v);
    }
  }
  if (options.userAgent && !headers['user-agent']) {
    headers['user-agent'] = String(options.userAgent);
  }

  const proxy = await validateProxyUrl(options.proxyUrl, {
    allowPrivateProxy: Boolean(options.allowPrivateProxy),
    resolveDns: options.resolveDns,
  });

  let currentUrl = String(rawUrl || '').trim();
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const parsedTarget = await validateTargetUrl(currentUrl, {
      usingProxy: Boolean(proxy),
      allowPrivateTarget: Boolean(options.allowPrivateTarget),
      resolveDns: options.resolveDns,
    });

    let hopRes;
    if (proxy) {
      hopRes = await performSingleHopOverProxy(parsedTarget, proxy, {
        method,
        headers,
        body,
        timeoutMs,
        maxBytes,
      });
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(currentUrl, {
          method,
          headers,
          body: method === 'GET' || method === 'HEAD' ? undefined : body,
          redirect: 'manual',
          signal: controller.signal,
        });
        const respHeaders = normalizeResponseHeaders(res.headers);
        if (res.status >= 300 && res.status < 400 && respHeaders.location) {
          try {
            await res.body?.cancel();
          } catch {
            // ignore
          }
          hopRes = {
            status: res.status,
            statusText: res.statusText || '',
            ok: res.ok,
            headers: respHeaders,
            text: '',
          };
        } else {
          const text = await readFetchBodyWithLimit(res, maxBytes, controller);
          hopRes = {
            status: res.status,
            statusText: res.statusText || '',
            ok: res.ok,
            headers: respHeaders,
            text,
          };
        }
      } finally {
        clearTimeout(timer);
      }
    }

    if (hopRes.status >= 300 && hopRes.status < 400 && hopRes.headers.location) {
      if (hop === maxRedirects) {
        throw new Error('Too many HTTP redirects');
      }
      const redirected = prepareRedirectHop(
        hopRes.status,
        method,
        headers,
        body,
        currentUrl,
        hopRes.headers.location,
      );
      currentUrl = redirected.nextUrl;
      method = redirected.nextMethod;
      headers = redirected.nextHeaders;
      body = redirected.nextBody;
      continue;
    }

    return {
      status: hopRes.status,
      statusText: hopRes.statusText,
      ok: hopRes.ok,
      url: currentUrl,
      headers: hopRes.headers,
      text: hopRes.text,
    };
  }

  throw new Error('Failed to fetch subscription URL');
}
