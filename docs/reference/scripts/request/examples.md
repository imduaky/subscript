# 请求脚本实战示例

本页提供可直接用于测试与生产参考的完整请求脚本示例，覆盖 **客户端 IP + ECS DNS 解析 + GeoIP/地区打标 + Sing-box/Mihomo 自适应输出** 以及 **多脚本管线协作**。

---

## 示例 1：客户端 ECS 解析 + 地区打标 + 自适应输出

本示例演示：

1. 使用 `configure` 声明可被 URL Query / Header 动态覆盖的参数；
2. 利用 `request.ip` 为 DoH 解析器动态传入 ECS 子网，并对解析结果结合 DNS 返回 `ttl` 做持久化缓存；
3. 结合 `lib.region.detect()`、`lib.ip.country()` 与 `lib.region.info()` 为节点自动补充地区标签与国旗前缀；
4. 根据 `ua`（或参数强制指定）分别输出 Sing-box JSON 或 Mihomo YAML。

```js
export const configure = () => ({
  target: {
    type: 'select',
    defaultValue: 'auto',
    name: '目标格式',
    description: 'auto 根据客户端 User-Agent 自动选择 sing-box 或 mihomo',
    options: ['auto', 'sing-box', 'mihomo'],
    requestControl: { enabled: true, query: 'target' },
  },
  enable_override: {
    defaultValue: true,
    name: '启用覆写',
    description: '生成节点时应用节点与节点组绑定的平台覆写',
    requestControl: { enabled: true, query: 'override', header: 'X-Sub-Override' },
  },
  resolve_domain: {
    defaultValue: false,
    name: '就近解析节点域名',
    description: '使用客户端 IP 作为 ECS 将节点域名预解析为 IPv4',
    requestControl: { enabled: true, query: 'resolve' },
  },
});

export async function produce({ lib, config, user, request, response, ua, logger }) {
  const proxies = user.proxies({ labels: 'disabled!=true' });

  // 1. 仅当客户端为公网 IP 时将其作为 ECS 子网（IPv4 自动按 /24 掩码）
  const clientEcs =
    request.ip && !lib.ip.isPrivate(request.ip) ? request.ip : undefined;
  const clientCountry = clientEcs ? lib.ip.country(clientEcs) : null;
  logger.info('客户端 IP:', request.ip || 'unknown', '归属:', clientCountry || 'N/A');

  const resolver = lib.createResolver('https://dns.alidns.com/dns-query', {
    timeout: 3000,
    subnet: clientEcs,
    cache: false, // 交由下方 ScopedCache 持久化缓存
  });
  const dnsCache = lib.createCache('ecs_dns', { ttl: 300 });

  // 2. 逐节点补充地区识别，并按需执行 ECS 域名预解析
  const enriched = [];
  for (const node of proxies) {
    const server = node.config?.server;
    let resolvedIp = server && lib.ip.isValid(server) ? server : '';

    if (config.resolve_domain && server && !lib.ip.isValid(server)) {
      const cacheKey = `${clientCountry || 'any'}:${server.toLowerCase()}`;
      let ip = await dnsCache.get(cacheKey);
      if (!ip) {
        try {
          const dnsRes = await resolver.rA(server);
          const first = dnsRes.answer[0];
          if (first) {
            ip = first.content;
            const ttl = Math.max(30, Math.min(3600, first.ttl || 120));
            await dnsCache.set(cacheKey, ip, { ttl });
          }
        } catch (err) {
          logger.warn('DNS 解析失败:', server, err.message);
        }
      }
      if (ip) {
        resolvedIp = ip;
        node.config.server = ip;
      }
    }

    // 地区识别：优先节点名 -> 其次 IP 本地 GeoIP
    const region =
      lib.region.detect(node.name) ||
      (resolvedIp ? lib.region.info(lib.ip.country(resolvedIp)) : null);

    if (region) {
      node.labels = { ...node.labels, region: region.cca2 };
      if (!node.name.includes(region.flag)) {
        node.name = `${region.flag} ${node.name}`;
      }
    }
    enriched.push(node);
  }

  // 3. 决定输出平台
  const target =
    config.target !== 'auto'
      ? config.target
      : ua.isMihomo
        ? 'mihomo'
        : 'sing-box';

  if (target === 'mihomo') {
    const mihomo = lib.createMihomo();
    const { proxies: mhProxies, 'proxy-groups': mhGroups } = mihomo.produceSplit(enriched, {
      enableOverride: config.enable_override,
    });

    const yamlDoc = lib.yaml.dump(
      {
        'mixed-port': 7890,
        mode: 'rule',
        proxies: mhProxies,
        'proxy-groups': mhGroups,
        rules: ['MATCH,DIRECT'],
      },
      { indent: 2, lineWidth: -1, noRefs: true },
    );

    response
      .header('X-SubScript-Target', `mihomo/${mihomo.version}`)
      .type('text/yaml; charset=utf-8')
      .send(yamlDoc);
    return null;
  }

  const singbox = lib.createSingBox();
  const { outbounds, endpoints } = singbox.produceSplit(enriched, {
    enableOverride: config.enable_override,
  });

  response
    .header('X-SubScript-Target', `sing-box/${singbox.version}`)
    .type('application/json; charset=utf-8')
    .send({
      log: { level: singbox.ua.SFI ? 'warn' : 'info' },
      endpoints,
      outbounds: [...outbounds, { type: 'direct', tag: 'direct' }],
    });
  return null;
}
```

---

## 示例 2：多脚本管线（`prev` 传递与提前终止）

将逻辑拆分为「阶段 1：节点筛选与模板拉取」和「阶段 2：配置组装与响应输出」，方便管理员提供基础阶段、普通用户在前后插入自定义私有脚本。

### 阶段 1：准备数据并写入 `prev`

```js
export const configure = () => ({
  region_filter: {
    defaultValue: '(region=HK || region=SG || region=JP)',
    name: '地区标签筛选',
    requestControl: { enabled: true, query: 'filter' },
  },
});

export async function produce({ lib, config, user, response, logger }) {
  const nodes = user.proxies({ labels: config.region_filter });
  if (nodes.length === 0) {
    // 无可用节点时返回 404，自动短路跳过后续脚本
    response.code(404).send({ error: '没有匹配条件的可用节点' });
    return null;
  }

  // 拉取并缓存基础模板（TTL 30 分钟）
  const pipeCache = lib.createCache('templates', { scope: 'pipeline', ttl: 1800 });
  const baseTplText = await pipeCache.get('sb_base', () =>
    lib
      .createGithubFetcher()
      .get()
      .user('my-org')
      .repo('sub-templates')
      .branch('main')
      .file('sing-box/base.jsonc')
      .ret(),
  );

  logger.info('阶段 1 筛选节点数:', nodes.length);

  // 返回普通对象：自动 deepMerge 进下游脚本的 prev
  return {
    selectedNodes: nodes,
    baseTemplate: lib.jsonc.parse(baseTplText),
  };
}
```

### 阶段 2：消费 `prev` 并输出最终响应

```js
export async function produce({ lib, prev, response }) {
  const singbox = lib.createSingBox();
  const { outbounds, endpoints } = singbox.produceSplit(prev.selectedNodes || [], {
    enableOverride: true,
  });

  const finalConfig = lib.deepMerge(prev.baseTemplate || {}, {
    endpoints,
    outbounds: [
      ...(prev.baseTemplate?.outbounds || []),
      ...outbounds,
    ],
  });

  response
    .type('application/json; charset=utf-8')
    .send(finalConfig);

  // 明确返回 null 防止后续还有其他脚本继续修改响应
  return null;
}
```
