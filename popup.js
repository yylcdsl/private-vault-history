/**
 * popup.js —— 弹窗逻辑：设密 / 解锁 / 收藏 / 历史 / 设置
 *
 * 状态机：
 *  未初始化(无 pv_settings)  -> 视图一 设置密码
 *  已初始化且未解锁          -> 视图二 锁屏
 *  已初始化且已解锁(session) -> 视图三 主界面
 *
 * 解锁后内存中持有：currentKey（AES-GCM 数据密钥）、vault（明文对象）。
 * 所有变更：改内存 -> encryptJson -> 写回 storage.local。
 */
'use strict';

const PV = globalThis.PV;

/* ---------- 全局状态（仅存内存，不落盘） ---------- */
let currentKey = null;   // AES-GCM 数据密钥（解锁后持有）
let vault = { bookmarks: { v: 2, tree: [] }, history: [] }; // 明文私有数据
let meta = null;         // 会话元信息缓存

/**
 * 界面偏好（明文，存在 pv_settings 里，不涉及隐私内容）：
 *  - rootName：列表顶部"根行"的显示名，用户可改，默认「全部收藏」
 *  - rootOpen：根行是否展开
 * 根行只是 UI 层的合成行，不写进 vault —— 收藏数据仍是 v2 树的根数组，
 * 因此老数据、导出备份、导入流程都不受影响。
 */
const ROOT_NAME_DEFAULT = '全部收藏';
let uiPrefs = { rootName: ROOT_NAME_DEFAULT, rootOpen: true };
let settingsCache = null; // pv_settings 缓存（改 rootName 时整体写回，避免覆盖丢失）

/* ---------- DOM 快捷引用 ---------- */
const $ = (id) => document.getElementById(id);

/* ================= 启动初始化 ================= */

async function init() {
  const settings = await PV.store.getSettings();
  meta = await PV.store.getMeta();
  settingsCache = settings;
  applyUiPrefs(settings);
  // 弹出面板固定 400px 宽（见 popup.html），侧边栏形态则交给栏宽自适应
  if (settings && settings.uiMode === 'sidepanel') {
    document.documentElement.classList.add('pv-sidepanel');
  }

  if (!settings) {
    // 首次安装：还没设过密码
    applyActionIcon(false);
    showView('view-setup');
    return;
  }
  if (await PV.store.isUnlocked()) {
    // 浏览器未重启，会话仍在：直接载入数据进主界面
    const key = await PV.store.getSessionKey();
    if (key) {
      currentKey = key;
      await loadVault();
      applyActionIcon(true);
      showView('view-main');
      return;
    }
    // session 里有标记但取不到密钥（异常），回退锁屏
    await PV.store.setSessionUnlocked(null);
  }
  applyActionIcon(false);
  showView('view-lock');
}

/** 视图切换辅助 */
function showView(name) {
  ['view-setup', 'view-lock', 'view-main'].forEach((v) => $(v)?.classList.add('hidden'));
  $(name)?.classList.remove('hidden');
}

/* ---- 界面偏好（根行名称 / 展开状态）---- */

/** 从 pv_settings 读出根行偏好；老版本没有这两个字段时回退默认值 */
function applyUiPrefs(s) {
  uiPrefs = {
    rootName: (s && typeof s.rootName === 'string' && s.rootName.trim()) || ROOT_NAME_DEFAULT,
    rootOpen: !(s && s.rootOpen === false)
  };
}

/** 写回根行偏好：整份 settings 合并写，避免覆盖密码字段 */
async function saveUiPrefs(patch) {
  Object.assign(uiPrefs, patch);
  const base = (await PV.store.getSettings()) || settingsCache || {};
  settingsCache = Object.assign({}, base, patch);
  await PV.store.setSettings(settingsCache);
}

/** 从 storage 解密载入 vault；失败时给出空对象（数据被篡改/密钥丢失时兜底） */
async function loadVault() {
  const blob = await PV.store.getVaultBlob();
  if (blob) {
    try {
      vault = await PV.crypto.decryptJson(currentKey, blob);
      // 收藏统一规范化为树形结构（兼容旧版扁平数组）
      vault.bookmarks = PV.tree.normalize(vault.bookmarks);
      // 历史版本可能存进了重复收藏：载入时清理一次，保证"一个 URL 只有一条"
      const removed = PV.tree.dedupe(vault.bookmarks);
      if (removed > 0) {
        await saveVault();
        showToast(`已清理 ${removed} 条重复收藏（同一网址只保留最早的一条）`);
      }
    } catch (e) {
      vault = { bookmarks: { v: 2, tree: [] }, history: [] };
      $('main-badge').textContent = '解密失败';
    }
  }
  renderAll();
}

