/**
 * gen-data.js —— 为商店截图预计算解锁态数据（settings + session 密钥 + 加密 vault）
 * 运行：node tools/shots/gen-data.js
 * 输出：.shotbuild/shot-data.json（仅本地截图用，不进商店包）
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
require(path.join(ROOT, 'shared/crypto.js'));
const C = globalThis.PV.crypto;

const PWD = 'Demo1234';

const tree = {
  v: 2,
  tree: [
    {
      id: 'f-work', type: 'folder', name: '工作', createdAt: 1,
      children: [
        {
          id: 'f-work-doc', type: 'folder', name: '文档与工具', createdAt: 2,
          children: [
            { id: 'u1', type: 'url', title: 'Chrome 扩展开发文档', url: 'https://developer.chrome.com/docs/extensions/', createdAt: 3 },
            { id: 'u2', type: 'url', title: 'MDN Web Docs', url: 'https://developer.mozilla.org/', createdAt: 4 }
          ]
        },
        { id: 'u3', type: 'url', title: 'GitHub · 代码托管', url: 'https://github.com/', createdAt: 5 }
      ]
    },
    {
      id: 'f-study', type: 'folder', name: '学习资料', createdAt: 6,
      children: [
        { id: 'u4', type: 'url', title: '掘金 · 技术社区', url: 'https://juejin.cn/', createdAt: 7 },
        { id: 'u5', type: 'url', title: '少数派 · 效率生活', url: 'https://sspai.com/', createdAt: 8 }
      ]
    },
    {
      id: 'f-life', type: 'folder', name: '生活', createdAt: 9,
      children: [
        { id: 'u6', type: 'url', title: '豆瓣电影', url: 'https://movie.douban.com/', createdAt: 10 }
      ]
    },
    { id: 'u7', type: 'url', title: '知乎 · 有问题就会有答案', url: 'https://www.zhihu.com/', createdAt: 11 }
  ]
};

const now = Date.now();
const history = [
  { url: 'https://developer.chrome.com/docs/extensions/', title: 'Chrome 扩展开发文档', visitTime: now - 60 * 1000 },
  { url: 'https://developer.mozilla.org/', title: 'MDN Web Docs', visitTime: now - 8 * 60 * 1000 },
  { url: 'https://github.com/', title: 'GitHub · 代码托管', visitTime: now - 26 * 60 * 1000 },
  { url: 'https://juejin.cn/', title: '掘金 · 技术社区', visitTime: now - 47 * 60 * 1000 },
  { url: 'https://sspai.com/', title: '少数派 · 效率生活', visitTime: now - 95 * 60 * 1000 },
  { url: 'https://www.zhihu.com/', title: '知乎 · 有问题就会有答案', visitTime: now - 150 * 60 * 1000 }
];

(async () => {
  const saltPwd = C.randomHex(16);
  const saltKey = C.randomHex(16);
  const authHash = await C.deriveAuthHash(PWD, saltPwd, C.ITERATIONS);
  const key = await C.deriveDataKey(PWD, saltKey, C.ITERATIONS);
  const blob = await C.encryptJson(key, { bookmarks: tree, history });
  const jwk = await crypto.subtle.exportKey('jwk', key);

  const settings = { authHash, saltPwd, saltKey, iterations: C.ITERATIONS, uiMode: 'popup' };
  const meta = { t0: now - 3 * 60 * 60 * 1000, lastClearTime: null, failCount: 0, failUntil: 0 };

  const base = { local: { pv_settings: settings, pv_meta: meta } };
  const data = {
    states: {
      setup: { local: {}, session: {} },
      lock: { local: base.local, session: {} },
      main: {
        local: Object.assign({}, base.local, { pv_vault: blob }),
        session: { pv_session: { unlocked: true, dataKeyJwk: jwk } }
      }
    }
  };

  const outDir = path.join(ROOT, '.shotbuild');
  fs.mkdirSync(outDir, { recursive: true });
  const json = JSON.stringify(data);
  const outJson = path.join(outDir, 'shot-data.json');
  fs.writeFileSync(outJson, json);
  // 同时输出可直接被 <script> 加载的版本（截图页用）
  const outJs = path.join(outDir, 'shot-data.js');
  fs.writeFileSync(outJs, 'window.__SHOT__ = ' + json + ';\n');
  console.log('written', outJs, (fs.statSync(outJs).size / 1024).toFixed(1) + 'KB');
})();
