# `lib` 概览与基础工具

`lib` 是 SubScript 注入给**所有**脚本类型的纯工具标准库（包括 `configure`、`produce`、`subscribe`、`node_group`、`node`、`override`）。所有成员均采用 `lowerCamelCase` 命名，与租户/请求上下文（`user`、`secret`、`logger`）保持解耦。

---

## 模块目录

| 成员 | 类型 | 说明 | 详细文档 |
| :--- | :--- | :--- | :--- |
| `lib.createResolver(addr, opts?)` | 工厂函数 | 创建支持 UDP / TCP / DoH / DoT 与 ECS 的 DNS 解析器 | [DNS 解析](resolver.md) |
| `lib.ip` | 模块对象 | IPv4/IPv6 解析、CIDR 工具集、私网判定、本地 GeoIP 查询 | [IP 与 GeoIP](ip.md) |
| `lib.region` | 模块对象 | ISO 3166-1 国家代码转换、国旗、中英文名称与节点名地区探测 | [国家与地区](region.md) |
| `lib.yaml` | 模块对象 | 完整 `js-yaml` v4 导出（已移除 `safeLoad`/`safeDump`） | [YAML](yaml.md) |
| `lib.jsonc` | 模块对象 | 完整 `jsonc-parser` 导出，解析带注释的 Sing-box 配置 | [JSONC](jsonc.md) |
| `lib.crypto` | 模块对象 | 哈希、HMAC、随机字节、UUIDv4/v5、Base64URL/Hex 编解码 | [加密与编码](crypto.md) |
| `lib.url` | 模块对象 | URL 解析/组装、查询字符串解析/序列化、URI 编解码 | [URL 工具](url.md) |
| `lib.ua` | 模块对象 | 通用与平台专属 User-Agent 解析及 SemVer 辅助 | [User-Agent](ua.md) |
| `lib.createSingBox(opts?)` | 工厂函数 | 创建 Sing-box 多版本解析与生成转换器 | [Sing-box 转换器](sing-box.md) |
| `lib.createMihomo(opts?)` | 工厂函数 | 创建 Mihomo 解析与生成转换器 | [Mihomo 转换器](mihomo.md) |
| `lib.createHttpFetcher(opts?)` | 工厂函数 | 受 SSRF 防护与 `.trust()` 约束的通用 HTTP 拉取器 | [远程拉取](fetchers.md) |
| `lib.createGithubFetcher(opts?)` | 工厂函数 | 拉取 `raw.githubusercontent.com` 文件的专用拉取器 | [远程拉取](fetchers.md) |
| `lib.cache` / `lib.createCache(...)` | 对象 / 工厂 | 全局共享缓存与脚本/管线隔离缓存 | [缓存](cache.md) |
| `lib.uuid`、`lib.base64`、`lib.merge`、`lib.deepMerge`、`lib.parseNodes`、`lib.detectCycles`、`lib.evalScript`、`lib.semver`、`lib.label`、`lib.search` | 基础工具 | 见本页下方详解 | 本页 |

---

## 基础工具 API

### `lib.uuid()`

生成符合 RFC 4122 的随机 UUID v4 字符串。

- **签名**：`lib.uuid(): string`
- **别名**：`lib.uuid.v4()`、`lib.uuid.generate()`（与 `lib.crypto.uuid()` 等价）

```js
const id = lib.uuid();
// => "550e8400-e29b-41d4-a716-446655440000"
```

---

### `lib.base64`

UTF-8 字符串与标准 Base64 之间的编解码工具。

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.base64.encode` | `(str: string) => string` | 将 UTF-8 字符串编码为标准 Base64 |
| `lib.base64.decode` | `(str: string) => string` | 将 Base64 字符串解码为 UTF-8 字符串 |

```js
const encoded = lib.base64.encode('hello 世界');
// => "aGVsbG8g5LiW55WM"

const decoded = lib.base64.decode(encoded);
// => "hello 世界"
```

!!! tip "URL 安全的 Base64URL"
    如需处理 JWT 或不带 `+`/`/`/`=` 的 URL 安全编码，请使用 [`lib.crypto.base64UrlEncode()` / `base64UrlDecode()`](crypto.md#base64url-与-hex-编解码)。

---

### `lib.merge()` 与 `lib.deepMerge()`

防原型污染（自动忽略 `__proto__`、`constructor`、`prototype`）的深度合并函数。`lib.merge` 与 `lib.deepMerge` 实现完全一致，均为不可变合并（返回全新对象，不修改原输入）。

- **签名**：`lib.deepMerge(target: object, source: object): object`
- **合并规则**：
  - 双方对应键均为纯对象（非数组）时递归深度合并。
  - 数组、原始值或 `source` 覆盖非对象字段时，直接以深拷贝替换。
  - `source` 中值为 `undefined` 的键不会覆盖 `target` 已有值。

```js
const base = {
  log: { level: 'info', timestamp: true },
  outbounds: ['direct'],
};
const patch = {
  log: { level: 'warn' },
  outbounds: ['proxy', 'direct'],
};

