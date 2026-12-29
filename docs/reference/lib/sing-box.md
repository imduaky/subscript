# Sing-box 转换器 (`lib.createSingBox`)

`lib.createSingBox(opts?)` 创建一个与目标版本绑定的 Sing-box 解析与配置生成实例，内置 Sing-box 官方客户端 User-Agent 解析、跨平台单节点脚本执行、循环引用检测以及按版本过滤的平台覆写管线。

---

## 创建实例：`lib.createSingBox(opts?)`

- **签名**：`lib.createSingBox(opts?: string | { version?: string, channel?: 'stable' | 'testing', ua?: string }): SingBox`

| 参数 / 选项 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `opts`（字符串简写） | `string` | — | 直接指定目标版本号，如 `lib.createSingBox('1.14.11')` |
| `opts.version` | `string` | 自动推断 | 显式目标 Sing-box 核心版本（最高优先级） |
| `opts.channel` | `'stable' \| 'testing'` | `'stable'` | 版本通道：`stable` 支持 `1.11.x`–`1.14.x`（默认 `1.14.11`），`testing` 支持 `1.15.x`（默认 `1.15.0-beta.6`） |
| `opts.ua` | `string` | 当前请求 `User-Agent` | 用于自动探测客户端版本与平台信息的 UA 字符串 |

### 版本解析优先级

1. 显式传入的 `opts.version`；
2. 若未传 `opts.version` 且 `opts.ua`（默认当前请求 UA）成功匹配 Sing-box 客户端，则采用解析出的核心版本 `ua.version.full`；
3. 否则回退到对应 `channel` 的默认版本（`stable`: `1.14.11`，`testing`: `1.15.0-beta.6`）。

!!! note "最低支持版本与 Endpoint 约定"
    SubScript 遵循 2 年滚动版本支持窗口，Sing-box 最低支持版本为 **`1.11.0`**。所有 Endpoint 类型节点（`wireguard`、`tailscale`）统一生成在 `endpoints[]` 数组中，不再输出 `< 1.11.0` 的旧式 outbound 写法。

---

## `SingBox` 实例对象

### 实例属性

