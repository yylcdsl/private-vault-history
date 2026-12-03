/**
 * tree-test.js —— 树形收藏数据结构与操作的冒烟测试（node 直跑）
 * 运行：node test/tree-test.js
 */
'use strict';

// 模拟浏览器全局：tree.js 会自动挂 globalThis.PV
require('../shared/tree.js');
const T = globalThis.PV.tree;

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  OK  ' + name); }
  else { fail++; console.log('  FAIL ' + name); }
}
function eq(a, b, name) { ok(a === b, name + ' (got ' + JSON.stringify(a) + ')'); }

/* ---- 1. 旧数组迁移 ---- */
console.log('[1] 旧版扁平数组 -> v2 树');
{
  const bm = T.normalize([{ id: 'a', title: 'A', url: 'https://a.com', createdAt: 1 }]);
  ok(Array.isArray(bm.tree) && bm.tree.length === 1, '迁移为 tree 数组');
  ok(bm.tree[0].type === 'url' && bm.tree[0].url === 'https://a.com', '元素转 url 节点');
  const empty = T.normalize(null);
  ok(Array.isArray(empty.tree) && empty.tree.length === 0, '异常输入 -> 空树');
  const v2 = T.normalize({ v: 2, tree: [] });
  ok(v2.v === 2, 'v2 对象原样通过');
}

/* ---- 2. 新建文件夹/网址 ---- */
console.log('[2] 创建');
{
  const tree = { v: 2, tree: [] };
  const f1 = T.addFolder(tree, null, '工作');
  const f2 = T.addFolder(tree, f1.id, '项目A');
  const u = T.createUrl('百度', 'https://baidu.com');
  T.addUrl(tree, f2.id, u);
  eq(tree.tree.length, 1, '根级只有 1 个文件夹');
  eq(tree.tree[0].children.length, 1, '工作 下有 1 个子文件夹');
  eq(tree.tree[0].children[0].children.length, 1, '项目A 下有 1 个网址');
  eq(tree.tree[0].children[0].children[0].url, 'https://baidu.com', '网址内容正确');
  const rootU = T.createUrl('Github', 'https://github.com');
  T.addUrl(tree, null, rootU);
  eq(tree.tree.length, 2, '根级添加网址成功');
}

/* ---- 3. find / count ---- */
console.log('[3] 查找与统计');
{
  const tree = { v: 2, tree: [] };
  const f = T.addFolder(tree, null, 'A');
  const sub = T.addFolder(tree, f.id, 'B');
  T.addUrl(tree, sub.id, T.createUrl('X', 'https://x.com'));
  const fFound = T.find(tree.tree, sub.id);
  ok(fFound && fFound.node.name === 'B' && fFound.parent.id === f.id, 'find 找到子节点与父节点');
  eq(T.count(tree.tree), 3, 'count 统计节点总数（2 文件夹 + 1 网址）');
  const nf = T.find(tree.tree, 'nope');
  ok(nf === null, '找不到返回 null');
}

/* ---- 4. 重命名 ---- */
console.log('[4] 重命名');
{
  const tree = { v: 2, tree: [] };
  const f = T.addFolder(tree, null, '旧名');
  const u = T.createUrl('旧标题', 'https://u.com');
  T.addUrl(tree, null, u);
  T.rename(tree, f.id, '新名');
  T.rename(tree, u.id, '新标题');
  eq(tree.tree[0].name, '新名', '文件夹改名');
  eq(tree.tree[1].title, '新标题', '网址改名');
}

/* ---- 5. 删除（含子树） ---- */
console.log('[5] 删除');
{
  const tree = { v: 2, tree: [] };
  const f = T.addFolder(tree, null, 'F');
  T.addUrl(tree, f.id, T.createUrl('u1', 'https://u1.com'));
  T.addUrl(tree, f.id, T.createUrl('u2', 'https://u2.com'));
  T.addFolder(tree, f.id, '子文件夹');
  T.remove(tree, f.id);
  eq(tree.tree.length, 0, '删除文件夹连同整个子树');
  T.addUrl(tree, null, T.createUrl('keep', 'https://k.com'));
  T.remove(tree, tree.tree[0].id);
  eq(tree.tree.length, 0, '删除根级网址');
}

