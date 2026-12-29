# 请求脚本 (`request`)

请求脚本（`scriptType: 'request'`）是订阅链接（`/sub/:token`）的核心执行单元，负责根据客户端请求信息、用户配置项与可用节点集合，组装并输出最终的客户端配置文件（如 Sing-box JSON、Mihomo YAML 或自定义文本）。

---

## 模块契约（ESM）

请求脚本采用标准 ESM 导出，包含**可选的 `configure`** 与**必需的 `produce`**：

```js
// 可选：声明暴露给前端 UI 和 URL/Header 控制的配置项
export const configure = ({ lib }) => ({
  enable_override: {
    defaultValue: false,
    name: '启用覆写',
    description: '生成节点时应用平台专属覆写',
    requestControl: {
      enabled: true,
      query: 'override',
      header: 'X-Sub-Override',
    },
  },
});

// 必需：处理请求并输出配置或向下一阶段传递数据
export async function produce({
  lib,
  config,
  user,
  secret,
  request,
  response,
  ua,
  prev,
  logger,
}) {
  // ...
}
```

---

## `configure({ lib })` 配置声明

`configure` 在保存脚本、打开订阅配置页以及执行请求前被调用（支持 `async`，沙箱内存上限 32MB，超时上限 10s），返回一个以字段名为键的配置 Schema 字典。

### 字段 Schema 属性

| 属性 | 类型 | 必填 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `type` | `'boolean' \| 'string' \| 'number' \| 'select'` | 否 | 由 `defaultValue` 自动推断，否则 `'string'` | 控件与值转换类型 |
| `defaultValue` | `boolean \| string \| number` | 否 | `boolean` 为 `false`，其余为 `''` | 未配置时的默认值 |
| `name` | `string` | 否 | 字段键名 | 前端配置页显示的字段标题 |
| `description` | `string` | 否 | `''` | 字段说明文案（支持受限 Markdown 链接；桌面端悬停 Tooltip，移动端展示为小字） |
| `options` | `Array<string \| { label, value }>` | 否 | `undefined` | 下拉枚举候选项 |
| `requestControl` | `RequestControlSpec` | 否 | `undefined` | 允许客户端在请求时动态覆写该配置项 |

### `requestControl` 与参数优先级

```js
requestControl: {
  enabled: true,
  query: 'override',        // 匹配 ?override=true
  header: 'X-Sub-Override', // 匹配请求头 X-Sub-Override（不区分大小写）
}
```

每个配置项的最终值按以下优先级从低到高依次覆盖（并自动按 `type` 转换类型）：

1. `defaultValue`（脚本默认值）
2. 用户在 SubScript 订阅配置界面保存的值
3. `requestControl.query`（URL Query 参数，仅当 `requestControl.enabled === true`）
4. `requestControl.header`（HTTP Header，最高优先级，仅当 `requestControl.enabled === true`）

!!! note "布尔值自动解析规则"
    当字段类型为 `boolean` 时，来自 Query / Header 的字符串 `'true'`、`'1'`、`'yes'`、`'on'`（不区分大小写）会被解析为 `true`，其余非空字符串解析为 `false`。

---

## `produce(ctx)` 入参详解

| 参数 | 类型 | 说明 |
| :--- | :--- | :--- |
| `lib` | `Lib` | 完整的纯标准库，详见 [`lib` 概览](../../lib/index.md) |
| `config` | `Record<string, any>` | 当前脚本经 `configure` + 用户保存值 + `requestControl` 合并后的生效配置对象 |
| `user` | [`UserContext`](../../objects/runtime-context.md#user) | 当前用户标识与可见节点查询（`user.id()`、`user.proxies()`） |
| `secret` | [`SecretContext`](../../objects/runtime-context.md#secret) | 读取当前权限范围内的加密变量（`secret.get()`） |
| `request` | [`RequestSnapshot`](../../objects/request.md) | Fastify 对齐的请求快照（`ip`、`headers`、`query`、`ua` 等） |
| `response` | [`ResponseWriter`](../../objects/response.md#请求脚本的-response-对象) | Fastify 对齐的链式响应写入器（`code`/`header`/`type`/`send`/`write`/`redirect`） |
| `ua` | [`UaInfo`](../../lib/ua.md#通用-uainfo-对象) | 预解析的通用 User-Agent 对象（等价于 `request.ua`） |
| `prev` | `Record<string, any>` | 多脚本管线中前面所有脚本返回对象的深合并累积结果（首个脚本为 `{}`） |
| `logger` | [`LoggerContext`](../../objects/runtime-context.md#logger) | 结构化调试/审计日志（`info`/`warn`/`error`/`debug`） |

---

## 多脚本管线与返回值约定

一条 `request` 类型的 Pipeline 可以串联多个管理员脚本与用户私有脚本，按顺序依次 `await` 执行。

### 返回值契约

`produce()` 的返回值严格按类型处理：

| 返回值类型 | 管线行为 |
| :--- | :--- |
| **普通对象**（如 `{ nodes, regionStats }`） | 通过 `deepMerge(prev, returned)` 深度合并进下游的 `prev`，并**继续**执行后续脚本 |
| **`undefined`**（无 `return` 语句）或 `{}` | 不新增 `prev` 字段，**继续**执行后续脚本 |
| **`null`** | **立即终止管线**，跳过所有尚未执行的下游脚本 |
| **其他任意类型**（`string`、`number`、`boolean`、`Array` 等） | **抛出错误**（HTTP 请求报错），防止误把响应体当成返回值而忘记调用 `response.send()` / `response.write()` |

### 响应合并与自动短路

- **累加与覆盖**：多次调用 `response.write(...)` 会在单个脚本内及跨脚本间持续拼接；调用 `response.send(...)` 会覆盖此前所有已写入的片段。
- **HTTP 错误短路**：若任意脚本将 `response.statusCode` 设为 `>= 400`，管线会在该脚本返回后立即停止执行后续脚本。
- **默认 JSON 回退**：若整条管线结束时没有任何脚本调用过 `response.write()`、`response.send()` 或 `response.redirect()`，SubScript 自动以 `application/json; charset=utf-8` 输出最终累积的 `prev` 对象。
- **配置隔离**：同一管线内多个脚本若声明了同名 `configure` 键，持久化配置按脚本 ID 独立隔离，互不覆盖。

---

## 执行前自动准备流程

在首个请求脚本启动前，后端会自动完成以下前置准备（单次请求共享）：

1. 按需解析当前用户有权访问的上游订阅源（命中加密缓存则直接复用；单个订阅源失败仅记录警告，不阻断整体请求）。
2. 预加载所有节点绑定的[单节点脚本](../node/index.md)（在脚本调用 `singbox.produce()` / `mihomo.produce()` 时自动执行）。
3. 展开节点组的手动成员、订阅源成员与标签选择器，并执行各节点组的[节点组筛选脚本](../node-group/index.md)。
4. 解析引用的远程[平台覆写](../override/index.md)资源。
