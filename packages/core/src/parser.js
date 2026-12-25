/**
 * Unified importer & parser for proxy URIs, Sing-box JSON, and Mihomo YAML.
 * Delegates structured parsing to per-protocol modules and preserves unmapped
 * source fields in `node.anonymousOverrides` for lossless round-trip generation.
 */

import yaml from 'js-yaml';
import { getProtocolModule } from './protocols/index.js';
import { toInternalNode, validateAndNormalizeNode } from './schema.js';

export const SUBSCRIPTION_FORMATS = ['mihomo', 'sing-box', 'uri', 'internal'];

function decodeBase64Flexible(str) {
  const cleaned = String(str || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = cleaned.padEnd(Math.ceil(cleaned.length / 4) * 4, '=');
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function safeDecodeURIComponent(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function parseShadowsocksUri(uri) {
  const withoutScheme = uri.slice('ss://'.length);
  const [body, rawHash] = withoutScheme.split('#');
  const name = rawHash ? safeDecodeURIComponent(rawHash) : 'Shadowsocks';
  const [mainPart, queryStr] = body.split('?');
  const params = new URLSearchParams(queryStr || '');

  let method = '';
  let password = '';
  let server = '';
  let port = 0;

  if (mainPart.includes('@')) {
    const atIdx = mainPart.lastIndexOf('@');
    const userInfoRaw = mainPart.slice(0, atIdx);
    const hostPort = mainPart.slice(atIdx + 1);
    const decodedUserInfo = userInfoRaw.includes(':')
      ? safeDecodeURIComponent(userInfoRaw)
      : decodeBase64Flexible(userInfoRaw);
    const colonIdx = decodedUserInfo.indexOf(':');
    method = decodedUserInfo.slice(0, colonIdx);
    password = decodedUserInfo.slice(colonIdx + 1);
    const parsedHost = new URL(`http://${hostPort}`);
    server = parsedHost.hostname.replace(/^\[|\]$/g, '');
    port = Number(parsedHost.port);
  } else {
    const decoded = decodeBase64Flexible(mainPart);
    const atIdx = decoded.lastIndexOf('@');
    const userPart = decoded.slice(0, atIdx);
    const hostPort = decoded.slice(atIdx + 1);
    const colonIdx = userPart.indexOf(':');
    method = userPart.slice(0, colonIdx);
    password = userPart.slice(colonIdx + 1);
    const parsedHost = new URL(`http://${hostPort}`);
    server = parsedHost.hostname.replace(/^\[|\]$/g, '');
    port = Number(parsedHost.port);
  }

  const config = { server, server_port: port, method, password };
  const pluginParam = params.get('plugin');
  if (pluginParam) {
    const semiIdx = pluginParam.indexOf(';');
    if (semiIdx === -1) {
      config.plugin = pluginParam;
    } else {
      config.plugin = pluginParam.slice(0, semiIdx);
      config.plugin_opts = pluginParam.slice(semiIdx + 1);
    }
  }
  return { name, type: 'shadowsocks', config };
}

function parseVmessUri(uri) {
  const obj = JSON.parse(decodeBase64Flexible(uri.slice('vmess://'.length)));
  const config = {
    server: obj.add || '',
    server_port: Number(obj.port || 443),
    uuid: obj.id || '',
    alter_id: Number(obj.aid || 0),
    security: obj.scy || 'auto',
  };
  if (obj.tls === 'tls' || obj.tls === true) {
    config.tls = { enabled: true, server_name: obj.sni || obj.host || obj.add || '', insecure: Boolean(obj.skipCertVerify) };
  }
  if (obj.net && obj.net !== 'tcp') {
    config.transport = { type: obj.net, path: obj.path || '', host: obj.host || '', service_name: obj.net === 'grpc' ? obj.path || '' : '' };
  }
  return { name: obj.ps || `VMess-${config.server}`, type: 'vmess', config };
}

function parseVlessUri(uri) {
  const url = new URL(uri);
  const params = url.searchParams;
  const name = url.hash ? safeDecodeURIComponent(url.hash.slice(1)) : `VLESS-${url.hostname}`;
  const config = {
    server: url.hostname.replace(/^\[|\]$/g, ''),
    server_port: Number(url.port || 443),
    uuid: safeDecodeURIComponent(url.username),
    flow: params.get('flow') || '',
    packet_encoding: params.get('packetEncoding') || 'xudp',
  };
  const security = params.get('security') || '';
  if (security === 'tls' || security === 'reality') {
    config.tls = {
      enabled: true,
      server_name: params.get('sni') || url.hostname,
      insecure: params.get('allowInsecure') === '1' || params.get('insecure') === '1',
      alpn: params.get('alpn') ? params.get('alpn').split(',') : [],
      utls_fingerprint: params.get('fp') || '',
      reality: security === 'reality' ? { enabled: true, public_key: params.get('pbk') || '', short_id: params.get('sid') || '' } : undefined,
    };
  }
  const netType = params.get('type') || '';
  if (netType && netType !== 'tcp') {
    config.transport = { type: netType, path: params.get('path') || '', host: params.get('host') || '', service_name: params.get('serviceName') || '' };
  }
  return { name, type: 'vless', config };
}

function parseTrojanUri(uri) {
  const url = new URL(uri);
  const params = url.searchParams;
  const name = url.hash ? safeDecodeURIComponent(url.hash.slice(1)) : `Trojan-${url.hostname}`;
  const config = {
    server: url.hostname.replace(/^\[|\]$/g, ''),
    server_port: Number(url.port || 443),
    password: safeDecodeURIComponent(url.username),
    tls: {
      enabled: true,
      server_name: params.get('sni') || params.get('peer') || url.hostname,
      insecure: params.get('allowInsecure') === '1' || params.get('insecure') === '1',
      alpn: params.get('alpn') ? params.get('alpn').split(',') : [],
    },
  };
  const netType = params.get('type') || '';
  if (netType && netType !== 'tcp') {
    config.transport = { type: netType, path: params.get('path') || '', host: params.get('host') || '', service_name: params.get('serviceName') || '' };
  }
  return { name, type: 'trojan', config };
}

function parseHysteria2Uri(uri) {
  const url = new URL(uri.replace(/^hy2:\/\//i, 'hysteria2://'));
  const params = url.searchParams;
  const name = url.hash ? safeDecodeURIComponent(url.hash.slice(1)) : `Hysteria2-${url.hostname}`;
  const password = url.password
    ? `${safeDecodeURIComponent(url.username)}:${safeDecodeURIComponent(url.password)}`
    : safeDecodeURIComponent(url.username);
  return {
    name,
    type: 'hysteria2',
    config: {
      server: url.hostname.replace(/^\[|\]$/g, ''),
      server_port: Number(url.port || 443),
      password,
      obfs_type: params.get('obfs') || '',
      obfs_password: params.get('obfs-password') || '',
      tls: {
        enabled: true,
        server_name: params.get('sni') || url.hostname,
        insecure: params.get('insecure') === '1' || params.get('allowInsecure') === '1',
      },
    },
  };
}

function parseTuicUri(uri) {
  const url = new URL(uri);
  const params = url.searchParams;
  const name = url.hash ? safeDecodeURIComponent(url.hash.slice(1)) : `TUIC-${url.hostname}`;
  return {
    name,
    type: 'tuic',
    config: {
      server: url.hostname.replace(/^\[|\]$/g, ''),
      server_port: Number(url.port || 443),
      uuid: safeDecodeURIComponent(url.username),
      password: safeDecodeURIComponent(url.password),
      congestion_control: params.get('congestion_control') || 'bbr',
      udp_relay_mode: params.get('udp_relay_mode') || 'native',
      tls: {
        enabled: true,
        server_name: params.get('sni') || url.hostname,
        insecure: params.get('allow_insecure') === '1' || params.get('insecure') === '1',
        alpn: params.get('alpn') ? params.get('alpn').split(',') : ['h3'],
      },
    },
  };
}

function parseSocksOrHttpUri(uri) {
  const isSocks = /^socks/i.test(uri);
  const isHttps = /^https:\/\//i.test(uri);
  const url = new URL(uri);
  const name = url.hash
    ? safeDecodeURIComponent(url.hash.slice(1))
    : `${isSocks ? 'SOCKS' : 'HTTP'}-${url.hostname}`;
  const config = {
    server: url.hostname.replace(/^\[|\]$/g, ''),
    server_port: Number(url.port || (isSocks ? 1080 : isHttps ? 443 : 80)),
    username: safeDecodeURIComponent(url.username),
    password: safeDecodeURIComponent(url.password),
  };
  if (isSocks) config.version = '5';
  else if (isHttps) config.tls = { enabled: true, server_name: url.hostname };
  return { name, type: isSocks ? 'socks' : 'http', config };
}

function parseSingleUri(line) {
  if (/^ss:\/\//i.test(line)) return parseShadowsocksUri(line);
  if (/^vmess:\/\//i.test(line)) return parseVmessUri(line);
  if (/^vless:\/\//i.test(line)) return parseVlessUri(line);
  if (/^trojan:\/\//i.test(line)) return parseTrojanUri(line);
  if (/^(hysteria2|hy2):\/\//i.test(line)) return parseHysteria2Uri(line);
  if (/^tuic:\/\//i.test(line)) return parseTuicUri(line);
  if (/^(socks5?|https?):\/\//i.test(line)) return parseSocksOrHttpUri(line);
  return null;
}

/**
 * Parse a single Sing-box outbound/endpoint object into a canonical node,
 * preserving unmapped Sing-box fields in `anonymousOverrides['sing-box']`.
 */
export function parseSingBoxNode(obj) {
  const mod = getProtocolModule(obj?.type);
  if (!mod || typeof mod.parseSingBox !== 'function') return null;
  return mod.parseSingBox(obj);
}

/**
 * Parse a single Mihomo proxy/group object into a canonical node,
 * preserving unmapped Mihomo fields in `anonymousOverrides.mihomo`.
 */
export function parseMihomoNode(obj) {
  const mod = getProtocolModule(obj?.type);
  if (!mod || typeof mod.parseMihomo !== 'function') return null;
  return mod.parseMihomo(obj);
}

/**
 * Parse a Sing-box config, outbound/endpoint array, single object, or raw JSON string
 * into internal canonical nodes (`{ name, type, config, overrides, anonymousOverrides, nodeMeta }`).
 * Designed for use by `lib.createSingBox().parse(...)` inside subscription scripts.
 */
export function parseSingBoxNodes(input) {
  let raw = input;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    raw = JSON.parse(trimmed);
  }
  if (!raw || typeof raw !== 'object') return [];
  const list = Array.isArray(raw)
    ? raw
    : raw.outbounds || raw.endpoints
      ? [...(raw.outbounds || []), ...(raw.endpoints || [])]
      : [raw];

  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || !item.type) continue;
    const candidate = parseSingBoxNode(item);
    if (!candidate) continue;
    const res = validateAndNormalizeNode(candidate);
    if (res.valid) out.push(toInternalNode(res.node));
  }
  return out;
}

/**
 * Parse a Mihomo config, proxies array, single object, or raw YAML string
 * into internal canonical nodes (`{ name, type, config, overrides, anonymousOverrides, nodeMeta }`).
 * Designed for use by `lib.createMihomo().parse(...)` inside subscription scripts.
 */
export function parseMihomoNodes(input) {
  let raw = input;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    raw = yaml.load(trimmed);
  }
  if (!raw || typeof raw !== 'object') return [];
  const list = Array.isArray(raw)
    ? raw
    : raw.proxies || raw['proxy-groups']
      ? [...(raw.proxies || []), ...(raw['proxy-groups'] || [])]
      : [raw];

  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || !item.type) continue;
    const candidate = parseMihomoNode(item);
    if (!candidate) continue;
    const res = validateAndNormalizeNode(candidate);
    if (res.valid) out.push(toInternalNode(res.node));
  }
  return out;
}

/**
 * Detect the upstream subscription format from raw text content.
 * Returns one of `'mihomo' | 'sing-box' | 'uri' | 'internal'`, or `''` if unrecognized
 * (in which case the caller should prompt the user to select a format manually).
 */
export function detectSubscriptionFormat(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return '';

  // 1. JSON detection: SubScript internal format vs Sing-box JSON
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      const internalCandidates = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.nodes)
          ? parsed.nodes
          : [parsed];
      if (
        internalCandidates.length > 0 &&
        internalCandidates.every((item) => isInternalNodeObject(item))
      ) {
        return 'internal';
      }
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.outbounds) || Array.isArray(parsed.endpoints)) {
          return 'sing-box';
        }
        if (Array.isArray(parsed.proxies) || Array.isArray(parsed['proxy-groups'])) {
          return 'mihomo';
        }
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        if (arr.some((item) => item && typeof item === 'object' && item.type && parseSingBoxNode(item))) {
          return 'sing-box';
        }
      }
    } catch {
      // Not valid JSON; continue checking URI & YAML
    }
  }

  // 2. Proxy URI list (plain or single/multiline base64 encoded)
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const hasUriScheme = (arr) =>
    arr.some((l) => /^(ss|vmess|vless|trojan|hysteria2|hy2|tuic|socks5?|https?):\/\//i.test(l));

  if (hasUriScheme(lines)) {
    return 'uri';
  }

  const compactB64 = lines.join('');
  if (compactB64.length >= 16 && /^[A-Za-z0-9+/=_-]+$/.test(compactB64)) {
    try {
      const decoded = decodeBase64Flexible(compactB64).trim();
      const decodedLines = decoded
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (hasUriScheme(decodedLines)) {
        return 'uri';
      }
    } catch {
      // ignore
    }
  }

  // 3. Mihomo / Clash YAML
  try {
    const parsed = yaml.load(text);
    if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed.proxies) || Array.isArray(parsed['proxy-groups'])) {
        return 'mihomo';
      }
      if (Array.isArray(parsed.outbounds) || Array.isArray(parsed.endpoints)) {
        return 'sing-box';
      }
      const list = Array.isArray(parsed) ? parsed : [parsed];
      if (
        list.length > 0 &&
        list.some(
          (item) =>
            item &&
            typeof item === 'object' &&
            typeof item.type === 'string' &&
            (item.name || item.server) &&
            parseMihomoNode(item),
        )
      ) {
        return 'mihomo';
      }
    }
  } catch {
    // ignore
  }

  return '';
}

