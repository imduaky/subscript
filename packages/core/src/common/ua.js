/**
 * Platform-aware User-Agent parsers and SemVer utilities.
 *
 * Platform-specific parsers are attached to their respective producer helpers:
 * - `lib.createSingBox().ua` / `parseSingBoxUa(ua)`
 *   Supports official Sing-box clients:
 *   - >= 1.14 format: `SFM (sing-box 1.14.0; language zh-Hans-CN)`,
 *     `SFI/1.14.0 (ios arm64e 18.3; sing-box 1.14.0; language zh-Hans-CN)`,
 *     supporting SFM, SFI, SFT, SFA, SFD, SFW, SFL.
 *   - <= 1.13 legacy format: `SFM/1.12.1 (Build 123; sing-box 1.12.1; language zh-Hans-CN)`,
 *     `SFA/1.12.1 (123; sing-box 1.12.1; language zh_CN)`.
 *   - Direct core UA: `sing-box/1.14.1` or `sing-box 1.14.1`.
 *
 * - `lib.createMihomo().ua` / `parseMihomoUa(ua)`
 *   Supports Mihomo ecosystem clients:
 *   - Mihomo core: `mihomo/v1.19.12` (or `mihomo/1.19.12`, `clash.meta/v1.18.0`)
 *   - Clash Verge Rev: `clash-verge/v2.4.0`
 *   - FlClash: `FlClash/v0.8.80 clash-verge Platform/android` (windows/macos/linux/android)
 *
 * Universal `parseUserAgent(ua)` combines both and is passed directly into Request Script `produce({ ua })`
 * as well as exposed via `lib.ua`.
 */

const SINGBOX_OFFICIAL_CLIENTS = {
  SFM: 'macos',
  SFI: 'ios',
  SFT: 'tvos',
  SFA: 'android',
  SFD: 'daemon',
  SFW: 'windows',
  SFL: 'linux',
};

export function createSemverInfo() {
  return {
    full: '',
    major: 0,
    minor: 0,
    patch: 0,
    prerelease: '',
    build: '',
    alphaVersion: 0,
  };
}

/**
 * Parse a SemVer string into structured components (compatible with sing-box alpha tags like `1.14.0-alpha.26`).
 * Tolerates optional leading `v` and 2-part versions like `1.14`.
 */
export function parseSemver(version) {
  const info = createSemverInfo();
  if (typeof version !== 'string' || version.trim() === '') {
    return info;
  }
  const cleaned = version.trim().replace(/^v/i, '');
  const fullMatch = cleaned.match(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/,
  );
  if (!fullMatch) {
    return info;
  }

  const [, major, minor, patch = '0', prerelease = '', build = ''] = fullMatch;
  const alphaMatch = prerelease.match(/(?:^|\.)alpha\.(\d+)(?:\.|$)/i);

  info.full = `${major}.${minor}.${patch}${prerelease ? `-${prerelease}` : ''}${build ? `+${build}` : ''}`;
  info.major = Number(major);
  info.minor = Number(minor);
  info.patch = Number(patch);
  info.prerelease = prerelease;
  info.build = build;
  info.alphaVersion = alphaMatch ? Number(alphaMatch[1]) : 0;
  return info;
}

function parseSemverTuple(ver) {
  if (ver && typeof ver === 'object' && typeof ver.major === 'number') {
    return [ver.major || 0, ver.minor || 0, ver.patch || 0];
  }
  const parsed = parseSemver(String(ver || ''));
  if (!parsed.full) return null;
  return [parsed.major, parsed.minor, parsed.patch];
}

/**
 * Compare two semver strings (or SemVer objects). Returns -1 if a < b, 0 if a == b, 1 if a > b.
 */
export function compareVersions(a, b) {
  const ta = parseSemverTuple(a) || [0, 0, 0];
  const tb = parseSemverTuple(b) || [0, 0, 0];
  for (let i = 0; i < 3; i += 1) {
    if (ta[i] < tb[i]) return -1;
    if (ta[i] > tb[i]) return 1;
  }
  const pa = a && typeof a === 'object' ? a : parseSemver(String(a || ''));
  const pb = b && typeof b === 'object' ? b : parseSemver(String(b || ''));
  // Stable release > prerelease of same x.y.z
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease && pb.prerelease && pa.prerelease !== pb.prerelease) {
    const aParts = pa.prerelease.split('.');
    const bParts = pb.prerelease.split('.');
    const maxLen = Math.max(aParts.length, bParts.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (aParts[i] === undefined) return -1;
      if (bParts[i] === undefined) return 1;
      const aNum = /^\d+$/.test(aParts[i]) ? Number(aParts[i]) : null;
      const bNum = /^\d+$/.test(bParts[i]) ? Number(bParts[i]) : null;
      if (aNum !== null && bNum !== null) {
        if (aNum !== bNum) return aNum < bNum ? -1 : 1;
      } else if (aParts[i] !== bParts[i]) {
        return aParts[i] < bParts[i] ? -1 : 1;
      }
    }
  }
  return 0;
}

