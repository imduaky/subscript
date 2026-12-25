/**
 * Modular Mihomo (Clash Meta) configuration producer.
 * - Supports unified options signature: `createMihomoProducer({ version?, ua? })`
 * - Exposes Mihomo-specific UA helper (`producer.ua`, `producer.parseUa()`, `producer.semver`)
 * - Automatically detects client version from Mihomo/Clash Verge Rev/FlClash UA when omitted
 * - Automatically detects reference cycles on generation
 */

import { PROTOCOL_REGISTRY } from '../protocols/index.js';
import { NODE_CATEGORIES } from '../schema.js';
import { getTargetPlatform } from '../platforms.js';
import { parseMihomoUa, parseSemver } from '../common/ua.js';
import { applyNodeOverrides } from './applyOverride.js';
import { normalizeProduceOptions, buildProducerContext } from './base.js';
import { parseMihomoNodes } from '../parser.js';

const DEFAULT_MIHOMO_VERSION = getTargetPlatform('mihomo')?.defaultVersion || '1.19.36';

function normalizeProducerInit(versionOrOpts, fallbackVersion) {
  if (typeof versionOrOpts === 'string' && versionOrOpts.trim()) {
    const version = versionOrOpts.trim();
    return { version, semver: parseSemver(version), uaInfo: parseMihomoUa('') };
  }
  const opts = versionOrOpts && typeof versionOrOpts === 'object' ? versionOrOpts : {};
  const uaInfo = parseMihomoUa(opts.ua || '');
  // Only use coreVersion (mihomo/vX.Y.Z) as Mihomo core version; GUI clients (Clash Verge Rev / FlClash) keep fallback core version unless explicitly overridden
  const version =
    opts.version ||
    (uaInfo.isMihomoCore && uaInfo.coreVersion.full ? uaInfo.coreVersion.full : fallbackVersion);
  return { version, semver: parseSemver(version), uaInfo };
}

/**
 * Create a Mihomo producer instance with built-in Mihomo/Clash Verge Rev/FlClash UA parser.
 * Signature: `createMihomoProducer({ version?, ua? })`
 */
export function createMihomoProducer(versionOrOpts = {}) {
  const { version, semver, uaInfo } = normalizeProducerInit(versionOrOpts, DEFAULT_MIHOMO_VERSION);

  return {
    version,
    channel: 'stable',
    semver,
    target: 'mihomo',
    ua: uaInfo,
    parseUa(uaStr) {
      return parseMihomoUa(uaStr !== undefined ? uaStr : uaInfo.raw);
    },

    parse(input) {
      return parseMihomoNodes(input);
    },

    produce(nodes, enableOrOpts = {}, legacyOpts = {}) {
      const opts = normalizeProduceOptions(enableOrOpts, legacyOpts);
      const ctx = buildProducerContext({ target: 'mihomo', version, nodes, opts });
      const includeGroups = Boolean(opts.includeGroups);
      const result = [];

      for (const node of nodes || []) {
        const mod = PROTOCOL_REGISTRY[node.type];
        if (!mod || typeof mod.toMihomo !== 'function') continue;
        if (mod.spec.category === NODE_CATEGORIES.GROUP && !includeGroups) continue;
        const base = mod.toMihomo(node, ctx);
        if (!base) continue;
        const finalNode = applyNodeOverrides(base, node, ctx);
        if (finalNode) {
          delete finalNode.nodeMeta;
          result.push(finalNode);
        }
      }

      return result;
    },

    produceSplit(nodes, enableOrOpts = {}, legacyOpts = {}) {
      const opts = normalizeProduceOptions(enableOrOpts, legacyOpts);
      const ctx = buildProducerContext({ target: 'mihomo', version, nodes, opts });
      const proxies = [];
      const proxyGroups = [];

      for (const node of nodes || []) {
        const mod = PROTOCOL_REGISTRY[node.type];
        if (!mod || typeof mod.toMihomo !== 'function') continue;
        const base = mod.toMihomo(node, ctx);
        if (!base) continue;
        const finalNode = applyNodeOverrides(base, node, ctx);
        if (!finalNode) continue;
        delete finalNode.nodeMeta;
        if (mod.spec.category === NODE_CATEGORIES.GROUP) {
          proxyGroups.push(finalNode);
        } else {
          proxies.push(finalNode);
        }
      }

      return {
        proxies,
        'proxy-groups': proxyGroups,
        cycles: ctx.cycleCheck.cycles,
      };
    },
  };
}
