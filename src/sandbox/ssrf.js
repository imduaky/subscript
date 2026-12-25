/**
 * SSRF protection helpers for sandboxed outbound HTTP requests.
 * Rejects non-HTTP(S) schemes, local hostnames, and private/reserved IPv4 & IPv6 ranges.
 */

import dns from 'node:dns/promises';
import net from 'node:net';

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inCidrV4(ipInt, baseStr, prefixLen) {
  const base = ipv4ToInt(baseStr);
  if (base === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (base & mask);
}

export function isPrivateOrReservedIp(ip) {
  const cleaned = String(ip || '').trim().toLowerCase();
  if (!cleaned) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (cleaned.startsWith('::ffff:')) {
    const mapped = cleaned.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIp(mapped);
    }
  }

  if (net.isIPv4(cleaned)) {
    const n = ipv4ToInt(cleaned);
    if (n === null) return true;
    const blockedRanges = [
      ['0.0.0.0', 8],       // Current network
      ['10.0.0.0', 8],      // RFC1918 private
      ['100.64.0.0', 10],   // CGNAT
      ['127.0.0.0', 8],     // Loopback
      ['169.254.0.0', 16],  // Link-local & cloud metadata (169.254.169.254)
      ['172.16.0.0', 12],   // RFC1918 private
      ['192.0.0.0', 24],    // IETF protocol assignments
      ['192.0.2.0', 24],    // TEST-NET-1
      ['192.168.0.0', 16],  // RFC1918 private
      ['198.18.0.0', 15],   // Benchmark
      ['198.51.100.0', 24], // TEST-NET-2
      ['203.0.113.0', 24],  // TEST-NET-3
      ['224.0.0.0', 4],     // Multicast
      ['240.0.0.0', 4],     // Reserved / Broadcast
    ];
    return blockedRanges.some(([base, prefix]) => inCidrV4(n, base, prefix));
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    const firstHextet = cleaned.split(':')[0] || '0';
    const val = parseInt(firstHextet, 16);
    if (Number.isNaN(val)) return true;
    if ((val & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((val & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((val & 0xff00) === 0xff00) return true; // ff00::/8
    return false;
  }

  return true;
}

export function formatByteLimit(maxBytes) {
  if (maxBytes >= 1024 * 1024 && maxBytes % (1024 * 1024) === 0) {
    return `${maxBytes / (1024 * 1024)} MB`;
  }
  if (maxBytes >= 1024 && maxBytes % 1024 === 0) {
    return `${maxBytes / 1024} KB`;
  }
  return `${maxBytes} bytes`;
}

/**
 * Reject local/internal hostnames and literal private/reserved IP addresses.
 */
export function assertSafeTargetHostname(rawHostname) {
  const hostname = String(rawHostname || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(`Blocked access to local or internal host: ${hostname}`);
  }
  if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
    throw new Error(`Blocked request to private or reserved IP: ${hostname}`);
  }
  return hostname;
}

/**
 * Read a Fetch API response body with streaming byte-cap enforcement so oversized responses
 * are aborted before exhausting memory.
 */
export async function readFetchBodyWithLimit(res, maxBytes, controller = null) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > maxBytes) {
      throw new Error(`Response body exceeds the ${formatByteLimit(maxBytes)} limit`);
    }
    return Buffer.from(arrayBuf).toString('utf8');
  }

  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        controller?.abort();
        throw new Error(`Response body exceeds the ${formatByteLimit(maxBytes)} limit`);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
  return Buffer.concat(chunks, total).toString('utf8');
}

/**
 * Apply HTTP redirect hygiene: strip credentials across origins and downgrade
 * non-GET/HEAD requests on 301/302/303 redirects.
 */
export function prepareRedirectHop(status, method, headers, body, prevUrlStr, locationHeader) {
  const prevUrl = new URL(prevUrlStr);
  const nextUrl = new URL(locationHeader, prevUrl);
  let nextMethod = method;
  let nextBody = body;
  const nextHeaders = { ...headers };

  if (nextUrl.origin !== prevUrl.origin) {
    for (const key of Object.keys(nextHeaders)) {
      const lower = key.toLowerCase();
      if (lower === 'authorization' || lower === 'cookie' || lower === 'proxy-authorization') {
        delete nextHeaders[key];
      }
    }
  }

  if ((status === 301 || status === 302 || status === 303) && nextMethod !== 'GET' && nextMethod !== 'HEAD') {
    nextMethod = 'GET';
    nextBody = undefined;
    for (const key of Object.keys(nextHeaders)) {
      const lower = key.toLowerCase();
      if (lower === 'content-length' || lower === 'content-type') {
        delete nextHeaders[key];
      }
    }
  }

  return {
    nextUrl: nextUrl.toString(),
    nextMethod,
    nextHeaders,
    nextBody,
  };
}

/**
 * Validate a URL string and verify all resolved DNS records point to public IPs.
 *
 * @param {string} rawUrl
 * @param {{ resolveDns?: Function }} [options]
 * @returns {Promise<URL>}
 */
export async function assertSafePublicUrl(rawUrl, options = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Disallowed URL protocol: ${parsed.protocol}`);
  }

  const hostname = assertSafeTargetHostname(parsed.hostname);
  if (net.isIP(hostname)) {
    return parsed;
  }

  const lookup = options.resolveDns || ((h) => dns.lookup(h, { all: true }));
  let records;
  try {
    records = await lookup(hostname);
  } catch (err) {
    throw new Error(`DNS resolution failed for ${hostname}: ${err.message}`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`DNS resolution returned no addresses for ${hostname}`);
  }

  for (const rec of records) {
    const addr = typeof rec === 'string' ? rec : rec.address;
    if (isPrivateOrReservedIp(addr)) {
      throw new Error(`Blocked request: ${hostname} resolved to private or reserved IP ${addr}`);
    }
  }

  return parsed;
}

/**
 * Perform a guarded HTTP(S) fetch with SSRF validation on every redirect hop
 * and a strict response body size limit.
 */
export async function safeFetchText(rawUrl, options = {}) {
  const maxRedirects = options.maxRedirects ?? 3;
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024; // 2 MiB cap
  const timeoutMs = Math.min(Number(options.timeoutMs || 15000), 25000);
  let method = (options.method || 'GET').toUpperCase();
  let headers = { ...(options.headers || {}) };
  let body = options.body;

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    await assertSafePublicUrl(currentUrl, options);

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

      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        try {
          await res.body?.cancel();
        } catch {
          // ignore
        }
        if (hop === maxRedirects) {
          throw new Error('Too many HTTP redirects');
        }
        const redirected = prepareRedirectHop(
          res.status,
          method,
          headers,
          body,
          currentUrl,
          res.headers.get('location'),
        );
        currentUrl = redirected.nextUrl;
        method = redirected.nextMethod;
        headers = redirected.nextHeaders;
        body = redirected.nextBody;
        continue;
      }

      const text = await readFetchBodyWithLimit(res, maxBytes, controller);
      return {
        status: res.status,
        ok: res.ok,
        url: currentUrl,
        text,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Failed to fetch external URL');
}
