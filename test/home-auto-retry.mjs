import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const sources = {
  native: fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8'),
};
function boot({ failNearby = false, nearbyCallsBeforeOk = 1 } = {}) {
  let seq = 0, nearbyCalls = 0;
  const tasks = {};
  const intervals = [];
  const dom = new JSDOM(html, {
    url: 'https://app.local/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
      w.speechSynthesis = undefined;
      const realSetInterval = w.setInterval.bind(w);
      w.setInterval = function (fn, ms) { intervals.push(ms); return realSetInterval(fn, ms); };
      w.AndroidBus = {
        backend: () => '', updateVersion: () => JSON.stringify({ name: '3.1.0', code: 301 }),
        location: () => '', navApps: () => JSON.stringify({ apps: [], fallback: true }),
        speechNotificationAudio: () => true, watchNativeSpeech: () => true,
        status: () => '{}', setUiMode: () => {}, watchStatus: () => JSON.stringify({ running: false }),
        city: () => JSON.stringify({ cityId: '007', city: '成都', covered: true }),
        start(m, payload) {
          const id = 't' + (++seq);
          let data;
          if (m === 'location') data = { lat: 30.65, lng: 104.06, accuracy: 20, provider: 'gps', stale: false };
          else if (m === 'city') data = { cityId: '007', city: '成都', covered: true };
          else if (m === 'nearby') {
            nearbyCalls++;
            if (failNearby || nearbyCalls <= nearbyCallsBeforeOk) {
              data = { __error: 'java.net.SocketTimeoutException: timeout' };
            } else {
              data = { stops: [{ stationId: 's1', name: '测试站', distanceMeters: 100, lineNameList: ['1路'], arrivals: [] }] };
            }
          } else if (m === 'nearbyPhysical') data = { stops: [] };
          else data = {};
          tasks[id] = { data };
          return id;
        },
        poll(id) {
          const t = tasks[id];
          if (!t) return JSON.stringify({ state: 'error', error: '任务不存在' });
          delete tasks[id];
          if (t.data && t.data.__error) return JSON.stringify({ state: 'error', error: t.data.__error });
          return JSON.stringify({ state: 'ok', data: t.data || {} });
        },
      };
      try {
        w.localStorage.setItem('cdbus.eula.seen', '1');
        w.localStorage.setItem('cdbus.guide.seen.v3', '1');
      } catch (e) {}
    },
  });
  return { w: dom.window, dom, intervals };
}

/* 1) 第一次 nearby 网络超时 → 页面自动重试成功，不应显示英文异常 */
{
  const { w, dom } = boot({ nearbyCallsBeforeOk: 1 });
  await new Promise(r => w.addEventListener('load', r, { once: true }));
  await new Promise(r => setTimeout(r, 1200));
  const list = String(w.document.getElementById('list').innerHTML || '');
  assert.ok(list.includes('测试站'), 'nearby 首次失败后应自动重试并显示附近站点，实际：' + list.slice(0, 120));
  assert.ok(!/SocketTimeout|java\.net|timeout/i.test(list), '不应把英文网络异常直接显示到首页：' + list.slice(0, 120));
  dom.window.close();
}

/* 2) 两次都失败 → 显示中文提示，且首页自动刷新定时器仍会启动 */
{
  const { w, dom, intervals } = boot({ failNearby: true });
  await new Promise(r => w.addEventListener('load', r, { once: true }));
  await new Promise(r => setTimeout(r, 1400));
  const list = String(w.document.getElementById('list').innerHTML || '');
  assert.ok(list.includes('网络不太稳定'), '全部失败应显示中文网络提示，实际：' + list.slice(0, 160));
  assert.ok(!/SocketTimeout|java\.net/i.test(list), '全部失败也不应暴露英文异常');
  assert.ok(intervals.includes(15000), '首次获取失败后仍应启动 15 秒首页自动刷新：' + intervals.join(','));
  dom.window.close();
}

/* 3) 原生客户端对 IOException 也要重试（首页偶发超时的根因之一） */
assert.ok(/import java\.io\.IOException;/.test(sources.native), '缺少 IOException 导入');
assert.ok(/catch \(IOException e\)/.test(sources.native), '原生客户端未捕获 IOException 重试');
assert.ok(/for \(int attempt = 0; attempt <= RETRIES/.test(sources.native), '原生重试循环丢失');
assert.ok(/rpcNearbyWithRetry/.test(html) && /friendlyErrorText/.test(html), '页面重试/错误文案函数丢失');
assert.ok(/__cdBusNearbyRetryV13 = true/.test(html), '页面需要 v13 标记，避免热更好重复包装 nearby');
console.log('PASS 首页自动获取站点：网络异常会自动重试、中文提示、失败后仍启动定时刷新');
