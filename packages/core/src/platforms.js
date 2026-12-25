/**
 * Extensible target platform registry with explicit release channels (`stable` / `testing`)
 * and a rolling 2-year support window (versions older than 2 years are dropped).
 *
 * - Sing-box:
 *   - Minimum supported version: `1.11.0` (drops `< 1.11.0`, which are >2 years old).
 *   - Channels: `stable` (`1.11.x` – `1.14.x`) and `testing` (ONLY latest `1.15.x` pre-release line).
 * - Mihomo:
 *   - Minimum supported version: `1.19.0` (drops `< 1.19.0`, which are >2 years old).
 *   - Channels: `stable` only (`1.19.x`).
 */

import { compareVersions, parseSemver } from './common/ua.js';

export const VERSION_CHANNELS = ['stable', 'testing'];

const SINGBOX_STABLE_VERSIONS = [
  '1.14.11',
  '1.14.10',
  '1.14.9',
  '1.14.8',
  '1.14.7',
  '1.14.6',
  '1.14.5',
  '1.14.4',
  '1.14.3',
  '1.14.2',
  '1.14.1',
  '1.14.0',
  '1.13.21',
  '1.13.15',
  '1.13.10',
  '1.13.4',
  '1.13.0',
  '1.12.25',
  '1.12.20',
  '1.12.12',
  '1.12.0',
  '1.11.15',
  '1.11.10',
  '1.11.0',
];

const SINGBOX_TESTING_VERSIONS = [
  '1.15.0-beta.6',
  '1.15.0-beta.5',
  '1.15.0-beta.4',
  '1.15.0-beta.3',
  '1.15.0-beta.2',
  '1.15.0-beta.1',
];

const MIHOMO_STABLE_VERSIONS = [
  '1.19.36',
  '1.19.35',
  '1.19.34',
  '1.19.30',
  '1.19.25',
  '1.19.22',
  '1.19.20',
  '1.19.16',
  '1.19.14',
  '1.19.12',
  '1.19.10',
  '1.19.6',
  '1.19.0',
];

export const TARGET_PLATFORMS = [
  {
    id: 'sing-box',
    label: 'Sing-box',
    defaultFormat: 'json',
    defaultChannel: 'stable',
    supportedChannels: ['stable', 'testing'],
    minSupportedVersion: '1.11.0',
    testingMinorPrefix: '1.15.',
    defaultVersion: '1.14.11',
    importSupported: true,
    githubRepo: 'SagerNet/sing-box',
    channels: {
      stable: {
        defaultVersion: '1.14.11',
        versions: SINGBOX_STABLE_VERSIONS,
      },
      testing: {
        defaultVersion: '1.15.0-beta.6',
        minorPrefix: '1.15.',
        versions: SINGBOX_TESTING_VERSIONS,
      },
    },
    knownVersions: SINGBOX_STABLE_VERSIONS,
  },
  {
    id: 'mihomo',
    label: 'Mihomo',
    defaultFormat: 'yaml',
    defaultChannel: 'stable',
    supportedChannels: ['stable'],
    minSupportedVersion: '1.19.0',
    testingMinorPrefix: '',
    defaultVersion: '1.19.36',
    importSupported: true,
    githubRepo: 'MetaCubeX/mihomo',
    channels: {
      stable: {
        defaultVersion: '1.19.36',
        versions: MIHOMO_STABLE_VERSIONS,
      },
    },
    knownVersions: MIHOMO_STABLE_VERSIONS,
  },
];

export function getTargetPlatform(id) {
  return TARGET_PLATFORMS.find((p) => p.id === id) || null;
}

export function getPlatformChannels(targetId) {
  const platform = getTargetPlatform(targetId);
  return platform?.supportedChannels ? [...platform.supportedChannels] : ['stable'];
}

export function getPlatformVersions(targetId, channel = 'stable') {
  const platform = getTargetPlatform(targetId);
  if (!platform) return [];
  if (channel === 'all') {
    const testing = platform.channels?.testing?.versions || [];
    const stable = platform.channels?.stable?.versions || platform.knownVersions || [];
    return [...testing, ...stable];
  }
  const ch = platform.channels?.[channel];
  if (ch && Array.isArray(ch.versions)) return [...ch.versions];
  return [...(platform.knownVersions || [])];
}

export function getPlatformDefaultVersion(targetId, channel = 'stable') {
  const platform = getTargetPlatform(targetId);
  if (!platform) return '';
  return platform.channels?.[channel]?.defaultVersion || platform.defaultVersion || '';
}

/**
 * Classify a version string into `'stable'`, `'testing'`, or `null` (unsupported / too old / legacy prerelease).
 */
export function classifyPlatformVersionChannel(targetId, rawVersion) {
  const platform = getTargetPlatform(targetId);
  if (!platform) return null;
  const cleaned = String(rawVersion || '').trim().replace(/^v/i, '');
  const parsed = parseSemver(cleaned);
  if (!parsed.full) return null;

  if (platform.minSupportedVersion && compareVersions(parsed, platform.minSupportedVersion) < 0) {
    return null;
  }

  if (parsed.prerelease) {
    if (!platform.supportedChannels.includes('testing') || !platform.testingMinorPrefix) {
      return null;
    }
    return parsed.full.startsWith(platform.testingMinorPrefix) ? 'testing' : null;
  }

  return 'stable';
}

export function isSupportedPlatformVersion(targetId, rawVersion) {
  return classifyPlatformVersionChannel(targetId, rawVersion) !== null;
}

export function isValidTargetPlatformId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(id.trim());
}
