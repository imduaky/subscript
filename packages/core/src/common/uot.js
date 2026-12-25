/**
 * Shared UDP over TCP (UoT) conversion & parsing module.
 */

export function buildSingBoxUot(uot) {
  if (!uot || !uot.enabled) return undefined;
  if (uot.version) {
    return { enabled: true, version: Number(uot.version) };
  }
  return true;
}

export function parseSingBoxUot(raw) {
  if (!raw) return undefined;
  if (raw === true) return { enabled: true, version: 2 };
  if (typeof raw === 'object' && raw.enabled) {
    return { enabled: true, version: Number(raw.version || 2) };
  }
  return undefined;
}

export function buildMihomoUot(uot) {
  if (!uot || !uot.enabled) return undefined;
  return true;
}
