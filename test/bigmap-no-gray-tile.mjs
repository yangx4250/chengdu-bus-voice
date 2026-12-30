import fs from 'node:fs';
import assert from 'node:assert/strict';
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
assert.ok(/private void applyMapBackdrop\(View v\)/.test(java), '缺少地图底色覆盖方法');
assert.ok(/0xFFFCF9F0/.test(java), '地图底色应使用高德底图米白 #FCF9F0，而不是 SDK 默认灰色');
assert.ok((java.match(/applyMapBackdrop\(mapView\)/g) || []).length >= 2,
  'MapView 创建后和加入容器后都要覆盖内部视图底色');
assert.ok(/if \(v instanceof android\.view\.ViewGroup\)/.test(java), '需要递归覆盖 MapView 内部渲染视图');
console.log('PASS 大地图底色：内部地图视图改为底图米白，瓦片加载间隙不再露出灰色方格');
