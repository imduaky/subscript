# SubScript 脚本 API 参考

SubScript 提供基于 V8 隔离沙箱（`isolated-vm`）的可编程代理订阅与配置管线。通过标准化的 `lib` 工具库与 5 种明确划分的脚本类型，你可以在不触碰宿主服务器环境的前提下，完成订阅拉取解析、节点筛选改写、DNS/GeoIP 增强、以及面向 Sing-box / Mihomo 的多版本配置生成。

- **GitHub 仓库**：[https://github.com/imduaky/subscript](https://github.com/imduaky/subscript)
- **在线前端**：[https://sub.duaky.com](https://sub.duaky.com)

---

## 沙箱运行环境

所有用户脚本均在独立的 `isolated-vm` V8 Isolate 中运行，每次执行都会创建全新上下文并在结束、出错或超时后立即销毁：

| 特性 | 默认行为与限制 |
| :--- | :--- |
| **宿主隔离** | 严禁访问 Node.js 内置模块（如 `fs`、`net`、`child_process`、`process`）及宿主文件系统。 |
| **ESM 规范** | 使用标准 ESM `export` 导出入口函数；**禁止使用任何 `import` 语句**，所有能力通过注入参数 `lib` 与上下文对象提供。 |
| **内存上限** | 默认 `64 MB`（`configure()` 阶段为 `32 MB`），后端可通过 `SUBSCRIPT_SANDBOX_MEMORY_MB` 调整。 |
| **执行超时** | 请求脚本默认 `30000 ms`，订阅源脚本默认 `20000 ms`，节点组脚本默认 `15000 ms`，预览/配置检测默认 `5000–10000 ms`；可通过 `SUBSCRIPT_SANDBOX_TIMEOUT_MS` 调整。 |
| **租户与网络安全** | 仅允许访问当前用户自身及经 `UserGroup` 授权的资源；外网请求内置 SSRF 防护，非 GitHub 的通用 HTTP 请求必须显式调用 `.trust()`。 |
| **安全审计** | 可按需开启安全审计模式，记录脚本日志（`logger`）、敏感能力调用及外网访问 URL。 |

!!! warning "关于 `import` 语句的限制"
    沙箱内的 ESM 转换器会显式拦截所有 `import ... from '...'` 语句并抛出错误。请直接使用传入的 `lib`（如 `lib.yaml`、`lib.ip`、`lib.region`、`lib.crypto`、`lib.createResolver` 等）。

### 统一函数签名约定

SubScript 终端用户 API 遵循统一的调用约定：

- **有主输入参数**：`func(primaryInput, { optionalParams })`
- **无主输入参数**：`func({ optionalParams })`
- **标准库与运行时上下文分离**：
  - 纯工具库 `lib`（全小写驼峰命名）传入**所有**脚本类型（含 `configure`、`produce`、`subscribe`、`node_group`、`node`、`override`）。
  - 与当前请求/租户绑定的运行时上下文（[`user`](objects/runtime-context.md#user)、[`secret`](objects/runtime-context.md#secret)、[`logger`](objects/runtime-context.md#logger)）作为顶层参数传入。

---

## 脚本类型速查表

SubScript 的脚本库与管线（Pipeline）严格划分为 5 种互斥类型：

| 脚本类型 | `scriptType` | 入口导出签名 | 核心用途 | 返回值约定 | 文档入口 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **请求脚本** | `request` | `export const configure = ({ lib }) => ({...})`<br>`export async function produce({ lib, config, user, secret, request, response, ua, prev, logger })` | 响应订阅链接 HTTP 请求，组装并输出最终客户端配置 | 普通对象（深合并到下游 `prev`）、`undefined`（继续）、`null`（立即终止管线）；其他类型报错 | [请求脚本规范](scripts/request/index.md) |
| **订阅源脚本** | `subscribe` | `export default async function (content, { lib, platform, format, response, subscription, request, ua, user, secret, logger })` | 解析上游订阅原始内容，清洗、打标签并输出内部节点 | 节点数组、`{ nodes }`、原始文本字符串、`undefined`（保持原样）、`null`（返回空节点列表） | [订阅源脚本规范](scripts/subscribe/index.md) |
| **节点组筛选脚本** | `node_group` | `export default async function (nodes, { group, lib, secret, logger })` | 在节点组展开成员时动态过滤或调整节点列表 | 节点数组（支持 `null`/`false` 剔除、`true` 保留原节点）、`undefined`（不变）、`null`（清空） | [节点组筛选脚本](scripts/node-group/index.md) |
| **单节点脚本** | `node` | `export default function (node, { lib, targetPlatform, target, version, labels, secret, logger })` | 跨平台节点转换，在平台转换与覆写**之前**执行 | 修改后的内部节点对象、`undefined`（不变）、`null`（排除该节点） | [单节点脚本](scripts/node/index.md) |
| **平台覆写脚本** | `override` | `export default function (node, { rawNode, lib, targetPlatform, target, version, labels, secret, logger })` | 针对特定平台（`sing-box` / `mihomo`）转换结果执行专有修改 | 替换对象、`undefined`（保留对 `node` 的原地修改）、`null`（排除该节点） | [平台覆写脚本](scripts/override/index.md) |

!!! note "同步与异步支持"
    - `request`、`subscribe`、`node_group` 与 `configure` 均支持 `async` 异步函数（可使用 `await` 调用 DNS、缓存、HTTP 拉取器等）。
    - 在 `produce()` / `produceSplit()` 内部执行链中，**单节点脚本（`node`）与 JS 平台覆写（`override`）以同步方式运行**，请勿在这些脚本中使用 `async` / `await`（预览接口虽兼容 `await`，但实际 `produce()` 阶段要求同步返回对象）。

---

## 快速导航

<div class="grid cards" markdown>

- **标准库 (`lib`)**
  - [概览与基础工具](lib/index.md) — `uuid`、`base64`、`deepMerge`、`semver`、`label`、`search`、`parseNodes`、`detectCycles`、`evalScript`
  - [DNS 解析 (`createResolver`)](lib/resolver.md) — UDP / TCP / DoH / DoT、ECS 子网、内置 TTL 缓存
  - [IP 与 GeoIP (`lib.ip`)](lib/ip.md) — IPv4/IPv6、CIDR 运算、私有地址判断、IPinfo Lite MMDB 查询
  - [国家与地区 (`lib.region`)](lib/region.md) — ISO 3166-1 转换、国旗、中英文名、节点名地区识别
  - [YAML (`lib.yaml`)](lib/yaml.md) & [JSONC (`lib.jsonc`)](lib/jsonc.md) — 配置序列化与带注释 JSON 解析
  - [加密 (`lib.crypto`)](lib/crypto.md) & [URL (`lib.url`)](lib/url.md) & [UA (`lib.ua`)](lib/ua.md)
  - [Sing-box 转换器](lib/sing-box.md) & [Mihomo 转换器](lib/mihomo.md)
  - [远程拉取 (`Fetchers`)](lib/fetchers.md) & [缓存 (`cache` / `createCache`)](lib/cache.md)

- **共享数据与上下文对象**
  - [内部节点 (`InternalNode` & `NodeMeta`)](objects/internal-node.md)
  - [请求对象 (`request`)](objects/request.md) — Fastify 对齐字段与 `SUBSCRIPT_TRUST_PROXY`
  - [响应对象 (`response`)](objects/response.md) — 请求脚本链式响应与订阅源上游响应
  - [运行时上下文 (`user` / `secret` / `logger`)](objects/runtime-context.md)

- **按脚本类型开发指南**
  - [请求脚本 (`request`)](scripts/request/index.md) & [实战示例](scripts/request/examples.md)
  - [订阅源脚本 (`subscribe`)](scripts/subscribe/index.md) & [实战示例](scripts/subscribe/examples.md)
  - [节点组筛选脚本 (`node_group`)](scripts/node-group/index.md)
  - [单节点脚本 (`node`)](scripts/node/index.md)
  - [平台覆写脚本 (`override`)](scripts/override/index.md)

</div>
