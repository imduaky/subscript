---
name: subscript-ui
description: UI/UX design system, four-region full-viewport layout, decoupled NodeFormDialog workflow, copy/i18n hygiene rules, shared table/form primitives, resizable weighted tables, desktop floating side panels, and Material Design conventions for SubScript frontend.
---

# SubScript UI/UX Design Specification

## 1. Four-Region Full-Viewport Layout

Pages fill 100% of the viewport width and height with no artificial centered `maxWidth` gutter:

```txt
+----------------------+------------------------------------------------------+
| Header (Brand)       | Page Toolbar (Unified Search, Create, Preview...)    |
+----------------------+------------------------------------------------------+
| Grouped Sidebar      |                                                      |
|  - Node Management   |                                                      |
|  - Subscriptions     | Main Content (Edge-to-edge full width/height)        |
|  - User Management   | (Resizable weighted tables, pipelines, debug view)   |
|  - System            |                                                      |
+----------------------+                                                      |
| Bottom Quick Bar     |                                                      |
| (Lang/Theme/Server)  |                                                      |
+----------------------+------------------------------------------------------+
```

- **Sidebar Labels (`zh-CN`)**: Keep navigation labels clean and concise in Chinese while keeping `Pipeline` untranslated: `单节点`, `节点组`, `订阅源`, `节点覆写`, `脚本`, `Pipeline`, `订阅链接`, `密钥`, `用户`, `用户组`, `设置`.
- **Bottom Quick Bar**: Pinned at the bottom-left for instant switching of Language (`zh-CN` / `en-US`), Theme (`System` / `Light` / `Dark`), Active Backend (multi-backend switcher + Local Mode), and Self-Service Password Change.

## 2. Theme, Radius, Required Fields & Copy / i18n Hygiene

- **Theme Modes**: Default to **`system`** (`prefers-color-scheme`), with plain labels ("System"/"Light"/"Dark", "跟随系统"/"亮色"/"暗色").
- **Material Standard Radius & Input Hygiene**: `theme.shape.borderRadius = 4`; clamped input font sizes (`max(13px, 0.85rem)`, line-height `1.45`).
- **Consistent Required Indicators**: Every required `TextField` and `FormControl` (`Select`) MUST pass `required` so `*` displays consistently across all pages.
- **No Verbose Example Placeholders**: Keep input labels and placeholders crisp and direct — avoid clutter like `"例如 location"` or `"(e.g. >=1.11.0)"`.
- **No Unnecessary Origins, Standards, or Internal Tech Leaks**:
  - State validation rules directly in plain language (never mention `"Kubernetes"` / `"K8s"` or expose raw regex classes like `[A-Za-z0-9._-]`).
  - Never leak internal libraries, ciphers, third-party services, internal field names, or UI layout assumptions into user-facing copy (no `isolated-vm`, `AES-256-GCM`, `ip.sb`, `requestControl`, `logger`, `"20 位"`, `"左下角"`).
  - **Exception (Settings storage cleanup)**: Keep `LocalStorage` and `IndexedDB` labels on the Settings page so users can troubleshoot browser storage clearly.
- **Technical Terminology & Chinese Copy Style (`zh-CN`)**:
  - Use English for obscure or proxy-native technical terms rather than awkward literal Chinese translations: `Multiplex`, `UDP over TCP (UoT)`, `Padding`, `SNI`, `WireGuard Peers`, `uTLS Fingerprint`, `Cipher Suites`, `Debug`.
  - Keep everyday Chinese natural and consistent: `命名覆写` (not `具名覆写`), `永久有效` (not `终生有效`), `正常` vs `已归档` (not `活跃`), `复制` (not `拷贝`), `代理链接` (not `代理 URI`), `相对路径` (not `同域路径`), `开启安全审计` (not `开启安全审计上下文`).
  - Use past-tense toast keys (`common.saved`, `common.deleted`, `common.connected`) rather than bare action verbs.
