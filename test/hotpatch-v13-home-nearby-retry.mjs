import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../tools/hotpatch-v13-home-nearby-retry.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(page.includes('window.__cdBusNearbyRetryV13 = true'), '新页面必须有 v13 标记，避免重复包装桥接');

function setup({ alwaysFail = false } = {}) {
  let seq = 0;
  const real = {};
  let nearbyCalls = 0;
  let failFirst = !alwaysFail;
  const bridge = {
    start(method, payload) {
      const id = 'r' + (++seq);
      if (method === 'nearby') {
        nearbyCalls++;
        real[id] = (alwaysFail || (nearbyCalls === 1 && failFirst))
          ? { state: 'error', error: 'java.net.SocketTimeoutException: timeout' }
          : { state: 'ok', data: { stops: [{ name: '测试站' }] } };
      } else {
        real[id] = { state: 'ok', data: {} };
      }
      return id;
    },
    poll(id) {
      const t = real[id];
      if (!t) return JSON.stringify({ state: 'error', error: '任务不存在' });
      delete real[id];
      return JSON.stringify(t);
    },
  };
  const window = { AndroidBus: bridge, cdbus: true };
  window.window = window;
  const ctx = {
    window, console, JSON, Promise, Date, setInterval: () => 0,
    document: { getElementById: () => null },
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { window, bridge };
}

/* 第一次 nearby 失败 → 补丁内部自动发起第二次，页面只看到 running→ok */
{
  const { window, bridge } = setup();
  const id = window.AndroidBus.start('nearby', JSON.stringify({ lat: 30.65, lng: 104.06 }));
  let out = JSON.parse(window.AndroidBus.poll(id));
  assert.equal(out.state, 'running', '第一次网络失败后应先返回 running 并重试');
  out = JSON.parse(window.AndroidBus.poll(id));
  assert.equal(out.state, 'ok', '第二次重试成功应返回 ok');
  assert.equal(out.data.stops[0].name, '测试站');
}

/* 两次都失败 → 给页面中文错误，不暴露英文异常 */
{
  const { window } = setup({ alwaysFail: true });
  const id = window.AndroidBus.start('nearby', '{}');
  let last = { state: 'running' };
  for (let i = 0; i < 5 && last.state === 'running'; i++) last = JSON.parse(window.AndroidBus.poll(id));
  assert.equal(last.state, 'error');
  assert.ok(/网络不太稳定/.test(last.error), '最终失败也应给中文提示：' + JSON.stringify(last));
}

/* 新页面已有内置重试：补丁必须跳过，不包装 bridge */
{
  const calls = [];
  const bridge = { start: (...a) => { calls.push(a); return 'x'; }, poll: () => '{}' };
  const window = { AndroidBus: bridge, __cdBusNearbyRetryV13: true };
  window.window = window;
  const ctx = { window, console, JSON, Promise, Date, setInterval: () => 0, document: { getElementById: () => null } };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  window.AndroidBus.start('nearby', '{}');
  assert.equal(calls.length, 1, '新页面不应被补丁二次包装');
  assert.equal(calls[0][0], 'nearby');
}

console.log('PASS v13 热更：首页 nearby 网络异常自动重试、中文报错，新页面自动跳过');
