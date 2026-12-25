import { extractUnknownFields } from '../common/merge.js';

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

function toSingBox(node) {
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

export default { type: 'tailscale', spec, parseSingBox, toSingBox, toMihomo: () => null };