const merged = lib.deepMerge(base, patch);
// => {
//   log: { level: 'warn', timestamp: true },
//   outbounds: ['proxy', 'direct']
// }
```

---

### `lib.parseNodes()`

调用 `@subscript/core` 的统一解析引擎，将代理 URI 列表（含 Base64 编码订阅）、Sing-box JSON、Mihomo YAML 或 SubScript 内部节点 JSON 解析为规范化节点列表。

- **签名**：`lib.parseNodes(text: string, opts?: { format?: 'auto' | 'internal' | 'uri' | 'sing-box' | 'mihomo' }): { nodes: object[], warnings: string[] }`

| 参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `text` | `string` | — | 原始文本内容 |
| `opts.format` | `string` | `'auto'` | 指定输入格式：`'auto'` 自动探测，或显式限定 `'internal'` / `'uri'` / `'sing-box'` / `'mihomo'` |

```js
const { nodes, warnings } = lib.parseNodes(
  'ss://YWVzLTI1Ni1nY206cGFzc3dvcmQ=@1.2.3.4:8388#HK-01',
  { format: 'uri' },
);
// nodes => [{ name: 'HK-01', type: 'shadowsocks', config: { server: '1.2.3.4', server_port: 8388, ... }, labels: {}, ... }]
// warnings => []
```

!!! note "与 `createSingBox().parse()` / `createMihomo().parse()` 的区别"
    - `lib.parseNodes()` 接受**原始文本字符串**，返回 `{ nodes, warnings }`，适合格式不确定或需要错误警告列表的场景。
    - `lib.createSingBox().parse()` / `lib.createMihomo().parse()` 既可接收文本也可直接接收已解析的对象/数组，并直接返回带 [`nodeMeta`](../objects/internal-node.md) 的 `InternalNode[]` 数组。

---

### `lib.detectCycles()`

检测逻辑策略组节点（`selector`、`urltest`）之间是否存在直接或间接循环引用（会自动展开引用的节点组）。

- **签名**：`lib.detectCycles(nodes: object[], opts?: { groups?: object[] }): { hasCycle: boolean, cycles: Array<{ ids: string[], names: string[] }> }`
- 当 `opts.groups` 省略时，默认使用当前用户可见的节点组列表。

```js
const check = lib.detectCycles(proxies);
if (check.hasCycle) {
  logger.warn('发现策略组循环引用:', check.cycles.map((c) => c.names.join(' -> ')));
}
// 正常返回 => { hasCycle: false, cycles: [] }
// 成环返回 => { hasCycle: true, cycles: [{ ids: ['g1', 'g2', 'g1'], names: ['A', 'B', 'A'] }] }
```

---

### `lib.evalScript()`

在**当前同一个** `isolated-vm` 隔离上下文中动态执行一段 JavaScript 代码片段。

- **签名**：`lib.evalScript(code: string, optsOrArgs?: any[] | { args?: any[] }): any`
- **审计记录**：每次调用都会触发安全审计权限记录 `evalScript:inline_eval`。
- 代码体内部可通过局部变量 `args` 读取传入的参数数组，并使用 `return` 返回结果。

```js
const patchCode = `
  const [cfg, suffix] = args;
  cfg.tag = (cfg.tag || 'node') + suffix;
  return cfg;
`;

const updated = lib.evalScript(patchCode, { args: [{ tag: 'HK' }, '-v2'] });
// => { tag: 'HK-v2' }
```

---

### `lib.semver`

语义化版本（SemVer）解析、比较与版本范围匹配工具（与 [`lib.ua`](ua.md#semver-工具) 共享实现，支持 `sing-box` 的 `1.14.0-alpha.26`、`1.15.0-beta.6` 等预发布标签及可选前导 `v`）。

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.semver.parse` | `(ver: string) => SemverInfo` | 解析为 `{ full, major, minor, patch, prerelease, build, alphaVersion }`；无法解析时 `full` 为 `""` |
| `lib.semver.compare` | `(v1: string, v2: string) => -1 \| 0 \| 1` | 比较版本大小，同版本号时正式版大于预发布版 |
| `lib.semver.matchesRange` | `(version: string, range: string) => boolean` | 判断版本是否满足范围表达式 |

`matchesRange` 支持的范围语法：

