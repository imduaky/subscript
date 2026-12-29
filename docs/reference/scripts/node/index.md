# 单节点跨平台脚本 (`node`)

单节点脚本（`scriptType: 'node'`）绑定在单个节点上（支持单脚本、匿名脚本或 `node` 管线），用于对 SubScript **内部规范节点（`InternalNode`）** 执行跨平台改写。

---

## 执行时机与定位

在调用 `singbox.produce()` / `produceSplit()` 或 `mihomo.produce()` / `produceSplit()` 时，每个节点的处理严格按以下阶段推进：

1. **单节点脚本（`node`）**：在转换之前运行，直接操作跨平台的 `InternalNode`（可感知本次目标 `targetPlatform` 与 `version`）。
2. **协议转换**：将内部节点转为目标平台原生格式（Sing-box outbound/endpoint 或 Mihomo proxy/group）。
3. **平台覆写（`override`）**：仅针对转换后的具体平台对象进行专有字段微调。

单节点脚本取代了早期通配符 `*` 覆写的设计：**跨平台逻辑放 `node` 脚本，平台专有字段放 `override`**，职责清晰不混淆。

---

## 入口签名与入参

```js
export default function (node, { lib, targetPlatform, target, version, labels, secret, logger }) {
  // 修改内部节点并显式 return
  node.name = `[${targetPlatform}] ${node.name}`;
  return node;
}
```

!!! warning "请编写同步函数（不要使用 `async`）"
    在 `produce()` / `produceSplit()` 内部执行链中，单节点脚本以**同步方式**调用。请勿将入口声明为 `async function`（返回 Promise 会被视为无效的普通对象而丢失异步结果）。

| 参数 | 类型 | 说明 |
| :--- | :--- | :--- |
| `node` | [`InternalNode`](../../objects/internal-node.md) | 当前内部规范节点的深拷贝 |
| `lib` | `Lib` | 纯标准库（同步方法均可直接使用，如 `lib.semver`、`lib.label`、`lib.region`、`lib.ip`、`lib.crypto`、`lib.deepMerge` 等） |
| `targetPlatform` | `'sing-box' \| 'mihomo' \| string` | 当前正在生成的目标平台标识 |
| `target` | `string` | `targetPlatform` 的别名 |
| `version` | `string` | 本次生成生效的目标核心版本（如 `'1.14.11'`、`'1.19.36'`） |
| `labels` | `Record<string, string>` | `node.labels` 的快捷引用 |
| `secret` | [`SecretContext`](../../objects/runtime-context.md#secret) | 读取加密 Secret |
| `logger` | [`LoggerContext`](../../objects/runtime-context.md#logger) | 调试与审计日志 |

---

## 返回值约定

| 返回值 | 处理逻辑 |
| :--- | :--- |
| **普通对象** | 替换当前内部节点并传给下一步（若返回的新对象遗漏了 `nodeMeta.id`，引擎会自动回填原 ID 以保留下游覆写与节点组绑定关系） |
| **`undefined`** | **保持调用前的原节点不变**（注意：直接修改入参 `node` 但不 `return node` 时，修改**不会生效**！） |
| **`null`** | 从本次平台生成结果中**排除该节点**（跳过转换与后续覆写） |
| **其他类型**（原始值或数组） | 抛出错误：`Node script must return a plain object, undefined, or null` |

!!! tip "务必显式 `return node`"
    单节点脚本收到的 `node` 是隔离拷贝；若你修改了 `node.name` 或 `node.config`，必须写 `return node;` 使修改生效。若仅判断条件决定保持原样，可 `return undefined` 或直接 `return;`。

---

## 实战示例

### 示例 1：按目标平台与版本条件性排除节点

```js
export default function (node, { lib, targetPlatform, version, logger }) {
  // 例如某节点协议仅在 Sing-box >= 1.12.0 稳定支持，旧版本直接排除
  if (targetPlatform === 'sing-box' && lib.semver.compare(version, '1.12.0') < 0) {
    logger.info(`版本 ${version} 过低，跳过节点 ${node.name}`);
    return null;
  }
  return node;
}
```

### 示例 2：从 Secret 动态注入节点密码并按地区重命名

```js
export default function (node, { lib, secret, labels }) {
  const sharedPass = secret.get('MY_NODE_PASSWORD');
  if (sharedPass && node.config) {
    node.config.password = sharedPass;
  }

  const region = labels.region ? lib.region.info(labels.region) : lib.region.detect(node.name);
  if (region && !node.name.startsWith(region.flag)) {
    node.name = `${region.flag} ${node.name}`;
  }

  return node;
}
```
