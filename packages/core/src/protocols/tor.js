import { extractUnknownFields } from '../common/merge.js';
import { toStringList } from '../common/tls.js';

const spec = {
  type: 'tor',
  label: 'Tor',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: false,
  supportsTransport: false,
  // Filesystem path fields (executable_path / data_directory) are omitted from canonical UI
  // because cloud subscriptions are cross-device; use platform overrides if host-specific paths are needed.
  fields: [{ key: 'extra_args', type: 'string_list', grid: 12 }],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'extra_args', 'torrc'];
  const config = {};
  const extraArgs = toStringList(obj.extra_args);
  if (extraArgs.length > 0) config.extra_args = extraArgs;
  if (obj.torrc && typeof obj.torrc === 'object' && !Array.isArray(obj.torrc) && Object.keys(obj.torrc).length > 0) {
    config.torrc = structuredClone(obj.torrc);
  }
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || 'Tor',
    type: 'tor',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  const c = node.config || {};
  const out = { type: 'tor', tag: node.name };
  const extraArgs = toStringList(c.extra_args);
  if (extraArgs.length > 0) out.extra_args = extraArgs;
  if (c.torrc && typeof c.torrc === 'object' && !Array.isArray(c.torrc) && Object.keys(c.torrc).length > 0) {
    out.torrc = structuredClone(c.torrc);
  }
  return out;
}

export default { type: 'tor', spec, parseSingBox, toSingBox, toMihomo: () => null };
