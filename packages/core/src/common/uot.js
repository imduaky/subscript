/**
 * Shared UDP over TCP (UoT) conversion & parsing module.
 *
 * Important cross-platform default difference:
 * - Sing-box defaults `udp_over_tcp: true` to version `2`.
 * - Mihomo defaults `udp-over-tcp: true` (when `udp-over-tcp-version` is omitted) to version `1`!
 *   Therefore we explicitly emit `udp-over-tcp-version` in Mihomo when version is specified.
 */

function normalizeUotVersion(raw, fallback) {
  const num = Number(raw);
  if (num === 1 || num === 2) return num;
  return fallback;
}

export function buildSingBoxUot(uot) {
  if (!uot || !uot.enabled) return undefined;
  if (uot.version !== undefined && uot.version !== '') {
    return { enabled: true, version: normalizeUotVersion(uot.version, 2) };
  }
  return true;
}

export function parseSingBoxUot(raw) {
  if (!raw) return undefined;
  if (raw === true) return { enabled: true, version: 2 };
  if (typeof raw === 'object' && raw.enabled) {
    return { enabled: true, version: normalizeUotVersion(raw.version, 2) };
  }
  return undefined;
}

export function buildMihomoUot(uot) {
  if (!uot || !uot.enabled) return undefined;
  return true;
}

/**
 * Apply both `udp-over-tcp` and `udp-over-tcp-version` onto a Mihomo proxy object.
 */
export function applyMihomoUot(out, uot) {
  if (!uot || !uot.enabled) return;
  out['udp-over-tcp'] = true;
  const ver = normalizeUotVersion(uot.version, 2);
  out['udp-over-tcp-version'] = ver;
}

/**
 * Parse Mihomo `udp-over-tcp` + `udp-over-tcp-version` (defaulting omitted version to `1` per Mihomo spec).
 */
export function parseMihomoUot(obj) {
  if (!obj || !obj['udp-over-tcp']) return undefined;
  const ver =
    obj['udp-over-tcp-version'] !== undefined
      ? normalizeUotVersion(obj['udp-over-tcp-version'], 1)
      : 1;
  return { enabled: true, version: ver };
}

export const MIHOMO_UOT_KEYS = ['udp-over-tcp', 'udp-over-tcp-version'];
