---
name: subscript-enduser-api
description: End-user scripting API specification for SubScript (Fastify-aligned request/response, chained response.write, return null termination, partitioned Script Library & 5-kind Pipelines, platform-specific UA parsers inside lib.create*(), cross-platform NodeScript + platform-specific overrides, InternalNode labels/nodeMeta layout, DNS resolver, IP/CIDR/GeoIP, Region, YAML v4, JSONC, Crypto, URL, Global & Scoped Cache, unified label query engine, HTTP trust, and security audit).
---

# SubScript End-User Scripting API Specification

## 1. Nix-Inspired Module Model & Universal `lib`

- **Pure Universal `lib`** (passed to EVERY script type — `configure`, `produce`, `node_group`, `node`, `subscribe`, and JS `override` — all lowerCamelCase):
  - Formats & Parsing: `lib.yaml` (full `js-yaml` v4), `lib.jsonc` (`jsonc-parser`), `lib.parseNodes`, `lib.url`, `lib.base64`
  - Networking & DNS: `lib.createResolver`, `lib.createHttpFetcher`, `lib.createGithubFetcher`
  - IP, GeoIP & Region: `lib.ip`, `lib.region`
  - Crypto & IDs: `lib.crypto`, `lib.uuid`
  - Caching: `lib.cache` (global shared persistent cache), `lib.createCache` (scoped isolated KV cache)
  - Platform & UA: `lib.createSingBox`, `lib.createMihomo`, `lib.ua`, `lib.semver`
  - Labels, Search & Graph: `lib.label`, `lib.search`, `lib.merge`, `lib.deepMerge`, `lib.detectCycles`, `lib.evalScript`
- **Runtime Context Arguments** (separate from pure `lib`, passed at top level):
  - `user` (`user.id()`, `user.proxies(opts)`) — Request Script context (`subscribe` receives `user.id()`)
  - `secret` (`secret.get(key, { fallback })`) — all script types
  - `logger` (`info`, `warn`, `error`, `debug`) — all script types
- **Unified signature**:
  - With primary input: `func(primaryInput, { optionalParams })`
  - Without primary input: `func({ optionalParams })`

## 2. Partitioned Script Library & Execution Contracts

Scripts in the Script Library are partitioned into four explicit types (`scriptType`):

### A. Request Script (`scriptType: 'request'`) — Nix `options` (`configure`) + `config` (`produce`)
```js
export const configure = ({ lib }) => ({
  enable_override: {
    defaultValue: false,
    name: "Enable Override",
    description: "Apply node overrides during conversion",
    requestControl: {
      enabled: true,
      query: "override", // or header: "X-Sing-Override"
    },
  },
});

export async function produce({ lib, config, user, secret, request, response, ua, prev, logger }) {
  // Fastify-aligned `request`:
  //   { id, method, url, originalUrl, protocol, hostname, host, port, ip, ips, headers, query, params, cookies, ua }
  // Fastify-aligned `response` (chainable):
  //   statusCode, code(n), status(n), header(k, v), headers(obj), getHeader(k), getHeaders(),
  //   hasHeader(k), removeHeader(k), type(ct), redirect(urlOrCode, maybe?), send(payload), write(data, opts?)
  // Multiple response.write(...) calls accumulate chunks within & across chained scripts.
  // Return values:
  // - plain object -> deep-merged into downstream `prev`
  // - undefined or {} -> continues pipeline without terminating
  // - null -> terminates pipeline immediately (skips downstream scripts)
  // - any other type (string, number, boolean, array) -> throws HTTP error
}
```
- **Removed legacy names**: Do NOT use `request.userAgent` (use `request.headers['user-agent']` or `ua.raw`), `response.writeCode` (use `response.code`), or `response.setHeader` (use `response.header`).

### B. NodeGroup Filter Script (`scriptType: 'node_group'`)
Follows `docs/examples/node-group/filter.js`:
```js
export default function (nodes, { group, lib, secret, logger }) {
  // Returning null entries in map() or filtering items out removes those nodes:
  return nodes.filter((n) => n && n.name !== "Disable");
}
```
- Single scripts and inline anonymous scripts attached to a NodeGroup are automatically wrapped into an anonymous `node_group` Pipeline so upper layers only execute Pipelines.

### C. Single Node Script (`scriptType: 'node'`)
```js
export default function (node, { lib, targetPlatform, version, labels, secret, logger }) {
  // Runs cross-platform BEFORE conversion & platform-specific overrides.
  // Return updated canonical node object, undefined to keep unchanged, or null to exclude.
  return node;
}
```
- Single scripts and inline anonymous scripts attached to a Node are wrapped into an anonymous `node` Pipeline.
- Replaces universal `*` overrides cleanly: `NodeScript` handles cross-platform canonical node transforms (with `targetPlatform` & `version`), while **Overrides** stay strictly platform-specific (`sing-box`, `mihomo`, ...).

