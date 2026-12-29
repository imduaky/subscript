# DNS 解析 (`lib.createResolver`)

`lib.createResolver(address, opts?)` 用于创建面向公网或受控 DNS 服务器的解析器实例，支持 **UDP**、**TCP**、**DoH (DNS-over-HTTPS)** 和 **DoT (DNS-over-TLS)** 四种传输协议，并内置 **EDNS Client Subnet (ECS / RFC 7871)**、**SSRF 防护**与 **TTL 缓存**。

---

## 创建解析器：`lib.createResolver(address, opts?)`

### 参数说明

| 参数 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `address` | `string` | 是 | DNS 服务器地址，支持带协议前缀的 URL 或纯 `host[:port]`（见下表） |
| `opts` | `ResolverOptions` | 否 | 解析器默认配置 |

### 支持的协议与地址格式

| 协议 | `opts.type` | 支持的 URL Scheme | 默认端口 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| **UDP** | `'udp'`（默认） | `udp://` | `53` | `'1.1.1.1'`、`'8.8.8.8:53'`、`'udp://[2606:4700:4700::1111]:53'` |
| **TCP** | `'tcp'` | `tcp://` | `53` | `'tcp://8.8.8.8'`、`'8.8.8.8'` + `{ type: 'tcp' }` |
| **DoH** | `'doh'` | `https://`、`doh://` | `443` | `'https://dns.google/dns-query'`、`'doh://1.1.1.1/dns-query'`、`'dns.alidns.com/dns-query'` + `{ type: 'doh' }` |
| **DoT** | `'dot'` | `dot://`、`tls://` | `853` | `'tls://dns.google'`、`'dot://1.1.1.1:853'` + `{ servername: 'cloudflare-dns.com' }` |

!!! warning "协议冲突校验"
    如果 `address` 已包含 URL Scheme（如 `https://...`），同时又传入了与 Scheme 不一致的 `opts.type`（如 `{ type: 'udp' }`），`createResolver()` 会立即抛出错误。路径（`/dns-query` 等）仅允许用于 DoH 解析器。

### `ResolverOptions` 配置项

| 字段 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `type` | `'udp' \| 'tcp' \| 'doh' \| 'dot'` | 无 Scheme 时默认 `'udp'` | 显式指定协议类型 |
| `timeout` | `number` | `5000` | 单次查询超时时间（毫秒），会被限制在 `100`–`15000` ms 之间 |
| `subnet` | `string` | `''`（不发送 ECS） | 默认 EDNS Client Subnet（ECS），如 `'223.5.5.0/24'`、`'223.5.5.5'` 或 `'2400:3200::/56'` |
| `path` | `string` | `'/dns-query'` | DoH 请求路径（优先级高于 URL 中的 path，仅 `doh` 有效） |
| `servername` | `string` | 非 IP 主机名本身 | DoT 的 TLS SNI 主机名（遵循 RFC 6066，若为 IP 字面量则不发送 SNI） |
| `headers` | `Record<string, string>` | `{}` | DoH 附加 HTTP 请求头（`content-type` 与 `accept` 固定为 `application/dns-message`） |
| `cache` | `boolean` | `true` | 是否启用解析器内置的 TTL 内存缓存 |

#### ECS (`subnet`) 规则

- 传入不带掩码的 IPv4 地址（如 `'1.2.3.4'`）时，自动采用 `/24` 前缀；IPv6 地址（如 `'2001:db8::1'`）自动采用 `/56` 前缀。
- 创建解析器或发起查询时会**立即校验**格式并按 RFC 7871 清零主机位（如 `'1.2.3.4/24'` 会被规范化为 `'1.2.3.0/24'`）。

---

## `Resolver` 实例对象

`lib.createResolver()` 返回一个 `Resolver` 对象，包含只读配置属性和三个异步解析方法。

### 实例属性

| 属性 | 类型 | 说明 |
| :--- | :--- | :--- |
| `type` | `'udp' \| 'tcp' \| 'doh' \| 'dot'` | 生效的传输协议 |
| `host` | `string` | 解析后的 DNS 服务器主机名或 IP |
| `port` | `number` | 生效端口 |
| `path` | `string` | DoH 路径（非 DoH 时为空字符串 `""`） |
| `timeout` | `number` | 默认超时毫秒数 |
| `subnet` | `string` | 默认 ECS 子网（未设置时为 `""`） |
| `cache` | `boolean` | 默认是否启用内置缓存 |

### 实例方法

| 方法 | 签名 | 返回值说明 |
| :--- | :--- | :--- |
| `resolver.r` | `(domain: string, queryOpts?: DnsQueryOptions) => Promise<string[]>` | 类似系统 `getaddrinfo`：并发查询 `A` 与 `AAAA`，返回去重后的扁平 IP 地址数组（先 IPv4 后 IPv6）；允许其中一个地址族失败而返回另一族结果，仅在两者均失败时抛错 |
| `resolver.rA` | `(domain: string, queryOpts?: DnsQueryOptions) => Promise<DnsResponse>` | 仅查询 IPv4 `A` 记录，返回完整的单次 DNS 响应对象（含 `ttl`、`rcode`、`authorized`、`cached`） |
| `resolver.rAAAA` | `(domain: string, queryOpts?: DnsQueryOptions) => Promise<DnsResponse>` | 仅查询 IPv6 `AAAA` 记录，返回完整的单次 DNS 响应对象 |

!!! info "为什么 `r()` 返回 `string[]`，而 `rA()` / `rAAAA()` 返回 `DnsResponse`？"
    同时查询 `A` 与 `AAAA` 时，两次查询的 `rcode`、`authorized`、`cached` 与 `ttl` 可能互不相同。让 `rA()` 和 `rAAAA()` 各自严格对应一次 DNS 报文响应，可以保证元数据 1:1 准确无歧义；而只需要快速拿到可用 IP 列表时，直接 `await resolver.r(domain)` 即可像 `getaddrinfo` 一样获得扁平的 IP 字符串数组。

