/**
 * Platform-specific override application pipeline.
 *
 * Overrides strictly target a concrete platform (`sing-box`, `mihomo`, ...).
 * Cross-platform canonical transformations are handled by `NodeScript` (`scriptType: 'node'`)
 * prior to conversion.
 *
 * Execution order (when enableOverride is true):
 *   1. Node-level Anonymous Override(s) for `targetPlatform`
 *   2. Node-level Named Override(s) & Override Pipeline(s) matching `targetPlatform`
 *   3. Inherited NodeGroup Named Override(s) & Override Pipeline(s) matching `targetPlatform`
 *
 * Override Pipelines containing overrides for multiple platforms automatically route only
 * those matching `targetPlatform`.
 *
 * JS override signature:
 *   export default function (node, { rawNode, targetPlatform, target, version, labels }) { ... }
 */

import yaml from 'js-yaml';
import { deepMerge } from '../common/merge.js';
import { matchesVersionRange } from '../common/ua.js';
import { toInternalNode } from '../schema.js';

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object' || Object.isFrozen(obj)) return obj;
  Object.freeze(obj);
  for (const val of Object.values(obj)) {
    deepFreeze(val);
  }
  return obj;
}

export function defaultRunJsOverride(code, targetNode, meta) {
  const transformed = String(code || '')
    .replace(/\bexport\s+default\s+function\b/, 'return function')
    .replace(/\bexport\s+default\s+/, 'return ');
  const factory = new Function(transformed);
  const fn = factory();
  if (typeof fn !== 'function') {
    throw new Error('JS override must export a default function: export default function(node, ctx) {}');
  }
  const mutableNode = structuredClone(targetNode);
  const result = fn(mutableNode, meta);
  if (result === null) return null;
  // Support BOTH returning a replacement object AND mutating `node` in-place (returning undefined)
  if (result === undefined) return mutableNode;
  return result && typeof result === 'object' ? result : mutableNode;
}

function applySingleOverride(currentNode, overrideSpec, meta, runJsOverride) {
  if (!currentNode || !overrideSpec) return currentNode;

  if (overrideSpec.versionRange && !matchesVersionRange(meta.version, overrideSpec.versionRange)) {
    return currentNode;
  }

  const format = overrideSpec.format || (typeof overrideSpec.content === 'string' ? 'js' : 'json');
  const content = overrideSpec.content;
  if (content === undefined || content === null || content === '') return currentNode;

  if (format === 'js') {
    const executor = runJsOverride || defaultRunJsOverride;
    const result = executor(String(content), currentNode, meta);
    if (result === null) return null;
    return result && typeof result === 'object' ? result : currentNode;
  }

  let patchObj = content;
  if (typeof content === 'string') {
    patchObj = yaml.load(content);
  }
  if (patchObj && typeof patchObj === 'object' && !Array.isArray(patchObj)) {
    return deepMerge(currentNode, patchObj);
  }
  return currentNode;
}

function lookupMap(mapOrObj, id) {
  if (!mapOrObj || !id) return null;
  return mapOrObj instanceof Map ? mapOrObj.get(id) : mapOrObj[id];
}

/**
 * Expand a target override binding into an ordered list of concrete override specs.
 * Automatically filters expanded specs to `matchTarget` when provided.
 */
