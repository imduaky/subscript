/**
 * Isolated script execution engine powered by `isolated-vm` (V8 Isolate).
 *
 * Highlights:
 * - Chained Request Script execution:
 *   - Multiple `response.write(...)` calls accumulate chunks within & across scripts.
 *   - Returning `null` terminates the Pipeline immediately; `undefined` / `{}` continues.
 *   - Returning a plain object deep-merges into downstream `prev`; any other return value throws an error.
 * - Platform-aware UA parsing:
 *   - Request scripts receive parsed `ua` directly in `produce({ lib, config, request, response, ua, prev, logger })`.
 *   - Platform-specific UA parsers live inside `lib.createSingBox().ua` / `.parseUa()` and `lib.createMihomo().ua` / `.parseUa()`.
 * - Platform-specific overrides (`sing-box`, `mihomo`, ...) run after cross-platform NodeScripts.
 * - Uniform Pipeline execution for `node_group` (following `docs/examples/node-group/filter.js`) and `node` scripts
 *   (single scripts and anonymous scripts are wrapped in anonymous Pipelines).
 */

import fs from 'node:fs';
import crypto from 'node:crypto';
import ivm from 'isolated-vm';
import yaml from 'js-yaml';
import {
  attachNodeMeta,
  toInternalNode,
  validateAndNormalizeNode,
  createSingBoxProducer,
  createMihomoProducer,
  collectOrderedOverrideSpecsForNode,
  normalizeLabels,
  parseLabelSelector,
  matchesLabelSelector,
  parseSearchQuery,
  matchesSearchQuery,
  filterByQuery,
  parseUserAgent,
  parseSingBoxUa,
  parseMihomoUa,
  parseSemver,
  compareVersions,
  matchesVersionRange,
  parseImportText,
  parseInternalNode,
  parseSingBoxNodes,
  parseMihomoNodes,
  getPlatformDefaultVersion,
  detectCycles,
  deepMerge,
} from '@subscript/core';
import { transformUserScript } from './esm-transform.js';
import { isPrivateOrReservedIp, safeFetchText } from './ssrf.js';
import { parseResolverSpec, resolveDnsQuery } from './resolver.js';
import { resolveScriptSource, resolveOverrideSpec } from './remoteScript.js';
import { isOwnerUser, serializeFastifyRequest } from '../routes/helpers.js';

const SANDBOX_LIBS_BUNDLE_CODE = fs.readFileSync(
  new URL('./generated/sandbox-libs.bundle.js', import.meta.url),
  'utf8',
);

