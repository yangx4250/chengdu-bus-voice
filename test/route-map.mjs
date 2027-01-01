import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 去哪儿页：旧规划界面全部隐藏，页面只显示地图容器 */
assert.ok(/<div id="route" class="hidden">\s*<div id="routeMap"><\/div>/.test(html), '去哪儿页顶层只应保留 #routeMap');
const routeBlock = html.slice(html.indexOf('<div id="route" class="hidden">'), html.indexOf('<div id="searchPage"'));
assert.ok(/id="routeLegacy" class="hidden" style="display:none"/.test(routeBlock), '旧去哪儿 DOM 必须隐藏保留，不可显示');
assert.ok(/#routeMap \{ position: absolute; inset: 0;/.test(html), '去哪儿地图应铺满页面');

/* 地图走原生 3D 矢量（MapService），2D 瓦片实现已删除 */
assert.ok(/function routeMapOnShow\(\)/.test(html) && /name === "route" && typeof routeMapOnShow === "function"\) routeMapOnShow\(\)/.test(html),
  '切到去哪儿时应初始化地图');
assert.ok(/function routeMapSyncNative\(forceData\)[\s\S]{0,2600}MapService\.rect\(rect\)[\s\S]{0,1800}MapService\.data\(\{/.test(html) &&
  /navMode: true[\s\S]{0,420}path: routePath[\s\S]{0,420}dest: routeDest/.test(html) &&
  /MapService\.backdrop\(true\)/.test(html),
  '去哪儿地图必须经 MapService 调用原生 3D 矢量地图');
assert.ok(!/rtm-tile|rtm-tiles|routeMapRender|routeMapPan\(|routeMapZoomBy\(/.test(html),
  '去哪儿页的 2D 瓦片地图代码应已删除');
assert.ok(/html\.dmap-native #route, html\.dmap-native #routeMap \{ background: transparent !important; \}/.test(html),
  '原生地图模式下页面和占位容器必须透明');

/* 底部卡片：搜索目的地 + 常用地点（家/公司）+ 历史目的地；可下滑收起 */
for (const text of ['搜索目的地', '常用地点', '家', '公司', '去添加']) {
  assert.ok(routeBlock.includes(text), '去哪儿底部卡片缺少文案：' + text);
}
assert.ok(/id="routeSearchBox"/.test(routeBlock) && /id="routeSheetBody"/.test(routeBlock), '缺少搜索框或卡片主体');
assert.ok(!/历史目的地/.test(routeBlock) && !/鼓楼国际/.test(routeBlock), '历史目的地卡片已去掉');
assert.ok(/#routeSheet\.collapsed #routeSheetBody \{ max-height: 0;/.test(html), '卡片收起后应隐藏主体只保留搜索框');
assert.ok(/bottom: max\(calc\(var\(--tabbar-reserve, 96px\) \+ 12px\), calc\(112px \+ env\(safe-area-inset-bottom, 0px\)\)\)/.test(html),
  '收起后搜索框必须位于底栏上方，不能被底栏盖住');
assert.ok(/#routeSheetBody \{[^}]*transition: max-height \.36s cubic-bezier/.test(html) &&
  /#routeSheetBody \{[^}]*transform: translateY\(0\)/.test(html),
  '卡片收起/展开应有高度、位移、透明度过渡动画');
assert.ok(/function routeSheetSetCollapsed\(on\)/.test(html) && /dy > 46 && !routeSheetState\.collapsed/.test(html) && /dy < -30 && routeSheetState\.collapsed/.test(html),
  '底部卡片应支持下滑收起、上滑/点击搜索框展开');

const vc = new VirtualConsole();
const errors = [];
vc.on('jsdomError', (e) => { if (!/scrollTo/.test(e.message)) errors.push(e.message); });
const calls = [];
const dom = new JSDOM(html, {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://local/', virtualConsole: vc,
  beforeParse(w) {
    w.AndroidBus = {
      start() { return 't0'; }, poll() { return '{"state":"error","error":"offline"}'; },
      status() { return '{}'; }, backend() { return 'none'; },
      setView() {}, note() {}, speak() {}, navApps() { return '{"apps":[]}'; },
      mapCall(action, payload) { calls.push([action, payload]); },
    };
  },
});
try {
  await new Promise((r) => setTimeout(r, 300));
  const w = dom.window, d = w.document;
  const map = d.getElementById('routeMap');
  map.getBoundingClientRect = () => ({ left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844 });
  let sheetTop = 500;
  const sheet = d.getElementById('routeSheet');
  sheet.getBoundingClientRect = () => ({ left: 12, top: sheetTop, right: 378, bottom: sheetTop + 330, width: 366, height: 330 });

  d.getElementById('tabRoute').click();
  await new Promise((r) => setTimeout(r, 150));
  const route = d.getElementById('route');
  assert.equal(route.classList.contains('hidden'), false, '点击底栏去哪儿应进入地图页');
  assert.equal(d.getElementById('routeLegacy').style.display, 'none', '旧规划界面不可显示');
  assert.equal(map.querySelectorAll('.rtm-tile').length, 0, '去哪儿页不应再渲染 2D 瓦片');
  assert.equal(d.documentElement.classList.contains('dmap-native'), true, '原生地图模式下 html 应加 dmap-native');

  const rectCall = [...calls].reverse().find((c) => c[0] === 'rect');
  assert.ok(rectCall, '打开去哪儿页应把地图区域传给原生地图');
  const rect = JSON.parse(rectCall[1]);
  assert.equal(rect.fullscreen, true, '去哪儿原生地图要铺满全屏');
  assert.equal(rect.interactive, true, '去哪儿原生地图要可交互');
  assert.equal(rect.touchBottom, 500, '触控区应避开底部卡片');
  const dataCall = [...calls].reverse().find((c) => c[0] === 'data');
  assert.ok(dataCall, '打开去哪儿页应把地图数据传给原生 3D 地图');
  const data = JSON.parse(dataCall[1]);
  assert.equal(data.navMode, true, '原生地图应走 3D 导航地图渲染分支');
  assert.equal(Array.isArray(data.path) && data.path.length, 0, '去哪儿地图不应带路线');
  assert.ok(isFinite(data.center.lat) && isFinite(data.center.lng), '应传地图中心点');
  assert.ok([...calls].some((c) => c[0] === 'backdrop' && c[1] === '1'), '应让 WebView 透明露出原生 3D 地图');

  assert.ok(sheet && !sheet.classList.contains('collapsed'), '进入去哪儿页底部卡片默认展开');
  const touchEv = (type, y) => {
    const ev = new w.Event(type, { bubbles: true, cancelable: true });
    ev.touches = y === null ? [] : [{ clientX: 100, clientY: y }];
    sheet.dispatchEvent(ev);
  };
  sheetTop = 700;
  touchEv('touchstart', 300);
  touchEv('touchmove', 420);
  touchEv('touchend', null);
  assert.equal(sheet.classList.contains('collapsed'), true, '在卡片上下滑后应收起，只保留搜索框');
  const rectAfterCollapse = JSON.parse([...calls].reverse().find((c) => c[0] === 'rect')[1]);
  assert.equal(rectAfterCollapse.touchBottom, 700, '卡片收起后原生地图触控区应恢复到底部');
  sheetTop = 500;
  d.getElementById('routeSearchBox').click();
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false,
    '点击搜索框应跳转到新的搜索页');
  assert.equal(d.getElementById('routePlacePickerInput').value, '', '新的搜索页输入框应为空白');
  assert.equal(String(d.getElementById('routePlacePickerResults').innerHTML || '').trim(), '',
    '新的搜索页结果区应为空白');
  const pickRect = [...calls].reverse().find((c) => c[0] === 'rect');
  assert.ok(pickRect && JSON.parse(pickRect[1]).interactive === false,
    '搜索/覆盖页打开时要关闭原生地图触控代理，避免截走搜索框点击');
  assert.equal(errors.length, 0, '去哪儿地图初始化不应抛错：' + errors.join('; '));
  console.log('PASS 去哪儿页使用原生 3D 矢量地图（MapService），无 2D 瓦片；底部卡片可下滑隐藏只留搜索框');
} finally {
  dom.window.close();
}