/** 轻提示：底部浮层，自动消失（不阻塞操作） */
let toastTimer = null;
function showToast(text, ms) {
  const el = $('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms || 2800);
}

/** 找到某收藏所在文件夹的展示名（根级返回"根目录"） */
function folderLabel(parentId) {
  if (!parentId) return '根目录';
  const f = PV.tree.find(vault.bookmarks.tree, parentId);
  return f && f.node.type === 'folder' ? f.node.name : '文件夹';
}

/**
 * 站内密码输入浮层（备份密码用）。
 * 不用原生 prompt：弹窗形态下原生对话框可能让窗口失焦被判为"点击外部"而关闭。
 * 返回 Promise<string|null>，取消时为 null。
 */
function askPassword(title, placeholder) {
  return new Promise((resolve) => {
    const ov = $('ask-overlay');
    const input = $('ask-input');
    const okBtn = $('ask-ok');
    const cancelBtn = $('ask-cancel');

    $('ask-title').textContent = title || '输入密码';
    input.value = '';
    input.placeholder = placeholder || '密码';
    $('ask-msg').textContent = '';
    ov.classList.remove('hidden');
    input.focus();

    function finish(val) {
      ov.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      input.removeEventListener('keydown', onKey);
      resolve(val);
    }
    function onOk() {
      if (!input.value) { $('ask-msg').textContent = '密码不能为空。'; return; }
      finish(input.value);
    }
    function onCancel() { finish(null); }
    function onKey(e) {
      if (e.key === 'Enter') { e.preventDefault(); onOk(); }
      if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
    }
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    input.addEventListener('keydown', onKey);
  });
}

/** 把内存中的 vault 加密写回 storage.local */
async function saveVault() {
  await PV.store.setVaultBlob(await PV.crypto.encryptJson(currentKey, vault));
  notifySyncMenu();
}

/** 通知后台按当前文件夹结构重建右键收藏菜单（SW 未就绪时静默忽略） */
function notifySyncMenu() {
  try {
    const p = chrome.runtime.sendMessage({ type: 'pv-sync-menu' });
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* 消息失败不影响数据保存 */ }
}

/** 同步工具栏图标：解锁=彩色锁，锁定=灰色锁（manifest 默认即灰色，重启自动回到锁定态） */
async function applyActionIcon(unlocked) {
  try {
    await chrome.action.setIcon(unlocked
      ? { path: { '16': 'icons/icon16.png', '48': 'icons/icon48.png' } }
      : { path: { '16': 'icons/icon16-locked.png', '48': 'icons/icon48-locked.png' } });
  } catch (e) { /* 图标切换失败不影响主流程 */ }
}

/* ================= 视图一：设置密码 ================= */

$('setup-btn').addEventListener('click', async () => {
  const msg = $('setup-msg');
  msg.className = 'msg';
  const p1 = $('setup-pwd1').value;
  const p2 = $('setup-pwd2').value;

  // 密码长度不做限制（用户可任意设置），只要求非空
  if (!p1) { msg.textContent = '请输入密码。'; msg.className = 'msg err'; return; }
  if (p1 !== p2) { msg.textContent = '两次输入不一致。'; msg.className = 'msg err'; return; }

  try {
    // 1) 生成两个独立盐：认证盐 + 数据盐
    const saltPwd = PV.crypto.randomHex(16);
    const saltKey = PV.crypto.randomHex(16);

    // 2) 派生认证哈希（验证用）与数据密钥（加解密用）
    const authHash = await PV.crypto.deriveAuthHash(p1, saltPwd, PV.crypto.ITERATIONS);
    const key = await PV.crypto.deriveDataKey(p1, saltKey, PV.crypto.ITERATIONS);

    // 3) 保存密码设置；初始 vault 为空对象
    await PV.store.setSettings({ authHash, saltPwd, saltKey, iterations: PV.crypto.ITERATIONS });
    currentKey = key;
    vault = { bookmarks: { v: 2, tree: [] }, history: [] };
    await saveVault();

    // 4) 直接进入"已解锁"状态：写 session + 记录会话起始时间 T0
    await PV.store.setSessionUnlocked(key);
    applyActionIcon(true);
    meta.t0 = Date.now();
    await PV.store.setMeta(meta);

    msg.textContent = '设置成功，已进入私有模式。';
    msg.className = 'msg ok';
    renderAll();
    showView('view-main');
  } catch (e) {
    msg.textContent = '设置失败：' + e.message;
    msg.className = 'msg err';
  }
});

/* ================= 视图二：解锁 ================= */

$('lock-btn').addEventListener('click', unlock);
$('lock-pwd').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });

async function unlock() {
  const msg = $('lock-msg');
  msg.className = 'msg';
  const pwd = $('lock-pwd').value;
  if (!pwd) { msg.textContent = '请输入密码。'; msg.className = 'msg err'; return; }

  // ---- 限流检查：连续错 5 次锁 30 秒，防暴力破解 ----
  const now = Date.now();
  if (meta.failCount >= 5 && now < meta.failUntil) {
    const sec = Math.ceil((meta.failUntil - now) / 1000);
    msg.textContent = `尝试次数过多，请 ${sec} 秒后再试。`;
    msg.className = 'msg err';
    return;
  }

  try {
    const settings = await PV.store.getSettings();
    if (!settings) { msg.textContent = '尚未设置密码，请重新打开扩展。'; msg.className = 'msg err'; return; }

    // 恒定时间比对认证哈希
    const hash = await PV.crypto.deriveAuthHash(pwd, settings.saltPwd, settings.iterations);
    if (!PV.crypto.timingSafeEqualHex(hash, settings.authHash)) {
      meta.failCount = (meta.failCount || 0) + 1;
      if (meta.failCount >= 5) meta.failUntil = Date.now() + 30000; // 第 5 次错，锁 30 秒
      await PV.store.setMeta(meta);
      msg.textContent = `密码错误（已错 ${meta.failCount} 次${meta.failCount >= 5 ? '，临时锁定' : ''}）。`;
      msg.className = 'msg err';
      return;
    }

    // ---- 解锁成功 ----
    meta.failCount = 0;
    meta.failUntil = 0;

    // 如果上次会话的 T0 还没被清除（例如同会话内"锁定"后再次解锁），提示用户
    if (meta.t0) {
      $('set-warn').textContent = '提示：上次私有会话的历史尚未清除，本次会话将覆盖起始时间点。';
    }

    // 派生数据密钥 -> 载入明文 -> 写 session（供后台采集历史）-> 记录新 T0
    currentKey = await PV.crypto.deriveDataKey(pwd, settings.saltKey, settings.iterations);
    await loadVault();
    await PV.store.setSessionUnlocked(currentKey);
    notifySyncMenu(); // 解锁后按真实文件夹结构重建右键菜单
    applyActionIcon(true);
    meta.t0 = Date.now();
    await PV.store.setMeta(meta);

    $('lock-pwd').value = '';
    renderAll();
    showView('view-main');
  } catch (e) {
    msg.textContent = '解锁失败：' + e.message;
    msg.className = 'msg err';
  }
}

