/**
 * SubScript Mini-IDE language support for CodeMirror 6:
 * - Context-aware autocomplete (`lib.*`, `createSingBox().*`, `createMihomo().*`, `nodeMeta.*`,
 *   `response.*`, `user.*`, `secret.*`, `logger.*`, plus local variable type inference & snippets)
 * - Hover documentation tooltips (`hoverTooltip` from `@uiw/react-codemirror`)
 * - Works without extra npm dependencies via `@codemirror/lang-javascript` `javascriptLanguage.data`.
 */

import { javascriptLanguage } from '@codemirror/lang-javascript';
import { hoverTooltip } from '@uiw/react-codemirror';

function textByLang(zh, en, isZh) {
  return isZh ? zh : en;
}

function buildApiCatalog(isZh) {
  const t = (zh, en) => textByLang(zh, en, isZh);

  const libMembers = [
    { label: 'yaml', type: 'namespace', detail: 'YAML (js-yaml v4)', info: t('完整 js-yaml v4 解析与序列化（load / loadAll / dump / Type / Schema 等）', 'Full js-yaml v4 parser & serializer (load / loadAll / dump / Type / Schema / ...)') },
    { label: 'jsonc', type: 'namespace', detail: 'JSONC (jsonc-parser)', info: t('支持注释与尾逗号的 JSONC 解析、格式化与 AST 编辑工具', 'JSONC parser, comment stripper, formatter, and AST edit helpers (jsonc-parser)') },
    { label: 'createResolver', type: 'function', detail: '(address, opts?) => Resolver', apply: 'createResolver(', info: t('创建受控 DNS 解析器（支持 UDP / TCP / DoH / DoT、ECS 子网与 TTL 缓存）', 'Create a guarded DNS resolver supporting UDP / TCP / DoH / DoT, ECS subnet, and TTL caching') },
    { label: 'ip', type: 'namespace', detail: 'IP & CIDR & GeoIP', info: t('IPv4/IPv6 与 CIDR 计算工具（ip-address / cidr-tools）及离线 GeoIP 查询', 'IPv4/IPv6 & CIDR utilities (ip-address / cidr-tools) plus offline GeoIP lookup') },
    { label: 'region', type: 'namespace', detail: 'Region (ISO 3166-1)', info: t('ISO 3166-1 国家/地区代码转换、国旗与节点名地区识别工具', 'ISO 3166-1 country/region code conversion, flags, and node-name region detection') },
    { label: 'crypto', type: 'namespace', detail: 'Crypto', info: t('摘要哈希、HMAC、随机字节、UUID v4/v5 及 Base64URL/Hex 编解码', 'Hashing, HMAC, random bytes, UUID v4/v5, and Base64URL/Hex encoding utilities') },
    { label: 'url', type: 'namespace', detail: 'URL', info: t('URL 解析、拼接、Query 编解码与 URI 组件转义工具', 'URL parsing, formatting, query string parsing/serialization, and URI encoding') },
    { label: 'cache', type: 'namespace', detail: 'GlobalCache', info: t('全局共享持久化 KV 缓存（get / set / has / delete / del / chain）', 'Global shared persistent KV cache (get / set / has / delete / del / chain)') },
    { label: 'createCache', type: 'function', detail: '(namespaceOrOpts?, opts?) => ScopedCache', apply: 'createCache(', info: t('创建脚本级或 Pipeline 级隔离 KV 缓存（get / set / has / delete / del / clear）', 'Create an isolated KV cache scoped to current script or pipeline (get / set / has / delete / del / clear)') },
    { label: 'createSingBox', type: 'function', detail: '(opts?) => SingBox', apply: 'createSingBox()', info: t('创建 Sing-box 转换/解析实例；未传版本时自动使用请求 UA 版本或最新版', 'Create Sing-box instance (auto-detects request UA version or defaults to latest)') },
    { label: 'createMihomo', type: 'function', detail: '(opts?) => Mihomo', apply: 'createMihomo()', info: t('创建 Mihomo 转换/解析实例；支持 .parse() / .produce() / .produceSplit() / .ua', 'Create Mihomo instance supporting .parse(), .produce(), .produceSplit(), and .ua') },
    { label: 'parseNodes', type: 'function', detail: '(text, opts?) => { nodes, warnings }', apply: 'parseNodes(', info: t('解析代理链接、Base64、Sing-box JSON、Mihomo YAML 或内部格式', 'Parse proxy URIs, Base64, Sing-box JSON, Mihomo YAML, or internal format') },
    { label: 'ua', type: 'namespace', detail: 'UA', info: t('通用 User-Agent 解析与 SemVer 比较工具', 'Universal User-Agent parser and SemVer utilities') },
    { label: 'semver', type: 'namespace', detail: 'SemVer', info: t('语义化版本解析、比较与范围匹配', 'SemVer parse, compare, and range matching') },
    { label: 'label', type: 'namespace', detail: 'Label', info: t('标签规范化、选择器匹配与筛选引擎', 'Label normalization, selector matching, and filtering engine') },
    { label: 'search', type: 'namespace', detail: 'Search', info: t('统一文本与标签布尔表达式搜索工具', 'Unified text and label boolean expression search engine') },
    { label: 'base64', type: 'namespace', detail: 'Base64', info: t('UTF-8 Base64 编解码（encode / decode）', 'UTF-8 Base64 encode / decode helpers') },
    { label: 'uuid', type: 'function', detail: '() => string', apply: 'uuid()', info: t('生成随机 UUID v4 字符串', 'Generate a random UUID v4 string') },
    { label: 'merge', type: 'function', detail: '(a, b) => object', apply: 'merge(', info: t('安全深度合并两个对象（deepMerge 别名）', 'Safe deep merge of two objects (alias of deepMerge)') },
    { label: 'deepMerge', type: 'function', detail: '(a, b) => object', apply: 'deepMerge(', info: t('安全深度合并两个对象（防止原型污染）', 'Safe deep merge of two objects with prototype-pollution protection') },
    { label: 'detectCycles', type: 'function', detail: '(nodes, opts?) => { hasCycles, cycles }', apply: 'detectCycles(', info: t('检测策略节点与节点组之间的循环引用', 'Detect reference cycles across strategy nodes and node groups') },
    { label: 'createHttpFetcher', type: 'function', detail: '(opts?) => HttpFetcher', apply: 'createHttpFetcher()', info: t('受控外部 HTTP(S) 请求器，调用前必须链式显式调用 .trust()', 'Guarded HTTP(S) fetcher; requires explicit .trust() in chain') },
    { label: 'createGithubFetcher', type: 'function', detail: '(opts?) => GithubFetcher', apply: 'createGithubFetcher()', info: t('GitHub 原始文件拉取器（.get().user().repo().branch().file().ret()）', 'GitHub raw file fetcher (.get().user().repo().branch().file().ret())') },
    { label: 'evalScript', type: 'function', detail: '(code, { args? }) => any', apply: 'evalScript(', info: t('在同一隔离环境中执行辅助脚本片段', 'Evaluate helper JS code inside the current sandbox') },
  ];

  const yamlMembers = [
    { label: 'load', type: 'function', detail: '(yamlStr, opts?) => any', apply: 'load(', info: t('解析单个 YAML 文档为 JS 对象（js-yaml v4 默认安全）', 'Parse a single YAML document into a JS value (safe by default in js-yaml v4)') },
    { label: 'loadAll', type: 'function', detail: '(yamlStr, iterator?, opts?) => any[]', apply: 'loadAll(', info: t('解析多文档 YAML 文本', 'Parse a multi-document YAML stream') },
    { label: 'dump', type: 'function', detail: '(data, opts?) => string', apply: 'dump(', info: t('将 JS 对象序列化为 YAML 文本', 'Serialize a JS value to a YAML string') },
    { label: 'Type', type: 'class', detail: 'class Type', info: t('自定义 YAML 标签类型构造器', 'Custom YAML tag type constructor') },
    { label: 'Schema', type: 'class', detail: 'class Schema', info: t('自定义 YAML Schema 构造器', 'Custom YAML Schema constructor') },
    { label: 'FAILSAFE_SCHEMA', type: 'constant', detail: 'Schema', info: t('仅支持字符串、序列与映射的 YAML Schema', 'YAML Schema supporting only strings, sequences, and mappings') },
    { label: 'JSON_SCHEMA', type: 'constant', detail: 'Schema', info: t('仅支持 JSON 类型的 YAML Schema', 'YAML Schema supporting JSON types only') },
    { label: 'CORE_SCHEMA', type: 'constant', detail: 'Schema', info: t('YAML 1.2 Core Schema', 'YAML 1.2 Core Schema') },
    { label: 'DEFAULT_SCHEMA', type: 'constant', detail: 'Schema', info: t('js-yaml 默认安全 Schema', 'Default safe js-yaml Schema') },
    { label: 'YAMLException', type: 'class', detail: 'class YAMLException', info: t('YAML 解析与序列化异常类型', 'YAML parse/dump exception class') },
    { label: 'types', type: 'property', detail: 'Record<string, Type>', info: t('内置 YAML 类型定义集合', 'Built-in YAML tag type definitions') },
  ];

  const jsoncMembers = [
    { label: 'parse', type: 'function', detail: '(text, errors?, opts?) => any', apply: 'parse(', info: t('解析带注释/尾逗号的 JSONC 文本为 JS 对象', 'Parse JSONC text (with comments/trailing commas) into a JS value') },
    { label: 'parseTree', type: 'function', detail: '(text, errors?, opts?) => Node', apply: 'parseTree(', info: t('将 JSONC 文本解析为位置感知 AST', 'Parse JSONC text into a location-aware AST') },
    { label: 'stripComments', type: 'function', detail: '(text, replaceCh?) => string', apply: 'stripComments(', info: t('移除 JSONC 文本中的注释', 'Strip comments from a JSONC string') },
    { label: 'format', type: 'function', detail: '(text, range?, opts?) => Edit[]', apply: 'format(', info: t('计算 JSONC 格式化编辑指令', 'Compute formatting edits for a JSONC document') },
    { label: 'modify', type: 'function', detail: '(text, path, value, opts?) => Edit[]', apply: 'modify(', info: t('计算保留注释的定点修改编辑指令', 'Compute comment-preserving modification edits at a JSON path') },
    { label: 'applyEdits', type: 'function', detail: '(text, edits) => string', apply: 'applyEdits(', info: t('将 format/modify 生成的编辑指令应用到文本', 'Apply edits returned by format() or modify() to text') },
    { label: 'findNodeAtLocation', type: 'function', detail: '(root, path) => Node | undefined', apply: 'findNodeAtLocation(', info: t('在 JSONC AST 中按路径查找节点', 'Find an AST node at the given JSON path') },
    { label: 'getNodeValue', type: 'function', detail: '(node) => any', apply: 'getNodeValue(', info: t('提取 JSONC AST 节点的 JS 值', 'Extract the JS value of a JSONC AST node') },
    { label: 'printParseErrorCode', type: 'function', detail: '(code) => string', apply: 'printParseErrorCode(', info: t('将 JSONC 解析错误码转换为可读名称', 'Convert a JSONC ParseErrorCode to a readable string') },
    { label: 'ParseErrorCode', type: 'constant', detail: 'enum', info: t('JSONC 解析错误码枚举', 'JSONC parse error code enum') },
    { label: 'SyntaxKind', type: 'constant', detail: 'enum', info: t('JSONC 词法标记类型枚举', 'JSONC scanner syntax kind enum') },
    { label: 'visit', type: 'function', detail: '(text, visitor, opts?) => any', apply: 'visit(', info: t('流式遍历 JSONC 语法事件', 'Visit JSONC syntax tokens in streaming order') },
  ];

  const resolverMembers = [
    { label: 'type', type: 'property', detail: "'udp' | 'tcp' | 'doh' | 'dot'", info: t('解析器传输协议类型', 'Resolver transport protocol type') },
    { label: 'address', type: 'property', detail: 'string', info: t('规范化后的解析器地址', 'Normalized resolver address') },
    { label: 'host', type: 'property', detail: 'string', info: t('上游 DNS 服务器主机名或 IP', 'Upstream DNS server host or IP') },
    { label: 'port', type: 'property', detail: 'number', info: t('上游 DNS 服务器端口', 'Upstream DNS server port') },
    { label: 'path', type: 'property', detail: 'string', info: t('DoH 请求路径（非 DoH 时为空字符串）', 'DoH request path (empty string for non-DoH)') },
    { label: 'timeout', type: 'property', detail: 'number', info: t('查询超时时间（毫秒）', 'Query timeout in milliseconds') },
    { label: 'subnet', type: 'property', detail: 'string', info: t('默认 EDNS Client Subnet (ECS) 子网', 'Default EDNS Client Subnet (ECS) prefix') },
    { label: 'cache', type: 'property', detail: 'boolean', info: t('是否启用 TTL 结果缓存', 'Whether TTL result caching is enabled') },
    { label: 'r', type: 'function', detail: '(domain, opts?) => Promise<string[]>', apply: 'r(', info: t('并发查询 A 与 AAAA 记录（类似 getaddrinfo），返回去重后的 IP 字符串数组（单栈失败时容错）', 'Resolve A + AAAA concurrently (like getaddrinfo), returning a deduplicated flat IP string array (tolerates single-family failure)') },
    { label: 'rA', type: 'function', detail: '(domain, opts?) => Promise<DnsResponse>', apply: 'rA(', info: t('查询 IPv4 A 记录，返回单条 DNS 响应 { question, answer, authorized, rcode, cached }', 'Resolve IPv4 A records; returns single DnsResponse { question, answer, authorized, rcode, cached }') },
    { label: 'rAAAA', type: 'function', detail: '(domain, opts?) => Promise<DnsResponse>', apply: 'rAAAA(', info: t('查询 IPv6 AAAA 记录，返回单条 DNS 响应 { question, answer, authorized, rcode, cached }', 'Resolve IPv6 AAAA records; returns single DnsResponse { question, answer, authorized, rcode, cached }') },
  ];

  const ipMembers = [
    { label: 'Address4', type: 'class', detail: 'class Address4', info: t('ip-address IPv4 地址/CIDR 类', 'ip-address IPv4 address/CIDR class') },
    { label: 'Address6', type: 'class', detail: 'class Address6', info: t('ip-address IPv6 地址/CIDR 类', 'ip-address IPv6 address/CIDR class') },
    { label: 'AddressError', type: 'class', detail: 'class AddressError', info: t('IP 地址解析错误类型', 'IP address parse error class') },
    { label: 'v6', type: 'namespace', detail: 'object', info: t('ip-address IPv6 辅助工具集', 'ip-address IPv6 helper namespace') },
    { label: 'containsCidr', type: 'function', detail: '(a, b) => boolean', apply: 'containsCidr(', info: t('判断 CIDR a 是否完全包含 b（cidr-tools）', 'Check if CIDR a contains CIDR b (cidr-tools)') },
    { label: 'excludeCidr', type: 'function', detail: '(a, b) => string[]', apply: 'excludeCidr(', info: t('从 CIDR 列表 a 中排除 b（cidr-tools）', 'Exclude CIDR(s) b from a (cidr-tools)') },
    { label: 'expandCidr', type: 'function', detail: '(cidr) => Iterable<string>', apply: 'expandCidr(', info: t('展开 CIDR 中的全部 IP 地址（cidr-tools）', 'Expand all IP addresses in a CIDR block (cidr-tools)') },
    { label: 'mergeCidr', type: 'function', detail: '(cidrs) => string[]', apply: 'mergeCidr(', info: t('合并相邻或重叠的 CIDR 列表（cidr-tools）', 'Merge adjacent or overlapping CIDRs (cidr-tools)') },
    { label: 'normalizeCidr', type: 'function', detail: '(cidr) => string', apply: 'normalizeCidr(', info: t('规范化 CIDR 表示形式（cidr-tools）', 'Normalize CIDR string representation (cidr-tools)') },
    { label: 'overlapCidr', type: 'function', detail: '(a, b) => boolean', apply: 'overlapCidr(', info: t('判断两个 CIDR 是否存在重叠（cidr-tools）', 'Check if two CIDRs overlap (cidr-tools)') },
    { label: 'parseCidr', type: 'function', detail: '(cidr) => CidrParts', apply: 'parseCidr(', info: t('解析 CIDR 为起止整数范围与版本（cidr-tools）', 'Parse CIDR into start/end BigInt range and version (cidr-tools)') },
    { label: 'parse', type: 'function', detail: '(raw) => Address4 | Address6', apply: 'parse(', info: t('自动识别并解析 IPv4/IPv6 地址或 CIDR', 'Auto-detect and parse an IPv4 or IPv6 address/CIDR') },
    { label: 'isValid', type: 'function', detail: '(raw) => boolean', apply: 'isValid(', info: t('判断是否为合法 IPv4/IPv6 地址或 CIDR', 'Check whether input is a valid IPv4/IPv6 address or CIDR') },
    { label: 'isV4', type: 'function', detail: '(raw) => boolean', apply: 'isV4(', info: t('判断是否为合法 IPv4 地址或 CIDR', 'Check whether input is a valid IPv4 address or CIDR') },
    { label: 'isV6', type: 'function', detail: '(raw) => boolean', apply: 'isV6(', info: t('判断是否为合法 IPv6 地址或 CIDR', 'Check whether input is a valid IPv6 address or CIDR') },
    { label: 'isPrivate', type: 'function', detail: '(raw) => boolean', apply: 'isPrivate(', info: t('判断 IP 是否属于内网/保留地址段', 'Check whether IP belongs to a private or reserved range') },
    { label: 'cidr', type: 'function', detail: '(raw) => CidrInfo', apply: 'cidr(', info: t('计算 CIDR 详情（version / network / start / end / prefixLength / size）', 'Compute CIDR info (version, network, start, end, prefixLength, size)') },
    { label: 'inCidr', type: 'function', detail: '(ip, cidr) => boolean', apply: 'inCidr(', info: t('判断指定 IP 是否位于给定 CIDR 网段内', 'Test if an IP address is inside the given CIDR subnet') },
    { label: 'country', type: 'function', detail: '(ip) => string | null', apply: 'country(', info: t('查询 IP 所属国家/地区 ISO CCA2 代码（离线 MMDB）', 'Lookup ISO CCA2 country code for an IP (offline MMDB)') },
    { label: 'geo', type: 'function', detail: '(ip) => object | null', apply: 'geo(', info: t('查询 IP 完整 GeoIP MMDB 记录对象', 'Lookup full GeoIP MMDB record object for an IP') },
  ];

  const regionMembers = [
    { label: 'cca2ToCca3', type: 'function', detail: '(code) => string | null', apply: 'cca2ToCca3(', info: t('将两位国家代码（如 HK）转换为三位代码（HKG）', 'Convert ISO CCA2 code (e.g. HK) to CCA3 (HKG)') },
    { label: 'cca3ToCca2', type: 'function', detail: '(code) => string | null', apply: 'cca3ToCca2(', info: t('将三位国家代码（如 HKG）转换为两位代码（HK）', 'Convert ISO CCA3 code (e.g. HKG) to CCA2 (HK)') },
    { label: 'flag', type: 'function', detail: '(code) => string', apply: 'flag(', info: t('根据 CCA2/CCA3 返回国旗 Emoji', 'Return flag emoji for a CCA2 or CCA3 code') },
    { label: 'name', type: 'function', detail: '(code, lang?) => string', apply: 'name(', info: t('获取地区英文或中文名称（lang="zh" 返回中文）', 'Return region name in English or Chinese (pass "zh" for Chinese)') },
    { label: 'info', type: 'function', detail: '(code) => RegionInfo | null', apply: 'info(', info: t('返回地区完整信息 { cca2, cca3, name, zhName, flag }', 'Return full region record { cca2, cca3, name, zhName, flag }') },
    { label: 'detect', type: 'function', detail: '(text) => RegionInfo | null', apply: 'detect(', info: t('从节点名称或文本中识别地区（支持国旗/中英文地名/IATA/CCA 代码）', 'Detect region from node name or text (flags, names, IATA, CCA2/CCA3)') },
    { label: 'list', type: 'function', detail: '() => RegionInfo[]', apply: 'list()', info: t('列出全部 ISO 3166-1 地区记录', 'List all ISO 3166-1 region records') },
  ];

  const cryptoMembers = [
    { label: 'hash', type: 'function', detail: '(alg, data, encoding?) => string', apply: 'hash(', info: t('计算指定算法的摘要哈希（默认 hex）', 'Compute cryptographic hash with the specified algorithm (default hex)') },
    { label: 'md5', type: 'function', detail: '(data, encoding?) => string', apply: 'md5(', info: t('计算 MD5 摘要', 'Compute MD5 digest') },
    { label: 'sha1', type: 'function', detail: '(data, encoding?) => string', apply: 'sha1(', info: t('计算 SHA-1 摘要', 'Compute SHA-1 digest') },
    { label: 'sha256', type: 'function', detail: '(data, encoding?) => string', apply: 'sha256(', info: t('计算 SHA-256 摘要', 'Compute SHA-256 digest') },
    { label: 'sha512', type: 'function', detail: '(data, encoding?) => string', apply: 'sha512(', info: t('计算 SHA-512 摘要', 'Compute SHA-512 digest') },
    { label: 'hmac', type: 'function', detail: '(alg, key, data, encoding?) => string', apply: 'hmac(', info: t('计算 HMAC 消息认证码', 'Compute HMAC digest') },
    { label: 'randomBytes', type: 'function', detail: '(size?, encoding?) => string', apply: 'randomBytes(', info: t('生成加密安全随机字节字符串（默认 16 字节 hex）', 'Generate cryptographically secure random bytes (default 16 bytes hex)') },
    { label: 'uuid', type: 'function', detail: '() => string', apply: 'uuid()', info: t('生成随机 UUID v4', 'Generate a random UUID v4') },
    { label: 'uuidv4', type: 'function', detail: '() => string', apply: 'uuidv4()', info: t('生成随机 UUID v4', 'Generate a random UUID v4') },
    { label: 'uuidv5', type: 'function', detail: '(name, namespace?) => string', apply: 'uuidv5(', info: t('基于名称与命名空间（dns/url/oid/x500 或 UUID）生成确定性 UUID v5', 'Generate deterministic UUID v5 from name and namespace (dns/url/oid/x500 or UUID)') },
    { label: 'base64UrlEncode', type: 'function', detail: '(str) => string', apply: 'base64UrlEncode(', info: t('UTF-8 字符串转 Base64URL 编码', 'Encode UTF-8 string to Base64URL') },
    { label: 'base64UrlDecode', type: 'function', detail: '(str) => string', apply: 'base64UrlDecode(', info: t('Base64URL 解码为 UTF-8 字符串', 'Decode Base64URL string to UTF-8') },
    { label: 'hexEncode', type: 'function', detail: '(str) => string', apply: 'hexEncode(', info: t('UTF-8 字符串转十六进制编码', 'Encode UTF-8 string to hex') },
    { label: 'hexDecode', type: 'function', detail: '(str) => string', apply: 'hexDecode(', info: t('十六进制字符串解码为 UTF-8', 'Decode hex string to UTF-8') },
  ];

  const urlMembers = [
    { label: 'parse', type: 'function', detail: '(urlStr, base?) => ParsedUrl', apply: 'parse(', info: t('解析 URL 为协议、主机、端口、路径与查询参数对象', 'Parse URL into protocol, host, port, pathname, and query object') },
    { label: 'format', type: 'function', detail: '(parts) => string', apply: 'format(', info: t('将 URL 组件对象重新格式化为完整 URL 字符串', 'Format URL parts object back into a URL string') },
    { label: 'parseQuery', type: 'function', detail: '(qs) => Record<string, string | string[]>', apply: 'parseQuery(', info: t('解析 URL Query 字符串为键值对象', 'Parse URL query string into a key-value map') },
    { label: 'stringifyQuery', type: 'function', detail: '(obj) => string', apply: 'stringifyQuery(', info: t('将键值对象序列化为 URL Query 字符串', 'Serialize a key-value object into a URL query string') },
    { label: 'encode', type: 'function', detail: '(str) => string', apply: 'encode(', info: t('URI 组件编码（encodeURIComponent）', 'Encode URI component (encodeURIComponent)') },
    { label: 'decode', type: 'function', detail: '(str) => string', apply: 'decode(', info: t('URI 组件解码（decodeURIComponent）', 'Decode URI component (decodeURIComponent)') },
  ];

  const globalCacheMembers = [
    { label: 'get', type: 'function', detail: '(key, loader?, { ttl? }) => Promise<any>', apply: 'get(', info: t('读取全局缓存；未命中且提供 loader 时自动加载并回填', 'Read from global cache; invokes loader and stores result on miss') },
    { label: 'set', type: 'function', detail: '(key, val, { ttl? }) => Promise<boolean>', apply: 'set(', info: t('写入全局持久化缓存（默认 TTL 300 秒）', 'Write value to global persistent cache (default TTL 300s)') },
    { label: 'has', type: 'function', detail: '(key) => Promise<boolean>', apply: 'has(', info: t('检查全局缓存键是否存在且未过期', 'Check whether a non-expired key exists in global cache') },
    { label: 'delete', type: 'function', detail: '(key) => Promise<boolean>', apply: 'delete(', info: t('删除指定全局缓存键', 'Delete a key from global cache') },
    { label: 'del', type: 'function', detail: '(key) => Promise<boolean>', apply: 'del(', info: t('delete() 的别名', 'Alias of delete()') },
    { label: 'chain', type: 'function', detail: '({ ttl? }) => CacheChain', apply: 'chain()', info: t('创建链式批量缓存加载器（.get(key, loader).resolve()）', 'Create a chained batch cache loader (.get(key, loader).resolve())') },
  ];

  const cacheChainMembers = [
    { label: 'get', type: 'function', detail: '(key, loader, opts?) => CacheChain', apply: 'get(', info: t('注册缓存键及未命中时的异步加载器', 'Register cache key and miss loader') },
    { label: 'resolve', type: 'function', detail: '() => Promise<Record<string, any>>', apply: 'resolve()', info: t('解析并返回所有缓存键值映射', 'Resolve and return all queued cache keys') },
    { label: 'then', type: 'function', detail: '(onFulfilled, onRejected?) => Promise', apply: 'then(', info: t('作为 Thenable 直接 await 或链式处理结果', 'Thenable hook for direct await or promise chaining') },
    { label: 'catch', type: 'function', detail: '(onRejected) => Promise', apply: 'catch(', info: t('捕获批量缓存加载异常', 'Catch errors during batch cache resolution') },
  ];

  const uaMembers = [
    { label: 'raw', type: 'property', detail: 'string', info: t('当前请求原始 User-Agent 字符串', 'Raw User-Agent header string') },
    { label: 'parse', type: 'function', detail: '(ua?) => UaInfo', apply: 'parse()', info: t('解析通用客户端 User-Agent', 'Parse universal client User-Agent') },
    { label: 'parseSingBox', type: 'function', detail: '(ua?) => SingBoxUa', apply: 'parseSingBox()', info: t('解析 Sing-box 客户端 UA（SFM/SFI/SFA/SFT/SFW/SFL）', 'Parse Sing-box client UA (SFM/SFI/SFA/SFT/SFW/SFL)') },
    { label: 'parseMihomo', type: 'function', detail: '(ua?) => MihomoUa', apply: 'parseMihomo()', info: t('解析 Mihomo / Clash Verge Rev / FlClash UA', 'Parse Mihomo / Clash Verge Rev / FlClash UA') },
    { label: 'parseSemver', type: 'function', detail: '(ver) => SemVer', apply: 'parseSemver(', info: t('解析语义化版本号', 'Parse a SemVer version string') },
    { label: 'compare', type: 'function', detail: '(v1, v2) => -1 | 0 | 1', apply: 'compare(', info: t('比较两个语义化版本大小', 'Compare two SemVer versions') },
    { label: 'matchesRange', type: 'function', detail: '(ver, range) => boolean', apply: 'matchesRange(', info: t('判断版本是否匹配版本范围', 'Check if a version matches a version range') },
  ];

  const semverMembers = [
    { label: 'parse', type: 'function', detail: '(ver) => SemVer', apply: 'parse(', info: t('解析语义化版本号', 'Parse SemVer version') },
    { label: 'compare', type: 'function', detail: '(v1, v2) => -1 | 0 | 1', apply: 'compare(', info: t('比较版本号', 'Compare SemVer versions') },
    { label: 'matchesRange', type: 'function', detail: '(ver, range) => boolean', apply: 'matchesRange(', info: t('判断版本范围匹配', 'Match version against range') },
  ];

  const labelMembers = [
    { label: 'normalize', type: 'function', detail: '(raw) => Record<string, string>', apply: 'normalize(', info: t('规范化并按键名排序标签对象', 'Normalize and sort label keys') },
    { label: 'parse', type: 'function', detail: '(selector) => AST', apply: 'parse(', info: t('解析标签选择器表达式', 'Parse label selector expression') },
    { label: 'match', type: 'function', detail: '(itemOrLabels, selector) => boolean', apply: 'match(', info: t('判断节点或标签对象是否匹配选择器', 'Test if an item or labels object matches selector') },
    { label: 'filter', type: 'function', detail: '(items, selector) => items[]', apply: 'filter(', info: t('按标签选择器筛选列表', 'Filter items by label selector') },
    { label: 'query', type: 'function', detail: '(items, queryStr, opts?) => items[]', apply: 'query(', info: t('按统一搜索与标签语法筛选列表', 'Filter items using unified search & label query') },
  ];

  const searchMembers = [
    { label: 'parse', type: 'function', detail: '(queryStr) => AST', apply: 'parse(', info: t('解析统一搜索查询', 'Parse unified search query') },
    { label: 'match', type: 'function', detail: '(item, queryStr, opts?) => boolean', apply: 'match(', info: t('测试单条对象是否匹配查询', 'Test whether item matches query') },
    { label: 'filter', type: 'function', detail: '(items, queryStr, opts?) => items[]', apply: 'filter(', info: t('按查询字符串筛选列表', 'Filter list by query string') },
  ];

  const base64Members = [
    { label: 'encode', type: 'function', detail: '(str) => string', apply: 'encode(', info: t('Base64 编码字符串', 'Encode UTF-8 string to Base64') },
    { label: 'decode', type: 'function', detail: '(str) => string', apply: 'decode(', info: t('Base64 解码为 UTF-8 字符串', 'Decode Base64 string to UTF-8') },
  ];

  const platformInstanceMembers = [
    { label: 'parse', type: 'function', detail: '(input) => InternalNode[]', apply: 'parse(', info: t('将当前平台配置/节点数组解析为带 nodeMeta 的内部节点数组', 'Parse platform config/array into internal canonical nodes with nodeMeta') },
    { label: 'produce', type: 'function', detail: '(proxies, opts?) => object[]', apply: 'produce(', info: t('将内部节点数组转换为目标平台配置数组', 'Convert internal nodes into target platform array') },
    { label: 'produceSplit', type: 'function', detail: '(proxies, opts?) => SplitResult', apply: 'produceSplit(', info: t('拆分产出（Sing-box: outbounds/endpoints；Mihomo: proxies/proxy-groups）', 'Produce split buckets (outbounds/endpoints or proxies/proxy-groups)') },
    { label: 'ua', type: 'property', detail: 'PlatformUa', info: t('当前平台专属 UA 解析结果对象', 'Parsed platform-specific User-Agent info') },
    { label: 'parseUa', type: 'function', detail: '(uaStr?) => PlatformUa', apply: 'parseUa()', info: t('按当前平台规则解析指定 UA 字符串', 'Parse a User-Agent string with this platform parser') },
    { label: 'version', type: 'property', detail: 'string', info: t('当前生效的目标核心版本号', 'Resolved target core version string') },
    { label: 'channel', type: 'property', detail: "'stable' | 'testing'", info: t('目标核心版本渠道', 'Target core release channel') },
    { label: 'semver', type: 'property', detail: 'SemVer', info: t('当前版本解析后的 SemVer 对象', 'Parsed SemVer object of resolved version') },
    { label: 'target', type: 'property', detail: "'sing-box' | 'mihomo'", info: t('目标平台标识', 'Target platform identifier') },
  ];

  const httpFetcherMembers = [
    { label: 'get', type: 'function', detail: '(url) => RequestBuilder', apply: 'get(', info: t('发起 GET 请求构建器（需调用 .trust().ret()）', 'Start GET request builder (requires .trust().ret())') },
    { label: 'post', type: 'function', detail: '(url) => RequestBuilder', apply: 'post(', info: t('发起 POST 请求构建器（需调用 .trust().ret()）', 'Start POST request builder (requires .trust().ret())') },
    { label: 'request', type: 'function', detail: '(method, url) => RequestBuilder', apply: 'request(', info: t('发起自定义 HTTP 方法请求构建器', 'Start custom HTTP method builder') },
    { label: 'header', type: 'function', detail: '(key, value) => Builder', apply: 'header(', info: t('添加单个请求头', 'Add a request header') },
    { label: 'headers', type: 'function', detail: '(obj) => Builder', apply: 'headers(', info: t('批量合并请求头对象', 'Merge a headers object') },
    { label: 'body', type: 'function', detail: '(data) => Builder', apply: 'body(', info: t('设置请求体（字符串或对象）', 'Set request body') },
    { label: 'timeout', type: 'function', detail: '(ms) => Builder', apply: 'timeout(', info: t('设置超时时间（毫秒）', 'Set timeout in milliseconds') },
    { label: 'trust', type: 'function', detail: '() => Builder', apply: 'trust()', info: t('显式声明信任该外部请求（必须调用）', 'Explicitly confirm trust for this external request (required)') },
    { label: 'ret', type: 'function', detail: '() => Promise<string>', apply: 'ret()', info: t('执行请求并返回响应文本', 'Execute request and return response text') },
  ];

  const githubFetcherMembers = [
    { label: 'get', type: 'function', detail: '() => Builder', apply: 'get()', info: t('开始构建 GitHub 原始文件拉取请求', 'Start GitHub raw file fetch builder') },
    { label: 'user', type: 'function', detail: '(owner) => Builder', apply: 'user(', info: t('设置仓库所有者', 'Set GitHub repository owner') },
    { label: 'repo', type: 'function', detail: '(name) => Builder', apply: 'repo(', info: t('设置仓库名称', 'Set repository name') },
    { label: 'branch', type: 'function', detail: '(name) => Builder', apply: 'branch(', info: t('设置分支名', 'Set branch name') },
    { label: 'tag', type: 'function', detail: '(tag) => Builder', apply: 'tag(', info: t('设置标签名', 'Set git tag') },
    { label: 'hash', type: 'function', detail: '(sha) => Builder', apply: 'hash(', info: t('设置 Commit Hash', 'Set commit hash') },
    { label: 'file', type: 'function', detail: '(path) => Builder', apply: 'file(', info: t('设置仓库内文件路径', 'Set file path inside repository') },
    { label: 'ret', type: 'function', detail: '() => Promise<string>', apply: 'ret()', info: t('拉取并返回文件文本', 'Fetch and return file text') },
  ];

  const cacheMembers = [
    { label: 'namespace', type: 'property', detail: 'string', info: t('当前隔离缓存命名空间', 'Namespace of this isolated cache instance') },
    { label: 'scope', type: 'property', detail: "'script' | 'pipeline'", info: t('缓存隔离作用域（script 或 pipeline）', 'Cache isolation scope (script or pipeline)') },
    { label: 'defaultTtl', type: 'property', detail: 'number', info: t('默认过期时间（秒）', 'Default TTL in seconds') },
    { label: 'get', type: 'function', detail: '(key, loader?, { ttl? }) => Promise<any>', apply: 'get(', info: t('读取隔离缓存；未命中且提供 loader 时自动加载并存储', 'Read from scoped cache; runs loader and persists on miss') },
    { label: 'set', type: 'function', detail: '(key, val, { ttl? }) => Promise<boolean>', apply: 'set(', info: t('写入隔离缓存键值', 'Store a value in this scoped cache') },
    { label: 'has', type: 'function', detail: '(key) => Promise<boolean>', apply: 'has(', info: t('检查隔离缓存中是否存在该键', 'Check whether key exists in this scoped cache') },
    { label: 'delete', type: 'function', detail: '(key) => Promise<boolean>', apply: 'delete(', info: t('删除隔离缓存中的指定键', 'Delete a key from this scoped cache') },
    { label: 'del', type: 'function', detail: '(key) => Promise<boolean>', apply: 'del(', info: t('delete() 的别名', 'Alias of delete()') },
    { label: 'clear', type: 'function', detail: '() => Promise<number>', apply: 'clear()', info: t('清空当前命名空间下的全部缓存键并返回清理条数', 'Clear all keys in this scoped namespace and return deleted count') },
  ];

  const internalNodeMembers = [
    { label: 'name', type: 'property', detail: 'string', info: t('节点显示名称', 'Node display name') },
    { label: 'type', type: 'property', detail: 'string', info: t('协议类型（shadowsocks / vmess / vless / trojan / hysteria2 等）', 'Protocol type (shadowsocks, vmess, vless, trojan, hysteria2, etc.)') },
    { label: 'config', type: 'property', detail: 'object', info: t('协议规范化配置对象（server / server_port / tls / transport 等）', 'Canonical protocol config object (server, server_port, tls, transport, ...)') },
    { label: 'labels', type: 'property', detail: 'Record<string, string>', info: t('节点标签字典（值必须为无空格字符串，如 Location = "HKG"）', 'Node labels map (string values without spaces, e.g. Location = "HKG")') },
    { label: 'nodeMeta', type: 'property', detail: 'NodeMeta', info: t('节点元信息（id / isPrivate / notes / subscriptionId / overrides / anonymousOverrides）', 'Node metadata (id, isPrivate, notes, subscriptionId, overrides, anonymousOverrides)') },
  ];

  const nodeMetaMembers = [
    { label: 'id', type: 'property', detail: 'string', info: t('节点唯一 ID', 'Unique node ID') },
    { label: 'isPrivate', type: 'property', detail: 'boolean', info: t('是否为用户私有节点', 'Whether node is user-private') },
    { label: 'notes', type: 'property', detail: 'string', info: t('节点备注信息', 'Optional node notes') },
    { label: 'subscriptionId', type: 'property', detail: 'string', info: t('来源订阅源 ID（仅订阅源节点）', 'Origin subscription source ID') },
    { label: 'subscriptionName', type: 'property', detail: 'string', info: t('来源订阅源名称（仅订阅源节点）', 'Origin subscription source name') },
    { label: 'overrides', type: 'property', detail: 'Record<string, any>', info: t('按平台绑定的命名覆写引用', 'Named override bindings keyed by target platform') },
    { label: 'anonymousOverrides', type: 'property', detail: 'Record<string, any>', info: t('按平台保留的匿名覆写（含解析保留的专有字段）', 'Platform-specific anonymous overrides (including unmapped fields)') },
  ];

  const userMembers = [
    { label: 'id', type: 'function', detail: '() => string', apply: 'id()', info: t('返回当前用户 ID', 'Return current user ID') },
    { label: 'proxies', type: 'function', detail: '({ labels?, query?, type?, includePrivate? }) => InternalNode[]', apply: 'proxies()', info: t('获取当前用户有权限的全部节点（含单节点与订阅源节点）', 'Return all accessible nodes for current user (single nodes + subscription sources)') },
  ];

  const secretMembers = [
    { label: 'get', type: 'function', detail: '(key, { fallback? }) => string | null', apply: 'get(', info: t('按键名读取当前权限范围内的加密密钥', 'Read an encrypted secret in current permission scope') },
  ];

  const loggerMembers = [
    { label: 'info', type: 'function', detail: '(...args) => void', apply: 'info(', info: t('记录一般信息日志', 'Log info message') },
    { label: 'warn', type: 'function', detail: '(...args) => void', apply: 'warn(', info: t('记录警告日志', 'Log warning message') },
    { label: 'error', type: 'function', detail: '(...args) => void', apply: 'error(', info: t('记录错误日志', 'Log error message') },
    { label: 'debug', type: 'function', detail: '(...args) => void', apply: 'debug(', info: t('记录调试日志', 'Log debug message') },
  ];

  const requestResponseMembers = [
    { label: 'statusCode', type: 'property', detail: 'number', info: t('读取或设置 HTTP 响应状态码（Fastify 风格）', 'Get or set HTTP response status code (Fastify-style)') },
    { label: 'code', type: 'function', detail: '(statusCode) => Response', apply: 'code(', info: t('设置 HTTP 响应状态码并支持链式调用', 'Set HTTP status code (chainable)') },
    { label: 'status', type: 'function', detail: '(statusCode) => Response', apply: 'status(', info: t('code() 的别名，设置 HTTP 状态码', 'Alias of code(), sets HTTP status code') },
    { label: 'header', type: 'function', detail: '(name, value) => Response', apply: 'header(', info: t('设置单个 HTTP 响应头并支持链式调用', 'Set a single HTTP response header (chainable)') },
    { label: 'headers', type: 'function', detail: '(obj) => Response', apply: 'headers(', info: t('批量设置多个 HTTP 响应头并支持链式调用', 'Set multiple HTTP response headers (chainable)') },
    { label: 'getHeader', type: 'function', detail: '(name) => string | string[] | undefined', apply: 'getHeader(', info: t('获取已设置的指定响应头值', 'Get a previously set response header') },
    { label: 'getHeaders', type: 'function', detail: '() => Record<string, string | string[]>', apply: 'getHeaders()', info: t('获取当前全部已设置的响应头浅拷贝', 'Get a shallow copy of all response headers') },
    { label: 'hasHeader', type: 'function', detail: '(name) => boolean', apply: 'hasHeader(', info: t('判断是否已设置指定响应头', 'Check whether a response header has been set') },
    { label: 'removeHeader', type: 'function', detail: '(name) => Response', apply: 'removeHeader(', info: t('移除指定响应头并支持链式调用', 'Remove a response header (chainable)') },
    { label: 'type', type: 'function', detail: '(contentType) => Response', apply: 'type(', info: t('设置 Content-Type 响应头并支持链式调用', 'Set the Content-Type header (chainable)') },
    { label: 'redirect', type: 'function', detail: '(urlOrCode, maybeCodeOrUrl?) => Response', apply: 'redirect(', info: t('发送 HTTP 重定向响应（支持 redirect(url) 或 redirect(code, url)）', 'Send an HTTP redirect (supports redirect(url) or redirect(code, url))') },
    { label: 'send', type: 'function', detail: '(payload) => Response', apply: 'send(', info: t('设置并替换整个 HTTP 响应体（对象自动 JSON 序列化）', 'Replace and send the full HTTP response body (auto-JSON for objects)') },
    { label: 'write', type: 'function', detail: '(data, { contentType?, statusCode?, headers? }) => Response', apply: 'write(', info: t('向 HTTP 响应追加输出内容（支持多次调用与跨脚本累加）', 'Append chunk to HTTP response body (accumulates across chained calls/scripts)') },
  ];

  const fetchResponseMembers = [
    { label: 'status', type: 'property', detail: 'number', info: t('拉取上游订阅时的 HTTP 状态码', 'HTTP status code from upstream fetch') },
    { label: 'statusText', type: 'property', detail: 'string', info: t('HTTP 状态描述文本', 'HTTP status text') },
    { label: 'ok', type: 'property', detail: 'boolean', info: t('请求是否成功（2xx）', 'Whether fetch succeeded (2xx)') },
    { label: 'url', type: 'property', detail: 'string', info: t('最终重定向后的请求地址', 'Final URL after redirects') },
    { label: 'headers', type: 'property', detail: 'Record<string, string>', info: t('小写键名的响应头字典（如 subscription-userinfo）', 'Lowercased response headers (e.g. subscription-userinfo)') },
    { label: 'fetchedAt', type: 'property', detail: 'number', info: t('拉取完成时间戳（毫秒）', 'Fetch completion timestamp (ms)') },
  ];

  const subscriptionMetaMembers = [
    { label: 'id', type: 'property', detail: 'string', info: t('订阅源 ID', 'Subscription source ID') },
    { label: 'name', type: 'property', detail: 'string', info: t('订阅源名称', 'Subscription source name') },
    { label: 'mode', type: 'property', detail: "'auto' | 'manual_fetch' | 'manual_input'", info: t('更新方式', 'Update mode') },
    { label: 'format', type: 'property', detail: 'string', info: t('锁定的订阅格式', 'Pinned format') },
    { label: 'labels', type: 'property', detail: 'Record<string, string>', info: t('订阅源标签字典', 'Subscription source labels') },
    { label: 'lastFetchedAt', type: 'property', detail: 'number | null', info: t('最近一次拉取时间戳', 'Last fetched timestamp') },
    { label: 'contentUpdatedAt', type: 'property', detail: 'number | null', info: t('内容最后更新时间戳', 'Last content update timestamp') },
  ];

  const requestObjMembers = [
    { label: 'id', type: 'property', detail: 'string', info: t('Fastify 请求唯一追踪 ID', 'Fastify request trace ID') },
    { label: 'method', type: 'property', detail: 'string', info: t('HTTP 请求方法（GET / POST 等）', 'HTTP request method (GET, POST, ...)') },
    { label: 'url', type: 'property', detail: 'string', info: t('当前请求路径与查询字符串', 'Request URL path and query string') },
    { label: 'originalUrl', type: 'property', detail: 'string', info: t('原始请求 URL', 'Original request URL') },
    { label: 'protocol', type: 'property', detail: 'string', info: t('请求协议（http / https）', 'Request protocol (http / https)') },
    { label: 'hostname', type: 'property', detail: 'string', info: t('不含端口的主机名', 'Request hostname without port') },
    { label: 'host', type: 'property', detail: 'string', info: t('含端口的 Host 头值', 'Request Host header value (with optional port)') },
    { label: 'port', type: 'property', detail: 'number | null', info: t('请求端口号（如有）', 'Request port number if available') },
    { label: 'ip', type: 'property', detail: 'string', info: t('客户端来源 IP 地址', 'Client IP address') },
    { label: 'ips', type: 'property', detail: 'string[]', info: t('代理链来源 IP 列表', 'Proxy chain client IP list') },
    { label: 'headers', type: 'property', detail: 'Record<string, string>', info: t('小写键名的客户端请求头字典', 'Lowercased client request headers') },
    { label: 'query', type: 'property', detail: 'Record<string, string>', info: t('客户端请求的 URL Query 参数对象', 'Client request URL query parameters') },
    { label: 'params', type: 'property', detail: 'Record<string, string>', info: t('路由路径参数对象', 'Route path parameters') },
    { label: 'cookies', type: 'property', detail: 'Record<string, string>', info: t('已解析的请求 Cookie 字典', 'Parsed request cookies map') },
    { label: 'ua', type: 'property', detail: 'UaInfo', info: t('已解析的客户端 UA 对象', 'Parsed client UA object') },
  ];

  const parsedUaMembers = [
    { label: 'raw', type: 'property', detail: 'string', info: t('原始 User-Agent 字符串', 'Raw User-Agent string') },
    { label: 'target', type: 'property', detail: "'sing-box' | 'mihomo' | 'unknown'", info: t('识别到的目标核心', 'Detected target core') },
    { label: 'client', type: 'property', detail: 'string', info: t('客户端名称（SFM / SFI / flclash / clash-verge-rev 等）', 'Client identifier') },
    { label: 'platform', type: 'property', detail: 'string', info: t('操作系统平台（macos / ios / android / windows / linux）', 'OS platform') },
    { label: 'version', type: 'property', detail: 'SemVer', info: t('解析后的 SemVer 版本对象（full / major / minor / patch）', 'Parsed SemVer object') },
    { label: 'versionString', type: 'property', detail: 'string', info: t('完整版本号字符串', 'Full version string') },
    { label: 'isSingBox', type: 'property', detail: 'boolean', info: t('是否为 Sing-box 客户端', 'Whether client is Sing-box') },
    { label: 'isMihomo', type: 'property', detail: 'boolean', info: t('是否为 Mihomo 生态客户端', 'Whether client is Mihomo ecosystem') },
    { label: 'isZhCN', type: 'property', detail: 'boolean', info: t('客户端语言是否为简体中文', 'Whether language is Simplified Chinese') },
  ];

  const groupMembers = [
    { label: 'id', type: 'property', detail: 'string', info: t('节点组 ID', 'Node group ID') },
    { label: 'name', type: 'property', detail: 'string', info: t('节点组名称', 'Node group name') },
    { label: 'labels', type: 'property', detail: 'Record<string, string>', info: t('节点组标签', 'Node group labels') },
  ];

  return {
    libMembers,
    yamlMembers,
    jsoncMembers,
    resolverMembers,
    ipMembers,
    regionMembers,
    cryptoMembers,
    urlMembers,
    globalCacheMembers,
    cacheChainMembers,
    uaMembers,
    semverMembers,
    labelMembers,
    searchMembers,
    base64Members,
    platformInstanceMembers,
    httpFetcherMembers,
    githubFetcherMembers,
    cacheMembers,
    internalNodeMembers,
    nodeMetaMembers,
    userMembers,
    secretMembers,
    loggerMembers,
    requestResponseMembers,
    fetchResponseMembers,
    subscriptionMetaMembers,
    requestObjMembers,
    parsedUaMembers,
    groupMembers,
  };
}

