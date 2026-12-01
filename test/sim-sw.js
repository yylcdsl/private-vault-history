/**
 * test/sim-sw.js —— 模拟 MV3 Service Worker 环境，验证 background.js 加载与事件链路
 *
 * 做法：mock chrome.* API + importScripts，加载 background.js 顶层，
 * 然后按真实顺序触发 onInstalled -> 解锁(session 写入密钥) -> onVisited x2，
 * 检查：PV 是否可用、menuRegistered 是否写入、lastCapture 是否写入、vault 是否落盘。
 * 任一环失败都会在这里暴露，无需浏览器往返。
 */
const path = require('path');
const fs = require('fs');

// 1) 注入 WebCrypto（node 环境使用 webcrypto 实现 AES-GCM / PBKDF2）
globalThis.crypto = require('node:crypto').webcrypto;

// 2) 内存存储 mock（storage.local + storage.session）
const mem = { local: {}, session: {} };
const read = (area, keys) => {
  if (keys === null || keys === undefined) return Promise.resolve({ ...mem[area] });
  const arr = Array.isArray(keys) ? keys : [keys];
  const out = {};
  for (const k of arr) if (k in mem[area]) out[k] = mem[area][k];
  return Promise.resolve(out);
};
const write = (area, obj) => { Object.assign(mem[area], obj); return Promise.resolve(); };

globalThis.chrome = {
  storage: {
    local: { get: (k) => read('local', k), set: (o) => write('local', o) },
    session: { get: (k) => read('session', k), set: (o) => write('session', o) }
  },
  runtime: {
    onStartup: { addListener: (fn) => { globalThis.__onStartup = fn; } },
    onInstalled: { addListener: (fn) => { globalThis.__onInstalled = fn; } },
    onMessage: { addListener: (fn) => { globalThis.__onMessage = fn; } }
  },
  // 界面形态相关：只记录调用参数，供断言检查
  action: {
    onClicked: { addListener: (fn) => { globalThis.__onActionClicked = fn; } },
    setPopup: async (o) => { globalThis.__popup = o.popup; },
    setTitle: async (o) => { globalThis.__title = o.title; },
    setBadgeText: async () => {},
    setBadgeBackgroundColor: async () => {},
    setIcon: async () => {}
  },
  windows: {
    getLastFocused: async () => ({ id: 1 }),
    create: async (o) => { globalThis.__createdWindow = o; }
  },
  sidePanel: {
    open: async (o) => { globalThis.__panelOpen = o; },
    setPanelBehavior: async (o) => { globalThis.__behavior = o; }
  },
  history: {
    onVisited: { addListener: (fn) => { globalThis.__onVisited = fn; } },
    deleteRange: async () => { globalThis.__deleted = true; }
  },
  contextMenus: {
    removeAll: async () => {},
    create: (opt) => { console.log('[sim] contextMenus.create:', opt.id, opt.title); },
    onClicked: { addListener: (fn) => { globalThis.__onClicked = fn; } }
  }
};

// 3) mock importScripts：按扩展根目录相对路径 require 实际文件
globalThis.importScripts = (...files) => {
  for (const f of files) {
    const abs = path.join('D:/workspace/private-vault-history', f);
    if (!fs.existsSync(abs)) throw new Error('importScripts 文件不存在: ' + abs);
    require(abs);
  }
};

// 4) 加载 background.js（执行顶层：探针 / importScripts / PV / 事件注册）
try {
  require('D:/workspace/private-vault-history/background.js');
  console.log('[1] background.js 顶层加载: OK');
} catch (e) {
  console.error('[1] background.js 顶层加载失败:', e);
  process.exit(1);
}

// 5) 验证 PV 是否可用（若 undefined => 后台一切 PV 调用都会崩，与"菜单未注册+采集无记录"完全吻合）
console.log('[2] PV 可用:', !!(globalThis.PV && globalThis.PV.store && globalThis.PV.crypto));
if (!globalThis.PV || !globalThis.PV.store || !globalThis.PV.crypto) {
  console.error('[2] PV 不可用 -> 后台所有 PV.store/PV.crypto 调用均抛 TypeError，onInstalled/onVisited 必然中断');
  process.exit(1);
}

(async () => {
  // 6) 触发 onInstalled（扩展安装/重载必然触发）
  if (globalThis.__onInstalled) await globalThis.__onInstalled({ reason: 'install' });
  const meta = (await chrome.storage.local.get('pv_meta')).pv_meta || {};
  console.log('[3] onInstalled 后 menuRegistered:', meta.menuRegistered === true ? '已注册(true)' : '未注册(' + meta.menuRegistered + ')');

  // 6.5) 界面形态：默认应按侧边栏生效（无默认 popup + 点图标开侧边栏）
  console.log('[3.5] 默认形态 setPopup=', JSON.stringify(globalThis.__popup),
    '| openPanelOnActionClick=', globalThis.__behavior && globalThis.__behavior.openPanelOnActionClick,
    '| title=', globalThis.__title);

  // 6.6) 切换到弹出面板：写 uiMode + 走 popup 同样的消息，再用同一消息切回侧边栏
  const s = (await chrome.storage.local.get('pv_settings')).pv_settings || { authHash: 'x', saltPwd: 'x', saltKey: 'x', iterations: 150000 };
  s.uiMode = 'popup';
  await chrome.storage.local.set({ pv_settings: s });
  const call = (mode) => new Promise((res) => globalThis.__onMessage({ type: 'pv-apply-ui-mode', mode }, {}, res));
  const r1 = await call('popup');
  console.log('[3.6] 切到弹出面板 setPopup=', JSON.stringify(globalThis.__popup),
    '| openPanelOnActionClick=', globalThis.__behavior.openPanelOnActionClick, '| resp=', JSON.stringify(r1));
  const r2 = await call('sidepanel');
  console.log('[3.7] 切回侧边栏 setPopup=', JSON.stringify(globalThis.__popup),
    '| openPanelOnActionClick=', globalThis.__behavior.openPanelOnActionClick, '| resp=', JSON.stringify(r2));

  // 7) 模拟解锁：真实派生数据密钥 -> export JWK -> 写入 storage.session
  const key = await globalThis.PV.crypto.deriveDataKey('test-pass', '00'.repeat(16), 150000);
  const jwk = await globalThis.crypto.subtle.exportKey('jwk', key);
  await chrome.storage.session.set({ pv_session: { unlocked: true, dataKeyJwk: jwk } });
  console.log('[4] session 密钥已写入，getSessionKey 读取:', (await globalThis.PV.store.getSessionKey()) ? 'OK' : 'null');

  // 8) 触发 onVisited 两次（间隔 4s 避开去重）
  await globalThis.__onVisited({ url: 'https://example.com/a', title: '页面A', visitTime: Date.now() });
  await globalThis.__onVisited({ url: 'https://example.com/b', title: '页面B', visitTime: Date.now() + 4000 });

  const blob = (await chrome.storage.local.get('pv_vault')).pv_vault;
  const meta2 = (await chrome.storage.local.get('pv_meta')).pv_meta || {};
  console.log('[5] vault blob 已落盘:', !!blob);
  console.log('[6] 最近采集事件:', meta2.lastCapture ? JSON.stringify(meta2.lastCapture) : '无记录');
  if (blob) {
    const v = await globalThis.PV.crypto.decryptJson(key, blob);
    console.log('[7] 私有历史条数:', v.history.length, '| 首条:', v.history[0] && v.history[0].url);
  }
  console.log('SIM SW OK');
})().catch((e) => { console.error('事件链路模拟失败:', e); process.exit(1); });
