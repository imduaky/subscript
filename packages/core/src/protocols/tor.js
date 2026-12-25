import { extractUnknownFields } from '../common/merge.js';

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
  fields: [],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag'];
  const config = {};
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || 'Tor',
    type: 'tor',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node) {
  return { type: 'tor', tag: node.name };
}

export default { type: 'tor', spec, parseSingBox, toSingBox, toMihomo: () => null };
