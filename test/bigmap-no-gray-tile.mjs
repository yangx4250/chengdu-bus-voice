import fs from 'node:fs';
import assert from 'node:assert/strict';
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const fn = (java.match(/private void applyMapBackdrop\(View mapView\) \{[\s\S]*?\n    \}/) || [''])[0];
assert.ok(fn, '缺少地图底色覆盖方法');
assert.ok(/0xFFFCF9F0/.test(fn), '地图底色应使用底图米白 #FCF9F0');
assert.ok((java.match(/applyMapBackdrop\(mapView\)/g) || []).length >= 2,
  'MapView 创建后和加入容器后都要设置底层地图底色');
assert.ok(/mapView\.setBackgroundColor/.test(fn) && /first\.setBackgroundColor/.test(fn),
  '只给 MapView 和最底层子视图兜底色');
assert.ok(!/mapcore2d/.test(java) && !/aH/.test(java) && !/maps2d/.test(java),
  '3D 矢量地图不再使用 2D 栅格 SDK 的清屏色 hack');
console.log('PASS 大地图底色：3D 矢量地图用 GL 自绘底色，宿主保留米白兜底');
