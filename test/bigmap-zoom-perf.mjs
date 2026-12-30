import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');

assert.ok(/map\.moveCamera\(CameraUpdateFactory\.zoomTo\(z\)\)/.test(java) && /map\.stopAnimation\(\)/.test(java),
  '快捷缩放应使用 moveCamera 立即生效，不做动画');
assert.ok(/if \(stationLabelsShown == state\) return;/.test(java),
  '缩放过程中站名显隐未变化时不要每帧遍历全部站名 marker');
assert.ok(/if \(touchActive \|\| cameraMoving\) \{[\s\S]{0,120}pendingData = json;/.test(java),
  '缩放/拖动过程中到达的地图刷新应延后，不能和手势抢 UI 线程');
assert.ok(/schedulePendingDataApply\(\)/.test(java) && /if \(touchActive \|\| cameraMoving \|\| pendingData == null\) return;/.test(java),
  '手势结束后应补上最新地图数据');
assert.ok(/lastRectSig/.test(java) && /rectSig\.equals\(lastRectSig\)/.test(java),
  '原生地图矩形未变化时应跳过重复布局');
assert.ok(/lineMapNativeRectSig/.test(html) && /sig === lineMapNativeRectSig && lineMapNativeVisible/.test(html),
  '网页侧矩形未变化时不要重复调用原生桥');
console.log('PASS 大地图缩放性能：站名不逐帧刷新、缩放期间延后图层刷新、矩形不重复布局、快捷缩放即时响应');
