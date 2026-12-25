---
name: subscript-review-hygiene
description: Pre-release code, copy, and i18n review workflow for SubScript (verifying 100% i18n parity & zero dead keys, eliminating redundant hints and tech-stack leaks, enforcing dynamic conditional copy, and auditing frontend/backend/core redundancy).
---

# SubScript Pre-Release Review & Hygiene Checklist

Use this checklist before cutting a release or after a large feature batch to keep SubScript's UI copy, translations, and codebase crisp and minimal.

## 1. Automated i18n Parity & Dead-Key Audit

Run this check from the repo root after any UI or i18n edit to guarantee **zero missing keys, zero undefined references, and zero unused keys**:

```bash
node -e '
import fs from "node:fs";
import path from "node:path";
import zh from "./frontend/src/i18n/zh-CN.js";
import en from "./frontend/src/i18n/en-US.js";

function flatten(obj, prefix = "") {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") keys.push(...flatten(v, full));
    else keys.push(full);
  }
  return keys;
}

const zhKeys = new Set(flatten(zh));
const enKeys = new Set(flatten(en));
const missingInEn = [...zhKeys].filter((k) => !enKeys.has(k));
const missingInZh = [...enKeys].filter((k) => !zhKeys.has(k));

const used = new Set();
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else if (/\.(js|jsx)$/.test(ent.name) && !full.includes("/i18n/")) {
      const txt = fs.readFileSync(full, "utf8");
      for (const m of txt.matchAll(/\bt\(\s*[\x27"]([a-zA-Z0-9_.]+)[\x27"]/g)) {
        used.add(m[1]);
      }
    }
  }
}
walk("./frontend/src");

const missingDefs = [...used].filter((k) => !zhKeys.has(k));
const unusedKeys = [...zhKeys].filter((k) => !used.has(k));
console.log({ total: zhKeys.size, missingInEn, missingInZh, missingDefs, unusedKeys });
if (missingInEn.length || missingInZh.length || missingDefs.length || unusedKeys.length) process.exit(1);
'
```

## 2. Copy & Translation Review Rules

1. **No standard/origin/implementation leaks**:
   - Describe rules directly (never cite `Kubernetes`/`K8s` or raw regexes in user-facing label rules).
   - Never expose internal library names (`isolated-vm`), cipher names (`AES-256-GCM`), third-party GeoIP hosts (`ip.sb`), internal schema props (`requestControl`, `logger`), hardcoded password lengths, or desktop-only layout locations (`"左下角"`).
   - Keep `LocalStorage` / `IndexedDB` only on the Settings storage-cleanup section.
2. **Use English for proxy-native / obscure tech terms** (`Multiplex`, `UDP over TCP (UoT)`, `Padding`, `SNI`, `WireGuard Peers`, `uTLS Fingerprint`, `Cipher Suites`, `Debug`) while keeping navigation items concise Chinese (`单节点`, `节点组`, `节点覆写`, `脚本`, `Pipeline`, `订阅`, `密钥`, `用户`, `用户组`, `设置`).
3. **Keep protocol config keys canonical** (`server_port`, `alter_id`, ...); add `field.label` only when a key collides visually with a top-level form field (e.g. WireGuard `name` -> `interface_name`).
4. **Compose conditional copy dynamically**:
   - Never create permutation keys like `terms.multiplexWithUot` / `terms.uotWithMux`. Build sentences dynamically (e.g. `buildMuxUotHint` appending `terms.mutuallyExclusiveWith`).
5. **Eliminate same-screen repetition**:
   - Dialog title and body must not repeat the same warning (e.g. password shown once).
   - Section headings must not match their sole action button or parent tab label.
   - Contextual hints (`dragHint`, `kindLockHint`, etc.) must render only when relevant.
   - Use past-tense toast keys (`common.saved`, `common.deleted`, `common.connected`).

## 3. Code Redundancy & Pitfall Audit

- **Frontend**:
  - Verify all 9 list pages reuse `TableToolbar`, `createLabelsColumn`, `ScopeChip`, `SourceTypeChip`, and `uiHelpers.js` rather than copy-pasting search bars, label columns, date formatters, clipboard helpers, or override-binding normalizers.
  - Verify `FieldHint` and all dynamic schema renderers use `resolveLocalizedText(val, i18n.language)`.
  - Verify comma-separated inputs use `CommaListField` and mobile views do not mount desktop side-panel editors.
  - Check `frontend/src/styles/*.css` for unused `.subscript-*` selectors.
- **Backend & `@subscript/core`**:
  - Verify routes use `src/routes/helpers.js` (`canModifyOwnedRow`, `resolveOwnerId`, `resolveOptionalLabels`, `resolveCacheKeyPair`) and `db.getCache`/`db.setCache`.
  - Verify `src/sandbox/runner.js` reuses `attachPureLibHostBridges` and has no orphaned execution paths or stale universal-`*`-override comments.
  - Verify `packages/core/src/producers/` shares `base.js` and reads default versions from `platforms.js`.

## 4. Final Verification Gate

Before concluding any review or cleanup pass, run:

```bash
pnpm test && pnpm run build:frontend
```

All `@subscript/core` tests, backend/crypto/sandbox/API tests, i18n parity check, and Vite production build MUST pass with zero errors.
