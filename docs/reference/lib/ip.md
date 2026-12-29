# IP 与 GeoIP (`lib.ip`)

`lib.ip` 在沙箱内集成了纯 JS 的 **`ip-address`**、**`cidr-tools`**、常用 CIDR/私网判定工具，以及宿主桥接的本地 **IPinfo Lite MMDB** 地理位置查询（零外网开销）。

---

## 快捷校验与解析

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.ip.parse` | `(raw: string) => Address4 \| Address6` | 自动识别并返回 `Address4` 或 `Address6` 实例（支持带 `/prefix` 的 CIDR）；格式非法时抛出 `AddressError` |
| `lib.ip.isValid` | `(raw: string) => boolean` | 判断是否为合法 IPv4 / IPv6（允许带前缀长度） |
| `lib.ip.isV4` | `(raw: string) => boolean` | 判断是否为合法 IPv4（允许带 `/prefix`） |
| `lib.ip.isV6` | `(raw: string) => boolean` | 判断是否为合法 IPv6（允许带 `/prefix`） |
| `lib.ip.isPrivate` | `(raw: string) => boolean` | 判断是否为私有、保留或非法 IP 地址（自动展开 `::ffff:x.x.x.x` 映射地址） |

`isPrivate()` 判定为 `true` 的网段包含：

- **IPv4**：`0.0.0.0/8`、`10.0.0.0/8`、`100.64.0.0/10`（CGNAT）、`127.0.0.0/8`、`169.254.0.0/16`（链路本地与云元数据）、`172.16.0.0/12`、`192.0.0.0/24`、`192.0.2.0/24`、`192.168.0.0/16`、`198.18.0.0/15`、`198.51.100.0/24`、`203.0.113.0/24`、`224.0.0.0/4`、`240.0.0.0/4`。
- **IPv6**：`::`、`::1`、`fc00::/7`（ULA）、`fe80::/10`（链路本地）、`ff00::/8`（多播）以及映射到上述 IPv4 的 `::ffff:` 地址。

```js
lib.ip.isValid('2001:db8::/32');  // => true
lib.ip.isV4('1.1.1.1');           // => true
lib.ip.isV6('2606:4700::1111');   // => true
lib.ip.isPrivate('100.64.0.1');   // => true
lib.ip.isPrivate('1.1.1.1');      // => false
```

---

## CIDR 信息与包含判定

### `lib.ip.cidr(raw)`

计算给定 IP 或 CIDR 网段的起止地址与规模。

- **签名**：`lib.ip.cidr(raw: string): CidrInfo`

| 返回字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `version` | `4 \| 6` | IP 协议版本 |
| `address` | `string` | 去除前缀后缀后的主机地址 |
| `cidr` | `string` | 规范化的网络 CIDR（如 `'192.168.1.0/24'`） |
| `network` | `string` | 网络起始地址（同 `start`） |
| `start` | `string` | 网段首个地址 |
| `end` | `string` | 网段最后一个地址 |
| `prefixLength` | `number` | 前缀位数（如 `24`、`64`） |
| `subnetMask` | `string` | 子网前缀后缀字符串（如 `'/24'`） |
| `size` | `number \| string` | 网段地址总数；当主机位数 `> 53`（常见于 IPv6）时返回精确十进制字符串避免浮点精度丢失 |

```js
lib.ip.cidr('192.168.1.42/24');
// => {
//   version: 4,
//   address: '192.168.1.42',
//   cidr: '192.168.1.0/24',
//   network: '192.168.1.0',
//   start: '192.168.1.0',
//   end: '192.168.1.255',
//   prefixLength: 24,
//   subnetMask: '/24',
//   size: 256
// }
```

### `lib.ip.inCidr(ipStr, cidrStr)`

判断某个 IP（或子网）是否落入指定 CIDR 网段内。若地址版本不一致（如 IPv4 对 IPv6）或格式无效，安全返回 `false` 而不抛错。

```js
lib.ip.inCidr('10.20.30.40', '10.0.0.0/8');      // => true
lib.ip.inCidr('2606:4700::1', '2606:4700::/32'); // => true
lib.ip.inCidr('1.1.1.1', '2606:4700::/32');      // => false
```

---

## `cidr-tools` 完整集合运算

`lib.ip` 直接导出了 `cidr-tools` 的全部 CIDR 集合函数（支持 IPv4 与 IPv6）：

| 方法 | 说明 |
| :--- | :--- |
| `lib.ip.mergeCidr(cidrs)` | 合并重叠或相邻的 CIDR 列表 |
| `lib.ip.excludeCidr(baseCidrs, excludeCidrs)` | 从基础 CIDR 集合中剔除指定网段 |
| `lib.ip.overlapCidr(a, b)` | 判断两组 CIDR 是否存在交集 |
| `lib.ip.containsCidr(a, b)` | 判断 `a` 是否完全包含 `b` |
| `lib.ip.expandCidr(cidrs)` | 展开 CIDR 为单个 IP 地址数组（注意避免对过大网段调用） |
| `lib.ip.normalizeCidr(cidrs)` | 规范化 CIDR 表达形式 |
| `lib.ip.parseCidr(cidr)` | 解析单个 CIDR 为底层起止整数范围对象 |

```js
lib.ip.mergeCidr(['10.0.0.0/24', '10.0.1.0/24']);
// => ['10.0.0.0/23']

