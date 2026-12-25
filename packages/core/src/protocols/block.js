import { extractUnknownFields } from '../common/merge.js';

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

function toSingBox(node) {
  return { type: 'block', tag: node.name };
}

export default { type: 'block', spec, parseSingBox, toSingBox, toMihomo: () => null };
