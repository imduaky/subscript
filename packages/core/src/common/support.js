/**
 * Shared target/version compatibility predicate so strategy nodes (`selector`, `urltest`)
 * never emit dangling references to members dropped by version gating or unsupported targets.
 */

import { compareVersions } from './ua.js';

export function isNodeSupportedForTarget(node, target, version) {
  if (!node || node._rawTag) return true;
  const type = node.type;
  const c = node.config || {};

  if (target === 'sing-box') {
    if (type === 'block') {
      return Boolean(version && compareVersions(version, '1.13.0') < 0);
    }
    if (type === 'anytls' || type === 'tailscale') {
      return !version || compareVersions(version, '1.12.0') >= 0;
    }
    if (type === 'naive') {
      return !version || compareVersions(version, '1.13.0') >= 0;
    }
    if (type === 'snell') {
      if (version && compareVersions(version, '1.14.0') < 0) return false;
      const v = Number(c.version || 4);
      return v === 4 || v === 6;
    }
    if (type === 'tuic') {
      // Sing-box only supports TUIC v5 (uuid), not TUIC v4 (token without uuid)
      return !(c.token && !c.uuid);
    }
    return true;
  }

  if (target === 'mihomo') {
    // Note: `block` is mapped to Mihomo's built-in `REJECT` inside selector/urltest
    if (type === 'shadowtls' || type === 'tor') return false;
    if (type === 'socks') {
      const v = String(c.version || '');
      return v !== '4' && v !== '4a';
    }
    if (type === 'tailscale') {
      return !version || compareVersions(version, '1.19.25') >= 0;
    }
    if (type === 'naive') {
      return !version || compareVersions(version, '1.19.36') >= 0;
    }
    return true;
  }

  return true;
}
