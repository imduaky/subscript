/**
 * Member expansion and manual cycle detection for logical group nodes (selector / urltest).
 *
 * Member reference format:
 *   - { kind: 'node', id: '<node-id>' } or plain string '<node-id>' / '<node-name>'
 *   - { kind: 'group', id: '<group-id>' } or string 'group:<group-id>'
 */

import { NODE_TYPE_SPECS, NODE_CATEGORIES } from './schema.js';

/**
 * Normalize a member reference into { kind: 'node' | 'group', ref: string }.
 */
export function parseMemberRef(member) {
  if (!member) return null;
  if (typeof member === 'object') {
    const kind = member.kind === 'group' ? 'group' : 'node';
    const ref = String(member.id || member.name || '').trim();
    return ref ? { kind, ref } : null;
  }
  const str = String(member).trim();
  if (!str) return null;
  if (str.startsWith('group:')) {
    return { kind: 'group', ref: str.slice(6).trim() };
  }
  return { kind: 'node', ref: str };
}

/**
 * Resolve a single node's direct member references into target single-node IDs,
 * automatically expanding referenced node groups into their member nodes.
 *
 * @param {object} node Canonical node (selector or urltest)
 * @param {Map<string, object>} nodesById
 * @param {Map<string, object>} nodesByName
 * @param {Map<string, object>} groupsById
 * @returns {object[]} Expanded canonical node objects (deduplicated, preserving order)
 */
export function expandLogicalNodeMembers(node, nodesById, nodesByName, groupsById) {
  const members = Array.isArray(node?.config?.members) ? node.config.members : [];
  const seen = new Set();
  const resolved = [];

  const pushNode = (target) => {
    if (!target) return;
    const key = target.id || target.nodeMeta?.id || target.name;
    if (seen.has(key)) return;
    seen.add(key);
    resolved.push(target);
  };

  for (const rawMember of members) {
    const parsed = parseMemberRef(rawMember);
    if (!parsed) continue;
    if (parsed.kind === 'group') {
      const group = groupsById.get(parsed.ref);
      if (group && Array.isArray(group.nodeIds)) {
        for (const memberNodeId of group.nodeIds) {
          const target = nodesById.get(memberNodeId) || nodesByName.get(memberNodeId);
          pushNode(target);
        }
      }
    } else {
      const target = nodesById.get(parsed.ref) || nodesByName.get(parsed.ref);
      if (target) {
        pushNode(target);
      } else {
        // Keep raw tag reference if it points to an external tag (e.g., "direct" defined in template)
        const key = `raw:${parsed.ref}`;
        if (!seen.has(key)) {
          seen.add(key);
          resolved.push({ id: parsed.ref, name: parsed.ref, _rawTag: true });
        }
      }
    }
  }

  return resolved;
}

/**
 * Detect cycles among selector / urltest logical group nodes, including indirect
 * cycles formed through node group expansion.
 *
 * @param {object[]} nodes Array of canonical nodes
 * @param {object[]} groups Array of node groups ({ id, name, nodeIds })
 * @returns {{ hasCycle: boolean, cycles: Array<{ ids: string[], names: string[] }> }}
 */
export function detectCycles(nodes = [], groups = []) {
  const nodesById = new Map();
  const nodesByName = new Map();
  const groupsById = new Map();

  for (const node of nodes) {
    const nid = node.id || node.nodeMeta?.id;
    if (nid) nodesById.set(nid, node);
    if (node.name) nodesByName.set(node.name, node);
  }
  for (const group of groups) {
    if (group.id) groupsById.set(group.id, group);
  }

  // Build adjacency list only for logical group nodes
  const adj = new Map();
  const logicalNodes = nodes.filter(
    (n) => NODE_TYPE_SPECS[n.type]?.category === NODE_CATEGORIES.GROUP,
  );

  for (const node of logicalNodes) {
    const nodeKey = node.id || node.nodeMeta?.id || node.name;
    const expanded = expandLogicalNodeMembers(node, nodesById, nodesByName, groupsById);
    const nextKeys = expanded
      .filter((m) => !m._rawTag && NODE_TYPE_SPECS[m.type]?.category === NODE_CATEGORIES.GROUP)
      .map((m) => m.id || m.nodeMeta?.id || m.name);
    adj.set(nodeKey, nextKeys);
  }

  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map();
  const stack = [];
  const cycles = [];
  const cycleFingerprints = new Set();

  const dfs = (u) => {
    color.set(u, GRAY);
    stack.push(u);

    for (const v of adj.get(u) || []) {
      const state = color.get(v) || WHITE;
      if (state === GRAY) {
        const idx = stack.indexOf(v);
        const cycleIds = [...stack.slice(idx), v];
        // Normalize cycle fingerprint to avoid reporting identical loops repeatedly
        const core = cycleIds.slice(0, -1);
        const minKey = [...core].sort()[0];
        const minIdx = core.indexOf(minKey);
        const normalized = [...core.slice(minIdx), ...core.slice(0, minIdx)].join('->');
        if (!cycleFingerprints.has(normalized)) {
          cycleFingerprints.add(normalized);
          cycles.push({
            ids: cycleIds,
            names: cycleIds.map((id) => (nodesById.get(id) || nodesByName.get(id))?.name || id),
          });
        }
      } else if (state === WHITE) {
        dfs(v);
      }
    }

    stack.pop();
    color.set(u, BLACK);
  };

  for (const node of logicalNodes) {
    const key = node.id || node.nodeMeta?.id || node.name;
    if ((color.get(key) || WHITE) === WHITE) {
      dfs(key);
    }
  }

  return {
    hasCycle: cycles.length > 0,
    cycles,
  };
}
