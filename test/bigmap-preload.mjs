import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');

assert.ok(/detailMapPreload\(String json\)/.test(bridge) && /preloadDetailMap\(String json\)/.test(main), '缺少原生地图后台预热桥');
const preloadFn = (java.match(/private void preloadOnUi\(String json\) \{[\s\S]*?\n    \}/) || [''])[0];
assert.ok(preloadFn, 'DetailMap 缺少后台预热实现');
assert.ok(/if \(failed \|\| liveRect\) return;/.test(java), '正在使用地图时不能后台预热抢占相机');
assert.ok(/MATCH_PARENT, ViewGroup\.LayoutParams\.MATCH_PARENT/.test(preloadFn) && /host\.setVisibility\(View\.VISIBLE\)/.test(preloadFn),
  '预热时宿主需铺满屏幕并可见（在 WebView 不透明背景下方绘制）');
assert.ok(/if \(token != preloadToken \|\| liveRect\)/.test(java), '用户真正打开地图后要取消预热后续切缩放级别');
assert.ok(/baseZoom - 1f/.test(preloadFn) && /baseZoom - 2f/.test(preloadFn), '预热应顺带加载相邻缩放级别瓦片');
assert.ok(/700\)/.test(preloadFn) && /1400\)/.test(preloadFn), '相邻缩放级别预热间隔要短');
assert.ok(/2800\)/.test(preloadFn) && /mapView\.onPause\(\)/.test(preloadFn) && !/host\.setVisibility\(View\.GONE\)/.test(preloadFn), '预热完成后保留 GL surface 并暂停渲染，打开时无需重建');
assert.ok(/preloadToken\+\+/.test(java), '真正显示地图时要让预热定时任务失效');

assert.ok(/function preloadDetailMap\(fix, force\)/.test(html) && /MapService\.supports\("preload"\)/.test(html) && /MapService\.preload\(/.test(html), '网页缺少后台预热调用（统一走 MapService）');
assert.ok(/function scheduleMapPreload\(fix, force\)/.test(html), '网页缺少预热调度');
assert.ok(/if \(lineMapNativeDisabled \|\| detailMapBigOpen\) return;/.test(html), '大地图打开时不能背景预热');
assert.ok(/scheduleMapPreload\(preG\)/.test(html), '详情页小地图渲染时就要预热线路附近地图');
assert.ok(/scheduleMapPreload\(state\.fix \|\| loadLastFix\(\)\)/.test(html), '首页刷新后要安排预热');
assert.ok(/scheduleMapPreload\(state\.fix \|\| loadLastFix\(\), true\)/.test(html), '回前台要重新预热');
assert.ok(/var savedFix0 = loadLastFix\(\);\s*\n\s*if \(savedFix0\) scheduleMapPreload\(savedFix0\);/.test(html), '启动时先用上次位置预热');
const renderFn = (html.match(/function renderLineMap\(opts\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(renderFn.indexOf('syncLineMapNativeRect();') >= 0 &&
  renderFn.indexOf('syncLineMapNativeRect();') < renderFn.indexOf('lineMapSetNativeBackdrop(true)'),
  '打开大地图时必须先显示原生地图矩形再透明 WebView，避免闪空白');
console.log('PASS 大地图后台预热：启动/回前台加载当前位置及相邻缩放瓦片，打开地图直接用缓存');