/* ---- 6. 移动 ---- */
console.log('[6] 移动');
{
  const tree = { v: 2, tree: [] };
  const root1 = T.addFolder(tree, null, 'R1');
  const root2 = T.addFolder(tree, null, 'R2');
  const f1 = T.addFolder(tree, root1.id, 'F1');
  const u = T.createUrl('百度', 'https://baidu.com');
  T.addUrl(tree, root1.id, u);

  // 网址 root1 -> F1
  ok(T.move(tree, u.id, f1.id), '移动网址到子文件夹');
  eq(root1.children.length, 1, '源文件夹不再含该网址');
  eq(f1.children.length, 1, '目标文件夹含该网址');

  // F1 -> R2
  ok(T.move(tree, f1.id, root2.id), '移动文件夹到另一个根文件夹');
  eq(root2.children.length, 1, '目标根含 F1');

  // 禁：F1 移到自身
  ok(!T.move(tree, f1.id, f1.id), '禁止移到自身');
  // 禁：R2 移到其子 F1
  ok(!T.move(tree, root2.id, f1.id), '禁止移到后代');
  // 移到根
  ok(T.move(tree, f1.id, null), '移到根级');
  eq(tree.tree.length, 3, '根级现有 3 个节点');
}

/* ---- 7. collectFolders 排除自身及其子树 ---- */
console.log('[7] 移动目标收集');
{
  const tree = { v: 2, tree: [] };
  const a = T.addFolder(tree, null, 'A');
  const b = T.addFolder(tree, a.id, 'B');
  const c = T.addFolder(tree, b.id, 'C');
  const out = T.collectFolders(tree.tree, 0, [], b.id);
  eq(out.length, 1, '排除自身 B 及其后代 C');
  ok(out[0].id === a.id && out[0].depth === 0, '仅保留 A，深度 0');
  const out2 = T.collectFolders(tree.tree, 0, [], a.id);
  eq(out2.length, 0, '排除 A 时其后代 B/C 一并排除');
  const out3 = T.collectFolders(tree.tree, 0, [], c.id);
  eq(out3.length, 2, '排除 C 保留 A/B');
  ok(out3[0].name === 'A' && out3[0].depth === 0 && out3[1].name === 'B' && out3[1].depth === 1, '深度标记正确');
}

/* ---- 8. 同级重排 reorder ---- */
console.log('[8] 同级重排');
{
  const tree = { v: 2, tree: [] };
  const u1 = T.createUrl('u1', 'https://1.com');
  const u2 = T.createUrl('u2', 'https://2.com');
  const u3 = T.createUrl('u3', 'https://3.com');
  T.addUrl(tree, null, u1); T.addUrl(tree, null, u2); T.addUrl(tree, null, u3);

  // u1 插到 u3 之前 -> u2, u1, u3
  ok(T.reorder(tree, u1.id, u3.id, 'before'), 'before 重排成功');
  eq(tree.tree.map((n) => n.id).join(','), [u2.id, u1.id, u3.id].join(','), '顺序变为 u2,u1,u3');

  // u3 插到 u2 之后
  ok(T.reorder(tree, u3.id, u2.id, 'after'), 'after 重排成功');
  eq(tree.tree[0].id, u2.id, 'u2 仍在首位');

  // 非同父级：应拒绝（跨文件夹走 move）
  const f = T.addFolder(tree, null, 'F');
  const x = T.createUrl('x', 'https://x.com');
  T.addUrl(tree, f.id, x);
  ok(!T.reorder(tree, x.id, u2.id, 'before'), '跨父级重排被拒');

  // 拖到自身：拒绝
  ok(!T.reorder(tree, u2.id, u2.id, 'before'), '拖到自身被拒');
}

