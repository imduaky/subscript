# 订阅源解析脚本 (`subscribe`)

订阅源脚本（`scriptType: 'subscribe'`）用于处理上游订阅源（`subscription_sources`）拉取或手动输入的原始内容，将其清洗、解析、打标签并转换为 SubScript 内部节点列表。未绑定脚本（`mode: 'none'`）时，SubScript 会按订阅源锁定的格式（`mihomo` / `sing-box` / `uri` / `internal`）自动执行内置解析。

---

## 入口签名与入参

```js
export default async function (
  content,
  { lib, platform, format, response, subscription, request, ua, user, secret, logger },
) {
  // ...
}
```

### 主参数 `content`

- 单脚本或 `subscribe` 管线第一步：`content` 为订阅源保存的原始文本字符串（`string`）。
- `subscribe` 管线后续步骤：若前一步返回了节点数组，则 `content` 为前一步产出的 `InternalNode[]`；若前一步返回了文本字符串，则 `content` 为处理后的新字符串。

### 上下文参数

| 参数 | 类型 | 说明 |
| :--- | :--- | :--- |
| `lib` | `Lib` | 完整标准库（`lib.yaml`、`lib.jsonc`、`lib.region`、`lib.ip`、`lib.createMihomo`、`lib.createSingBox`、`lib.createResolver` 等） |
| `platform` | `string` | 订阅源锁定格式（`'mihomo'` / `'sing-box'` / `'uri'` / `'internal'` / `''`） |
| `format` | `string` | 同 `platform` 的语义别名 |
| `response` | [`UpstreamResponse \| null`](../../objects/response.md#订阅源脚本的上游拉取-response-对象) | 最近一次上游拉取的 HTTP 响应元数据（含 `status`、`url`、`headers` 等）；手动输入模式下为 `null` |
| `subscription` | `SubscriptionInfo` | 当前订阅源元数据（见下表） |
| `request` | [`RequestSnapshot`](../../objects/request.md) | 触发本次解析的客户端请求快照 |
| `ua` | [`UaInfo`](../../lib/ua.md#通用-uainfo-对象) | 当前请求解析后的 UA 对象 |
| `user` | [`UserContext`](../../objects/runtime-context.md#user) | 当前执行用户上下文 |
| `secret` | [`SecretContext`](../../objects/runtime-context.md#secret) | 读取加密 Secret |
| `logger` | [`LoggerContext`](../../objects/runtime-context.md#logger) | 调试与审计日志 |

#### `subscription` 对象字段

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `string` | 订阅源唯一 ID |
| `name` | `string` | 订阅源名称 |
| `mode` | `'auto' \| 'manual_fetch' \| 'manual_input'` | 订阅源更新模式 |
| `format` | `string` | 锁定的源格式 |
| `labels` | `Record<string, string>` | 配置在订阅源上的默认标签（会自动继承到产出的每个节点） |
| `lastFetchedAt` | `number \| null` | 最近一次拉取时间戳（毫秒） |
| `contentUpdatedAt` | `number \| null` | 原始内容最近更新时间戳（毫秒） |

---

## 返回值约定与归一化规则

| 返回值类型 | 处理方式 |
| :--- | :--- |
| **`InternalNode[]` 数组** | 过滤非对象项后执行校验与归一化，作为最终节点产出（或在管线中传给下一步） |
| **`{ nodes: InternalNode[] }`** | 与直接返回节点数组等价 |
| **`string`（文本字符串）** | 管线中继续传给下一步；若为最后一步则交由内置解析器按 `format` 自动解析 |
| **`undefined`** | 保持当前载荷不变（若整条管线结束仍为字符串，交由内置解析器解析） |
| **`null`** | 返回空节点列表 `[]` |
| **其他类型** | 抛出错误 |

### 输出节点自动归一化

脚本返回的每个节点都会经过后端统一归一化处理：

1. **标签继承与字符串化**：自动合并订阅源默认标签与节点自身标签（`{ ...source.labels, ...node.labels }`，节点自身同名键优先），并将非字符串原始值自动转为字符串进行 K8s 标签校验。
2. **命名空间化安全 ID**：为防止不可信订阅源脚本伪造手动节点的数据库 UUID，所有产出节点的 ID 都会强制加上前缀 `subnode:<sourceId>:`（例如 `subnode:src_01:0` 或 `subnode:src_01:<customId>`）。
3. **归属标记**：自动填充 `nodeMeta.subscriptionId`、`nodeMeta.subscriptionName` 与 `nodeMeta.isPrivate`。
4. **单节点校验隔离**：单个非法节点仅产生一条 `warning` 并跳过，不会导致整份订阅全部失败。

---

## 按需执行与加密缓存机制

订阅源脚本在**订阅请求或实时预览时按需执行**（而非后台定时拉取时执行），从而允许脚本访问实时的 `request` / `ua` / `user` 上下文。

为兼顾性能与数据安全，解析后的节点结果默认使用 **AES-256-GCM 加密缓存**在数据库中（受订阅源 `cacheEnabled` 与 `cacheTtl` 控制，最小 TTL `10` 秒，默认 `300` 秒）：

- **缓存键维度**：`source.id` + 用户作用域（有脚本时按 `u:<userId>` 隔离防跨用户泄露，无脚本内置解析时可共享）+ `contentHash` + `format` + `scriptFingerprint`（脚本源码 SHA-256 指纹）+ `uaKey` + `queryKey`。
- **自动失效**：当上游拉取到新内容、修改脚本代码或切换源格式时，缓存键自动变化或被主动清理，无需手动刷新。
