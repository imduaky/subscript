import yaml from 'js-yaml';
import { NODE_TYPE_SPECS } from '@subscript/core';
import { OVERRIDE_TEMPLATES } from '../OverrideFormDialog.jsx';

let uidCounter = 1;
export function nextLocalUid(prefix = 'item') {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

export function defaultWireGuardPeer() {
  return {
    _uid: nextLocalUid('peer'),
    address: '',
    port: 51820,
    public_key: '',
    pre_shared_key: '',
    allowed_ips: ['0.0.0.0/0', '::/0'],
    persistent_keepalive_interval: '',
    reserved: '',
  };
}

export function buildDefaultsForType(typeKey) {
  const spec = NODE_TYPE_SPECS[typeKey];
  const defaults = {};
  if (!spec) return defaults;
  for (const f of spec.fields) {
    if (f.defaultValue !== undefined) defaults[f.key] = f.defaultValue;
    if (f.type === 'wireguard_peers') defaults[f.key] = [defaultWireGuardPeer()];
  }
  return defaults;
}

export function buildInitialDraft(initialNode, typeKey = 'shadowsocks') {
  if (initialNode) {
    const cloned = structuredClone({
      id: initialNode.id,
      name: initialNode.name || '',
      type: initialNode.type || 'shadowsocks',
      config: initialNode.config || {},
      labels: initialNode.labels || {},
      overrides: initialNode.overrides || {},
      anonymousOverrides: initialNode.anonymousOverrides || {},
      scriptBinding: initialNode.scriptBinding || {
        mode: 'none',
        scriptId: '',
        pipelineId: '',
        anonymousCode: '',
      },
      notes: initialNode.notes || '',
    });
    if (Array.isArray(cloned.config.peers)) {
      cloned.config.peers = cloned.config.peers.map((p) => ({
        _uid: p._uid || nextLocalUid('peer'),
        ...p,
      }));
    }
    return cloned;
  }
  return {
    name: '',
    type: typeKey,
    config: buildDefaultsForType(typeKey),
    labels: {},
    overrides: {},
    anonymousOverrides: {},
    scriptBinding: { mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' },
    notes: '',
  };
}

export function serializeAnonEntry(entry) {
  const format = entry?.format || 'js';
  const text =
    format === 'js'
      ? String(entry?.content || OVERRIDE_TEMPLATES.js)
      : format === 'yaml'
        ? yaml.dump(entry?.content || {}, { indent: 2 })
        : JSON.stringify(entry?.content || {}, null, 2);
  return { _uid: nextLocalUid('anon'), format, text };
}

export function parseMemberKey(key) {
  const idx = String(key).indexOf(':');
  if (idx === -1) return { kind: 'node', id: String(key) };
  return { kind: key.slice(0, idx), id: key.slice(idx + 1) };
}

export function formatMemberKey(member) {
  if (member && typeof member === 'object') {
    return `${member.kind === 'group' ? 'group' : 'node'}:${member.id}`;
  }
  return `node:${member}`;
}

/**
 * Dynamically compose Multiplex / UDP over TCP tooltip description based on whether
 * the current protocol supports BOTH features (mutual exclusion applies only then).
 */
export function buildMuxUotHint(feature, spec, t) {
  const base = feature === 'mux' ? t('terms.multiplex') : t('terms.udpOverTcp');
  if (spec?.supportsMux && spec?.supportsUot) {
    const other = feature === 'mux' ? 'UDP over TCP' : 'Multiplex';
    return `${base} ${t('terms.mutuallyExclusiveWith', { other })}`;
  }
  return base;
}