const SANDBOX_BOOTSTRAP_CODE = `
(function initSubScriptRuntime() {
  const __call = async (name, ...args) => {
    const ref = globalThis['__host_' + name];
    if (!ref || typeof ref.apply !== 'function') throw new Error('Host async bridge missing: ' + name);
    const raw = await ref.apply(undefined, args, {
      arguments: { copy: true },
      result: { promise: true, copy: true },
    });
    const envelope = JSON.parse(raw);
    if (!envelope.ok) {
      throw new Error(envelope.error || 'Host async call failed');
    }
    return envelope.value;
  };

  const __callSync = (name, ...args) => {
    const fn = globalThis['__host_' + name];
    if (typeof fn !== 'function') throw new Error('Host bridge missing: ' + name);
    return fn(...args);
  };

  function compileDefaultExportFn(code, errLabel) {
    const transformed = String(code || '')
      .replace(/\\bexport\\s+default\\s+async\\s+function\\b/, 'return async function')
      .replace(/\\bexport\\s+default\\s+function\\b/, 'return function')
      .replace(/\\bexport\\s+default\\s+/, 'return ');
    const factory = new Function(transformed);
    const fn = factory();
    if (typeof fn !== 'function') {
      throw new Error(errLabel || 'Script must export a default function');
    }
    return fn;
  }

  function deepFreeze(obj) {
    if (!obj || typeof obj !== 'object' || Object.isFrozen(obj)) return obj;
    Object.freeze(obj);
    for (const val of Object.values(obj)) {
      deepFreeze(val);
    }
    return obj;
  }

  function runJsOverrideInSandbox(code, targetNode, meta) {
    const fn = compileDefaultExportFn(
      code,
      'JS override must export a default function: export default function(node, ctx) {}',
    );
    const mutableNode = JSON.parse(JSON.stringify(targetNode));
    const next = fn(mutableNode, meta);
    if (next === null) return null;
    // Preserve in-place mutations on node when script returns undefined, or use returned replacement object
    if (next === undefined) return mutableNode;
    return next && typeof next === 'object' ? next : mutableNode;
  }

  function applyPlannedOverridesInSandbox(planItems, targetPlatform, version, runtimeCtx) {
    const out = [];
    for (const item of planItems) {
      let current = item.base;
      // Original internal object is strictly immutable across all chained override scripts
      const immutableRaw = deepFreeze(JSON.parse(JSON.stringify(item.rawNode || {})));
      const meta = {
        rawNode: immutableRaw,
        lib: runtimeCtx.lib,
        secret: runtimeCtx.secret,
        logger: runtimeCtx.logger,
        targetPlatform,
        target: targetPlatform,
        version,
        labels: immutableRaw?.labels || immutableRaw?.nodeMeta?.label || {},
      };
      for (const step of item.steps || []) {
        if (current === null) break;
        if (step.kind === 'js') {
          __callSync('auditPermission', 'override.js', targetPlatform);
          current = runJsOverrideInSandbox(step.code, current, meta);
        } else if (step.kind === 'merge') {
          current = JSON.parse(__callSync('deepMerge', JSON.stringify(current), JSON.stringify(step.patch)));
        }
      }
      if (current !== null) {
        if (current && typeof current === 'object') {
          delete current.nodeMeta;
        }
        out.push({ bucket: item.bucket, node: current });
      }
    }
    return out;
  }

  function createGithubFetcher(opts = {}) {
    const defaultTimeout = Number(opts?.timeout || 15000);
    return {
      get() {
        const state = { user: '', repo: '', ref: 'main', file: '', timeoutMs: defaultTimeout };
        const builder = {
          user(u) { state.user = String(u || ''); return builder; },
          repo(r) { state.repo = String(r || ''); return builder; },
          branch(b) { state.ref = String(b || ''); return builder; },
          tag(t) { state.ref = String(t || ''); return builder; },
          hash(h) { state.ref = String(h || ''); return builder; },
          file(f) { state.file = String(f || ''); return builder; },
          timeout(ms) { state.timeoutMs = Number(ms || defaultTimeout); return builder; },
          ret() { return __call('fetchGithub', JSON.stringify(state)); },
        };
        return builder;
      },
    };
  }

  function createHTTPFetcher(opts = {}) {
    const defaultTimeout = Number(opts?.timeout || 15000);
    const makeBuilder = (method, url) => {
      const state = {
        method,
        url: String(url || ''),
        headers: {},
        body: undefined,
        timeoutMs: defaultTimeout,
        trusted: false,
      };
      const builder = {
        url(u) { state.url = String(u || ''); return builder; },
        header(k, v) { state.headers[String(k)] = String(v); return builder; },
        headers(obj) {
          if (obj && typeof obj === 'object') Object.assign(state.headers, obj);
          return builder;
        },
        body(b) { state.body = typeof b === 'string' ? b : JSON.stringify(b); return builder; },
        timeout(ms) { state.timeoutMs = Number(ms || defaultTimeout); return builder; },
        trust() { state.trusted = true; return builder; },
        ret() { return __call('fetchHttp', JSON.stringify(state)); },
      };
      return builder;
    };

    return {
      get(url) { return makeBuilder('GET', url); },
      post(url) { return makeBuilder('POST', url); },
      request(method, url) { return makeBuilder(String(method || 'GET').toUpperCase(), url); },
    };
  }

  function encodeCacheValue(val) {
    return JSON.stringify({ __subCacheV1: true, data: val });
  }

  function decodeCacheValue(raw) {
    if (raw === null || raw === undefined) return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.__subCacheV1 === true) {
        return parsed.data;
      }
    } catch {
      // Plain text entry (e.g. remote script public cache)
    }
    return raw;
  }

  function parseTtlSeconds(optsOrTtl, fallbackSec) {
    if (typeof optsOrTtl === 'number' && Number.isFinite(optsOrTtl)) {
      return Math.max(1, Math.floor(optsOrTtl));
    }
    if (optsOrTtl && typeof optsOrTtl === 'object' && optsOrTtl.ttl !== undefined) {
      const n = Number(optsOrTtl.ttl);
      if (Number.isFinite(n)) return Math.max(1, Math.floor(n));
    }
    return Math.max(1, Math.floor(Number(fallbackSec || 300)));
  }

  function buildGlobalCacheApi() {
    const defaultTtlSec = 300;
    const api = {
      async get(key, loader, optsOrTtl) {
        const k = String(key);
        const cached = await __call('cacheGet', 'global', '', k);
        if (cached !== null && cached !== undefined) {
          return decodeCacheValue(cached);
        }
        if (typeof loader === 'function') {
          const loaded = await loader();
          if (loaded !== null && loaded !== undefined) {
            const ttlSec = parseTtlSeconds(optsOrTtl, defaultTtlSec);
            await __call('cacheSet', 'global', '', k, encodeCacheValue(loaded), ttlSec);
            return loaded;
          }
          return null;
        }
        return null;
      },
      async set(key, value, optsOrTtl) {
        const ttlSec = parseTtlSeconds(optsOrTtl, defaultTtlSec);
        return Boolean(
          await __call('cacheSet', 'global', '', String(key), encodeCacheValue(value), ttlSec),
        );
      },
      async has(key) {
        const cached = await __call('cacheGet', 'global', '', String(key));
        return cached !== null && cached !== undefined;
      },
      async delete(key) {
        return Boolean(await __call('cacheDelete', 'global', '', String(key)));
      },
      del(key) {
        return api.delete(key);
      },
      chain(optsOrTtl = {}) {
        const chainDefaultTtl = parseTtlSeconds(optsOrTtl, defaultTtlSec);
        const tasks = [];
        const chainObj = {
          get(key, loader, getOpts) {
            tasks.push({ key: String(key), loader, ttlSec: parseTtlSeconds(getOpts, chainDefaultTtl) });
            return chainObj;
          },
          async resolve() {
            const result = {};
            for (const task of tasks) {
              result[task.key] = await api.get(task.key, task.loader, task.ttlSec);
            }
            return result;
          },
          then(onFulfilled, onRejected) {
            return chainObj.resolve().then(onFulfilled, onRejected);
          },
          catch(onRejected) {
            return chainObj.resolve().catch(onRejected);
          },
        };
        return chainObj;
      },
    };
    return api;
  }

  function createResolver(address, opts = {}) {
    const spec = JSON.parse(
      __callSync('parseResolverSpec', String(address ?? ''), JSON.stringify(opts || {})),
    );
    const specJson = JSON.stringify(spec);
    return {
      type: spec.type,
      address: spec.address,
      host: spec.host,
      port: spec.port,
      path: spec.path || '',
      timeout: spec.timeout,
      subnet: spec.subnet || '',
      cache: spec.cache !== false,
      r(domain, queryOpts = {}) {
        return __call('dnsResolve', specJson, String(domain || ''), 'BOTH', JSON.stringify(queryOpts || {}));
      },
      rA(domain, queryOpts = {}) {
        return __call('dnsResolve', specJson, String(domain || ''), 'A', JSON.stringify(queryOpts || {}));
      },
      rAAAA(domain, queryOpts = {}) {
        return __call('dnsResolve', specJson, String(domain || ''), 'AAAA', JSON.stringify(queryOpts || {}));
      },
    };
  }

  function buildRuntimeContext(input, requestUa) {
    let hookCacheCounter = 0;

    function createCache(namespaceOrOpts = {}, maybeOpts = {}) {
      let namespace = '';
      let opts = {};
      if (typeof namespaceOrOpts === 'string') {
        namespace = namespaceOrOpts.trim();
        opts = maybeOpts && typeof maybeOpts === 'object' ? maybeOpts : {};
      } else if (typeof namespaceOrOpts === 'number') {
        opts = { ttl: namespaceOrOpts };
      } else if (namespaceOrOpts && typeof namespaceOrOpts === 'object') {
        opts = namespaceOrOpts;
        namespace = String(opts.namespace || opts.name || '').trim();
      }
      const hookIdx = hookCacheCounter++;
      const resolvedNamespace = namespace || 'hook_' + hookIdx;
      const scope = opts.scope === 'pipeline' ? 'pipeline' : 'script';
      const defaultTtlSec = parseTtlSeconds(opts, 300);

      const cache = {
        namespace: resolvedNamespace,
        scope,
        defaultTtl: defaultTtlSec,
        async get(key, loader, optsOrTtl) {
          const k = String(key);
          const cached = await __call('cacheGet', scope, resolvedNamespace, k);
          if (cached !== null && cached !== undefined) {
            return decodeCacheValue(cached);
          }
          if (typeof loader === 'function') {
            const loaded = await loader();
            if (loaded !== null && loaded !== undefined) {
              const ttlSec = parseTtlSeconds(optsOrTtl, defaultTtlSec);
              await __call(
                'cacheSet',
                scope,
                resolvedNamespace,
                k,
                encodeCacheValue(loaded),
                ttlSec,
              );
              return loaded;
            }
            return null;
          }
          return null;
        },
        async set(key, value, optsOrTtl) {
          const ttlSec = parseTtlSeconds(optsOrTtl, defaultTtlSec);
          return Boolean(
            await __call(
              'cacheSet',
              scope,
              resolvedNamespace,
              String(key),
              encodeCacheValue(value),
              ttlSec,
            ),
          );
        },
        async has(key) {
          const cached = await __call('cacheGet', scope, resolvedNamespace, String(key));
          return cached !== null && cached !== undefined;
        },
        async delete(key) {
          return Boolean(await __call('cacheDelete', scope, resolvedNamespace, String(key)));
        },
        del(key) {
          return cache.delete(key);
        },
        async clear() {
          return Number(await __call('cacheClear', scope, resolvedNamespace));
        },
      };
      return cache;
    }

    const globalCache = buildGlobalCacheApi();
    const logger = {
      info(...args) { __callSync('log', 'info', JSON.stringify(args)); },
      warn(...args) { __callSync('log', 'warn', JSON.stringify(args)); },
      error(...args) { __callSync('log', 'error', JSON.stringify(args)); },
      debug(...args) { __callSync('log', 'debug', JSON.stringify(args)); },
    };

    const secret = {
      get(key, opts = {}) {
        const val = __callSync('getSecret', String(key || ''));
        return val !== null && val !== undefined ? val : (opts?.fallback ?? null);
      },
    };

    const user = {
      id() {
        __callSync('auditPermission', 'user.id', '');
        return input.userId;
      },
      proxies(opts = {}) {
        __callSync('auditPermission', 'user.proxies', '');
        const raw = __callSync('filterProxies', JSON.stringify(opts || {}));
        return JSON.parse(raw);
      },
    };

    const uaApi = {
      raw: requestUa,
      parse(uaStr) {
        const raw = uaStr !== undefined ? String(uaStr) : requestUa;
        return JSON.parse(__callSync('parseUa', raw));
      },
      parseSingBox(uaStr) {
        const raw = uaStr !== undefined ? String(uaStr) : requestUa;
        return JSON.parse(__callSync('parseSingBoxUa', raw));
      },
      parseMihomo(uaStr) {
        const raw = uaStr !== undefined ? String(uaStr) : requestUa;
        return JSON.parse(__callSync('parseMihomoUa', raw));
      },
      parseSemver(ver) {
        return JSON.parse(__callSync('parseSemver', String(ver || '')));
      },
      compare(v1, v2) {
        return Number(__callSync('compareVersions', String(v1 || ''), String(v2 || '')));
      },
      matchesRange(version, range) {
        return Boolean(__callSync('matchesVersionRange', String(version || ''), String(range || '')));
      },
    };

    const semver = {
      parse: uaApi.parseSemver,
      compare: uaApi.compare,
      matchesRange: uaApi.matchesRange,
    };

    const uuidFn = () => String(__callSync('uuid'));
    uuidFn.v4 = uuidFn;
    uuidFn.generate = uuidFn;

    const labelApi = {
      normalize(raw) {
        return JSON.parse(__callSync('normalizeLabels', JSON.stringify(raw ?? {})));
      },
      parse(selector) {
        return JSON.parse(__callSync('parseLabelSelector', JSON.stringify(selector ?? '')));
      },
      match(labelsOrItem, selector) {
        const labels =
          labelsOrItem?.labels ||
          labelsOrItem?.nodeMeta?.label ||
          labelsOrItem?.nodeMeta?.labels ||
          labelsOrItem ||
          {};
        return Boolean(
          __callSync('matchesLabelSelector', JSON.stringify(labels), JSON.stringify(selector ?? '')),
        );
      },
      filter(items, selector) {
        const arr = Array.isArray(items) ? items : [];
        return arr.filter((item) => labelApi.match(item, selector));
      },
      query(items, queryStr, opts = {}) {
        return JSON.parse(
          __callSync(
            'filterByQuery',
            JSON.stringify(Array.isArray(items) ? items : []),
            String(queryStr || ''),
            JSON.stringify(opts || {}),
          ),
        );
      },
    };

    const searchApi = {
      parse(queryStr) {
        return JSON.parse(__callSync('parseSearchQuery', String(queryStr || '')));
      },
      match(item, queryStr, opts = {}) {
        return Boolean(
          __callSync(
            'matchesSearchQuery',
            JSON.stringify(item ?? {}),
            String(queryStr || ''),
            JSON.stringify(opts || {}),
          ),
        );
      },
      filter(items, queryStr, opts = {}) {
        return labelApi.query(items, queryStr, opts);
      },
    };

    const base64Api = {
      encode(str) {
        return String(__callSync('base64Encode', String(str ?? '')));
      },
      decode(str) {
        return String(__callSync('base64Decode', String(str ?? '')));
      },
    };

    const bundledLibs = globalThis.__SUBSCRIPT_LIBS || {};
    const yamlApi = bundledLibs.yaml || {};
    const jsoncApi = bundledLibs.jsonc || {};
    const regionApi = bundledLibs.region || {};

    const ipAddressLib = bundledLibs.ipAddress || {};
    const cidrToolsLib = bundledLibs.cidrTools || {};
    const { Address4, Address6, AddressError, v6 } = ipAddressLib;

    function parseIpAddress(raw) {
      const s = String(raw || '').trim();
      if (Address4 && Address4.isValid(s)) return new Address4(s);
      if (Address6 && Address6.isValid(s)) return new Address6(s);
      throw new (AddressError || Error)('Invalid IP or CIDR address: ' + s);
    }

    function computeCidrInfo(raw) {
      const addr = parseIpAddress(raw);
      const isV4 = addr instanceof Address4;
      const start = addr.startAddress().address;
      const end = addr.endAddress().address;
      const prefixLength = addr.subnetMask;
      const bits = isV4 ? 32 : 128;
      const hostBits = bits - prefixLength;
      const size = hostBits <= 53 ? Math.pow(2, hostBits) : (1n << BigInt(hostBits)).toString();
      return {
        version: isV4 ? 4 : 6,
        address: addr.addressMinusSuffix,
        cidr: start + '/' + prefixLength,
        network: start,
        start,
        end,
        prefixLength,
        subnetMask: addr.subnet,
        size,
      };
    }

    const ipApi = {
      Address4,
      Address6,
      AddressError,
      v6,
      ...cidrToolsLib,
      parse: parseIpAddress,
      isValid(raw) {
        const s = String(raw || '').trim();
        return Boolean((Address4 && Address4.isValid(s)) || (Address6 && Address6.isValid(s)));
      },
      isV4(raw) {
        return Boolean(Address4 && Address4.isValid(String(raw || '').trim()));
      },
      isV6(raw) {
        return Boolean(Address6 && Address6.isValid(String(raw || '').trim()));
      },
      isPrivate(raw) {
        return Boolean(__callSync('isPrivateIp', String(raw || '')));
      },
      cidr: computeCidrInfo,
      inCidr(ipStr, cidrStr) {
        try {
          const ipAddr = parseIpAddress(ipStr);
          const netAddr = parseIpAddress(cidrStr);
          if ((ipAddr instanceof Address4) !== (netAddr instanceof Address4)) return false;
          return ipAddr.isInSubnet(netAddr);
        } catch {
          return false;
        }
      },
      country(ipStr) {
        const res = __callSync('geoipCountry', String(ipStr || ''));
        return res || null;
      },
      geo(ipStr) {
        const raw = __callSync('geoipLookup', String(ipStr || ''));
        return raw ? JSON.parse(raw) : null;
      },
    };

    const cryptoApi = {
      hash(algorithm, data, encoding = 'hex') {
        return String(__callSync('cryptoHash', String(algorithm || 'sha256'), String(data ?? ''), String(encoding || 'hex')));
      },
      md5(data, encoding = 'hex') {
        return String(__callSync('cryptoHash', 'md5', String(data ?? ''), String(encoding || 'hex')));
      },
      sha1(data, encoding = 'hex') {
        return String(__callSync('cryptoHash', 'sha1', String(data ?? ''), String(encoding || 'hex')));
      },
      sha256(data, encoding = 'hex') {
        return String(__callSync('cryptoHash', 'sha256', String(data ?? ''), String(encoding || 'hex')));
      },
      sha512(data, encoding = 'hex') {
        return String(__callSync('cryptoHash', 'sha512', String(data ?? ''), String(encoding || 'hex')));
      },
      hmac(algorithm, key, data, encoding = 'hex') {
        return String(
          __callSync(
            'cryptoHmac',
            String(algorithm || 'sha256'),
            String(key ?? ''),
            String(data ?? ''),
            String(encoding || 'hex'),
          ),
        );
      },
      randomBytes(size = 16, encoding = 'hex') {
        return String(__callSync('cryptoRandomBytes', Number(size || 16), String(encoding || 'hex')));
      },
      uuid: uuidFn,
      uuidv4: uuidFn,
      uuidv5(name, namespace = 'dns') {
        return String(__callSync('cryptoUuidV5', String(name ?? ''), String(namespace || 'dns')));
      },
      base64UrlEncode(str) {
        return String(__callSync('base64UrlEncode', String(str ?? '')));
      },
      base64UrlDecode(str) {
        return String(__callSync('base64UrlDecode', String(str ?? '')));
      },
      hexEncode(str) {
        return String(__callSync('hexEncode', String(str ?? '')));
      },
      hexDecode(str) {
        return String(__callSync('hexDecode', String(str ?? '')));
      },
    };

    const urlApi = {
      parse(urlStr, base) {
        return JSON.parse(__callSync('urlParse', String(urlStr ?? ''), base !== undefined ? String(base) : ''));
      },
      format(parts) {
        return String(__callSync('urlFormat', JSON.stringify(parts ?? {})));
      },
      parseQuery(qs) {
        return JSON.parse(__callSync('urlParseQuery', String(qs ?? '')));
      },
      stringifyQuery(obj) {
        return String(__callSync('urlStringifyQuery', JSON.stringify(obj ?? {})));
      },
      encode(str) {
        return encodeURIComponent(String(str ?? ''));
      },
      decode(str) {
        return decodeURIComponent(String(str ?? ''));
      },
    };

    function buildProducerWrapper(target, versionOrOpts) {
      const initOpts =
        typeof versionOrOpts === 'string'
          ? { version: versionOrOpts, ua: requestUa }
          : { ua: requestUa, ...(versionOrOpts && typeof versionOrOpts === 'object' ? versionOrOpts : {}) };

      const normalizeOpts = (enableOrOpts, legacyOpts) => {
        if (typeof enableOrOpts === 'boolean') {
          return { ...(legacyOpts || {}), enableOverride: enableOrOpts };
        }
        return enableOrOpts && typeof enableOrOpts === 'object' ? enableOrOpts : {};
      };

      // Platform-specific UA parser extracted inside lib.createSingBox() / lib.createMihomo()
      const platformUa =
        target === 'sing-box' ? uaApi.parseSingBox(initOpts.ua) : uaApi.parseMihomo(initOpts.ua);
      const requestedChannel = target === 'sing-box' && initOpts.channel === 'testing' ? 'testing' : 'stable';
      const defaultVer = String(__callSync('getDefaultVersion', target, requestedChannel));
      const resolvedVersion =
        initOpts.version ||
        (target === 'sing-box'
          ? (platformUa.matched && platformUa.version?.full) || defaultVer
          : (platformUa.isMihomoCore && platformUa.coreVersion?.full) || defaultVer);
      const resolvedSemver = uaApi.parseSemver(resolvedVersion);

      const runNodeScriptsForTarget = (inputProxies) => {
        const out = [];
        for (const rawProxy of inputProxies || []) {
          let current = rawProxy;
          const nodeId = rawProxy?.nodeMeta?.id || rawProxy?.id || '';
          const codes = nodeId ? JSON.parse(__callSync('getNodeScripts', String(nodeId))) : [];
          for (const code of codes) {
            if (current === null) break;
            __callSync('auditPermission', 'node.script', target);
            const fn = compileDefaultExportFn(
              code,
              'Node script must export a default function: export default function(node, ctx) {}',
            );
            const next = fn(JSON.parse(JSON.stringify(current)), {
              lib,
              secret,
              logger,
              targetPlatform: target,
              target,
              version: resolvedVersion,
              labels: current?.labels || current?.nodeMeta?.label || {},
            });
            if (next === null) {
              current = null;
            } else if (next !== undefined) {
              if (typeof next !== 'object' || Array.isArray(next)) {
                throw new Error('Node script must return a plain object, undefined, or null');
              }
              // Preserve nodeMeta.id if script omitted it so downstream overrides & group refs stay intact
              if (nodeId && (!next.nodeMeta || !next.nodeMeta.id)) {
                next.nodeMeta = { ...(current?.nodeMeta || {}), ...(next.nodeMeta || {}), id: nodeId };
              }
              current = next;
            }
          }
          if (current !== null) out.push(current);
        }
        return out;
      };

      const runPlan = (proxies, opts, split) => {
        const preparedProxies = runNodeScriptsForTarget(proxies || []);
        const rawPlan = __callSync(
          'planProduce',
          target,
          JSON.stringify(initOpts),
          JSON.stringify(preparedProxies),
          JSON.stringify({ ...opts, split }),
        );
        const plan = JSON.parse(rawPlan);
        const resolved = applyPlannedOverridesInSandbox(plan.items, target, plan.version, {
          lib,
          secret,
          logger,
        });
        if (split) {
          if (target === 'sing-box') {
            return {
              outbounds: resolved.filter((r) => r.bucket === 'outbound').map((r) => r.node),
              endpoints: resolved.filter((r) => r.bucket === 'endpoint').map((r) => r.node),
              cycles: plan.cycles || [],
            };
          }
          return {
            proxies: resolved.filter((r) => r.bucket === 'proxy').map((r) => r.node),
            'proxy-groups': resolved.filter((r) => r.bucket === 'group').map((r) => r.node),
            cycles: plan.cycles || [],
          };
        }
        return resolved.map((r) => r.node);
      };

      return {
        version: resolvedVersion,
        channel: requestedChannel,
        semver: resolvedSemver,
        target,
        ua: platformUa,
        parseUa(uaStr) {
          const targetRaw = uaStr !== undefined ? String(uaStr) : String(initOpts.ua || '');
          return target === 'sing-box' ? uaApi.parseSingBox(targetRaw) : uaApi.parseMihomo(targetRaw);
        },
        parse(rawInput) {
          const payload = typeof rawInput === 'string' ? rawInput : JSON.stringify(rawInput ?? []);
          return JSON.parse(__callSync('parsePlatformNodes', target, payload));
        },
        produce(proxies, enableOrOpts = {}, legacyOpts = {}) {
          return runPlan(proxies, normalizeOpts(enableOrOpts, legacyOpts), false);
        },
        produceSplit(proxies, enableOrOpts = {}, legacyOpts = {}) {
          return runPlan(proxies, normalizeOpts(enableOrOpts, legacyOpts), true);
        },
      };
    }

    const lib = {
      ua: uaApi,
      semver,
      yaml: yamlApi,
      jsonc: jsoncApi,
      ip: ipApi,
      region: regionApi,
      crypto: cryptoApi,
      url: urlApi,
      uuid: uuidFn,
      label: labelApi,
      search: searchApi,
      base64: base64Api,
      cache: globalCache,
      merge(a, b) {
        return JSON.parse(__callSync('deepMerge', JSON.stringify(a ?? {}), JSON.stringify(b ?? {})));
      },
      deepMerge(a, b) {
        return JSON.parse(__callSync('deepMerge', JSON.stringify(a ?? {}), JSON.stringify(b ?? {})));
      },
      parseNodes(text, opts = {}) {
        return JSON.parse(__callSync('parseNodes', String(text || ''), JSON.stringify(opts || {})));
      },
      detectCycles(nodesList, opts = {}) {
        return JSON.parse(
          __callSync(
            'detectCycles',
            JSON.stringify(Array.isArray(nodesList) ? nodesList : []),
            JSON.stringify(opts || {}),
          ),
        );
      },
      createResolver,
      createGithubFetcher,
      createHttpFetcher: createHTTPFetcher,
      createCache,
      evalScript(code, optsOrArgs = {}) {
        __callSync('auditPermission', 'evalScript', 'inline_eval');
        const args = Array.isArray(optsOrArgs) ? optsOrArgs : (optsOrArgs?.args || []);
        const fn = new Function('args', String(code || ''));
        return fn(args);
      },
      createSingBox(opts = {}) {
        return buildProducerWrapper('sing-box', opts);
      },
      createMihomo(opts = {}) {
        return buildProducerWrapper('mihomo', opts);
      },
    };
    return { lib, uaApi, user, secret, logger };
  }

  function extractRequestUa(reqHeaders) {
    for (const [k, v] of Object.entries(reqHeaders || {})) {
      if (k.toLowerCase() === 'user-agent') return String(v || '');
    }
    return '';
  }

  globalThis.__runSubScriptModule = async function __runSubScriptModule(
    wrappedCode,
    mode,
    inputJson,
  ) {
    const input = JSON.parse(inputJson || '{}');
    const modFn = new Function(wrappedCode);
    const mod = modFn();

    if (mode === 'configure') {
      if (typeof mod.configure !== 'function') return JSON.stringify({});
      const { lib } = buildRuntimeContext({}, '');
      const schema = await mod.configure({ lib });
      return JSON.stringify(schema && typeof schema === 'object' ? schema : {});
    }

    if (typeof mod.produce !== 'function') {
      throw new Error('Script must export a produce() function');
    }

    const responseState = {
      statusCode: 200,
      statusSet: false,
      headers: {},
      removedHeaders: [],
      chunks: [],
      replacedBody: false,
      written: false,
    };

    const response = {
      get statusCode() {
        return responseState.statusCode;
      },
      set statusCode(code) {
        responseState.statusCode = Number(code || 200);
        responseState.statusSet = true;
      },
      code(statusCode) {
        responseState.statusCode = Number(statusCode || 200);
        responseState.statusSet = true;
        return response;
      },
      status(statusCode) {
        return response.code(statusCode);
      },
      header(name, value) {
        const key = String(name || '').toLowerCase();
        if (key) {
          responseState.headers[key] = Array.isArray(value) ? value.map(String) : String(value);
          responseState.removedHeaders = responseState.removedHeaders.filter((h) => h !== key);
        }
        return response;
      },
      headers(obj) {
        if (obj && typeof obj === 'object') {
          for (const [k, v] of Object.entries(obj)) {
            if (v !== undefined) response.header(k, v);
          }
        }
        return response;
      },
      getHeader(name) {
        return responseState.headers[String(name || '').toLowerCase()];
      },
      getHeaders() {
        return { ...responseState.headers };
      },
      hasHeader(name) {
        return Object.prototype.hasOwnProperty.call(
          responseState.headers,
          String(name || '').toLowerCase(),
        );
      },
      removeHeader(name) {
        const key = String(name || '').toLowerCase();
        if (key) {
          delete responseState.headers[key];
          if (!responseState.removedHeaders.includes(key)) {
            responseState.removedHeaders.push(key);
          }
        }
        return response;
      },
      type(contentType) {
        return response.header('content-type', String(contentType || ''));
      },
      redirect(urlOrCode, maybeCodeOrUrl) {
        let code = 302;
        let url = '';
        if (typeof urlOrCode === 'number') {
          code = urlOrCode;
          url = String(maybeCodeOrUrl || '');
        } else {
          url = String(urlOrCode || '');
          if (maybeCodeOrUrl !== undefined) code = Number(maybeCodeOrUrl || 302);
        }
        response.code(code);
        response.header('location', url);
        responseState.written = true;
        return response;
      },
      send(payload) {
        responseState.written = true;
        responseState.replacedBody = true;
        if (payload === undefined || payload === null) {
          responseState.chunks = [''];
        } else if (typeof payload === 'string') {
          if (!response.hasHeader('content-type')) {
            response.type('text/plain; charset=utf-8');
          }
          responseState.chunks = [payload];
        } else {
          if (!response.hasHeader('content-type')) {
            response.type('application/json; charset=utf-8');
          }
          responseState.chunks = [JSON.stringify(payload)];
        }
        return response;
      },
      write(data, opts = {}) {
        responseState.written = true;
        if (opts && typeof opts === 'object') {
          if (opts.statusCode) response.code(opts.statusCode);
          if (opts.contentType) response.type(opts.contentType);
          if (opts.headers && typeof opts.headers === 'object') {
            response.headers(opts.headers);
          }
        }
        const chunk = typeof data === 'string' ? data : JSON.stringify(data);
        responseState.chunks.push(chunk);
        return response;
      },
    };

    const requestUa = extractRequestUa(input.request?.headers);
    const { lib, uaApi, user, secret, logger } = buildRuntimeContext(input, requestUa);
    const parsedUa = uaApi.parse(requestUa);

    const enrichedRequest = {
      ...(input.request || { query: {}, headers: {} }),
      ua: parsedUa,
    };

    const returned = await mod.produce({
      lib,
      config: input.config || {},
      user,
      secret,
      request: enrichedRequest,
      response,
      ua: parsedUa,
      prev: input.prev || {},
      logger,
    });

    // Strict return-type classification:
    // - null      => terminate pipeline immediately
    // - undefined => continue without merging
    // - plain obj => merge into prev and continue
    // - anything else (primitive/array) => throw HTTP error
    let returnKind = 'undefined';
    let returnType = typeof returned;
    let payload = null;
    if (returned === null) {
      returnKind = 'null';
      returnType = 'null';
    } else if (returned === undefined) {
      returnKind = 'undefined';
    } else if (typeof returned === 'object' && !Array.isArray(returned)) {
      returnKind = 'object';
      payload = returned;
    } else {
      returnKind = 'invalid';
      returnType = Array.isArray(returned) ? 'array' : typeof returned;
    }

    return JSON.stringify({
      returnKind,
      returnType,
      returned: payload,
      response: responseState,
    });
  };

  /**
   * Run a NodeGroup filter script (docs/examples/node-group/filter.js convention):
   *   export default function (nodes, { group, lib }) { ... }
   * Accepts returning:
   * - undefined => unchanged
   * - null => empty []
   * - array of nodes / nulls / booleans (if boolean true => keeps original node at index; null/false/undefined => dropped)
   */
  globalThis.__runNodeGroupScript = async function __runNodeGroupScript(code, inputJson) {
    const input = JSON.parse(inputJson || '{}');
    const { lib, secret, logger } = buildRuntimeContext(input, '');
    const fn = compileDefaultExportFn(
      code,
      'NodeGroup script must export a default function: export default function(nodes, { group, lib }) {}',
    );
    const origNodes = Array.isArray(input.nodes) ? input.nodes : [];
    const res = await fn(JSON.parse(JSON.stringify(origNodes)), {
      group: input.group || {},
      lib,
      secret,
      logger,
    });
    if (res === undefined) return JSON.stringify({ nodes: origNodes });
    if (res === null) return JSON.stringify({ nodes: [] });
    if (!Array.isArray(res)) {
      throw new Error('NodeGroup script must return an array, undefined, or null');
    }
    const filtered = [];
    for (let i = 0; i < res.length; i += 1) {
      const item = res[i];
      if (item === null || item === undefined || item === false) continue;
      if (item === true) {
        if (origNodes[i]) filtered.push(origNodes[i]);
        continue;
      }
      if (typeof item === 'object') filtered.push(item);
    }
    return JSON.stringify({ nodes: filtered });
  };

  /**
   * Run a Subscribe script (docs/examples/subscribe/{mihomo,sing-box}.js convention):
   *   export default async function (content, { lib, platform, format, response, subscription, request, ua, user, secret, logger }) { ... }
   */
  globalThis.__runSubscribeScript = async function __runSubscribeScript(code, inputJson) {
    const input = JSON.parse(inputJson || '{}');
    const requestUa = extractRequestUa(input.request?.headers);
    const { lib, uaApi, user, secret, logger } = buildRuntimeContext(input, requestUa);
    const parsedUa = uaApi.parse(requestUa);
    const enrichedRequest = {
      ...(input.request || { query: {}, headers: {} }),
      ua: parsedUa,
    };

    const fn = compileDefaultExportFn(
      code,
      'Subscribe script must export a default function: export default function(content, { lib, platform, response }) {}',
    );
    const primaryInput = input.inputPayload !== undefined ? input.inputPayload : String(input.content || '');
    const res = await fn(primaryInput, {
      lib,
      platform: String(input.platform || ''),
      format: String(input.platform || ''),
      response: input.response ?? null,
      subscription: input.subscription || {},
      request: enrichedRequest,
      ua: parsedUa,
      user,
      secret,
      logger,
    });

    if (res === null) return JSON.stringify({ kind: 'nodes', nodes: [] });
    if (res === undefined) return JSON.stringify({ kind: 'undefined' });
    if (typeof res === 'string') return JSON.stringify({ kind: 'string', text: res });
    if (Array.isArray(res)) {
      const cleaned = res.filter((item) => item && typeof item === 'object');
      return JSON.stringify({ kind: 'nodes', nodes: cleaned });
    }
    if (typeof res === 'object' && Array.isArray(res.nodes)) {
      const cleaned = res.nodes.filter((item) => item && typeof item === 'object');
      return JSON.stringify({ kind: 'nodes', nodes: cleaned });
    }
    throw new Error(
      'Subscribe script must return a node array, a raw text string, undefined, or null',
    );
  };

  /**
   * Run a single-node script directly for live preview in the Anonymous Script Workspace.
   */
  globalThis.__runSingleNodeScriptPreview = async function __runSingleNodeScriptPreview(code, inputJson) {
    const input = JSON.parse(inputJson || '{}');
    const { lib, secret, logger } = buildRuntimeContext(input, '');
    const fn = compileDefaultExportFn(
      code,
      'Node script must export a default function: export default function(node, ctx) {}',
    );
    const current = JSON.parse(JSON.stringify(input.node || {}));
    const targetPlatform = String(input.targetPlatform || 'sing-box');
    const version = String(input.version || '');
    const next = await fn(current, {
      lib,
      secret,
      logger,
      targetPlatform,
      target: targetPlatform,
      version,
      labels: current?.labels || current?.nodeMeta?.label || {},
    });
    if (next === null) return JSON.stringify({ excluded: true, node: null });
    if (next === undefined) return JSON.stringify({ excluded: false, node: current });
    if (typeof next !== 'object' || Array.isArray(next)) {
      throw new Error('Node script must return a plain object, undefined, or null');
    }
    return JSON.stringify({ excluded: false, node: next });
  };
  /**
   * Run a JS override directly for live preview in the full-workspace Code Editor.
   */
  globalThis.__runOverrideScriptPreview = async function __runOverrideScriptPreview(code, inputJson) {
    const input = JSON.parse(inputJson || '{}');
    const { lib, secret, logger } = buildRuntimeContext(input, '');
    const immutableRaw = deepFreeze(JSON.parse(JSON.stringify(input.rawNode || {})));
    const targetPlatform = String(input.targetPlatform || 'sing-box');
    const version = String(input.version || '');
    const out = runJsOverrideInSandbox(code, input.baseNode || {}, {
      rawNode: immutableRaw,
      lib,
      secret,
      logger,
      targetPlatform,
      target: targetPlatform,
      version,
      labels: immutableRaw?.labels || immutableRaw?.nodeMeta?.label || {},
    });
    if (out === null) return JSON.stringify({ excluded: true, node: null });
    if (out && typeof out === 'object') delete out.nodeMeta;
    return JSON.stringify({ excluded: false, node: out });
  };
})();
`;

