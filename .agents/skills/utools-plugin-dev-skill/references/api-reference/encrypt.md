# 本地加密

uTools 提供本地数据加密与解密 API。加密数据与当前设备绑定，通常只能在原设备的 uTools 环境中解密，不能直接迁移到其他设备使用。

::: warning 重要提示

该功能适用于加密存储重要且可重新获取的敏感信息，例如 API Key、访问令牌等，也可以用于保护业务数据加密所使用的密钥。插件应用可以使用自行管理的密钥加密业务数据，再通过该 API 加密存储密钥。

不建议直接使用该 API 加密业务数据本身。加密和解密依赖本地初始化的密钥，一旦密钥丢失或损坏，即使加密数据本身完整，也将无法解密，且无法恢复。

:::

## `utools.localEncrypt(data)`

对数据进行本地加密。

### 类型定义

```ts
function localEncrypt(data: Buffer | Uint8Array | string): Uint8Array;
```

### 参数

- `data`：需要加密的数据，支持 `string`、`Buffer` 和 `Uint8Array` 类型。

### 返回值

返回加密后的二进制数据（`Uint8Array`）。

### 示例

```js
// 加密字符串
const encrypted = utools.localEncrypt('Hello World!');

// 加密 Buffer
const encrypted = utools.localEncrypt(Buffer.from('Hello', 'utf-8'));

// 保存加密数据
fs.writeFileSync('data.enc', encrypted);
```

## `utools.localDecrypt(data)`

对本地加密数据进行解密。

### 类型定义

```ts
function localDecrypt(data: Buffer | Uint8Array): Uint8Array;
```

### 参数

- `data`：需要解密的数据，支持 `Buffer` 和 `Uint8Array` 类型。数据应为 `utools.localEncrypt()` 返回的加密结果。

### 返回值

返回解密后的原始二进制数据（`Uint8Array`）。

### 示例

```js
// 读取加密文件
const encrypted = fs.readFileSync('data.enc');

// 解密数据
const decrypted = utools.localDecrypt(encrypted);

// 转换为字符串
const text = new TextDecoder('utf-8').decode(decrypted);

console.log(text);
```