/* ================= 视图三：主界面 ================= */

/* ---- 页签切换 ---- */
document.querySelectorAll('.tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    ['bookmarks', 'history', 'settings'].forEach((t) => $('tab-' + t)?.classList.add('hidden'));
    $('tab-' + btn.dataset.tab)?.classList.remove('hidden');
  });
});

/* ---- 渲染（统一入口） ---- */
async function renderAll() {
  renderBookmarks();
  renderHistory();
  await renderSettings();
}

/* ---- 收藏树：折叠状态（展开的文件夹 id 集合） ---- */
const openFolders = new Set();

/* ---- 拖拽排序：当前拖拽源 id；搜索结果模式下禁用拖拽 ---- */
let draggingId = null;
let searchMode = false;

function renderBookmarks() {
  const q = ($('bm-search').value || '').trim().toLowerCase();
  const list = $('bm-list');
  const tree = vault.bookmarks.tree || [];
  searchMode = !!q;

  list.innerHTML = '';
  // 搜索结果是拍平的，不放根行
  if (q) {
    if (!PV.tree.count(tree)) { list.innerHTML = '<li class="empty">还没有私有收藏，点"收藏当前页"或右键页面"加入私有收藏"。</li>'; return; }
    renderSearchResults(q, list);
    return;
  }
  // 根行是根级新建的唯一入口，所以空库时也必须出现
  appendRootRow(list);
  if (!tree.length) {
    const hint = document.createElement('li');
    hint.className = 'empty';
    hint.textContent = '还没有私有收藏，点"收藏当前页"或右键页面"加入私有收藏"。';
    list.appendChild(hint);
    return;
  }
  if (uiPrefs.rootOpen) renderTreeNodes(tree, 1, list);
}

/** 节点是否命中搜索词：网址匹配标题/URL，文件夹匹配名称 */
function nodeMatch(n, q) {
  if (n.type === 'url') return (n.title + ' ' + n.url).toLowerCase().includes(q);
  return (n.name || '').toLowerCase().includes(q);
}

/** 搜索模式：拍平所有命中节点（含所在路径层级），缩进展示 */
function renderSearchResults(q, list) {
  const hits = [];
  collectHits(vault.bookmarks.tree, q, [], hits);
  if (!hits.length) { list.innerHTML = '<li class="empty">无匹配结果</li>'; return; }
  hits.forEach((h) => {
    if (h.node.type === 'url') appendUrlRow(h.node, h.path.length, list);
    else appendFolderRow(h.node, h.path.length, list);
  });
}

function collectHits(nodes, q, path, out) {
  for (const n of nodes) {
    const myPath = path.concat(n.type === 'folder' ? [n.name] : []);
    if (nodeMatch(n, q)) out.push({ node: n, path: myPath });
    if (n.type === 'folder') collectHits(n.children || [], q, myPath, out);
  }
}

/** 非搜索模式：递归渲染树（文件夹按折叠状态展开/收起） */
function renderTreeNodes(nodes, depth, list) {
  for (const n of nodes) {
    if (n.type === 'folder') {
      appendFolderRow(n, depth, list);
      if (openFolders.has(n.id)) renderTreeNodes(n.children || [], depth + 1, list);
    } else {
      appendUrlRow(n, depth, list);
    }
  }
}

/**
 * 根行：列表顶部合成的「顶层容器」，承载根级新建与折叠。
 * 它不是 vault 里的节点（不占 id、不进备份），只是 UI 层的一行，
 * 所以老的 v2 树数据、导出/导入流程都无需改动。
 */