export function normalizeConfigureSchema(rawSchema) {
  const result = {};
  if (!rawSchema || typeof rawSchema !== 'object') return result;

  for (const [key, def] of Object.entries(rawSchema)) {
    if (!def || typeof def !== 'object') continue;
    let type = def.type;
    if (!type && def.defaultValue !== undefined) {
      const t = typeof def.defaultValue;
      if (t === 'boolean' || t === 'number' || t === 'string') type = t;
    }
    type = type || 'string';

    result[key] = {
      key,
      type,
      defaultValue: def.defaultValue !== undefined ? def.defaultValue : type === 'boolean' ? false : '',
      name: def.name || key,
      description: def.description || '',
      options: Array.isArray(def.options) ? def.options : undefined,
      requestControl: def.requestControl
        ? {
            enabled: Boolean(def.requestControl.enabled),
            query: def.requestControl.query || undefined,
            header: def.requestControl.header || undefined,
          }
        : undefined,
    };
  }
  return result;
}

function coerceConfigValue(rawVal, type) {
  if (type === 'boolean') {
    if (typeof rawVal === 'boolean') return rawVal;
    const s = String(rawVal).trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes' || s === 'on';
  }
  if (type === 'number') {
    const n = Number(rawVal);
    return Number.isNaN(n) ? 0 : n;
  }
  return String(rawVal ?? '');
}

