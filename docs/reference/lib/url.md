# URL 工具 (`lib.url`)

`lib.url` 基于 WHATWG `URL` 与 `URLSearchParams` 实现，提供安全的 URL 解析、拼装、查询字符串编解码及 URI 百分号转义能力。

---

## 方法列表

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.url.parse` | `(urlStr: string, base?: string) => ParsedUrl` | 解析完整 URL 或结合 `base` 解析相对 URL |
| `lib.url.format` | `(parts: UrlFormatParts) => string` | 从结构化字段组装标准 URL 字符串 |
| `lib.url.parseQuery` | `(qs: string) => Record<string, string \| string[]>` | 解析查询字符串为对象（自动忽略开头的 `?`） |
| `lib.url.stringifyQuery` | `(obj: Record<string, any>) => string` | 将对象序列化为查询字符串（不含前导 `?`） |
| `lib.url.encode` | `(str: string) => string` | 等价于 `encodeURIComponent(str)` |
| `lib.url.decode` | `(str: string) => string` | 等价于 `decodeURIComponent(str)` |

---

## 详细说明

### `lib.url.parse(urlStr, base?)`

返回一个包含各标准 URL 组成部分及解析后 `query` 对象的 `ParsedUrl`：

| 返回字段 | 类型 | 示例（针对 `https://example.com:8443/sub?tag=hk&tag=sg#top`） |
| :--- | :--- | :--- |
| `href` | `string` | `'https://example.com:8443/sub?tag=hk&tag=sg#top'` |
| `origin` | `string` | `'https://example.com:8443'` |
| `protocol` | `string` | `'https:'` |
| `username` | `string` | `''` |
| `password` | `string` | `''` |
| `host` | `string` | `'example.com:8443'` |
| `hostname` | `string` | `'example.com'` |
| `port` | `string` | `'8443'` |
| `pathname` | `string` | `'/sub'` |
| `search` | `string` | `'?tag=hk&tag=sg'` |
| `hash` | `string` | `'#top'` |
| `query` | `Record<string, string \| string[]>` | `{ tag: ['hk', 'sg'] }` |

!!! note "重复键的解析规则"
    `parse()` 中的 `query` 与 `parseQuery()` 遵循相同规则：单个值解析为 `string`，同一键出现多次时自动合并为 `string[]`。

### `lib.url.format(parts)`

从字段对象拼装 URL。输入必须至少提供 `href`、`base`、`host` 或 `hostname` 之一（未提供 `protocol` 时默认为 `'https:'`）。

- 支持字段：`href`、`base`、`protocol`、`username`、`password`、`host`、`hostname`、`port`、`pathname`、`hash`、`query`、`search`。
- 当同时提供 `query` 对象与 `search` 字符串时，优先使用 `query`；`query` 中值为 `null` 或 `undefined` 的键会被忽略，数组值会展开为多个同名参数。

```js
const built = lib.url.format({
  protocol: 'https:',
  hostname: 'api.example.com',
  pathname: '/v1/nodes',
  query: {
    region: ['HK', 'SG'],
    format: 'sing-box',
    empty: undefined,
  },
});
// => "https://api.example.com/v1/nodes?region=HK&region=SG&format=sing-box"
```

### `lib.url.parseQuery(qs)` 与 `lib.url.stringifyQuery(obj)`

```js
lib.url.parseQuery('?a=1&b=hello%20world&a=2');
// => { a: ["1", "2"], b: "hello world" }

lib.url.stringifyQuery({ a: ['1', '2'], b: 'hello world', skip: null });
// => "a=1&a=2&b=hello+world"
```

### `lib.url.encode(str)` 与 `lib.url.decode(str)`

```js
lib.url.encode('香港 01');     // => "%E9%A6%99%E6%B8%AF%2001"
lib.url.decode('%E9%A6%99%E6%B8%AF%2001'); // => "香港 01"
```
