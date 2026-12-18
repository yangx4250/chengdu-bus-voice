import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const patch = fs.readFileSync(new URL('../tools/hotpatch-v17-search-expand.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
for (const needle of ['cdbus.lines6.', 'letterNum', 'window.__cdBusSearchExpandV17 = true']) {
  assert.ok(page.includes(needle), '新页面缺少搜索展开修复标记：' + needle);
}

let seq = 0;
const real = {};
const calls = [];
const bridge = {
  start(method, payload) {
    const id = 'r' + (++seq);
    if (method !== 'lines') { real[id] = { state: 'ok', data: {} }; return id; }
    const args = JSON.parse(payload || '{}');
    calls.push(args.key);
    let data = [];
    if (args.key === 'K1') data = [{ lineId: 'K1', name: 'K1线', direction: 0 }];
    else if (args.key === 'K1线') data = [{ lineId: 'K1', name: 'K1线', direction: 0 }];
    else if (args.key === 'K17') data = [{ lineId: 'K17', name: 'K17线', direction: 0 }, { lineId: 'K17', name: 'K17线', direction: 1 }];
    else if (/^K1\d$/.test(args.key)) data = [{ lineId: args.key, name: args.key + '线', direction: 0 }];
    real[id] = { state: 'ok', data };
    return id;
  },
  poll(id) {
    const t = real[id];
    if (!t) return JSON.stringify({ state: 'error', error: '任务不存在' });
    delete real[id];
    return JSON.stringify(t);
  },
};
const stored = new Map([['cdbus.lines5.007.K1', '{"at":1,"list":[]}'], ['other', '1']]);
const window = { AndroidBus: bridge };
window.window = window;
const ctx = {
  window, console, JSON, Promise, Date, setInterval: () => 0,
  localStorage: {
    get length() { return stored.size; },
    key(i) { return Array.from(stored.keys())[i] || null; },
    removeItem(k) { stored.delete(k); },
  },
  document: { getElementById: () => null },
};
vm.createContext(ctx);
vm.runInContext(patch, ctx);
assert.ok(!stored.has('cdbus.lines5.007.K1'), '旧 lines5 缓存要被清掉');
const id = window.AndroidBus.start('lines', JSON.stringify({ key: 'K1', cityId: '007' }));
let res = { state: 'running' };
for (let i = 0; i < 5 && res.state === 'running'; i++) res = JSON.parse(window.AndroidBus.poll(id));
assert.equal(res.state, 'ok');
const names = Array.from(new Set(res.data.map(x => x.name)));
assert.ok(names.includes('K1线'), '应包含 K1线');
assert.ok(names.includes('K17线'), '应包含 K17线（由 K1 展开查询 K17 得到）');
assert.ok(calls.includes('K1线') && calls.includes('K17'), '应实际查询 K1线 与 K10..K19 展开：' + calls.join(','));
assert.equal(new Set(res.data.map(x => x.lineId + '|' + x.direction)).size, res.data.length, '合并结果要按线路+方向去重');
/* 非短号直接透传，不额外展开 */
calls.length = 0;
const id2 = window.AndroidBus.start('lines', JSON.stringify({ key: 'K17' }));
window.AndroidBus.poll(id2);
assert.deepEqual(calls, ['K17'], 'K17 不应被再次展开');
/* 新页面带 marker 时跳过补丁，不再清缓存或包装桥接 */
stored.set('cdbus.lines5.007.K1', 'keep');
const calls2 = [];
const bridge2 = { start: (m, p) => { calls2.push(JSON.parse(p).key); return 'x'; }, poll: () => JSON.stringify({ state: 'ok', data: [] }) };
const window2 = { AndroidBus: bridge2, __cdBusSearchExpandV17: true };
window2.window = window2;
const ctx2 = { window: window2, console, JSON, Promise, Date, setInterval: () => 0, localStorage: { length: 1, key: () => 'cdbus.lines5.007.K1', removeItem() {} }, document: {} };
vm.createContext(ctx2);
vm.runInContext(patch, ctx2);
window2.AndroidBus.start('lines', JSON.stringify({ key: 'K1' }));
assert.deepEqual(calls2, ['K1'], '新页面不应被热更补丁二次包装');
console.log('PASS v17 热更：K1 等字母短号会展开查询，K17/K1线 不再被 8 条上限漏掉');