export function resolveEffectiveConfig(schema, savedValues = {}, request = { query: {}, headers: {} }) {
  const resolved = {};
  const query = request?.query || {};
  const headers = {};
  for (const [k, v] of Object.entries(request?.headers || {})) {
    headers[k.toLowerCase()] = v;
  }

  for (const [key, field] of Object.entries(schema || {})) {
    let val =
      savedValues && savedValues[key] !== undefined ? savedValues[key] : field.defaultValue;
    if (field.requestControl?.enabled) {
      if (field.requestControl.query && query[field.requestControl.query] !== undefined) {
        val = query[field.requestControl.query];
      }
      if (field.requestControl.header) {
        const headerVal = headers[field.requestControl.header.toLowerCase()];
        if (headerVal !== undefined) val = headerVal;
      }
    }
    resolved[key] = coerceConfigValue(val, field.type);
  }
  return resolved;
}

/**
 * Run a sandbox task inside a freshly allocated V8 Isolate with both CPU and wall-clock timeouts
 * and guaranteed cleanup on completion, error, or timeout.
 */
async function runInIsolate({ memoryLimitMb = 64, timeoutMs = 15000, label = 'Script', setup, run }) {
  const isolate = new ivm.Isolate({ memoryLimit: memoryLimitMb });
  let wallTimer;
  try {
    const context = await isolate.createContext();
    if (setup) await setup(context);
    await context.eval(SANDBOX_LIBS_BUNDLE_CODE);
    await context.eval(SANDBOX_BOOTSTRAP_CODE);

    const timeoutPromise = new Promise((_, reject) => {
      wallTimer = setTimeout(() => {
        try {
          if (!isolate.isDisposed) isolate.dispose();
        } catch {
          // ignore
        }
        reject(new Error(`${label} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    return await Promise.race([run(context, timeoutMs), timeoutPromise]);
  } finally {
    clearTimeout(wallTimer);
    try {
      if (!isolate.isDisposed) isolate.dispose();
    } catch {
      // ignore
    }
  }
}

export async function inspectScriptConfigure(code, options = {}) {
  const wrappedCode = transformUserScript(code);
  const timeoutMs = Math.min(options.timeoutMs || 5000, 10000);
  const rawJson = await runInIsolate({
    memoryLimitMb: options.memoryLimitMb || 32,
    timeoutMs,
    label: 'Script configure()',
    setup: (context) => attachPureLibHostBridges(context.global, [], { geoip: options.geoip || null }),
    run: (context, ms) =>
      context.evalClosure('return globalThis.__runSubScriptModule($0, $1, $2);', [wrappedCode, 'configure', '{}'], {
        arguments: { copy: true },
        result: { promise: true, copy: true },
        timeout: ms,
      }),
  });
  return normalizeConfigureSchema(JSON.parse(rawJson));
}

const ALLOWED_HASH_ALGORITHMS = new Set(['md5', 'sha1', 'sha256', 'sha384', 'sha512']);
const ALLOWED_CRYPTO_ENCODINGS = new Set(['hex', 'base64', 'base64url']);
const UUID_V5_NAMESPACES = {
  dns: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
  url: '6ba7b811-9dad-11d1-80b4-00c04fd430c8',
  oid: '6ba7b812-9dad-11d1-80b4-00c04fd430c8',
  x500: '6ba7b814-9dad-11d1-80b4-00c04fd430c8',
};

function computeUuidV5(name, rawNamespace) {
  const nsKey = String(rawNamespace || 'dns').trim().toLowerCase();
  const nsUuid = UUID_V5_NAMESPACES[nsKey] || nsKey;
  const hex = nsUuid.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(hex)) {
    throw new Error(`Invalid UUIDv5 namespace: ${rawNamespace}`);
  }
  const nsBytes = Buffer.from(hex, 'hex');
  const nameBytes = Buffer.from(String(name ?? ''), 'utf8');
  const digest = crypto.createHash('sha1').update(nsBytes).update(nameBytes).digest();
  digest[6] = (digest[6] & 0x0f) | 0x50; // version 5
  digest[8] = (digest[8] & 0x3f) | 0x80; // RFC 4122 variant
  const h = digest.subarray(0, 16).toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function searchParamsToObject(sp) {
  const out = {};
  for (const [k, v] of sp.entries()) {
    if (Object.prototype.hasOwnProperty.call(out, k)) {
      if (Array.isArray(out[k])) out[k].push(v);
      else out[k] = [out[k], v];
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function attachPureLibHostBridges(jail, groups = [], { geoip = null } = {}) {
  await jail.set('__host_parseUa', new ivm.Callback((rawUa) => JSON.stringify(parseUserAgent(rawUa))));
  await jail.set(
    '__host_getDefaultVersion',
    new ivm.Callback((target, channel) => getPlatformDefaultVersion(target, channel || 'stable')),
  );
  await jail.set(
    '__host_parseSingBoxUa',
    new ivm.Callback((rawUa) => JSON.stringify(parseSingBoxUa(rawUa))),
  );
  await jail.set(
    '__host_parseMihomoUa',
    new ivm.Callback((rawUa) => JSON.stringify(parseMihomoUa(rawUa))),
  );
  await jail.set('__host_parseSemver', new ivm.Callback((ver) => JSON.stringify(parseSemver(ver))));
  await jail.set('__host_compareVersions', new ivm.Callback((a, b) => compareVersions(a, b)));
  await jail.set(
    '__host_matchesVersionRange',
    new ivm.Callback((ver, range) => matchesVersionRange(ver, range)),
  );
  await jail.set('__host_uuid', new ivm.Callback(() => crypto.randomUUID()));
  await jail.set(
    '__host_normalizeLabels',
    new ivm.Callback((rawJson) => JSON.stringify(normalizeLabels(JSON.parse(rawJson || '{}')))),
  );
  await jail.set(
    '__host_parseLabelSelector',
    new ivm.Callback((selJson) => JSON.stringify(parseLabelSelector(JSON.parse(selJson || '""')))),
  );
  await jail.set(
    '__host_matchesLabelSelector',
    new ivm.Callback((labelsJson, selJson) =>
      matchesLabelSelector(JSON.parse(labelsJson || '{}'), JSON.parse(selJson || '""')),
    ),
  );
  await jail.set('__host_parseSearchQuery', new ivm.Callback((q) => JSON.stringify(parseSearchQuery(q))));
  await jail.set(
    '__host_matchesSearchQuery',
    new ivm.Callback((itemJson, q, optsJson) =>
      matchesSearchQuery(JSON.parse(itemJson || '{}'), q, JSON.parse(optsJson || '{}')),
    ),
  );
  await jail.set(
    '__host_filterByQuery',
    new ivm.Callback((itemsJson, q, optsJson) =>
      JSON.stringify(filterByQuery(JSON.parse(itemsJson || '[]'), q, JSON.parse(optsJson || '{}'))),
    ),
  );
  await jail.set(
    '__host_base64Encode',
    new ivm.Callback((str) => Buffer.from(String(str ?? ''), 'utf8').toString('base64')),
  );
  await jail.set(
    '__host_base64Decode',
    new ivm.Callback((str) => Buffer.from(String(str ?? ''), 'base64').toString('utf8')),
  );
  await jail.set(
    '__host_parseNodes',
    new ivm.Callback((text, optsJson) =>
      JSON.stringify(parseImportText(text, JSON.parse(optsJson || '{}'))),
    ),
  );
  await jail.set(
    '__host_parsePlatformNodes',
    new ivm.Callback((target, rawJsonOrStr) => {
      let parsedInput = rawJsonOrStr;
      try {
        parsedInput = JSON.parse(rawJsonOrStr);
      } catch {
        // Keep raw string for YAML/JSON string inputs
      }
      const parsed =
        target === 'sing-box' ? parseSingBoxNodes(parsedInput) : parseMihomoNodes(parsedInput);
      return JSON.stringify(parsed);
    }),
  );
  await jail.set(
    '__host_detectCycles',
    new ivm.Callback((nodesJson, optsJson) => {
      const parsedOpts = JSON.parse(optsJson || '{}');
      return JSON.stringify(
        detectCycles(JSON.parse(nodesJson || '[]'), parsedOpts.groups || groups || []),
      );
    }),
  );
  await jail.set(
    '__host_deepMerge',
    new ivm.Callback((aJson, bJson) => JSON.stringify(deepMerge(JSON.parse(aJson), JSON.parse(bJson)))),
  );
  await jail.set(
    '__host_isPrivateIp',
    new ivm.Callback((ipStr) => isPrivateOrReservedIp(String(ipStr || ''))),
  );
  await jail.set(
    '__host_geoipCountry',
    new ivm.Callback((ipStr) => (geoip ? geoip.country(String(ipStr || '')) || '' : '')),
  );
  await jail.set(
    '__host_geoipLookup',
    new ivm.Callback((ipStr) => {
      if (!geoip) return '';
      const info = geoip.lookup(String(ipStr || ''));
      return info ? JSON.stringify(info) : '';
    }),
  );
  await jail.set(
    '__host_parseResolverSpec',
    new ivm.Callback((addr, optsJson) =>
      JSON.stringify(parseResolverSpec(addr, JSON.parse(optsJson || '{}'))),
    ),
  );
  await jail.set(
    '__host_cryptoHash',
    new ivm.Callback((alg, data, enc) => {
      const a = String(alg || 'sha256').toLowerCase();
      const e = String(enc || 'hex').toLowerCase();
      if (!ALLOWED_HASH_ALGORITHMS.has(a)) throw new Error(`Unsupported hash algorithm: ${a}`);
      if (!ALLOWED_CRYPTO_ENCODINGS.has(e)) throw new Error(`Unsupported digest encoding: ${e}`);
      return crypto.createHash(a).update(String(data ?? ''), 'utf8').digest(e);
    }),
  );
  await jail.set(
    '__host_cryptoHmac',
    new ivm.Callback((alg, key, data, enc) => {
      const a = String(alg || 'sha256').toLowerCase();
      const e = String(enc || 'hex').toLowerCase();
      if (!ALLOWED_HASH_ALGORITHMS.has(a)) throw new Error(`Unsupported HMAC algorithm: ${a}`);
      if (!ALLOWED_CRYPTO_ENCODINGS.has(e)) throw new Error(`Unsupported digest encoding: ${e}`);
      return crypto.createHmac(a, String(key ?? '')).update(String(data ?? ''), 'utf8').digest(e);
    }),
  );
  await jail.set(
    '__host_cryptoRandomBytes',
    new ivm.Callback((size, enc) => {
      const n = Math.max(1, Math.min(1024, Math.floor(Number(size || 16))));
      const e = String(enc || 'hex').toLowerCase();
      if (!ALLOWED_CRYPTO_ENCODINGS.has(e)) throw new Error(`Unsupported encoding: ${e}`);
      return crypto.randomBytes(n).toString(e);
    }),
  );
  await jail.set(
    '__host_cryptoUuidV5',
    new ivm.Callback((name, ns) => computeUuidV5(name, ns)),
  );
  await jail.set(
    '__host_base64UrlEncode',
    new ivm.Callback((str) => Buffer.from(String(str ?? ''), 'utf8').toString('base64url')),
  );
  await jail.set(
    '__host_base64UrlDecode',
    new ivm.Callback((str) => Buffer.from(String(str ?? ''), 'base64url').toString('utf8')),
  );
  await jail.set(
    '__host_hexEncode',
    new ivm.Callback((str) => Buffer.from(String(str ?? ''), 'utf8').toString('hex')),
  );
  await jail.set(
    '__host_hexDecode',
    new ivm.Callback((str) => Buffer.from(String(str ?? ''), 'hex').toString('utf8')),
  );
  await jail.set(
    '__host_urlParse',
    new ivm.Callback((urlStr, baseStr) => {
      const u = baseStr ? new URL(String(urlStr), String(baseStr)) : new URL(String(urlStr));
      return JSON.stringify({
        href: u.href,
        origin: u.origin,
        protocol: u.protocol,
        username: u.username,
        password: u.password,
        host: u.host,
        hostname: u.hostname,
        port: u.port,
        pathname: u.pathname,
        search: u.search,
        hash: u.hash,
        query: searchParamsToObject(u.searchParams),
      });
    }),
  );
  await jail.set(
    '__host_urlFormat',
    new ivm.Callback((partsJson) => {
      const parts = JSON.parse(partsJson || '{}');
      let u;
      if (parts.href) {
        u = new URL(String(parts.href));
      } else if (parts.base) {
        u = new URL(String(parts.pathname || '/'), String(parts.base));
      } else {
        const proto = String(parts.protocol || 'https:').replace(/:?$/, ':');
        const host = String(parts.host || parts.hostname || '');
        if (!host) throw new Error('url.format requires href, base, host, or hostname');
        u = new URL(`${proto}//${host}`);
      }
      if (parts.protocol && !parts.href) u.protocol = String(parts.protocol);
      if (parts.username !== undefined) u.username = String(parts.username);
      if (parts.password !== undefined) u.password = String(parts.password);
      if (parts.hostname !== undefined) u.hostname = String(parts.hostname);
      if (parts.port !== undefined) u.port = String(parts.port);
      if (parts.pathname !== undefined && !parts.base) u.pathname = String(parts.pathname);
      if (parts.hash !== undefined) u.hash = String(parts.hash);
      if (parts.query && typeof parts.query === 'object') {
        const sp = new URLSearchParams();
        for (const [k, v] of Object.entries(parts.query)) {
          if (v === undefined || v === null) continue;
          if (Array.isArray(v)) v.forEach((item) => sp.append(k, String(item)));
          else sp.set(k, String(v));
        }
        u.search = sp.toString();
      } else if (parts.search !== undefined) {
        u.search = String(parts.search);
      }
      return u.toString();
    }),
  );
  await jail.set(
    '__host_urlParseQuery',
    new ivm.Callback((qs) => {
      const cleaned = String(qs ?? '').replace(/^\?/, '');
      return JSON.stringify(searchParamsToObject(new URLSearchParams(cleaned)));
    }),
  );
  await jail.set(
    '__host_urlStringifyQuery',
    new ivm.Callback((objJson) => {
      const obj = JSON.parse(objJson || '{}');
      const sp = new URLSearchParams();
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          if (v === undefined || v === null) continue;
          if (Array.isArray(v)) v.forEach((item) => sp.append(k, String(item)));
          else sp.set(k, String(v));
        }
      }
      return sp.toString();
    }),
  );
}

/**
 * Build ordered platform-specific override steps for a node & targetPlatform.
 */
function buildOverrideStepsForNode(
  rawNode,
  targetPlatform,
  version,
  overridesById,
  overridePipelinesById,
  groups,
) {
  const orderedSpecs = collectOrderedOverrideSpecsForNode(
    rawNode,
    targetPlatform,
    overridesById,
    overridePipelinesById,
    groups,
  );

  const steps = [];
  for (const spec of orderedSpecs) {
    if (!spec) continue;
    if (spec.versionRange && !matchesVersionRange(version, spec.versionRange)) continue;
    const format = spec.format || (typeof spec.content === 'string' ? 'js' : 'json');
    if (format === 'js') {
      if (spec.content && String(spec.content).trim()) {
        steps.push({ kind: 'js', code: String(spec.content) });
      }
      continue;
    }
    let patch = spec.content;
    if (typeof patch === 'string') patch = yaml.load(patch);
    if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
      steps.push({ kind: 'merge', patch });
    }
  }
  return steps;
}