function appendRootRow(list) {
  const li = document.createElement('li');
  li.className = 'tree-root' + (uiPrefs.rootOpen ? ' open' : '');

  const caret = document.createElement('span');
  caret.className = 'caret';
  caret.textContent = '▶';
  caret.addEventListener('click', toggleRoot);

  const fname = document.createElement('span');
  fname.className = 'fname';
  fname.textContent = uiPrefs.rootName;
  fname.title = '点一下折叠 / 展开';
  fname.addEventListener('click', toggleRoot);

  const fops = document.createElement('span');
  fops.className = 'fops';
  fops.appendChild(opBtn('＋', () => newSubFolder(null))); // 根级新建
  fops.appendChild(opBtn('改', renameRoot));               // 改名（可恢复默认）

  li.append(caret, fname, fops);
  list.appendChild(li);

  // 拖到根行 = 移到根级末尾（根行本身不可作为拖拽源）
  if (searchMode) return;
  li.addEventListener('dragover', (e) => {
    if (!draggingId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    li.classList.add('root-drop');
  });
  li.addEventListener('dragleave', () => li.classList.remove('root-drop'));
  li.addEventListener('drop', (e) => {
    if (!draggingId) return;
    e.preventDefault();
    li.classList.remove('root-drop');
    void handleDrop(draggingId, null, 'root');
  });
}

function toggleRoot() {
  uiPrefs.rootOpen = !uiPrefs.rootOpen;
  renderBookmarks();
  void saveUiPrefs({ rootOpen: uiPrefs.rootOpen });
}

async function renameRoot() {
  const input = prompt('根行名称（留空恢复默认「' + ROOT_NAME_DEFAULT + '」）', uiPrefs.rootName);
  if (input === null) return; // 取消
  const name = input.trim() || ROOT_NAME_DEFAULT;
  await saveUiPrefs({ rootName: name });
  renderBookmarks();
}

function appendFolderRow(n, depth, list) {
  const li = document.createElement('li');
  li.className = 'tree-folder' + (openFolders.has(n.id) ? ' open' : '');
  li.style.paddingLeft = (depth * 14) + 'px';

  const caret = document.createElement('span');
  caret.className = 'caret';
  caret.textContent = '▶';
  caret.addEventListener('click', () => toggleFolder(n.id));

  const fname = document.createElement('span');
  fname.className = 'fname';
  fname.textContent = n.name || '未命名';
  fname.title = n.name || '';
  fname.addEventListener('click', () => toggleFolder(n.id));

  const fops = document.createElement('span');
  fops.className = 'fops';
  fops.appendChild(opBtn('＋', () => newSubFolder(n.id)));
  fops.appendChild(opBtn('改', () => renameFolder(n.id)));
  fops.appendChild(opBtn('移', () => openMoveOverlay(n.id)));
  fops.appendChild(opBtn('删', () => deleteFolder(n.id), 'danger'));

  li.append(caret, fname, fops);
  list.appendChild(li);
  bindDrag(li, n);
}

function appendUrlRow(n, depth, list) {
  const li = document.createElement('li');
  li.style.paddingLeft = (depth * 14 + 10) + 'px';

  const url = document.createElement('span');
  url.className = 'url';
  const a = document.createElement('a');
  a.href = n.url;
  a.textContent = n.title || n.url;
  a.title = n.url;
  a.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: n.url }); // 在普通窗口新标签页打开
  });
  url.appendChild(a);

  const fops = document.createElement('span');
  fops.className = 'fops';
  fops.appendChild(opBtn('移', () => openMoveOverlay(n.id)));
  fops.appendChild(opBtn('删', () => deleteBookmark(n.id), 'danger'));

  li.append(url, fops);
  list.appendChild(li);
  bindDrag(li, n);
}

/** 小操作按钮 */
function opBtn(label, fn, cls) {
  const b = document.createElement('button');
  b.textContent = label;
  if (cls) b.className = cls;
  b.addEventListener('click', fn);
  return b;
}

/* ---- 拖拽排序：同级前后重排，或拖入文件夹 ---- */
function bindDrag(li, node) {
  if (searchMode) return; // 搜索结果为拍平视图，不允许拖拽
  li.draggable = true;

  li.addEventListener('dragstart', (e) => {
    draggingId = node.id;
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', node.id); } catch (_) {}
    requestAnimationFrame(() => li.classList.add('dragging'));
  });

  li.addEventListener('dragover', (e) => {
    if (!draggingId) return;
    e.preventDefault();
    const zone = dropZone(li, node, e.clientY);
    const valid = canDrop(draggingId, node, zone.where);
    e.dataTransfer.dropEffect = valid ? 'move' : 'none';
    clearRowHighlight(li);
    li.classList.add(valid ? zone.cls : 'drag-invalid');
  });

  li.addEventListener('dragleave', () => clearRowHighlight(li));

  li.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!draggingId) return;
    const zone = dropZone(li, node, e.clientY);
    const id = draggingId;
    if (!canDrop(id, node, zone.where)) return; // 非法落点：不处理，仅提示
    void handleDrop(id, node.id, zone.where);
  });

  li.addEventListener('dragend', () => {
    draggingId = null;
    clearAllDragHighlight();
  });
}

/** 根据鼠标在目标行的纵向位置，判断落点：文件夹支持放入，网址仅前后插入 */
function dropZone(li, node, clientY) {
  const rect = li.getBoundingClientRect();
  const ratio = (clientY - rect.top) / rect.height;
  if (node.type === 'folder') {
    if (ratio < 0.25) return { cls: 'drag-over-before', where: 'before' };
    if (ratio > 0.75) return { cls: 'drag-over-after', where: 'after' };
    return { cls: 'drag-over-into', where: 'into' };
  }
  return ratio < 0.5
    ? { cls: 'drag-over-before', where: 'before' }
    : { cls: 'drag-over-after', where: 'after' };
}

/** 落点是否合法（用于光标反馈与提交前拦截） */
function canDrop(sourceId, target, where) {
  if (!sourceId || sourceId === target.id) return false;
  // 目标是源自身后代：任何落法都会形成环
  if (PV.tree.isDescendant(vault.bookmarks.tree, sourceId, target.id)) return false;
  if (where === 'into') return target.type === 'folder';
  return true;
}

