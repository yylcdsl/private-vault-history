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

/** 统计树中网址条数（不含文件夹） */
function countUrls(nodes) {
  let c = 0;
  for (const n of nodes) c += n.type === 'folder' ? countUrls(n.children || []) : 1;
  return c;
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

  if (!n1) { msg.textContent = '请输入新密码。'; msg.className = 'msg err'; return; }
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
    // 统一导出为 v2 树结构（旧的扁平数组备份读进来时也能正确迁移）
    const bookmarks = PV.tree.normalize(vault.bookmarks);
    const urls = countUrls(bookmarks.tree);

    const pwd = prompt('设置备份密码（用于以后导入时解密，可与登录密码不同）：');
    if (pwd === null) return;
    if (!pwd || pwd.length < 6) { msg.textContent = '备份密码至少 6 位。'; msg.className = 'msg err'; return; }

    const envelope = await PV.backup.create({ bookmarks: bookmarks, history: vault.history || [] }, pwd);
    const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'private-vault-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
    msg.textContent = `已导出 ${urls} 条收藏、${vault.history.length} 条历史（AES-256-GCM 加密，密码不写入文件）。`;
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

    // 加密备份先解信封；旧版明文备份仍兼容
    let bookmarksRaw, history, wasEncrypted = false;
    if (PV.backup.isEncrypted(data)) {
      wasEncrypted = true;
      const pwd = prompt('该备份已加密，请输入导出时设置的备份密码：');
      if (pwd === null) return;
      try {
        const plain = await PV.backup.open(data, pwd);
        bookmarksRaw = plain.bookmarks;
        history = plain.history;
      } catch (err) {
        throw new Error('解密失败：备份密码不对，或文件已损坏');
      }
    } else {
      // 兼容两种明文备份：v2 树（{v:2,tree:[...]}）与旧版扁平数组
      const bm = data.bookmarks;
      const isTree = bm && !Array.isArray(bm) && Array.isArray(bm.tree);
      if (!(Array.isArray(bm) || isTree) || !Array.isArray(data.history)) {
        throw new Error('备份格式不正确（既不是加密备份，也缺少 bookmarks/history）');
      }
      bookmarksRaw = isTree ? bm : { v: 2, tree: bm };
      history = data.history;
    }
    if (!confirm('导入将覆盖现有全部私有数据，确定吗？')) return;

    const bookmarks = PV.tree.normalize(bookmarksRaw);
    const removed = PV.tree.dedupe(bookmarks); // 同一网址只保留一条
    await PV.store.setVaultBlob(await PV.crypto.encryptJson(key, {
      bookmarks: bookmarks,
      history: (history || []).slice(0, 5000)
    }));
    msg.textContent = `导入成功：${countUrls(bookmarks.tree)} 条收藏、${(history || []).length} 条历史。`
      + (wasEncrypted ? '（已解密）' : '（未加密的旧格式）')
      + (removed ? `（已去掉 ${removed} 条重复收藏）` : '');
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

/* ================= 界面形态 ================= */
// 与 popup 设置页共用 pv_settings.uiMode；本页无需密码即可调整（未解锁时也能改）。

const UI_MODE_HINTS = {
  sidepanel: '点扩展图标打开左侧常驻面板，切页不关闭。',
  popup: '点扩展图标弹出独立小面板，点到别处即关闭。'
};

async function renderUiMode() {
  let mode = 'popup';
  try {
    const s = await PV.store.getSettings();
    if (s && s.uiMode === 'sidepanel') mode = 'sidepanel';
  } catch (e) { /* 忽略：读取失败按默认弹出面板显示 */ }
  document.querySelectorAll('input[name="ui-mode"]').forEach((rb) => { rb.checked = rb.value === mode; });
  const msg = $('msg-ui');
  if (msg && !msg.textContent.trim()) msg.textContent = UI_MODE_HINTS[mode];
}

document.querySelectorAll('input[name="ui-mode"]').forEach((rb) => {
  rb.addEventListener('change', async () => {
    if (!rb.checked) return;
    const msg = $('msg-ui');
    const m = rb.value === 'sidepanel' ? 'sidepanel' : 'popup';
    try {
      const s = await PV.store.getSettings();
      if (!s) {
        msg.textContent = '尚未设置密码，先完成首次初始化再切换。';
        msg.className = 'msg err';
        return;
      }
      s.uiMode = m;
      await PV.store.setSettings(s);
      msg.textContent = '已切换为' + (m === 'popup' ? '弹出面板' : '侧边栏') + '：' + UI_MODE_HINTS[m];
      msg.className = 'msg ok';
      try {
        await chrome.runtime.sendMessage({ type: 'pv-apply-ui-mode', mode: m });
      } catch (e) { /* 后台未唤醒时忽略，下次启动会重新应用 */ }
    } catch (e) {
      msg.textContent = '切换失败：' + e.message;
      msg.className = 'msg err';
    }
  });
});

/* ================= 启动 ================= */
renderStatus();
renderUiMode();
