/**
 * Host-side DNS resolver supporting UDP, TCP, DoH (DNS-over-HTTPS), and DoT (DNS-over-TLS),
 * with EDNS Client Subnet (ECS / RFC 7871), SSRF protection, and bounded TTL caching.
 *
 * - `rA(domain, opts?)` and `rAAAA(domain, opts?)` return a single pure DNS response object:
 *   `{ question, answer: [{ question, type, content, ttl }], authorized, rcode, cached }`.
 * - `r(domain, opts?)` resolves both A and AAAA (like `getaddrinfo`) and returns a flat
 *   deduplicated `string[]` of IP addresses (tolerating single-family failure when the other succeeds).
 */

import crypto from 'node:crypto';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import dnsPacket from 'dns-packet';
import { assertSafeTargetHostname, isPrivateOrReservedIp } from './ssrf.js';

const SUPPORTED_TYPES = new Set(['udp', 'tcp', 'doh', 'dot']);
const DEFAULT_PORTS = {
  udp: 53,
  tcp: 53,
  doh: 443,
  dot: 853,
};
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_TIMEOUT_MS = 15000;
const MIN_TIMEOUT_MS = 100;
const MAX_DOH_RESPONSE_BYTES = 64 * 1024;
const MAX_CACHE_ENTRIES = 2000;

/**
 * @typedef {{ name: string, type: 'A'|'AAAA' }} DnsQuestionRecord
 * @typedef {{ question: string, type: 'A'|'AAAA', content: string, ttl: number }} DnsAnswerRecord
 * @typedef {{ question: DnsQuestionRecord[], answer: DnsAnswerRecord[], authorized: boolean, rcode: string, cached: boolean }} DnsResponse
 */

/** @type {Map<string, { question: DnsQuestionRecord[], answer: DnsAnswerRecord[], authorized: boolean, rcode: string, expiresAt: number }>} */
const resolverCache = new Map();

export function clearResolverCache() {
  resolverCache.clear();
}