function clearRowHighlight(li) {
  li.classList.remove('drag-over-before', 'drag-over-after', 'drag-over-into', 'drag-invalid');
}

function clearAllDragHighlight() {
  document.querySelectorAll('#bm-list li')
    .forEach((el) => el.classList.remove('drag-over-before', 'drag-over-after', 'drag-over-into', 'drag-invalid', 'dragging'));
  $('bm-list').classList.remove('root-drop');
}

/* ---- 列表空白处：拖到这里 = 移到根目录末尾 ---- */
(function initRootDropZone() {
  const listEl = $('bm-list');
  const scrollEl = $('bm-scroll');
  // 列表下方的空白属于外层滚动容器（.list-scroll），一并算作"根级空白区"
  const isBlank = (t) => t === listEl || t === scrollEl
    || (t.classList && (t.classList.contains('empty') || t.classList.contains('list-scroll')));

  [scrollEl, listEl].forEach((zone) => {
    zone.addEventListener('dragover', (e) => {
      if (!draggingId || !isBlank(e.target)) return;
      // 已在根级的节点无需再"移到根目录"
      const f = PV.tree.find(vault.bookmarks.tree, draggingId);
      if (f && !f.parent) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      listEl.classList.add('root-drop');
    });

    zone.addEventListener('dragleave', (e) => {
      if (isBlank(e.target)) listEl.classList.remove('root-drop');
    });

    zone.addEventListener('drop', (e) => {
      if (!draggingId || !isBlank(e.target)) return;
      e.preventDefault();
      const id = draggingId;
      listEl.classList.remove('root-drop');
      void handleDrop(id, null, 'root');
    });
  });
})();

async function handleDrop(sourceId, targetId, where) {
  let ok = false;
  if (where === 'into') {
    ok = PV.tree.move(vault.bookmarks, sourceId, targetId);
    if (ok) openFolders.add(targetId); // 放入后展开，便于看到结果
  } else if (where === 'root') {
    ok = PV.tree.moveToRoot(vault.bookmarks, sourceId);
  } else {
    // 前后插入：跨层级也允许（子文件夹可拖出到上层/根级）
    ok = PV.tree.moveRelative(vault.bookmarks, sourceId, targetId, where);
    if (ok) {
      const t = PV.tree.find(vault.bookmarks.tree, targetId);
      if (t && t.parent) openFolders.add(t.parent.id); // 展开落点所在文件夹
    }
  }
  if (ok) {
    await saveVault();
    renderAll();
  }
}

function toggleFolder(id) {
  if (openFolders.has(id)) openFolders.delete(id); else openFolders.add(id);
  renderBookmarks();
}

/* ---- 文件夹：新建子文件夹 / 重命名 / 删除 ---- */

function newSubFolder(parentId) {
  const name = prompt('请输入文件夹名称：', '新建文件夹');
  if (name === null) return;
  const folder = PV.tree.addFolder(vault.bookmarks, parentId, name.trim() || '新建文件夹');
  openFolders.add(folder.id); // 新建后默认展开
  if (parentId === null && !uiPrefs.rootOpen) { // 根行折叠时新建，自动展开，否则看起来像没反应
    uiPrefs.rootOpen = true;
    void saveUiPrefs({ rootOpen: true });
  }
  saveVault().then(renderAll);
}

function renameFolder(id) {
  const f = PV.tree.find(vault.bookmarks.tree, id);
  if (!f) return;
  const name = prompt('请输入新的文件夹名称：', f.node.name);
  if (name === null || !name.trim()) return;
  PV.tree.rename(vault.bookmarks, id, name.trim());
  saveVault().then(renderAll);
}

function deleteFolder(id) {
  const f = PV.tree.find(vault.bookmarks.tree, id);
  if (!f) return;
  const subCount = f.node.children ? PV.tree.count(f.node.children) : 0;
  if (!confirm(`确定删除文件夹"${f.node.name}"吗？` + (subCount ? `（含 ${subCount} 个子项，一并删除）` : ''))) return;
  PV.tree.remove(vault.bookmarks, id);
  openFolders.delete(id);
  saveVault().then(renderAll);
}

/* ---- 文件夹选择浮层：收藏 / 移动共用 ---- */

let pickerCallback = null; // 选中目标后执行的回调

/**
 * 打开文件夹选择浮层。
 * @param {string} title           浮层标题（如"收藏到文件夹"）
 * @param {string|null} excludeId  需排除的节点（移动时排除自身及子树；收藏传 null）
 * @param {(targetId:string|null)=>void} onPick 选中回调，targetId 为 null 表示根级
 */
function openFolderPicker(title, excludeId, onPick) {
  pickerCallback = onPick;
  $('move-panel').querySelector('.move-title').textContent = title;

  const targets = $('move-targets');
  targets.innerHTML = '';

  const mk = (label, depth, targetId) => {
    const b = document.createElement('button');
    b.style.paddingLeft = (8 + depth * 14) + 'px';
    b.textContent = label;
    b.addEventListener('click', () => {
      const cb = pickerCallback;
      closeFolderPicker();
      if (cb) cb(targetId);
    });
    targets.appendChild(b);
  };

  mk('（' + uiPrefs.rootName + ' · 顶层）', 0, null);
  PV.tree.collectFolders(vault.bookmarks.tree, 0, [], excludeId).forEach((fd) => {
    mk('📁 ' + fd.name, fd.depth, fd.id);
  });
  $('move-overlay').classList.remove('hidden');
}

