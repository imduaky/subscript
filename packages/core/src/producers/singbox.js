/**
 * Modular Sing-box configuration producer.
 * - Supports unified options signature: `createSingBoxProducer({ version?, ua? })`
 * - Exposes Sing-box-specific UA helper (`producer.ua`, `producer.parseUa()`, `producer.semver`)
 * - Automatically detects client version from Sing-box UA when version is omitted
 * - Automatically detects reference cycles on generation
 */

import { PROTOCOL_REGISTRY } from '../protocols/index.js';
import { NODE_CATEGORIES } from '../schema.js';
import { getTargetPlatform } from '../platforms.js';
import { parseSingBoxUa, parseSemver } from '../common/ua.js';
import { applyNodeOverrides } from './applyOverride.js';
import { normalizeProduceOptions, buildProducerContext } from './base.js';
import { parseSingBoxNodes } from '../parser.js';

const DEFAULT_SINGBOX_VERSION = getTargetPlatform('sing-box')?.defaultVersion || '1.14.1';

function normalizeProducerInit(versionOrOpts, fallbackVersion) {
  if (typeof versionOrOpts === 'string' && versionOrOpts.trim()) {
    const version = versionOrOpts.trim();
    return { version, semver: parseSemver(version), uaInfo: parseSingBoxUa('') };
  }
  const opts = versionOrOpts && typeof versionOrOpts === 'object' ? versionOrOpts : {};
  const uaInfo = parseSingBoxUa(opts.ua || '');
  const version =
    opts.version ||
    (uaInfo.matched && uaInfo.version.full ? uaInfo.version.full : fallbackVersion);
  return { version, semver: parseSemver(version), uaInfo };
}

/**
 * Create a Sing-box producer instance with built-in Sing-box UA parser.
 * Signature: `createSingBoxProducer({ version?, ua? })`
 */
export function createSingBoxProducer(versionOrOpts = {}) {
  const { version, semver, uaInfo } = normalizeProducerInit(versionOrOpts, DEFAULT_SINGBOX_VERSION);

  return {
    version,
    semver,
    target: 'sing-box',
    ua: uaInfo,
    parseUa(uaStr) {
      return parseSingBoxUa(uaStr !== undefined ? uaStr : uaInfo.raw);
    },

    parse(input) {
      return parseSingBoxNodes(input);
    },

    produce(nodes, enableOrOpts = {}, legacyOpts = {}) {
      const opts = normalizeProduceOptions(enableOrOpts, legacyOpts);
      const ctx = buildProducerContext({ target: 'sing-box', version, nodes, opts });
      const includeEndpoints = Boolean(opts.includeEndpoints);
      const result = [];

      for (const node of nodes || []) {
        const mod = PROTOCOL_REGISTRY[node.type];
        if (!mod || typeof mod.toSingBox !== 'function') continue;
        if (mod.spec.category === NODE_CATEGORIES.ENDPOINT && !includeEndpoints) continue;
        const base = mod.toSingBox(node, ctx);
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
      const ctx = buildProducerContext({ target: 'sing-box', version, nodes, opts });
      const outbounds = [];
      const endpoints = [];

      for (const node of nodes || []) {
        const mod = PROTOCOL_REGISTRY[node.type];
        if (!mod || typeof mod.toSingBox !== 'function') continue;
        const base = mod.toSingBox(node, ctx);
        const finalNode = applyNodeOverrides(base, node, ctx);
        if (!finalNode) continue;
        delete finalNode.nodeMeta;
        if (mod.spec.category === NODE_CATEGORIES.ENDPOINT) {
          endpoints.push(finalNode);
        } else {
          outbounds.push(finalNode);
        }
      }

      return {
        outbounds,
        endpoints,
        cycles: ctx.cycleCheck.cycles,
      };
    },
  };
}
