# 国家与地区 (`lib.region`)

`lib.region` 是纯 JavaScript 实现的 ISO 3166-1 国家/地区元数据与代理节点名称地区识别库，直接内置于沙箱运行，无网络或宿主 I/O 开销。常与 [`lib.ip.country()`](ip.md#libipcountryipstr) 搭配，为节点自动规范化标签和名称。

---

## `RegionInfo` 结构

`info()`、`detect()` 与 `list()` 返回的地区对象均采用以下扁平结构（每次返回均为独立副本，修改不会影响内部字典）：

| 字段 | 类型 | 示例 | 说明 |
| :--- | :--- | :--- | :--- |
| `cca2` | `string` | `'HK'` | ISO 3166-1 alpha-2 两位大写国家/地区代码 |
| `cca3` | `string` | `'HKG'` | ISO 3166-1 alpha-3 三位大写国家/地区代码 |
| `name` | `string` | `'Hong Kong'` | 英文常用名称 |
| `zhName` | `string` | `'香港'` | 简体中文常用名称 |
| `flag` | `string` | `'🇭🇰'` | 对应的 Regional Indicator 国旗 Emoji |

---

## 方法参考

### `lib.region.cca2ToCca3(code)`

将两位国家代码（CCA2）转换为三位代码（CCA3）。忽略首尾空格与大小写；非法或非两位代码返回 `null`。

```js
lib.region.cca2ToCca3('hk');  // => "HKG"
lib.region.cca2ToCca3('US');  // => "USA"
lib.region.cca2ToCca3('XX');  // => null
```

### `lib.region.cca3ToCca2(code)`

将三位国家代码（CCA3）转换为两位代码（CCA2）。非法或非三位代码返回 `null`。

```js
lib.region.cca3ToCca2('SGP'); // => "SG"
lib.region.cca3ToCca2('jpn'); // => "JP"
lib.region.cca3ToCca2('ZZZ'); // => null
```

### `lib.region.flag(code)`

根据 CCA2、CCA3 或常见别名 `'UK'`（自动映射为 `'GB'`）返回国旗 Emoji；未匹配时返回空字符串 `""`。

```js
lib.region.flag('JP');   // => "🇯🇵"
lib.region.flag('SGP');  // => "🇸🇬"
lib.region.flag('UK');   // => "🇬🇧"
lib.region.flag('???');  // => ""
```

### `lib.region.name(code, lang = 'en')`

返回指定地区代码的英文或中文名称。接受 CCA2、CCA3 或 `'UK'`；未匹配返回空字符串 `""`。

- 当 `lang` 以 `'zh'` 开头（不区分大小写，如 `'zh'`、`'zh-CN'`）时返回简体中文名称 `zhName`；其余情况返回英文名称 `name`。

```js
lib.region.name('SG');          // => "Singapore"
lib.region.name('SG', 'zh');    // => "新加坡"
lib.region.name('USA', 'zh-CN');// => "美国"
```

### `lib.region.info(code)`

查询完整的 `RegionInfo` 对象。接受 CCA2、CCA3 或 `'UK'`；未匹配返回 `null`。

```js
lib.region.info('HKG');
// => { cca2: "HK", cca3: "HKG", name: "Hong Kong", zhName: "香港", flag: "🇭🇰" }
```

### `lib.region.list()`

返回全部内置 ISO 3166-1 地区记录数组（`RegionInfo[]`）。

```js
const all = lib.region.list();
all.length; // => 249
```

---

### `lib.region.detect(text)`

从代理节点名称或描述文本中智能识别所属国家/地区，返回 `RegionInfo` 或 `null`。

#### 识别优先级与防误判机制

`detect()` 按以下严格优先级依次匹配，命中即返回：

1. **国旗 Emoji**：解析 Regional Indicator 字符对（如 `🇭🇰`、`🇺🇸`）。
2. **中英文国家/城市名**（按关键词长度降序优先）：
   - 简体与繁体中文国家/地区及常见机房城市（如 `香港`、`台湾`/`台灣`、`台北`、`狮城`、`美西`、`洛杉矶`、`法兰克福`、`东京`、`春川` 等）。
   - 带词边界的英文国家/城市名（不区分大小写，如 `Hong Kong`、`Los Angeles`、`Frankfurt`、`Silicon Valley`）。
3. **IATA 三字机场/机房代码**：覆盖近百个常见机房代码（如 `HKG`、`NRT`、`HND`、`KIX`、`SIN`、`SGP`、`LAX`、`SJC`、`SEA`、`FRA`、`AMS`、`ICN`、`LHR`）。
4. **词边界 CCA3 代码**（跳过黑名单技术词）。
5. **词边界 CCA2 代码**：
   - 自动将 `UK` 映射为 `GB`。
   - 专门跳过海外专线常见的 `CN2`（避免将「美国 CN2 GIA」误判为 `CN`）。
   - 对与英文常用词冲突的两字母代码（如 `IN`、`IS`、`IT`、`NO`、`TO`、`AT`、`BY` 等）要求**全大写**才识别。
   - 内置代理名称高频技术词黑名单（如 `AI`、`IO`、`TV`、`WS`、`SS`、`CO`、`ID`、`VIP`、`GIA`、`BGP`、`CDN`、`TLS`、`UDP`、`GPT` 等），防止误匹配。

```js
lib.region.detect('🇭🇰 香港 IPLC 01');
// => { cca2: "HK", cca3: "HKG", name: "Hong Kong", zhName: "香港", flag: "🇭🇰" }

lib.region.detect('US-LAX-CN2-GIA-03');
// => { cca2: "US", cca3: "USA", name: "United States", zhName: "美国", flag: "🇺🇸" }

lib.region.detect('NRT-VMess-WS-TLS');
// => { cca2: "JP", cca3: "JPN", name: "Japan", zhName: "日本", flag: "🇯🇵" }

lib.region.detect('GPT-AI-Node-01');
// => null
```