async function attachCommonHostBridges(
  jail,
  {
    user,
    db,
    script,
    pipelineId = '',
    nodes,
    groups,
    overridesById,
    overridePipelinesById,
    nodeScriptCodesByNodeId = {},
    audit,
    timeoutMs,
    fetcherFn,
    geoip = null,
    allowPrivateDns = false,
    dnsFetchImpl = null,
  },
) {
  const recordPerm = (perm, detail = '') => {
    if (!audit) return;
    const entry = detail ? `${perm}:${detail}` : perm;
    if (!audit.permissions.includes(entry)) audit.permissions.push(entry);
  };

  await jail.set(
    '__host_log',
    new ivm.Callback((level, argsJson) => {
      if (!audit) return;
      let args = [];
      try {
        args = JSON.parse(argsJson);
      } catch {
        args = [argsJson];
      }
      audit.logs.push({
        timestamp: Date.now(),
        scriptId: script?.id || '',
        scriptName: script?.name || '',
        level,
        message: args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '),
      });
    }),
  );

  await jail.set(
    '__host_auditPermission',
    new ivm.Callback((perm, detail) => recordPerm(perm, detail)),
  );
  await attachPureLibHostBridges(jail, groups, { geoip });
  await jail.set(
    '__host_getSecret',
    new ivm.Callback((keyName) => {
      recordPerm('secret.get', keyName);
      const allowGlobal = script?.ownerId === null || user.role === 'owner' || user.isOwner;
      return db.getSecretForExecution(user, keyName, { allowGlobal });
    }),
  );
  await jail.set(
    '__host_filterProxies',
    new ivm.Callback((optsJson) => {
      const opts = JSON.parse(optsJson || '{}');
      let list = nodes || [];
      if (opts.includePrivate === false) {
        list = list.filter((n) => !n.isPrivate);
      }
      if (opts.type) {
        const t = String(opts.type).toLowerCase();
        list = list.filter((n) => n.type === t);
      }
      if (opts.labels) {
        list = list.filter((n) => matchesLabelSelector(n.labels, opts.labels));
      }
      if (opts.query) {
        list = filterByQuery(list, String(opts.query));
      }
      return JSON.stringify(list.map(attachNodeMeta));
    }),
  );
  await jail.set(
    '__host_getNodeScripts',
    new ivm.Callback((nodeId) => JSON.stringify(nodeScriptCodesByNodeId[String(nodeId || '')] || [])),
  );
  await jail.set(
    '__host_planProduce',
    new ivm.Callback((target, initJson, proxiesJson, optsJson) => {
      const initOpts = JSON.parse(initJson || '{}');
      const proxies = JSON.parse(proxiesJson || '[]');
      const opts = JSON.parse(optsJson || '{}');
      const producer =
        target === 'sing-box' ? createSingBoxProducer(initOpts) : createMihomoProducer(initOpts);
      recordPerm(`produce.${target}`, producer.version);

      const split = producer.produceSplit(proxies, {
        enableOverride: false,
        groups: groups || [],
        allowCycleWarning: Boolean(opts.allowCycleWarning),
      });

      // Map slim internal proxies back to full DB node records for overrides / anonymousOverrides lookup
      const dbNodeById = new Map();
      const dbNodeByName = new Map();
      for (const n of nodes || []) {
        if (n?.id) dbNodeById.set(n.id, n);
        if (n?.name) dbNodeByName.set(n.name, n);
      }
      const proxyByName = new Map();
      for (const p of proxies) {
        if (p?.name) proxyByName.set(p.name, p);
      }

      const items = [];
      const addEntries = (arr, bucket) => {
        for (const base of arr) {
          const transformedProxy = proxyByName.get(base.tag || base.name);
          const nid = transformedProxy?.nodeMeta?.id || transformedProxy?.id;
          const dbNode = (nid && dbNodeById.get(nid)) || dbNodeByName.get(base.tag || base.name);
          const mergedRawNode = dbNode
            ? {
                ...dbNode,
                name: transformedProxy?.name ?? dbNode.name,
                type: transformedProxy?.type ?? dbNode.type,
                config: transformedProxy?.config ?? dbNode.config,
                labels:
                  transformedProxy?.labels ?? transformedProxy?.nodeMeta?.label ?? dbNode.labels,
                overrides:
                  transformedProxy?.nodeMeta?.overrides !== undefined
                    ? transformedProxy.nodeMeta.overrides
                    : transformedProxy?.overrides !== undefined
                      ? transformedProxy.overrides
                      : dbNode.overrides,
                anonymousOverrides:
                  transformedProxy?.nodeMeta?.anonymousOverrides !== undefined
                    ? transformedProxy.nodeMeta.anonymousOverrides
                    : transformedProxy?.anonymousOverrides !== undefined
                      ? transformedProxy.anonymousOverrides
                      : dbNode.anonymousOverrides,
              }
            : transformedProxy;
          const steps =
            opts.enableOverride && mergedRawNode
              ? buildOverrideStepsForNode(
                  mergedRawNode,
                  target,
                  producer.version,
                  overridesById,
                  overridePipelinesById,
                  groups || [],
                )
              : [];
          items.push({ bucket, base, rawNode: mergedRawNode ? toInternalNode(mergedRawNode) : null, steps });
        }
      };

      if (target === 'sing-box') {
        addEntries(split.outbounds, 'outbound');
        if (opts.split || opts.includeEndpoints) {
          addEntries(split.endpoints, 'endpoint');
        }
      } else {
        addEntries(split.proxies, 'proxy');
        if (opts.split || opts.includeGroups) {
          addEntries(split['proxy-groups'], 'group');
        }
      }

      return JSON.stringify({
        version: producer.version,
        cycles: split.cycles || [],
        items,
      });
    }),
  );

  const wrapAsyncBridge = (handler) =>
    new ivm.Reference(async (...args) => {
      try {
        const value = await handler(...args);
        return JSON.stringify({ ok: true, value });
      } catch (err) {
        return JSON.stringify({ ok: false, error: err?.message || String(err) });
      }
    });

  const buildScopedCachePrefix = (scope, namespace) => {
    const cleanNs = String(namespace || 'default').replace(/[^A-Za-z0-9._:-]/g, '_');
    if (scope === 'global') return `${user.id}:global:`;
    if (scope === 'pipeline') {
      const pid = pipelineId || script?.id || 'anon';
      return `${user.id}:pipe:${pid}:${cleanNs}:`;
    }
    return `${user.id}:script:${script?.id || 'anon'}:${cleanNs}:`;
  };

  await jail.set(
    '__host_cacheGet',
    wrapAsyncBridge(async (scope, namespace, key) => {
      recordPerm('cache.read', scope === 'global' ? 'global' : String(scope || 'script'));
      const fullKey = `${buildScopedCachePrefix(scope, namespace)}${String(key)}`;
      const localVal = db.getCache(fullKey);
      if (localVal !== null) return localVal;

      if (scope === 'global') {
        const publicScript = db.raw
          .prepare(
            `SELECT cache_key FROM scripts
             WHERE cache_key_public = 1 AND cache_key = ? AND (owner_id IS NULL OR owner_id = ?) LIMIT 1`,
          )
          .get(String(key), user.id);
        if (publicScript) {
          const pubVal = db.getCache(publicScript.cache_key);
          if (pubVal !== null) return pubVal;
        }
      }
      return null;
    }),
  );

  await jail.set(
    '__host_cacheSet',
    wrapAsyncBridge(async (scope, namespace, key, valueText, ttlSec) => {
      recordPerm('cache.write', scope === 'global' ? 'global' : String(scope || 'script'));
      const fullKey = `${buildScopedCachePrefix(scope, namespace)}${String(key)}`;
      db.setCache(fullKey, String(valueText), Math.max(1, Number(ttlSec || 300)) * 1000);
      return true;
    }),
  );

  await jail.set(
    '__host_cacheDelete',
    wrapAsyncBridge(async (scope, namespace, key) => {
      recordPerm('cache.write', scope === 'global' ? 'global' : String(scope || 'script'));
      const fullKey = `${buildScopedCachePrefix(scope, namespace)}${String(key)}`;
      return db.clearCache(fullKey) > 0;
    }),
  );

  await jail.set(
    '__host_cacheClear',
    wrapAsyncBridge(async (scope, namespace) => {
      if (scope === 'global') {
        throw new Error('Global cache does not support clear(); use delete(key) instead.');
      }
      recordPerm('cache.write', String(scope || 'script'));
      const prefix = buildScopedCachePrefix(scope, namespace);
      return db.clearCacheByPrefix(prefix);
    }),
  );

  await jail.set(
    '__host_dnsResolve',
    wrapAsyncBridge(async (specJson, domain, recordType, queryOptsJson) => {
      const spec = JSON.parse(specJson);
      const queryOpts = JSON.parse(queryOptsJson || '{}');
      recordPerm('network.dns', `${spec.type}://${spec.host}:${spec.port}`);
      return resolveDnsQuery(spec, domain, recordType, queryOpts, {
        allowPrivateDns: Boolean(allowPrivateDns),
        ...(dnsFetchImpl ? { fetchImpl: dnsFetchImpl } : {}),
      });
    }),
  );

  await jail.set(
    '__host_fetchGithub',
    wrapAsyncBridge(async (specJson) => {
      const spec = JSON.parse(specJson);
      const cleanSegment = (val, label) => {
        const s = String(val || '').trim();
        if (!s || s.includes('..') || !/^[A-Za-z0-9._/-]+$/.test(s)) {
          throw new Error(`Invalid GitHub ${label}: ${s}`);
        }
        return s;
      };
      const ghUser = cleanSegment(spec.user, 'user');
      const ghRepo = cleanSegment(spec.repo, 'repo');
      const ghRef = cleanSegment(spec.ref, 'ref');
      const ghFile = cleanSegment(spec.file, 'file').replace(/^\/+/, '');
      const url = `https://raw.githubusercontent.com/${ghUser}/${ghRepo}/${ghRef}/${ghFile}`;

      recordPerm('network.github');
      const res = await fetcherFn(url, { timeoutMs: Math.min(spec.timeoutMs || 15000, timeoutMs) });
      if (audit) {
        audit.accessedUrls.push({
          scriptId: script?.id || '',
          scriptName: script?.name || '',
          url,
          via: 'githubFetcher',
          trusted: true,
          status: res.status,
        });
      }
      if (!res.ok) throw new Error(`GitHub fetch failed with HTTP ${res.status}: ${url}`);
      return res.text;
    }),
  );

  await jail.set(
    '__host_fetchHttp',
    wrapAsyncBridge(async (specJson) => {
      const spec = JSON.parse(specJson);
      if (spec.trusted !== true) {
        throw new Error(
          'Untrusted external HTTP request blocked: call .trust() explicitly in createHttpFetcher() chain to confirm trust.',
        );
      }
      recordPerm('network.http.trusted');
      const res = await fetcherFn(spec.url, {
        method: spec.method || 'GET',
        headers: spec.headers || {},
        body: spec.body,
        timeoutMs: Math.min(Number(spec.timeoutMs || 15000), timeoutMs),
      });
      if (audit) {
        audit.accessedUrls.push({
          scriptId: script?.id || '',
          scriptName: script?.name || '',
          url: res.url || spec.url,
          via: 'httpFetcher',
          trusted: true,
          status: res.status,
        });
      }
      if (!res.ok) throw new Error(`HTTP fetch failed with status ${res.status}: ${spec.url}`);
      return res.text;
    }),
  );
}