/**
 * Parse a version range string into `{ min, max }` bounds (`*` represents an unbounded end).
 */
export function parseVersionRangeBounds(range) {
  const raw = String(range || '').trim();
  if (!raw || raw === '*') return { min: '*', max: '*' };

  const dashMatch = raw.match(/^([^\s]+)\s+-\s+([^\s]+)$/);
  if (dashMatch) {
    return {
      min: dashMatch[1].trim() || '*',
      max: dashMatch[2].trim() || '*',
    };
  }

  let min = '*';
  let max = '*';
  const clauses = raw.split(/\s+/).filter(Boolean);
  for (const clause of clauses) {
    const m = clause.match(/^(>=|<=|>|<|=)?\s*(.+)$/);
    if (!m) continue;
    const op = m[1] || '=';
    const target = m[2].trim();
    if (op === '>=' || op === '>') min = target;
    else if (op === '<=' || op === '<') max = target;
    else {
      min = target;
      max = target;
    }
  }
  return { min, max };
}

/**
 * Format `{ min, max }` bounds into canonical `min - max` string (empty string if unbounded `* - *`).
 */
export function formatVersionRangeBounds(min, max) {
  const lo = String(min || '').trim() || '*';
  const hi = String(max || '').trim() || '*';
  if (lo === '*' && hi === '*') return '';
  return `${lo} - ${hi}`;
}

function matchWildcardVersion(version, pattern) {
  const cleanVer = String(version || '').trim().replace(/^v/i, '');
  const cleanPat = String(pattern || '').trim().replace(/^v/i, '');
  if (cleanPat === '*') return true;
  if (cleanPat.endsWith('.*')) {
    const prefix = cleanPat.slice(0, -1);
    return cleanVer.startsWith(prefix);
  }
  return null;
}

/**
 * Evaluate version ranges:
 * - Canonical range: `"1.11.0 - *"`, `"* - 1.13.0"`, `"1.11.0 - 1.14.1"`, `"* - *"`
 * - Wildcard prefix: `"1.14.*"`
 * - Comparator form: `">=1.11.0"`, `"<1.12.0"`, `">=1.11.0 <1.14.0"`, `"=1.14.1"`, `"*"`
 */
export function matchesVersionRange(version, range) {
  const raw = String(range || '').trim();
  if (!raw || raw === '*' || raw === '* - *') return true;
  const verStr =
    version && typeof version === 'object' ? String(version.full || '') : String(version || '');
  if (!verStr) return true;

  const dashMatch = raw.match(/^([^\s]+)\s+-\s+([^\s]+)$/);
  if (dashMatch) {
    const min = dashMatch[1].trim();
    const max = dashMatch[2].trim();
    if (min && min !== '*') {
      const w = matchWildcardVersion(verStr, min);
      if (w === null ? compareVersions(verStr, min) < 0 : !w) return false;
    }
    if (max && max !== '*') {
      const w = matchWildcardVersion(verStr, max);
      if (w === null ? compareVersions(verStr, max) > 0 : !w) return false;
    }
    return true;
  }

  const singleWildcard = matchWildcardVersion(verStr, raw);
  if (singleWildcard !== null) return singleWildcard;

  const clauses = raw.split(/\s+/).filter(Boolean);
  return clauses.every((clause) => {
    const match = clause.match(/^(>=|<=|>|<|=)?\s*(.+)$/);
    if (!match) return true;
    const op = match[1] || '=';
    const target = match[2];
    if (target === '*') return true;
    const cmp = compareVersions(verStr, target);
    if (op === '>=') return cmp >= 0;
    if (op === '<=') return cmp <= 0;
    if (op === '>') return cmp > 0;
    if (op === '<') return cmp < 0;
    return cmp === 0;
  });
}

function applyUaLanguage(info, language) {
  const rawLang = String(language || '').trim();
  info.language = rawLang;
  const normalized = rawLang.replaceAll('-', '_').toLowerCase();
  if (!normalized) return;

  if (/^zh(?:_|$)/.test(normalized)) {
    if (/(?:^|_)(?:hant|tw|hk|mo)(?:_|$)/.test(normalized)) {
      info.isZhTW = true;
    } else {
      info.isZhCN = true;
    }
  } else if (/^en(?:_|$)/.test(normalized)) {
    info.isEnUS = true;
  } else if (/^fa(?:_|$)/.test(normalized)) {
    info.isFa = true;
  } else if (/^ru(?:_|$)/.test(normalized)) {
    info.isRu = true;
  }
}

/**
 * Parse a Sing-box User-Agent string (supporting official clients for both >=1.14 and <=1.13).
 */
