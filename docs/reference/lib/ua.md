# User-Agent (`lib.ua`)

`lib.ua` 提供跨平台 User-Agent 解析与 SemVer 比较能力。在请求脚本和订阅源脚本中，当前请求的解析结果还会直接通过顶层参数 `ua` 与 `request.ua` 注入，无需手动重复解析。

---

## 方法与属性

| 成员 | 签名 / 类型 | 说明 |
| :--- | :--- | :--- |
| `lib.ua.raw` | `string` | 当前请求的原始 `User-Agent` 字符串（无请求上下文时为 `""`） |
| `lib.ua.parse` | `(uaStr?: string) => UaInfo` | 通用解析器，自动识别 Sing-box 与 Mihomo 生态客户端；省略 `uaStr` 时默认解析 `lib.ua.raw` |
| `lib.ua.parseSingBox` | `(uaStr?: string) => SingBoxUa` | 仅按 Sing-box 规则解析，详见 [`SingBoxUa`](sing-box.md#singboxua-对象) |
| `lib.ua.parseMihomo` | `(uaStr?: string) => MihomoUa` | 仅按 Mihomo 规则解析，详见 [`MihomoUa`](mihomo.md#mihomoua-对象) |
| `lib.ua.parseSemver` | `(ver: string) => SemverInfo` | 解析语义化版本号（与 `lib.semver.parse` 相同） |
| `lib.ua.compare` | `(v1: string, v2: string) => -1 \| 0 \| 1` | 比较两个版本号大小（与 `lib.semver.compare` 相同） |
| `lib.ua.matchesRange` | `(version: string, range: string) => boolean` | 判断版本号是否落入指定范围（与 `lib.semver.matchesRange` 相同） |

---

## 通用 `UaInfo` 对象

`lib.ua.parse(uaStr?)`（以及请求脚本的 `ua` / `request.ua`）返回统一的 `UaInfo` 对象：

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `raw` | `string` | 去除首尾空白后的原始 UA 字符串 |
| `target` | `'sing-box' \| 'mihomo' \| 'unknown'` | 识别出的目标核心平台 |
| `client` | `string` | 具体客户端标识：Sing-box 为 `'SFM'`/`'SFI'`/`'SFT'`/`'SFA'`/`'SFD'`/`'SFW'`/`'SFL'`/`'sing-box'`；Mihomo 为 `'mihomo'`/`'clash-verge-rev'`/`'flclash'`；未识别为 `'unknown'` |
| `platform` | `string` | 客户端操作系统：`'macos'`/`'ios'`/`'tvos'`/`'android'`/`'windows'`/`'linux'`/`'daemon'`/`'unknown'` |
| `version` | `SemverInfo` | 识别出的主版本结构（见下方 `SemverInfo`） |
| `versionString` | `string` | 主版本完整字符串（等同 `version.full`，未识别为 `""`） |
| `isSingBox` | `boolean` | 是否匹配 Sing-box 生态客户端 |
| `isMihomo` | `boolean` | 是否匹配 Mihomo 生态客户端 |
| `language` | `string` | 客户端声明的语言代码（如 `'zh-Hans-CN'`，仅 Sing-box 官方客户端提供） |
| `isZhCN` | `boolean` | 语言是否为简体中文（如 `zh-Hans-CN`、`zh_CN`） |
| `isZhTW` | `boolean` | 语言是否为繁体中文（含 `Hant`/`TW`/`HK`/`MO`） |
| `isEnUS` | `boolean` | 语言是否为英语（`en*`） |
| `isFa` | `boolean` | 语言是否为波斯语（`fa*`） |
| `isRu` | `boolean` | 语言是否为俄语（`ru*`） |
| `singBox` | [`SingBoxUa`](sing-box.md#singboxua-对象) | 完整的 Sing-box 专项解析对象 |
| `mihomo` | [`MihomoUa`](mihomo.md#mihomoua-对象) | 完整的 Mihomo 专项解析对象 |

### `SemverInfo` 对象

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `full` | `string` | 规范化完整版本（去除前导 `v`，补全 3 段，如 `'1.14.0-alpha.26'`）；解析失败时为 `""` |
| `major` | `number` | 主版本号 |
| `minor` | `number` | 次版本号 |
| `patch` | `number` | 修订版本号 |
| `prerelease` | `string` | 预发布标识（如 `'alpha.26'`、`'beta.6'`） |
| `build` | `string` | 构建元数据（`+` 后内容） |
| `alphaVersion` | `number` | 若预发布段包含 `alpha.<N>` 则提取数字 `N`，否则为 `0` |

---

## 使用示例

```js
// 1. 解析 Sing-box 1.14+ 官方客户端
const sb = lib.ua.parse('SFM (sing-box 1.14.11; language zh-Hans-CN)');
// => {
//   raw: "SFM (sing-box 1.14.11; language zh-Hans-CN)",
//   target: "sing-box",
//   client: "SFM",
//   platform: "macos",
//   version: { full: "1.14.11", major: 1, minor: 14, patch: 11, prerelease: "", build: "", alphaVersion: 0 },
//   versionString: "1.14.11",
//   isSingBox: true,
//   isMihomo: false,
//   language: "zh-Hans-CN",
//   isZhCN: true,
//   ...
// }

// 2. 解析 FlClash（自动识别平台，不会被其中的 clash-verge 字样误判）
const fl = lib.ua.parse('FlClash/v0.8.80 clash-verge Platform/android');
// => {
//   target: "mihomo",
//   client: "flclash",
//   platform: "android",
//   versionString: "0.8.80",
//   isSingBox: false,
//   isMihomo: true,
//   ...
// }

// 3. 根据请求 UA 自动路由生成不同客户端配置
export async function produce({ lib, user, ua, response }) {
  const proxies = user.proxies();
  if (ua.isMihomo) {
    const mihomo = lib.createMihomo();
    const { proxies: list, 'proxy-groups': groups } = mihomo.produceSplit(proxies, { enableOverride: true });
    response.type('text/yaml; charset=utf-8').send(lib.yaml.dump({ proxies: list, 'proxy-groups': groups }, { noRefs: true }));
    return null;
  }

  const singbox = lib.createSingBox();
  const { outbounds, endpoints } = singbox.produceSplit(proxies, { enableOverride: true });
  response.type('application/json; charset=utf-8').send({ outbounds, endpoints });
}
```

## SemVer 工具

`lib.ua.parseSemver`、`lib.ua.compare`、`lib.ua.matchesRange` 与 [`lib.semver`](index.md#libsemver) 完全等价，详见基础工具章节。