/**
 * Execute a `node_group` Pipeline (named or synthesized anonymous Pipeline) on a group's member nodes.
 * Follows `docs/examples/node-group/filter.js`.
 */
export async function executeNodeGroupPipeline({
  pipeline,
  group,
  memberNodes,
  user,
  db,
  audit = null,
  options = {},
}) {
  if (!pipeline) return memberNodes;
  const scriptSteps = db.resolvePipelineScripts(pipeline);
  if (scriptSteps.length === 0) return memberNodes;

  const memoryLimitMb = options.memoryLimitMb || 64;
  const timeoutMs = options.timeoutMs || 15000;
  const fetcherFn = options.fetchImpl || safeFetchText;

  let currentNodes = memberNodes.map(attachNodeMeta);

  for (const script of scriptSteps) {
    if (script.enabled === false) continue;
    const code = await resolveScriptSource(script, db, options);
    const inputJson = JSON.stringify({
      userId: user.id,
      group: { id: group.id, name: group.name, labels: group.labels || {} },
      nodes: currentNodes,
    });
    const rawOut = await runInIsolate({
      memoryLimitMb,
      timeoutMs,
      label: `NodeGroup script "${script.name}"`,
      setup: (context) =>
        attachCommonHostBridges(context.global, {
          user,
          db,
          script,
          pipelineId: pipeline?.id || options.pipelineId || '',
          nodes: currentNodes,
          groups: [group],
          overridesById: {},
          overridePipelinesById: {},
          audit,
          timeoutMs,
          fetcherFn,
          geoip: options.geoip || null,
          allowPrivateDns: isOwnerUser(user) || Boolean(options.allowUserPrivateDns),
          dnsFetchImpl: options.dnsFetchImpl || null,
        }),
      run: (context, ms) =>
        context.evalClosure('return globalThis.__runNodeGroupScript($0, $1);', [code, inputJson], {
          arguments: { copy: true },
          result: { promise: true, copy: true },
          timeout: ms,
        }),
    });
    const parsed = JSON.parse(rawOut);
    currentNodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
  }

  return currentNodes;
}

/**
 * Normalize internal node objects returned from a subscription source's built-in parser
 * or custom `subscribe` script into DB-compatible canonical node records with deterministic IDs.
 */
