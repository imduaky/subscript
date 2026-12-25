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
import { assertSafePublicUrl, isPrivateOrReservedIp } from './ssrf.js';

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
    throw new Error(`Invalid proxy URL: ${cleaned}`);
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
    path: parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '',
    username: parsed.username ? decodeURIComponent(parsed.username) : '',
    password: parsed.password ? decodeURIComponent(parsed.password) : '',
    raw: cleaned,
  };
}

/**
 * Validate a subscription target URL.
 * When fetching through a proxy, DNS resolution is delegated to the proxy (e.g. socks5h / HTTP CONNECT),
 * so we still strictly reject non-HTTP(S) schemes, local hostnames, and literal private/reserved IPs.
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

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(`Blocked access to local/internal host: ${hostname}`);
  }
  if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
    throw new Error(`Blocked request to private or reserved IP: ${hostname}`);
  }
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
      throw new Error(`Invalid SOCKS5 reply version: ${head[0]}`);
    }
    if (head[1] !== 0x00) {
      throw new Error(`SOCKS5 CONNECT failed with reply code 0x${head[1].toString(16)}`);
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
      throw new Error(`SOCKS4 CONNECT failed with status 0x${resp[1].toString(16)}`);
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
    if (proxy.username || proxy.password) {
      const token = Buffer.from(`${proxy.username}:${proxy.password}`, 'utf8').toString('base64');
      lines.push(`Proxy-Authorization: Basic ${token}`);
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

function decompressBody(buf, encoding) {
  const enc = String(encoding || '').trim().toLowerCase();
  if (!enc || enc === 'identity') return buf;
  if (enc === 'gzip' || enc === 'x-gzip') return zlib.gunzipSync(buf);
  if (enc === 'deflate') return zlib.inflateSync(buf);
  if (enc === 'br') return zlib.brotliDecompressSync(buf);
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
    if (proxy.username || proxy.password) {
      const token = Buffer.from(`${proxy.username}:${proxy.password}`, 'utf8').toString('base64');
      proxyHeaders['proxy-authorization'] = `Basic ${token}`;
    }
    const mod = proxy.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
      const req = mod.request(
        {
          host: proxy.host,
          port: proxy.port,
          method,
          path: targetUrl.toString(),
          headers: proxyHeaders,
          timeout: timeoutMs,
        },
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
      res.destroy(new Error(`Response body exceeds limit (${maxBytes} bytes)`));
      return;
    }
    chunks.push(chunk);
  });
  res.on('error', reject);
  res.on('end', () => {
    try {
      const rawBuf = Buffer.concat(chunks);
      const headers = normalizeResponseHeaders(res.headers);
      const finalBuf = decompressBody(rawBuf, headers['content-encoding']);
      if (finalBuf.byteLength > maxBytes) {
        return reject(new Error(`Decompressed response body exceeds limit (${maxBytes} bytes)`));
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
  const method = (options.method || 'GET').toUpperCase();

  const headers = {};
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
        body: options.body,
        timeoutMs,
        maxBytes,
      });
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let res;
      try {
        res = await fetch(currentUrl, {
          method,
          headers,
          body: method === 'GET' || method === 'HEAD' ? undefined : options.body,
          redirect: 'manual',
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      const arrayBuf = await res.arrayBuffer();
      if (arrayBuf.byteLength > maxBytes) {
        throw new Error(`Response body exceeds limit (${maxBytes} bytes)`);
      }
      hopRes = {
        status: res.status,
        statusText: res.statusText || '',
        ok: res.ok,
        headers: normalizeResponseHeaders(res.headers),
        text: Buffer.from(arrayBuf).toString('utf8'),
      };
    }

    if (hopRes.status >= 300 && hopRes.status < 400 && hopRes.headers.location) {
      if (hop === maxRedirects) {
        throw new Error('Too many HTTP redirects');
      }
      currentUrl = new URL(hopRes.headers.location, currentUrl).toString();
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
