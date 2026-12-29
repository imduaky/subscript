# Mihomo 转换器 (`lib.createMihomo`)

`lib.createMihomo(opts?)` 创建一个面向 **Mihomo（Clash Meta）** 生态的解析与配置生成实例，内置 Mihomo 核心、Clash Verge Rev 与 FlClash 的 User-Agent 解析器，以及完整的单节点脚本、循环引用检测与平台覆写支持。

---

## 创建实例：`lib.createMihomo(opts?)`

- **签名**：`lib.createMihomo(opts?: string | { version?: string, ua?: string }): Mihomo`

| 参数 / 选项 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `opts`（字符串简写） | `string` | — | 直接指定目标 Mihomo 核心版本号，如 `lib.createMihomo('1.19.36')` |
| `opts.version` | `string` | 自动推断 | 显式目标 Mihomo 核心版本（最高优先级） |
| `opts.ua` | `string` | 当前请求 `User-Agent` | 用于解析客户端与核心版本的 UA 字符串 |

### 版本解析规则

- 支持通道：`stable`（最低支持 `1.19.0`，当前默认版本 **`1.19.36`**）。
- 当未显式传入 `opts.version` 时：
  - **仅当 UA 匹配 Mihomo 核心本身**（如 `mihomo/v1.19.12`、`clash.meta/v1.18.0`，即 `ua.isMihomoCore === true`）时，才采用其 `coreVersion.full` 作为目标核心版本；
  - 若 UA 为 GUI 壳客户端（如 `clash-verge/v2.4.0` 或 `FlClash/v0.8.80`），由于 UA 中仅包含 App 版本号而非内置 Mihomo 核心版本号，转换器会保持使用默认核心版本 `1.19.36`（除非脚本显式传入 `opts.version`）。

---

## `Mihomo` 实例对象

### 实例属性

| 属性 | 类型 | 说明 |
| :--- | :--- | :--- |
| `version` | `string` | 生效的 Mihomo 核心版本（如 `'1.19.36'`） |
| `channel` | `'stable'` | 固定为 `'stable'` |
| `semver` | [`SemverInfo`](ua.md#semverinfo-对象) | `version` 的结构化 SemVer 解析结果 |
| `target` | `'mihomo'` | 固定平台标识 |
| `ua` | [`MihomoUa`](#mihomoua-对象) | 实例化时解析的 Mihomo 生态专属 UA 信息 |

### 实例方法

#### `mihomo.parseUa(uaStr?)`

- **签名**：`parseUa(uaStr?: string): MihomoUa`
- 解析指定 UA 字符串（省略时使用实例化时的 UA）并返回 [`MihomoUa`](#mihomoua-对象)。

#### `mihomo.parse(rawInput)`

将 Mihomo YAML 文本或已解析对象转换为 SubScript 内部规范节点数组（[`InternalNode[]`](../objects/internal-node.md)）。

- **签名**：`parse(rawInput: string | object | object[]): InternalNode[]`
- 支持传入：
  - 完整 Mihomo YAML 字符串或对象（自动提取 `proxies` 与 `proxy-groups`）；
  - 代理节点数组（如 `cfg.proxies`）；
  - 单个代理或策略组对象。
- 无法映射到通用字段的 Mihomo 专有字段会自动保留在 `nodeMeta.anonymousOverrides.mihomo` 中。

#### `mihomo.produce(proxies, enableOrOpts?, legacyOpts?)`

将内部节点转换为 Mihomo 原生对象数组。

- **签名**：`produce(proxies: InternalNode[], enableOrOpts?: boolean | MihomoProduceOptions, legacyOpts?: MihomoProduceOptions): object[]`
- 第二个参数传入布尔值时，等价于 `{ enableOverride: boolean }`。

`MihomoProduceOptions` 字段：

| 选项 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `enableOverride` | `boolean` | `false` | 是否应用 `mihomo` 平台专属覆写（节点匿名 -> 节点命名/管线 -> 节点组覆写） |
| `includeGroups` | `boolean` | `false` | 仅对 `produce()` 有效；默认仅输出代理节点、跳过 `selector`/`urltest` 策略组，设为 `true` 时一并返回 |
| `allowCycleWarning` | `boolean` | `false` | 逻辑策略组存在循环引用时是否放行；默认 `false` 抛出 `NODE_CYCLE_DETECTED` 异常 |

#### `mihomo.produceSplit(proxies, enableOrOpts?, legacyOpts?)`

推荐用于生成完整 Mihomo YAML 配置文件，自动分离 `proxies` 与 `proxy-groups`。

- **签名**：`produceSplit(proxies: InternalNode[], enableOrOpts?: boolean | MihomoProduceOptions, legacyOpts?: MihomoProduceOptions): { proxies: object[], 'proxy-groups': object[], cycles: Array<{ ids: string[], names: string[] }> }`

---

## `MihomoUa` 对象

`mihomo.ua`、`mihomo.parseUa()` 及 `lib.ua.parseMihomo()` 返回的专属 UA 对象，支持识别：

- **FlClash**：`FlClash/v0.8.80 clash-verge Platform/android`（优先于 Clash Verge 匹配，支持 `windows` / `macos` / `linux` / `android` / `ios` 平台提取）
- **Clash Verge Rev**：`clash-verge/v2.4.0`
- **Mihomo 核心**：`mihomo/v1.19.12`、`mihomo/1.19.12`、`clash.meta/v1.18.0`

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `raw` | `string` | 原始 UA 字符串 |
| `matched` | `boolean` | 是否识别为 Mihomo 生态客户端 |
| `core` | `'mihomo'` | 固定值 |
| `client` | `'mihomo' \| 'clash-verge-rev' \| 'flclash' \| 'unknown'` | 识别出的客户端类型 |
| `platform` | `string` | 操作系统平台（FlClash 带 `Platform/<os>` 时自动归一化为 `'android'`/`'windows'`/`'macos'`/`'linux'`/`'ios'`，否则为 `'unknown'`） |
| `isMihomoCore` | `boolean` | 是否为直接 Mihomo / Clash.Meta 核心 UA |
| `isClashVergeRev` | `boolean` | 是否为 Clash Verge Rev |
| `isFlClash` | `boolean` | 是否为 FlClash |
| `version` | [`SemverInfo`](ua.md#semverinfo-对象) | 客户端或核心的主版本号 |
| `coreVersion` | [`SemverInfo`](ua.md#semverinfo-对象) | Mihomo 核心版本（仅 `isMihomoCore` 为 `true` 时填充） |
| `appVersion` | [`SemverInfo`](ua.md#semverinfo-对象) | GUI 客户端应用版本（Clash Verge Rev / FlClash 时填充） |

---

## 使用示例

```js
export async function produce({ lib, config, user, response }) {
  const mihomo = lib.createMihomo();
  const nodes = user.proxies();

  const { proxies, 'proxy-groups': proxyGroups } = mihomo.produceSplit(nodes, {
    enableOverride: Boolean(config.enable_override),
  });

  const cfg = {
    'mixed-port': 7890,
    mode: 'rule',
    // FlClash 移动端可按需调整日志级别
    'log-level': mihomo.ua.isFlClash && mihomo.ua.platform === 'android' ? 'warning' : 'info',
    proxies,
    'proxy-groups': proxyGroups,
    rules: ['MATCH,DIRECT'],
  };

  response
    .type('text/yaml; charset=utf-8')
    .send(lib.yaml.dump(cfg, { indent: 2, lineWidth: -1, noRefs: true }));
}
```