### D. Subscribe Script (`scriptType: 'subscribe'`)
Follows `docs/examples/subscribe/mihomo.js` & `docs/examples/subscribe/sing-box.js`:
```js
export default async function (content, { lib, platform, format, response, subscription, request, ua, user, secret, logger }) {
  // Executed on-demand during subscription requests/previews with per-source encrypted cache (`cacheEnabled`, `cacheTtl`).
  // `response` holds the upstream HTTP fetch response (`{ status, statusText, ok, url, headers, fetchedAt }`) or `null` for manual input.
  const cfg = lib.yaml.load(content);
  const nodes = lib.createMihomo().parse([...(cfg?.proxies || [])]);
  return nodes.map((n) => {
    const reg = lib.region.detect(n.name);
    if (reg) n.labels.Location = reg.cca3;
    return n;
  });
}
```
- `lib.createMihomo().parse(...)` / `lib.createSingBox().parse(...)` return internal canonical nodes with `{ name, type, config, labels, nodeMeta }`.
- When no subscribe script is attached (`mode: 'none'`), SubScript parses the raw content automatically using the source's pinned format (`mihomo` | `sing-box` | `uri` | `internal`).
- **5 Mutually Exclusive Pipeline Kinds**: `'request'`, `'node_group'`, `'node'`, `'override'`, `'subscribe'` — named Pipelines strictly reject anonymous resources and cross-type steps.

## 3. Platform-Aware User-Agent Parsing (`ua`, `lib.create*().ua`, `lib.ua`)

- Request scripts receive the parsed universal `ua` object **directly** in `produce({ ua, ... })` (and `request.ua`).
- Platform-specific UA parsers are attached directly to their respective platform factories:
  - **`lib.createSingBox({ version?, ua? })`**:
    - `.ua` / `.parseUa(uaStr?)`: Parses official Sing-box clients for both `>= 1.14` (`SFM (sing-box 1.14.0; language zh-Hans-CN)`, `SFI/1.14.0 (...)`, covering `SFM`, `SFI`, `SFT`, `SFA`, `SFD`, `SFW`, `SFL`) and `<= 1.13` (`SFM/1.12.1 (Build 123; sing-box 1.12.1; language zh-Hans-CN)`, `SFA/1.12.1 (123; sing-box 1.12.1; language zh_CN)`), plus direct `sing-box/x.y.z`.
    - Returns `{ raw, matched, client, platform, SFM, SFI, SFT, SFA, SFD, SFW, SFL, language, isZhCN, isZhTW, isEnUS, isFa, isRu, version: { full, major, minor, patch, prerelease, build, alphaVersion }, appVersion, build, isLegacyUa }`.
  - **`lib.createMihomo({ version?, ua? })`**:
    - `.ua` / `.parseUa(uaStr?)`: Parses `mihomo/vX.Y.Z` (core), `clash-verge/vX.Y.Z` (Clash Verge Rev), and `FlClash/vX.Y.Z clash-verge Platform/<os>` (FlClash).
    - Returns `{ raw, matched, client, platform, isMihomoCore, isClashVergeRev, isFlClash, version, coreVersion, appVersion }`.
- Universal `lib.ua`: `lib.ua.raw`, `lib.ua.parse(uaStr?)`, `lib.ua.parseSingBox(uaStr?)`, `lib.ua.parseMihomo(uaStr?)`, `lib.ua.parseSemver(ver)`, `lib.ua.compare(a, b)`, `lib.ua.matchesRange(ver, range)`.

## 4. Label & Unified Search Engine (`lib.label` / `lib.search`)

- `lib.label.normalize(raw)`, `lib.label.parse(selector)`, `lib.label.match(labelsOrItem, selector)`, `lib.label.filter(items, selector)`, `lib.label.query(items, queryStr, { fields? })`.
- `lib.search.parse(queryStr)`, `lib.search.match(item, queryStr, { fields? })`, `lib.search.filter(items, queryStr, { fields? })`.

## 5. Internal Canonical Object, `labels`, `nodeMeta`, & Platform-Specific Overrides

- `user.proxies({ labels?, query?, type?, includePrivate = true })` (and `internal` Live Preview / `internal` Batch Import) uses the concise internal object:
  ```js
  {
    name,
    type,
    config,
    labels: {}, // plural top-level label map (string values without spaces)
    nodeMeta: {
      id,
      isPrivate,
      notes,
      subscriptionId,
      subscriptionName,
      overrides,
      anonymousOverrides,
    },
  }
  ```
