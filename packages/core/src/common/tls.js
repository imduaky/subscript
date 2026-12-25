/**
 * Shared full TLS / uTLS / Reality / ECH conversion & parsing module for Sing-box and Mihomo.
 *
 * Key versioned & cross-platform rules:
 * - Sing-box >= 1.13.0 REMOVED `ech.pq_signature_schemes_enabled` and
 *   `ech.dynamic_record_sizing_disabled` (fatal unknown-field error if emitted) and ADDED
 *   `ech.query_server_name`, `certificate_public_key_sha256`, and mTLS `client_certificate*`.
 * - Sing-box >= 1.12.0 ADDED `curve_preferences`, `fragment`, `fragment_fallback_delay`,
 *   `record_fragment`, `kernel_tx`, `kernel_rx`.
 * - Sing-box `naive` outbound (Cronet stack) ONLY supports `server_name`, `certificate`,
 *   `certificate_path`, and `ech`.
 * - Mihomo uses `servername` ONLY for `vmess`/`vless`, and `sni` ONLY for `trojan`/`hysteria`/
 *   `hysteria2`/`tuic`/`anytls`/`http`/`socks5`/`naive`.
 * - Mihomo `tls: true` is ONLY for optional-TLS protocols (`vmess`/`vless`/`http`/`socks5`),
 *   NOT always-TLS protocols (`trojan`/`hysteria`/`hysteria2`/`tuic`/`anytls`).
 * - Mihomo `fingerprint` is a SHA-256 certificate pin hash (NOT PEM certificate text!).
 * - Mihomo `ech-opts` uses `{ enable: true, config: "<single-string>", "query-server-name"?: ... }`.
 */

import { compareVersions } from './ua.js';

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

/**
 * Parse PEM / ECH config lines without corrupting base64 or PEM headers by splitting on commas.
 */
