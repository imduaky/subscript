/**
 * WireGuard Endpoint protocol schema supporting full local interface settings and multiple Peers.
 */

import { toStringList } from '../../common/tls.js';

export const WIREGUARD_SPEC = {
  type: 'wireguard',
  label: 'WireGuard',
  category: 'endpoint',
  supportsMux: false,
  supportsUot: false,
  supportsTls: false,
  supportsTransport: false,
  fields: [
    { key: 'address', type: 'string_list', required: true, grid: 6 },
    { key: 'private_key', type: 'password', required: true, grid: 6 },
    { key: 'listen_port', type: 'number', grid: 3 },
    { key: 'mtu', type: 'number', defaultValue: 1408, grid: 3 },
    { key: 'name', label: 'interface_name', type: 'string', grid: 3 },
    { key: 'udp_timeout', type: 'string', defaultValue: '5m', grid: 3 },
    { key: 'system', type: 'boolean', defaultValue: false, grid: 4 },
    { key: 'peers', type: 'wireguard_peers', required: true, grid: 12 },
  ],
};

/**
 * Normalize legacy flat WireGuard fields (`server`, `server_port`, `peer_public_key`, `local_address`,
 * `system_interface`, `interface_name`) into canonical WireGuard config fields without leaking raw
 * platform keys (`type`, `tag`, `server`, unknown fields, etc.) into `node.config`.
 */
export function normalizeWireGuardConfig(rawConfig = {}) {
  const src = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  const c = {};

  const rawAddress = src.address !== undefined ? src.address : src.local_address;
  if (rawAddress !== undefined) {
    c.address = toStringList(rawAddress);
  }

  if (src.private_key !== undefined) {
    c.private_key = String(src.private_key || '');
  }

  if (src.mtu !== undefined && src.mtu !== '') {
    c.mtu = Number(src.mtu);
  }

  const rawSystem = src.system !== undefined ? src.system : src.system_interface;
  if (rawSystem !== undefined) {
    c.system = Boolean(rawSystem);
  }

  const rawName = src.name !== undefined ? src.name : src.interface_name;
  if (rawName !== undefined && rawName !== '') {
    c.name = String(rawName);
  }

  if (src.listen_port !== undefined && src.listen_port !== '') {
    c.listen_port = Number(src.listen_port);
  }

  if (src.udp_timeout !== undefined && src.udp_timeout !== '') {
    c.udp_timeout = String(src.udp_timeout);
  }

  if (src.workers !== undefined && src.workers !== '') {
    c.workers = Number(src.workers);
  }

  if (src.udp !== undefined) {
    c.udp = Boolean(src.udp);
  }

  if (src.remote_dns_resolve !== undefined) {
    c.remote_dns_resolve = Boolean(src.remote_dns_resolve);
  }

  if (src.dns !== undefined) {
    const dnsList = toStringList(src.dns);
    if (dnsList.length > 0) c.dns = dnsList;
  }

  if (Array.isArray(src.peers) && src.peers.length > 0) {
    c.peers = src.peers.map((peer) => {
      const rawPort = peer?.port ?? peer?.server_port;
      const hasPort =
        rawPort !== undefined && rawPort !== '' && !Number.isNaN(Number(rawPort));
      const p = {
        address: String(peer?.address || peer?.server || '').trim(),
        ...(hasPort ? { port: Number(rawPort) } : {}),
        public_key: String(peer?.public_key || '').trim(),
        pre_shared_key: String(peer?.pre_shared_key || '').trim(),
        allowed_ips: toStringList(peer?.allowed_ips ?? '0.0.0.0/0, ::/0'),
        persistent_keepalive_interval:
          peer?.persistent_keepalive_interval !== undefined &&
          peer?.persistent_keepalive_interval !== ''
            ? Number(peer.persistent_keepalive_interval)
            : undefined,
        reserved: Array.isArray(peer?.reserved)
          ? peer.reserved.join(',')
          : String(peer?.reserved || '').trim(),
      };
      return p;
    });
  } else if (src.server || src.peer_public_key) {
    c.peers = [
      {
        address: String(src.server || '').trim(),
        port: Number(src.server_port || 51820),
        public_key: String(src.peer_public_key || '').trim(),
        pre_shared_key: String(src.pre_shared_key || '').trim(),
        allowed_ips: ['0.0.0.0/0', '::/0'],
        persistent_keepalive_interval:
          src.persistent_keepalive_interval !== undefined &&
          src.persistent_keepalive_interval !== ''
            ? Number(src.persistent_keepalive_interval)
            : undefined,
        reserved: Array.isArray(src.reserved)
          ? src.reserved.join(',')
          : String(src.reserved || '').trim(),
      },
    ];
  } else if (Array.isArray(src.peers)) {
    c.peers = [];
  }

  return c;
}
