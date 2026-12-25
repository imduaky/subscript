/**
 * WireGuard Sing-box / Mihomo parser & producers with full Peer list support.
 */

import { extractUnknownFields } from '../../common/merge.js';
import { WIREGUARD_SPEC, normalizeWireGuardConfig } from './schema.js';

/**
 * Parse WireGuard 3-byte `reserved` from `[n1, n2, n3]` arrays, `"n1,n2,n3"` strings,
 * or 3-byte Base64 strings (e.g. `"AAAA"` -> `[0, 0, 0]`, `"U4An"` -> `[83, 128, 39]`).
 */
function parseReservedToArray(reserved) {
  if (Array.isArray(reserved)) {
    const nums = reserved.map(Number).filter((n) => !Number.isNaN(n));
    return nums.length > 0 ? nums : undefined;
  }
  if (typeof reserved === 'string' && reserved.trim()) {
    const trimmed = reserved.trim();
    if (trimmed.includes(',')) {
      const nums = trimmed
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => !Number.isNaN(n));
      return nums.length > 0 ? nums : undefined;
    }
    // 3 bytes encoded in standard or URL-safe Base64 is always 4 characters
    if (/^[A-Za-z0-9+/_-]{4}$/.test(trimmed)) {
      try {
        const b64 = trimmed.replaceAll('-', '+').replaceAll('_', '/');
        const decoded = atob(b64);
        if (decoded.length === 3) {
          return [decoded.charCodeAt(0), decoded.charCodeAt(1), decoded.charCodeAt(2)];
        }
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function normalizeMihomoIpToCidr(ip, defaultPrefix) {
  if (!ip) return '';
  const trimmed = String(ip).trim();
  if (!trimmed) return '';
  if (trimmed.includes('/')) return trimmed;
  const prefix = defaultPrefix || (trimmed.includes(':') ? 128 : 32);
  return `${trimmed}/${prefix}`;
}

export function parseSingBoxWireGuard(obj) {
  const consumed = [
    'type',
    'tag',
    'system',
    'system_interface',
    'name',
    'interface_name',
    'mtu',
    'address',
    'private_key',
    'listen_port',
    'peers',
    'udp_timeout',
    'workers',
    'server',
    'server_port',
    'local_address',
    'peer_public_key',
    'pre_shared_key',
    'reserved',
  ];
  const config = normalizeWireGuardConfig(obj);
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || 'WireGuard',
    type: 'wireguard',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

export function parseMihomoWireGuard(obj) {
  const consumed = [
    'name',
    'type',
    'server',
    'port',
    'ip',
    'ipv6',
    'private-key',
    'public-key',
    'pre-shared-key',
    'allowed-ips',
    'persistent-keepalive',
    'reserved',
    'mtu',
    'peers',
    'udp',
    'remote-dns-resolve',
    'dns',
  ];
  const peers = Array.isArray(obj.peers)
    ? obj.peers.map((p) => ({
        address: p.server || p.address || '',
        port: Number(p.port || 51820),
        public_key: p['public-key'] || p.public_key || '',
        pre_shared_key: p['pre-shared-key'] || p.pre_shared_key || '',
        allowed_ips: p['allowed-ips'] || ['0.0.0.0/0', '::/0'],
        persistent_keepalive_interval:
          p['persistent-keepalive'] ?? p.persistent_keepalive_interval,
        reserved: Array.isArray(p.reserved) ? p.reserved.join(',') : p.reserved || '',
      }))
    : [
        {
          address: obj.server || '',
          port: Number(obj.port || 51820),
          public_key: obj['public-key'] || '',
          pre_shared_key: obj['pre-shared-key'] || '',
          allowed_ips: obj['allowed-ips'] || ['0.0.0.0/0', '::/0'],
          persistent_keepalive_interval: obj['persistent-keepalive'],
          reserved: Array.isArray(obj.reserved) ? obj.reserved.join(',') : obj.reserved || '',
        },
      ];

  const config = normalizeWireGuardConfig({
    address: [
      normalizeMihomoIpToCidr(obj.ip, 32),
      normalizeMihomoIpToCidr(obj.ipv6, 128),
    ].filter(Boolean),
    private_key: obj['private-key'] || '',
    mtu: obj.mtu ? Number(obj.mtu) : 1408,
    udp: obj.udp !== false,
    remote_dns_resolve:
      obj['remote-dns-resolve'] !== undefined ? Boolean(obj['remote-dns-resolve']) : undefined,
    dns: obj.dns !== undefined ? obj.dns : undefined,
    peers,
  });

  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || 'WireGuard',
    type: 'wireguard',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

export function toSingBoxWireGuard(node) {
  const c = normalizeWireGuardConfig(node.config);

  // Sing-box >= 1.11.0 WireGuard Endpoint schema (legacy < 1.11.0 dropped)
  const out = {
    type: 'wireguard',
    tag: node.name,
    address: c.address || [],
    private_key: c.private_key,
  };
  if (c.system) out.system = true;
  if (c.name) out.name = c.name;
  if (c.listen_port) out.listen_port = Number(c.listen_port);
  if (c.mtu) out.mtu = Number(c.mtu);
  if (c.udp_timeout) out.udp_timeout = c.udp_timeout;
  if (c.workers) out.workers = Number(c.workers);

  out.peers = (c.peers || []).map((peer) => {
    const p = {
      public_key: peer.public_key,
      allowed_ips: peer.allowed_ips?.length ? peer.allowed_ips : ['0.0.0.0/0', '::/0'],
    };
    if (peer.address) p.address = peer.address;
    if (peer.port) p.port = Number(peer.port);
    if (peer.pre_shared_key) p.pre_shared_key = peer.pre_shared_key;
    if (peer.persistent_keepalive_interval) {
      p.persistent_keepalive_interval = Number(peer.persistent_keepalive_interval);
    }
    const reserved = parseReservedToArray(peer.reserved);
    if (reserved) p.reserved = reserved;
    return p;
  });

  return out;
}

export function toMihomoWireGuard(node) {
  const c = normalizeWireGuardConfig(node.config);
  const addresses = c.address || [];
  const ipv4 = addresses.find((a) => !a.includes(':'));
  const ipv6 = addresses.find((a) => a.includes(':'));
  const peers = c.peers || [];
  const primary = peers[0] || {};

  const out = {
    name: node.name,
    type: 'wireguard',
    'private-key': c.private_key,
    udp: c.udp !== false,
  };
  if (ipv4) out.ip = ipv4.split('/')[0];
  if (ipv6) out.ipv6 = ipv6.split('/')[0];
  if (c.mtu) out.mtu = Number(c.mtu);
  if (c.remote_dns_resolve) out['remote-dns-resolve'] = true;
  if (Array.isArray(c.dns) && c.dns.length > 0) out.dns = c.dns;

  if (peers.length > 1) {
    out.peers = peers.map((p) => {
      const mp = {
        server: p.address,
        port: Number(p.port || 51820),
        'public-key': p.public_key,
        'allowed-ips': p.allowed_ips?.length ? p.allowed_ips : ['0.0.0.0/0', '::/0'],
      };
      if (p.pre_shared_key) mp['pre-shared-key'] = p.pre_shared_key;
      if (Number(p.persistent_keepalive_interval) > 0) {
        mp['persistent-keepalive'] = Number(p.persistent_keepalive_interval);
      }
      const reserved = parseReservedToArray(p.reserved);
      if (reserved) mp.reserved = reserved;
      return mp;
    });
  } else {
    out.server = primary.address || '';
    out.port = Number(primary.port || 51820);
    out['public-key'] = primary.public_key || '';
    if (primary.pre_shared_key) out['pre-shared-key'] = primary.pre_shared_key;
    if (Array.isArray(primary.allowed_ips) && primary.allowed_ips.length > 0) {
      out['allowed-ips'] = primary.allowed_ips;
    }
    if (Number(primary.persistent_keepalive_interval) > 0) {
      out['persistent-keepalive'] = Number(primary.persistent_keepalive_interval);
    }
    const reserved = parseReservedToArray(primary.reserved);
    if (reserved) out.reserved = reserved;
  }

  return out;
}

export default {
  type: 'wireguard',
  spec: WIREGUARD_SPEC,
  normalizeConfig: normalizeWireGuardConfig,
  parseSingBox: parseSingBoxWireGuard,
  parseMihomo: parseMihomoWireGuard,
  toSingBox: toSingBoxWireGuard,
  toMihomo: toMihomoWireGuard,
};