- **`nodeMeta` is automatically stripped** on every produced object.
- **Execution Order during `produce()` / `produceSplit()`**:
  1. `NodeScript` (`scriptType: 'node'`): runs cross-platform on the internal node with `{ lib, targetPlatform, version, labels, secret, logger }`.
  2. Platform conversion (`sing-box` / `mihomo`).
  3. **Platform-Specific Overrides** (`target === targetPlatform`, strictly concrete platforms — no `*` target): Node Anonymous -> Node Named & Override Pipeline (auto-routed by `targetPlatform`) -> NodeGroup Overrides.
  - JS override signature (`rawNode` is deeply frozen/immutable; `node` is mutable in-place OR replaceable via return value):
    ```js
    export default function (node, { rawNode, lib, targetPlatform, version, labels, secret, logger }) {
      node.detour = 'relay';
      return node;
    }
    ```

## 6. Standard Library Reference (`lib.*`)

- **`lib.yaml`** (`js-yaml` v4 — `safeLoad`/`safeDump` removed):
  `load(str, opts?)`, `loadAll(str, iter?, opts?)`, `dump(data, opts?)`, `Type`, `Schema`, `FAILSAFE_SCHEMA`, `JSON_SCHEMA`, `CORE_SCHEMA`, `DEFAULT_SCHEMA`, `YAMLException`, `types`.
- **`lib.jsonc`** (`jsonc-parser`):
  `parse`, `parseTree`, `stripComments`, `format`, `modify`, `applyEdits`, `findNodeAtLocation`, `getNodeValue`, `printParseErrorCode`, `ParseErrorCode`, `SyntaxKind`, `visit`.
- **`lib.createResolver(address, opts?)`** (UDP, TCP, DoH `https://`/`doh://`, DoT `dot://`/`tls://`, ECS `subnet`, SSRF-guarded, TTL-cached):
  Returns `Resolver` (`{ type, address, host, port, path, timeout, subnet, cache, r(domain, opts?), rA(domain, opts?), rAAAA(domain, opts?) }`).
  - `rA(domain, opts?)` / `rAAAA(domain, opts?)`: return `Promise<DnsResponse>` (`{ question: [{ name, type }], answer: [{ question, type, content, ttl }], authorized, rcode, cached }`).
  - `r(domain, opts?)`: works like `getaddrinfo` — queries A + AAAA concurrently and returns `Promise<string[]>` (flat deduplicated IPv4 + IPv6 IP strings, tolerating single-family failure when the other succeeds).
- **`lib.ip`** (`ip-address` + `cidr-tools` + offline MMDB GeoIP):
  `Address4`, `Address6`, `AddressError`, `v6`, `containsCidr`, `excludeCidr`, `expandCidr`, `mergeCidr`, `normalizeCidr`, `overlapCidr`, `parseCidr`, `parse`, `isValid`, `isV4`, `isV6`, `isPrivate`, `cidr`, `inCidr`, `country(ip)` (ISO CCA2 or `null`), `geo(ip)` (full MMDB record or `null`).
- **`lib.region`** (ISO 3166-1 & proxy node region detector):
  `cca2ToCca3`, `cca3ToCca2`, `flag`, `name(code, lang?)`, `info(code)`, `detect(text)`, `list()`.
- **`lib.crypto`**:
  `hash(alg, data, enc?)`, `md5`, `sha1`, `sha256`, `sha512`, `hmac(alg, key, data, enc?)`, `randomBytes(size?, enc?)`, `uuid`, `uuidv4`, `uuidv5(name, ns?)`, `base64UrlEncode`, `base64UrlDecode`, `hexEncode`, `hexDecode`.
- **`lib.url`**:
  `parse(urlStr, base?)`, `format(parts)`, `parseQuery(qs)`, `stringifyQuery(obj)`, `encode(str)`, `decode(str)`.
- **`lib.cache`** (Global shared persistent KV cache):
  `get(key, loader?, { ttl? })`, `set(key, val, { ttl? })`, `has(key)`, `delete(key)`, `del(key)`, `chain({ ttl? })` (returns thenable chain supporting `.get(key, loader, opts?).resolve()`).
- **`lib.createCache(namespaceOrOpts?, opts?)`** (Hook-style isolated KV cache scoped to `'script'` or `'pipeline'`):
  Returns `{ namespace, scope, defaultTtl, get(key, loader?, opts?), set(key, val, opts?), has(key), delete(key), del(key), clear() }`.
- **Fetchers & Helpers**:
  `lib.createHttpFetcher(opts?)` (mandatory `.trust()` before `.ret()`), `lib.createGithubFetcher(opts?)`, `lib.base64.encode/decode`, `lib.uuid()`, `lib.merge/deepMerge`, `lib.parseNodes`, `lib.detectCycles`, `lib.evalScript`.
