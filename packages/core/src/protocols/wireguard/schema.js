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
 * Normalize legacy flat WireGuard fields (`server`, `server_port`, `peer_public_key`, `local_address`)
 * into the full `address` + `peers[]` structure while preserving all multi-peer entries.
 */
export function normalizeWireGuardConfig(rawConfig = {}) {
  const c = structuredClone(rawConfig);

  if (!c.address && c.local_address) {
    c.address = toStringList(c.local_address);
    delete c.local_address;
  } else if (typeof c.address === 'string') {
    c.address = toStringList(c.address);
  }

  if (!Array.isArray(c.peers) || c.peers.length === 0) {
    if (c.server || c.peer_public_key) {
      c.peers = [
        {
          address: c.server || '',
          port: Number(c.server_port || 51820),
          public_key: c.peer_public_key || '',
          pre_shared_key: c.pre_shared_key || '',
          allowed_ips: ['0.0.0.0/0', '::/0'],
          persistent_keepalive_interval: c.persistent_keepalive_interval
            ? Number(c.persistent_keepalive_interval)
            : undefined,
          reserved: c.reserved || '',
        },
      ];
    }
  }

  if (Array.isArray(c.peers)) {
    c.peers = c.peers.map((peer) => {
      const p = {
        address: String(peer?.address || '').trim(),
        port: Number(peer?.port || 51820),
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
  }

  return c;
}