export function expandOverrideBinding(ref, overridesById, overridePipelinesById, matchTarget = null) {
  const specs = [];
  if (!ref) return specs;

  const targetMatches = (specTarget) => {
    if (!matchTarget) return true;
    return !specTarget || specTarget === matchTarget;
  };

  const pushById = (id) => {
    const found = lookupMap(overridesById, id);
    if (found && targetMatches(found.target)) {
      specs.push({
        target: found.target || matchTarget || '',
        format: found.format || 'json',
        content: found.content,
        versionRange: found.versionRange || found.version_range || '',
      });
    }
  };

  const pushPipelineById = (pid) => {
    const pipe = lookupMap(overridePipelinesById, pid);
    if (!pipe || pipe.kind !== 'override') return;
    for (const step of pipe.steps || []) {
      if (step.enabled === false) continue;
      pushById(step.scriptId || step.overrideId || step.id);
    }
  };

  if (typeof ref === 'string') {
    if (lookupMap(overridesById, ref)) pushById(ref);
    else if (lookupMap(overridePipelinesById, ref)) pushPipelineById(ref);
    return specs;
  }

  if (Array.isArray(ref)) {
    for (const item of ref) {
      specs.push(...expandOverrideBinding(item, overridesById, overridePipelinesById, matchTarget));
    }
    return specs;
  }

  if (typeof ref === 'object') {
    if (Array.isArray(ref.overrideIds) || Array.isArray(ref.pipelineIds)) {
      for (const oid of ref.overrideIds || []) pushById(oid);
      for (const pid of ref.pipelineIds || []) pushPipelineById(pid);
      return specs;
    }
    if (ref.format || ref.content !== undefined) {
      if (targetMatches(ref.target)) specs.push(ref);
      return specs;
    }
    specs.push({ format: 'json', content: ref });
  }

  return specs;
}

/**
 * Collect ordered platform-specific override specs for a node & `targetPlatform`:
 * 1. Node Anonymous Override(s) for `targetPlatform`
 * 2. Node Named Override(s) & Override Pipeline(s) matching `targetPlatform`
 * 3. Inherited NodeGroup Named Override(s) & Override Pipeline(s) matching `targetPlatform`
 */
export function collectOrderedOverrideSpecsForNode(
  rawNode,
  targetPlatform,
  overridesById,
  overridePipelinesById,
  groups,
) {
  const specs = [];
  if (!rawNode || !targetPlatform) return specs;

  const anonEntry =
    rawNode.nodeMeta?.anonymousOverrides?.[targetPlatform] ??
    rawNode.anonymousOverrides?.[targetPlatform];
  const anonList = Array.isArray(anonEntry) ? anonEntry : anonEntry ? [anonEntry] : [];
  for (const item of anonList) {
    if (item) specs.push(item);
  }

  specs.push(
    ...expandOverrideBinding(
      rawNode.nodeMeta?.overrides?.[targetPlatform] ?? rawNode.overrides?.[targetPlatform],
      overridesById,
      overridePipelinesById,
      targetPlatform,
    ),
  );

  const nodeId = rawNode.id || rawNode.nodeMeta?.id;
  if (nodeId && groups) {
    const groupIter = groups instanceof Map ? groups.values() : Array.isArray(groups) ? groups : [];
    for (const group of groupIter) {
      if (!(group.nodeIds || []).includes(nodeId)) continue;
      specs.push(
        ...expandOverrideBinding(
          group.overrides?.[targetPlatform],
          overridesById,
          overridePipelinesById,
          targetPlatform,
        ),
      );
    }
  }

  return specs;
}

/**
 * Apply platform-specific overrides for `ctx.target`.
 * `rawNode` passed in context is deeply frozen (immutable original internal object),
 * while `node` is mutable across chained override steps.
 */
export function applyNodeOverrides(convertedNode, rawNode, ctx) {
  if (!ctx.enableOverride || !convertedNode) return convertedNode;

  const frozenRaw = deepFreeze(toInternalNode(rawNode));
  const meta = {
    rawNode: frozenRaw,
    targetPlatform: ctx.target,
    target: ctx.target,
    version: ctx.version,
    labels: frozenRaw?.labels || frozenRaw?.nodeMeta?.label || {},
  };

  const orderedSpecs = collectOrderedOverrideSpecsForNode(
    rawNode,
    ctx.target,
    ctx.overridesById,
    ctx.overridePipelinesById,
    ctx.groupsById,
  );

  let out = convertedNode;
  for (const spec of orderedSpecs) {
    out = applySingleOverride(out, spec, meta, ctx.runJsOverride);
    if (out === null) return null;
  }

  return out;
}
