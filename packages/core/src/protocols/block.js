import { extractUnknownFields } from '../common/merge.js';
import { compareVersions } from '../common/ua.js';

const spec = {
  type: 'block',
  label: 'Block',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: false,
  supportsTransport: false,
  fields: [],
};

function parseSingBox(obj) {
  const unknown = extractUnknownFields(obj, ['type', 'tag']);
  return {
    name: obj.tag || 'Block',
    type: 'block',
    config: {},
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  // `block` outbound was deprecated in 1.11.0 and removed in 1.13.0
  if (!ctx?.version || compareVersions(ctx.version, '1.13.0') >= 0) return null;
  return { type: 'block', tag: node.name };
}

export default { type: 'block', spec, parseSingBox, toSingBox, toMihomo: () => null };