/**
 * Detect whether a parsed JSON/YAML object looks like SubScript's internal canonical node format
 * (`{ name, type, config, overrides?, anonymousOverrides?, nodeMeta? }`).
 */
export function isInternalNodeObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  if (typeof obj.type !== 'string' || !obj.type.trim()) return false;
  const hasConfigObj = Boolean(obj.config && typeof obj.config === 'object' && !Array.isArray(obj.config));
  const hasNodeMeta = Boolean(obj.nodeMeta && typeof obj.nodeMeta === 'object');
  return hasConfigObj || hasNodeMeta;
}

/**
 * Parse a SubScript internal canonical node object into a validated canonical payload,
 * preserving labels, notes, overrides, and anonymousOverrides.
 */
export function parseInternalNode(obj) {
  if (!obj || typeof obj !== 'object') return null;
  return {
    name: obj.name || obj.tag || obj.nodeMeta?.name || '',
    type: obj.type,
    config: obj.config && typeof obj.config === 'object' ? structuredClone(obj.config) : {},
    labels: obj.nodeMeta?.label || obj.nodeMeta?.labels || obj.labels || {},
    notes: obj.nodeMeta?.notes || obj.notes || '',
    overrides: obj.overrides && typeof obj.overrides === 'object' ? structuredClone(obj.overrides) : {},
    anonymousOverrides:
      obj.anonymousOverrides && typeof obj.anonymousOverrides === 'object'
        ? structuredClone(obj.anonymousOverrides)
        : {},
    scriptBinding: obj.scriptBinding,
  };
}

