/**
 * Shared producer helpers used by platform producers (Sing-box, Mihomo, ...).
 */

import { detectCycles } from '../cycle.js';
import { parseSemver } from '../common/ua.js';

export function normalizeProduceOptions(enableOrOpts, legacyOpts = {}) {
  if (typeof enableOrOpts === 'boolean') {
    return { ...legacyOpts, enableOverride: enableOrOpts };
  }
  if (enableOrOpts && typeof enableOrOpts === 'object') {
    return enableOrOpts;
  }
  return legacyOpts;
}

export function buildProducerContext({ target, version, nodes, opts }) {
  const groups = opts.groups || [];
  const cycleCheck = detectCycles(nodes || [], groups);
  if (cycleCheck.hasCycle && !opts.allowCycleWarning) {
    const summary = cycleCheck.cycles.map((c) => c.names.join(' -> ')).join(' | ');
    const err = new Error(`Cycle detected in strategy nodes: ${summary}`);
    err.code = 'NODE_CYCLE_DETECTED';
    err.cycles = cycleCheck.cycles;
    throw err;
  }

  const nodesById = new Map();
  const nodesByName = new Map();
  const groupsById = new Map();
  for (const n of nodes || []) {
    const nid = n.id || n.nodeMeta?.id;
    if (nid) nodesById.set(nid, n);
    if (n.name) nodesByName.set(n.name, n);
  }
  for (const g of groups) {
    if (g.id) groupsById.set(g.id, g);
  }

  return {
    target,
    version,
    semver: parseSemver(version),
    enableOverride: Boolean(opts.enableOverride),
    nodesById,
    nodesByName,
    groupsById,
    overridesById: opts.overridesById || null,
    overridePipelinesById: opts.overridePipelinesById || null,
    runJsOverride: opts.runJsOverride || null,
    cycleCheck,
  };
}
