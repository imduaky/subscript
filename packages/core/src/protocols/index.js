import shadowsocks from './shadowsocks.js';
import vmess from './vmess.js';
import vless from './vless.js';
import trojan from './trojan.js';
import hysteria from './hysteria.js';
import hysteria2 from './hysteria2.js';
import tuic from './tuic.js';
import anytls from './anytls.js';
import shadowtls from './shadowtls.js';
import socks from './socks.js';
import http from './http.js';
import ssh from './ssh.js';
import tor from './tor.js';
import naive from './naive.js';
import snell from './snell.js';
import direct from './direct.js';
import block from './block.js';
import wireguard from './wireguard/index.js';
import tailscale from './tailscale.js';
import selector from './selector.js';
import urltest from './urltest.js';

const ALL_PROTOCOL_MODULES = [
  shadowsocks,
  vmess,
  vless,
  trojan,
  hysteria,
  hysteria2,
  tuic,
  anytls,
  shadowtls,
  socks,
  http,
  ssh,
  tor,
  naive,
  snell,
  direct,
  block,
  wireguard,
  tailscale,
  selector,
  urltest,
];

export const PROTOCOL_REGISTRY = Object.fromEntries(
  ALL_PROTOCOL_MODULES.map((mod) => [mod.type, mod]),
);

export const PROTOCOL_ALIAS_MAP = {};
for (const mod of ALL_PROTOCOL_MODULES) {
  PROTOCOL_ALIAS_MAP[mod.type] = mod;
  for (const alias of mod.aliases || []) {
    PROTOCOL_ALIAS_MAP[alias] = mod;
  }
}

export const NODE_TYPE_SPECS = Object.fromEntries(
  ALL_PROTOCOL_MODULES.map((mod) => [mod.type, mod.spec]),
);

export const SUPPORTED_NODE_TYPES = ALL_PROTOCOL_MODULES.map((mod) => mod.type);

export function getProtocolModule(typeOrAlias) {
  const key = String(typeOrAlias || '').trim().toLowerCase();
  return PROTOCOL_ALIAS_MAP[key] || null;
}
