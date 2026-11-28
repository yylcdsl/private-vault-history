/**
 * tree.js —— 私有收藏的树形数据结构与操作（popup 与 background 共用）
 *
 * 结构：vault.bookmarks = { v: 2, tree: [ node, ... ] }
 *   node 二种形态：
 *     { id, type:'url',    title, url, createdAt }
 *     { id, type:'folder', name, createdAt, children:[ node, ... ] }
 *
 * 兼容：旧版扁平数组 bookmarks:[{id,title,url,createdAt}] 在读取时自动迁移为 v2 树。
 */
(function () {
  'use strict';

  // 与 crypto.js/store.js 相同的全局命名空间写法：var 声明局部绑定，
  // 避免 Chrome SW importScripts 环境下裸 PV 标识符解析失败。
  var PV = globalThis.PV = globalThis.PV || {};

  function newId() {
    return String(Date.now()) + Math.random().toString(36).slice(2, 8);
  }

  /**
   * 规范化收藏数据：任意旧/新格式 -> v2 树对象
   *  - 数组（旧版）            -> 逐条转为根级 url 节点
   *  - {v:2, tree:[...]}（新版）-> 原样返回
   *  - 其他异常形态            -> 空树
   */
  function normalize(bm) {
    if (Array.isArray(bm)) {
      return {
        v: 2,
        tree: bm.map(function (b) {
          return {
            id: b.id || newId(),
            type: 'url',
            title: b.title || b.url || '',
            url: b.url || '',
            createdAt: b.createdAt || Date.now()
          };
        })
      };
    }
    if (bm && bm.v === 2 && Array.isArray(bm.tree)) return bm;
    return { v: 2, tree: [] };
  }

  /**
   * 在 nodes 中按 id 查找，返回 { node, parent, index }；
   * parent 为 null 表示根级；找不到返回 null。
   */
  function find(nodes, id) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.id === id) return { node: n, parent: null, index: i };
      if (n.type === 'folder' && n.children) {
        var r = find(n.children, id);
        if (r) { r.parent = n; r.parentIndex = i; return r; }
      }
    }
    return null;
  }

  /** 统计节点总数（文件夹 + 网址） */
  function count(nodes) {
    var c = 0;
    for (var i = 0; i < nodes.length; i++) {
      c += 1;
      if (nodes[i].type === 'folder') c += count(nodes[i].children || []);
    }
    return c;
  }

  /** 收集全部文件夹（供"移动到"目标选择），排除 excludeId 及其整个子树 */
  function collectFolders(nodes, depth, out, excludeId, skip) {
    out = out || [];
    depth = depth || 0;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.type === 'folder') {
        var inExcluded = skip || (n.id === excludeId);
        if (!inExcluded) out.push({ id: n.id, name: n.name, depth: depth });
        collectFolders(n.children || [], depth + 1, out, excludeId, inExcluded);
      }
    }
    return out;
  }

  /** targetId 是否位于 nodeId 的子树内（移动时禁止把节点移入自身后代） */
  function isDescendant(nodes, nodeId, targetId) {
    var f = find(nodes, nodeId);
    if (!f || f.node.type !== 'folder') return false;
    return !!find(f.node.children || [], targetId);
  }

  function createFolder(name) {
    return { id: newId(), type: 'folder', name: name || '新建文件夹', createdAt: Date.now(), children: [] };
  }
  function createUrl(title, url) {
    return { id: newId(), type: 'url', title: title || url || '', url: url || '', createdAt: Date.now() };
  }

  /** 在目标文件夹下添加 url 节点；parentId 为空时加到根级 */
  function addUrl(tree, parentId, node) {
    if (parentId) {
      var f = find(tree.tree, parentId);
      if (f && f.node.type === 'folder') { f.node.children.push(node); return; }
    }
    tree.tree.push(node);
  }

  /** 新建文件夹（返回新节点）；parentId 为空时加到根级 */
  function addFolder(tree, parentId, name) {
    var folder = createFolder(name);
    if (parentId) {
      var f = find(tree.tree, parentId);
      if (f && f.node.type === 'folder') { f.node.children.push(folder); return folder; }
    }
    tree.tree.push(folder);
    return folder;
  }

  /** 重命名节点：文件夹改 name，网址改 title */
  function rename(tree, id, name) {
    var f = find(tree.tree, id);
    if (!f) return false;
    if (f.node.type === 'folder') f.node.name = name; else f.node.title = name;
    return true;
  }

  /** 删除节点（含整个子树） */
  function remove(tree, id) {
    var f = find(tree.tree, id);
    if (!f) return false;
    var list = f.parent ? f.parent.children : tree.tree;
    list.splice(f.index, 1);
    return true;
  }

  /**
   * 移动节点到目标文件夹（targetId 为空 -> 移到根级）。
   * 禁止：目标不存在 / 目标不是文件夹 / 移到自身或其子树内。
   */
  function move(tree, id, targetId) {
    var f = find(tree.tree, id);
    if (!f) return false;
    if (targetId) {
      var t = find(tree.tree, targetId);
      if (!t || t.node.type !== 'folder') return false;
      if (id === targetId || isDescendant(tree.tree, id, targetId)) return false;
    }
    (f.parent ? f.parent.children : tree.tree).splice(f.index, 1);
    if (targetId) {
      var t2 = find(tree.tree, targetId);
      t2.node.children.push(f.node);
    } else {
      tree.tree.push(f.node);
    }
    return true;
  }

  /**
   * 同级重排：把 id 节点移动到 targetId 之前(before)/之后(after)。
   * 仅用于同一父级内排序；跨文件夹移动请用 move()。
   * 校验：源/目标存在、同父级、不能拖到自身。返回是否成功。
   */
  function reorder(tree, id, targetId, where) {
    var f = find(tree.tree, id);
    if (!f) return false;
    var t = find(tree.tree, targetId);
    if (!t) return false;
    var fList = f.parent ? f.parent.children : tree.tree;
    var tList = t.parent ? t.parent.children : tree.tree;
    if (fList !== tList) return false; // 非同父级，应走 move()
    if (id === targetId) return false;
    var node = fList.splice(f.index, 1)[0];
    var newIdx = tList.indexOf(t.node);
    if (where === 'before') tList.splice(newIdx, 0, node);
    else tList.splice(newIdx + 1, 0, node);
    return true;
  }

  /**
   * 把节点移到 targetId 之前(before)/之后(after)，允许跨父级。
   * 拖拽排序主用：既能同级重排，也能把子文件夹拖出到上层/根级。
   * 校验：源/目标存在、不同节点、目标不在源自身子树内。
   */
  function moveRelative(tree, id, targetId, where) {
    var f = find(tree.tree, id);
    var t = find(tree.tree, targetId);
    if (!f || !t || id === targetId) return false;
    // 目标是源自身后代：移动会形成环，拒绝
    if (f.node.type === 'folder' && isDescendant(tree.tree, id, targetId)) return false;

    var fList = f.parent ? f.parent.children : tree.tree;
    var node = fList.splice(f.index, 1)[0];
    var tList = t.parent ? t.parent.children : tree.tree;
    var idx = tList.indexOf(t.node);
    if (idx < 0) { fList.splice(f.index, 0, node); return false; } // 异常回滚
    tList.splice(where === 'before' ? idx : idx + 1, 0, node);
    return true;
  }

  /** 把节点移到根级末尾（拖到列表空白处用） */
  function moveToRoot(tree, id) {
    var f = find(tree.tree, id);
    if (!f) return false;
    if (!f.parent) return false; // 已在根级
    f.parent.children.splice(f.index, 1);
    tree.tree.push(f.node);
    return true;
  }

  PV.tree = {
    newId: newId,
    normalize: normalize,
    find: find,
    count: count,
    collectFolders: collectFolders,
    isDescendant: isDescendant,
    createFolder: createFolder,
    createUrl: createUrl,
    addUrl: addUrl,
    addFolder: addFolder,
    rename: rename,
    remove: remove,
    move: move,
    reorder: reorder,
    moveRelative: moveRelative,
    moveToRoot: moveToRoot
  };
})();