export function parseSingBoxUa(uaString = '') {
  const raw = String(uaString || '').trim();
  const info = {
    raw,
    matched: false,
    core: 'sing-box',
    client: 'unknown',
    platform: 'unknown',
    SFM: false,
    SFI: false,
    SFT: false,
    SFA: false,
    SFD: false,
    SFW: false,
    SFL: false,
    language: '',
    isZhCN: false,
    isZhTW: false,
    isEnUS: false,
    isFa: false,
    isRu: false,
    version: createSemverInfo(),
    appVersion: createSemverInfo(),
    build: '',
    isLegacyUa: false,
  };

  if (!raw) return info;

  // 1. Sing-box 1.14+ official client format:
  //    e.g. `SFM (sing-box 1.14.0; language zh-Hans-CN)`
  //    or   `SFI/1.14.0 (ios arm64e 18.3; sing-box 1.14.0; language zh-Hans-CN)`
  const v114Direct = raw.match(
    /^([A-Z]{3})\s+\(sing-box\s+([^;()\s]+);\s*language\s+([^)]+)\)$/,
  );
  if (v114Direct && SINGBOX_OFFICIAL_CLIENTS[v114Direct[1]]) {
    const code = v114Direct[1];
    const ver = parseSemver(v114Direct[2]);
    if (ver.full) {
      info.matched = true;
      info.client = code;
      info.platform = SINGBOX_OFFICIAL_CLIENTS[code];
      info[code] = true;
      info.version = ver;
      applyUaLanguage(info, v114Direct[3]);
      return info;
    }
  }

  // 2. Legacy <= 1.13 (or slash-versioned 1.14) official client format:
  //    e.g. `SFM/1.12.1 (Build 123; sing-box 1.12.1; language zh-Hans-CN)`
  //    or   `SFA/1.12.1 (123; sing-box 1.12.1; language zh_CN)`
  //    or   `SFI/1.14.0 (ios arm64e 18.3; sing-box 1.14.0; language zh-Hans-CN)`
  const slashOfficial = raw.match(
    /^([A-Z]{3})\/(\S+)\s+\((?:Build\s+)?([^;]+);\s*sing-box\s+([^;()\s]+);\s*language\s+([^)]+)\)$/,
  );
  if (slashOfficial && SINGBOX_OFFICIAL_CLIENTS[slashOfficial[1]]) {
    const code = slashOfficial[1];
    const appVer = parseSemver(slashOfficial[2]);
    const coreVer = parseSemver(slashOfficial[4]);
    const effectiveVer = coreVer.full ? coreVer : appVer;
    if (effectiveVer.full) {
      info.matched = true;
      info.client = code;
      info.platform = SINGBOX_OFFICIAL_CLIENTS[code];
      info[code] = true;
      info.version = effectiveVer;
      info.appVersion = appVer;
      info.build = String(slashOfficial[3] || '').trim();
      info.isLegacyUa = compareVersions(effectiveVer, '1.14.0') < 0;
      applyUaLanguage(info, slashOfficial[5]);
      return info;
    }
  }

  // 3. Direct sing-box core UA: `sing-box/1.14.1` or `sing-box 1.14.1`
  const coreMatch = raw.match(/\bsing-box(?:\/|\s+)v?(\d+\.\d+(?:\.\d+)?(?:-[^\s;)]+)?)/i);
  if (coreMatch) {
    const ver = parseSemver(coreMatch[1]);
    info.matched = true;
    info.client = 'sing-box';
    info.version = ver;
    if (/\bmacos\b|\bdarwin\b/i.test(raw)) info.platform = 'macos';
    else if (/\bios\b|\biphone\b|\bipad\b/i.test(raw)) info.platform = 'ios';
    else if (/\bandroid\b/i.test(raw)) info.platform = 'android';
    else if (/\bwindows\b|\bwin64\b/i.test(raw)) info.platform = 'windows';
    else if (/\blinux\b/i.test(raw)) info.platform = 'linux';
    return info;
  }

  // 4. Bare official client prefix without parentheses, e.g. `SFM/1.14.0`
  const bareOfficial = raw.match(/\b(SFM|SFI|SFT|SFA|SFD|SFW|SFL)\/v?(\d+\.\d+(?:\.\d+)?(?:-[^\s;)]+)?)/);
  if (bareOfficial && SINGBOX_OFFICIAL_CLIENTS[bareOfficial[1]]) {
    const code = bareOfficial[1];
    info.matched = true;
    info.client = code;
    info.platform = SINGBOX_OFFICIAL_CLIENTS[code];
    info[code] = true;
    info.version = parseSemver(bareOfficial[2]);
    return info;
  }

  return info;
}