function normalizeSubscriptionOutputNodes(rawList, source) {
  const nodes = [];
  const warnings = [];
  const sourceLabels = normalizeLabels(source?.labels || {});

  (rawList || []).forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const candidate = parseInternalNode(item);
    if (!candidate) return;

    // Coerce script-assigned label values to strings so K8s label validator handles accidental primitives gracefully
    const rawItemLabels = {};
    for (const [k, v] of Object.entries(candidate.labels || {})) {
      if (v === undefined || v === null) continue;
      rawItemLabels[String(k)] = String(v);
    }
    candidate.labels = { ...sourceLabels, ...rawItemLabels };

    const res = validateAndNormalizeNode(candidate);
    if (!res.valid) {
      warnings.push(`${candidate.name || `Node#${idx + 1}`}: ${res.errors.join('; ')}`);
      return;
    }

    // Always namespace subscription node IDs so an untrusted subscribe script can never spoof a manual DB node UUID.
    const prefix = `subnode:${source?.id || 'draft'}:`;
    const rawId = item.nodeMeta?.id || item.id;
    const rawIdStr = rawId ? String(rawId) : '';
    const stableId = rawIdStr
      ? rawIdStr.startsWith(prefix)
        ? rawIdStr
        : `${prefix}${rawIdStr}`
      : `${prefix}${idx}`;
    nodes.push({
      ...res.node,
      id: stableId,
      ownerId: source?.ownerId ?? null,
      isPrivate: Boolean(source?.isPrivate ?? source?.ownerId !== null),
      subscriptionId: source?.id || 'draft',
      subscriptionName: source?.name || '',
    });
  });

  return { nodes, warnings };
}

function resolveRequestUaCacheKey(request) {
  const headers = request?.headers || {};
  let rawUa = '';
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'user-agent') {
      rawUa = String(v || '');
      break;
    }
  }
  if (!rawUa) return 'default';
  const sb = parseSingBoxUa(rawUa);
  if (sb.matched && sb.version?.full) return `sb:${sb.version.full}`;
  const mh = parseMihomoUa(rawUa);
  if (mh.matched && (mh.coreVersion?.full || mh.version?.full)) {
    return `mh:${mh.coreVersion?.full || mh.version?.full}`;
  }
  return crypto.createHash('sha256').update(rawUa).digest('hex').slice(0, 10);
}

function parseAndNormalizeSubscriptionText(text, source) {
  const parsed = parseImportText(text, { format: source?.format || 'auto' });
  const withMeta = (parsed.nodes || []).map((n) => toInternalNode(n));
  const norm = normalizeSubscriptionOutputNodes(withMeta, source);
  return {
    nodes: norm.nodes,
    warnings: [...(parsed.warnings || []), ...norm.warnings],
  };
}

/**
 * Resolve internal canonical nodes from a single upstream Subscription Source (`subscription_sources`).
 * - Triggered on-demand (request time or live preview) and cached per-source when `cacheEnabled` is true.
 * - Passes the original HTTP fetch `response` metadata (or `null` when content was manually input)
 *   plus full execution context (`lib`, `platform`, `format`, `response`, `subscription`, `request`, `ua`, `user`, `secret`, `logger`).
 * - Falls back to built-in `@subscript/core` parsing when no subscribe script is configured.
 */
export async function executeSubscriptionSource({
  source,
  user,
  db,
  request = { query: {}, headers: {} },
  audit = null,
  options = {},
}) {
  const rawContent = String(source?.rawContent || '');
  if (!rawContent.trim()) {
    return { nodes: [], warnings: [], fromCache: false };
  }

  const pipe = db.synthesizeExecutablePipeline(source.scriptBinding, {
    kind: 'subscribe',
    user,
    ownerId: source.ownerId ?? null,
    namePrefix: `sub:${source.name || source.id || 'draft'}`,
  });
  const scriptSteps = pipe ? db.resolvePipelineScripts(pipe).filter((s) => s.enabled !== false) : [];

  // Resolve script code first so script fingerprint accurately reflects remote/named/anonymous script edits
  const resolvedScripts = [];
  for (const st of scriptSteps) {
    const code = await resolveScriptSource(st, db, options);
    resolvedScripts.push({ ...st, code });
  }

  const scriptFingerprint =
    resolvedScripts.length === 0
      ? 'builtin'
      : crypto
          .createHash('sha256')
          .update(resolvedScripts.map((s) => `${s.id}:${s.code}`).join('\n---\n'))
          .digest('hex')
          .slice(0, 12);

  const contentHash =
    source.contentHash ||
    crypto.createHash('sha256').update(rawContent, 'utf8').digest('hex').slice(0, 16);
  const formatKey = source.format || 'auto';
  const uaKey = resolveRequestUaCacheKey(request);
  // Scope script-processed cache entries by user ID (and request query when present) to prevent cross-user leakage
  const userScopeKey = resolvedScripts.length > 0 ? `u:${user?.id || 'anon'}` : 'shared';
  const queryEntries = Object.entries(request?.query || {}).sort(([a], [b]) => a.localeCompare(b));
  const queryKey =
    resolvedScripts.length > 0 && queryEntries.length > 0
      ? crypto.createHash('sha256').update(JSON.stringify(queryEntries)).digest('hex').slice(0, 8)
      : 'q0';
  const canUseCache =
    Boolean(source.id) &&
    source.cacheEnabled !== false &&
    !options.bypassCache &&
    !options.skipCache &&
    Boolean(db?.getEncryptedCache);
  const cacheKey = `sub_src:${source.id}:${userScopeKey}:${contentHash}:${formatKey}:${scriptFingerprint}:${uaKey}:${queryKey}`;

  if (canUseCache) {
    const cached = db.getEncryptedCache(cacheKey);
    if (cached && Array.isArray(cached.nodes)) {
      return {
        nodes: cached.nodes,
        warnings: Array.isArray(cached.warnings) ? cached.warnings : [],
        fromCache: true,
      };
    }
  }

  let normalized;
  if (resolvedScripts.length === 0) {
    // Built-in no-script parsing for beginner-friendly zero-code usage
    normalized = parseAndNormalizeSubscriptionText(rawContent, source);
  } else {
    const memoryLimitMb = options.memoryLimitMb || 64;
    const timeoutMs = options.timeoutMs || 20000;
    const fetcherFn = options.fetchImpl || safeFetchText;

    let currentPayload = rawContent;
    let outputNodes = [];

    for (const script of resolvedScripts) {
      if (audit) {
        audit.executedScripts.push({
          id: script.id,
          name: script.name,
          scriptType: 'subscribe',
          sourceType: script.sourceType || 'inline',
          isPrivate: Boolean(script.ownerId),
        });
      }

      const inputJson = JSON.stringify({
        userId: user.id,
        content: rawContent,
        inputPayload: currentPayload,
        platform: source.format || '',
        response: source.fetchResponse ?? null,
        subscription: {
          id: source.id || '',
          name: source.name || '',
          mode: source.mode || 'manual_input',
          format: source.format || '',
          labels: source.labels || {},
          lastFetchedAt: source.lastFetchedAt ?? null,
          contentUpdatedAt: source.contentUpdatedAt ?? null,
        },
        request: serializeFastifyRequest(request),
      });

      const rawOut = await runInIsolate({
        memoryLimitMb,
        timeoutMs,
        label: `Subscribe script "${script.name}"`,
        setup: (context) =>
          attachCommonHostBridges(context.global, {
            user,
            db,
            script,
            pipelineId: pipe?.id || options.pipelineId || '',
            nodes: [],
            groups: [],
            overridesById: {},
            overridePipelinesById: {},
            audit,
            timeoutMs,
            fetcherFn,
            geoip: options.geoip || null,
            allowPrivateDns: isOwnerUser(user) || Boolean(options.allowUserPrivateDns),
            dnsFetchImpl: options.dnsFetchImpl || null,
          }),
        run: (context, ms) =>
          context.evalClosure('return globalThis.__runSubscribeScript($0, $1);', [script.code, inputJson], {
            arguments: { copy: true },
            result: { promise: true, copy: true },
            timeout: ms,
          }),
      });

      const parsedOut = JSON.parse(rawOut);
      if (parsedOut.kind === 'string') {
        currentPayload = parsedOut.text;
      } else if (parsedOut.kind === 'nodes') {
        outputNodes = parsedOut.nodes || [];
        currentPayload = outputNodes;
      } else if (parsedOut.kind === 'undefined') {
        // Keep currentPayload unchanged
      }
    }

    if (typeof currentPayload === 'string') {
      normalized = parseAndNormalizeSubscriptionText(currentPayload, source);
    } else {
      normalized = normalizeSubscriptionOutputNodes(outputNodes, source);
    }
  }

  if (canUseCache) {
    const ttlMs = Math.max(10, Number(source.cacheTtl || 300)) * 1000;
    db.setEncryptedCache(cacheKey, normalized, ttlMs);
  }

  return { ...normalized, fromCache: false };
}

/**
 * Preview an inline single-node (`node`) script inside `isolated-vm` for the Anonymous Script Workspace.
 */
export async function previewNodeScript({
  code,
  node,
  targetPlatform = 'sing-box',
  version = '',
  user,
  db,
  options = {},
}) {
  const memoryLimitMb = options.memoryLimitMb || 64;
  const timeoutMs = options.timeoutMs || 10000;
  const fetcherFn = options.fetchImpl || safeFetchText;
  const audit = { enabled: true, permissions: [], accessedUrls: [], logs: [], executedScripts: [] };
  const inputJson = JSON.stringify({
    userId: user.id,
    node: toInternalNode(node),
    targetPlatform,
    version,
  });

  const rawOut = await runInIsolate({
    memoryLimitMb,
    timeoutMs,
    label: 'Node script preview',
    setup: (context) =>
      attachCommonHostBridges(context.global, {
        user,
        db,
        script: { id: 'preview:node', name: 'preview:node', ownerId: isOwnerUser(user) ? null : user.id },
        pipelineId: options.pipelineId || '',
        nodes: [],
        groups: [],
        overridesById: {},
        overridePipelinesById: {},
        audit,
        timeoutMs,
        fetcherFn,
        geoip: options.geoip || null,
        allowPrivateDns: isOwnerUser(user) || Boolean(options.allowUserPrivateDns),
        dnsFetchImpl: options.dnsFetchImpl || null,
      }),
    run: (context, ms) =>
      context.evalClosure(
        'return globalThis.__runSingleNodeScriptPreview($0, $1);',
        [String(code || ''), inputJson],
        {
          arguments: { copy: true },
          result: { promise: true, copy: true },
          timeout: ms,
        },
      ),
  });
  const parsed = JSON.parse(rawOut);
  return { ...parsed, logs: audit.logs };
}

/**
 * Preview an inline JS platform override inside `isolated-vm` on a converted node.
 */
export async function previewOverrideScript({
  code,
  node,
  targetPlatform = 'sing-box',
  version = '',
  groups = [],
  user,
  db,
  options = {},
}) {
  const producer =
    targetPlatform === 'mihomo'
      ? createMihomoProducer({ version: version || undefined })
      : createSingBoxProducer({ version: version || undefined });
  const split = producer.produceSplit([node], {
    enableOverride: false,
    groups,
    allowCycleWarning: true,
  });
  const baseNode =
    targetPlatform === 'mihomo'
      ? split.proxies[0] || split['proxy-groups'][0] || null
      : split.outbounds[0] || split.endpoints[0] || null;
  if (!baseNode) {
    throw new Error(`Node type "${node?.type}" cannot be converted to "${targetPlatform}"`);
  }

  const memoryLimitMb = options.memoryLimitMb || 64;
  const timeoutMs = options.timeoutMs || 10000;
  const fetcherFn = options.fetchImpl || safeFetchText;
  const audit = { enabled: true, permissions: [], accessedUrls: [], logs: [], executedScripts: [] };
  const inputJson = JSON.stringify({
    userId: user.id,
    baseNode,
    rawNode: toInternalNode(node),
    targetPlatform,
    version: producer.version,
  });

  const rawOut = await runInIsolate({
    memoryLimitMb,
    timeoutMs,
    label: 'Override script preview',
    setup: (context) =>
      attachCommonHostBridges(context.global, {
        user,
        db,
        script: { id: 'preview:override', name: 'preview:override', ownerId: isOwnerUser(user) ? null : user.id },
        pipelineId: options.pipelineId || '',
        nodes: [],
        groups,
        overridesById: {},
        overridePipelinesById: {},
        audit,
        timeoutMs,
        fetcherFn,
        geoip: options.geoip || null,
        allowPrivateDns: isOwnerUser(user) || Boolean(options.allowUserPrivateDns),
        dnsFetchImpl: options.dnsFetchImpl || null,
      }),
    run: (context, ms) =>
      context.evalClosure(
        'return globalThis.__runOverrideScriptPreview($0, $1);',
        [String(code || ''), inputJson],
        {
          arguments: { copy: true },
          result: { promise: true, copy: true },
          timeout: ms,
        },
      ),
  });
  const parsed = JSON.parse(rawOut);
  return { ...parsed, version: producer.version, logs: audit.logs };
}

