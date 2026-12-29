# 平台专属覆写脚本 (`override`)

平台覆写（Override）用于在节点转换为目标客户端原生格式（Sing-box JSON 或 Mihomo YAML）**之后**，对平台专有字段进行精确补丁或函数改写。

覆写严格绑定到**具体平台**（如 `sing-box`、`mihomo`），不再支持通配符 `*`；跨平台逻辑请使用[单节点脚本](../node/index.md)。

---

## 支持的覆写格式

| 格式 (`format`) | 内容形式 | 生效方式 |
| :--- | :--- | :--- |
| **`json`** | JSON 对象或 JSON 字符串 | 通过防原型污染的 `deepMerge(currentNode, patch)` 深度合并到目标节点 |
| **`yaml`** | YAML 片段字符串 | 解析为对象后通过 `deepMerge(currentNode, patch)` 深度合并 |
| **`js`** | 导出默认函数的 JS 脚本 | 在沙箱内执行函数，可原地修改、替换或返回 `null` 剔除节点 |

---

## 执行优先级与版本过滤

当请求脚本调用 `produce(proxies, { enableOverride: true })` 或 `produceSplit(proxies, { enableOverride: true })` 时，对于每个节点，系统严格按以下顺序收集并依次执行覆写步骤：

1. **节点匿名覆写（Node Anonymous Override）**：直接绑定在该节点 `nodeMeta.anonymousOverrides[targetPlatform]` 上的单条或有序数组覆写（含导入外部配置时自动保留的专有字段）。
2. **节点命名覆写与覆写管线（Node Named Override / Override Pipeline）**：绑定在该节点 `nodeMeta.overrides[targetPlatform]` 上的覆写与 `override` 管线。
3. **所属节点组覆写（NodeGroup Override / Override Pipeline）**：该节点所属的各个节点组上绑定的 `group.overrides[targetPlatform]`。

### 自动路由与版本范围 (`versionRange`)

- **跨平台管线自动路由**：一条 `override` 类型的管线中可以同时编排 `sing-box` 与 `mihomo` 的覆写；执行时系统会自动按当前 `targetPlatform` 过滤，仅运行匹配平台的步骤。
- **版本范围匹配**：每条命名覆写均可配置 `versionRange`（使用 [`lib.semver.matchesRange()`](../../lib/index.md#libsemver) 语法，如 `>=1.12.0`、`1.11.0 - 1.13.0`、`1.14.*`）。当前目标核心版本不满足范围时，该覆写会被静默跳过。
- **元数据清理**：全部覆写执行完毕后，系统自动删除最终对象上的 `nodeMeta` 字段。

---

## JS 覆写脚本规范

### 入口签名与入参

```js
export default function (
  node,
  { rawNode, lib, targetPlatform, target, version, labels, secret, logger },
) {
  node.detour = 'relay';
  return node;
}
```

!!! warning "请编写同步函数（不要使用 `async`）"
    与单节点脚本相同，JS 覆写在 `produce()` / `produceSplit()` 内部以**同步方式**执行，请勿声明为 `async function`。

| 参数 | 类型 | 可变性 | 说明 |
| :--- | :--- | :---: | :--- |
| `node` | `object` | **可变** | 当前待修改的平台原生节点对象（如 Sing-box outbound 或 Mihomo proxy），在连续覆写步骤间传递 |
| `rawNode` | [`InternalNode`](../../objects/internal-node.md) | **深度冻结只读** | 原始内部规范节点快照（经 `Object.freeze` 递归冻结），确保多步覆写中始终能读取原始 `config` 与 `labels` |
| `lib` | `Lib` | 只读 | 纯标准库（`lib.semver`、`lib.label`、`lib.region`、`lib.ip`、`lib.deepMerge` 等） |
| `targetPlatform` | `string` | 只读 | 当前目标平台（如 `'sing-box'`、`'mihomo'`） |
| `target` | `string` | 只读 | `targetPlatform` 的别名 |
| `version` | `string` | 只读 | 当前生效的目标核心版本号 |
| `labels` | `Record<string, string>` | 只读 | `rawNode.labels` 的快捷引用 |
| `secret` | [`SecretContext`](../../objects/runtime-context.md#secret) | 只读 | 读取加密 Secret |
| `logger` | [`LoggerContext`](../../objects/runtime-context.md#logger) | 只读 | 调试与审计日志 |

### 返回值约定

| 返回值 | 处理逻辑 |
| :--- | :--- |
| **替换对象**（`object`） | 使用返回的新对象替换当前 `node` 并传给下一步覆写 |
| **`undefined`**（无 `return`） | **保留对入参 `node` 所做的原地修改**并传给下一步覆写 |
| **`null`** | **立即排除该节点**，跳过后续覆写且不出现在最终产出列表中 |

---

## 实战示例

### 示例 1：JSON / YAML 声明式覆写

=== "Sing-box JSON 覆写"

    ```json
    {
      "domain_strategy": "prefer_ipv4",
      "tcp_fast_open": true,
      "tcp_multi_path": false
    }
    ```

=== "Mihomo YAML 覆写"

    ```yaml
    udp: true
    tfo: true
    ip-version: ipv4-prefer
    ```

### 示例 2：Sing-box JS 覆写（按版本与标签条件注入 `detour`）

```js
export default function (node, { rawNode, lib, version, labels }) {
  // 依据不可变的 rawNode.labels 为落地节点自动挂载中转 detour
  if (labels.role === 'landing' && labels.relay_tag) {
    node.detour = labels.relay_tag;
  }

  // Sing-box >= 1.12.0 使用新的 domain_resolver 写法替代旧字段
  if (lib.semver.matchesRange(version, '>=1.12.0')) {
    delete node.domain_strategy;
    node.domain_resolver = {
      server: 'dns_direct',
      strategy: 'prefer_ipv4',
    };
  }

  // 原地修改后直接返回 node（或省略 return 亦可保留原地修改）
  return node;
}
```

### 示例 3：Mihomo JS 覆写（按条件剔除不兼容节点）

```js
export default function (node, { rawNode, logger }) {
  // 例如剔除无 SNI 的特定高风控节点
  if (rawNode.type === 'vless' && !node.servername) {
    logger.warn('缺少 servername，剔除 Mihomo 节点:', node.name);
    return null;
  }

  // 统一为指定线路补充 dialer-proxy
  if (rawNode.labels?.chain === 'hk-relay') {
    node['dialer-proxy'] = 'HK-Relay';
  }
}
```
