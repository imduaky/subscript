# 运行时上下文 (`user` / `secret` / `logger`)

为了将纯工具标准库 `lib` 与当前请求/租户状态清晰隔离，与执行身份相关的运行时能力通过顶层参数 `user`、`secret` 和 `logger` 注入脚本。

### 各脚本类型可用矩阵

| 上下文对象 | `request` (`produce`) | `subscribe` | `node_group` | `node` | `override` (JS) | `configure` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `user` | 可用 | 可用 | — | — | — | — |
| `secret` | 可用 | 可用 | 可用 | 可用 | 可用 | — |
| `logger` | 可用 | 可用 | 可用 | 可用 | 可用 | — |

---

## `user`

用于访问当前订阅所属用户（或调试身份）的标识及可见节点集合。所有调用均受严格的租户权限隔离控制。

### `user.id()`

- **签名**：`user.id(): string`
- **说明**：返回当前用户的唯一 ID 字符串，并记录安全审计权限 `user.id`。

### `user.proxies(opts?)`

- **签名**：`user.proxies(opts?: UserProxiesOptions): InternalNode[]`
- **说明**：查询当前用户有权访问的所有节点（包含：通过 `UserGroup` 授权继承的全局节点、用户自建的私有节点、以及来自有权访问的上游订阅源的动态解析节点），返回 [`InternalNode[]`](internal-node.md) 数组，并记录安全审计权限 `user.proxies`。

| 选项 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `includePrivate` | `boolean` | `true` | 是否包含用户的私有节点；设为 `false` 时仅返回全局节点 |
| `type` | `string` | — | 按协议类型精确筛选（不区分大小写，如 `'vless'`、`'hysteria2'`） |
| `labels` | `string \| Record<string, string>` | — | 使用 [`lib.label`](../lib/index.md#liblabel) 选择器语法筛选节点（如 `'(region=HK \|\| region=SG) && disabled!=true'`） |
| `query` | `string` | — | 使用 [`lib.search`](../lib/index.md#libsearch) 统一搜索语法（全文 + 标签表达式）筛选节点 |

多个筛选条件同时传入时按逻辑 **AND** 叠加生效。

```js
// 仅获取启用的香港或新加坡 VLESS 节点（不含私有节点）
const nodes = user.proxies({
  includePrivate: false,
  type: 'vless',
  labels: '(region=HK || region=SG) && disabled!=true',
});

// 结合全文关键词与标签查询
const iplcNodes = user.proxies({
  query: 'IPLC region=HK',
});
```

---

## `secret`

用于安全读取存储在 SubScript 数据库加密层（AES-256-GCM）中的敏感变量（如第三方 API Token、Webhook 密钥、私有节点附加密码等），避免将密钥硬编码在脚本源码中。

### `secret.get(key, opts?)`

- **签名**：`secret.get(key: string, opts?: { fallback?: any }): string | any`
- **返回值**：若存在且有权访问则返回解密后的明文字符串；否则返回 `opts.fallback`（未提供时返回 `null`）。
- **权限与作用域**：
  - 每次读取均记录安全审计 `secret.get:<key>`。
  - **全局 Secret**：仅当当前脚本属于全局脚本（`ownerId === null`）或执行者为 `owner`（管理员）时允许读取。
  - **私有 Secret**：普通用户编写的私有脚本只能读取自己名下的私有 Secret，无法越权读取全局或其他用户的 Secret。

```js
const apiToken = secret.get('RULESET_TOKEN');
if (!apiToken) {
  logger.warn('未配置 RULESET_TOKEN，跳过私有规则集拉取');
}

const mirrorBase = secret.get('TEMPLATE_MIRROR', {
  fallback: 'https://raw.githubusercontent.com',
});
```

---

## `logger`

将结构化日志写入当前执行的安全审计与调试日志流（在订阅链接 Debug 调试页、单节点/覆写实时预览界面中直接展示），便于排查脚本运行状态。

| 方法 | 签名 | 日志级别 |
| :--- | :--- | :--- |
| `logger.debug` | `(...args: any[]) => void` | `'debug'` |
| `logger.info` | `(...args: any[]) => void` | `'info'` |
| `logger.warn` | `(...args: any[]) => void` | `'warn'` |
| `logger.error` | `(...args: any[]) => void` | `'error'` |

- 传入多个参数时，字符串直接拼接，对象或数组自动 `JSON.stringify()` 后以空格连接。
- 仅在开启审计或预览调试时持久化收集日志条目，不会在生产静默请求下产生额外磁盘开销。

```js
logger.info('当前请求客户端:', ua.client, ua.versionString);
logger.debug('生效配置参数:', config);
logger.warn('过滤后剩余节点数较少:', proxies.length);
```
