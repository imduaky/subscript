---
name: subscript-enduser-api
description: End-user scripting API specification for SubScript (chained response.write, return null termination, partitioned Script Library & 4-kind Pipelines, platform-specific UA parsers inside lib.create*(), cross-platform NodeScript + platform-specific overrides, nodeMeta, unified label query engine, HTTP trust, and security audit).
---

# SubScript End-User Scripting API Specification

## 1. Nix-Inspired Module Model & Universal `lib`

- **Pure Universal `lib`** (passed to EVERY script type — `configure`, `produce`, `node_group`, `node`, and JS `override` — all lowerCamelCase):
  `lib.ua`, `lib.semver`, `lib.yaml`, `lib.uuid`, `lib.label`, `lib.search`, `lib.base64`, `lib.merge`, `lib.deepMerge`, `lib.parseNodes`, `lib.detectCycles`, `lib.createHttpFetcher`, `lib.createGithubFetcher`, `lib.createSingBox`, `lib.createMihomo`, `lib.createCache`, `lib.evalScript`.
- **Runtime Context Arguments** (separate from pure `lib`, passed at top level):
  - `user` (`user.id()`, `user.proxies(opts)`) — Request Script context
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
  // Multiple response.write(...) calls accumulate chunks within & across chained scripts.
  // Return values:
  // - plain object -> deep-merged into downstream `prev`
  // - undefined or {} -> continues pipeline without terminating
  // - null -> terminates pipeline immediately (skips downstream scripts)
  // - any other type (string, number, boolean, array) -> throws HTTP error
}
```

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

## 5. Internal Canonical Object, `nodeMeta`, & Platform-Specific Overrides

- `user.proxies({ labels?, query?, type?, includePrivate = true })` (and `internal` Live Preview / `internal` Batch Import) uses the concise internal object:
  `{ name, type, config, overrides, anonymousOverrides, nodeMeta: { id, label, isPrivate, notes? } }`.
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

## 6. Utilities, Fetchers & Typed Pipelines

- `lib.uuid()`, `lib.yaml.dump/load`, `lib.base64.encode/decode`, `lib.merge/deepMerge`, `lib.parseNodes`, `lib.detectCycles`, `lib.createGithubFetcher`, `lib.createHttpFetcher` (mandatory `.trust()`), `lib.createCache`, `lib.evalScript` (plus top-level `secret.get` / `user.id` / `logger`, with `lib.secret.get` / `lib.user.id` aliases preserved for backward compatibility).
### D. Subscribe Script (`scriptType: 'subscribe'`)
Follows `docs/examples/subscribe/mihomo.js` & `docs/examples/subscribe/sing-box.js`:
```js
export default async function (content, { lib, platform, format, response, subscription, request, ua, user, secret, logger }) {
  // Executed on-demand during subscription requests/previews with per-source encrypted cache (`cacheEnabled`, `cacheTtl`).
  // `response` holds the upstream HTTP fetch response (`{ status, statusText, ok, url, headers, fetchedAt }`) or `null` for manual input.
  const cfg = lib.yaml.safeLoad(content);
  const nodes = lib.createMihomo().parse([...(cfg?.proxies || [])]);
  return nodes;
}
```
- `lib.yaml.safeLoad` and `lib.createMihomo().parse(...)` / `lib.createSingBox().parse(...)` return internal canonical nodes with `nodeMeta: { id, label: {}, isPrivate, subscriptionId?, subscriptionName? }`.
- When no subscribe script is attached (`mode: 'none'`), SubScript parses the raw content automatically using the source's pinned format (`mihomo` | `sing-box` | `uri` | `internal`).
- **5 Mutually Exclusive Pipeline Kinds**: `'request'`, `'node_group'`, `'node'`, `'override'`, `'subscribe'` — named Pipelines strictly reject anonymous resources and cross-type steps.
