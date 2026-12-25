import { extractUnknownFields } from '../common/merge.js';
import { compareVersions } from '../common/ua.js';
import { expandLogicalNodeMembers } from '../cycle.js';

const spec = {
  type: 'urltest',
  label: 'URLTest',
  category: 'group',
  supportsMux: false,
  supportsUot: false,
  supportsTls: false,
  supportsTransport: false,
  fields: [
    { key: 'members', type: 'member_list', required: true, grid: 12 },
    { key: 'url', type: 'string', defaultValue: 'https://www.gstatic.com/generate_204', grid: 6 },
    { key: 'interval', type: 'string', defaultValue: '3m', grid: 3 },
    { key: 'tolerance', type: 'number', defaultValue: 50, grid: 3 },
    { key: 'idle_timeout', type: 'string', defaultValue: '30m', grid: 4 },
    { key: 'interrupt_exist_connections', type: 'boolean', defaultValue: false, grid: 8 },
  ],
};

function parseIntervalToSeconds(val, fallback = 300) {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  // Support composite Go durations such as "1m30s", "1h2m3s", "0s", "500ms"
  const fullRegex = /^(?:(\d+(?:\.\d+)?)(ms|d|h|m|s))+$/i;
  if (!fullRegex.test(trimmed)) return fallback;
  const tokenRegex = /(\d+(?:\.\d+)?)(ms|d|h|m|s)/gi;
  let total = 0;
  let match;
  while ((match = tokenRegex.exec(trimmed)) !== null) {
    const num = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === 'd') total += num * 86400;
    else if (unit === 'h') total += num * 3600;
    else if (unit === 'm') total += num * 60;
    else if (unit === 's') total += num;
    else if (unit === 'ms') total += num / 1000;
  }
  return Math.round(total);
}

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'outbounds', 'url', 'interval', 'tolerance', 'idle_timeout', 'interrupt_exist_connections'];
  const config = {
    members: (obj.outbounds || []).map((tag) => ({ kind: 'node', id: tag })),
    url: obj.url || 'https://www.gstatic.com/generate_204',
    interval: obj.interval || '3m',
    tolerance: obj.tolerance !== undefined && obj.tolerance !== '' ? Number(obj.tolerance) : 50,
    idle_timeout: obj.idle_timeout || '30m',
    interrupt_exist_connections: Boolean(obj.interrupt_exist_connections),
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || 'URLTest',
    type: 'urltest',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = ['name', 'type', 'proxies', 'url', 'interval', 'tolerance'];
  let interval = '3m';
  if (obj.interval !== undefined && obj.interval !== '') {
    interval =
      typeof obj.interval === 'number' || /^\d+$/.test(String(obj.interval).trim())
        ? `${Number(obj.interval)}s`
        : String(obj.interval).trim();
  }
  const config = {
    members: (obj.proxies || []).map((tag) => ({ kind: 'node', id: tag })),
    url: obj.url || 'https://www.gstatic.com/generate_204',
    interval,
    tolerance: obj.tolerance !== undefined && obj.tolerance !== '' ? Number(obj.tolerance) : 50,
  };
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || 'URLTest',
    type: 'urltest',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  const c = node.config || {};
  const expanded = expandLogicalNodeMembers(node, ctx.nodesById, ctx.nodesByName, ctx.groupsById);
  // Skip `block` outbound members on sing-box >= 1.13.0 where `block` outbound was removed
  const dropBlock = !ctx?.version || compareVersions(ctx.version, '1.13.0') >= 0;
  const outbounds = expanded
    .filter((m) => !(dropBlock && !m._rawTag && m.type === 'block'))
    .map((m) => m.name);
  const out = { type: 'urltest', tag: node.name, outbounds };
  if (c.url) out.url = c.url;
  if (c.interval) out.interval = c.interval;
  if (c.tolerance !== undefined && c.tolerance !== '') out.tolerance = Number(c.tolerance);
  if (c.idle_timeout) out.idle_timeout = c.idle_timeout;
  if (c.interrupt_exist_connections) out.interrupt_exist_connections = true;
  return out;
}

function toMihomo(node, ctx) {
  const c = node.config || {};
  const expanded = expandLogicalNodeMembers(node, ctx.nodesById, ctx.nodesByName, ctx.groupsById);
  const proxies = [];
  const seen = new Set();
  for (const m of expanded) {
    // Mihomo has no `block` proxy node; map block members to built-in `REJECT`
    const mappedName = !m._rawTag && m.type === 'block' ? 'REJECT' : m.name;
    if (!seen.has(mappedName)) {
      seen.add(mappedName);
      proxies.push(mappedName);
    }
  }
  return {
    name: node.name,
    type: 'url-test',
    proxies,
    url: c.url || 'https://www.gstatic.com/generate_204',
    interval: parseIntervalToSeconds(c.interval, 300),
    tolerance: c.tolerance !== undefined && c.tolerance !== '' ? Number(c.tolerance) : 50,
  };
}

export default { type: 'urltest', aliases: ['url-test'], spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