/* ---- 9. 跨层级落位 moveRelative / 移到根级 ---- */
console.log('[9] 跨层级落位（拖出文件夹）');
{
  const tree = { v: 2, tree: [] };
  const A = T.addFolder(tree, null, 'A');
  const B = T.addFolder(tree, A.id, 'B');          // 嵌套在 A 内
  const u1 = T.createUrl('u1', 'https://1.com');
  T.addUrl(tree, A.id, u1);
  const R = T.addFolder(tree, null, 'R');          // 另一个根级文件夹

  // B 拖到根级 R 之前：应从 A 移出，成为根级节点
  ok(T.moveRelative(tree, B.id, R.id, 'before'), '嵌套文件夹拖到根级行之前');
  eq(tree.tree.map((n) => n.id).join(','), [A.id, B.id, R.id].join(','), 'B 已成为根级且在 R 之前');
  eq(A.children.length, 1, 'A 内只剩 u1');

  // 再拖入 A 内 u1 之后：应回到 A 内
  ok(T.moveRelative(tree, B.id, u1.id, 'after'), '根级文件夹拖回文件夹内');
  eq(A.children[A.children.length - 1].id, B.id, 'B 回到 A 末尾');

  // 禁：拖到自身后代（A 拖到 B 的位置，B 在 A 内）
  ok(!T.moveRelative(tree, A.id, B.id, 'before'), '禁止拖到自身后代之前');
  ok(!T.moveRelative(tree, A.id, B.id, 'after'), '禁止拖到自身后代之后');

  // 禁：拖到自身
  ok(!T.moveRelative(tree, B.id, B.id, 'before'), '禁止拖到自身');

  // moveToRoot：移到根级末尾
  ok(T.moveToRoot(tree, B.id), '移到根级末尾成功');
  eq(tree.tree[tree.tree.length - 1].id, B.id, 'B 位于根级末尾');
  ok(!T.moveToRoot(tree, B.id), '已在根级时返回 false');
}

/* ---- 10. URL 归一化与收藏唯一 ---- */
console.log('[10] URL 归一化 / 唯一性 / 去重');
{
  // 归一化：去 #片段、统一大小写、去掉根斜杠、保留 query
  eq(T.normalizeUrl('HTTPS://Example.COM/#top'), 'https://example.com', '小写化 + 去 #片段 + 去根斜杠');
  eq(T.normalizeUrl('https://a.com/p/?x=1#f'), 'https://a.com/p/?x=1', '保留 query，去 hash');
  eq(T.normalizeUrl('  https://b.com/x/  '), 'https://b.com/x/', '去首尾空白，非根路径斜杠保留');
  eq(T.normalizeUrl(''), '', '空串 -> 空');
}

{
  const tree = { v: 2, tree: [] };
  const f = T.addFolder(tree, null, '资料');
  const u1 = T.createUrl('示例', 'https://example.com/');
  const r1 = T.addUrlUnique(tree, f.id, u1);
  ok(r1.added === true, '首次收藏成功');
  eq(tree.tree[0].children.length, 1, '落在指定文件夹内');

  // 变体 URL（大写主机、带 hash、末尾多斜杠）应判定为同一条
  const r2 = T.addUrlUnique(tree, null, T.createUrl('示例2', 'HTTPS://EXAMPLE.COM/#x'));
  ok(r2.added === false, '同一网址的不同写法不重复入库');
  eq(r2.existingParentId, f.id, '返回已有条目所在文件夹');
  eq(tree.tree[0].children.length, 1, '树内仍只有 1 条');
  eq(tree.tree.length, 1, '根级没有被塞进新条目');

  const dup = T.findUrl(tree, 'https://example.com');
  ok(dup && dup.node.id === r2.existing.id, 'findUrl 能定位已有条目');

  ok(T.addUrlUnique(tree, null, T.createUrl('另一站', 'https://other.com')).added === true, '不同网址可正常添加');
}

{
  // dedupe：先序保留第一条，返回删除条数；文件夹结构不受影响
  const tree = { v: 2, tree: [] };
  const A = T.addFolder(tree, null, 'A');
  const B = T.addFolder(tree, null, 'B');
  tree.tree.push(T.createUrl('根级 1', 'https://dup.com'));
  T.addUrl(tree, A.id, T.createUrl('A 内', 'https://dup.com/'));
  T.addUrl(tree, B.id, T.createUrl('B 内', 'https://dup.com#h'));
  T.addUrl(tree, B.id, T.createUrl('B 唯一', 'https://unique.com'));
  const removed = T.dedupe(tree);
  eq(removed, 2, '删掉 2 条后出现的重复');
  eq(tree.tree.length, 3, '根级剩 2 个文件夹 + 1 条网址');
  eq(A.children.length, 0, 'A 内重复项被移除');
  eq(B.children.length, 1, 'B 内只保留非重复的那条');
  eq(B.children[0].url, 'https://unique.com', '保留的是非重复项');
  eq(T.dedupe(tree), 0, '再次去重无变化');
}

console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