async function runSingleScriptInSandbox({
  script,
  user,
  db,
  nodes,
  groups,
  overridesById,
  overridePipelinesById,
  nodeScriptCodesByNodeId,
  configValues,
  request,
  prev,
  audit,
  options,
}) {
  const wrappedCode = transformUserScript(script.code);
  const memoryLimitMb = options.memoryLimitMb || 64;
  const timeoutMs = options.timeoutMs || 30000;
  const fetcherFn = options.fetchImpl || safeFetchText;
  const inputPayload = JSON.stringify({
    userId: user.id,
    config: configValues,
    request: serializeFastifyRequest(request),
    prev,
  });

  const rawOut = await runInIsolate({
    memoryLimitMb,
    timeoutMs,
    label: `Script "${script.name}"`,
    setup: (context) =>
      attachCommonHostBridges(context.global, {
        user,
        db,
        script,
        pipelineId: options.pipelineId || '',
        nodes,
        groups,
        overridesById,
        overridePipelinesById,
        nodeScriptCodesByNodeId,
        audit,
        timeoutMs,
        fetcherFn,
        geoip: options.geoip || null,
        allowPrivateDns: isOwnerUser(user) || Boolean(options.allowUserPrivateDns),
        dnsFetchImpl: options.dnsFetchImpl || null,
      }),
    run: (context, ms) =>
      context.evalClosure(
        'return globalThis.__runSubScriptModule($0, $1, $2);',
        [wrappedCode, 'produce', inputPayload],
        {
          arguments: { copy: true },
          result: { promise: true, copy: true },
          timeout: ms,
        },
      ),
  });
  return JSON.parse(rawOut);
}

export async function executeScriptPipeline({
  scripts,
  user,
  db,
  request = { query: {}, headers: {} },
  savedConfigValues = {},
  options = {},
}) {
  const startTime = Date.now();
  const audit = options.securityAudit
    ? {
        enabled: true,
        permissions: [],
        accessedUrls: [],
        logs: [],
        executedScripts: [],
        durationMs: 0,
      }
    : null;

  const manualNodes = db.listAccessibleNodes(user);
  const rawGroups = db.listAccessibleGroups(user);
  const accessibleSources = db.listAccessibleSubscriptionSources(user, { includeSecrets: true });
  const rawOverridesById = db.listAccessibleOverridesMap(user);
  const overridePipelinesById = db.listAccessibleOverridePipelinesMap(user);

  // 0. Resolve accessible upstream Subscription Sources on-demand (with per-source cache control & error isolation)
  const subNodesBySourceId = new Map();
  const allSubNodes = [];
  for (const src of accessibleSources) {
    if (!src.hasContent) continue;
    try {
      const { nodes: resolvedSubNodes } = await executeSubscriptionSource({
        source: src,
        user,
        db,
        request,
        audit,
        options,
      });
      subNodesBySourceId.set(src.id, resolvedSubNodes);
      allSubNodes.push(...resolvedSubNodes);
    } catch (err) {
      subNodesBySourceId.set(src.id, []);
      if (audit) {
        audit.logs.push({
          timestamp: Date.now(),
          scriptId: src.id,
          scriptName: src.name,
          level: 'warn',
          message: `Subscription source "${src.name}" failed: ${err?.message || err}`,
        });
      }
    }
  }

  const nodes = [...manualNodes, ...allSubNodes];

  // 1. Pre-resolve per-Node cross-platform script Pipelines (`node` scripts run inside produce()
  //    with `{ lib, targetPlatform, version, labels }` BEFORE platform conversion & overrides)
  const nodeScriptCodesByNodeId = {};
  for (const n of nodes) {
    const nodePipe = db.synthesizeExecutablePipeline(n.scriptBinding, {
      kind: 'node',
      user,
      ownerId: n.ownerId,
      namePrefix: `node:${n.name}`,
    });
    if (nodePipe) {
      const steps = db.resolvePipelineScripts(nodePipe);
      const resolvedCodes = [];
      for (const st of steps) {
        if (st.enabled === false) continue;
        resolvedCodes.push(await resolveScriptSource(st, db, options));
      }
      if (resolvedCodes.length > 0) {
        nodeScriptCodesByNodeId[n.id] = resolvedCodes;
      }
    }
  }

  // 2. Expand NodeGroup subscription references & label selectors across manual + subscription nodes,
  //    then run per-NodeGroup filter Pipelines (docs/examples/node-group/filter.js convention)
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const groups = [];
  for (const g of rawGroups) {
    const seenMemberIds = new Set();
    const expandedMemberIds = [];
    for (const id of g.nodeIds || []) {
      if (nodeById.has(id) && !seenMemberIds.has(id)) {
        seenMemberIds.add(id);
        expandedMemberIds.push(id);
      }
    }
    for (const sid of g.subscriptionIds || []) {
      const subMembers = subNodesBySourceId.get(sid) || [];
      for (const sn of subMembers) {
        if (!seenMemberIds.has(sn.id)) {
          seenMemberIds.add(sn.id);
          expandedMemberIds.push(sn.id);
        }
      }
    }
    if (g.labelSelector) {
      for (const sn of allSubNodes) {
        if (!seenMemberIds.has(sn.id) && matchesLabelSelector(sn.labels, g.labelSelector)) {
          seenMemberIds.add(sn.id);
          expandedMemberIds.push(sn.id);
        }
      }
    }

    const expandedGroup = { ...g, nodeIds: expandedMemberIds };
    const groupPipe = db.synthesizeExecutablePipeline(expandedGroup.scriptBinding, {
      kind: 'node_group',
      user,
      ownerId: expandedGroup.ownerId,
      namePrefix: `group:${expandedGroup.name}`,
    });
    if (groupPipe) {
      const memberNodes = expandedMemberIds.map((id) => nodeById.get(id)).filter(Boolean);
      const filteredMembers = await executeNodeGroupPipeline({
        pipeline: groupPipe,
        group: expandedGroup,
        memberNodes,
        user,
        db,
        audit,
        options,
      });
      groups.push({
        ...expandedGroup,
        nodeIds: filteredMembers.map((m) => m.nodeMeta?.id || m.id).filter(Boolean),
      });
    } else {
      groups.push(expandedGroup);
    }
  }

  // 3. Resolve remote overrides referenced directly on nodes, node groups, or via override pipelines
  const referencedOverrideIds = new Set();
  const collectRefIds = (ref) => {
    if (!ref) return;
    if (typeof ref === 'string') {
      if (rawOverridesById[ref]) referencedOverrideIds.add(ref);
      else if (overridePipelinesById[ref]) {
        for (const st of overridePipelinesById[ref].steps || []) {
          if (st.enabled !== false && st.scriptId) referencedOverrideIds.add(st.scriptId);
        }
      }
    } else if (Array.isArray(ref)) {
      ref.forEach(collectRefIds);
    } else if (typeof ref === 'object') {
      (ref.overrideIds || []).forEach(collectRefIds);
      (ref.pipelineIds || []).forEach(collectRefIds);
    }
  };
  for (const n of nodes) Object.values(n.overrides || {}).forEach(collectRefIds);
  for (const g of groups) Object.values(g.overrides || {}).forEach(collectRefIds);

  const overridesById = { ...rawOverridesById };
  for (const oid of referencedOverrideIds) {
    const ov = overridesById[oid];
    if (ov && ov.sourceType === 'remote') {
      overridesById[oid] = await resolveOverrideSpec(ov, db, options);
    }
  }
  for (const n of nodes) {
    for (const [tKey, rawSpec] of Object.entries(n.anonymousOverrides || {})) {
      if (Array.isArray(rawSpec)) {
        n.anonymousOverrides[tKey] = await Promise.all(
          rawSpec.map((s) => (s?.sourceType === 'remote' ? resolveOverrideSpec(s, db, options) : s)),
        );
      } else if (rawSpec && rawSpec.sourceType === 'remote') {
        n.anonymousOverrides[tKey] = await resolveOverrideSpec(rawSpec, db, options);
      }
    }
  }

  // 4. Execute chained Request Scripts:
  //    - Accumulate ALL `response.write(...)` chunks across scripts
  //    - `return null` terminates chain immediately
  //    - `return undefined` / `{}` continues
  //    - Plain object return merges into `prev` via deepMerge
  //    - Any non-object return throws an HTTP error
  let prev = {};
  const responseChunks = [];
  let finalResponse = {
    statusCode: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
    body: '',
    written: false,
  };

  for (const script of scripts) {
    if (script.enabled === false) continue;
    const resolvedCode = await resolveScriptSource(script, db, options);
    const runnableScript = { ...script, code: resolvedCode };
    const schema = await inspectScriptConfigure(resolvedCode, options);
    const scriptSaved =
      savedConfigValues?.[script.id] && typeof savedConfigValues[script.id] === 'object'
        ? savedConfigValues[script.id]
        : savedConfigValues;
    const effectiveConfig = resolveEffectiveConfig(schema, scriptSaved, request);

    if (audit) {
      audit.executedScripts.push({
        id: script.id,
        name: script.name,
        sourceType: script.sourceType || 'inline',
        isPrivate: Boolean(script.ownerId),
      });
    }

    const result = await runSingleScriptInSandbox({
      script: runnableScript,
      user,
      db,
      nodes,
      groups,
      overridesById,
      overridePipelinesById,
      nodeScriptCodesByNodeId,
      configValues: effectiveConfig,
      request,
      prev,
      audit,
      options,
    });

    if (result.response) {
      if (result.response.statusSet) {
        finalResponse.statusCode = result.response.statusCode || 200;
      }
      if (Array.isArray(result.response.removedHeaders)) {
        for (const h of result.response.removedHeaders) {
          delete finalResponse.headers[String(h).toLowerCase()];
        }
      }
      if (result.response.headers && Object.keys(result.response.headers).length > 0) {
        finalResponse.headers = { ...finalResponse.headers, ...result.response.headers };
      }
      if (result.response.written && Array.isArray(result.response.chunks)) {
        if (result.response.replacedBody) {
          responseChunks.length = 0;
        }
        responseChunks.push(...result.response.chunks);
        finalResponse.written = true;
      }
    }

    if (result.returnKind === 'invalid') {
      throw new Error(
        `Script "${script.name}" returned invalid type "${result.returnType}": request scripts may only return a plain object, undefined, or null to terminate.`,
      );
    }

    if (result.returnKind === 'object' && result.returned) {
      prev = deepMerge(prev, result.returned);
    }

    // Explicit `return null` terminates downstream pipeline execution immediately
    if (result.returnKind === 'null') {
      break;
    }

    if (finalResponse.statusCode >= 400) {
      break;
    }
  }

  if (finalResponse.written) {
    finalResponse.body = responseChunks.join('');
  } else {
    finalResponse.headers['content-type'] = 'application/json; charset=utf-8';
    finalResponse.body = JSON.stringify(prev, null, 2);
  }

  if (audit) {
    audit.durationMs = Date.now() - startTime;
  }

  return { response: finalResponse, prev, audit };
}
