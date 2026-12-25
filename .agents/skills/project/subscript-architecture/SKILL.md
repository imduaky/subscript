---
name: subscript-architecture
description: Project-specific conventions, isolated-vm async bridge pitfalls, encryption/config precedence, shared backend/core helpers, IndexedDB/Vite rules, and @subscript/core shared library API for SubScript.
---

# SubScript Project Architecture & Pitfalls

## 1. Workspace Layout

- Root (`src/`, `test/`): Fastify backend powered by Node 26 native `node:sqlite` (`DatabaseSync`) and `isolated-vm`.
- `packages/core` (`@subscript/core`): Pure JS library shared between backend and frontend (canonical node schema for 21 outbound/endpoint/group types, URI/JSON/YAML parser, cycle detector, Sing-box & Mihomo producers).
- `frontend` (`@subscript/frontend`): Vite + React (JS) + MUI + Tailwind CSS v4 + CodeMirror 6 + `i18next` (`zh-CN` / `en-US`).

## 2. Critical `isolated-vm` (v7 + Node 26) Pitfalls

1. **pnpm v12 build approval**: `isolated-vm` and `esbuild` must remain whitelisted under `allowBuilds` in `pnpm-workspace.yaml`.
2. **Host -> Sandbox async execution**: Use `context.evalClosure('return ...', args, { arguments: { copy: true }, result: { promise: true, copy: true }, timeout })`. Do not call `Reference.apply()` directly on an isolate async function expecting promise resolution without closure transfer, or V8 throws `TypeError: #<Promise> could not be cloned`.
3. **Sandbox -> Host sync vs async bridges**:
   - Synchronous bridges (logging, secret lookup, Sing-box/Mihomo produce, YAML): use `new ivm.Callback(fn)`.
   - Asynchronous bridges returning Host Promises (`fetchGithub`, `fetchHttp`, `cacheGet`, `cacheSet`): **never** wrap async functions in `ivm.Callback(..., { async: true })` (it attempts to clone the Promise). Instead wrap them in `new ivm.Reference(async (...args) => JSON.stringify({ ok, value | error }))` and invoke from inside the isolate with `await ref.apply(undefined, args, { arguments: { copy: true }, result: { promise: true, copy: true } })`.
4. **Shared pure host bridges**: `attachCommonHostBridges` MUST call `await attachPureLibHostBridges(jail, groups)` rather than duplicating the 20 pure `lib` callbacks.
5. **Per-node scripts (`scriptType: 'node'`)**: Executed inside the isolate's `buildProducerWrapper` (`runNodeScriptsForTarget`) where `targetPlatform` and `version` are known, BEFORE platform conversion and platform-specific overrides. Do not add separate out-of-band node-script runners without `targetPlatform`.
6. **Security requirements**:
   - Non-GitHub requests through `lib.createHttpFetcher()` must call `.trust()` in the builder chain or be rejected.
   - All outbound URLs and every redirect hop must pass `assertSafePublicUrl` in `src/sandbox/ssrf.js`.
   - Security audit (`logger`, `permissions`, `accessedUrls`) is gated behind `options.securityAudit` to keep default runs fast.

## 3. Shared Backend & Core Conventions (Avoid Duplication)

- **Route Helpers (`src/routes/helpers.js`)**: All resource routes MUST use `isOwnerUser`, `canModifyOwnedRow`, `resolveOwnerId`, `resolveOptionalLabels` (avoids validating labels twice on PUT), and `resolveCacheKeyPair` instead of re-implementing ownership or cache-key logic per file.
- **SQLite Cache Facade (`src/db/database.js`)**: Use `db.getCache(key)`, `db.setCache(key, valueText, ttlMs)`, and `db.clearCache(key?)` for all `cache_entries` access (remote scripts, remote overrides, platform versions, IP geolocation, sandbox `lib.createCache`). Never inline raw `cache_entries` SQL in routes or sandbox modules.
- **Single Private/Reserved IP Check (`src/sandbox/ssrf.js`)**: Reuse `isPrivateOrReservedIp(ip)` everywhere (both SSRF protection and `/api/ip-geo`); never write partial ad-hoc private-IP checks in route files.
- **Shared Producer Base (`packages/core/src/producers/base.js`)**: All platform producers (`singbox.js`, `mihomo.js`, and future targets) share `normalizeProduceOptions`, `buildProducerContext`, and read default platform versions from `getTargetPlatform(id)` in `packages/core/src/platforms.js`.
- **Shared List Parsing (`packages/core/src/common/tls.js`)**: Reuse `toStringList` for comma-separated/array normalization across protocol schemas (e.g. `wireguard/schema.js`).

## 4. Storage, Encryption & Frontend Runtime Pitfalls

- **Encryption Key Precedence (`src/config.js`)**: `resolveEncryptionKey(options)` MUST prioritize explicit caller options (`options.encryptionKeyBase64` / `options.encryptionKeyFile`) over ambient `process.env.SUBSCRIPT_ENCRYPTION_KEY*`, so programmatic callers and tests passing a key file are not hijacked by shell env vars.
- **Encryption Format**: Backend sensitive records (nodes, overrides, secrets) are stored via `src/crypto/encryption.js` using AES-256-GCM (`v1:<iv>:<ciphertext>:<tag>`).
- **IndexedDB Transaction Lifecycle (`frontend/src/services/localDb.js`)**: `withStore` MUST resolve on `tx.oncomplete` (capturing `request.result` on `request.onsuccess`) and close `db` on `request.onerror`, `tx.onerror`, and `tx.onabort` to avoid premature write resolution and connection leaks.
- **AppContext Session Fetch Guard (`frontend/src/context/AppContext.jsx`)**: When `addOrConnectBackend` or `selectBackendById` fetches health/session explicitly and updates `mode`/`activeBackendId`, set `skipNextSessionFetchRef.current = true` so the session `useEffect` does not fire a duplicate network request. Expose `isOwner` centrally from `AppContext`.
- **Vite JSX File Extension Rule**: Pure `.js` files under `frontend/src/` (e.g. `src/utils/uiHelpers.js`) MUST NOT contain JSX syntax; Vite's import analysis rejects JSX unless the file ends in `.jsx` (place JSX helpers like `createLabelsColumn` in `.jsx` components such as `ResourceChips.jsx`).