| 属性 | 类型 | 说明 |
| :--- | :--- | :--- |
| `version` | `string` | 生效的 Sing-box 版本号（如 `'1.14.11'`） |
| `channel` | `'stable' \| 'testing'` | 生效的版本通道 |
| `semver` | [`SemverInfo`](ua.md#semverinfo-对象) | `version` 的结构化 SemVer 解析结果 |
| `target` | `'sing-box'` | 固定平台标识 |
| `ua` | [`SingBoxUa`](#singboxua-对象) | 实例化时解析的 Sing-box 专属 UA 信息 |

### 实例方法

#### `singbox.parseUa(uaStr?)`

- **签名**：`parseUa(uaStr?: string): SingBoxUa`
- 解析指定 UA 字符串（省略时使用实例化时的 UA）并返回 [`SingBoxUa`](#singboxua-对象)。

#### `singbox.parse(rawInput)`

将 Sing-box 原始配置或节点列表解析为 SubScript 内部规范节点数组（[`InternalNode[]`](../objects/internal-node.md)）。

- **签名**：`parse(rawInput: string | object | object[]): InternalNode[]`
- 支持传入：
  - 完整 Sing-box JSON 字符串或对象（自动合并提取 `outbounds` 与 `endpoints`）；
  - 出站/端点对象数组（如 `cfg.outbounds`）；
  - 单个出站/端点对象。
- 解析过程中，无法映射到通用模型字段的 Sing-box 专有字段会自动保留在节点的 `nodeMeta.anonymousOverrides['sing-box']` 中，确保再次生成时不丢失信息。

#### `singbox.produce(proxies, enableOrOpts?, legacyOpts?)`

将内部节点列表转换为 Sing-box 出站数组。

- **签名**：`produce(proxies: InternalNode[], enableOrOpts?: boolean | SingBoxProduceOptions, legacyOpts?: SingBoxProduceOptions): object[]`
- 若第二个参数传入布尔值（如 `produce(proxies, true)`），等价于 `{ enableOverride: true }`。

`SingBoxProduceOptions` 字段：

| 选项 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `enableOverride` | `boolean` | `false` | 是否应用平台专属覆写（节点匿名覆写 -> 节点命名覆写/覆写管线 -> 节点组覆写） |
| `includeEndpoints` | `boolean` | `false` | 仅对 `produce()` 有效；默认跳过 `wireguard`/`tailscale` 等 Endpoint，设为 `true` 时一并返回 |
| `allowCycleWarning` | `boolean` | `false` | 逻辑组存在循环引用时是否放行；默认 `false` 将直接抛出 `NODE_CYCLE_DETECTED` 异常 |

#### `singbox.produceSplit(proxies, enableOrOpts?, legacyOpts?)`

推荐用于生成完整 Sing-box 配置文件。自动将普通出站/逻辑组与 Endpoint 分离，并返回循环检测详情。

- **签名**：`produceSplit(proxies: InternalNode[], enableOrOpts?: boolean | SingBoxProduceOptions, legacyOpts?: SingBoxProduceOptions): { outbounds: object[], endpoints: object[], cycles: Array<{ ids: string[], names: string[] }> }`

### 转换执行管线顺序

每次调用 `produce()` 或 `produceSplit()` 时，每个节点严格按以下顺序处理：

1. **单节点脚本（`node`）**：在平台转换前对内部节点执行跨平台预处理（返回 `null` 可排除节点）。
2. **协议转换**：按目标 `version` 将内部节点转换为 Sing-box 原生 `outbound` 或 `endpoint` 对象，同时自动展开 `selector` / `urltest` 引用的节点组。
3. **平台覆写（当 `enableOverride: true`）**：按「节点匿名覆写 -> 节点命名覆写与覆写管线 -> 所属节点组覆写」依次执行（自动匹配 `target === 'sing-box'` 且满足 `versionRange`）。
4. **清理元数据**：自动剥离所有产出对象上的 `nodeMeta` 字段。

---

## `SingBoxUa` 对象

`singbox.ua`、`singbox.parseUa()` 及 `lib.ua.parseSingBox()` 返回的专属 UA 对象，兼容：

- **Sing-box >= 1.14 官方客户端**：`SFM (sing-box 1.14.0; language zh-Hans-CN)`、`SFI/1.14.0 (ios arm64e 18.3; sing-box 1.14.0; language zh-Hans-CN)`
- **Sing-box <= 1.13 旧版官方客户端**：`SFM/1.12.1 (Build 123; sing-box 1.12.1; language zh-Hans-CN)`、`SFA/1.12.1 (123; sing-box 1.12.1; language zh_CN)`
- **官方客户端裸前缀与直接核心 UA**：`SFM/1.14.0`、`sing-box/1.14.1`、`sing-box 1.14.1`

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `raw` | `string` | 原始 UA 字符串 |
| `matched` | `boolean` | 是否识别为 Sing-box 客户端 |
| `core` | `'sing-box'` | 固定值 |
| `client` | `string` | `'SFM'` / `'SFI'` / `'SFT'` / `'SFA'` / `'SFD'` / `'SFW'` / `'SFL'` / `'sing-box'` / `'unknown'` |
| `platform` | `string` | `'macos'` / `'ios'` / `'tvos'` / `'android'` / `'daemon'` / `'windows'` / `'linux'` / `'unknown'` |
| `SFM` / `SFI` / `SFT` / `SFA` / `SFD` / `SFW` / `SFL` | `boolean` | 对应 7 个官方图形/守护客户端的布尔标志（macOS / iOS / tvOS / Android / Daemon / Windows / Linux） |
| `language` | `string` | 客户端语言标签（如 `'zh-Hans-CN'`） |
| `isZhCN` / `isZhTW` / `isEnUS` / `isFa` / `isRu` | `boolean` | 常用语言快捷布尔标志 |
| `version` | [`SemverInfo`](ua.md#semverinfo-对象) | Sing-box 核心版本 |
| `appVersion` | [`SemverInfo`](ua.md#semverinfo-对象) | 客户端 App 外壳版本（带 `SFx/x.y.z` 前缀时填充） |
| `build` | `string` | 构建信息（如 `'123'` 或 `'ios arm64e 18.3'`） |
| `isLegacyUa` | `boolean` | 是否为 `< 1.14.0` 的旧版官方客户端 UA 格式 |

---

## 使用示例

```js
export async function produce({ lib, config, user, response }) {
  // 自动依据请求 UA 选择版本；非 Sing-box 请求回退到 1.14.11
  const singbox = lib.createSingBox();
  const proxies = user.proxies({ labels: 'disabled!=true' });

  const { outbounds, endpoints } = singbox.produceSplit(proxies, {
    enableOverride: Boolean(config.enable_override),
  });

  const result = {
    log: { level: singbox.ua.SFI ? 'warn' : 'info' },
    endpoints,
    outbounds: [
      ...outbounds,
      { type: 'direct', tag: 'direct' },
    ],
  };

  response
    .header('X-SingBox-Version', singbox.version)
    .type('application/json; charset=utf-8')
    .send(result);
}
```
