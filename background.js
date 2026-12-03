/**
 * background.js —— MV3 Service Worker（后台常驻逻辑）
 *
 * 职责：
 *  1. 启动兜底清除：浏览器每次启动时，若上次私有会话未"清除并退出"，
 *     自动 deleteRange(T0, 启动时刻) 清除 T0 之后的原生历史。
 *  2. 私有历史采集：私有模式启用期间监听 chrome.history.onVisited，
 *     把每次访问写入扩展的加密 vault（原生历史照常记录，退出时统一清除）。
 *  3. 右键菜单"加入私有收藏"：在页面/链接上右键即可收藏到私有 vault。
 *
 * 依赖 shared/crypto.js + shared/store.js（importScripts 是 MV3 SW 的标准加载方式）。
 */

// ===== 加载 shared 模块 =====
try {
  importScripts('shared/crypto.js', 'shared/store.js', 'shared/tree.js');
} catch (e) {
  console.warn('[private-vault] shared 脚本加载失败：', e);
}
const PV = globalThis.PV;
if (!PV || !PV.store || !PV.crypto) {
  console.warn('[private-vault] PV 不可用：shared 脚本加载后未提供 store/crypto');
}

// ===== 安全注册监听器 =====
// 任一监听器注册失败都输出告警且不阻断其他监听器注册。
// 注意顺序：onInstalled 最先注册。
function safeAddListener(root, name, stage, fn) {
  try {
    if (!root || !root[name] || typeof root[name].addListener !== 'function') {
      console.warn('[private-vault] API 不可用: chrome.' + name);
      return;
    }
    root[name].addListener(fn);
  } catch (e) {
    console.warn('[private-vault] 监听器注册失败 ' + stage + '：', e);
  }
}

/* ================= 0-A. 界面形态：弹出面板（默认）/ 侧边栏（可选） ================= */

// 两种界面形态，选择保存在 pv_settings.uiMode：
//  - popup（默认）：点图标弹出独立小面板，与老式扩展习惯一致
//  - sidepanel：点图标打开窗口级侧边栏，切页不关闭，便于连续收藏
// 切换通过 chrome.action.setPopup + chrome.sidePanel.setPanelBehavior 即时生效：
// 只有当 action 没有默认 popup 时，点击才会触发 onClicked，所以两种形态互斥设置。
// manifest 里 action.default_popup 指向 popup.html，保证"装完即默认弹窗"（SW 未唤醒也能用）。
const UI_MODE_SIDEPANEL = 'sidepanel';
const UI_MODE_POPUP = 'popup';
const UI_MODE_DEFAULT = UI_MODE_POPUP;

/** 读取已保存的形态，缺省按弹出面板 */
async function readUiMode() {
  try {
    const s = PV && PV.store ? await PV.store.getSettings() : null;
    return s && s.uiMode === UI_MODE_SIDEPANEL ? UI_MODE_SIDEPANEL : UI_MODE_DEFAULT;
  } catch (e) {
    return UI_MODE_DEFAULT;
  }
}

/** 把形态落到浏览器行为上（幂等，可重复调用） */
async function applyUiMode(mode) {
  const m = mode === UI_MODE_POPUP ? UI_MODE_POPUP : UI_MODE_SIDEPANEL;
  try {
    if (chrome.action && chrome.action.setPopup) {
      await chrome.action.setPopup({ popup: m === UI_MODE_POPUP ? 'popup.html' : '' });
    }
  } catch (e) {
    console.warn('[private-vault] action.setPopup 失败：', e);
  }
  try {
    if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: m === UI_MODE_SIDEPANEL });
    }
  } catch (e) {
    console.warn('[private-vault] sidePanel.setPanelBehavior 失败：', e);
  }
  try {
    if (chrome.action && chrome.action.setTitle) {
      await chrome.action.setTitle({
        title: m === UI_MODE_POPUP ? '私有收藏与历史（点击弹出面板）' : '私有收藏与历史（点击打开侧边栏）'
      });
    }
  } catch (e) { /* 忽略：仅影响提示文案 */ }
}

