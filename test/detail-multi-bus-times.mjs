import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const dom = new JSDOM(html, {
  url: 'https://app.local/',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  beforeParse(w) {
    w.matchMedia = () => ({
      matches: false, addEventListener() {}, removeEventListener() {},
      addListener() {}, removeListener() {},
    });
    w.speechSynthesis = undefined;
    let seq = 0;
    const tasks = {};
    w.AndroidBus = {
      backend: () => '',
      updateVersion: () => JSON.stringify({ name: '3.1.0', code: 301 }),
      start: m => {
        const id = 't' + (++seq);
        tasks[id] = { state: 'ok', data: routes(m) };
        return id;
      },
      poll: id => JSON.stringify(tasks[id] || { state: 'running' }),
      location: () => '30.65,104.06',
      navApps: () => JSON.stringify({ apps: [], fallback: true }),
      speechNotificationAudio: () => true,
      watchNativeSpeech: () => true,
      status: () => '{}',
      setUiMode: () => {},
      watchStatus: () => JSON.stringify({ running: false }),
      city: () => JSON.stringify({ cityId: '007', city: '成都', covered: true }),
    };
    function routes(m) {
      if (m === 'citytable') return [];
      if (m === 'city') return { cityId: '007', city: '成都', covered: true };
      return [];
    }
    try {
      w.localStorage.setItem('cdbus.eula.seen', '1');
      w.localStorage.setItem('cdbus.guide.seen.v3', '1');
    } catch (e) {}
  },
});
const w = dom.window;
const fail = [];
try {
  await new Promise(r => w.addEventListener('load', r, { once: true }));
  const stations = [
    { order: 20, name: '大林西', lat: 30.6, lng: 104.1 },
    { order: 21, name: '招呼站', lat: 30.61, lng: 104.1 },
    { order: 22, name: '龙溪村委会', lat: 30.62, lng: 104.1 },
    { order: 23, name: '招呼站', lat: 30.63, lng: 104.1 },
  ];
  const buses = [
    /* 最近那辆：到 22 站只有 130 米 / 30 秒 */
    { busId: 'P8266', plate: 'P8266', order: 22,
      times: [{ order: 22, etaSeconds: 30, distanceMeters: 130, passed: false }] },
    /* 后面两辆：到 22 站分别还有 20 分、40 分 */
    { busId: 'P8261', plate: 'P8261', order: 13,
      times: [{ order: 22, etaSeconds: 1200, distanceMeters: -1, passed: false }] },
    { busId: 'P8204', plate: 'P8204', order: 7,
      times: [{ order: 22, etaSeconds: 2400, distanceMeters: -1, passed: false }] },
    /* 已经开过本站的车不应再显示时间 */
    { busId: 'OLD', plate: 'OLD', order: 23,
      times: [{ order: 22, etaSeconds: null, distanceMeters: -1, passed: true }] },
  ];
  w.cdBusSetLineView({ lineId: 'test', name: 'P36路', stations, buses });
  const station = stations[2];
  assert.equal(typeof w.cdBusChipWhenMore, 'function', '页面应导出 chipWhenMore 供测试');
  const more = Array.from(w.cdBusChipWhenMore(station));
  assert.deepEqual(more, ['20分', '40分'],
    '后面两辆车的时间应显示出来（按到站先后排序），已过站的车不显示');
  assert.ok(!more.includes('30秒内'), '最近那辆不应重复出现在后面车辆里');

  /* 渲染路径要真的把后面车辆时间填进 .cmore 行 */
  assert.ok(/fillWhenNode\(whenEl, chipWhenPartsNow\.text, chipWhenPartsNow\.more\)/.test(html),
    '新建站名芯片要传入后续车辆时间');
  assert.ok(/fillWhenNode\(whenNode, whenParts\.text, whenParts\.more\)/.test(html),
    '增量刷新也要传入后续车辆时间');
  assert.ok(/\.chips\.vertical \.chip \.cwhen \.cmore \{/.test(html), '缺少后续车辆时间样式');
  assert.ok(/\.chips\.vertical \.chip \.cwhen \.cmore \.cmrow \{/.test(html), '后续车辆时间应每辆一行');
  assert.ok(/color: var\(--err\)/.test(html), '后续车辆时间应与到站时间同色');
  assert.ok(/window\.__cdBusChipWhenMoreRows = true/.test(html), '新页面应带 .cmrow 标记供热更跳过');
} catch (e) {
  fail.push(e.message || String(e));
} finally {
  dom.window.close();
}
if (fail.length) {
  console.error(fail.join('\n'));
  process.exit(1);
}
console.log('PASS 详情页站名条：每站显示最近车辆 + 后面车辆的时间（最多 3 辆）');