- **Protocol Field Keys**: Keep raw canonical snake_case config keys (`server_port`, `alter_id`, `congestion_control`, etc.) matching Sing-box/Mihomo conventions. Only add an optional `field.label` in protocol schemas to disambiguate colliding keys (e.g. WireGuard `name` -> `label: 'interface_name'`).
- **Dynamic Conditional Copy (No Duplicated Permutation Keys)**:
  - Compose conditional sentences dynamically in code instead of duplicating near-identical i18n keys. Example: `buildMuxUotHint(feature, spec, t)` combines `terms.multiplex` / `terms.udpOverTcp` with `terms.mutuallyExclusiveWith` ONLY when `spec.supportsMux && spec.supportsUot`.
- **Zero Duplicate Hints or Redundant Warnings**:
  - Never repeat the same warning in both dialog title and body (e.g. password reveal titles stay `"用户已创建"` / `"密码已重置"`, while `users.passwordRevealHint` states once-only visibility once).
  - Never repeat section titles and their sole child label/button (e.g. Settings cache section uses `settings.cacheSection` above the `common.refreshCache` button; Login screen never renders `auth.loginTitle` twice; TLS side panel omits redundant `启用 TLS` toggle).
  - Gate contextual hints strictly to when they apply (`pipelines.kindLockHint` only on create; `pipelines.dragHint` only when `steps.length > 1`; never attach `terms.labels` format rules onto `BubblePickerDialog`'s label selector input).
- **100% i18n Parity & Zero Dead Keys**:
  - All visible strings use `useTranslation()` keys defined in both `zh-CN.js` and `en-US.js` with exact key parity and zero unused keys.
  - `FieldHint` MUST resolve localized object descriptions (`{ 'zh-CN': ..., 'en-US': ... }`) using `resolveLocalizedText(description, i18n.language)` — never hardcode `'zh-CN'`.

## 3. Decoupled `NodeFormDialog` & Shared Frontend Primitives

- **Two-Step Node Creation (`NodeTypePicker`)**:
  - Creating a new node opens a Step-1 `NodeTypePicker` grouping protocols by category (`Proxy Protocols`, `Endpoints`, `Strategy Nodes`) with a prominent top **Batch Import** card that seamlessly opens the Batch Import dialog.
  - Selecting a protocol transitions to the editor pre-filled with protocol defaults; a Back button in the header lets users return to type selection.
- **Modular `node-form/` Split**:
  - `frontend/src/components/NodeFormDialog.jsx`: lean modal workspace orchestrator.
  - `frontend/src/components/node-form/NodeTypePicker.jsx`: Step-1 protocol & batch-import picker.
  - `frontend/src/components/node-form/NodeProtocolFields.jsx`: protocol-driven basic fields & WireGuard Peers.
  - `frontend/src/components/node-form/NodeSidePanels.jsx`: pure renderers for `Live Preview`, `TLS / Reality`, `Multiplex`, `UDP over TCP`, and `Platform Override` panels (with inline JSON/YAML syntax error reporting so invalid anonymous overrides are never silently dropped).
  - `frontend/src/components/node-form/CommaListField.jsx`: controlled draft input preserving trailing commas/spaces while focused so comma-separated arrays (`alpn`, `cipher_suites`, `ech.config`, `allowed_ips`, `string_list`) never swallow punctuation while typing.
  - `frontend/src/components/node-form/nodeFormUtils.js`: `buildInitialDraft`, `buildDefaultsForType`, `buildMuxUotHint`, `parseMemberKey`, `formatMemberKey`, `serializeAnonEntry`.
- **Shared Table & Form Primitives (Do Not Duplicate Per Page)**:
  - `frontend/src/utils/uiHelpers.js` (pure JS, no JSX): `NO_PM_SLOT_PROPS`, `resolveLocalizedText`, `toDateTimeLocalString`, `extractOverrideBinding`, `copyTextWithToast`.
  - `frontend/src/components/TableToolbar.jsx`: unified search bar + optional left controls + batch delete button + right actions across all 9 table pages.
  - `frontend/src/components/ResourceChips.jsx`: `ScopeChip`, `SourceTypeChip`, and `createLabelsColumn(t, setSearch, opts)` shared across all 9 table pages.
  - `frontend/src/components/RemoteCacheFields.jsx`: shared Remote HTTPS URL + cache TTL/key form block used by `OverrideFormDialog` and `ScriptFormDialog`.
  - `useApp().isOwner`: centralized owner check exposed from `AppContext`.

## 4. Dialogs, Tables, Side Panels & Interaction Rules

- **Single Top-Right Close Button & No Backdrop Dismissal (`AppDialog`)**: All dialogs use `AppDialog` + `DialogHeader` with a single top-right `×` close button; backdrop clicks and Escape key NEVER dismiss dialogs. Keep dialog `open` booleans separate from payload state to avoid exit-transition flashes.
- **Modal / Dialog Focus Outline Suppression**: `AppDialog` and full-viewport `<Modal>` workspace containers MUST set `disableAutoFocus`, `disableRestoreFocus`, and suppress `:focus` / `:focus-visible` outlines on `.MuiModal-root`, `.MuiDialog-container`, `.MuiDialog-paper`, and FocusTrap sentinels.
- **Anonymous Mode Toggle Hides Named Settings & Full-Workspace Mini-IDE (`CodeWorkspaceDialog`)**: When enabling Anonymous Override (in `NodeFormDialog`) or Anonymous Script (in `ScriptBindingPicker`), immediately hide named override/script/Pipeline pickers and place a compact single-row right-aligned `打开编辑器` button (no redundant summary card). `CodeWorkspaceDialog` (~`92vw × 88vh` split-pane CodeMirror editor with SubScript autocomplete & hover documentation + live preview) is used uniformly for anonymous scripts (`subscribe`, `node_group`, `node`), anonymous overrides (`js` / `json` / `yaml`), subscription raw content, and named scripts/overrides.
- **Multi-Platform Extensibility**: Drive platforms dynamically from `@subscript/core`'s `TARGET_PLATFORMS`; never hardcode side-by-side platform columns.
- **Auto-Inserted Code Templates & No System-Path Fields**: JS / JSON / YAML editors auto-populate starter templates; omit host-specific filesystem path fields (`certificate_path`, `executable_path`, `data_directory`, `state_directory`) from canonical node forms.
- **Universal Labels (`LabelEditor`) & Unified Search**: All resources validate strict label keys/values (letters, digits, `.`, `_`, `-`, no spaces, start/end alphanumeric), store keys sorted lexicographically, and sort lists with labeled items first. Every table toolbar uses `filterByQuery` from `@subscript/core`.
- **Owner UserGroup & Collapsible Sidebar**: Admin privileges come purely from membership in the built-in non-deletable `Owner` group. Desktop sidebar smoothly collapses (`252px` <-> `64px`); Script Library expands into `/scripts/request`, `/scripts/node-group`, and `/scripts/node`.
- **Slim Default Internal Object Preview & Tabbed Subscriptions**: Live Preview defaults to slim `{ name, type, config, nodeMeta }`. Subscription Create/Edit uses top Tabs (`Config`, `Limits & Labels`, `Access Logs`) with flat desktop grid + hover provenance (`来自 <ScriptName>`) and separated mobile sections.
- **Desktop Side Panels vs Mobile Sub-Pages**: Desktop mounts `.subscript-side-stack` ONLY when `!isMobile` (never double-mount CodeMirror editors hidden via CSS on mobile); mobile shows a full-screen sub-page with a top-left Back arrow.
- **Password Manager Suppression & Hover Reveal (`PasswordHoverField`)**: Non-auth secrets mask via CSS `text-security: disc`, reveal on hover, suppress password managers, and render no `"悬停显示明文"` helper text.
- **Tactile Drag-and-Drop & Resizable Tables**: Every `ResizableTable` supports checkbox + right-click selection, batch delete, sorting, visible resize handles, and insertion-line / drop-flash animations (`.is-drop-before`, `.is-drop-after`, `.subscript-drop-flash`).
- **Searchable Version Range (`VersionRangeInput`)**: Dual `min - max` `Autocomplete` comboboxes queried from `/api/platforms/:target/versions` with offline fallback to `TARGET_PLATFORMS[target].knownVersions` and `*` wildcards.
