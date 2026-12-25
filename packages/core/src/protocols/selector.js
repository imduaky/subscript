import { extractUnknownFields } from '../common/merge.js';
import { compareVersions } from '../common/ua.js';
import { expandLogicalNodeMembers } from '../cycle.js';

const spec = {
  type: 'selector',
  label: 'Selector',
  category: 'group',
  supportsMux: false,
  supportsUot: false,
  supportsTls: false,
  supportsTransport: false,
  fields: [
    { key: 'members', type: 'member_list', required: true, grid: 12 },
    { key: 'default', type: 'string', grid: 6 },
    { key: 'interrupt_exist_connections', type: 'boolean', defaultValue: false, grid: 6 },
  ],
};

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'outbounds', 'default', 'interrupt_exist_connections'];
  const config = {
    members: (obj.outbounds || []).map((tag) => ({ kind: 'node', id: tag })),
    default: obj.default || '',
    interrupt_exist_connections: Boolean(obj.interrupt_exist_connections),
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || 'Selector',
    type: 'selector',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'proxies'];
  const config = {
    members: (obj.proxies || []).map((tag) => ({ kind: 'node', id: tag })),
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || 'Selector',
    type: 'selector',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const expanded = expandLogicalNodeMembers(node, ctx.nodesById, ctx.nodesByName, ctx.groupsById);
  // Skip `block` outbound members on sing-box >= 1.13.0 where `block` outbound was removed
  const dropBlock = !ctx?.version || compareVersions(ctx.version, '1.13.0') >= 0;
  const skippedNames = new Set();
  const outbounds = [];
  for (const m of expanded) {
    if (dropBlock && !m._rawTag && m.type === 'block') {
      skippedNames.add(m.name);
      continue;
    }
    outbounds.push(m.name);
  }
  const out = { type: 'selector', tag: node.name, outbounds };
  if (c.default && !skippedNames.has(c.default)) out.default = c.default;
  if (c.interrupt_exist_connections) out.interrupt_exist_connections = true;
  return out;
}

function toMihomo(node, ctx) {
  const c = node.config || {};
  const expanded = expandLogicalNodeMembers(node, ctx.nodesById, ctx.nodesByName, ctx.groupsById);
  const proxies = [];
  const seen = new Set();
  let defaultTarget = c.default || '';
  for (const m of expanded) {
    // Mihomo has no `block` proxy node; map block members to built-in `REJECT`
    const mappedName = !m._rawTag && m.type === 'block' ? 'REJECT' : m.name;
    if (c.default && m.name === c.default) {
      defaultTarget = mappedName;
    }
    if (!seen.has(mappedName)) {
      seen.add(mappedName);
      proxies.push(mappedName);
    }
  }
  // Move configured `default` member to index 0 so Mihomo defaults to it
  if (defaultTarget) {
    const idx = proxies.indexOf(defaultTarget);
    if (idx > 0) {
      proxies.splice(idx, 1);
      proxies.unshift(defaultTarget);
    }
  }
  return { name: node.name, type: 'select', proxies };
}

export default { type: 'selector', aliases: ['select'], spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