function closeFolderPicker() {
  pickerCallback = null;
  $('move-overlay').classList.add('hidden');
}

/** 展开 folderId 及其全部祖先（收藏/移动后让用户直接看到目标位置） */
function expandFolderPath(folderId) {
  const path = [];
  (function walk(nodes, chain) {
    for (const n of nodes) {
      if (n.id === folderId) {
        path.push(...chain, n.id);
        return true;
      }
      if (n.type === 'folder' && walk(n.children || [], chain.concat(n.id))) return true;
    }
    return false;
  })(vault.bookmarks.tree, []);
  path.forEach((id) => openFolders.add(id));
}

/* ---- 移动：选择目标文件夹 ---- */
function openMoveOverlay(nodeId) {
  const f = PV.tree.find(vault.bookmarks.tree, nodeId);
  if (!f) return;
  openFolderPicker('移动到文件夹', nodeId, async (targetId) => {
    const ok = PV.tree.move(vault.bookmarks, nodeId, targetId);
    if (ok) {
      await saveVault();
      if (targetId) expandFolderPath(targetId);
      renderAll();
    }
  });
}

$('move-cancel').addEventListener('click', closeFolderPicker);
$('move-overlay').addEventListener('click', (e) => {
  if (e.target === $('move-overlay')) closeFolderPicker();
});

function renderHistory() {
  const q = ($('hist-search').value || '').trim().toLowerCase();
  const list = $('hist-list');
  const items = vault.history
    .filter((h) => !q || (h.url + ' ' + (h.title || '')).toLowerCase().includes(q))
    .slice()
    .reverse();

  list.innerHTML = '';
  if (!items.length) {
    list.innerHTML = '<li class="empty">' + (vault.history.length ? '无匹配结果' : '私有模式启用后访问的页面会记录在这里。') + '</li>';
    return;
  }
  items.forEach((h) => {
    const li = document.createElement('li');
    const url = document.createElement('span');
    url.className = 'url';
    const a = document.createElement('a');
    a.href = h.url;
    a.textContent = h.title || h.url;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: h.url });
    });
    url.appendChild(a);

    const time = document.createElement('span');
    time.className = 'time';
    time.textContent = fmtTime(h.visitTime);

    const del = document.createElement('button');
    del.className = 'del';
    del.textContent = '删';
    del.addEventListener('click', () => deleteHistory(h.visitTime));

    li.append(url, time, del);
    list.appendChild(li);
  });
}

async function renderSettings() {
  $('set-lastclear').textContent = meta.lastClearTime ? fmtTime(meta.lastClearTime) : '从未清除';
  $('set-bmcount').textContent = String(PV.tree.count(vault.bookmarks.tree));
  $('set-histcount').textContent = String(vault.history.length);
  $('set-t0').textContent = meta.t0 ? fmtTime(meta.t0) : '-';
  // 只有存在警告文本时才显示警告框
  const warn = $('set-warn');
  warn.classList.toggle('hidden', !warn.textContent.trim());
  await renderUiMode();
}

/* ---- 界面形态：侧边栏 / 弹出面板（两者共用同一套数据与功能） ---- */
const UI_MODE_HINTS = {
  sidepanel: '点扩展图标打开左侧常驻面板，切页不关闭。',
  popup: '点扩展图标弹出独立小面板，点到别处即关闭。'
};

async function renderUiMode() {
  let mode = 'popup';
  try {
    const s = await PV.store.getSettings();
    if (s && s.uiMode === 'sidepanel') mode = 'sidepanel';
  } catch (e) { /* 忽略：读取失败时按默认弹出面板显示 */ }
  document.querySelectorAll('input[name="ui-mode"]').forEach((rb) => { rb.checked = rb.value === mode; });
  const hint = $('ui-mode-hint');
  if (hint) hint.textContent = UI_MODE_HINTS[mode];
}

async function setUiMode(mode) {
  const m = mode === 'sidepanel' ? 'sidepanel' : 'popup';
  const s = await PV.store.getSettings();
  if (!s) return;
  s.uiMode = m;
  await PV.store.setSettings(s);
  const hint = $('ui-mode-hint');
  if (hint) hint.textContent = UI_MODE_HINTS[m];
  // 立即让后台改掉点图标的行为（失败不影响已保存的设置，下次启动会重新应用）
  try {
    await chrome.runtime.sendMessage({ type: 'pv-apply-ui-mode', mode: m });
  } catch (e) {
    console.warn('[private-vault] 通知后台切换界面形态失败：', e);
  }
}

document.querySelectorAll('input[name="ui-mode"]').forEach((rb) => {
  rb.addEventListener('change', () => {
    if (rb.checked) setUiMode(rb.value).catch((e) => console.warn('[private-vault] 保存界面形态失败：', e));
  });
});