/** 打开独立小窗口：popup 形态，或侧边栏 API 不可用时的兜底 */
async function openFloatingPanel() {
  try {
    await chrome.windows.create({
      url: chrome.runtime.getURL('popup.html'),
      type: 'popup',
      width: 420,
      height: 720
    });
  } catch (e) {
    console.warn('[private-vault] windows.create 失败：', e);
  }
}

// Service Worker 每次唤醒都按已保存的形态恢复一次，成本极低。
readUiMode().then(applyUiMode);

safeAddListener(chrome.action, 'onClicked', 'action.onClicked', async () => {
  const mode = await readUiMode();
  // popup 形态下点击通常由浏览器直接弹窗，这里不会触发；保底再判一次。
  if (mode === UI_MODE_POPUP) {
    await openFloatingPanel();
    return;
  }
  if (chrome.sidePanel && chrome.sidePanel.open) {
    try {
      const win = await chrome.windows.getLastFocused();
      await chrome.sidePanel.open({ windowId: win.id });
      return;
    } catch (e) {
      console.warn('[private-vault] sidePanel.open 失败：', e);
    }
  }
  await openFloatingPanel();
});

/** 图标角标短暂反馈：✓ 成功 / ✕ 失败 / 锁 未解锁 */
async function flashBadge(text) {
  try {
    await chrome.action.setBadgeText({ text: text });
    await chrome.action.setBadgeBackgroundColor({
      color: text === '✓' ? '#2e7d32' : (text === '锁' ? '#f9a825' : '#c62828')
    });
    setTimeout(() => {
      try { chrome.action.setBadgeText({ text: '' }).catch(() => {}); } catch (e) { /* 忽略 */ }
    }, 1500);
  } catch (e) { /* 忽略 */ }
}

/** 快捷键一键收藏：当前活动页 -> 根目录（连续收藏最快，无需打开任何界面） */
async function quickSaveActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab || !tab.url || /^chrome(?:-extension)?:\/\//.test(tab.url)) {
      return flashBadge('✕');
    }
    const key = await PV.store.getSessionKey();
    if (!key) return flashBadge('锁'); // 未启用私有模式，无法入库

    let vault = { bookmarks: { v: 2, tree: [] }, history: [] };
    const blob = await PV.store.getVaultBlob();
    if (blob) vault = await PV.crypto.decryptJson(key, blob);
    vault.bookmarks = PV.tree.normalize(vault.bookmarks);
    PV.tree.dedupe(vault.bookmarks); // 顺手清理历史重复

    // 收藏唯一：同 URL 已存在则不重复入库，角标显示 "=" 提示"已在收藏中"
    const res = PV.tree.addUrlUnique(vault.bookmarks, null, PV.tree.createUrl(tab.title || tab.url, tab.url));
    if (!res.added) return flashBadge('=');

    await PV.store.setVaultBlob(await PV.crypto.encryptJson(key, vault));
    await rebuildMenu(); // 结构没变，保险起见同步一次
    return flashBadge('✓');
  } catch (e) {
    console.warn('[private-vault] 快捷键收藏失败：', e);
    return flashBadge('✕');
  }
}

safeAddListener(chrome.commands, 'onCommand', 'commands.onCommand', (cmd) => {
  if (cmd === 'quick-save') return quickSaveActiveTab();
  return false;
});

/* ================= 0. 右键菜单：加入私有收藏（最先注册） ================= */

const MENU_PARENT = 'pv-add-bookmark';
const MENU_ROOT = 'pv-add-root';
const MENU_FOLDER_PREFIX = 'pv-add-folder:';

/**
 * 重建右键菜单。
 *  - 无文件夹：单项 "加入私有收藏"（收藏到根目录）
 *  - 有文件夹：父项 "加入私有收藏" -> 子项 "（根目录）" + 每个文件夹（层级缩进）
 * 菜单结构依赖 vault（需解锁态密钥），锁定或解密失败时退化为仅根目录项。
 */
