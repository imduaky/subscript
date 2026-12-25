import { extractUnknownFields } from '../common/merge.js';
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
  const match = val.trim().match(/^(\d+)(s|m|h)?$/i);
  if (!match) return fallback;
  const num = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  if (unit === 'h') return num * 3600;
  if (unit === 'm') return num * 60;
  return num;
}

function parseSingBox(obj) {
  const consumed = ['type', 'tag', 'outbounds', 'url', 'interval', 'tolerance', 'idle_timeout', 'interrupt_exist_connections'];
  const config = {
    members: (obj.outbounds || []).map((tag) => ({ kind: 'node', id: tag })),
    url: obj.url || 'https://www.gstatic.com/generate_204',
    interval: obj.interval || '3m',
    tolerance: obj.tolerance !== undefined ? Number(obj.tolerance) : 50,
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
  const config = {
    members: (obj.proxies || []).map((tag) => ({ kind: 'node', id: tag })),
    url: obj.url || 'https://www.gstatic.com/generate_204',
    interval: obj.interval ? `${obj.interval}s` : '3m',
    tolerance: obj.tolerance !== undefined ? Number(obj.tolerance) : 50,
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
  const out = { type: 'urltest', tag: node.name, outbounds: expanded.map((m) => m.name) };
  if (c.url) out.url = c.url;
  if (c.interval) out.interval = c.interval;
  if (c.tolerance !== undefined) out.tolerance = Number(c.tolerance);
  if (c.idle_timeout) out.idle_timeout = c.idle_timeout;
  if (c.interrupt_exist_connections) out.interrupt_exist_connections = true;
  return out;
}

function toMihomo(node, ctx) {
  const c = node.config || {};
  const expanded = expandLogicalNodeMembers(node, ctx.nodesById, ctx.nodesByName, ctx.groupsById);
  return {
    name: node.name,
    type: 'url-test',
    proxies: expanded.map((m) => m.name),
    url: c.url || 'https://www.gstatic.com/generate_204',
    interval: parseIntervalToSeconds(c.interval, 300),
    tolerance: Number(c.tolerance || 50),
  };
}

export default { type: 'urltest', aliases: ['url-test'], spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