lib.ip.excludeCidr('10.0.0.0/24', '10.0.0.128/25');
// => ['10.0.0.0/25']
```

---

## `ip-address` 原生构造器

`lib.ip` 同时导出 `ip-address` 的核心构造器与命名空间，供需要底层位运算、IPv6 压缩/展开或子网划分的脚本使用：

- `lib.ip.Address4`
- `lib.ip.Address6`
- `lib.ip.AddressError`
- `lib.ip.v6`

```js
const v6Addr = new lib.ip.Address6('2001:0db8:0000:0000::1');
v6Addr.correctForm();    // => "2001:db8::1"
v6Addr.canonicalForm();  // => "2001:0db8:0000:0000:0000:0000:0000:0001"
```

---

## 本地 GeoIP 查询（IPinfo Lite MMDB）

后端加载本地 `.mmdb` 数据库（兼容 IPinfo Lite 与 MaxMind 格式）后，脚本可通过同步方法以微秒级延迟查询公网 IP 的国家与 ASN 信息。

### `lib.ip.country(ipStr)`

- **签名**：`lib.ip.country(ipStr: string): string | null`
- **返回值**：ISO 3166-1 alpha-2 两位大写国家/地区代码（CCA2，如 `'US'`、`'HK'`、`'JP'`）；当 IP 为私有/非法地址、MMDB 未加载或无匹配记录时返回 `null`。

### `lib.ip.geo(ipStr)`

- **签名**：`lib.ip.geo(ipStr: string): GeoIpInfo | null`
- **返回值**：`GeoIpInfo` 对象或 `null`。

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `ip` | `string` | 清理后的查询 IP（已去除 `::ffff:` 前缀） |
| `countryCode` | `string` | 两位大写国家代码（CCA2），如 `'US'` |
| `country` | `string` | 英文国家/地区名，如 `'United States'` |
| `continentCode` | `string` | 大洲代码，如 `'NA'`、`'AS'` |
| `continent` | `string` | 大洲英文名，如 `'North America'` |
| `asn` | `string` | 自治系统编号，如 `'AS13335'` |
| `asName` | `string` | 自治系统组织名称，如 `'Cloudflare, Inc.'` |
| `asDomain` | `string` | 自治系统主域名，如 `'cloudflare.com'` |

```js
const cca2 = lib.ip.country('1.1.1.1');
// => "AU" (或对应 MMDB 中的两位代码)

const info = lib.ip.geo('1.1.1.1');
// => {
//   ip: "1.1.1.1",
//   countryCode: "AU",
//   country: "Australia",
//   continentCode: "OC",
//   continent: "Oceania",
//   asn: "AS13335",
//   asName: "Cloudflare, Inc.",
//   asDomain: "cloudflare.com"
// }

// 结合 lib.region 获取国旗与中文名
const region = cca2 ? lib.region.info(cca2) : null;
```

---

## 后端 GeoIP 数据库配置与自动更新机制

GeoIP 查询依赖宿主后端的 `GeoIpService`，其加载顺序与更新策略均通过后端环境变量控制：

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `SUBSCRIPT_GEOIP_MMDB_PATH` | `./data/ipinfo_lite.mmdb` | 运行时主 MMDB 路径（自动更新下载后的写入目标） |
| `SUBSCRIPT_GEOIP_BUNDLED_MMDB_PATH` | `./assets/ipinfo_lite.mmdb` | 内置回退 MMDB 路径；主路径不存在时自动回退至此路径 |
| `SUBSCRIPT_GEOIP_MMDB_URL` | `""` | 自定义 MMDB 下载直链（适合自建镜像或私有库） |
| `SUBSCRIPT_IPINFO_TOKEN` | `""` | IPinfo API Token；配置后自动从 IPinfo 官方接口拉取 `ipinfo_lite.mmdb` |
| `SUBSCRIPT_GEOIP_AUTO_UPDATE` | `false` | 设为 `'true'` 时启用默认 GitHub 数据分支自动更新 |
| `SUBSCRIPT_GEOIP_UPDATE_INTERVAL_MS` | `86400000` (24h) | 后台定时更新间隔（毫秒），最小限制为 `60000` ms |

### 下载源优先级与安全细节

1. **启动宽容**：若主路径与内置路径均不存在，服务正常启动不崩溃，`lib.ip.country()` / `lib.ip.geo()` 返回 `null`。
2. **自动更新默认关闭**：仅当以下配置之一被显式设置时才启用后台拉取，优先级从高到低为：
   1. `SUBSCRIPT_GEOIP_MMDB_URL`（使用自定义镜像 URL）
   2. `SUBSCRIPT_IPINFO_TOKEN`（自动拼接 `https://ipinfo.io/data/ipinfo_lite.mmdb?token=<token>`）
   3. `SUBSCRIPT_GEOIP_AUTO_UPDATE=true`（拉取 SubScript 默认数据分支 `https://raw.githubusercontent.com/imduaky/subscript/mmdb-data/ipinfo_lite.mmdb`）
3. **原子校验替换**：后台下载限制单文件不超过 `100 MiB`（超时 60s，最多 5 跳重定向），会先在内存中通过 `mmdb-lib` 校验完整结构合法性，再经临时文件原子重命名替换主文件并热切换内存 Reader。
