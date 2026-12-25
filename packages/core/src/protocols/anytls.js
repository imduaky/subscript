import { extractUnknownFields } from '../common/merge.js';
import { buildSingBoxTls, parseSingBoxTls, applyMihomoTls, parseMihomoTls, MIHOMO_TLS_KEYS } from '../common/tls.js';
import { compareVersions } from '../common/ua.js';

/**
 * Convert a Sing-box Go duration string (e.g. `"30s"`, `"1m"`) or numeric value into integer seconds.
 */
function parseDurationToSeconds(val) {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.round(val) : undefined;
  }
  const s = String(val).trim();
  if (!s) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n > 0 ? Math.round(n) : undefined;
  }
  const tokenRe = /(\d+(?:\.\d+)?)(ms|s|m|h)/gi;
  let totalSec = 0;
  let matched = false;
  let lastIndex = 0;
  let m;
  while ((m = tokenRe.exec(s)) !== null) {
    if (m.index !== lastIndex) return undefined;
    lastIndex = tokenRe.lastIndex;
    matched = true;
    const num = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'ms') totalSec += num / 1000;
    else if (unit === 's') totalSec += num;
    else if (unit === 'm') totalSec += num * 60;
    else if (unit === 'h') totalSec += num * 3600;
  }
  if (!matched || lastIndex !== s.length || totalSec <= 0) return undefined;
  return Math.max(1, Math.round(totalSec));
}

function formatSecondsToDuration(val) {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'string' && /[a-z]/i.test(val)) return val.trim();
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return `${Math.round(num)}s`;
}

const spec = {
  type: 'anytls',
  label: 'AnyTLS',
  category: 'proxy',
  supportsMux: false,
  supportsUot: false,
  supportsTls: true,
  supportsTransport: false,
  fields: [
    { key: 'server', type: 'string', required: true, grid: 8 },
    { key: 'server_port', type: 'number', required: true, grid: 4 },
    { key: 'password', type: 'password', required: true, grid: 6 },
    { key: 'idle_session_check_interval', type: 'string', defaultValue: '30s', grid: 3 },
    { key: 'idle_session_timeout', type: 'string', defaultValue: '30s', grid: 3 },
    { key: 'min_idle_session', type: 'number', grid: 3 },
  ],
};

function parseSingBox(obj) {
  const consumed = [
    'type',
    'tag',
    'server',
    'server_port',
    'password',
    'idle_session_check_interval',
    'idle_session_timeout',
    'min_idle_session',
    'tls',
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.server_port || 0),
    password: obj.password || '',
    idle_session_check_interval: obj.idle_session_check_interval || '30s',
    idle_session_timeout: obj.idle_session_timeout || '30s',
  };
  if (obj.min_idle_session !== undefined && Number(obj.min_idle_session) > 0) {
    config.min_idle_session = Number(obj.min_idle_session);
  }
  const tls = parseSingBoxTls(obj.tls);
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.tag || `AnyTLS-${config.server}`,
    type: 'anytls',
    config,
    anonymousOverrides: unknown ? { 'sing-box': { format: 'json', content: unknown } } : {},
  };
}

function parseMihomo(obj) {
  const consumed = [
    'name',
    'type',
    'server',
    'port',
    'password',
    'idle-session-check-interval',
    'idle-session-timeout',
    'min-idle-session',
    'udp',
    ...MIHOMO_TLS_KEYS,
  ];
  const config = {
    server: obj.server || '',
    server_port: Number(obj.port || 0),
    password: obj.password || '',
  };
  const checkInterval = formatSecondsToDuration(obj['idle-session-check-interval']);
  if (checkInterval) config.idle_session_check_interval = checkInterval;
  const timeout = formatSecondsToDuration(obj['idle-session-timeout']);
  if (timeout) config.idle_session_timeout = timeout;
  if (obj['min-idle-session'] !== undefined && Number(obj['min-idle-session']) > 0) {
    config.min_idle_session = Number(obj['min-idle-session']);
  }
  if (obj.udp === false) config.network = 'tcp';
  const tls = parseMihomoTls(obj, { implicitTls: true });
  if (tls) config.tls = tls;
  const unknown = extractUnknownFields(obj, consumed);
  return {
    name: obj.name || `AnyTLS-${config.server}`,
    type: 'anytls',
    config,
    anonymousOverrides: unknown ? { mihomo: { format: 'json', content: unknown } } : {},
  };
}

function toSingBox(node, ctx) {
  // Sing-box introduced `anytls` outbound in 1.12.0
  if (ctx?.version && compareVersions(ctx.version, '1.12.0') < 0) return null;
  const c = node.config || {};
  const out = { type: 'anytls', tag: node.name, server: c.server, server_port: Number(c.server_port), password: c.password };
  if (c.idle_session_check_interval) out.idle_session_check_interval = c.idle_session_check_interval;
  if (c.idle_session_timeout) out.idle_session_timeout = c.idle_session_timeout;
  if (Number(c.min_idle_session) > 0) out.min_idle_session = Number(c.min_idle_session);
  out.tls = buildSingBoxTls(c.tls, { version: ctx?.version, forceEnabled: true });
  return out;
}

function toMihomo(node) {
  const c = node.config || {};
  const out = {
    name: node.name,
    type: 'anytls',
    server: c.server,
    port: Number(c.server_port),
    password: c.password,
    udp: c.network !== 'tcp',
  };
  const checkInterval = parseDurationToSeconds(c.idle_session_check_interval);
  if (checkInterval !== undefined) out['idle-session-check-interval'] = checkInterval;
  const timeout = parseDurationToSeconds(c.idle_session_timeout);
  if (timeout !== undefined) out['idle-session-timeout'] = timeout;
  if (Number(c.min_idle_session) > 0) out['min-idle-session'] = Number(c.min_idle_session);
  applyMihomoTls(out, c.tls, {
    sniField: 'sni',
    emitTlsFlag: false,
    supportsReality: false,
    supportsClientFingerprint: true,
  });
  return out;
}

export default { type: 'anytls', spec, parseSingBox, parseMihomo, toSingBox, toMihomo };