async function rebuildMenu() {
  try { await chrome.contextMenus.removeAll(); } catch (e) { /* 首次无菜单，忽略 */ }

  let folders = [];
  try {
    const key = await PV.store.getSessionKey();
    if (key) {
      const blob = await PV.store.getVaultBlob();
      if (blob) {
        const vault = await PV.crypto.decryptJson(key, blob);
        folders = PV.tree.collectFolders(PV.tree.normalize(vault.bookmarks).tree, 0, []);
      }
    }
  } catch (e) { /* 读不到 vault 时按无文件夹处理 */ }

  try {
    if (!folders.length) {
      chrome.contextMenus.create({ id: MENU_ROOT, title: '加入私有收藏', contexts: ['page', 'link'] });
    } else {
      chrome.contextMenus.create({ id: MENU_PARENT, title: '加入私有收藏', contexts: ['page', 'link'] });
      chrome.contextMenus.create({ id: MENU_ROOT, parentId: MENU_PARENT, title: '（根目录）', contexts: ['page', 'link'] });
      folders.forEach((f) => {
        chrome.contextMenus.create({
          id: MENU_FOLDER_PREFIX + f.id,
          parentId: MENU_PARENT,
          title: '　'.repeat(f.depth) + '📁 ' + f.name, // 全角空格模拟层级缩进
          contexts: ['page', 'link']
        });
      });
    }
  } catch (e) {
    console.warn('[private-vault] 右键菜单创建失败：', e);
  }
}

safeAddListener(chrome.runtime, 'onInstalled', 'onInstalled', async () => {
  // 重要：扩展每次"重新加载"都会触发 onInstalled，如果菜单已存在，
  // 重复 create 相同 id 会抛错导致 SW 后续事件注册失败。
  // rebuildMenu 内部先 removeAll 再重建，保证幂等。
  await rebuildMenu();
  // 装完/重载后按用户保存的界面形态恢复一次
  await applyUiMode(await readUiMode());
});

