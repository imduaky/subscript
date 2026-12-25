/**
 * Extensible target platform registry.
 * Add new proxy client platforms here without hardcoding platform names in UI or storage schemas.
 * Overrides are strictly platform-specific (`sing-box`, `mihomo`, ...); cross-platform node
 * transformations belong in `NodeScript` (`scriptType: 'node'`).
 */

export const TARGET_PLATFORMS = [
  {
    id: 'sing-box',
    label: 'Sing-box',
    defaultFormat: 'json',
    defaultVersion: '1.14.1',
    importSupported: true,
    githubRepo: 'SagerNet/sing-box',
    knownVersions: [
      '1.14.2',
      '1.14.1',
      '1.14.0',
      '1.13.4',
      '1.13.3',
      '1.13.2',
      '1.13.1',
      '1.13.0',
      '1.12.12',
      '1.12.11',
      '1.12.10',
      '1.12.9',
      '1.12.8',
      '1.12.7',
      '1.12.6',
      '1.12.5',
      '1.12.4',
      '1.12.3',
      '1.12.2',
      '1.12.1',
      '1.12.0',
      '1.11.15',
      '1.11.14',
      '1.11.13',
      '1.11.12',
      '1.11.11',
      '1.11.10',
      '1.11.9',
      '1.11.8',
      '1.11.7',
      '1.11.6',
      '1.11.5',
      '1.11.4',
      '1.11.3',
      '1.11.2',
      '1.11.1',
      '1.11.0',
      '1.10.7',
      '1.10.0',
      '1.9.7',
      '1.8.14',
    ],
  },
  {
    id: 'mihomo',
    label: 'Mihomo',
    defaultFormat: 'yaml',
    defaultVersion: '1.19.12',
    importSupported: true,
    githubRepo: 'MetaCubeX/mihomo',
    knownVersions: [
      '1.19.14',
      '1.19.13',
      '1.19.12',
      '1.19.11',
      '1.19.10',
      '1.19.9',
      '1.19.8',
      '1.19.7',
      '1.19.6',
      '1.19.5',
      '1.19.4',
      '1.19.3',
      '1.19.2',
      '1.19.1',
      '1.19.0',
      '1.18.10',
      '1.18.9',
      '1.18.8',
      '1.18.7',
      '1.18.6',
      '1.18.5',
      '1.18.4',
      '1.18.3',
      '1.18.2',
      '1.18.1',
      '1.18.0',
      '1.17.0',
    ],
  },
];

export function getTargetPlatform(id) {
  return TARGET_PLATFORMS.find((p) => p.id === id) || null;
}

export function isValidTargetPlatformId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(id.trim());
}