- 连字符闭区间：`"1.11.0 - *"`, `"* - 1.13.0"`, `"1.11.0 - 1.14.1"`, `"* - *"`
- 通配符前缀：`"1.14.*"`, `"*"`
- 比较器组合（空格分隔为 AND）：`">=1.11.0"`, `"<1.12.0"`, `">=1.11.0 <1.14.0"`, `"=1.14.1"`

```js
lib.semver.parse('v1.15.0-beta.6');
// => { full: '1.15.0-beta.6', major: 1, minor: 15, patch: 0, prerelease: 'beta.6', build: '', alphaVersion: 0 }

lib.semver.compare('1.14.0', '1.14.0-alpha.26');
// => 1

lib.semver.matchesRange('1.14.11', '>=1.12.0 <1.15.0');
// => true
```

---

### `lib.label`

Kubernetes 风格标签规范化与标签选择器引擎。支持从节点对象的 `item.labels`、`item.nodeMeta.label`、`item.nodeMeta.labels` 或直接传入的标签 Map 读取标签。

#### K8s 标签格式约束

- **Key**：可选 DNS 子域前缀（最多 253 字符，小写 `[a-z0-9.-]`）+ `/` + 名称（1–63 字符，`[A-Za-z0-9]([A-Za-z0-9._-]{0,61}[A-Za-z0-9])?`），禁止空白字符。
- **Value**：空字符串 `""` 或 1–63 字符（同名称字符集），禁止空白字符。

#### 方法列表

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.label.normalize` | `(raw: object \| Array<{key, value}>) => Record<string, string>` | 过滤非法键值并按 Key 字典序升序归一化 |
| `lib.label.parse` | `(selector: string \| Record<string, string>) => AstNode[]` | 将标签选择器解析为 AST 节点数组 |
| `lib.label.match` | `(labelsOrItem: object, selector: string \| object) => boolean` | 判断单个对象或标签字典是否匹配选择器 |
| `lib.label.filter` | `(items: object[], selector: string \| object) => object[]` | 过滤出匹配选择器的对象列表 |
| `lib.label.query` | `(items: object[], queryStr: string, opts?: { fields?: string[] }) => object[]` | 使用统一搜索语法（全文 + 标签表达式）过滤数组 |

#### 选择器与表达式运算符

| 语法 | 含义 | 示例 |
| :--- | :--- | :--- |
| `key=*` / `key` | 存在标签 `key` | `region=*` |
| `key!=*` / `!key` | 不存在标签 `key` | `disabled!=*` |
| `key=val` | 精确匹配（支持 `*` 通配符） | `region=HK*` |
| `key!=val` | 键不存在或值不匹配（支持 `*` 通配符） | `tier!=free` |
| `key^=prefix` / `key!^=prefix` | 值以 `prefix` 开头 / 不以其开头 | `region^=US` |
| `key$=suffix` / `key!$=suffix` | 值以 `suffix` 结尾 / 不以其结尾 | `line$=GIA` |
| `key~=substr` / `key!~=substr` | 包含子串，或使用 `/regex/flags` 正则匹配 | `region~=/^(HK\|SG)$/` |
| `(expr1 && expr2 \|\| !expr3)` | 括号布尔表达式，支持 `&&`/`AND`、`\|\|`/`OR`、`!`/`NOT` 与任意嵌套 | `(region=HK \|\| region=SG) && tier!=free` |

```js
const hkOrSg = lib.label.filter(nodes, '(region=HK || region=SG) && disabled!=true');

const normalized = lib.label.normalize({ z: '1', a: '2', 'bad key': 'x' });
// => { a: '2', z: '1' }
```

---

### `lib.search`

与前端搜索框一致的统一搜索引擎，可在同一查询串中混写**全文关键词**与**标签谓词/布尔表达式**（顶层空格分隔为 AND）。

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.search.parse` | `(queryStr: string) => { textTerms: string[], labelAsts: AstNode[] }` | 解析查询串为文本词条与标签 AST |
| `lib.search.match` | `(item: object, queryStr: string, opts?: { fields?: string[] }) => boolean` | 判断单个对象是否匹配查询串 |
| `lib.search.filter` | `(items: object[], queryStr: string, opts?: { fields?: string[] }) => object[]` | 过滤数组（与 `lib.label.query` 等价） |

- **默认全文搜索字段**：`name`、`type`、`username`、`status`、`keyName`、`description`、`target`、`format`、`sourceType`、`kind`、`notes`，以及对象的所有标签键与值（不区分大小写子串匹配）。
- 可通过 `opts.fields` 自定义待检索的顶层字段名数组。

```js
const matched = lib.search.filter(nodes, 'hy2 (region=JP || region=KR)', {
  fields: ['name', 'type'],
});
```
