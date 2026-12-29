# JSONC (`lib.jsonc`)

`lib.jsonc` 完整导出了 Microsoft 的 **`jsonc-parser`**（纯 JavaScript，直接运行于沙箱内），专门用于解析、修改和格式化带有 `//` 单行注释、`/* */` 块注释以及尾随逗号的 JSONC 配置文件（如 **Sing-box** 配置模板）。

---

## 导出成员一览

| 成员 | 类型 | 说明 |
| :--- | :--- | :--- |
| `lib.jsonc.parse` | `(text, errors?, options?) => any` | 将 JSONC 字符串解析为 JS 对象 |
| `lib.jsonc.parseTree` | `(text, errors?, options?) => Node \| undefined` | 解析为带源码偏移量的语法树（AST） |
| `lib.jsonc.stripComments` | `(text, replaceCh?) => string` | 剥离 JSONC 中的所有注释，输出纯 JSON 文本 |
| `lib.jsonc.format` | `(text, range, options) => Edit[]` | 生成格式化编辑指令 |
| `lib.jsonc.modify` | `(text, path, value, options) => Edit[]` | 按 JSON 路径生成增量修改指令（**保留原有注释与排版**） |
| `lib.jsonc.applyEdits` | `(text, edits) => string` | 将 `format` / `modify` 生成的 `Edit[]` 应用到源文本 |
| `lib.jsonc.findNodeAtLocation` | `(rootNode, path) => Node \| undefined` | 在 AST 中按路径查找节点 |
| `lib.jsonc.getNodeValue` | `(node) => any` | 提取 AST 节点对应的 JS 值 |
| `lib.jsonc.visit` | `(text, visitor, options?) => any` | 流式事件访问器（类似 SAX） |
| `lib.jsonc.printParseErrorCode` | `(code) => string` | 将 `ParseErrorCode` 枚举转换为可读错误名 |
| `lib.jsonc.ParseErrorCode` | `enum` | 解析错误码常量表 |
| `lib.jsonc.SyntaxKind` | `enum` | 词法符号类型常量表 |

---

## 常用场景与示例

### 1. 解析带注释的 Sing-box 模板

从 GitHub 拉取的 Sing-box 模板往往包含说明性注释和尾随逗号，直接调用 `JSON.parse()` 会失败；使用 `lib.jsonc.parse()` 可无痛解析：

```js
const rawTemplate = `
{
  // Sing-box 日志设置
  "log": {
    "level": "info",
  },
  /* 出站占位 */
  "outbounds": [],
}
`;

const errors = [];
const tpl = lib.jsonc.parse(rawTemplate, errors, {
  allowTrailingComma: true,
  disallowComments: false,
});

if (errors.length > 0) {
  const details = errors.map((e) => lib.jsonc.printParseErrorCode(e.error));
  throw new Error('JSONC 模板解析失败: ' + details.join(', '));
}

// tpl => { log: { level: "info" }, outbounds: [] }
```

### 2. 剥离注释得到标准 JSON

```js
const cleanJson = lib.jsonc.stripComments(rawTemplate);
```

### 3. 保留模板注释并原地注入字段

使用 `modify()` + `applyEdits()` 可以在不丢失原模板注释的情况下替换 `outbounds`：

```js
const edits = lib.jsonc.modify(
  rawTemplate,
  ['outbounds'],
  [{ type: 'direct', tag: 'direct' }],
  {
    formattingOptions: {
      tabSize: 2,
      insertSpaces: true,
    },
  },
);

const updatedText = lib.jsonc.applyEdits(rawTemplate, edits);
```

### 4. 查询 AST 指定路径的值

```js
const tree = lib.jsonc.parseTree(rawTemplate);
const levelNode = lib.jsonc.findNodeAtLocation(tree, ['log', 'level']);
const level = levelNode ? lib.jsonc.getNodeValue(levelNode) : 'warn';
// => "info"
```