function normalizeOsPlatform(rawOs = '') {
  const s = String(rawOs || '').trim().toLowerCase();
  if (!s) return 'unknown';
  if (s === 'darwin' || s === 'macos' || s === 'osx') return 'macos';
  if (s === 'windows' || s === 'win' || s === 'win32' || s === 'win64') return 'windows';
  if (s === 'android') return 'android';
  if (s === 'linux') return 'linux';
  if (s === 'ios' || s === 'iphone' || s === 'ipad') return 'ios';
  return s;
}

/**
 * Parse a Mihomo ecosystem User-Agent string:
 * - FlClash: `FlClash/v0.8.80 clash-verge Platform/android`
 * - Clash Verge Rev: `clash-verge/v2.4.0`
 * - Mihomo core: `mihomo/v1.19.12` (and `clash.meta/v1.18.0`)
 */
export function parseMihomoUa(uaString = '') {
  const raw = String(uaString || '').trim();
  const info = {
    raw,
    matched: false,
    core: 'mihomo',
    client: 'unknown',
    platform: 'unknown',
    isMihomoCore: false,
    isClashVergeRev: false,
    isFlClash: false,
    version: createSemverInfo(),
    coreVersion: createSemverInfo(),
    appVersion: createSemverInfo(),
  };

  if (!raw) return info;

  // 1. FlClash (MUST precede clash-verge because FlClash UA contains `clash-verge` token!)
  //    Exact upstream format: `FlClash/v0.8.80 clash-verge Platform/android`
  const flMatch = raw.match(/\bFlClash\/v?(\d+\.\d+(?:\.\d+)?(?:-[^\s;)]+)?)/);
  if (flMatch) {
    const ver = parseSemver(flMatch[1]);
    const platMatch = raw.match(/\bPlatform\/([A-Za-z0-9_-]+)/i);
    info.matched = true;
    info.client = 'flclash';
    info.isFlClash = true;
    info.version = ver;
    info.appVersion = ver;
    if (platMatch) info.platform = normalizeOsPlatform(platMatch[1]);
    return info;
  }

  // 2. Clash Verge Rev: `clash-verge/v2.4.0`
  const cvMatch = raw.match(/\bclash-verge\/v?(\d+\.\d+(?:\.\d+)?(?:-[^\s;)]+)?)/i);
  if (cvMatch) {
    const ver = parseSemver(cvMatch[1]);
    info.matched = true;
    info.client = 'clash-verge-rev';
    info.isClashVergeRev = true;
    info.version = ver;
    info.appVersion = ver;
    return info;
  }

  // 3. Mihomo core: `mihomo/v1.19.12` (or `clash.meta/v1.18.0`)
  const mhMatch =
    raw.match(/\bmihomo\/v?(\d+\.\d+(?:\.\d+)?(?:-[^\s;)]+)?)/i) ||
    raw.match(/\bclash\.meta\/v?(\d+\.\d+(?:\.\d+)?(?:-[^\s;)]+)?)/i);
  if (mhMatch) {
    const ver = parseSemver(mhMatch[1]);
    info.matched = true;
    info.client = 'mihomo';
    info.isMihomoCore = true;
    info.version = ver;
    info.coreVersion = ver;
    return info;
  }

  return info;
}

/**
 * Universal User-Agent parser combining platform-specific parsers.
 * Passed directly to Request Script `produce({ ua })` and exposed via `lib.ua.parse()`.
 */
export function parseUserAgent(uaString = '') {
  const raw = String(uaString || '').trim();
  const singBox = parseSingBoxUa(raw);
  const mihomo = parseMihomoUa(raw);

  if (singBox.matched) {
    return {
      raw,
      target: 'sing-box',
      client: singBox.client,
      platform: singBox.platform,
      version: singBox.version,
      versionString: singBox.version.full,
      isSingBox: true,
      isMihomo: false,
      language: singBox.language,
      isZhCN: singBox.isZhCN,
      isZhTW: singBox.isZhTW,
      isEnUS: singBox.isEnUS,
      isFa: singBox.isFa,
      isRu: singBox.isRu,
      singBox,
      mihomo,
    };
  }

  if (mihomo.matched) {
    return {
      raw,
      target: 'mihomo',
      client: mihomo.client,
      platform: mihomo.platform,
      version: mihomo.version,
      versionString: mihomo.version.full,
      isSingBox: false,
      isMihomo: true,
      language: '',
      isZhCN: false,
      isZhTW: false,
      isEnUS: false,
      isFa: false,
      isRu: false,
      singBox,
      mihomo,
    };
  }

  return {
    raw,
    target: 'unknown',
    client: 'unknown',
    platform: 'unknown',
    version: createSemverInfo(),
    versionString: '',
    isSingBox: false,
    isMihomo: false,
    language: '',
    isZhCN: false,
    isZhTW: false,
    isEnUS: false,
    isFa: false,
    isRu: false,
    singBox,
    mihomo,
  };
}