// popup 数据变化（收藏/建删改名/移动/导入/解锁/锁定）后请求重建菜单
safeAddListener(chrome.runtime, 'onMessage', 'onMessage', (msg, sender, sendResponse) => {
  if (msg && msg.type === 'pv-sync-menu') {
    rebuildMenu()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true; // 异步响应
  }
  // 用户在设置里切换「界面形态」后，由后台立即把行为改到浏览器上
  if (msg && msg.type === 'pv-apply-ui-mode') {
    applyUiMode(msg.mode)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});

safeAddListener(chrome.contextMenus, 'onClicked', 'onClicked', async (info, tab) => {
  // 解析目标文件夹：根目录 / 某个文件夹（父项不可点击，直接忽略）
  let targetFolderId = null;
  if (info.menuItemId === MENU_ROOT) {
    targetFolderId = null;
  } else if (typeof info.menuItemId === 'string' && info.menuItemId.indexOf(MENU_FOLDER_PREFIX) === 0) {
    targetFolderId = info.menuItemId.slice(MENU_FOLDER_PREFIX.length);
  } else {
    return;
  }

  // 链接场景用 info.linkUrl，页面场景用 info.pageUrl；title 优先取选中文字/页面标题
  const url = info.linkUrl || info.pageUrl;
  const title = (info.linkUrl ? info.selectionText : (tab && tab.title)) || url;

  const key = await PV.store.getSessionKey();
  if (!key) {
    // 私有模式未启用：无法入库。控制台告警提示（不影响页面）。
    console.warn('[private-vault] 私有模式未启用，无法收藏：', url);
    return;
  }

  try {
    let vault = { bookmarks: { v: 2, tree: [] }, history: [] };
    const blob = await PV.store.getVaultBlob();
    if (blob) {
      try {
        vault = await PV.crypto.decryptJson(key, blob);
      } catch (e) {
        console.warn('[private-vault] 解密失败，右键收藏放弃：', e);
        return;
      }
    }

    // 收藏统一走树形结构；旧版扁平数组自动迁移。targetFolderId 为空时进根目录
    vault.bookmarks = PV.tree.normalize(vault.bookmarks);
    PV.tree.dedupe(vault.bookmarks);
    const res = PV.tree.addUrlUnique(vault.bookmarks, targetFolderId, PV.tree.createUrl(title, url));
    if (!res.added) {
      // 已在收藏中：不重复入库，角标 "=" 提示
      return flashBadge('=');
    }

    await PV.store.setVaultBlob(await PV.crypto.encryptJson(key, vault));
  } catch (e) {
    console.warn('[private-vault] 右键收藏失败：', e);
  }
});

/* ================= 1. 启动兜底清除 ================= */

safeAddListener(chrome.runtime, 'onStartup', 'onStartup', async () => {
  // 双保险：storage.session 虽在重启时自动清空，这里再显式清一次会话状态，
  // 确保"默认不启用"的语义在任何场景下都不被绕过。
  await PV.store.setSessionUnlocked(null);

  const meta = await PV.store.getMeta();
  // 读取上次私有会话的启用时间点 T0（只有未清除时才会残留）
  if (!meta.t0) return; // 没有未清除的私有会话，什么都不用做

  try {
    // 清除 [T0, 当前时刻] 的原生历史。
    // endTime 取当前时刻是安全的：浏览器未运行期间不会产生新历史，
    // 因此不会误删本次启动后新产生的记录（对账在启动瞬间执行完）。
    await chrome.history.deleteRange({ startTime: meta.t0, endTime: Date.now() });
    meta.t0 = null;            // 清除完成，消费掉 T0
    meta.lastClearTime = Date.now();
    await PV.store.setMeta(meta);
  } catch (e) {
    // 失败不消费 T0：下次启动会重试，避免"清了但没记录"导致状态丢失
    console.warn('[private-vault] 启动兜底清除失败，将在下次启动重试：', e);
  }
});

/* ================= 2. 私有历史采集 ================= */

safeAddListener(chrome.history, 'onVisited', 'onVisited', async (item) => {
  // 未解锁（私有模式未启用）时直接忽略：历史正常留在浏览器原生记录里
  let key;
  try {
    key = await PV.store.getSessionKey();
  } catch (e) {
    console.warn('[private-vault] 采集：读取会话密钥失败：', e);
    return;
  }
  if (!key) return;

  try {
    // 读加密 vault -> 解密 -> 追加一条 -> 加密写回
    let vault = { bookmarks: { v: 2, tree: [] }, history: [] };
    const blob = await PV.store.getVaultBlob();
    if (blob) {
      try {
        vault = await PV.crypto.decryptJson(key, blob);
      } catch (e) {
        // 解密失败（理论上只有密钥丢失才会发生），放弃本次采集，避免损坏数据
        console.warn('[private-vault] 采集：解密失败，放弃本次：', e);
        return;
      }
    }

    const rec = {
      url: item.url,                       // onVisited 的 url 可能带 hash 等原样形式，保留
      title: item.title || '',             // 事件回调里 title 可能为空，展示时可再补
      visitTime: item.visitTime || Date.now()
    };

    // 简单去重：同一 URL 在 3 秒内的连续 visit 只保留一条，避免刷屏
    const last = vault.history[vault.history.length - 1];
    if (last && last.url === rec.url && Date.now() - rec.visitTime < 3000) return;

    vault.history.push(rec);

    // 容量上限 5000 条，超了裁最旧的：
    // storage.local 已申请 unlimitedStorage，但 vault 是整体加解密写回的，
    // 控制条数可避免每次采集都重写超大 blob 拖慢性能。
    if (vault.history.length > 5000) vault.history.splice(0, vault.history.length - 5000);

    await PV.store.setVaultBlob(await PV.crypto.encryptJson(key, vault));
  } catch (e) {
    console.warn('[private-vault] 历史采集失败：', e);
  }
});