/* ---- 收藏：当前标签页（先选择目标文件夹再入库） ---- */
$('bm-add').addEventListener('click', async () => {
  try {
    // 侧边栏/独立窗口内同样可用：取"最后聚焦窗口"的活动标签页（即用户正在浏览的网页）
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab || !tab.url || /^chrome(?:-extension)?:\/\//.test(tab.url)) {
      alert('无法收藏该页面（浏览器内部页面不支持）。');
      return;
    }
    const node = PV.tree.createUrl(tab.title || tab.url, tab.url);

    // 收藏唯一：该网址已在收藏中，直接定位并提示，不再走文件夹选择
    const dup = PV.tree.findUrl(vault.bookmarks, tab.url);
    if (dup) {
      if (dup.parentId) expandFolderPath(dup.parentId);
      renderAll();
      showToast(`这个页面已在收藏中（位于「${folderLabel(dup.parentId)}」），不重复添加`);
      return;
    }

    // 弹出文件夹选择器：根目录或任意文件夹
    openFolderPicker('收藏到文件夹', null, async (targetId) => {
      const res = PV.tree.addUrlUnique(vault.bookmarks, targetId, node);
      if (!res.added) {
        if (res.existingParentId) expandFolderPath(res.existingParentId);
        renderAll();
        showToast(`这个页面已在收藏中（位于「${folderLabel(res.existingParentId)}」），不重复添加`);
        return;
      }
      await saveVault();
      if (targetId) expandFolderPath(targetId); // 展开目标层级，让新收藏立即可见
      renderAll();
    });
  } catch (e) {
    alert('收藏失败：' + e.message);
  }
});

$('bm-new-folder')?.addEventListener('click', () => newSubFolder(null)); // 工具栏按钮已移除，根级新建改由列表根行承担

function deleteBookmark(id) {
  PV.tree.remove(vault.bookmarks, id);
  saveVault().then(renderAll);
}

function deleteHistory(visitTime) {
  vault.history = vault.history.filter((h) => h.visitTime !== visitTime);
  saveVault().then(renderAll);
}

/* ---- 搜索即时过滤 ---- */
$('bm-search').addEventListener('input', renderBookmarks);
$('hist-search').addEventListener('input', renderHistory);

/* ---- 清空私有历史 ---- */
$('hist-clear').addEventListener('click', () => {
  if (!vault.history.length) return;
  if (!confirm('确定清空扩展内的全部私有历史吗？')) return;
  vault.history = [];
  saveVault().then(renderAll);
});

/* ================= 设置页操作 ================= */

/* ---- 锁定（不清除原生历史） ---- */
$('btn-lock').addEventListener('click', async () => {
  await PV.store.setSessionUnlocked(null);
  notifySyncMenu(); // 锁定后右键菜单退化为仅根目录项
  applyActionIcon(false);
  currentKey = null;
  vault = { bookmarks: { v: 2, tree: [] }, history: [] };
  showView('view-lock');
});

/* ---- 清除并退出（核心功能：deleteRange 清除启用时间点之后的原生历史） ---- */
$('btn-clear-exit').addEventListener('click', async () => {
  if (!confirm('将清除浏览器原生历史中【本次私有会话期间】的全部记录（不可恢复），并退出私有模式。确定吗？')) return;
  const btn = $('btn-clear-exit');
  btn.disabled = true;
  btn.textContent = '清除中...';
  try {
    if (meta.t0) {
      // 清除 [T0, 现在] 的原生历史
      await chrome.history.deleteRange({ startTime: meta.t0, endTime: Date.now() });
      meta.t0 = null;
      meta.lastClearTime = Date.now();
      await PV.store.setMeta(meta);
    }
    await PV.store.setSessionUnlocked(null);
    notifySyncMenu(); // 退出后右键菜单退化为仅根目录项
    applyActionIcon(false);
    currentKey = null;
    vault = { bookmarks: { v: 2, tree: [] }, history: [] };
    showView('view-lock');
  } catch (e) {
    alert('清除失败：' + e.message);
    btn.disabled = false;
    btn.textContent = '清除原生历史并退出';
  }
});

/* ---- 导出备份（AES-256-GCM 加密的 JSON，密码不写入文件） ---- */
$('btn-export').addEventListener('click', async () => {
  try {
    const pwd = await askPassword('设置备份密码（至少 6 位，可与解锁密码不同）', '备份密码');
    if (pwd === null) return;                       // 用户取消
    if (!pwd || pwd.length < 6) { alert('备份密码至少 6 位，请重新导出。'); return; }

    const envelope = await PV.backup.create(
      { bookmarks: PV.tree.normalize(vault.bookmarks), history: vault.history || [] },
      pwd
    );
    const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'private-vault-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出加密备份（AES-256-GCM），文件里不含明文，也不含密码');
  } catch (e) {
    alert('导出失败：' + e.message);
  }
});

