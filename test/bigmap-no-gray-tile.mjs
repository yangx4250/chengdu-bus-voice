import fs from 'node:fs';
import assert from 'node:assert/strict';
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const fn = (java.match(/private void applyMapBackdrop\(View mapView\) \{[\s\S]*?\n    \}/) || [''])[0];
assert.ok(fn, '缺少地图底色覆盖方法');
assert.ok(/0xFFFCF9F0/.test(fn), '地图底色应使用高德底图米白 #FCF9F0，而不是 SDK 默认灰色');
assert.ok((java.match(/applyMapBackdrop\(mapView\)/g) || []).length >= 2,
  'MapView 创建后和加入容器后都要设置底层地图底色');
assert.ok(/for \(int depth = 0; depth < 2/.test(fn) && /setBackgroundColor\(land\)/.test(fn),
  '只能沿 child 0 找到最底层地图渲染视图并改底色');
assert.ok(!/for \(int i = 0; i < g\.getChildCount\(\); i\+\+\)/.test(fn),
  '不能递归给所有图层染色，否则会把底图盖住');
assert.ok(/com\.amap\.api\.mapcore2d\.b/.test(fn) && /getDeclaredField\("aH"\)/.test(fn),
  '必须改高德 onDraw 清屏用的 aH 静态色，否则瓦片未加载仍会露出灰色');
console.log('PASS 大地图底色：底层视图背景与 onDraw 清屏色都改为底图米白，不再露灰色');
