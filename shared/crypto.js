/**
 * crypto.js —— 密码哈希与数据加密原语（纯逻辑，无 DOM 依赖）
 *
 * 同时被 popup 页面 和 background Service Worker 加载，两者共享同一套函数。
 *
 * 设计说明：
 *  - 密码本身不落盘：只保存 PBKDF2(password) 的"认证哈希"，用于解锁时验证密码。
 *  - 私有数据（收藏/历史）用另一把由密码派生的 AES-GCM-256 密钥加密存储，
 *    即使 profile 目录被同机用户读到，没有密码也解不开。
 *  - 认证哈希与数据密钥使用不同的盐，避免两把钥匙同源可被相互推导。
 *  - 所有加解密都在内存中完成，结果再写回 storage.local（LevelDB）。
 */
(function () {
  'use strict';

  // 全局命名空间：popup 与 Service Worker 都有 globalThis，统一挂载。
  // 注意用 var 显式声明局部绑定：不能只写 globalThis.PV = {} 后裸引用 PV ——
  // Chrome SW 的 importScripts 环境下，全局对象属性不保证参与裸标识符解析，
  // 会导致 "PV is not defined"。var PV 声明后本文件内部引用绝对可靠，
  // globalThis.PV 属性同时保留，供其他脚本（popup.js / background.js）跨上下文访问。
  var PV = globalThis.PV = globalThis.PV || {};

  // PBKDF2 迭代次数：越高越难暴力破解。浏览器原生实现，15 万次约几百毫秒，可接受。
  const ITERATIONS = 150000;

  /* ================= 字节与 hex 互转 ================= */
  // 说明：不使用 btoa/atob，因为 Service Worker 里没有这两个 API；统一用 hex。

  /** ArrayBuffer -> hex 字符串 */
  function bufToHex(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
    return s;
  }

  /** hex 字符串 -> Uint8Array（可直接喂给 WebCrypto 的 salt 等参数） */
  function hexToBuf(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  /** 生成 n 字节随机数，返回 hex（用于盐和 AES-GCM IV） */
  function randomHex(n) {
    const arr = new Uint8Array(n);
    crypto.getRandomValues(arr);
    return bufToHex(arr.buffer);
  }

  /* ================= 密码派生 ================= */

  /**
   * 由密码派生 AES-GCM 数据密钥（用于加密/解密私有数据）。
   * 设置密码与解锁时使用相同的盐调用，派生结果一致。
   */
  async function deriveDataKey(password, saltHex, iterations) {
    const enc = new TextEncoder();
    // 第 1 步：把密码原文导入为 PBKDF2 基础密钥（不可导出、只用于派生）
    const baseKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    // 第 2 步：PBKDF2 派生 AES-256-GCM 密钥
    // extractable 必须为 true：解锁后要把密钥以 JWK 形式放入 storage.session，
    // 供 background 的 onVisited 采集历史时使用。session 是内存级存储（重启即清空、不落盘），
    // 因此可导出并不会把密钥写进磁盘。
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: hexToBuf(saltHex),   // 随机盐，防彩虹表
        iterations,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      true,                         // extractable: true（需导出 JWK 给 SW 用）
      ['encrypt', 'decrypt']
    );
  }

  /**
   * 由密码派生"认证哈希"（用于解锁时验证密码是否正确）。
   * 输出 32 字节原始派生结果，与数据密钥使用不同盐。
   */
  async function deriveAuthHash(password, saltHex, iterations) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: hexToBuf(saltHex),
        iterations,
        hash: 'SHA-256'
      },
      baseKey,
      256   // 输出 256 bit = 32 字节
    );
    return bufToHex(bits);
  }

  /**
   * 恒定时间比较：两个 hex 字符串逐字节异或，时长与内容无关。
   * 防止通过响应时间差逐位猜密码。
   */
  function timingSafeEqualHex(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    let diff = a.length ^ b.length; // 长度差计入 diff
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      // 短串越界时按第 0 位参与异或，仍走完整循环，保持时间恒定
      diff |= (a.charCodeAt(i % a.length) ^ b.charCodeAt(i % b.length));
    }
    return diff === 0;
  }

  /* ================= 数据加密 ================= */

  /**
   * 加密任意可 JSON 序列化对象，返回 { iv, data }（均为 hex 字符串）。
   * AES-GCM 自带完整性校验，密文被篡改时解密会抛错。
   */
  async function encryptJson(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12)); // GCM 推荐 12 字节 IV
    const enc = new TextEncoder();
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      enc.encode(JSON.stringify(obj))
    );
    return { iv: bufToHex(iv.buffer), data: bufToHex(cipher) };
  }

  /** 解密 encryptJson 的结果，返回原对象；密钥错误或数据被篡改时抛错 */
  async function decryptJson(key, blob) {
    const dec = new TextDecoder();
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: hexToBuf(blob.iv) },
      key,
      hexToBuf(blob.data)
    );
    return JSON.parse(dec.decode(plain));
  }

  /* ================= 导出到全局 ================= */

  PV.crypto = {
    ITERATIONS,
    bufToHex,
    hexToBuf,
    randomHex,
    deriveDataKey,
    deriveAuthHash,
    timingSafeEqualHex,
    encryptJson,
    decryptJson
  };
})();