/**
 * Parse raw user import text (SubScript internal JSON, URIs, base64 subscription text,
 * Sing-box JSON, or Mihomo YAML) into validated canonical nodes (supports single & batch).
 *
 * @param {string} rawText
 * @param {{ format?: 'auto' | 'internal' | 'uri' | 'sing-box' | 'mihomo' }} [options]
 */
export function parseImportText(rawText, options = {}) {
  const text = String(rawText || '').trim();
  const format = options?.format || 'auto';
  const nodes = [];
  const warnings = [];

  if (!text) {
    return { nodes, warnings: ['Empty input'] };
  }

  const pushCandidate = (candidate, label) => {
    if (!candidate) {
      warnings.push(`${label}: unsupported protocol`);
      return;
    }
    const result = validateAndNormalizeNode(candidate);
    if (result.valid) {
      nodes.push(result.node);
    } else {
      warnings.push(`${label}: ${result.errors.join('; ')}`);
    }
  };

  // 0. SubScript Internal Object(s) JSON (single object, array, or { nodes: [...] })
  if (format === 'internal') {
    try {
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.nodes)
          ? parsed.nodes
          : [parsed];
      list.forEach((item, idx) => {
        if (item && typeof item === 'object') {
          pushCandidate(parseInternalNode(item), item.name || `Internal#${idx + 1}`);
        }
      });
      return { nodes, warnings };
    } catch (err) {
      warnings.push(`Internal JSON parse error: ${err.message}`);
      return { nodes, warnings };
    }
  }

  // 1. JSON auto-detection: Internal Object(s) OR Sing-box JSON
  if (format === 'sing-box' || (format === 'auto' && (text.startsWith('{') || text.startsWith('[')))) {
    try {
      const parsed = JSON.parse(text);
      if (format === 'auto') {
        const internalCandidates = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.nodes)
            ? parsed.nodes
            : [parsed];
        if (
          internalCandidates.length > 0 &&
          internalCandidates.every((item) => isInternalNodeObject(item))
        ) {
          internalCandidates.forEach((item, idx) => {
            pushCandidate(parseInternalNode(item), item.name || `Internal#${idx + 1}`);
          });
          return { nodes, warnings };
        }
      }

      const list = Array.isArray(parsed)
        ? parsed
        : parsed.outbounds || parsed.endpoints
          ? [...(parsed.outbounds || []), ...(parsed.endpoints || [])]
          : [parsed];
      list.forEach((item, idx) => {
        if (item && typeof item === 'object' && item.type) {
          pushCandidate(parseSingBoxNode(item), item.tag || `JSON#${idx + 1}`);
        }
      });
      return { nodes, warnings };
    } catch (err) {
      if (format === 'sing-box') {
        warnings.push(`Sing-box JSON parse error: ${err.message}`);
        return { nodes, warnings };
      }
      // Fall through to URI / YAML in auto mode
    }
  }

  // 2. Proxy URI lines (or base64-encoded subscription list)
  if (format === 'uri' || format === 'auto') {
    let candidateLines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const hasUriScheme = (lines) =>
      lines.some((l) => /^(ss|vmess|vless|trojan|hysteria2|hy2|tuic|socks5?|https?):\/\//i.test(l));

    const compactB64 = candidateLines.join('');
    if (
      !hasUriScheme(candidateLines) &&
      compactB64.length >= 16 &&
      /^[A-Za-z0-9+/=_-]+$/.test(compactB64)
    ) {
      try {
        const decodedLines = decodeBase64Flexible(compactB64)
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (hasUriScheme(decodedLines)) {
          candidateLines = decodedLines;
        }
      } catch {
        // ignore
      }
    }

    if (format === 'uri' || hasUriScheme(candidateLines)) {
      candidateLines.forEach((line, idx) => {
        try {
          const parsed = parseSingleUri(line);
          pushCandidate(parsed, parsed?.name || `URI#${idx + 1}`);
        } catch (err) {
          warnings.push(`Line ${idx + 1}: ${err.message}`);
        }
      });
      return { nodes, warnings };
    }
  }

  // 3. Mihomo YAML
  if (format === 'mihomo' || format === 'auto') {
    try {
      const parsed = yaml.load(text);
      if (parsed && typeof parsed === 'object') {
        const list = Array.isArray(parsed)
          ? parsed
          : parsed.proxies || parsed['proxy-groups']
            ? [...(parsed.proxies || []), ...(parsed['proxy-groups'] || [])]
            : [parsed];
        list.forEach((item, idx) => {
          if (item && typeof item === 'object' && item.type) {
            pushCandidate(parseMihomoNode(item), item.name || `YAML#${idx + 1}`);
          }
        });
        return { nodes, warnings };
      }
    } catch (err) {
      warnings.push(`YAML parse error: ${err.message}`);
    }
  }

  return { nodes, warnings };
}
