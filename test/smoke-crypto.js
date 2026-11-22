/**
 * smoke-crypto.js —— 冒烟测试：验证 crypto.js 的完整密钥流转
 *
 * 模拟真实链路：
 *  设置密码 → 派生认证哈希 + 数据密钥 → 加密 vault
 *  → exportKey 导出 JWK（相当于存进 storage.session）
 *  → importKey 导入 JWK（相当于 background SW 读取 session）
 *  → 用导入的密钥解密 vault 并追加记录
 *
 * 运行：node test/smoke-crypto.js
 * 若全部输出 SMOKE OK 且退出码 0，说明加密/密钥流转逻辑正确，
 * 问题只可能出在浏览器运行时（事件触发 / storage.session 读写）。
 */
'use strict';

// node <19 没有全局 WebCrypto，从 node:crypto 取 webcrypto 挂上
if (!globalThis.crypto || !globalThis.crypto.subtle) {
  globalThis.crypto = require('node:crypto').webcrypto;
}

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// 用 vm 在全局作用域执行 crypto.js（IIFE 会把 API 挂到 globalThis.PV）
const code = fs.readFileSync(path.join(__dirname, '..', 'shared', 'crypto.js'), 'utf8');
vm.runInThisContext(code);

(async () => {
  const C = globalThis.PV.crypto;
  const pwd = 'test123456';

  // 1) 模拟设置密码：两个盐 + 认证哈希 + 数据密钥
  const saltPwd = C.randomHex(16);
  const saltKey = C.randomHex(16);
  const authHash = await C.deriveAuthHash(pwd, saltPwd, C.ITERATIONS);
  const key = await C.deriveDataKey(pwd, saltKey, C.ITERATIONS);

  // 2) 加密一条历史记录
  const vault = {
    bookmarks: [],
    history: [{ url: 'https://example.com/', title: '示例', visitTime: Date.now() }]
  };
  const blob = await C.encryptJson(key, vault);
  console.log('加密 blob 大小(hex字符):', blob.data.length);

  // 3) 模拟 popup 把密钥导出 JWK 存 storage.session
  const jwk = await crypto.subtle.exportKey('jwk', key);
  console.log('JWK 导出成功，alg =', jwk.alg, ', key_ops =', JSON.stringify(jwk.key_ops));

  // 4) 模拟 background SW 从 session 读取并 importKey
  const swKey = await crypto.subtle.importKey(
    'jwk', jwk, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']
  );

  // 5) 用导入的密钥解密并追加一条记录
  const dec = await C.decryptJson(swKey, blob);
  dec.history.push({ url: 'https://example.org/', title: '', visitTime: Date.now() });
  const blob2 = await C.encryptJson(swKey, dec);
  const dec2 = await C.decryptJson(swKey, blob2);

  // 6) 认证哈希一致性校验
  const hash2 = await C.deriveAuthHash(pwd, saltPwd, C.ITERATIONS);
  const hashOk = C.timingSafeEqualHex(authHash, hash2);
  console.log('authHash 恒定时间比较一致:', hashOk);
  console.log('SW 侧解密-追加-再解密成功，历史条数:', dec2.history.length);

  if (dec2.history.length === 2 && hashOk) {
    console.log('SMOKE OK');
    process.exit(0);
  } else {
    console.log('SMOKE FAIL');
    process.exit(1);
  }
})().catch((e) => {
  console.error('SMOKE ERROR:', e);
  process.exit(1);
});
