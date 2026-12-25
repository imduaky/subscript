import { extractUnknownFields } from '../common/merge.js';
import { compareVersions } from '../common/ua.js';

const spec = {
  type: 'tailscale',
  label: 'Tailscale',
  category: 'endpoint',
  supportsMux: false,
  supportsUot: false,
  supportsTls: false,
  supportsTransport: false,
  // Host-specific `state_directory` is omitted from canonical UI; use overrides if needed.
  fields: [
    { key: 'auth_key', type: 'password', grid: 6 },
    { key: 'control_url', type: 'string', grid: 6 },
    { key: 'hostname', type: 'string', grid: 6 },
    { key: 'exit_node', type: 'string', grid: 6 },
    { key: 'ephemeral', type: 'boolean', defaultValue: false, grid: 6 },
    { key: 'accept_routes', type: 'boolean', defaultValue: false, grid: 6 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'auth_key', 'control_url', 'hostname', 'ephemeral', 'accept_routes', 'exit_node'];
  const config = {
    auth_key: obj.auth_key || '',
    control_url: obj.control_url || '',
    hostname: obj.hostname || '',
    ephemeral: Boolean(obj.ephemeral),
    accept_routes: Boolean(obj.accept_routes),
    exit_node: obj.exit_node || '',
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || 'Tailscale',
    type: 'tailscale',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = [
    'name',
    'type',
    'hostname',
    'auth-key',
    'control-url',
    'ephemeral',
    'accept-routes',
    'exit-node',
    'udp',
  ];
  const config = {
    auth_key: obj['auth-key'] || '',
    control_url: obj['control-url'] || '',
    hostname: obj.hostname || '',
    ephemeral: Boolean(obj.ephemeral),
    // Mihomo defaults `accept-routes` to `true` when omitted
    accept_routes: obj['accept-routes'] !== undefined ? Boolean(obj['accept-routes']) : true,
    exit_node: obj['exit-node'] || '',
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || 'Tailscale',
    type: 'tailscale',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  // Sing-box `tailscale` endpoint was added in 1.12.0
  if (ctx?.version && compareVersions(ctx.version, '1.12.0') < 0) return null;
  const c = node.config || {};
  const out = { type: 'tailscale', tag: node.name };
  if (c.auth_key) out.auth_key = c.auth_key;
  if (c.control_url) out.control_url = c.control_url;
  if (c.hostname) out.hostname = c.hostname;
  if (c.ephemeral) out.ephemeral = true;
  if (c.accept_routes) out.accept_routes = true;
  if (c.exit_node) out.exit_node = c.exit_node;
  return out;
}

function toMihomo(node, ctx) {
  // Mihomo `tailscale` outbound was added in v1.19.25
  if (ctx?.version && compareVersions(ctx.version, '1.19.25') < 0) return null;
  const c = node.config || {};
  const out = {
    name: node.name,
    type: 'tailscale',
    // Explicitly emit `accept-routes` because Mihomo defaults it to `true` while canonical defaults to `false`
    'accept-routes': Boolean(c.accept_routes),
    udp: true,
  };
  if (c.hostname) out.hostname = c.hostname;
  if (c.auth_key) out['auth-key'] = c.auth_key;
  if (c.control_url) out['control-url'] = c.control_url;
  if (c.ephemeral) out.ephemeral = true;
  if (c.exit_node) out['exit-node'] = c.exit_node;
  return out;
}

export default { type: 'tailscale', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
