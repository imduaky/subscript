# 订阅源脚本实战示例

本页展示针对 **Mihomo YAML** 与 **Sing-box JSON / JSONC** 上游订阅源的常见处理脚本：包括使用 `lib.yaml.load` 解析配置、剔除提示/过期节点、结合 `lib.region.detect()` 与 `lib.ip.country()` 自动写入 `n.labels`。

---

## 示例 1：Mihomo 订阅源解析与自动地区打标

```js
export default async function (content, { lib, response, subscription, logger }) {
  // js-yaml v4 请使用 lib.yaml.load（已移除 v3 的 safeLoad）
  const cfg = lib.yaml.load(content, { json: true });
  const mihomo = lib.createMihomo();

  // 解析上游 proxies 数组为内部规范节点
  const nodes = mihomo.parse(cfg?.proxies || []);

  if (response?.headers?.['subscription-userinfo']) {
    logger.info(`[${subscription.name}] 上游流量头:`, response.headers['subscription-userinfo']);
  }

  // 过滤常见的机场提示/到期信息伪节点
  const infoPattern = /(剩余流量|距离下次重置|套餐到期|官网|到期时间|Traffic|Expire)/i;

  return nodes
    .filter((n) => n && n.name && !infoPattern.test(n.name))
    .map((n) => {
      // 1. 优先从节点名称探测地区；若未命中且服务器为公网 IP，则回退本地 MMDB GeoIP
      let region = lib.region.detect(n.name);
      if (!region && n.config?.server && lib.ip.isValid(n.config.server)) {
        const cca2 = lib.ip.country(n.config.server);
        if (cca2) region = lib.region.info(cca2);
      }

      // 2. 直接写入顶层 n.labels（遵循 K8s 标签规范：无空格字符串）
      if (region) {
        n.labels.region = region.cca2;
        n.labels.region3 = region.cca3;
      } else {
        n.labels.region = 'UNKNOWN';
      }

      // 3. 按名称标记禁用或专线标签
      if (n.name.includes('Disable') || n.name.includes('维护')) {
        n.labels.disabled = 'true';
      }
      if (/IPLC|IEPL/i.test(n.name)) {
        n.labels.line = 'iplc';
      }

      return n;
    });
}
```

---

## 示例 2：Sing-box 订阅源解析（兼容 JSONC + DNS 回退 GeoIP）

当上游 Sing-box 配置包含注释，且节点名称不含地区关键词、服务器为域名时，可以结合 `lib.jsonc.parse()`、`lib.createResolver()` 与 `lib.ip.country()` 完成自动归属识别与名称规范化：

```js
export default async function (content, { lib, logger }) {
  // 兼容标准 JSON 以及带注释/尾随逗号的 JSONC
  const errors = [];
  const cfg = lib.jsonc.parse(content, errors, { allowTrailingComma: true });
  if (!cfg || errors.length > 0) {
    throw new Error('无法解析上游 Sing-box 配置');
  }

  const singbox = lib.createSingBox();
  const rawList = [...(cfg.outbounds || []), ...(cfg.endpoints || [])];
  const nodes = singbox.parse(rawList);

  const resolver = lib.createResolver('https://dns.google/dns-query', { timeout: 3000 });
  const result = [];

  for (const n of nodes) {
    // 跳过内置直连、阻断与策略组
    if (['direct', 'block', 'selector', 'urltest'].includes(n.type)) {
      continue;
    }

    let region = lib.region.detect(n.name);

    // 名称无法识别时，通过服务器 IP 或快速 DNS 解析反查 GeoIP
    if (!region && n.config?.server) {
      let targetIp = lib.ip.isValid(n.config.server) ? n.config.server : '';
      if (!targetIp) {
        try {
          const ips = await resolver.r(n.config.server);
          targetIp = ips[0] || '';
        } catch (err) {
          logger.debug('跳过无法解析的节点域名:', n.config.server, err.message);
        }
      }
      if (targetIp) {
        const cca2 = lib.ip.country(targetIp);
        if (cca2) region = lib.region.info(cca2);
      }
    }

    if (region) {
      n.labels.region = region.cca2;
      n.labels.country = region.cca3;
      // 若原名称缺少国旗前缀则自动补全
      if (!n.name.includes(region.flag)) {
        n.name = `${region.flag} ${n.name}`;
      }
    }

    result.push(n);
  }

  return result;
}
```
