# 节点组筛选脚本 (`node_group`)

节点组筛选脚本（`scriptType: 'node_group'`）在节点组展开成员节点（合并手动勾选节点、关联订阅源节点与标签选择器命中节点）之后执行，用于按业务规则动态过滤或调整该节点组的最终成员列表。

无论是直接在节点组上绑定单个命名脚本、内联匿名脚本，还是绑定一条 `node_group` 管线，系统都会统一按管线方式串联执行。

---

## 入口签名与入参

```js
export default async function (nodes, { group, lib, secret, logger }) {
  // 返回过滤后的节点数组
  return nodes.filter((n) => n && n.labels.disabled !== 'true');
}
```

| 参数 | 类型 | 说明 |
| :--- | :--- | :--- |
| `nodes` | [`InternalNode[]`](../../objects/internal-node.md) | 当前节点组已展开的候选成员节点数组（深拷贝） |
| `group` | `{ id: string, name: string, labels: Record<string, string> }` | 当前节点组的基本信息与标签 |
| `lib` | `Lib` | 完整标准库（`lib.label`、`lib.search`、`lib.region`、`lib.ip` 等） |
| `secret` | [`SecretContext`](../../objects/runtime-context.md#secret) | 读取加密 Secret |
| `logger` | [`LoggerContext`](../../objects/runtime-context.md#logger) | 调试与审计日志 |

---

## 返回值约定

| 返回值 | 处理逻辑 |
| :--- | :--- |
| **`Array`** | 逐项解析数组元素（详见下方规则），保留有效节点 |
| **`undefined`** | 保持原 `nodes` 列表不变 |
| **`null`** | 清空该节点组（返回 `[]`） |
| **其他类型** | 抛出错误：`NodeGroup script must return an array, undefined, or null` |

### 返回数组元素的灵活写法

当返回数组时，引擎对每个下标 `i` 的元素 `item` 按以下规则处理：

- `null`、`undefined`、`false`：**剔除**该项。
- `true`：**保留**原数组对应下标的节点 `nodes[i]`（方便直接配合 `nodes.map(...)` 返回布尔判断）。
- 节点对象（`object`）：直接保留该节点对象。

!!! note "节点组成员最终以节点 ID 关联"
    节点组筛选管线结束后，系统会提取保留节点的 `node.nodeMeta.id` 作为该节点组最终生效的 `nodeIds`（用于逻辑策略组 `selector` / `urltest` 展开及节点组覆写继承）。因此，请不要在节点组筛选脚本中伪造不存在于当前用户节点池的新 ID。

---

## 实战示例

### 示例 1：常规 `filter` 过滤

```js
export default function (nodes, { group, lib, logger }) {
  const kept = nodes.filter((n) => {
    if (!n || n.name.includes('Disable')) return false;
    // 剔除已标记禁用的节点
    if (n.labels?.disabled === 'true') return false;
    return true;
  });

  logger.debug(`节点组 [${group.name}] 筛选: ${nodes.length} -> ${kept.length}`);
  return kept;
}
```

### 示例 2：`map` 风格（返回 `null` 或 `boolean`）

```js
export default function (nodes, { lib }) {
  // 返回 true 保留原位置节点，返回 false / null 则移除
  return nodes.map((n) => {
    if (!n) return null;
    const region = lib.region.detect(n.name);
    return region ? ['HK', 'TW', 'SG', 'JP'].includes(region.cca2) : false;
  });
}
```

### 示例 3：按节点组自身标签动态匹配成员

```js
export default function (nodes, { group, lib }) {
  // 例如节点组自身设置了标签 target_region=HK
  const wantRegion = group.labels?.target_region;
  if (!wantRegion) return nodes;

  return lib.label.filter(nodes, `region=${wantRegion} && disabled!=true`);
}
```
