import { extractUnknownFields } from '../common/merge.js';
import { compareVersions } from '../common/ua.js';

const spec = {
  type: 'direct',
  label: 'Direct',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: false,
  supportsTransport: false,
  fields: [
    { key: 'override_address', type: 'string', grid: 8 },
    { key: 'override_port', type: 'number', grid: 4 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'override_address', 'override_port'];
  const config = {
    override_address: obj.override_address || '',
    override_port: obj.override_port ? Number(obj.override_port) : undefined,
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || 'Direct',
    type: 'direct',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'udp'];
  const config = {};
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || 'Direct',
    type: 'direct',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const out = { type: 'direct', tag: node.name };
  // `override_address` and `override_port` were deprecated in 1.11.0 and removed in 1.13.0
  if (ctx?.version && compareVersions(ctx.version, '1.13.0') < 0) {
    if (c.override_address) out.override_address = c.override_address;
    if (c.override_port) out.override_port = Number(c.override_port);
  }
  return out;
}

function toMihomo(node) {
  return { name: node.name, type: 'direct', udp: true };
}

export default { type: 'direct', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