function clampTimeout(rawTimeout) {
  if (rawTimeout === undefined || rawTimeout === null) {
    return DEFAULT_TIMEOUT_MS;
  }
  const n = Number(rawTimeout);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Invalid DNS timeout: ${rawTimeout}`);
  }
  return Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, Math.floor(n)));
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function intToIpv4(num) {
  return `${(num >>> 24) & 255}.${(num >>> 16) & 255}.${(num >>> 8) & 255}.${num & 255}`;
}

function ipv6ToBytes(ip) {
  let working = ip.toLowerCase();
  // Convert embedded IPv4 tail (e.g. ::ffff:192.0.2.1) into two 16-bit hex groups
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const v4Int = ipv4ToInt(working.slice(lastColon + 1));
    if (v4Int === null) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (halves.length === 1 && left.length !== 8) return null;
  if (missing < 0) return null;

  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;

  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i += 1) {
    if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
    const val = parseInt(groups[i], 16);
    bytes[i * 2] = (val >>> 8) & 0xff;
    bytes[i * 2 + 1] = val & 0xff;
  }
  return bytes;
}

function bytesToIpv6(bytes) {
  const groups = [];
  for (let i = 0; i < 16; i += 2) {
    groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
  }

  // RFC 5952 longest run of consecutive zero groups (length >= 2)
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i += 1) {
    if (groups[i] === '0') {
      if (curStart === -1) curStart = i;
      curLen += 1;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  if (bestLen < 2) {
    return groups.join(':');
  }
  const before = groups.slice(0, bestStart).join(':');
  const after = groups.slice(bestStart + bestLen).join(':');
  return `${before}::${after}`;
}

/**
 * Parse and validate an EDNS Client Subnet (ECS) string such as "1.2.3.4/24",
 * "1.2.3.4", "2001:db8::/56", or "2001:db8::1".
 *
 * Masks host bits beyond the prefix length per RFC 7871.
 */
export function parseEcsSubnet(subnetStr) {
  if (typeof subnetStr !== 'string' || !subnetStr.trim()) {
    throw new Error('ECS subnet must be a non-empty string');
  }

  const trimmed = subnetStr.trim();
  const slashIdx = trimmed.indexOf('/');
  if (slashIdx !== -1 && trimmed.indexOf('/', slashIdx + 1) !== -1) {
    throw new Error(`Invalid ECS subnet: ${subnetStr}`);
  }

  const ipPart = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx).trim();
  const prefixPart = slashIdx === -1 ? null : trimmed.slice(slashIdx + 1).trim();

  if (net.isIPv4(ipPart)) {
    let prefix = 24;
    if (prefixPart !== null) {
      if (!/^\d+$/.test(prefixPart)) {
        throw new Error(`Invalid IPv4 ECS prefix length: ${subnetStr}`);
      }
      prefix = Number(prefixPart);
      if (prefix < 0 || prefix > 32) {
        throw new Error(`IPv4 ECS prefix length out of range (0-32): ${subnetStr}`);
      }
    }
    const ipInt = ipv4ToInt(ipPart);
    if (ipInt === null) {
      throw new Error(`Invalid IPv4 ECS address: ${subnetStr}`);
    }
    const mask = prefix === 0 ? 0 : ((~0 << (32 - prefix)) >>> 0);
    const maskedIp = intToIpv4((ipInt & mask) >>> 0);
    return {
      code: 'CLIENT_SUBNET',
      family: 1,
      sourcePrefixLength: prefix,
      scopePrefixLength: 0,
      ip: maskedIp,
    };
  }

  if (net.isIPv6(ipPart)) {
    let prefix = 56;
    if (prefixPart !== null) {
      if (!/^\d+$/.test(prefixPart)) {
        throw new Error(`Invalid IPv6 ECS prefix length: ${subnetStr}`);
      }
      prefix = Number(prefixPart);
      if (prefix < 0 || prefix > 128) {
        throw new Error(`IPv6 ECS prefix length out of range (0-128): ${subnetStr}`);
      }
    }
    const bytes = ipv6ToBytes(ipPart);
    if (!bytes) {
      throw new Error(`Invalid IPv6 ECS address: ${subnetStr}`);
    }
    const masked = new Uint8Array(16);
    const fullBytes = Math.floor(prefix / 8);
    const remBits = prefix % 8;
    for (let i = 0; i < fullBytes; i += 1) {
      masked[i] = bytes[i];
    }
    if (remBits > 0 && fullBytes < 16) {
      const bitMask = (0xff << (8 - remBits)) & 0xff;
      masked[fullBytes] = bytes[fullBytes] & bitMask;
    }
    return {
      code: 'CLIENT_SUBNET',
      family: 2,
      sourcePrefixLength: prefix,
      scopePrefixLength: 0,
      ip: bytesToIpv6(masked),
    };
  }

  throw new Error(`Invalid ECS subnet IP address: ${subnetStr}`);
}

function parsePort(portStr, defaultPort) {
  if (portStr === undefined || portStr === null || portStr === '') {
    return defaultPort;
  }
  if (!/^\d+$/.test(String(portStr))) {
    throw new Error(`Invalid DNS resolver port: ${portStr}`);
  }
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`DNS resolver port out of range (1-65535): ${portStr}`);
  }
  return port;
}

function normalizeDohPath(rawPath) {
  if (!rawPath || rawPath === '/') return '/dns-query';
  return rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
}

function parsePlainHostPort(raw, defaultPort) {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('DNS resolver host cannot be empty');
  }

  // Bracketed IPv6: [2606:4700:4700::1111] or [2606:4700:4700::1111]:53
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) {
      throw new Error(`Invalid IPv6 resolver address: ${raw}`);
    }
    const host = trimmed.slice(1, closeIdx);
    if (!net.isIPv6(host)) {
      throw new Error(`Invalid IPv6 resolver address: ${raw}`);
    }
    const rest = trimmed.slice(closeIdx + 1);
    if (!rest) {
      return { host, port: defaultPort };
    }
    if (!rest.startsWith(':')) {
      throw new Error(`Invalid DNS resolver address: ${raw}`);
    }
    return { host, port: parsePort(rest.slice(1), defaultPort) };
  }

  // Bare IPv6 literal without brackets or port
  if (net.isIPv6(trimmed)) {
    return { host: trimmed, port: defaultPort };
  }

  // host:port (single colon)
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx !== -1) {
    if (trimmed.indexOf(':', colonIdx + 1) !== -1) {
      throw new Error(`Invalid DNS resolver address: ${raw}`);
    }
    const host = trimmed.slice(0, colonIdx).trim();
    const portPart = trimmed.slice(colonIdx + 1).trim();
    if (!host) {
      throw new Error(`Invalid DNS resolver address: ${raw}`);
    }
    return { host, port: parsePort(portPart, defaultPort) };
  }

  return { host: trimmed, port: defaultPort };
}

/**
 * Parse a DNS resolver specification from a URL or plain host[:port] string plus options.
 *
 * Supported protocols: udp, tcp, doh (https://, doh://), dot (dot://, tls://).
 */
export function parseResolverSpec(address, opts = {}) {
  if (typeof address !== 'string' || !address.trim()) {
    throw new Error('DNS resolver address must be a non-empty string');
  }
  if (opts !== null && opts !== undefined && typeof opts !== 'object') {
    throw new Error('DNS resolver options must be an object');
  }
  const options = opts || {};

  let optType = null;
  if (options.type !== undefined && options.type !== null && options.type !== '') {
    optType = String(options.type).trim().toLowerCase();
    if (!SUPPORTED_TYPES.has(optType)) {
      throw new Error(`Unsupported DNS resolver type: ${options.type}`);
    }
  }

  const trimmed = address.trim();
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(trimmed);

  let type;
  let host;
  let port;
  let path = '';

  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme === 'udp') {
      type = 'udp';
    } else if (scheme === 'tcp') {
      type = 'tcp';
    } else if (scheme === 'doh' || scheme === 'https') {
      type = 'doh';
    } else if (scheme === 'dot' || scheme === 'tls') {
      type = 'dot';
    } else {
      throw new Error(`Unsupported DNS resolver protocol: ${scheme}`);
    }

    if (optType && optType !== type) {
      throw new Error(
        `Conflicting DNS resolver protocol: URL scheme "${scheme}://" disagrees with type "${optType}"`,
      );
    }

    // Parse with a non-special scheme so WHATWG URL keeps explicit ports (including :80/:443)
    // and handles IPv6 brackets and pathnames consistently.
    const restAfterScheme = trimmed.slice(schemeMatch[0].length);
    let parsed;
    try {
      parsed = new URL(`dns://${restAfterScheme}`);
    } catch {
      throw new Error(`Invalid DNS resolver URL: ${address}`);
    }

    host = parsed.hostname.replace(/^\[|\]$/g, '');
    if (!host) {
      throw new Error(`DNS resolver URL is missing a host: ${address}`);
    }
    port = parsePort(parsed.port, DEFAULT_PORTS[type]);

    if (type === 'doh') {
      if (options.path !== undefined && options.path !== null && String(options.path).trim() !== '') {
        path = normalizeDohPath(String(options.path).trim());
      } else {
        const urlPath = `${parsed.pathname || ''}${parsed.search || ''}`;
        path = !urlPath || urlPath === '/' ? '/dns-query' : urlPath;
      }
    }
  } else {
    type = optType || 'udp';
    if (trimmed.includes('/')) {
      if (type !== 'doh') {
        throw new Error(`Path is only supported for DoH resolvers: ${address}`);
      }
      let parsed;
      try {
        parsed = new URL(`dns://${trimmed}`);
      } catch {
        throw new Error(`Invalid DNS resolver address: ${address}`);
      }
      host = parsed.hostname.replace(/^\[|\]$/g, '');
      if (!host) {
        throw new Error(`DNS resolver address is missing a host: ${address}`);
      }
      port = parsePort(parsed.port, DEFAULT_PORTS[type]);
      if (options.path !== undefined && options.path !== null && String(options.path).trim() !== '') {
        path = normalizeDohPath(String(options.path).trim());
      } else {
        const urlPath = `${parsed.pathname || ''}${parsed.search || ''}`;
        path = !urlPath || urlPath === '/' ? '/dns-query' : urlPath;
      }
    } else {
      const hp = parsePlainHostPort(trimmed, DEFAULT_PORTS[type]);
      host = hp.host;
      port = hp.port;
      if (type === 'doh') {
        path =
          options.path !== undefined && options.path !== null && String(options.path).trim() !== ''
            ? normalizeDohPath(String(options.path).trim())
            : '/dns-query';
      }
    }
  }

  const timeout = clampTimeout(options.timeout);

  let subnet = null;
  if (options.subnet !== undefined && options.subnet !== null && String(options.subnet).trim() !== '') {
    // Validate upfront so invalid subnets fail fast on resolver creation
    parseEcsSubnet(String(options.subnet));
    subnet = String(options.subnet).trim();
  }

  const servername =
    options.servername !== undefined && options.servername !== null && String(options.servername).trim() !== ''
      ? String(options.servername).trim()
      : net.isIP(host)
        ? ''
        : host;

  const headers = {};
  if (options.headers && typeof options.headers === 'object') {
    for (const [k, v] of Object.entries(options.headers)) {
      if (v !== undefined && v !== null) {
        headers[String(k)] = String(v);
      }
    }
  }

  const cache = options.cache !== undefined ? Boolean(options.cache) : true;

  return {
    type,
    host,
    port,
    path,
    timeout,
    subnet,
    servername,
    headers,
    cache,
  };
}

