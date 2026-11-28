/* shot.js —— 仅用于商店截图：在普通页面里模拟 chrome.* API，让 popup.html 正常渲染。
 * 数据来自同目录 shot-data.js 注入的 window.__SHOT__（预计算的加密数据，不落盘、不进商店包）。
 */
(function () {
  'use strict';

  var DATA = window.__SHOT__ || { states: {} };
  var state = new URLSearchParams(location.search).get('state') || 'main';
  var rec = DATA.states[state] || { local: {}, session: {} };

  var store = {
    local: JSON.parse(JSON.stringify(rec.local || {})),
    session: JSON.parse(JSON.stringify(rec.session || {}))
  };

  function area(name) {
    return {
      get: function (key) {
        return Promise.resolve(typeof key === 'string' ? { [key]: store[name][key] } : store[name]);
      },
      set: function (obj) { Object.assign(store[name], obj); return Promise.resolve(); },
      remove: function (key) { delete store[name][key]; return Promise.resolve(); },
      clear: function () { store[name] = {}; return Promise.resolve(); }
    };
  }

  window.chrome = {
    storage: { local: area('local'), session: area('session') },
    runtime: {
      sendMessage: function () { return Promise.resolve({ ok: true }); },
      openOptionsPage: function () {},
      getURL: function (p) { return p; },
      lastError: null
    },
    action: {
      setIcon: function () { return Promise.resolve(); },
      setBadgeText: function () { return Promise.resolve(); },
      setBadgeBackgroundColor: function () { return Promise.resolve(); },
      setTitle: function () { return Promise.resolve(); }
    },
    tabs: {
      create: function () { return Promise.resolve({}); },
      query: function () { return Promise.resolve([{ id: 1, url: 'https://example.com/', title: '示例页面' }]); },
      getCurrent: function (cb) { if (cb) cb({ id: 1 }); },
      remove: function () { return Promise.resolve(); },
      sendMessage: function () { return Promise.resolve(); }
    },
    history: {
      deleteRange: function () { return Promise.resolve(); },
      deleteUrl: function () { return Promise.resolve(); },
      search: function () { return Promise.resolve([]); }
    },
    sidePanel: {
      open: function () { return Promise.resolve(); },
      setPanelBehavior: function () { return Promise.resolve(); }
    },
    windows: { getCurrent: function (cb) { if (cb) cb({ id: 1 }); } }
  };

  // 按截图状态切换页签 / 展开文件夹
  var params = new URLSearchParams(location.search);
  window.addEventListener('load', function () {
    setTimeout(function () {
      var tab = params.get('tab');
      if (tab) {
        var btn = document.querySelector('.tabs button[data-tab="' + tab + '"]');
        if (btn) btn.click();
      }
      var expand = parseInt(params.get('expand') || '0', 10);
      for (var i = 0; i < expand; i++) {
        var caret = document.querySelectorAll('#bm-list .tree-folder .caret')[i];
        if (caret) caret.click();
      }
    }, 60);
  });
})();
