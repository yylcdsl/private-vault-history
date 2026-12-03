/**
 * backup.js —— 加密备份文件格式（导出/导入共用）
 *
 * 备份文件是"信封 + 密文"的 JSON：
 *   {
 *     fmt: "pv-backup", v: 3, createdAt: 时间戳,
 *     kdf:    { algo: "PBKDF2-SHA256", iterations, salt },
 *     cipher: { algo: "AES-GCM-256", iv, data }
 *   }
 * 明文只有一段：{ bookmarks, history }。密码只用来派生密钥，绝不写进文件。
 * 独立于 vault 解锁密码——备份可以另设一个密码给别人或自己留存。
 */
(function () {
  'use strict';

  var PV = globalThis.PV = globalThis.PV || {};

  const FMT = 'pv-backup';
  const V = 3;
  const MIN_ITER = 10000;
  const MAX_ITER = 1000000;

  /** 判断解析出来的 JSON 是否为加密备份 */
  function isEncrypted(obj) {
    return !!(obj && obj.fmt === FMT && obj.v === V && obj.kdf && obj.cipher
      && typeof obj.kdf.salt === 'string' && typeof obj.cipher.iv === 'string'
      && typeof obj.cipher.data === 'string');
  }

  /** 用备份密码把 vault 打成加密信封对象（可直接 JSON.stringify 落盘/下载） */
  async function create(vault, password) {
    const iterations = PV.crypto.ITERATIONS;
    const salt = PV.crypto.randomHex(16);          // 每次导出都用新盐
    const key = await PV.crypto.deriveDataKey(password, salt, iterations);
    const enc = await PV.crypto.encryptJson(key, {
      bookmarks: vault.bookmarks,
      history: vault.history || []
    });
    return {
      fmt: FMT,
      v: V,
      createdAt: Date.now(),
      kdf: { algo: 'PBKDF2-SHA256', iterations: iterations, salt: salt },
      cipher: { algo: 'AES-GCM-256', iv: enc.iv, data: enc.data }
    };
  }

  /**
   * 用备份密码解开信封，返回 { bookmarks, history }。
   * 密码错或密文被篡改时 WebCrypto 会抛错（GCM 自带完整性校验）。
   */
  async function open(obj, password) {
    if (!isEncrypted(obj)) throw new Error('这不是加密备份文件');
    const it = Number(obj.kdf.iterations);
    // 迭代次数来自文件，做上下限检查，避免被塞入极端值拖死解密
    if (!(it >= MIN_ITER && it <= MAX_ITER)) {
      throw new Error('备份文件的密钥参数异常，文件可能已损坏');
    }
    const key = await PV.crypto.deriveDataKey(password, obj.kdf.salt, it);
    const plain = await PV.crypto.decryptJson(key, obj.cipher);
    if (!plain || typeof plain !== 'object') throw new Error('备份内容为空');
    return { bookmarks: plain.bookmarks, history: plain.history || [] };
  }

  PV.backup = { FMT, V, isEncrypted, create, open };
})();
