/**
 * store.js —— storage.local / storage.session 的读写封装
 *
 * 存储布局（KV 键名）：
 *  - pv_settings : { authHash, saltPwd, saltKey, iterations }  密码相关（明文保存，均为不可逆哈希/盐）
 *  - pv_meta     : { t0, lastClearTime, failCount, failUntil } 私有会话状态（明文，不含敏感内容）
 *  - pv_vault    : { iv, data }                                加密后的 { bookmarks, history }
 *  - pv_session  : { unlocked, dataKeyJwk }                    存在 storage.session，浏览器重启自动清空
 *
 * 说明：vault 明文只存在于内存；落到磁盘的只有密文与不可逆哈希。
 */
(function () {
  'use strict';

  // 全局命名空间：popup 与 Service Worker 都有 globalThis，统一挂载。
  // 与 crypto.js 一致，用 var 显式声明局部绑定，避免 Chrome SW importScripts
  // 环境下裸 PV 标识符解析失败（"PV is not defined"）。
  var PV = globalThis.PV = globalThis.PV || {};

  const KEYS = {
    settings: 'pv_settings',
    meta: 'pv_meta',
    vault: 'pv_vault',
    session: 'pv_session'
  };

  // 首次安装时没有密码，settings 为 null 即"未初始化"，需要走设密流程
  const DEFAULT_META = {
    t0: null,           // 最近一次私有会话的启用时间点（毫秒时间戳）；null = 无未清除会话
    lastClearTime: null, // 最近一次"清除并退出"的时间
    failCount: 0,       // 连续输错密码次数（用于限流防爆破）
    failUntil: 0        // 限流解锁时间戳，在此之前拒绝验证
  };

  /* ================= 通用读写 ================= */

  async function read(key, fallback) {
    const got = await chrome.storage.local.get(key);
    return got[key] === undefined ? fallback : got[key];
  }

  async function write(key, value) {
    await chrome.storage.local.set({ [key]: value });
  }

  /* ================= 密码设置（明文，不含任何可逆信息） ================= */

  async function getSettings() { return read(KEYS.settings, null); }
  async function setSettings(s) { await write(KEYS.settings, s); }

  /* ================= 会话元信息 ================= */

  async function getMeta() {
    const m = await read(KEYS.meta, null);
    // 兼容首次使用：补齐默认字段
    return Object.assign({}, DEFAULT_META, m || {});
  }
  async function setMeta(m) { await write(KEYS.meta, m); }

  /* ================= 加密的 vault（收藏 + 历史） ================= */

  async function getVaultBlob() { return read(KEYS.vault, null); }
  async function setVaultBlob(blob) { await write(KEYS.vault, blob); }

  /* ================= 会话状态（storage.session） ================= */
  // storage.session 的数据在浏览器重启（含崩溃）后自动清空 ——
  // 这正好实现需求 4："浏览器关闭/打开后扩展默认不启用，需要手动输密码启用"。

  async function isUnlocked() {
    const s = await chrome.storage.session.get(KEYS.session);
    return !!(s[KEYS.session] && s[KEYS.session].unlocked);
  }

  /**
   * 解锁成功后调用：写入会话标记 + 数据密钥（JWK 形式）。
   * 密钥放进 session 是为了让 background 的 onVisited 采集历史时也能拿到它；
   * 它只存在于内存级 session，重启即消失，不会落盘。
   */
  async function setSessionUnlocked(dataKey) {
    let jwk = null;
    if (dataKey) {
      // CryptoKey 对象不能直接存 storage，导出为 JWK
      jwk = await crypto.subtle.exportKey('jwk', dataKey);
    }
    await chrome.storage.session.set({
      [KEYS.session]: { unlocked: !!dataKey, dataKeyJwk: jwk }
    });
  }

  /** SW 采集历史/右键收藏时取回数据密钥；未解锁（session 为空）返回 null */
  async function getSessionKey() {
    const s = await chrome.storage.session.get(KEYS.session);
    const rec = s[KEYS.session];
    if (!rec || !rec.dataKeyJwk) return null;
    return crypto.subtle.importKey(
      'jwk',
      rec.dataKeyJwk,
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt']
    );
  }

  /* ================= 导出到全局 ================= */

  PV.store = {
    KEYS,
    read,
    write,
    getSettings,
    setSettings,
    getMeta,
    setMeta,
    getVaultBlob,
    setVaultBlob,
    isUnlocked,
    setSessionUnlocked,
    getSessionKey
  };
})();