async function resolveAndValidateServerHost(host, securityOpts = {}) {
  const allowPrivateDns = securityOpts.allowPrivateDns === true;
  if (!allowPrivateDns) {
    assertSafeTargetHostname(host);
  }

  if (net.isIP(host)) {
    return host;
  }

  const lookupFn = securityOpts.lookupImpl || ((h) => dns.lookup(h, { all: true }));
  let records;
  try {
    records = await lookupFn(host);
  } catch (err) {
    throw new Error(`DNS server hostname resolution failed for ${host}: ${err.message}`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`DNS server hostname returned no addresses: ${host}`);
  }

  for (const rec of records) {
    const addr = typeof rec === 'string' ? rec : rec.address;
    if (!allowPrivateDns && isPrivateOrReservedIp(addr)) {
      throw new Error(`Blocked DNS resolver: ${host} resolved to private or reserved IP ${addr}`);
    }
  }

  const first = records[0];
  return typeof first === 'string' ? first : first.address;
}

function sendUdpQuery(connectHost, port, wireBuf, expectedId, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socketType = net.isIPv6(connectHost) ? 'udp6' : 'udp4';
    const socket = dgram.createSocket(socketType);
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      try {
        socket.close();
      } catch {
        // ignore close errors on already-closed socket
      }
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const timer = setTimeout(() => {
      fail(new Error(`UDP DNS query timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    socket.on('error', (err) => fail(err));

    socket.on('message', (msg) => {
      if (settled) return;
      try {
        const decoded = dnsPacket.decode(msg);
        if (decoded.id !== expectedId) {
          return;
        }
        settled = true;
        cleanup();
        resolve(decoded);
      } catch (err) {
        fail(new Error(`Failed to decode UDP DNS response: ${err.message}`));
      }
    });

    socket.send(wireBuf, port, connectHost, (err) => {
      if (err) {
        fail(err);
      }
    });
  });
}

function sendStreamQuery(socket, framedBuf, expectedId, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const timer = setTimeout(() => {
      fail(new Error(`${label} DNS query timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    socket.on('error', (err) => fail(err));

    socket.on('close', () => {
      if (!settled) {
        fail(new Error(`${label} DNS connection closed before response completed`));
      }
    });

    socket.on('data', (chunk) => {
      if (settled) return;
      buffer = buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([buffer, chunk]);
      if (buffer.length < 2) return;
      const expectedLen = buffer.readUInt16BE(0);
      if (buffer.length < 2 + expectedLen) return;

      const payload = buffer.subarray(2, 2 + expectedLen);
      try {
        const decoded = dnsPacket.decode(payload);
        if (decoded.id !== expectedId) {
          fail(new Error(`${label} DNS response ID mismatch`));
          return;
        }
        settled = true;
        cleanup();
        resolve(decoded);
      } catch (err) {
        fail(new Error(`Failed to decode ${label} DNS response: ${err.message}`));
      }
    });

    const writeEvent = label === 'DoT' ? 'secureConnect' : 'connect';
    socket.once(writeEvent, () => {
      if (!settled) {
        socket.write(framedBuf);
      }
    });
  });
}

function sendTcpQuery(connectHost, port, packetObj, expectedId, timeoutMs) {
  const framedBuf = dnsPacket.streamEncode(packetObj);
  const socket = net.connect({ host: connectHost, port });
  return sendStreamQuery(socket, framedBuf, expectedId, timeoutMs, 'TCP');
}

function sendDotQuery(connectHost, port, servername, packetObj, expectedId, timeoutMs) {
  const framedBuf = dnsPacket.streamEncode(packetObj);
  const tlsOpts = { host: connectHost, port };
  // RFC 6066 forbids IP literals in TLS SNI
  if (servername && !net.isIP(servername)) {
    tlsOpts.servername = servername;
  }
  const socket = tls.connect(tlsOpts);
  return sendStreamQuery(socket, framedBuf, expectedId, timeoutMs, 'DoT');
}

async function sendDohQuery(spec, wireBuf, timeoutMs, securityOpts = {}) {
  const hostPart = net.isIPv6(spec.host) ? `[${spec.host}]` : spec.host;
  const portPart = spec.port === 443 ? '' : `:${spec.port}`;
  const pathPart = spec.path || '/dns-query';
  const dohUrl = `https://${hostPart}${portPart}${pathPart}`;

  const fetchFn = securityOpts.fetchImpl || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(dohUrl, {
      method: 'POST',
      headers: {
        ...spec.headers,
        'content-type': 'application/dns-message',
        accept: 'application/dns-message',
      },
      body: wireBuf,
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`DoH resolver returned HTTP ${res.status}`);
    }

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > MAX_DOH_RESPONSE_BYTES) {
      throw new Error(`DoH response exceeds ${MAX_DOH_RESPONSE_BYTES} bytes`);
    }
    return dnsPacket.decode(Buffer.from(arrayBuf));
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`DoH DNS query timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function buildResponseFromPacket(decoded, domain, qtype) {
  const rcode = String(decoded?.rcode || 'NOERROR').toUpperCase();
  const authorized = Boolean(
    decoded?.flag_aa || (Number(decoded?.flags || 0) & dnsPacket.AUTHORITATIVE_ANSWER) !== 0,
  );
  const question = [{ name: domain, type: qtype }];

  if (rcode !== 'NOERROR') {
    return {
      question,
      answer: [],
      authorized,
      rcode,
      cached: false,
    };
  }

  const seen = new Set();
  const answer = [];
  for (const ans of decoded?.answers || []) {
    if (ans.type !== qtype || typeof ans.data !== 'string') continue;
    const content = ans.data.trim();
    if (!content || seen.has(content)) continue;
    seen.add(content);
    const rawTtl = Number(ans.ttl);
    const ttl = Number.isFinite(rawTtl) && rawTtl > 0 ? Math.floor(rawTtl) : 0;
    const recordName =
      typeof ans.name === 'string' && ans.name.trim() ? ans.name.trim() : domain;
    answer.push({
      question: recordName,
      type: qtype,
      content,
      ttl,
    });
  }

  return {
    question,
    answer,
    authorized,
    rcode,
    cached: false,
  };
}

function getCacheEntry(cacheKey) {
  const entry = resolverCache.get(cacheKey);
  if (!entry) return null;

  const now = Date.now();
  if (entry.expiresAt <= now) {
    resolverCache.delete(cacheKey);
    return null;
  }

  // Refresh LRU insertion order
  resolverCache.delete(cacheKey);
  resolverCache.set(cacheKey, entry);

  const remainingTtl = Math.max(1, Math.ceil((entry.expiresAt - now) / 1000));
  return {
    question: entry.question.map((q) => ({ name: q.name, type: q.type })),
    answer: entry.answer.map((a) => ({
      question: a.question,
      type: a.type,
      content: a.content,
      ttl: remainingTtl,
    })),
    authorized: entry.authorized,
    rcode: entry.rcode,
    cached: true,
  };
}

function setCacheEntry(cacheKey, response) {
  if (!response || !Array.isArray(response.answer) || response.answer.length === 0) return;
  const minTtl = Math.min(...response.answer.map((a) => a.ttl));
  if (!Number.isFinite(minTtl) || minTtl <= 0) return;

  if (resolverCache.has(cacheKey)) {
    resolverCache.delete(cacheKey);
  } else if (resolverCache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of resolverCache) {
      if (v.expiresAt <= now) {
        resolverCache.delete(k);
      }
      if (resolverCache.size < MAX_CACHE_ENTRIES) break;
    }
    if (resolverCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = resolverCache.keys().next().value;
      if (oldestKey !== undefined) {
        resolverCache.delete(oldestKey);
      }
    }
  }

  resolverCache.set(cacheKey, {
    question: response.question.map((q) => ({ name: q.name, type: q.type })),
    answer: response.answer.map((a) => ({
      question: a.question,
      type: a.type,
      content: a.content,
      ttl: a.ttl,
    })),
    authorized: response.authorized,
    rcode: response.rcode,
    expiresAt: Date.now() + minTtl * 1000,
  });
}

async function resolveSingleType(spec, domain, qtype, queryOpts, securityOpts) {
  const effectiveSubnet =
    queryOpts.subnet !== undefined ? queryOpts.subnet : spec.subnet;

  let ecsOption = null;
  if (effectiveSubnet !== undefined && effectiveSubnet !== null && String(effectiveSubnet).trim() !== '') {
    ecsOption = parseEcsSubnet(String(effectiveSubnet));
  }

  const useCache = queryOpts.cache !== undefined ? Boolean(queryOpts.cache) : spec.cache;
  const ecsKey = ecsOption
    ? `${ecsOption.family}:${ecsOption.ip}/${ecsOption.sourcePrefixLength}`
    : '';
  const cacheKey = `${spec.type}|${spec.host}|${spec.port}|${spec.path || ''}|${qtype}|${domain.toLowerCase()}|${ecsKey}`;

  if (useCache) {
    const cached = getCacheEntry(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const timeoutMs =
    queryOpts.timeout !== undefined ? clampTimeout(queryOpts.timeout) : spec.timeout;

  // SSRF validation & server host resolution (only bypassed if allowPrivateDns === true)
  const connectHost = await resolveAndValidateServerHost(spec.host, securityOpts);

  const id = crypto.randomInt(1, 65536);
  const packetObj = {
    type: 'query',
    id,
    flags: dnsPacket.RECURSION_DESIRED,
    questions: [{ type: qtype, name: domain }],
    additionals: ecsOption
      ? [
          {
            type: 'OPT',
            name: '.',
            udpPayloadSize: 1232,
            options: [ecsOption],
          },
        ]
      : [],
  };

  let decoded;
  if (spec.type === 'udp') {
    const wireBuf = dnsPacket.encode(packetObj);
    decoded = await sendUdpQuery(connectHost, spec.port, wireBuf, id, timeoutMs);
  } else if (spec.type === 'tcp') {
    decoded = await sendTcpQuery(connectHost, spec.port, packetObj, id, timeoutMs);
  } else if (spec.type === 'dot') {
    decoded = await sendDotQuery(
      connectHost,
      spec.port,
      spec.servername,
      packetObj,
      id,
      timeoutMs,
    );
  } else if (spec.type === 'doh') {
    const wireBuf = dnsPacket.encode(packetObj);
    decoded = await sendDohQuery(spec, wireBuf, timeoutMs, securityOpts);
  } else {
    throw new Error(`Unsupported DNS resolver type: ${spec.type}`);
  }

  const response = buildResponseFromPacket(decoded, domain, qtype);
  if (useCache) {
    setCacheEntry(cacheKey, response);
  }
  return response;
}

/**
 * Resolve a domain name using a parsed resolver spec.
 *
 * @param {object} spec - Parsed spec from `parseResolverSpec`
 * @param {string} domain - Hostname or IP literal
 * @param {'A'|'AAAA'|'BOTH'} recordType
 * @param {object} [queryOpts] - Optional per-query overrides (`subnet`, `timeout`, `cache`)
 * @param {object} [securityOpts] - Optional host security/testing overrides (`allowPrivateDns`, `fetchImpl`, `lookupImpl`)
 * @returns {Promise<DnsResponse | string[]>}
 */
export async function resolveDnsQuery(
  spec,
  domain,
  recordType,
  queryOpts = {},
  securityOpts = {},
) {
  if (!spec || typeof spec !== 'object') {
    throw new Error('Invalid DNS resolver specification');
  }
  const normalizedType = String(recordType || '').toUpperCase();
  if (normalizedType !== 'A' && normalizedType !== 'AAAA' && normalizedType !== 'BOTH') {
    throw new Error(`Unsupported DNS record type: ${recordType}`);
  }

  const trimmedDomain = typeof domain === 'string' ? domain.trim() : '';
  if (!trimmedDomain) {
    throw new Error('Domain name must be a non-empty string');
  }

  // IP literal fast-path (no network I/O)
  if (net.isIPv4(trimmedDomain)) {
    if (normalizedType === 'BOTH') return [trimmedDomain];
    const v4Ans = { question: trimmedDomain, type: 'A', content: trimmedDomain, ttl: 0 };
    if (normalizedType === 'A') {
      return {
        question: [{ name: trimmedDomain, type: 'A' }],
        answer: [v4Ans],
        authorized: false,
        rcode: 'NOERROR',
        cached: false,
      };
    }
    return {
      question: [{ name: trimmedDomain, type: 'AAAA' }],
      answer: [],
      authorized: false,
      rcode: 'NOERROR',
      cached: false,
    };
  }
  if (net.isIPv6(trimmedDomain)) {
    if (normalizedType === 'BOTH') return [trimmedDomain];
    const v6Ans = { question: trimmedDomain, type: 'AAAA', content: trimmedDomain, ttl: 0 };
    if (normalizedType === 'A') {
      return {
        question: [{ name: trimmedDomain, type: 'A' }],
        answer: [],
        authorized: false,
        rcode: 'NOERROR',
        cached: false,
      };
    }
    return {
      question: [{ name: trimmedDomain, type: 'AAAA' }],
      answer: [v6Ans],
      authorized: false,
      rcode: 'NOERROR',
      cached: false,
    };
  }

  const qOpts = queryOpts && typeof queryOpts === 'object' ? queryOpts : {};
  const secOpts = securityOpts && typeof securityOpts === 'object' ? securityOpts : {};

  if (normalizedType === 'BOTH') {
    const [resA, resAAAA] = await Promise.allSettled([
      resolveSingleType(spec, trimmedDomain, 'A', qOpts, secOpts),
      resolveSingleType(spec, trimmedDomain, 'AAAA', qOpts, secOpts),
    ]);
    if (resA.status === 'rejected' && resAAAA.status === 'rejected') {
      throw resA.reason;
    }
    const seen = new Set();
    const addresses = [];
    for (const outcome of [resA, resAAAA]) {
      if (outcome.status !== 'fulfilled') continue;
      for (const ans of outcome.value.answer || []) {
        if (ans?.content && !seen.has(ans.content)) {
          seen.add(ans.content);
          addresses.push(ans.content);
        }
      }
    }
    return addresses;
  }

  return resolveSingleType(spec, trimmedDomain, normalizedType, qOpts, secOpts);
}

/**
 * Create a convenient host-side resolver object matching the sandbox resolver API.
 */
export function createHostResolver(address, opts = {}, securityOpts = {}) {
  const spec = parseResolverSpec(address, opts);
  return {
    spec,
    r(domain, qOpts = {}) {
      return resolveDnsQuery(spec, domain, 'BOTH', qOpts, securityOpts);
    },
    rA(domain, qOpts = {}) {
      return resolveDnsQuery(spec, domain, 'A', qOpts, securityOpts);
    },
    rAAAA(domain, qOpts = {}) {
      return resolveDnsQuery(spec, domain, 'AAAA', qOpts, securityOpts);
    },
  };
}
