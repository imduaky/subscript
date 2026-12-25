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

import crypto from 'node:crypto';
import ivm from 'isolated-vm';
import yaml from 'js-yaml';
import {
  attachNodeMeta,
  toInternalNode,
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
  detectCycles,
  deepMerge,
} from '@subscript/core';
import { transformUserScript } from './esm-transform.js';
import { safeFetchText } from './ssrf.js';
import { resolveScriptSource, resolveOverrideSpec } from './remoteScript.js';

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
        labels: immutableRaw?.nodeMeta?.label || {},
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

  function createCache(optsOrTtl = {}) {
    const defaultTtlSec =
      typeof optsOrTtl === 'number' ? optsOrTtl : Number(optsOrTtl?.ttl || 300);
    const tasks = [];
    const chain = {
      get(key, loader, getOpts = {}) {
        const ttlSec =
          typeof getOpts === 'number' ? getOpts : Number(getOpts?.ttl || defaultTtlSec);
        tasks.push({ key: String(key), loader, ttlSec });
        return chain;
      },
      async resolve() {
        const result = {};
        for (const task of tasks) {
          const cached = await __call('cacheGet', task.key);
          if (cached !== null && cached !== undefined) {
            result[task.key] = cached;
            continue;
          }
          if (typeof task.loader === 'function') {
            const loaded = await task.loader();
            if (loaded !== null && loaded !== undefined) {
              const textVal = typeof loaded === 'string' ? loaded : JSON.stringify(loaded);
              await __call('cacheSet', task.key, textVal, task.ttlSec);
              result[task.key] = textVal;
            } else {
              result[task.key] = null;
            }
          } else {
            result[task.key] = null;
          }
        }
        return result;
      },
      then(onFulfilled, onRejected) {
        return chain.resolve().then(onFulfilled, onRejected);
      },
      catch(onRejected) {
        return chain.resolve().catch(onRejected);
      },
    };
    return chain;
  }

  function buildRuntimeContext(input, requestUa) {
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
          labelsOrItem?.nodeMeta?.label ||
          labelsOrItem?.nodeMeta?.labels ||
          labelsOrItem?.labels ||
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

    const yamlApi = {
      safeDump(data, opts = {}) {
        return __callSync('yamlDump', JSON.stringify(data), JSON.stringify(opts || {}));
      },
      dump(data, opts = {}) {
        return __callSync('yamlDump', JSON.stringify(data), JSON.stringify(opts || {}));
      },
      load(str) {
        return JSON.parse(__callSync('yamlLoad', String(str || '')));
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
      const resolvedVersion =
        initOpts.version ||
        (target === 'sing-box'
          ? (platformUa.matched && platformUa.version?.full) || '1.14.1'
          : (platformUa.isMihomoCore && platformUa.coreVersion?.full) || '1.19.12');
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
              labels: current?.nodeMeta?.label || current?.labels || {},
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
        semver: resolvedSemver,
        target,
        ua: platformUa,
        parseUa(uaStr) {
          const targetRaw = uaStr !== undefined ? String(uaStr) : String(initOpts.ua || '');
          return target === 'sing-box' ? uaApi.parseSingBox(targetRaw) : uaApi.parseMihomo(targetRaw);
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
      uuid: uuidFn,
      label: labelApi,
      search: searchApi,
      base64: base64Api,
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
      chunks: [],
      written: false,
    };

    const response = {
      writeCode(code) {
        responseState.statusCode = Number(code || 200);
        responseState.statusSet = true;
      },
      setHeader(name, value) {
        responseState.headers[String(name)] = String(value);
      },
      write(data, opts = {}) {
        responseState.written = true;
        if (opts && typeof opts === 'object') {
          if (opts.statusCode) {
            responseState.statusCode = Number(opts.statusCode);
            responseState.statusSet = true;
          }
          if (opts.contentType) responseState.headers['content-type'] = String(opts.contentType);
          if (opts.headers && typeof opts.headers === 'object') {
            Object.assign(responseState.headers, opts.headers);
          }
        }
        const chunk = typeof data === 'string' ? data : JSON.stringify(data);
        responseState.chunks.push(chunk);
      },
    };

    const reqHeadersLower = {};
    for (const [k, v] of Object.entries(input.request?.headers || {})) {
      reqHeadersLower[k.toLowerCase()] = v;
    }
    const requestUa = String(reqHeadersLower['user-agent'] || '');
    const { lib, uaApi, user, secret, logger } = buildRuntimeContext(input, requestUa);
    const parsedUa = uaApi.parse(requestUa);

    const enrichedRequest = {
      ...(input.request || { query: {}, headers: {} }),
      userAgent: requestUa,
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

export async function inspectScriptConfigure(code, options = {}) {
  const wrappedCode = transformUserScript(code);
  const isolate = new ivm.Isolate({ memoryLimit: options.memoryLimitMb || 32 });
  try {
    const context = await isolate.createContext();
    await attachPureLibHostBridges(context.global, []);
    await context.eval(SANDBOX_BOOTSTRAP_CODE);
    const rawJson = await context.evalClosure(
      'return globalThis.__runSubScriptModule($0, $1, $2);',
      [wrappedCode, 'configure', '{}'],
      {
        arguments: { copy: true },
        result: { promise: true, copy: true },
        timeout: Math.min(options.timeoutMs || 5000, 10000),
      },
    );
    return normalizeConfigureSchema(JSON.parse(rawJson));
  } finally {
    isolate.dispose();
  }
}

async function attachPureLibHostBridges(jail, groups = []) {
  await jail.set('__host_parseUa', new ivm.Callback((rawUa) => JSON.stringify(parseUserAgent(rawUa))));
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
    '__host_yamlDump',
    new ivm.Callback((dataJson, optsJson) => yaml.dump(JSON.parse(dataJson), JSON.parse(optsJson || '{}'))),
  );
  await jail.set('__host_yamlLoad', new ivm.Callback((str) => JSON.stringify(yaml.load(str))));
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

async function attachCommonHostBridges(jail, { user, db, script, nodes, groups, overridesById, overridePipelinesById, nodeScriptCodesByNodeId = {}, audit, timeoutMs, fetcherFn }) {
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
  await attachPureLibHostBridges(jail, groups);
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
                labels: transformedProxy?.nodeMeta?.label ?? dbNode.labels,
                overrides:
                  transformedProxy?.overrides !== undefined ? transformedProxy.overrides : dbNode.overrides,
                anonymousOverrides:
                  transformedProxy?.anonymousOverrides !== undefined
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

  await jail.set(
    '__host_cacheGet',
    wrapAsyncBridge(async (key) => {
      recordPerm('cache.read');
      const namespaced = `${user.id}:${script?.id || 'anon'}:${key}`;
      const localVal = db.getCache(namespaced);
      if (localVal !== null) return localVal;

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
      return null;
    }),
  );

  await jail.set(
    '__host_cacheSet',
    wrapAsyncBridge(async (key, valueText, ttlSec) => {
      recordPerm('cache.write');
      const namespaced = `${user.id}:${script?.id || 'anon'}:${key}`;
      db.setCache(namespaced, String(valueText), Math.max(10, Number(ttlSec || 300)) * 1000);
      return true;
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
    const isolate = new ivm.Isolate({ memoryLimit: memoryLimitMb });
    try {
      const context = await isolate.createContext();
      await attachCommonHostBridges(context.global, {
        user,
        db,
        script,
        nodes: currentNodes,
        groups: [group],
        overridesById: {},
        overridePipelinesById: {},
        audit,
        timeoutMs,
        fetcherFn,
      });
      await context.eval(SANDBOX_BOOTSTRAP_CODE);

      const inputJson = JSON.stringify({
        userId: user.id,
        group: { id: group.id, name: group.name, labels: group.labels || {} },
        nodes: currentNodes,
      });

      const rawOut = await context.evalClosure(
        'return globalThis.__runNodeGroupScript($0, $1);',
        [code, inputJson],
        {
          arguments: { copy: true },
          result: { promise: true, copy: true },
          timeout: timeoutMs,
        },
      );
      const parsed = JSON.parse(rawOut);
      currentNodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
    } finally {
      try {
        if (!isolate.isDisposed) isolate.dispose();
      } catch {
        // ignore
      }
    }
  }

  return currentNodes;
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

  const isolate = new ivm.Isolate({ memoryLimit: memoryLimitMb });
  try {
    const context = await isolate.createContext();
    await attachCommonHostBridges(context.global, {
      user,
      db,
      script,
      nodes,
      groups,
      overridesById,
      overridePipelinesById,
      nodeScriptCodesByNodeId,
      audit,
      timeoutMs,
      fetcherFn,
    });
    await context.eval(SANDBOX_BOOTSTRAP_CODE);

    const inputPayload = JSON.stringify({
      userId: user.id,
      config: configValues,
      request: {
        query: request?.query || {},
        headers: request?.headers || {},
      },
      prev,
    });

    let wallTimer;
    const timeoutPromise = new Promise((_, reject) => {
      wallTimer = setTimeout(() => {
        try {
          isolate.dispose();
        } catch {
          // ignore
        }
        reject(new Error(`Script "${script.name}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    try {
      const rawOut = await Promise.race([
        context.evalClosure(
          'return globalThis.__runSubScriptModule($0, $1, $2);',
          [wrappedCode, 'produce', inputPayload],
          {
            arguments: { copy: true },
            result: { promise: true, copy: true },
            timeout: timeoutMs,
          },
        ),
        timeoutPromise,
      ]);
      return JSON.parse(rawOut);
    } finally {
      clearTimeout(wallTimer);
    }
  } finally {
    try {
      if (!isolate.isDisposed) isolate.dispose();
    } catch {
      // ignore
    }
  }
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

  const nodes = db.listAccessibleNodes(user);
  const rawGroups = db.listAccessibleGroups(user);
  const rawOverridesById = db.listAccessibleOverridesMap(user);
  const overridePipelinesById = db.listAccessibleOverridePipelinesMap(user);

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

  // 2. Run per-NodeGroup filter Pipelines (docs/examples/node-group/filter.js convention)
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const groups = [];
  for (const g of rawGroups) {
    const groupPipe = db.synthesizeExecutablePipeline(g.scriptBinding, {
      kind: 'node_group',
      user,
      ownerId: g.ownerId,
      namePrefix: `group:${g.name}`,
    });
    if (groupPipe) {
      const memberNodes = (g.nodeIds || []).map((id) => nodeById.get(id)).filter(Boolean);
      const filteredMembers = await executeNodeGroupPipeline({
        pipeline: groupPipe,
        group: g,
        memberNodes,
        user,
        db,
        audit,
        options,
      });
      groups.push({
        ...g,
        nodeIds: filteredMembers.map((m) => m.nodeMeta?.id || m.id).filter(Boolean),
      });
    } else {
      groups.push(g);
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
      if (result.response.headers && Object.keys(result.response.headers).length > 0) {
        finalResponse.headers = { ...finalResponse.headers, ...result.response.headers };
      }
      if (result.response.written && Array.isArray(result.response.chunks)) {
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
