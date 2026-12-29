/**
 * Canonical node schema, validation, and shared constants.
 * Protocol definitions are modularized under `src/protocols/`.
 */

import { PROTOCOL_REGISTRY, NODE_TYPE_SPECS, SUPPORTED_NODE_TYPES } from './protocols/index.js';
import { isValidTargetPlatformId } from './platforms.js';
import { deepMerge } from './common/merge.js';
import { normalizeLabels, validateLabels } from './common/labels.js';
import { MUX_PROTOCOLS } from './common/mux.js';
import { TRANSPORT_TYPES } from './common/transport.js';
import { SHADOWSOCKS_METHODS } from './protocols/shadowsocks.js';
import { VMESS_SECURITIES } from './protocols/vmess.js';
import { TUIC_CONGESTION_CONTROLS, TUIC_UDP_RELAY_MODES } from './protocols/tuic.js';

export const NODE_CATEGORIES = {
  PROXY: 'proxy',
  ENDPOINT: 'endpoint',
  GROUP: 'group',
};

export {
  NODE_TYPE_SPECS,
  SUPPORTED_NODE_TYPES,
  deepMerge,
  MUX_PROTOCOLS,
  TRANSPORT_TYPES,
  SHADOWSOCKS_METHODS,
  VMESS_SECURITIES,
  TUIC_CONGESTION_CONTROLS,
  TUIC_UDP_RELAY_MODES,
};

function normalizeSingleAnonEntry(entry) {
  if (!entry) return undefined;
  if (typeof entry === 'string') {
    const trimmed = entry.trim();
    return trimmed ? { format: 'js', content: trimmed } : undefined;
  }
  if (typeof entry === 'object' && !Array.isArray(entry)) {
    if (entry.format && entry.content !== undefined) {
      return {
        format: ['json', 'yaml', 'js'].includes(entry.format) ? entry.format : 'json',
        content: structuredClone(entry.content),
      };
    }
    if (Object.keys(entry).length > 0) {
      return { format: 'json', content: structuredClone(entry) };
    }
  }
  return undefined;
}

/**
 * Supports either a single anonymous override object (legacy/single) or an ordered array
 * of anonymous overrides per target platform.
 */
function normalizeAnonymousOverrideEntry(entry) {
  if (!entry) return undefined;
  if (Array.isArray(entry)) {
    const list = entry.map(normalizeSingleAnonEntry).filter(Boolean);
    if (list.length === 0) return undefined;
    return list.length === 1 ? list[0] : list;
  }
  return normalizeSingleAnonEntry(entry);
}

