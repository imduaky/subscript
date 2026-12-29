# 请求对象 (`request`)

在[请求脚本](../scripts/request/index.md)（`produce`）与[订阅源脚本](../scripts/subscribe/index.md)中，SubScript 会注入一个与 Fastify `FastifyRequest` 对齐的沙箱安全快照对象 `request`（不含底层 TCP Socket 或宿主服务器内部引用）。

---

## 字段说明

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `string` | Fastify 请求追踪 ID |
| `method` | `string` | 大写 HTTP 请求方法（如 `'GET'`、`'POST'`） |
| `url` | `string` | 当前请求路径与查询串（如 `'/sub/tok_abc?override=true'`） |
| `originalUrl` | `string` | 原始请求 URL |
| `protocol` | `'http' \| 'https'` | 请求协议（启用 `SUBSCRIPT_TRUST_PROXY` 时参考 `X-Forwarded-Proto`） |
| `hostname` | `string` | 请求主机名（不含端口） |
| `host` | `string` | 请求 `Host` 头值（含端口，如 `'sub.example.com:8443'`） |
| `port` | `number \| null` | 请求端口号（若无法解析则为 `null`） |
| `ip` | `string` | 客户端 IP 地址（已自动去除 IPv4 映射前缀 `::ffff:`） |
| `ips` | `string[]` | 经过反向代理时的完整代理链 IP 列表（未开启 `SUBSCRIPT_TRUST_PROXY` 时为空数组 `[]`） |
| `headers` | `Record<string, string>` | 全部请求头字典：**所有键名均已转为小写**，多值头以 `', '` 拼接 |
| `query` | `Record<string, string \| string[]>` | 解析后的 URL Query 参数字典 |
| `params` | `Record<string, string>` | 路由路径参数字典（如 `{ token: '...' }`） |
| `cookies` | `Record<string, string>` | 解析后的请求 Cookie 字典 |
| `ua` | [`UaInfo`](../lib/ua.md#通用-uainfo-对象) | 基于 `headers['user-agent']` 预解析的通用 UA 对象（与顶层 `ua` 参数一致） |

---

## 示例快照

```json
{
  "id": "req-1a",
  "method": "GET",
  "url": "/sub/9f2a...c1?override=true&region=HK",
  "originalUrl": "/sub/9f2a...c1?override=true&region=HK",
  "protocol": "https",
  "hostname": "sub.example.com",
  "host": "sub.example.com",
  "port": 443,
  "ip": "203.0.113.42",
  "ips": ["203.0.113.42", "10.0.0.2"],
  "headers": {
    "host": "sub.example.com",
    "user-agent": "SFM (sing-box 1.14.11; language zh-Hans-CN)",
    "accept": "*/*"
  },
  "query": {
    "override": "true",
    "region": "HK"
  },
  "params": {
    "token": "9f2a...c1"
  },
  "cookies": {},
  "ua": {
    "target": "sing-box",
    "client": "SFM",
    "platform": "macos",
    "versionString": "1.14.11",
    "isSingBox": true,
    "isMihomo": false
  }
}
```

---

## 反向代理与 `SUBSCRIPT_TRUST_PROXY`

如果你的脚本依赖 `request.ip`（例如结合 [`lib.createResolver()`](../lib/resolver.md) 做 ECS 智能就近解析，或结合 [`lib.ip.country()`](../lib/ip.md) 判断访问者地区）或 `request.protocol`，而 SubScript 部署在 Nginx、Caddy、Traefik 或 Cloudflare 等反向代理之后，必须在后端正确配置环境变量 **`SUBSCRIPT_TRUST_PROXY`**（直接透传给 Fastify `trustProxy`）：

| `SUBSCRIPT_TRUST_PROXY` 配置值 | 含义与适用场景 |
| :--- | :--- |
| 未设置 / `false`（默认） | 不信任 `X-Forwarded-*` 头，`request.ip` 为直接 TCP 连接对端地址，`request.ips` 为 `[]` |
| `1`（或具体正整数 `N`） | **推荐**：仅信任最近的 `N` 层反向代理（例如单层 Nginx 设为 `1`，Cloudflare + Nginx 设为 `2`） |
| `127.0.0.1,10.0.0.0/8` | 逗号分隔的受信任代理 IP / CIDR 白名单（也支持 `'loopback'`） |
| `true` | 信任所有代理跳数（仅在后端端口完全不暴露于公网时使用） |

!!! warning "防止伪造 `X-Forwarded-For`"
    如果 SubScript 后端端口直接暴露在公网且没有任何可信反代，切勿将 `SUBSCRIPT_TRUST_PROXY` 设为 `true`，否则攻击者可通过伪造 `X-Forwarded-For` 请求头欺骗脚本中的 `request.ip`。

---

## 常见用法

```js
export async function produce({ lib, request, response }) {
  // 读取小写请求头
  const customFlag = request.headers['x-client-mode'] || 'default';

  // 根据客户端真实公网 IP 查询所属国家
  const clientCountry =
    request.ip && !lib.ip.isPrivate(request.ip)
      ? lib.ip.country(request.ip)
      : null;

  response.type('application/json').send({
    ip: request.ip,
    country: clientCountry,
    mode: customFlag,
    query: request.query,
  });
}
```
