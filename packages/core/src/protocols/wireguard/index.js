/**
 * WireGuard Sing-box / Mihomo parser & producers with full Peer list support.
 */

import { extractUnknownFields } from '../../common/merge.js';
import { WIREGUARD_SPEC, normalizeWireGuardConfig } from './schema.js';

function parseReservedToArray(reserved) {
  if (Array.isArray(reserved)) return reserved.map(Number).filter((n) => !Number.isNaN(n));
  if (typeof reserved === 'string' && reserved.trim()) {
    const nums = reserved
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n));
    return nums.length > 0 ? nums : undefined;
  }
  return undefined;
}

export function parseSingBoxWireGuard(obj) {
  const consumed = [
    'type',
    'tag',
    'system',
    'name',
    'mtu',
    'address',
    'private_key',
    'listen_port',
    'peers',
    'udp_timeout',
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
    'reserved',
    'mtu',
    'peers',
    'udp',
  ];
  const peers = Array.isArray(obj.peers)
    ? obj.peers.map((p) => ({
        address: p.server || p.address || '',
        port: Number(p.port || 51820),
        public_key: p['public-key'] || p.public_key || '',
        pre_shared_key: p['pre-shared-key'] || p.pre_shared_key || '',
        allowed_ips: p['allowed-ips'] || ['0.0.0.0/0', '::/0'],
        reserved: Array.isArray(p.reserved) ? p.reserved.join(',') : p.reserved || '',
      }))
    : [
        {
          address: obj.server || '',
          port: Number(obj.port || 51820),
          public_key: obj['public-key'] || '',
          pre_shared_key: obj['pre-shared-key'] || '',
          allowed_ips: ['0.0.0.0/0', '::/0'],
          reserved: Array.isArray(obj.reserved) ? obj.reserved.join(',') : obj.reserved || '',
        },
      ];

  const config = normalizeWireGuardConfig({
    address: [obj.ip, obj.ipv6].filter(Boolean),
    private_key: obj['private-key'] || '',
    mtu: obj.mtu ? Number(obj.mtu) : 1408,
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

  out.peers = (c.peers || []).map((peer) => {
    const p = {
      address: peer.address,
      port: Number(peer.port),
      public_key: peer.public_key,
      allowed_ips: peer.allowed_ips?.length ? peer.allowed_ips : ['0.0.0.0/0', '::/0'],
    };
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
    udp: true,
  };
  if (ipv4) out.ip = ipv4.split('/')[0];
  if (ipv6) out.ipv6 = ipv6.split('/')[0];
  if (c.mtu) out.mtu = Number(c.mtu);

  if (peers.length > 1) {
    out.peers = peers.map((p) => {
      const mp = {
        server: p.address,
        port: Number(p.port),
        'public-key': p.public_key,
        'allowed-ips': p.allowed_ips?.length ? p.allowed_ips : ['0.0.0.0/0', '::/0'],
      };
      if (p.pre_shared_key) mp['pre-shared-key'] = p.pre_shared_key;
      const reserved = parseReservedToArray(p.reserved);
      if (reserved) mp.reserved = reserved;
      return mp;
    });
  } else {
    out.server = primary.address || '';
    out.port = Number(primary.port || 51820);
    out['public-key'] = primary.public_key || '';
    if (primary.pre_shared_key) out['pre-shared-key'] = primary.pre_shared_key;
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
