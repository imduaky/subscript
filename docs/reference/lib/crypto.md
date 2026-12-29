# 加密与编码 (`lib.crypto`)

`lib.crypto` 通过宿主 Node.js `node:crypto` 安全桥接提供常用摘要哈希、HMAC、加密级随机数、UUID（v4 / v5）以及 Base64URL / Hex 编解码能力。

---

## 摘要哈希与 HMAC

### 支持的算法与输出编码

- **支持算法（`algorithm`）**：`'md5'`、`'sha1'`、`'sha256'`、`'sha384'`、`'sha512'`（不区分大小写，传入其他值会抛错）。
- **支持输出编码（`encoding`）**：`'hex'`（默认）、`'base64'`、`'base64url'`。

### 方法签名

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.crypto.hash` | `(algorithm: string, data: string, encoding?: Encoding) => string` | 使用指定算法计算 UTF-8 字符串的摘要 |
| `lib.crypto.md5` | `(data: string, encoding?: Encoding) => string` | `hash('md5', data, encoding)` 快捷方式 |
| `lib.crypto.sha1` | `(data: string, encoding?: Encoding) => string` | `hash('sha1', data, encoding)` 快捷方式 |
| `lib.crypto.sha256` | `(data: string, encoding?: Encoding) => string` | `hash('sha256', data, encoding)` 快捷方式 |
| `lib.crypto.sha512` | `(data: string, encoding?: Encoding) => string` | `hash('sha512', data, encoding)` 快捷方式 |
| `lib.crypto.hmac` | `(algorithm: string, key: string, data: string, encoding?: Encoding) => string` | 计算 HMAC 签名 |

```js
lib.crypto.sha256('subscript');
// => 64 位小写十六进制字符串

lib.crypto.md5('hello', 'base64url');
// => "XUFAKrxLKna5cZ2REBfFkg"

const sig = lib.crypto.hmac('sha256', secret.get('WEBHOOK_KEY', { fallback: 'dev' }), 'payload');
// => 64 位十六进制 HMAC-SHA256 签名
```

---

## 随机数与 UUID

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.crypto.randomBytes` | `(size?: number, encoding?: Encoding) => string` | 生成密码学安全随机字节；`size` 默认 `16`，自动限制在 `1`–`1024` 字节之间；`encoding` 默认 `'hex'` |
| `lib.crypto.uuid` | `() => string` | 生成随机 UUID v4（带 `.v4()`、`.generate()` 别名） |
| `lib.crypto.uuidv4` | `() => string` | 同 `lib.crypto.uuid()` |
| `lib.crypto.uuidv5` | `(name: string, namespace?: string) => string` | 按 RFC 4122 生成确定性 UUID v5（SHA-1 派生） |

### `uuidv5` 命名空间参数

`namespace` 默认值为 `'dns'`，支持以下预设别名或任意标准 UUID 字符串：

| 别名 | 对应标准 UUID |
| :--- | :--- |
| `'dns'`（默认） | `6ba7b810-9dad-11d1-80b4-00c04fd430c8` |
| `'url'` | `6ba7b811-9dad-11d1-80b4-00c04fd430c8` |
| `'oid'` | `6ba7b812-9dad-11d1-80b4-00c04fd430c8` |
| `'x500'` | `6ba7b814-9dad-11d1-80b4-00c04fd430c8` |
| 自定义 UUID | 如 `'123e4567-e89b-12d3-a456-426614174000'` |

```js
const token = lib.crypto.randomBytes(24, 'base64url');

// 为同一个节点名生成稳定的确定性 ID
const stableId = lib.crypto.uuidv5('hk-01.example.com', 'dns');
// => 每次调用均返回相同 UUID v5
```

---

## Base64URL 与 Hex 编解码

| 方法 | 签名 | 说明 |
| :--- | :--- | :--- |
| `lib.crypto.base64UrlEncode` | `(str: string) => string` | 将 UTF-8 字符串编码为无填充 Base64URL |
| `lib.crypto.base64UrlDecode` | `(str: string) => string` | 将 Base64URL 解码为 UTF-8 字符串 |
| `lib.crypto.hexEncode` | `(str: string) => string` | 将 UTF-8 字符串编码为小写十六进制字符串 |
| `lib.crypto.hexDecode` | `(str: string) => string` | 将十六进制字符串解码为 UTF-8 字符串 |

```js
const b64u = lib.crypto.base64UrlEncode('{"sub":"demo"}');
// => "eyJzdWIiOiJkZW1vIn0"
lib.crypto.base64UrlDecode(b64u);
// => '{"sub":"demo"}'

const hex = lib.crypto.hexEncode('abc');
// => "616263"
lib.crypto.hexDecode(hex);
// => "abc"
```
