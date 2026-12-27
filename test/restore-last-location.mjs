import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

function boot({ withLast = true } = {}) {
  let seq = 0;
  const tasks = {};
  const nearbyCalls = [];
  const dom = new JSDOM(html, {
    url: 'https://app.local/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
      w.speechSynthesis = undefined;
      w.AndroidBus = {
        backend: () => '', updateVersion: () => JSON.stringify({ name: '3.1.2', code: 303 }),
        navApps: () => JSON.stringify({ apps: [], fallback: true }),
        speechNotificationAudio: () => true, watchNativeSpeech: () => true,
        status: () => '{}', setUiMode: () => {}, watchStatus: () => JSON.stringify({ running: false }),
        start(m, payload) {
          let args = {};
          try { args = JSON.parse(payload || '{}'); } catch (e) {}
          const id = 'r' + (++seq);
          let data;
          if (m === 'location') data = { __error: '定位超时' };
          else if (m === 'city') data = { cityId: '133', city: '绵阳', covered: true };
          else if (m === 'nearby') {
            nearbyCalls.push(args);
            data = { stops: [{ stationId: 's1', name: '绵阳站', distanceMeters: 100, lineNameList: ['1路'], arrivals: [] }] };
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
        w.localStorage.setItem('cdbus.city', JSON.stringify({ cityId: '133', name: '绵阳', manual: true, manualLat: 31.47, manualLng: 104.68 }));
        if (withLast) {
          w.localStorage.setItem('cdbus.lastFix', JSON.stringify({ lat: 31.4675, lng: 104.6796, accuracy: 25, at: Date.now() - 3600000 }));
        }
      } catch (e) {}
    },
  });
  return { w: dom.window, dom, nearbyCalls };
}

/* 定位失败 + 有上次定位 → 保持上次城市（绵阳），不回成都 */
{
  const { w, dom, nearbyCalls } = boot({ withLast: true });
  await new Promise((r) => w.addEventListener('load', r, { once: true }));
  await new Promise((r) => setTimeout(r, 1600));
  const name = String(w.document.getElementById('cityBtnName').textContent || '');
  assert.ok(/绵阳/.test(name), '定位失败应沿用上次城市（绵阳），实际：' + name);
  assert.ok(nearbyCalls.length > 0, '应请求 nearby');
  assert.ok(nearbyCalls.some((c) => String(c.cityId) === '133'), 'nearby 应带上次城市 133：' + JSON.stringify(nearbyCalls));
  dom.window.close();
}

/* 定位失败 + 没有上次定位 → 保留已保存城市，不用默认坐标把城市改回成都 */
{
  const { w, dom } = boot({ withLast: false });
  await new Promise((r) => w.addEventListener('load', r, { once: true }));
  await new Promise((r) => setTimeout(r, 1600));
  const name = String(w.document.getElementById('cityBtnName').textContent || '');
  assert.ok(/绵阳/.test(name), '没有上次定位时应保留已保存城市（绵阳），不能被默认坐标改成成都：' + name);
  dom.window.close();
}

/* 设置页返回 = 回公交首页（设置不是根页面） */
assert.ok(!/ROOT_VIEWS = \{ home: 1, metroPick: 1, metro: 1, diag: 1 \}/.test(html), 'diag 不应再是根页面');
assert.ok(!/var ROOT_VIEWS = \{ home: 1, metroPick: 1, metro: 1 \};/.test(html), 'metro 不应再是平级根页面（它是从线路选择页进的子页）');
assert.ok(/var ROOT_VIEWS = \{ home: 1, metroPick: 1, route: 1 \};/.test(html), 'ROOT_VIEWS 应只含三个平级：首页/轨道线路选择/去哪儿');
assert.ok(/设置页不算根页面/.test(html), '缺少设置页非根页面的说明');
/* 首页取消吸顶：头部随内容滚走，不再有 sticky 与上滑收起动画 */
assert.ok(/#homeTop \{ position: relative;/.test(html), '首页 #homeTop 应改为非吸顶');
assert.ok(!/position:\s*sticky; top: 0; z-index: 18;/.test(html) || !/\#homeTop \{ position: sticky/.test(html), '首页仍有吸顶');
assert.ok(!/bindCityHideOnScroll|city-collapsed/.test(html), '上滑收起动画应已移除');
assert.ok(/\.homehead \.topline \{[^}]*width: 100%; margin-left: 0; margin-right: 0;/.test(html), '顶栏应与卡片同宽左对齐');

/* 源码断言：持久化 + 失败分支 */
assert.ok(/var LAST_FIX_KEY = "cdbus.lastFix"/.test(html), '缺少上次定位缓存键');
assert.ok(/function saveLastFix\(/.test(html) && /function loadLastFix\(/.test(html), '缺少上次定位读写函数');
assert.ok(/function restoreLastLocation\(/.test(html), '缺少定位失败恢复函数');
assert.ok(/saveLastFix\(fix\);/.test(html), '定位成功没有保存位置');
console.log('PASS 定位失败恢复：退出再进入拿不到定位时沿用上次定位与城市，不返回成都');
