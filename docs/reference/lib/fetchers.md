# 远程拉取 (`lib.createHttpFetcher` & `lib.createGithubFetcher`)

SubScript 沙箱禁用直接网络套接字，所有脚本发起的外部 HTTP(S) 拉取必须通过宿主桥接的 Fetcher 工厂，并受到严格的 **SSRF 防护**、**响应体大小上限**以及 **显式信任声明（`.trust()`）** 约束。

---

## 通用 HTTP 拉取器：`lib.createHttpFetcher(opts?)`

- **签名**：`lib.createHttpFetcher(opts?: { timeout?: number }): HttpFetcher`
- `opts.timeout`：默认单次请求超时毫秒数，默认 `15000` ms（实际会被限制在沙箱超时与宿主 `25000` ms 上限内）。

### `HttpFetcher` 入口方法

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `fetcher.get` | `(url?: string) => HttpRequestBuilder` | 创建 `GET` 请求构建器 |
| `fetcher.post` | `(url?: string) => HttpRequestBuilder` | 创建 `POST` 请求构建器 |
| `fetcher.request` | `(method: string, url?: string) => HttpRequestBuilder` | 创建自定义 HTTP 方法（自动转大写）请求构建器 |

### `HttpRequestBuilder` 链式对象

所有配置方法均返回构建器自身以支持链式调用，最终通过 `.ret()` 发起异步请求：

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `.url(u)` | `(u: string) => HttpRequestBuilder` | 设置或覆盖目标 URL |
| `.header(k, v)` | `(k: string, v: string) => HttpRequestBuilder` | 添加/覆盖单个请求头 |
| `.headers(obj)` | `(obj: Record<string, string>) => HttpRequestBuilder` | 批量合并请求头 |
| `.body(b)` | `(b: string \| object) => HttpRequestBuilder` | 设置请求体（非字符串自动 `JSON.stringify`；`GET`/`HEAD` 请求不发送请求体） |
| `.timeout(ms)` | `(ms: number) => HttpRequestBuilder` | 覆盖本次请求超时毫秒数 |
| `.trust()` | `() => HttpRequestBuilder` | **必需调用**：显式声明脚本作者知情并信任该外部地址；**未调用 `.trust()` 会直接抛出异常拒绝请求** |
| `.ret()` | `() => Promise<string>` | 执行请求并返回 UTF-8 响应文本；HTTP 非 2xx 时抛出错误 |

!!! warning "强制 `.trust()` 约束"
    调用 `lib.createHttpFetcher()` 时，若链式调用中遗漏了 `.trust()`，宿主会直接拦截并抛出错误：
    `Untrusted external HTTP request blocked: call .trust() explicitly in createHttpFetcher() chain to confirm trust.`

### 示例

```js
const http = lib.createHttpFetcher({ timeout: 10000 });

const templateText = await http
  .get('https://example.com/templates/sing-box.jsonc')
  .header('Accept', 'application/json')
  .trust()
  .ret();

const tpl = lib.jsonc.parse(templateText);
```

发送 POST JSON 请求：

```js
const raw = await lib
  .createHttpFetcher()
  .post('https://api.example.com/v1/filter')
  .headers({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${secret.get('API_TOKEN')}`,
  })
  .body({ region: 'HK' })
  .timeout(8000)
  .trust()
  .ret();
```

---

## GitHub 原始文件拉取器：`lib.createGithubFetcher(opts?)`

专用于从 `https://raw.githubusercontent.com/<user>/<repo>/<ref>/<file>` 拉取配置模板、规则集或辅助脚本。由于目标域名已锁定为 GitHub Raw 内容服务，**无需调用 `.trust()`**。

- **签名**：`lib.createGithubFetcher(opts?: { timeout?: number }): GithubFetcher`
- 唯一入口方法：`fetcher.get(): GithubRequestBuilder`

### `GithubRequestBuilder` 链式对象

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `.user(u)` | `(u: string) => GithubRequestBuilder` | GitHub 用户名或组织名（必填） |
| `.repo(r)` | `(r: string) => GithubRequestBuilder` | 仓库名（必填） |
| `.branch(b)` | `(b: string) => GithubRequestBuilder` | 分支名（默认 `'main'`；与 `tag`/`hash` 共用 `ref` 字段） |
| `.tag(t)` | `(t: string) => GithubRequestBuilder` | Tag 名称 |
| `.hash(h)` | `(h: string) => GithubRequestBuilder` | Commit Hash（推荐生产模板固定 Commit 防止上游意外变更） |
| `.file(f)` | `(f: string) => GithubRequestBuilder` | 仓库内相对文件路径（自动剥离前导 `/`，禁止包含 `..`） |
| `.timeout(ms)` | `(ms: number) => GithubRequestBuilder` | 覆盖本次请求超时毫秒数 |
| `.ret()` | `() => Promise<string>` | 执行请求并返回文件纯文本；HTTP 非 2xx 时抛出错误 |

### 示例

```js
const gh = lib.createGithubFetcher({ timeout: 12000 });

const raw = await gh
  .get()
  .user('SagerNet')
  .repo('sing-box')
  .branch('main')
  .file('release/config/config.json')
  .ret();
```

---

## 安全与 SSRF 防护规范

`createHttpFetcher()` 与 `createGithubFetcher()` 均经过宿主 `safeFetchText()` 防护管道：

| 防护项 | 规则 |
| :--- | :--- |
| **协议限制** | 仅允许 `http:` 与 `https:` 协议。 |
| **主机名与 DNS SSRF 校验** | 拦截 `localhost`、`*.localhost`、`*.local`、`*.internal` 以及所有私网/保留 IPv4/IPv6 段（含云元数据 `169.254.169.254`）；域名会在发起请求前解析全部 A/AAAA 记录并逐一校验。 |
| **重定向安全** | 最多允许 **3 跳** HTTP 重定向，且**每一跳都重新执行完整 SSRF 校验**；跨源重定向时自动剥离 `Authorization`、`Cookie`、`Proxy-Authorization` 请求头；`301`/`302`/`303` 重定向自动将非 `GET`/`HEAD` 降级为 `GET` 并清空请求体。 |
| **响应体积上限** | 流式读取并严格限制单次响应体不超过 **2 MiB**，超限立即中止下载并报错。 |
| **安全审计** | 开启安全审计后，会自动记录权限（`network.http.trusted` 或 `network.github`）及完整访问历史（含最终 URL 与 HTTP 状态码）。 |

!!! tip "配合缓存避免重复外网拉取"
    订阅请求往往高频触发，建议将 Fetcher 的 `.ret()` 放进 [`lib.createCache()`](cache.md) 的 `loader` 回调中，避免每次客户端更新订阅都重新请求外部站点。