function normalizePemOrConfigLines(val) {
  if (Array.isArray(val)) return val.map((s) => String(s).trim()).filter(Boolean);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.includes('-----BEGIN')) {
      return trimmed
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return trimmed
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function buildSingBoxEch(echRaw, version) {
  if (!echRaw?.enabled) return undefined;
  const ech = { enabled: true };
  const isAtLeast113 = !version || compareVersions(version, '1.13.0') >= 0;

  // `pq_signature_schemes_enabled` and `dynamic_record_sizing_disabled` were deprecated in 1.12 and removed in 1.13
  if (!isAtLeast113) {
    if (echRaw.pq_signature_schemes_enabled) ech.pq_signature_schemes_enabled = true;
    if (echRaw.dynamic_record_sizing_disabled) ech.dynamic_record_sizing_disabled = true;
  }
  const echCfg = normalizePemOrConfigLines(echRaw.config);
  if (echCfg.length > 0) ech.config = echCfg;
  if (echRaw.config_path) ech.config_path = String(echRaw.config_path);
  if (isAtLeast113 && echRaw.query_server_name) {
    ech.query_server_name = String(echRaw.query_server_name);
  }
  return ech;
}

/**
 * Build a Sing-box `OutboundTLSOptions` object.
 *
 * @param {object} tls
 * @param {{ version?: string, forceEnabled?: boolean, naiveOnly?: boolean }} [opts]
 */
export function buildSingBoxTls(tls, opts = {}) {
  const version = opts?.version || '';
  const forceEnabled = Boolean(opts?.forceEnabled);
  const naiveOnly = Boolean(opts?.naiveOnly);

  if (!tls || !tls.enabled) {
    return forceEnabled ? { enabled: true } : undefined;
  }

  const out = { enabled: true };
  if (tls.server_name) out.server_name = tls.server_name;
  if (tls.certificate) out.certificate = tls.certificate;
  if (tls.certificate_path) out.certificate_path = tls.certificate_path;

  const ech = buildSingBoxEch(tls.ech, version);
  if (ech) out.ech = ech;

  // Sing-box Naive outbound (Cronet stack) only supports server_name, certificate, certificate_path, ech
  if (naiveOnly) {
    return out;
  }

  if (tls.disable_sni) out.disable_sni = true;
  if (tls.insecure) out.insecure = true;

  const alpn = toStringList(tls.alpn);
  if (alpn.length > 0) out.alpn = alpn;

  if (tls.min_version) out.min_version = tls.min_version;
  if (tls.max_version) out.max_version = tls.max_version;

  const ciphers = toStringList(tls.cipher_suites);
  if (ciphers.length > 0) out.cipher_suites = ciphers;

  const isAtLeast112 = !version || compareVersions(version, '1.12.0') >= 0;
  const isAtLeast113 = !version || compareVersions(version, '1.13.0') >= 0;

  if (isAtLeast112) {
    const curves = toStringList(tls.curve_preferences);
    if (curves.length > 0) out.curve_preferences = curves;
    if (tls.fragment) out.fragment = true;
    if (tls.fragment_fallback_delay) out.fragment_fallback_delay = tls.fragment_fallback_delay;
    if (tls.record_fragment) out.record_fragment = true;
    if (tls.kernel_tx) out.kernel_tx = true;
    if (tls.kernel_rx) out.kernel_rx = true;
  }

  if (isAtLeast113) {
    const pubKeyHashes = toStringList(tls.certificate_public_key_sha256);
    if (pubKeyHashes.length > 0) out.certificate_public_key_sha256 = pubKeyHashes;
    if (tls.client_certificate) out.client_certificate = tls.client_certificate;
    if (tls.client_certificate_path) out.client_certificate_path = tls.client_certificate_path;
    if (tls.client_key) out.client_key = tls.client_key;
    if (tls.client_key_path) out.client_key_path = tls.client_key_path;
  }

  const utlsExplicitDisabled = tls.utls && tls.utls.enabled === false;
  const utlsEnabled = !utlsExplicitDisabled && Boolean(tls.utls?.enabled || tls.utls_fingerprint);
  const fp = tls.utls?.enabled ? tls.utls.fingerprint : tls.utls_fingerprint;
  if (utlsEnabled) {
    out.utls = fp ? { enabled: true, fingerprint: fp } : { enabled: true };
  }

  if (tls.reality?.enabled) {
    const reality = {
      enabled: true,
      public_key: tls.reality.public_key || '',
    };
    if (tls.reality.short_id) reality.short_id = tls.reality.short_id;
    out.reality = reality;
  }
  return out;
}

export function parseSingBoxTls(rawTls) {
  if (!rawTls || !rawTls.enabled) return undefined;
  const parsed = {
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
          config: normalizePemOrConfigLines(rawTls.ech.config),
          ...(rawTls.ech.config_path ? { config_path: rawTls.ech.config_path } : {}),
          ...(rawTls.ech.query_server_name
            ? { query_server_name: rawTls.ech.query_server_name }
            : {}),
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

  if (rawTls.certificate_path) parsed.certificate_path = rawTls.certificate_path;
  if (rawTls.certificate_public_key_sha256) {
    parsed.certificate_public_key_sha256 = toStringList(rawTls.certificate_public_key_sha256);
  }
  if (rawTls.curve_preferences) parsed.curve_preferences = toStringList(rawTls.curve_preferences);
  if (rawTls.fragment) parsed.fragment = true;
  if (rawTls.fragment_fallback_delay) parsed.fragment_fallback_delay = rawTls.fragment_fallback_delay;
  if (rawTls.record_fragment) parsed.record_fragment = true;
  if (rawTls.kernel_tx) parsed.kernel_tx = true;
  if (rawTls.kernel_rx) parsed.kernel_rx = true;
  if (rawTls.client_certificate) {
    parsed.client_certificate = Array.isArray(rawTls.client_certificate)
      ? rawTls.client_certificate.join('\n')
      : rawTls.client_certificate;
  }
  if (rawTls.client_certificate_path) parsed.client_certificate_path = rawTls.client_certificate_path;
  if (rawTls.client_key) {
    parsed.client_key = Array.isArray(rawTls.client_key)
      ? rawTls.client_key.join('\n')
      : rawTls.client_key;
  }
  if (rawTls.client_key_path) parsed.client_key_path = rawTls.client_key_path;

  return parsed;
}

/**
 * Apply canonical TLS settings to a Mihomo proxy object.
 *
 * @param {object} out
 * @param {object} tls
 * @param {{
 *   sniField?: 'servername' | 'sni',
 *   emitTlsFlag?: boolean,
 *   supportsReality?: boolean,
 *   supportsClientFingerprint?: boolean,
 *   supportsDisableSni?: boolean,
 *   supportsEch?: boolean,
 * }} [opts]
 */
export function applyMihomoTls(out, tls, opts = {}) {
  if (!tls || !tls.enabled) return;
  const {
    sniField = 'servername',
    emitTlsFlag = true,
    supportsReality = false,
    supportsClientFingerprint = true,
    supportsDisableSni = false,
    supportsEch = true,
  } = opts;

  if (emitTlsFlag) {
    out.tls = true;
  }
  if (tls.server_name) {
    out[sniField] = tls.server_name;
  }
  if (supportsDisableSni && tls.disable_sni) {
    out['disable-sni'] = true;
  }
  if (tls.insecure) {
    out['skip-cert-verify'] = true;
  }
  const alpn = toStringList(tls.alpn);
  if (alpn.length > 0) out.alpn = alpn;

  if (supportsClientFingerprint && !(tls.utls && tls.utls.enabled === false)) {
    const fp = tls.utls?.enabled ? tls.utls.fingerprint : tls.utls_fingerprint;
    if (fp) out['client-fingerprint'] = fp;
  }

  // `fingerprint` in Mihomo is a SHA-256 cert pin hash, NOT a PEM certificate!
  if (tls.fingerprint) {
    out.fingerprint = tls.fingerprint;
  } else if (Array.isArray(tls.certificate_public_key_sha256) && tls.certificate_public_key_sha256[0]) {
    out.fingerprint = tls.certificate_public_key_sha256[0];
  }
  if (tls.certificate || tls.client_certificate) {
    const rawCert = tls.certificate || tls.client_certificate;
    out.certificate = Array.isArray(rawCert) ? rawCert.join('\n') : rawCert;
  }
  if (tls.private_key || tls.client_key) {
    const rawKey = tls.private_key || tls.client_key;
    out['private-key'] = Array.isArray(rawKey) ? rawKey.join('\n') : rawKey;
  }

  if (supportsEch && tls.ech?.enabled) {
    const echOpts = { enable: true };
    const cfgVal = Array.isArray(tls.ech.config)
      ? tls.ech.config.join('\n')
      : String(tls.ech.config || '').trim();
    if (cfgVal) echOpts.config = cfgVal;
    if (tls.ech.query_server_name) echOpts['query-server-name'] = tls.ech.query_server_name;
    out['ech-opts'] = echOpts;
  }

  if (supportsReality && tls.reality?.enabled) {
    const realityOpts = {
      'public-key': tls.reality.public_key || '',
    };
    if (tls.reality.short_id) realityOpts['short-id'] = tls.reality.short_id;
    if (tls.reality.support_x25519mlkem768) {
      realityOpts['support-x25519mlkem768'] = true;
    }
    out['reality-opts'] = realityOpts;
  }
}

/**
 * Parse TLS fields from a Mihomo proxy object.
 * Set `implicitTls: true` for always-TLS protocols (`trojan`, `hysteria`, `hysteria2`, `tuic`, `anytls`, `naive`)
 * so `skip-cert-verify` / `alpn` / `client-fingerprint` / `ech-opts` are never dropped when `sni` is omitted.
 */
export function parseMihomoTls(obj, opts = {}) {
  const implicitTls = Boolean(opts?.implicitTls);
  if (!implicitTls) {
    if (obj.tls === false) return undefined;
    if (
      !obj.tls &&
      !obj.sni &&
      !obj.servername &&
      !obj['reality-opts'] &&
      !obj['ech-opts']?.enable
    ) {
      return undefined;
    }
  }

  const fp = obj['client-fingerprint'] || '';
  const echRaw = obj['ech-opts'];
  const parsed = {
    enabled: true,
    disable_sni: Boolean(obj['disable-sni']),
    server_name: obj.sni || obj.servername || '',
    insecure: Boolean(obj['skip-cert-verify']),
    alpn: toStringList(obj.alpn),
    min_version: '',
    max_version: '',
    cipher_suites: [],
    certificate: obj.certificate || '',
    utls_fingerprint: fp,
    utls: fp ? { enabled: true, fingerprint: fp } : undefined,
    ech: echRaw?.enable
      ? {
          enabled: true,
          config: normalizePemOrConfigLines(echRaw.config),
          ...(echRaw['query-server-name']
            ? { query_server_name: echRaw['query-server-name'] }
            : {}),
        }
      : undefined,
    reality: obj['reality-opts']
      ? {
          enabled: true,
          public_key: obj['reality-opts']['public-key'] || '',
          short_id: obj['reality-opts']['short-id'] || '',
          ...(obj['reality-opts']['support-x25519mlkem768']
            ? { support_x25519mlkem768: true }
            : {}),
        }
      : undefined,
  };

  if (obj.fingerprint) parsed.fingerprint = obj.fingerprint;
  if (obj['private-key']) parsed.private_key = obj['private-key'];

  return parsed;
}

export const MIHOMO_TLS_KEYS = [
  'tls',
  'sni',
  'servername',
  'disable-sni',
  'skip-cert-verify',
  'alpn',
  'client-fingerprint',
  'fingerprint',
  'certificate',
  'private-key',
  'ech-opts',
  'reality-opts',
];