export function normalizeScriptBinding(raw) {
  if (!raw || typeof raw !== 'object') {
    return { mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' };
  }
  const mode = ['none', 'script', 'pipeline', 'anonymous'].includes(raw.mode) ? raw.mode : 'none';
  return {
    mode,
    scriptId: mode === 'script' ? String(raw.scriptId || '').trim() : '',
    pipelineId: mode === 'pipeline' ? String(raw.pipelineId || '').trim() : '',
    anonymousCode: mode === 'anonymous' ? String(raw.anonymousCode || '') : '',
  };
}

/**
 * Build a clean, concise internal canonical node object for scripting (`user.proxies()`)
 * and Live Preview (`internal` target). Strips DB/UI noise (`ownerId`, `canEdit`, timestamps,
 * `sortOrder`, `scriptBinding`, duplicate top-level `id`), keeps `labels` at the top level,
 * and nests metadata along with `overrides` and `anonymousOverrides` inside `nodeMeta`.
 */
export function toInternalNode(n) {
  if (!n || typeof n !== 'object') return n;
  const labelMap = { ...(n.labels || n.nodeMeta?.label || n.nodeMeta?.labels || {}) };
  const overrides = n.nodeMeta?.overrides ?? n.overrides ?? {};
  const anonymousOverrides = n.nodeMeta?.anonymousOverrides ?? n.anonymousOverrides ?? {};
  const meta = {
    id: n.id || n.nodeMeta?.id || undefined,
    isPrivate: Boolean(n.isPrivate ?? n.nodeMeta?.isPrivate),
  };
  if (n.notes || n.nodeMeta?.notes) {
    meta.notes = n.notes || n.nodeMeta?.notes;
  }
  if (n.subscriptionId || n.nodeMeta?.subscriptionId) {
    meta.subscriptionId = n.subscriptionId || n.nodeMeta?.subscriptionId;
  }
  if (n.subscriptionName || n.nodeMeta?.subscriptionName) {
    meta.subscriptionName = n.subscriptionName || n.nodeMeta?.subscriptionName;
  }
  meta.overrides = structuredClone(overrides);
  meta.anonymousOverrides = structuredClone(anonymousOverrides);
  return {
    name: n.name || '',
    type: n.type || '',
    config: structuredClone(n.config || {}),
    labels: labelMap,
    nodeMeta: meta,
  };
}

export const attachNodeMeta = toInternalNode;

/**
 * Normalize and validate a canonical node payload.
 * Enforces Mux/UoT mutual exclusion, WireGuard peer normalization, K8s labels,
 * scriptBinding (script / pipeline / anonymous), and overrides (`*` and per-platform).
 */
export function validateAndNormalizeNode(input) {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['Node payload must be an object'], node: null };
  }

  const type = String(input.type || '').trim().toLowerCase();
  const mod = PROTOCOL_REGISTRY[type];
  if (!mod) {
    errors.push(`Unsupported node type: ${type || '(empty)'}`);
    return { valid: false, errors, node: null };
  }
  const spec = mod.spec;

  const name = String(input.name || input.tag || '').trim();
  if (!name) {
    errors.push('Node name is required');
  }

  let config =
    input.config && typeof input.config === 'object' ? structuredClone(input.config) : {};

  if (typeof mod.normalizeConfig === 'function') {
    config = mod.normalizeConfig(config);
  }

  for (const field of spec.fields) {
    const val = config[field.key];
    if (field.type === 'number' && val !== undefined && val !== '' && val !== null) {
      const num = Number(val);
      if (Number.isNaN(num)) {
        errors.push(`Field "${field.key}" must be a valid number`);
      } else {
        config[field.key] = num;
      }
    }
    if (field.key === 'server_port' && config.server_port !== undefined && config.server_port !== '' && config.server_port !== null) {
      const hasPortHopping =
        type === 'hysteria2' &&
        (Array.isArray(config.server_ports)
          ? config.server_ports.length > 0
          : Boolean(String(config.server_ports || '').trim()));
      if (!(hasPortHopping && Number(config.server_port) === 0)) {
        if (config.server_port < 1 || config.server_port > 65535) {
          errors.push('Field "server_port" must be between 1 and 65535');
        }
      }
    }
    if (field.type === 'wireguard_peers') {
      if (!Array.isArray(val) || val.length === 0) {
        errors.push('WireGuard requires at least one peer');
      } else {
        val.forEach((peer, idx) => {
          if (!peer?.address) errors.push(`WireGuard peer #${idx + 1} requires "address"`);
          if (!peer?.port || peer.port < 1 || peer.port > 65535) {
            errors.push(`WireGuard peer #${idx + 1} requires a valid "port"`);
          }
          if (!peer?.public_key) errors.push(`WireGuard peer #${idx + 1} requires "public_key"`);
        });
      }
    } else if (field.required) {
      // Allow Hysteria2 port-hopping (`server_ports`) to omit `server_port`,
      // and TUIC v4 (`token`) to omit `uuid`.
      if (
        type === 'hysteria2' &&
        field.key === 'server_port' &&
        (Array.isArray(config.server_ports)
          ? config.server_ports.length > 0
          : Boolean(String(config.server_ports || '').trim()))
      ) {
        continue;
      }
      if (type === 'tuic' && field.key === 'uuid' && Boolean(String(config.token || '').trim())) {
        continue;
      }
      const missing =
        val === undefined ||
        val === null ||
        val === '' ||
        (Array.isArray(val) && val.length === 0);
      if (missing) {
        errors.push(`Field "${field.key}" is required for type "${type}"`);
      }
    }
  }

  // Enforce Mux / UoT mutual exclusion
  const muxEnabled = Boolean(spec.supportsMux && config.multiplex?.enabled);
  const uotEnabled = Boolean(spec.supportsUot && config.udp_over_tcp?.enabled);
  if (muxEnabled && uotEnabled) {
    if (config._lastExtension === 'multiplex') {
      config.udp_over_tcp = { ...config.udp_over_tcp, enabled: false };
    } else {
      config.multiplex = { ...config.multiplex, enabled: false };
    }
  }
  delete config._lastExtension;

  if (type === 'shadowsocks' && !config.enable_secondary_password) {
    delete config.secondary_password;
  }

  // Strict K8s label validation + sorted-key normalization
  const labelRes = validateLabels(input.labels);
  if (!labelRes.valid) {
    errors.push(...labelRes.errors);
  }

  // Named override & Override Pipeline bindings by target platform ID
  const overrides = {};
  if (input.overrides && typeof input.overrides === 'object') {
    for (const [target, entry] of Object.entries(input.overrides)) {
      if (!isValidTargetPlatformId(target)) continue;
      if (Array.isArray(entry)) {
        const clean = entry.filter((x) => typeof x === 'string' && x.trim());
        if (clean.length > 0) overrides[target] = clean;
      } else if (entry && (typeof entry === 'string' || typeof entry === 'object')) {
        overrides[target] = structuredClone(entry);
      }
    }
  }

  // Inline anonymous overrides by target platform ID (single entry or ordered array)
  const anonymousOverrides = {};
  if (input.anonymousOverrides && typeof input.anonymousOverrides === 'object') {
    for (const [target, entry] of Object.entries(input.anonymousOverrides)) {
      if (!isValidTargetPlatformId(target)) continue;
      const normalized = normalizeAnonymousOverrideEntry(entry);
      if (normalized) anonymousOverrides[target] = normalized;
    }
  }

  const node = {
    id: input.id || undefined,
    name,
    type,
    config,
    labels: labelRes.valid ? labelRes.labels : normalizeLabels(input.labels),
    overrides,
    anonymousOverrides,
    scriptBinding: normalizeScriptBinding(input.scriptBinding),
    sortOrder: typeof input.sortOrder === 'number' ? input.sortOrder : 0,
    notes: typeof input.notes === 'string' ? input.notes : '',
  };

  return { valid: errors.length === 0, errors, node };
}
