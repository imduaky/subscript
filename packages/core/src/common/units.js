/**
 * Shared bandwidth and Go-duration parsing/formatting helpers used across protocol modules.
 */

/**
 * Parse a bandwidth string or number into integer Mbps (minimum 1 when positive).
 * Supports `"1 Gbps"` -> `1000`, `"100 Mbps"` -> `100`, `"500 Kbps"` -> `1`, `"50"` -> `50`.
 */
export function parseBandwidthMbps(val) {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.max(1, Math.round(val)) : undefined;
  }
  const str = String(val).trim();
  if (!str) return undefined;
  const match = str.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z/]*)$/);
  if (!match) return undefined;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const rawUnit = match[2] || '';
  const unit = rawUnit.toLowerCase();

  let mbps;
  if (rawUnit === 'GBps' || rawUnit === 'GB/s') mbps = num * 8000;
  else if (rawUnit === 'MBps' || rawUnit === 'MB/s') mbps = num * 8;
  else if (rawUnit === 'KBps' || rawUnit === 'KB/s') mbps = (num * 8) / 1000;
  else if (rawUnit === 'Bps' || rawUnit === 'B/s') mbps = (num * 8) / 1_000_000;
  else if (unit === '' || unit === 'mbps' || unit === 'm' || unit === 'mb/s') mbps = num;
  else if (unit === 'gbps' || unit === 'g' || unit === 'gb/s') mbps = num * 1000;
  else if (unit === 'tbps' || unit === 't' || unit === 'tb/s') mbps = num * 1_000_000;
  else if (unit === 'kbps' || unit === 'k' || unit === 'kb/s') mbps = num / 1000;
  else if (unit === 'bps' || unit === 'b' || unit === 'b/s') mbps = num / 1_000_000;
  else mbps = num;

  return Math.max(1, Math.round(mbps));
}

function parseCompositeDurationMs(raw, { bareUnit = 'ms', allowZero = false } = {}) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return undefined;
    if (raw < 0 || (!allowZero && raw === 0)) return undefined;
    return bareUnit === 's' ? raw * 1000 : raw;
  }
  const s = String(raw).trim();
  if (!s) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0 || (!allowZero && n === 0)) return undefined;
    return bareUnit === 's' ? n * 1000 : n;
  }
  const tokenRe = /(\d+(?:\.\d+)?)(ms|d|h|m|s)/gi;
  let totalMs = 0;
  let matched = false;
  let lastIndex = 0;
  let m;
  while ((m = tokenRe.exec(s)) !== null) {
    if (m.index !== lastIndex) return undefined;
    lastIndex = tokenRe.lastIndex;
    matched = true;
    const num = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'ms') totalMs += num;
    else if (unit === 's') totalMs += num * 1000;
    else if (unit === 'm') totalMs += num * 60_000;
    else if (unit === 'h') totalMs += num * 3_600_000;
    else if (unit === 'd') totalMs += num * 86_400_000;
  }
  if (!matched || lastIndex !== s.length) return undefined;
  if (!allowZero && totalMs <= 0) return undefined;
  return totalMs;
}

export function parseDurationToMs(val) {
  const ms = parseCompositeDurationMs(val, { bareUnit: 'ms', allowZero: false });
  return ms === undefined ? undefined : Math.round(ms);
}

export function parseDurationToSeconds(val, { fallback, allowZero = false } = {}) {
  const ms = parseCompositeDurationMs(val, { bareUnit: 's', allowZero });
  if (ms === undefined) return fallback;
  if (ms === 0) return 0;
  return Math.max(1, Math.round(ms / 1000));
}

export function formatSecondsToDuration(val, { empty = '' } = {}) {
  if (val === undefined || val === null || val === '') return empty;
  if (typeof val === 'string' && /[a-z]/i.test(val)) return val.trim();
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return empty;
  return `${Math.round(num)}s`;
}

export function formatMsToDuration(val, { empty = '' } = {}) {
  if (val === undefined || val === null || val === '') return empty;
  if (typeof val === 'string' && /[a-z]/i.test(val)) return val.trim();
  const ms = Number(val);
  if (!Number.isFinite(ms) || ms <= 0) return empty;
  if (ms % 1000 === 0) return `${ms / 1000}s`;
  return `${Math.round(ms)}ms`;
}