#### `DnsQueryOptions`（单次查询覆盖项）

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `subnet` | `string \| null` | 覆盖本次查询的 ECS 子网；传入 `''` 或 `null` 可临时关闭实例默认的 ECS |
| `timeout` | `number` | 覆盖本次查询的超时时间（`100`–`15000` ms） |
| `cache` | `boolean` | 覆盖本次查询是否读写内置缓存 |

!!! tip "IP 字面量快速路径"
    若 `domain` 本身已是合法 IPv4 或 IPv6 字面量，解析器**不会发起任何网络 I/O**：
    - `resolver.r('1.2.3.4')` 直接返回 `['1.2.3.4']`。
    - `resolver.rA('1.2.3.4')` 返回含单条 `A` 记录（`ttl: 0`、`cached: false`、`rcode: 'NOERROR'`）的 `DnsResponse`；`resolver.rAAAA('1.2.3.4')` 返回 `answer: []`。

---

## `DnsResponse` 返回结构（`rA` / `rAAAA`）

### `DnsResponse`

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `question` | `DnsQuestionRecord[]` | 本次查询的问题列表 |
| `answer` | `DnsAnswerRecord[]` | 去重后的应答记录列表（仅保留匹配的 `A` 或 `AAAA` 记录；非 `NOERROR` 时为空数组） |
| `authorized` | `boolean` | 是否带有权威应答标志（DNS AA 标志位） |
| `rcode` | `string` | 大写 DNS 响应码，如 `'NOERROR'`、`'NXDOMAIN'`、`'SERVFAIL'`、`'REFUSED'` |
| `cached` | `boolean` | 本次结果是否命中内置 TTL 缓存 |

### `DnsQuestionRecord`

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `name` | `string` | 查询的域名 |
| `type` | `'A' \| 'AAAA'` | 查询记录类型 |

### `DnsAnswerRecord`

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `question` | `string` | 应答记录对应的域名（若存在 CNAME 链可能为规范名） |
| `type` | `'A' \| 'AAAA'` | 记录类型 |
| `content` | `string` | 解析得到的 IPv4 或 IPv6 地址字符串 |
| `ttl` | `number` | 记录生存时间（秒）；命中缓存时为当前剩余有效秒数（最小为 `1`） |

---

## 内置缓存与安全策略

### 内置 TTL 缓存

- 解析器宿主侧维护一个最多 **2000 条**的 LRU 内存缓存。
- 缓存键由 `协议 | 主机 | 端口 | 路径 | 记录类型 | 小写域名 | 规范化ECS` 共同决定，因此不同 ECS 子网的解析结果严格隔离。
- 仅当 `answer` 非空且最小 `ttl > 0` 时写入缓存，过期时间取应答列表中所有记录的**最小 TTL**。
- 如需自定义持久化缓存策略（例如结合 SQLite 跨进程保存或加长最低缓存时间），可将 `cache: false` 关闭内置缓存，并配合 [`lib.createCache()`](cache.md#配合-dns-返回-ttl-缓存结果) 使用。

### SSRF 防护与私有 DNS 权限

- 默认禁止将 DNS 服务器指向本地主机名（`localhost`、`*.local`、`*.internal`）或私有/保留 IP（如 `127.0.0.1`、`10.0.0.0/8`、`192.168.0.0/16`、`169.254.0.0/16` 等）；若 DNS 服务器是域名，解析出的所有 IP 也会经过私有段校验。
- **Owner（管理员）**，或后端启用环境变量 `SUBSCRIPT_ALLOW_USER_PRIVATE_DNS=true` 时的普通用户，允许访问内网自建 DNS 服务器。
- DoH 响应体严格限制最大 `64 KiB`。
- 每次查询会记录安全审计权限 `network.dns:<type>://<host>:<port>`。

---

## 使用示例

### 1. 使用 `r()` 快速获取双栈 IP 列表

```js
const resolver = lib.createResolver('https://dns.alidns.com/dns-query', {
  timeout: 3000,
  subnet: '223.5.5.0/24',
});

// 并发查询 A + AAAA，返回去重后的扁平 IP 数组
const ips = await resolver.r('example.com');
// => ["93.184.215.14", "2606:2800:21f:cb07:6820:80da:af6b:8b2c"]
```

### 2. 使用 `rA()` / `rAAAA()` 获取完整 DNS 报文元数据与 TTL

```js
const resA = await resolver.rA('example.com');
```

预期返回示例：

```json
{
  "question": [
    { "name": "example.com", "type": "A" }
  ],
  "answer": [
    { "question": "example.com", "type": "A", "content": "93.184.215.14", "ttl": 300 }
  ],
  "authorized": false,
  "rcode": "NOERROR",
  "cached": false
}
```

### 3. 按客户端真实 IP 动态指定 ECS

```js
export async function produce({ lib, request, response }) {
  const resolver = lib.createResolver('https://dns.google/dns-query', {
    timeout: 4000,
  });

  // 若客户端是公网 IP，将其作为单次查询的 ECS 子网（IPv4 自动按 /24 脱敏）
  const ecs = request.ip && !lib.ip.isPrivate(request.ip) ? request.ip : undefined;

  const dnsRes = await resolver.rA('cdn.example.com', {
    subnet: ecs,
    cache: true,
  });

  const bestIp = dnsRes.answer[0]?.content || null;
  response.type('application/json').send({
    clientIp: request.ip,
    resolvedIp: bestIp,
    ttl: dnsRes.answer[0]?.ttl ?? 0,
    cached: dnsRes.cached,
  });
}
```