/* ---- 导入备份（用当前密钥加密写回，会覆盖现有数据） ---- */
$('btn-import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    let data = JSON.parse(text);

    // 加密备份：先要备份密码解开信封；旧版明文备份仍兼容
    let bookmarksRaw, history, wasEncrypted = false;
    if (PV.backup.isEncrypted(data)) {
      wasEncrypted = true;
      const pwd = await askPassword('该备份已加密，请输入导出时设置的备份密码', '备份密码');
      if (pwd === null) return;
      try {
        data = await PV.backup.open(data, pwd);
      } catch (err) {
        throw new Error('解密失败：备份密码不对，或文件已损坏');
      }
      bookmarksRaw = data.bookmarks;
      history = data.history;
    } else {
      if (!data.bookmarks || !Array.isArray(data.history)) {
        throw new Error('备份文件格式不正确（既不是加密备份，也缺少 bookmarks/history）');
      }
      bookmarksRaw = data.bookmarks;
      history = data.history;
    }

    if (!confirm('导入将覆盖当前全部私有数据，确定吗？')) return;
    vault = {
      bookmarks: PV.tree.normalize(bookmarksRaw),
      history: (history || []).slice(0, 5000)
    };
    const removed = PV.tree.dedupe(vault.bookmarks); // 备份里可能有重复收藏，导入即去重
    await saveVault();
    renderAll();
    alert('导入成功。' + (wasEncrypted ? '\n（已用备份密码解密）' : '\n（注意：该备份是未加密的旧格式）')
      + (removed ? `\n已自动去掉 ${removed} 条重复收藏（同一网址只保留一条）。` : ''));
  } catch (err) {
    alert('导入失败：' + err.message);
  } finally {
    e.target.value = ''; // 允许重复选择同一文件
  }
});

/* ---- 修改密码：侧边栏内联展开，不跳转独立页面（无需关闭窗口） ---- */
$('btn-change-pwd').addEventListener('click', () => {
  const panel = $('pwd-panel');
  const showing = !panel.classList.contains('hidden');
  if (showing) { hidePwdPanel(); return; }
  $('cp-msg').textContent = '';
  $('cp-msg').className = 'msg';
  ['cp-old', 'cp-new1', 'cp-new2'].forEach((id) => { $(id).value = ''; });
  panel.classList.remove('hidden');
  $('cp-old').focus();
});

function hidePwdPanel() {
  $('pwd-panel').classList.add('hidden');
  ['cp-old', 'cp-new1', 'cp-new2'].forEach((id) => { $(id).value = ''; });
  $('cp-msg').textContent = '';
  $('cp-msg').className = 'msg';
}

$('cp-cancel').addEventListener('click', hidePwdPanel);

$('cp-save').addEventListener('click', async () => {
  const msg = $('cp-msg');
  msg.className = 'msg';
  msg.textContent = '';
  const oldPwd = $('cp-old').value;
  const n1 = $('cp-new1').value;
  const n2 = $('cp-new2').value;

  if (!oldPwd) { msg.textContent = '请输入当前密码。'; msg.className = 'msg err'; return; }
  if (!n1) { msg.textContent = '请输入新密码。'; msg.className = 'msg err'; return; }
  if (n1 !== n2) { msg.textContent = '两次新密码不一致。'; msg.className = 'msg err'; return; }

  const btn = $('cp-save');
  btn.disabled = true;
  btn.textContent = '处理中...';
  try {
    // 1) 校验当前密码（防止他人误改）
    const settings = await PV.store.getSettings();
    if (!settings) throw new Error('尚未设置密码');
    const hash = await PV.crypto.deriveAuthHash(oldPwd, settings.saltPwd, settings.iterations);
    if (!PV.crypto.timingSafeEqualHex(hash, settings.authHash)) {
      msg.textContent = '当前密码错误。';
      msg.className = 'msg err';
      return;
    }

    // 2) 生成新盐，派生新哈希与新密钥
    const saltPwd = PV.crypto.randomHex(16);
    const saltKey = PV.crypto.randomHex(16);
    const newAuthHash = await PV.crypto.deriveAuthHash(n1, saltPwd, settings.iterations);
    const newKey = await PV.crypto.deriveDataKey(n1, saltKey, settings.iterations);

    // 3) 取存储里最新的密文解密（后台可能刚采集了新历史），再用新密钥加密写回
    let latest = vault;
    const blob = await PV.store.getVaultBlob();
    if (blob) {
      try {
        latest = await PV.crypto.decryptJson(currentKey, blob);
      } catch (_) {
        latest = vault; // 解密异常时退回内存副本，不阻塞改密
      }
    }
    await PV.store.setVaultBlob(await PV.crypto.encryptJson(newKey, latest));
    await PV.store.setSettings(Object.assign({}, settings, {
      authHash: newAuthHash,
      saltPwd,
      saltKey,
      iterations: settings.iterations
    }));
    settingsCache = await PV.store.getSettings(); // 同步缓存，避免根行改名时写回旧值

    // 4) 更新内存密钥与 session 密钥（否则后台历史采集仍用旧密钥，会解密失败）
    vault = latest;
    currentKey = newKey;
    await PV.store.setSessionUnlocked(newKey);

    msg.textContent = '密码已修改，现有数据已用新密码重新加密。';
    msg.className = 'msg ok';
    ['cp-old', 'cp-new1', 'cp-new2'].forEach((id) => { $(id).value = ''; });
    await renderSettings();
  } catch (e) {
    msg.textContent = '修改失败：' + e.message;
    msg.className = 'msg err';
  } finally {
    btn.disabled = false;
    btn.textContent = '确认修改';
  }
});

/* ---- 清空全部私有数据（保留密码设置） ---- */
$('btn-clear-all').addEventListener('click', async () => {
  if (!confirm('确定清空全部私有收藏与历史吗？此操作不可恢复。')) return;
  vault = { bookmarks: { v: 2, tree: [] }, history: [] };
  await saveVault();
  renderAll();
  alert('已清空。');
});

/* ================= 工具函数 ================= */

/** 毫秒时间戳 -> "MM-DD HH:mm" */
function fmtTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ================= 启动 ================= */
init();
