/**
 * Shared full TLS / uTLS / Reality / ECH conversion & parsing module for Sing-box and Mihomo.
 */

export const TLS_VERSIONS = ['', '1.0', '1.1', '1.2', '1.3'];
export const UTLS_FINGERPRINTS = [
  '',
  'chrome',
  'firefox',
  'edge',
  'safari',
  '360',
  'qq',
  'ios',
  'android',
  'random',
  'randomized',
];

export function toStringList(val) {
  if (Array.isArray(val)) return val.map((s) => String(s).trim()).filter(Boolean);
  if (typeof val === 'string') {
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function buildSingBoxTls(tls) {
  if (!tls || !tls.enabled) return undefined;
  const out = { enabled: true };
  if (tls.disable_sni) out.disable_sni = true;
  if (tls.server_name) out.server_name = tls.server_name;
  if (tls.insecure) out.insecure = true;

  const alpn = toStringList(tls.alpn);
  if (alpn.length > 0) out.alpn = alpn;

  if (tls.min_version) out.min_version = tls.min_version;
  if (tls.max_version) out.max_version = tls.max_version;

  const ciphers = toStringList(tls.cipher_suites);
  if (ciphers.length > 0) out.cipher_suites = ciphers;

  if (tls.certificate) out.certificate = tls.certificate;

  if (tls.ech?.enabled) {
    const ech = { enabled: true };
    if (tls.ech.pq_signature_schemes_enabled) ech.pq_signature_schemes_enabled = true;
    if (tls.ech.dynamic_record_sizing_disabled) ech.dynamic_record_sizing_disabled = true;
    const echCfg = toStringList(tls.ech.config);
    if (echCfg.length > 0) ech.config = echCfg;
    out.ech = ech;
  }

  const fp = tls.utls?.enabled ? tls.utls.fingerprint : tls.utls_fingerprint;
  if (fp) {
    out.utls = { enabled: true, fingerprint: fp };
  }

  if (tls.reality?.enabled) {
    out.reality = {
      enabled: true,
      public_key: tls.reality.public_key || '',
      short_id: tls.reality.short_id || '',
    };
  }
  return out;
}

export function parseSingBoxTls(rawTls) {
  if (!rawTls || !rawTls.enabled) return undefined;
  return {
    enabled: true,
    disable_sni: Boolean(rawTls.disable_sni),
    server_name: rawTls.server_name || '',
    insecure: Boolean(rawTls.insecure),
    alpn: toStringList(rawTls.alpn),
    min_version: rawTls.min_version || '',
    max_version: rawTls.max_version || '',
    cipher_suites: toStringList(rawTls.cipher_suites),
    certificate: Array.isArray(rawTls.certificate)
      ? rawTls.certificate.join('\n')
      : rawTls.certificate || '',
    ech: rawTls.ech?.enabled
      ? {
          enabled: true,
          pq_signature_schemes_enabled: Boolean(rawTls.ech.pq_signature_schemes_enabled),
          dynamic_record_sizing_disabled: Boolean(rawTls.ech.dynamic_record_sizing_disabled),
          config: toStringList(rawTls.ech.config),
        }
      : undefined,
    utls_fingerprint: rawTls.utls?.enabled ? rawTls.utls.fingerprint || '' : '',
    utls: rawTls.utls?.enabled
      ? { enabled: true, fingerprint: rawTls.utls.fingerprint || '' }
      : undefined,
    reality: rawTls.reality?.enabled
      ? {
          enabled: true,
          public_key: rawTls.reality.public_key || '',
          short_id: rawTls.reality.short_id || '',
        }
      : undefined,
  };
}

export function applyMihomoTls(out, tls) {
  if (!tls || !tls.enabled) return;
  out.tls = true;
  if (tls.server_name) {
    out.servername = tls.server_name;
    out.sni = tls.server_name;
  }
  if (tls.insecure) out['skip-cert-verify'] = true;
  const alpn = toStringList(tls.alpn);
  if (alpn.length > 0) out.alpn = alpn;
  const fp = tls.utls?.enabled ? tls.utls.fingerprint : tls.utls_fingerprint;
  if (fp) out['client-fingerprint'] = fp;
  if (tls.certificate) out.fingerprint = tls.certificate;
  if (tls.reality?.enabled) {
    out['reality-opts'] = {
      'public-key': tls.reality.public_key || '',
      'short-id': tls.reality.short_id || '',
    };
  }
}

export function parseMihomoTls(obj) {
  if (!obj.tls && !obj.sni && !obj.servername && !obj['reality-opts']) return undefined;
  const fp = obj['client-fingerprint'] || '';
  return {
    enabled: true,
    disable_sni: false,
    server_name: obj.sni || obj.servername || obj.server || '',
    insecure: Boolean(obj['skip-cert-verify']),
    alpn: toStringList(obj.alpn),
    min_version: '',
    max_version: '',
    cipher_suites: [],
    certificate: '',
    utls_fingerprint: fp,
    utls: fp ? { enabled: true, fingerprint: fp } : undefined,
    reality: obj['reality-opts']
      ? {
          enabled: true,
          public_key: obj['reality-opts']['public-key'] || '',
          short_id: obj['reality-opts']['short-id'] || '',
        }
      : undefined,
  };
}

export const MIHOMO_TLS_KEYS = [
  'tls',
  'sni',
  'servername',
  'skip-cert-verify',
  'alpn',
  'client-fingerprint',
  'reality-opts',
];
