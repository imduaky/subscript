# YAML (`lib.yaml`)

`lib.yaml` 直接打包并导出完整的 **`js-yaml` v4**（纯 JavaScript，直接运行于沙箱内，无需跨宿主序列化开销），用于解析与生成 Mihomo（Clash Meta）等 YAML 配置。

!!! warning "已移除 `js-yaml` v3 遗留方法"
    `js-yaml` v4 已经移除了 v3 的 `safeLoad`、`safeLoadAll` 和 `safeDump`（且 SubScript 在打包沙箱库时明确剔除了这些会直接抛错的废弃桩函数）。
    在 v4 中，**`lib.yaml.load()`、`lib.yaml.loadAll()` 与 `lib.yaml.dump()` 默认就是安全的**（仅支持 `DEFAULT_SCHEMA`，不执行任意代码）。请统一使用 `load` / `loadAll` / `dump`。

---

## 导出成员一览

| 成员 | 类型 | 说明 |
| :--- | :--- | :--- |
| `lib.yaml.load` | `(str: string, opts?: LoadOptions) => any` | 解析单个 YAML 文档 |
| `lib.yaml.loadAll` | `(str: string, iterator?: Function, opts?: LoadOptions) => any[] \| void` | 解析多文档 YAML（由 `---` 分隔） |
| `lib.yaml.dump` | `(obj: any, opts?: DumpOptions) => string` | 将 JS 对象序列化为 YAML 字符串 |
| `lib.yaml.Type` | `class` | 自定义 YAML Tag 类型构造器 |
| `lib.yaml.Schema` | `class` | 自定义 Schema 构造器 |
| `lib.yaml.FAILSAFE_SCHEMA` | `Schema` | 仅支持 string / array / plain object |
| `lib.yaml.JSON_SCHEMA` | `Schema` | 支持全部 JSON 类型 |
| `lib.yaml.CORE_SCHEMA` | `Schema` | 同 `JSON_SCHEMA` |
| `lib.yaml.DEFAULT_SCHEMA` | `Schema` | `js-yaml` v4 默认安全 Schema（含日期、二进制等标准 YAML 标量） |
| `lib.yaml.YAMLException` | `class` | YAML 解析/序列化异常类（可用于 `instanceof` 判断） |
| `lib.yaml.types` | `object` | 内置 YAML 类型集合 |

---

## 常用方法详解

### `lib.yaml.load(str, opts?)`

将 YAML 字符串解析为 JavaScript 值。

常用 `opts`：

| 选项 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `schema` | `Schema` | `DEFAULT_SCHEMA` | 解析使用的 Schema（例如传入 `lib.yaml.JSON_SCHEMA` 避免日期字符串被转为 `Date`） |
| `json` | `boolean` | `false` | 设为 `true` 时允许重复键（后值覆盖前值）以兼容宽松 YAML |
| `filename` | `string` | — | 错误堆栈中显示的文件名 |

```js
const doc = lib.yaml.load(`
port: 7890
mixed-port: 7893
proxies:
  - name: HK-01
    type: ss
    server: hk.example.com
    port: 443
`, { json: true });

// doc.port => 7890
// doc.proxies[0].name => "HK-01"
```

### `lib.yaml.loadAll(str, iterator?, opts?)`

解析包含多个 YAML 文档（以 `---` 分隔）的字符串。省略 `iterator` 时直接返回文档数组。

```js
const docs = lib.yaml.loadAll(`
name: part-1
---
name: part-2
`);
// => [{ name: "part-1" }, { name: "part-2" }]
```

### `lib.yaml.dump(obj, opts?)`

将 JavaScript 对象序列化为 YAML 字符串。

常用 `opts`：

| 选项 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `indent` | `number` | `2` | 缩进空格数 |
| `lineWidth` | `number` | `80` | 自动折行宽度；设为 `-1` 禁止折行（推荐在输出长代理链接或规则时设为 `-1`） |
| `noRefs` | `boolean` | `false` | 设为 `true` 禁用 YAML 锚点引用（`&ref_0` / `*ref_0`），**强烈建议生成 Mihomo 配置时设为 `true`** |
| `sortKeys` | `boolean \| Function` | `false` | 是否按键名排序 |
| `quotingType` | `'"' \| "'"` | `"'"` | 字符串引号风格 |
| `forceQuotes` | `boolean` | `false` | 是否强制给所有非纯键字符串加引号 |

```js
const yamlText = lib.yaml.dump(
  {
    'mixed-port': 7890,
    proxies: mihomoProxies,
    'proxy-groups': mihomoGroups,
  },
  {
    indent: 2,
    lineWidth: -1,
    noRefs: true,
  },
);
```

### 捕获 `YAMLException`

```js
try {
  lib.yaml.load('invalid: [unclosed');
} catch (err) {
  if (err instanceof lib.yaml.YAMLException) {
    logger.error('YAML 语法错误:', err.message);
  }
}
```
