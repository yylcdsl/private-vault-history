/**
 * backup-test.js —— 加密备份信封的往返/防篡改测试（node 直跑）
 * 运行：node test/backup-test.js
 */
'use strict';

// Node 需显式注入 WebCrypto（新版 node 自带，旧版用 crypto.webcrypto 兜底）
if (!globalThis.crypto || !globalThis.crypto.subtle) {
  globalThis.crypto = require('crypto').webcrypto;
}

require('../shared/crypto.js');
require('../shared/backup.js');
const C = globalThis.PV.crypto;
const B = globalThis.PV.backup;

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  OK  ' + name); }
  else { fail++; console.log('  FAIL ' + name); }
}

(async function main() {
  const vault = {
    bookmarks: {
      v: 2,
      tree: [
        { id: 'f1', type: 'folder', name: '资料', children: [
          { id: 'u1', type: 'url', title: '示例', url: 'https://example.com/secret-page', createdAt: 1 }
        ] },
        { id: 'u2', type: 'url', title: 'Github', url: 'https://github.com', createdAt: 2 }
      ]
    },
    history: [{ url: 'https://private.example/x', title: '私密', visitedAt: 3 }]
  };

  console.log('[1] 导出信封结构');
  const env = await B.create(vault, 'Backup123');
  ok(B.isEncrypted(env), 'isEncrypted 识别自身格式');
  ok(env.fmt === 'pv-backup' && env.v === 3, '格式与版本正确');
  ok(env.kdf.iterations === C.ITERATIONS, '迭代次数写入文件');
  ok(/^[0-9a-f]{32}$/.test(env.kdf.salt), '盐为 16 字节 hex');
  ok(/^[0-9a-f]{24}$/.test(env.cipher.iv), 'IV 为 12 字节 hex');
  const serialized = JSON.stringify(env);
  ok(!serialized.includes('example.com'), '文件中不含网址明文');
  ok(!serialized.includes('Backup123'), '文件中不含密码');

  console.log('[2] 正确密码往返');
  const opened = await B.open(env, 'Backup123');
  ok(opened.bookmarks.tree.length === 2, '收藏结构还原');
  ok(opened.history.length === 1, '历史还原');
  ok(opened.bookmarks.tree[0].children[0].url === 'https://example.com/secret-page', '深层收藏原样还原');

  console.log('[3] 错误密码 / 篡改检测');
  let wrongErr = null;
  try { await B.open(env, 'WrongPass'); } catch (e) { wrongErr = e; }
  ok(!!wrongErr, '错误密码抛错');

  const tampered = JSON.parse(JSON.stringify(env));
  const last = tampered.cipher.data.slice(-2);
  tampered.cipher.data = tampered.cipher.data.slice(0, -2) + (last === '00' ? '01' : '00');
  let tamperErr = null;
  try { await B.open(tampered, 'Backup123'); } catch (e) { tamperErr = e; }
  ok(!!tamperErr, '密文被篡改时抛错（GCM 完整性校验）');

  console.log('[4] 参数与格式防御');
  let fmtErr = null;
  try { await B.open({ bookmarks: [] }, 'x'); } catch (e) { fmtErr = e; }
  ok(!!fmtErr, '非加密备份被拒绝');

  const badIter = JSON.parse(JSON.stringify(env));
  badIter.kdf.iterations = 1;
  let iterErr = null;
  try { await B.open(badIter, 'Backup123'); } catch (e) { iterErr = e; }
  ok(!!iterErr && /密钥参数/.test(iterErr.message), '异常迭代次数被拒绝');

  console.log('[5] 同一数据两次导出：盐与密文均不同');
  const env2 = await B.create(vault, 'Backup123');
  ok(env.kdf.salt !== env2.kdf.salt, '每次导出使用新盐');
  ok(env.cipher.data !== env2.cipher.data, '密文不同（随机 IV）');
  ok((await B.open(env2, 'Backup123')).history.length === 1, '第二份也能解密');

  console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