function inferVarTypes(docText) {
  const map = new Map();
  const patterns = [
    [/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*lib\.create(?:SingBox|Mihomo)\s*\(/g, 'platform'],
    [/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*lib\.createResolver\s*\(/g, 'resolver'],
    [/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*lib\.createHttpFetcher\s*\(/g, 'http'],
    [/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*lib\.createGithubFetcher\s*\(/g, 'github'],
    [/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*lib\.createCache\s*\(/g, 'cache'],
    [/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*lib\.cache\.chain\s*\(/g, 'cacheChain'],
    [/\.(?:map|filter|forEach|find)\s*\(\s*(?:\(\s*)?([A-Za-z_$][\w$]*)\s*(?:,|\)|=>)/g, 'internalNode'],
  ];
  for (const [re, kind] of patterns) {
    let m;
    while ((m = re.exec(docText)) !== null) {
      map.set(m[1], kind);
    }
  }
  return map;
}

function buildContextGlobals(scriptKind, isZh) {
  const t = (zh, en) => textByLang(zh, en, isZh);
  const shared = [
    { label: 'lib', type: 'namespace', detail: 'SubScriptLib', info: t('SubScript 内置标准库', 'SubScript universal standard library') },
    { label: 'secret', type: 'namespace', detail: '{ get }', info: t('读取当前权限范围内的加密密钥', 'Read encrypted secrets') },
    { label: 'logger', type: 'namespace', detail: '{ info, warn, error, debug }', info: t('输出调试与运行日志', 'Write execution logs') },
  ];

  if (scriptKind === 'subscribe') {
    return [
      ...shared,
      { label: 'content', type: 'variable', detail: 'string', info: t('订阅源原始内容文本', 'Raw subscription content string') },
      { label: 'platform', type: 'variable', detail: 'string', info: t('当前订阅格式（mihomo / sing-box / uri / internal）', 'Pinned subscription format') },
      { label: 'format', type: 'variable', detail: 'string', info: t('platform 的别名', 'Alias of platform') },
      { label: 'response', type: 'variable', detail: 'FetchResponse | null', info: t('上游 HTTP 拉取响应对象（手动输入时为 null）', 'Upstream HTTP response metadata (null for manual input)') },
      { label: 'subscription', type: 'variable', detail: 'SubscriptionMeta', info: t('当前订阅源元信息（id / name / mode / labels 等）', 'Current subscription source metadata') },
      { label: 'request', type: 'variable', detail: 'RequestInfo', info: t('触发本次执行的下游请求上下文', 'Downstream HTTP request context') },
      { label: 'ua', type: 'variable', detail: 'UaInfo', info: t('已解析的下游客户端 UA 信息', 'Parsed downstream client UA') },
      { label: 'user', type: 'namespace', detail: '{ id }', info: t('当前用户信息', 'Current user context') },
    ];
  }

  if (scriptKind === 'request') {
    return [
      ...shared,
      { label: 'config', type: 'variable', detail: 'Record<string, any>', info: t('configure() 声明并解析后的生效配置项', 'Effective config values from configure()') },
      { label: 'user', type: 'namespace', detail: '{ id, proxies }', info: t('当前用户与可用节点集合（user.proxies()）', 'Current user & accessible proxies') },
      { label: 'request', type: 'variable', detail: 'RequestInfo', info: t('Fastify 风格 HTTP 请求对象（method / url / query / headers / ip / ua）', 'Fastify-aligned HTTP request object (method / url / query / headers / ip / ua)') },
      { label: 'response', type: 'variable', detail: 'ResponseWriter', info: t('Fastify 风格响应对象（code / header / type / send / write / redirect）', 'Fastify-aligned response writer (code / header / type / send / write / redirect)') },
      { label: 'ua', type: 'variable', detail: 'UaInfo', info: t('已解析的客户端 User-Agent 对象', 'Parsed client User-Agent') },
      { label: 'prev', type: 'variable', detail: 'Record<string, any>', info: t('上游 Pipeline 脚本累积合并的返回结果', 'Merged return values from upstream pipeline scripts') },
    ];
  }

  if (scriptKind === 'node_group') {
    return [
      ...shared,
      { label: 'nodes', type: 'variable', detail: 'InternalNode[]', info: t('节点组内全部节点数组（含引用的订阅源节点）', 'All member nodes in this group (including referenced sources)') },
      { label: 'group', type: 'variable', detail: 'GroupMeta', info: t('当前节点组信息（id / name / labels）', 'Current node group info') },
    ];
  }

  if (scriptKind === 'override') {
    return [
      ...shared,
      { label: 'node', type: 'variable', detail: 'PlatformNode', info: t('当前目标平台原生节点对象（可直接修改或返回新对象）', 'Mutable target-platform node object') },
      { label: 'rawNode', type: 'variable', detail: 'Readonly<InternalNode>', info: t('只读的原始内部节点对象', 'Deeply frozen internal canonical node') },
      { label: 'targetPlatform', type: 'variable', detail: 'string', info: t('目标平台 ID（sing-box / mihomo）', 'Target platform ID') },
      { label: 'version', type: 'variable', detail: 'string', info: t('目标客户端版本号', 'Target client version') },
      { label: 'labels', type: 'variable', detail: 'Record<string, string>', info: t('当前节点标签字典', 'Node labels map') },
    ];
  }

  // 'node'
  return [
    ...shared,
    { label: 'node', type: 'variable', detail: 'InternalNode', info: t('内部标准节点对象（返回新对象更新，返回 null 排除）', 'Canonical internal node (return updated object or null to exclude)') },
    { label: 'targetPlatform', type: 'variable', detail: 'string', info: t('当前即将转换的目标平台', 'Target platform being produced') },
    { label: 'version', type: 'variable', detail: 'string', info: t('目标客户端版本号', 'Target client version') },
    { label: 'labels', type: 'variable', detail: 'Record<string, string>', info: t('当前节点标签字典', 'Node labels map') },
  ];
}

function buildSnippets(scriptKind, isZh) {
  const t = (zh, en) => textByLang(zh, en, isZh);
  const common = [
    {
      label: 'lib.createHttpFetcher.trust',
      type: 'snippet',
      detail: t('HTTP 请求', 'HTTP fetch'),
      apply: 'await lib.createHttpFetcher().get("https://example.com").trust().ret()',
      info: t('受控外部 HTTP GET 请求模板', 'Trusted HTTP GET request snippet'),
    },
    {
      label: 'lib.createGithubFetcher.get',
      type: 'snippet',
      detail: t('GitHub 文件', 'GitHub raw'),
      apply: 'await lib.createGithubFetcher().get().user("owner").repo("repo").branch("main").file("path").ret()',
      info: t('GitHub 原始文件拉取模板', 'GitHub raw file fetch snippet'),
    },
  ];
  if (scriptKind === 'subscribe') {
    return [
      ...common,
      {
        label: 'mihomo.parse',
        type: 'snippet',
        detail: t('Mihomo 模板', 'Mihomo template'),
        apply: 'const cfg = lib.yaml.load(content);\nconst mihomo = lib.createMihomo();\nconst nodes = mihomo.parse([...(cfg?.proxies || [])]);',
        info: t('Mihomo 订阅解析代码片段', 'Mihomo subscription parse snippet'),
      },
      {
        label: 'singbox.parse',
        type: 'snippet',
        detail: t('Sing-box 模板', 'Sing-box template'),
        apply: 'const cfg = JSON.parse(content);\nconst singbox = lib.createSingBox();\nconst nodes = singbox.parse([...(cfg?.outbounds || [])]);',
        info: t('Sing-box 订阅解析代码片段', 'Sing-box subscription parse snippet'),
      },
    ];
  }
  return common;
}

/**
 * Extract the member-access chain right before the cursor, safely walking backward across
 * balanced parentheses/brackets and quoted string literals (such as URLs or option objects).
 */
function extractDotAccessBeforeCursor(beforeCursor) {
  const partialMatch = beforeCursor.match(/\.([A-Za-z_$][\w$]*)?$/);
  if (!partialMatch) return null;
  const partial = partialMatch[1] || '';
  let i = beforeCursor.length - partialMatch[0].length - 1;
  const endIdx = i + 1;

  while (i >= 0) {
    const ch = beforeCursor[i];
    if (ch === ')' || ch === ']') {
      const closeCh = ch;
      const openCh = ch === ')' ? '(' : '[';
      let depth = 1;
      i -= 1;
      while (i >= 0 && depth > 0) {
        const c = beforeCursor[i];
        if (c === '"' || c === "'" || c === '`') {
          const quote = c;
          i -= 1;
          while (i >= 0) {
            if (beforeCursor[i] === quote && beforeCursor[i - 1] !== '\\') break;
            i -= 1;
          }
        } else if (c === closeCh) {
          depth += 1;
        } else if (c === openCh) {
          depth -= 1;
        }
        i -= 1;
      }
      if (depth !== 0) return null;
      continue;
    }
    if (/[A-Za-z0-9_$.]/.test(ch)) {
      i -= 1;
      continue;
    }
    break;
  }

  const chain = beforeCursor.slice(i + 1, endIdx).trim();
  if (!chain || !/^[A-Za-z_$]/.test(chain)) return null;
  return { chain, partial };
}

/**
 * Collapse balanced `(...)` arguments to `()` so chained calls with URLs or objects match cleanly.
 */
function collapseCallArgs(chain) {
  let out = '';
  let i = 0;
  while (i < chain.length) {
    if (chain[i] === '(') {
      let depth = 1;
      i += 1;
      while (i < chain.length && depth > 0) {
        const c = chain[i];
        if (c === '"' || c === "'" || c === '`') {
          const quote = c;
          i += 1;
          while (i < chain.length) {
            if (chain[i] === '\\') {
              i += 2;
              continue;
            }
            if (chain[i] === quote) break;
            i += 1;
          }
        } else if (c === '(') {
          depth += 1;
        } else if (c === ')') {
          depth -= 1;
        }
        i += 1;
      }
      out += '()';
    } else {
      out += chain[i];
      i += 1;
    }
  }
  return out.replace(/\s+/g, '');
}

function resolveMemberCompletions(chainText, scriptKind, docText, catalog) {
  const cleaned = collapseCallArgs(chainText);
  if (cleaned === 'lib') return catalog.libMembers;
  if (cleaned === 'lib.yaml') return catalog.yamlMembers;
  if (cleaned === 'lib.jsonc') return catalog.jsoncMembers;
  if (cleaned === 'lib.ip') return catalog.ipMembers;
  if (cleaned === 'lib.region') return catalog.regionMembers;
  if (cleaned === 'lib.crypto') return catalog.cryptoMembers;
  if (cleaned === 'lib.url') return catalog.urlMembers;
  if (cleaned === 'lib.cache') return catalog.globalCacheMembers;
  if (cleaned === 'lib.ua') return catalog.uaMembers;
  if (cleaned === 'lib.semver') return catalog.semverMembers;
  if (cleaned === 'lib.label') return catalog.labelMembers;
  if (cleaned === 'lib.search') return catalog.searchMembers;
  if (cleaned === 'lib.base64') return catalog.base64Members;
  if (cleaned === 'user') {
    return scriptKind === 'subscribe'
      ? catalog.userMembers.filter((m) => m.label === 'id')
      : catalog.userMembers;
  }
  if (cleaned === 'secret') return catalog.secretMembers;
  if (cleaned === 'logger') return catalog.loggerMembers;
  if (cleaned === 'group') return catalog.groupMembers;
  if (cleaned === 'subscription') return catalog.subscriptionMetaMembers;
  if (cleaned === 'request') return catalog.requestObjMembers;
  if (cleaned === 'ua' || cleaned === 'request.ua') return catalog.parsedUaMembers;
  if (cleaned === 'response') {
    return scriptKind === 'subscribe' ? catalog.fetchResponseMembers : catalog.requestResponseMembers;
  }
  if (scriptKind !== 'subscribe' && /^response(?:\.[a-zA-Z]+\(\))+$/.test(cleaned)) {
    return catalog.requestResponseMembers;
  }
  if (cleaned === 'rawNode') {
    return catalog.internalNodeMembers;
  }
  if ((cleaned === 'node' || cleaned === 'n') && scriptKind !== 'override') {
    return catalog.internalNodeMembers;
  }
  if (cleaned.endsWith('.nodeMeta') || cleaned === 'nodeMeta') {
    return catalog.nodeMetaMembers;
  }
  if (/create(?:SingBox|Mihomo)\(\)$/.test(cleaned)) {
    return catalog.platformInstanceMembers;
  }
  if (/createResolver\(\)$/.test(cleaned)) {
    return catalog.resolverMembers;
  }
  if (/createHttpFetcher\(\)(?:\.[a-zA-Z]+\(\))*$/.test(cleaned)) {
    return catalog.httpFetcherMembers;
  }
  if (/createGithubFetcher\(\)(?:\.[a-zA-Z]+\(\))*$/.test(cleaned)) {
    return catalog.githubFetcherMembers;
  }
  if (/createCache\(\)$/.test(cleaned)) {
    return catalog.cacheMembers;
  }
  if (/lib\.cache\.chain\(\)(?:\.[a-zA-Z]+\(\))*$/.test(cleaned)) {
    return catalog.cacheChainMembers;
  }

  // Local variable type inference (including chained calls like `http.get("...").`)
  const segments = cleaned.split('.');
  const rootVar = segments[0];
  const inferred = inferVarTypes(docText).get(rootVar);
  if (segments.length === 1) {
    if (inferred === 'platform') return catalog.platformInstanceMembers;
    if (inferred === 'resolver') return catalog.resolverMembers;
    if (inferred === 'http') return catalog.httpFetcherMembers;
    if (inferred === 'github') return catalog.githubFetcherMembers;
    if (inferred === 'cache') return catalog.cacheMembers;
    if (inferred === 'cacheChain') return catalog.cacheChainMembers;
    if (inferred === 'internalNode') return catalog.internalNodeMembers;
  } else {
    const tail = segments.slice(1);
    if (inferred === 'http' && tail.every((s) => /^[a-zA-Z]+\(\)$/.test(s))) {
      return catalog.httpFetcherMembers;
    }
    if (inferred === 'github' && tail.every((s) => /^[a-zA-Z]+\(\)$/.test(s))) {
      return catalog.githubFetcherMembers;
    }
    if (inferred === 'cacheChain' && tail.every((s) => /^[a-zA-Z]+\(\)$/.test(s))) {
      return catalog.cacheChainMembers;
    }
  }

  return null;
}

function buildHoverIndex(scriptKind, catalog, isZh) {
  const qualified = new Map();
  const unqualified = new Map();
  const addGroup = (items, prefixes = [], { addUnqualified = true } = {}) => {
    const prefixList = Array.isArray(prefixes) ? prefixes : prefixes ? [prefixes] : [];
    for (const item of items) {
      for (const prefix of prefixList) {
        const key = `${prefix}.${item.label}`;
        if (!qualified.has(key)) qualified.set(key, item);
      }
      if (addUnqualified && !unqualified.has(item.label)) {
        unqualified.set(item.label, item);
      }
    }
  };
  addGroup(buildContextGlobals(scriptKind, isZh));
  addGroup(catalog.libMembers, 'lib');
  addGroup(catalog.yamlMembers, 'lib.yaml');
  addGroup(catalog.jsoncMembers, 'lib.jsonc');
  addGroup(catalog.ipMembers, 'lib.ip');
  addGroup(catalog.regionMembers, 'lib.region');
  addGroup(catalog.cryptoMembers, 'lib.crypto');
  addGroup(catalog.urlMembers, 'lib.url');
  addGroup(catalog.globalCacheMembers, 'lib.cache');
  addGroup(catalog.cacheChainMembers, 'cacheChain');
  addGroup(catalog.resolverMembers, 'resolver');
  addGroup(catalog.uaMembers, 'lib.ua');
  addGroup(catalog.semverMembers, 'lib.semver');
  addGroup(catalog.labelMembers, 'lib.label');
  addGroup(catalog.searchMembers, 'lib.search');
  addGroup(catalog.base64Members, 'lib.base64');
  addGroup(catalog.platformInstanceMembers, ['platform', 'singbox', 'mihomo']);
  addGroup(catalog.httpFetcherMembers, 'http');
  addGroup(catalog.githubFetcherMembers, 'github');
  addGroup(catalog.cacheMembers, 'cache');
  addGroup(catalog.nodeMetaMembers, 'nodeMeta');
  if (scriptKind !== 'override') {
    addGroup(catalog.internalNodeMembers, ['node', 'internalNode']);
  }
  addGroup(catalog.internalNodeMembers, 'rawNode', { addUnqualified: false });
  addGroup(
    scriptKind === 'subscribe'
      ? catalog.userMembers.filter((m) => m.label === 'id')
      : catalog.userMembers,
    'user',
  );
  addGroup(catalog.secretMembers, 'secret');
  addGroup(catalog.loggerMembers, 'logger');
  addGroup(
    scriptKind === 'subscribe' ? catalog.fetchResponseMembers : catalog.requestResponseMembers,
    'response',
  );
  addGroup(catalog.subscriptionMetaMembers, 'subscription');
  addGroup(catalog.requestObjMembers, 'request');
  addGroup(catalog.parsedUaMembers, ['ua', 'request.ua']);
  addGroup(catalog.groupMembers, 'group');
  return { qualified, unqualified };
}

/**
 * Create CodeMirror 6 IDE extensions (autocomplete + hover tooltips) for SubScript JS editors.
 */
export function createSubScriptIdeExtensions({ scriptKind = 'subscribe', lang = 'zh-CN' } = {}) {
  const isZh = String(lang || '').toLowerCase().startsWith('zh');
  const catalog = buildApiCatalog(isZh);
  const globals = buildContextGlobals(scriptKind, isZh);
  const snippets = buildSnippets(scriptKind, isZh);
  const hoverIndex = buildHoverIndex(scriptKind, catalog, isZh);

  const completionSource = (context) => {
    const line = context.state.doc.lineAt(context.pos);
    const beforeCursor = line.text.slice(0, context.pos - line.from);

    // 1. Member access completion after dot: e.g. `lib.ya`, `mihomo.`, `n.nodeMeta.`, or chained calls
    const dotAccess = extractDotAccessBeforeCursor(beforeCursor);
    if (dotAccess) {
      const options = resolveMemberCompletions(
        dotAccess.chain,
        scriptKind,
        context.state.doc.toString(),
        catalog,
      );
      if (options && options.length > 0) {
        return {
          from: context.pos - dotAccess.partial.length,
          options,
          validFor: /^[A-Za-z_$][\w$]*$/,
        };
      }
      // Do not fall through and overwrite `unknownObj.` with top-level globals/snippets
      return null;
    }

    // 2. Top-level context variables & snippets
    const word = context.matchBefore(/[A-Za-z_$][\w$.]*/);
    if (!word && !context.explicit) return null;
    if (word && word.from === word.to && !context.explicit) return null;

    return {
      from: word ? word.from : context.pos,
      options: [...globals, ...snippets],
      validFor: /^[A-Za-z_$][\w$.]*$/,
    };
  };

  const hoverExt = hoverTooltip((view, pos) => {
    const line = view.state.doc.lineAt(pos);
    const offset = pos - line.from;
    const text = line.text;
    let start = offset;
    let end = offset;
    while (start > 0 && /[\w$.]/.test(text[start - 1])) start -= 1;
    while (end < text.length && /[\w$]/.test(text[end])) end += 1;
    if (start === end) return null;

    const fullToken = text.slice(start, end);
    const parts = fullToken.split('.');
    const lastSegment = parts[parts.length - 1];
    let doc = hoverIndex.qualified.get(fullToken);
    if (!doc && parts.length >= 2) {
      const qualifier = parts[parts.length - 2];
      const inferredKind = inferVarTypes(view.state.doc.toString()).get(qualifier);
      if (inferredKind) {
        doc = hoverIndex.qualified.get(`${inferredKind}.${lastSegment}`);
      }
      if (!doc) {
        doc = hoverIndex.qualified.get(`${qualifier}.${lastSegment}`);
      }
    }
    if (!doc) {
      doc = hoverIndex.unqualified.get(fullToken) || hoverIndex.unqualified.get(lastSegment);
    }
    if (!doc) return null;

    return {
      pos: line.from + start,
      end: line.from + end,
      above: true,
      create() {
        const dom = document.createElement('div');
        dom.className = 'subscript-ide-hover';
        const header = document.createElement('div');
        header.className = 'subscript-ide-hover-sig';
        header.textContent = doc.detail ? `${doc.label}: ${doc.detail}` : doc.label;
        const body = document.createElement('div');
        body.className = 'subscript-ide-hover-info';
        body.textContent = doc.info || '';
        dom.appendChild(header);
        if (doc.info) dom.appendChild(body);
        return { dom };
      },
    };
  });

  return [
    javascriptLanguage.data.of({ autocomplete: completionSource }),
    hoverExt,
  ];
}
