# SubScript 设计文档

SubScript 是一个类似 [Sub-Store](https://github.com/sub-store-org/Sub-Store) 的代理订阅与配置管理项目，在前后端解耦、存储安全、多用户权限与可编程配置管线方面提供更强的灵活性。

---

## 1. 系统架构与运行模式

项目采用**前后端完全分离**架构，同时抽离**前后端共享核心库**复用协议转换逻辑。

### 1.1 技术栈与目录划分

- **运行环境与包管理**：Node.js (JavaScript) + `pnpm`（Workspace 管理）。
- **后端（项目根目录）**：Fastify + Node 原生 `node:sqlite`（`DatabaseSync`）+ `isolated-vm`。后端日志默认采用可读 Console 风格，通过环境变量 `SUBSCRIPT_LOGGER_FORMAT=json|console` 切换。
- **前端（`frontend/`）**：React (JS) + Material UI + Tailwind CSS + CodeMirror 6。支持配置并管理多个后端及无后端本地模式。
- **共享核心库（`packages/core`）**：纯 JavaScript 模块化实现，按公共组件（TLS/Reality/Transport/Mux/UoT/Labels/UA）与单协议独立模块组织，前后端共同引用。

### 1.2 连接与运行模式

用户首次进入前端时，需要选择运行模式，并在设置页支持随时切换或清理本地数据：

1. **连接后端模式**
   - 输入完整后端地址（如 `https://api.example.com`）：连接指定地址。
   - 输入相对路径（如 `/api`）：连接当前同域名下的对应路径。
   - 未输入任何内容：校验不通过，不允许以“连接后端”模式继续。
   - 选定的后端地址与模式配置保存在浏览器的 `LocalStorage` 中。
2. **无后端模式（纯本地模式）**
   - 仅定位为**基础节点信息处理与格式转换工具**：支持单节点、节点组、节点覆写的录入/导入/编辑，以及调用共享核心库本地生成并导出 Sing-box / Mihomo 等配置片段。
   - 不支持依赖后端的能力（HTTP 订阅链接分发、多用户管理、服务端缓存、后端隔离脚本执行等），前端界面自动隐藏或禁用相关入口。
   - 节点与本地数据利用浏览器 **IndexedDB** 存储（突破 `LocalStorage` 5MB 上限，按对象存储与索引组织，不加密）。
3. **本地数据清理**
   - 设置页提供显式操作按钮，帮助不熟悉浏览器开发工具的用户一键清理 `LocalStorage`（后端配置/本地偏好）和 `IndexedDB`（本地节点数据）。

---

## 2. 数据存储与加密安全

### 2.1 存储策略

| 模式 | 存储引擎 | 加密状态 | 说明 |
| :--- | :--- | :--- | :--- |
| 无后端模式 | IndexedDB（数据）+ LocalStorage（连接配置） | 不加密 | 仅存于用户本地浏览器 |
| 有后端模式 | SQLite | 敏感层加密 | 加密逻辑封装在独立的数据加密层 |

### 2.2 后端加密规范

- **密钥注入**：后端部署初始化时，必须通过以下方式之一提供 32 字节（256-bit）主密钥：
  - 环境变量：传入 Base64 编码后的密钥字符串。
  - 配置文件：指定一个二进制密钥文件的路径。
- **加密算法**：采用 **AES-256-GCM**（每条密文使用独立随机 IV/Nonce 并附带认证标签），整体经 Base64 编码后写入 SQLite（预留版本前缀以便未来密钥轮换）。
- **加密范围**：
  - **加密**：所有单节点敏感数据（含全局节点、用户私有节点、节点覆写内容）以及 `Secret`（敏感键值变量）。
  - **不加密**：普通配置参数（如用户勾选的开关值）、配置生成脚本源码、元数据索引字段（ID、名称、归属关系、链接有效期/次数等）。

---

## 3. 节点、覆写与节点组模型

### 3.1 统一数据模型与节点导入

- **统一数据模型与标签系统**：
  - SubScript 内部定义统一节点模型（Canonical Schema），为每个节点支持 Kubernetes 风格键值对标签（如 `transport=HKG`、`location=SGP`），支持按标签搜索、筛选及在脚本中按标签查询。
  - Parser 在解析 Sing-box JSON / Mihomo YAML 等输入时，对于无法直接映射到通用字段的专有字段，自动保留到节点的**匿名覆写**中，确保转换回对应格式时不丢失信息。
  - `wireguard` Endpoint 完整支持本地接口信息及多 Peer 列表（`address`、`port`、`public_key`、`pre_shared_key`、`allowed_ips`、`reserved` 等）。
- **内置逻辑组与自动成环检测**：单节点同时支持 `Selector` 和 `URLTest` 两种逻辑组类型，可引用其他单节点及节点组（生成时自动展开）；在生成或保存配置时**自动执行成环检测**并向用户给出清晰提示。
- **节点覆写（JSON / YAML / JS & 匿名 / 命名）**：
  - 覆写支持 `json`、`yaml` 与 **`js` 函数覆写**（签名 `export default function(node, { rawNode, target, version, labels })`），可按目标格式及版本范围区分。
  - 支持与单个节点直接绑定的**匿名覆写**，也支持独立抽离复用的**命名覆写对象**；当开启覆写时按「**先匿名覆写 → 后命名覆写**」顺序依次合并。
- **Phase 1 录入与导入范围**：
  - 支持通过 GUI 表单手动创建与编辑单节点。
  - 支持常见代理 URI（如 `ss://`、`vmess://`、`vless://`、`trojan://`、`hysteria2://`、`tuic://`）及 Sing-box JSON / Mihomo YAML 节点片段解析导入。
  - 暂不包含外部机场订阅 URL 定时拉取/同步（留待后续阶段）。

### 3.2 单节点与逻辑组节点

- **支持协议**：Phase 1 聚焦出站节点，覆盖 [Sing-box testing/constant/proxy.go](https://github.com/SagerNet/sing-box/blob/testing/constant/proxy.go) 中的常用代理出站协议（`shadowsocks`、`vmess`、`vless`、`trojan`、`hysteria`、`hysteria2`、`tuic`、`anytls`、`shadowtls`、`socks`、`http`、`ssh`、`tor`、`naive`、`snell`、`direct`、`block`），Endpoint 暂实现 `wireguard` 与 `tailscale`（不含 `tun` 等入站类型）。
- **内置逻辑组类型**：单节点同时支持 `Selector` 和 `URLTest` 两种逻辑组类型：
  - 可引用其他单节点（包含其他 `Selector` / `URLTest`）以及**节点组**；在生成目标客户端配置时，引用的节点组会自动展开为其包含的节点列表。
  - 编辑阶段不强制实时做循环引用检测，提供手动「检测成环」按钮按需检查。
- **表单与交互约束**：
  - 按节点类型动态渲染对应字段，提取通用表单组件实现复用，并采用响应式布局。
  - 互斥与复杂嵌套配置通过弹窗承载。以 Shadowsocks 为例：
    - 基础字段：类型（下拉选择）、服务器、端口、密码、加密方法、二级密码（勾选复选框后显示）。
    - 扩展弹窗：`Multiplex` 与 `UDP over TCP` 勾选后弹出独立配置弹窗；两者互斥，开启其一时自动关闭另一项（以最后开启者为准）。

```txt
+------------------------------------------------------------------------+
| 类型 [Shadowsocks v]                                                   |
| 服务器 [1.1.1.1]                    端口 [12345]                        |
| 密码 [******]  [x] 二级密码 [******] 加密方法 [2022-blake3-aes-128-gcm]  |
| [ ] Multiplex (弹窗配置)   [ ] UDP over TCP (弹窗配置，与 Mux 互斥)       |
| [ 节点覆写管理 (Sing-box / Mihomo) ]                                    |
+------------------------------------------------------------------------+
```

### 3.3 节点覆写（Override）

- 用于承载非通用字段（例如仅 Sing-box 或仅 Mihomo 支持的专有选项）。
- 覆写内容为对应目标格式的原生配置片段（纯 Sing-box JSON 或纯 Mihomo YAML/JSON）。
- 单个节点可**按目标格式分别关联覆写**（如分别记录 `sing-box` 与 `mihomo` 对应的覆写 ID）。
- 当脚本调用转换器并开启覆写参数（如 `enable_override = true`）时，转换器按当前目标格式查找对应覆写并以**深度合并（Deep Merge）**方式合并到节点输出中。

### 3.4 节点组（Node Group）

- 节点组定位为纯粹的**节点集合**，用于对单节点进行归类、批量管理和向用户授权，**不直接生成**代理客户端中的 `proxy-group`。
- 节点组只能包含单节点，**不允许嵌套包含其他节点组**。

---

## 4. 用户、权限与订阅链接

### 4.1 认证与角色体系

- **认证方式**：用户名 + 密码登录（后端使用安全口令哈希如 scrypt 存储密码，通过 JWT / HttpOnly Cookie 维持会话）。创建普通用户时由后端自动生成高强度随机初始密码并一次性展示给管理员，用户登录后可随时自行重置密码；管理员可为忘记密码的普通用户一键重置生成新密码；若管理员忘记密码，可通过环境变量 `SUBSCRIPT_RESET_ROOT_PASSWORD` 启用 Web 紧急重置入口。
- **账户有效期与 Archive（归档）生命周期**：每个普通用户支持配置到期时间或 `lifetime`（终生有效）；账户到期后自动进入 `Archive` 状态（禁止登录且暂停订阅访问，但完整保留所有数据），管理员可恢复归档用户（续期或转为终生有效），或手动清理单个/全部归档用户以彻底清除其关联数据。
- **初始化**：首次部署后端时，通过环境变量或首次访问初始化向导创建 `Owner` 账号。
- **角色权限**：
  - **Owner（管理员）**：管理全局单节点、节点组、全局覆写、全局 `Secret`、独立脚本库与独立 **管线（Pipeline）** 资源，创建普通用户与 **用户组（UserGroup）**。资源授权完全收口至 `UserGroup`：Owner 将全局节点（支持静态勾选与 K8s 标签选择器动态继承）、全局节点组与全局 `Pipeline` 分配给 `UserGroup`，再将用户加入一个或多个 `UserGroup` 自动合并继承。
  - **远程脚本缓存、匿名资源与 Debug**：脚本支持内联或远程 URL（走内部缓存体系，支持不缓存/TTL/显式或随机私有缓存键及手动刷新缓存）；覆写与脚本列表均提供「显示匿名资源」开关；独立管线支持实时预览终端用户设置页；每个订阅链接支持打开独立 Debug 页面模拟 `requestControl` 与 UA 并查看原始 HTTP 响应与安全审计日志。
  - **普通用户**：
    - 可使用管理员分配的节点/节点组与基础配置脚本生成订阅链接。
    - **可创建与管理自己的私有节点/节点组**（与全局及其他用户隔离）。前端在创建/编辑私有节点时必须给出明确安全提示：**私有节点虽经加密，但仍存储在服务端数据库中而非仅存本地，存在服务端侧泄露风险**。
    - **可编写自己的私有配置脚本**，并在多脚本管线中自主指定插入顺序（如插在管理员脚本前/后或指定位置），仅作用于自身配置，不影响全局及其他用户。

### 4.2 配置视图与订阅链接管理

- **配置页面展示**：管理员可为用户关联一个或多个配置脚本，普通用户可在界面中选择「分开展示」或「集中展示」各脚本暴露的配置项。
- **订阅链接生命周期**：
  - 每次生成订阅链接均独立绑定一套配置参数方案（修改参数可生成不同链接，互不干扰）。
  - 链接使用高熵随机 Token 访问（无需登录态，供客户端直接拉取）。
  - 支持用户自定义**有效期**（终生有效 / 指定到期时间）、**最大访问次数**（不限 / 指定次数）以及随时手动启停或吊销。

---

## 5. 脚本引擎与多脚本管线

概念示例可参考 [examples/genfile-sing-box.js](examples/genfile-sing-box.js) 与 [examples/multi-mihomo](examples/multi-mihomo)（示例文件为早期概念草案，正式实现以下述 ESM 与异步规范为准）。

### 5.1 安全沙箱隔离

由于允许普通用户编写自定义脚本，且脚本可能拉取并执行远程补丁，所有用户脚本必须在严格沙箱中运行：

- **隔离方案**：使用 **`isolated-vm`**（独立 V8 Isolate），彻底隔离宿主 Node.js 上下文与文件系统。
- **资源与权限限制**：
  - 强制配置单次执行的内存上限（默认 64MB）与执行超时（默认 30s，兼顾低性能服务器，可配置）。
  - **租户隔离**：普通用户脚本的 `lib.user` 与 `lib.secret` 仅可访问自身及管理员明确授权的资源，严禁越权读取其他用户或全局未授权数据。
  - **网络防护与显式信任**：宿主桥接的外部网络请求必须实施 SSRF 防护（禁止回环、内网及云元数据地址）；除 `lib.createGithubFetcher()` 外，通用外部请求 `lib.createHTTPFetcher()` 必须在链式调用中显式调用 `.trust()` 以确认用户知情信任，否则拒绝请求。
  - **安全审计上下文与日志（可选开关）**：为每次脚本执行提供可选开启的安全审计上下文与 `logger`（避免常驻性能开销），开启后可记录脚本日志、调用的敏感权限/能力以及访问的外部站点供审查。

### 5.2 脚本模块契约（ESM）

脚本采用标准 ESM 导出，包含可选的 `configure` 与必需的 `produce`（支持 `async/await`）：

```js
export const configure = (ctx) => ({
  enable_override: {
    // 若提供 defaultValue 且可推断类型（boolean / string / number），可省略 type
    defaultValue: false,
    name: "覆写", // 后续可扩展支持 { "zh-CN": "...", "en-US": "..." }
    description: "在构建节点时触发覆写（支持受限 Markdown 链接）",
    requestControl: {
      enabled: true,
      query: "override", // 或 header: "X-Sing-Patch"
    },
  },
});

export async function produce({ lib, config, request, response, prev, logger }) {
  // 生成或处理中间结果，可直接 return 对象供下游脚本使用，或通过 response 写入最终输出
}
```

- **参数优先级**：当字段启用 `requestControl` 时，外部 HTTP 请求携带的 Query / Header 参数优先级**高于**用户在 GUI 中保存的配置值。
- **字段类型**：支持 `boolean`、`string`、`number`（以及后续可扩展的枚举 `select` 等）；若未显式写 `type` 且提供了 `defaultValue`，自动推断其类型。

### 5.3 多脚本管线规则

当一个配置方案包含多个脚本（含管理员下发脚本与用户按顺序插入的私有脚本）时：

- **执行顺序**：按配置清单中的显式顺序（支持调整用户脚本插入位置）依次 `await` 执行。
- **上下文传递（`prev`）**：`prev` 为前面所有脚本返回对象的**浅层累积合并结果**（如阶段 1 返回 `{ proxies }`、阶段 2 返回 `{ test: "pass" }`，阶段 3 可同时读取 `prev.proxies` 与 `prev.test`；同名键由靠后的脚本覆盖）。
- **配置项合并**：多脚本均定义 `configure` 时，按脚本归属分组展示（“分开展示”模式）或合并展示（“集中展示”模式）；若不同脚本出现同名配置键，运行时以脚本隔离命名空间保存，避免互相覆盖。
- **响应输出**：当某个脚本调用 `response.writeCode(...)` / `response.write(...)` 并结束响应（或管线执行至最后一个脚本）时，将响应返回给订阅客户端。

### 5.4 运行时内置库（`lib`）核心能力

所有用户脚本 API 遵循统一风格：`func(基础输入, { 可选参数 })`（无基础输入则为 `func({ 可选参数 })`），详参 `.agents/skills/enduser_api/SKILL.md`：

- `lib.UA.parse(ua?)` / `lib.UA.compare(v1, v2)`：解析 HTTP `User-Agent`（默认当前请求 UA）提取客户端与版本号。
- `lib.createSingBox({ version?, ua? })` / `lib.createMihomo({ version?, ua? })`：支持手动传版本或自动从请求 UA 解析，提供 `.produce(proxies, { enableOverride?, ... })` 与 `.produceSplit(...)`，内置自动成环检测及 JSON/YAML/JS 覆写执行。
- `lib.createGithubFetcher({ timeout? })`：按 `user` / `repo` / `branch | tag | hash` / `file` 获取远程资源。
- `lib.createHTTPFetcher({ timeout? })`：受控通用 HTTP(S) 拉取器，需在链式调用中显式调用 `.trust()` 确认信任后方可发起请求。
- `lib.createCache({ ttl? })`：带缓存键与过期策略的资源缓存辅助器。
- `lib.evalScript(code, { args? })`：在当前同一隔离沙箱内执行辅助/补丁脚本。
- `lib.secret.get(key, { fallback? })`：读取当前用户权限范围内的加密 Secret。
- `lib.user.id()` / `lib.user.proxies({ labels?, type?, includePrivate? })`：获取当前用户标识及可用节点列表（继承自所属 `UserGroup` 及自有私有节点，支持 K8s 标签筛选）。
- `lib.YAML.dump(data, { indent? })` / `lib.YAML.load(str)`：安全的 YAML 序列化与反序列化工具。

---

## 6. UI/UX 与国际化规范

- **视觉风格与布局**：详见 `.agents/skills/ui/SKILL.md`。遵循 Material Design 标准圆角（`4px`），主题默认**跟随系统**（亮色/暗色直接简洁展示）；全屏四区域无留白布局（顶部 Header + 工具栏，左侧分组侧边栏 + 左下角快捷设置，右侧全宽平铺主体与按权重自适应的可调宽表格）；提示采用极简无边框样式。
- **弹窗与桌面式子窗**：主编辑弹窗左侧可并排弹出独立子窗口（带右上角关闭按钮）用于配置 Mux/UoT/匿名覆写，不阻塞主窗口编辑；节点密码采用防密码管理器遮罩并在鼠标悬停时直接明文显示。
- **节点列表交互**：隐藏服务器地址，支持左键编辑、右键选中/取消选中、长按左键拖动排序、复选框多选，选中节点后才显示「导出转换」按钮并仅导出选中节点；高频按钮采用 `[icon | text]`，低频按钮采用纯文本。
- **专有名词与字段说明（`description`）**：
  - 文案偏向大众化；对于专有名词或脚本配置项的 `description`（支持受限 Markdown 链接）：
  - **移动端**：在对应控件下方以一行小字展示说明。
  - **PC 端**：鼠标悬停（Hover）在标签或控件上时以 Tooltip 展示详细说明。
- **国际化（i18n）**：
  - 界面全面支持国际化，Phase 1 内置 `zh-CN` 与 `en-US`。
  - 代码中的键名、标识符与注释统一使用英文。
