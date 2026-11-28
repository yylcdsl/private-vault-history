/**
 * options.js —— 设置页逻辑：修改密码 / 导出 / 导入 / 清空
 *
 * 注意：设置页与 popup 相互独立，没有内存中的解锁密钥，
 * 所以这里的所有操作都要用"用户本次输入的当前密码"重新派生密钥。
 */
'use strict';

const PV = globalThis.PV;
const $ = (id) => document.getElementById(id);

/** 用当前密码验证身份，并返回数据密钥（验证失败返回 null） */
async function authAndGetKey(pwd) {
  if (!pwd) return null;
  const settings = await PV.store.getSettings();
  if (!settings) return null;
  const hash = await PV.crypto.deriveAuthHash(pwd, settings.saltPwd, settings.iterations);
  if (!PV.crypto.timingSafeEqualHex(hash, settings.authHash)) return null;
  return PV.crypto.deriveDataKey(pwd, settings.saltKey, settings.iterations);
}

/** 读取当前 vault 明文（用给定密钥解密） */
async function readVault(key) {
  const blob = await PV.store.getVaultBlob();
  if (!blob) return { bookmarks: [], history: [] };
  return PV.crypto.decryptJson(key, blob);
}

/** 显示状态摘要（不泄露内容，只显示数据是否已加密存储） */
async function renderStatus() {
  const settings = await PV.store.getSettings();
  const blob = await PV.store.getVaultBlob();
  $('st-pwd').textContent = settings ? '已设置（PBKDF2 哈希）' : '未设置';
  $('st-data').textContent = blob ? `已加密（${(blob.data.length / 2 / 1024).toFixed(1)} KB 密文）` : '空';
}

/* ================= 修改密码 ================= */

$('btn-change').addEventListener('click', async () => {
  const msg = $('msg-change');
  msg.className = 'msg';
  const oldPwd = $('old-pwd').value;
  const n1 = $('new-pwd1').value;
  const n2 = $('new-pwd2').value;

  if (n1.length < 8) { msg.textContent = '新密码至少 8 位。'; msg.className = 'msg err'; return; }
  if (n1 !== n2) { msg.textContent = '两次新密码不一致。'; msg.className = 'msg err'; return; }

  try {
    // 1) 用旧密码验证身份并取旧密钥（才能解密现有数据）
    const oldKey = await authAndGetKey(oldPwd);
    if (!oldKey) { msg.textContent = '当前密码错误。'; msg.className = 'msg err'; return; }

    // 2) 解密现有 vault（若还没有数据则视为空）
    const vault = await readVault(oldKey);

    // 3) 生成新盐，派生新哈希与新密钥，用新密钥重加密数据
    const settings = await PV.store.getSettings();
    const saltPwd = PV.crypto.randomHex(16);
    const saltKey = PV.crypto.randomHex(16);
    const newAuthHash = await PV.crypto.deriveAuthHash(n1, saltPwd, settings.iterations);
    const newKey = await PV.crypto.deriveDataKey(n1, saltKey, settings.iterations);

    await PV.store.setVaultBlob(await PV.crypto.encryptJson(newKey, vault));
    await PV.store.setSettings({
      authHash: newAuthHash,
      saltPwd,
      saltKey,
      iterations: settings.iterations
    });

    msg.textContent = '密码已修改，现有数据已重新加密。';
    msg.className = 'msg ok';
    ['old-pwd', 'new-pwd1', 'new-pwd2'].forEach((id) => $(id).value = '');
    renderStatus();
  } catch (e) {
    msg.textContent = '修改失败：' + e.message;
    msg.className = 'msg err';
  }
});

/* ================= 导出 ================= */

$('btn-export').addEventListener('click', async () => {
  const msg = $('msg-export');
  msg.className = 'msg';
  try {
    const key = await authAndGetKey($('exp-pwd').value);
    if (!key) { msg.textContent = '密码错误。'; msg.className = 'msg err'; return; }
    const vault = await readVault(key);
    const data = { exportedAt: Date.now(), bookmarks: vault.bookmarks, history: vault.history };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'private-vault-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
    msg.textContent = `已导出 ${vault.bookmarks.length} 条收藏、${vault.history.length} 条历史（明文）。`;
    msg.className = 'msg ok';
  } catch (e) {
    msg.textContent = '导出失败：' + e.message;
    msg.className = 'msg err';
  }
});

/* ================= 导入 ================= */

$('btn-import').addEventListener('click', async () => {
  const msg = $('msg-import');
  msg.className = 'msg';
  const file = $('imp-file').files[0];
  if (!file) { msg.textContent = '请先选择备份文件。'; msg.className = 'msg err'; return; }
  try {
    const key = await authAndGetKey($('imp-pwd').value);
    if (!key) { msg.textContent = '密码错误。'; msg.className = 'msg err'; return; }

    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.bookmarks) || !Array.isArray(data.history)) {
      throw new Error('备份格式不正确（缺少 bookmarks/history 数组）');
    }
    if (!confirm('导入将覆盖现有全部私有数据，确定吗？')) return;

    await PV.store.setVaultBlob(await PV.crypto.encryptJson(key, {
      bookmarks: data.bookmarks,
      history: data.history.slice(0, 5000)
    }));
    msg.textContent = `导入成功：${data.bookmarks.length} 条收藏、${data.history.length} 条历史。`;
    msg.className = 'msg ok';
    renderStatus();
  } catch (e) {
    msg.textContent = '导入失败：' + e.message;
    msg.className = 'msg err';
  }
});

/* ================= 清空 ================= */

$('btn-wipe').addEventListener('click', async () => {
  const msg = $('msg-wipe');
  msg.className = 'msg';
  try {
    const key = await authAndGetKey($('wipe-pwd').value);
    if (!key) { msg.textContent = '密码错误。'; msg.className = 'msg err'; return; }
    if (!confirm('确定清空全部私有收藏与历史吗？此操作不可恢复。')) return;
    await PV.store.setVaultBlob(await PV.crypto.encryptJson(key, { bookmarks: [], history: [] }));
    msg.textContent = '已清空全部私有数据。';
    msg.className = 'msg ok';
    renderStatus();
  } catch (e) {
    msg.textContent = '清空失败：' + e.message;
    msg.className = 'msg err';
  }
});

/* ================= 关闭本页 ================= */
// 用 chrome.tabs.getCurrent + remove 关闭自身标签页（window.close() 对非脚本
// 打开的标签页会被浏览器拒绝，这里走 tabs API 更可靠）。
$('btn-close-page').addEventListener('click', () => {
  try {
    chrome.tabs.getCurrent((tab) => {
      if (tab && tab.id != null) {
        chrome.tabs.remove(tab.id);
      } else {
        window.close();
      }
    });
  } catch (e) {
    window.close();
  }
});

/* ================= 启动 ================= */
renderStatus();
