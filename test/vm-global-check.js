const vm = require('vm');
const fs = require('fs');
const crypto = require('node:crypto').webcrypto;
const ctx = vm.createContext({
  console, TextEncoder, TextDecoder, Uint8Array,
  crypto,
  Promise, JSON, Date, Math, setTimeout
});
try {
  vm.runInContext(fs.readFileSync('D:/workspace/private-vault-history/shared/crypto.js', 'utf8'), ctx);
  console.log('[vm] crypto.js 按全局脚本执行: OK, PV.crypto 存在:', !!vm.runInContext('globalThis.PV.crypto', ctx));
} catch (e) {
  console.error('[vm] crypto.js 按全局脚本执行失败:', e.name, '-', e.message);
}
try {
  vm.runInContext(fs.readFileSync('D:/workspace/private-vault-history/shared/store.js', 'utf8'), ctx);
  console.log('[vm] store.js 按全局脚本执行: OK, PV.store 存在:', !!vm.runInContext('globalThis.PV.store', ctx));
} catch (e) {
  console.error('[vm] store.js 按全局脚本执行失败:', e.name, '-', e.message);
}
