# 缓存 (`lib.cache` & `lib.createCache`)

SubScript 提供持久化在宿主 SQLite 中的两级沙箱缓存 API，均按**当前用户自动隔离**，支持任意可 JSON 序列化的值（对象、数组、字符串、数字、布尔值），并在写入时按秒级 `ttl` 控制过期时间：

1. **全局共享缓存 `lib.cache`**：同一用户下的所有脚本可读写共享。
2. **隔离缓存 `lib.createCache()`**：Hook 风格工厂，按脚本或管线隔离命名空间，互不干扰。

---

## `ttl` 过期时间规则

所有缓存写入相关接口均支持以**秒（seconds）**为单位指定 `ttl`（最小为 `1` 秒，自动向下取整，默认 **`300` 秒**）：

- 支持直接传数字：`600`
- 支持传选项对象：`{ ttl: 600 }`
- **优先级**：单次调用 `get`/`set` 的 `optsOrTtl` > `createCache()` / `chain()` 指定的默认 `ttl` > 系统默认值 `300` 秒。
- **不缓存空值**：在 `get(key, loader, optsOrTtl)` 中，如果 `loader()` 返回 `null` 或 `undefined`，**不会写入缓存**，直接返回 `null`。

---

## 全局共享缓存：`lib.cache`

存储键前缀为 `${user.id}:global:`。同一用户的不同脚本可以通过相同的 `key` 共享数据（如公共配置模板、规则映射）。

!!! note "读取公开远程脚本缓存"
    当 `lib.cache.get(key)` 在当前用户全局空间未命中时，若存在同名且开启「公开缓存键（`cache_key_public = 1`）」的远程脚本缓存（属于全局或当前用户），会自动回退读取该缓存文本。

### 方法列表

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.cache.get` | `(key: string, loader?: () => any \| Promise<any>, optsOrTtl?: number \| { ttl?: number }) => Promise<any>` | 读取缓存；未命中且提供 `loader` 时执行加载并在结果非空时自动按 `ttl` 写入缓存 |
| `lib.cache.set` | `(key: string, value: any, optsOrTtl?: number \| { ttl?: number }) => Promise<boolean>` | 直接写入缓存并设置 `ttl`（秒） |
| `lib.cache.has` | `(key: string) => Promise<boolean>` | 检查缓存键是否存在且未过期 |
| `lib.cache.delete` | `(key: string) => Promise<boolean>` | 删除指定键（别名 `lib.cache.del(key)`）；成功删除返回 `true` |
| `lib.cache.chain` | `(optsOrTtl?: number \| { ttl?: number }) => CacheChain` | 创建批量链式缓存加载器（见下方） |

!!! warning "全局缓存不支持 `clear()`"
    为避免单个脚本误清同用户下其他脚本的共享缓存，`lib.cache` 不提供 `clear()`，请按需使用 `delete(key)`。

### `CacheChain` 链式加载对象

`lib.cache.chain(optsOrTtl?)` 返回一个可链式追加且可直接 `await`（Thenable）的批量加载器：

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `.get(key, loader, getOpts?)` | `(key: string, loader: Function, getOpts?: number \| { ttl?: number }) => CacheChain` | 追加一个待加载缓存项，可为单项单独覆盖 `ttl` |
| `.resolve()` | `() => Promise<Record<string, any>>` | 依次解析所有项并返回 `{ [key]: value }` 字典（也可直接 `await chain`） |

```js
const { tpl, rules } = await lib.cache
  .chain({ ttl: 1800 })
  .get('sb_tpl', () =>
    lib.createGithubFetcher().get().user('org').repo('cfg').file('base.jsonc').ret(),
  )
  .get(
    'extra_rules',
    () => lib.createHttpFetcher().get('https://example.com/rules.json').trust().ret(),
    { ttl: 300 }, // 单项覆盖 TTL 为 5 分钟
  );
```

---

## 隔离缓存：`lib.createCache(...)`

Hook 风格创建独立命名空间缓存，避免不同脚本之间发生键名冲突。

### 调用重载形式

```js
// 1. 零参数：自动按调用顺序分配命名空间 hook_0, hook_1 ...，默认 scope='script', ttl=300
const cache = lib.createCache();

// 2. 直接传默认 TTL（秒）
const shortCache = lib.createCache(60);

// 3. 显式命名空间 + 选项
const dnsCache = lib.createCache('dns_records', { ttl: 120, scope: 'pipeline' });

// 4. 对象参数（name 与 namespace 等价）
const pipeCache = lib.createCache({ namespace: 'geo', scope: 'pipeline', ttl: 3600 });
```

### 选项与作用域（`scope`）

| 选项 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `namespace` / `name` | `string` | `'hook_<调用序号>'` | 命名空间标识（非安全字符自动替换为 `_`） |
| `scope` | `'script' \| 'pipeline'` | `'script'` | `'script'` 仅限当前脚本读写；`'pipeline'` 允许同一管线内的多个脚本共享 |
| `ttl` | `number` | `300` | 该缓存实例的默认过期秒数（最小 `1` 秒） |

### `ScopedCache` 实例属性与方法

| 成员 | 类型 / 签名 | 说明 |
| :--- | :--- | :--- |
| `namespace` | `string` | 实际生效的命名空间 |
| `scope` | `'script' \| 'pipeline'` | 生效作用域 |
| `defaultTtl` | `number` | 实例默认 TTL（秒） |
| `get` | `(key, loader?, optsOrTtl?) => Promise<any>` | 读取或通过 `loader` 加载并缓存 |
| `set` | `(key, value, optsOrTtl?) => Promise<boolean>` | 写入键值，可传单次 `ttl` |
| `has` | `(key) => Promise<boolean>` | 判断键是否有效 |
| `delete` / `del` | `(key) => Promise<boolean>` | 删除单个键 |
| `clear` | `() => Promise<number>` | 清空当前命名空间内的全部缓存，返回被清除的条目数 |

---

## 配合 DNS 返回 `ttl` 缓存结果

当你需要把 DNS 解析结果（或结合 GeoIP 计算出的派生结果）持久化到 SQLite，并严格遵循上游权威 DNS 返回的记录 TTL 时，可以先关闭解析器内置内存缓存（或按需复用），再使用 `cache.set(key, value, ttl)` 动态写入过期时间：

```js
export async function produce({ lib, user, response }) {
  const dnsCache = lib.createCache('node_dns_geo', { scope: 'pipeline', ttl: 300 });
  const resolver = lib.createResolver('https://dns.alidns.com/dns-query', {
    cache: false, // 改由持久化 ScopedCache 统一管理
  });

  async function resolveWithDnsTtl(host) {
    const cacheKey = `v4:${host.toLowerCase()}`;
    const hit = await dnsCache.get(cacheKey);
    if (hit) return hit;

    const res = await resolver.rA(host);
    const first = res.answer[0];
    if (!first) return null;

    const record = {
      ip: first.content,
      country: lib.ip.country(first.content),
    };

    // 取 DNS 返回记录中的最小 TTL，并做 [30s, 3600s] 安全夹紧
    const minTtl = Math.min(...res.answer.map((a) => a.ttl || 0));
    const effectiveTtl = Math.max(30, Math.min(3600, minTtl || 60));

    await dnsCache.set(cacheKey, record, { ttl: effectiveTtl });
    return record;
  }

  const info = await resolveWithDnsTtl('example.com');
  response.type('application/json').send(info || { error: 'unresolvable' });
}
```
