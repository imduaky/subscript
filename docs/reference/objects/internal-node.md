# 内部节点对象 (`InternalNode` & `NodeMeta`)

`InternalNode` 是 SubScript 在脚本引擎中流转的统一规范节点模型（Canonical Schema）。无论是通过 `user.proxies()` 查询、由 `singbox.parse()` / `mihomo.parse()` 解析，还是在 `subscribe`、`node_group`、`node` 与 `override`（`rawNode`）脚本中传递，均采用此精简结构。

---

## `InternalNode` 结构

| 顶层字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `name` | `string` | 节点名称（对应 Sing-box 的 `tag` 或 Mihomo 的 `name`） |
| `type` | `string` | 小写协议类型标识（见下方支持协议列表） |
| `config` | `object` | 协议通用配置字段（如 `server`、`server_port`、`password`、`uuid`、`tls`、`transport`、`multiplex`、`udp_over_tcp` 等） |
| `labels` | `Record<string, string>` | Kubernetes 风格键值对标签（键按字典序升序归一化，值必须为不含空白字符的字符串） |
| `nodeMeta` | [`NodeMeta`](#nodemeta-对象) | 节点元数据、来源归属与平台覆写绑定（生成最终客户端配置时会被**自动剥离**） |

### 支持的节点 `type`

| 分类 | 支持的 `type` 值 |
| :--- | :--- |
| **代理出站（Proxy）** | `shadowsocks`、`vmess`、`vless`、`trojan`、`hysteria`、`hysteria2`、`tuic`、`anytls`、`shadowtls`、`socks`、`http`、`ssh`、`tor`、`naive`、`snell`、`direct`、`block` |
| **端点（Endpoint）** | `wireguard`、`tailscale` |
| **逻辑策略组（Group）** | `selector`、`urltest` |

---

## `NodeMeta` 对象

`nodeMeta` 集中存放节点在 SubScript 平台内的管理元数据，避免污染核心协议字段：

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `string \| undefined` | 节点唯一 ID；手动节点为数据库 UUID，订阅源解析节点自动加命名空间前缀 `subnode:<sourceId>:<id>` |
| `isPrivate` | `boolean` | 是否为当前用户的私有节点（`false` 表示全局共享节点） |
| `notes` | `string \| undefined` | 节点备注（非空时存在） |
| `subscriptionId` | `string \| undefined` | 来源订阅源 ID（仅来自上游订阅源的节点存在） |
| `subscriptionName` | `string \| undefined` | 来源订阅源名称（仅来自上游订阅源的节点存在） |
| `overrides` | `Record<string, any>` | 按目标平台 ID（如 `'sing-box'`、`'mihomo'`）索引的命名覆写 / 覆写管线绑定 |
| `anonymousOverrides` | `Record<string, any>` | 按目标平台 ID 索引的匿名覆写条目或有序数组（解析外部配置时无法映射的专有字段自动存放于此） |

!!! info "`nodeMeta` 自动剥离保证"
    调用 `singbox.produce()` / `produceSplit()` 或 `mihomo.produce()` / `produceSplit()` 生成最终节点时，SubScript 会在所有转换与覆写步骤完成后**自动删除 `nodeMeta`**，绝不会将其泄露到客户端配置中。

---

## 典型示例

```json
{
  "name": "香港 IPLC 01",
  "type": "vless",
  "config": {
    "server": "hk01.example.com",
    "server_port": 443,
    "uuid": "550e8400-e29b-41d4-a716-446655440000",
    "flow": "xtls-rprx-vision",
    "packet_encoding": "xudp",
    "tls": {
      "enabled": true,
      "server_name": "www.example.com",
      "utls_fingerprint": "chrome",
      "reality": {
        "enabled": true,
        "public_key": "...",
        "short_id": "abcd1234"
      }
    }
  },
  "labels": {
    "line": "iplc",
    "region": "HK"
  },
  "nodeMeta": {
    "id": "subnode:src_01:hk01",
    "isPrivate": false,
    "subscriptionId": "src_01",
    "subscriptionName": "Main Airport",
    "overrides": {
      "sing-box": ["ov_dialer_ipv4"]
    },
    "anonymousOverrides": {
      "mihomo": {
        "format": "json",
        "content": { "client-fingerprint": "chrome" }
      }
    }
  }
}
```

---

## 脚本操作注意事项

1. **标签修改规范**：请直接读写顶层 `node.labels`（如 `node.labels.region = 'HK'`）。值须符合 K8s 标签规范（1–63 字符，仅允许字母、数字、`.`、`_`、`-`，首尾为字母或数字，不含空格）；订阅源脚本输出时会自动将原始类型值转为字符串并校验。
2. **保留 `nodeMeta.id`**：在[单节点脚本](../scripts/node/index.md)中若返回全新对象而非修改原 `node`，宿主会自动回填 `nodeMeta.id` 以维持下游覆写与节点组引用关系，但仍建议用 `{ ...node, name: '...' }` 展开保留原字段。
3. **覆写中的只读原始节点**：在[平台覆写脚本](../scripts/override/index.md)中，上下文提供的 `rawNode` 是经过深度冻结（`Object.freeze`）的 `InternalNode` 快照，任何修改尝试在严格模式下均会报错。
