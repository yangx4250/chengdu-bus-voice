import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');

/* 内存：地图位图/线路缓存/GL 资源按需释放 */
assert.ok(/clearStationLabelCache\(boolean recycle\)/.test(java) && /d\.recycle\(\)/.test(java), '站名位图缓存要可回收');
assert.ok(/if \(!lineKey\.equals\(lastLineKey\)\)[\s\S]{0,160}clearStationLabelCache\(true\)/.test(java), '切换线路要释放上一条线站名位图');
assert.ok(/void onLowMemory\(\)/.test(java) && /mapView\.onLowMemory\(\)/.test(java), '低内存回调要交给地图 SDK');
assert.ok(/void onTrimMemory\(final int level\)/.test(java) && /TRIM_MEMORY_MODERATE/.test(java) && /map\.removecache\(\)/.test(java), '内存压力大时要清地图缓存');
assert.ok(/TRIM_MEMORY_UI_HIDDEN/.test(java) && /host\.setVisibility\(View\.GONE\)/.test(java), '退后台时隐藏预热地图宿主');
assert.ok(/public void onLowMemory\(\)/.test(main) && /public void onTrimMemory\(int level\)/.test(main), 'Activity 要把内存回调转给 DetailMap');
assert.ok(/clearStationLabelCache\(true\)/.test(java.slice(java.indexOf('void onDestroy()'))), '销毁地图时回收站名位图');
assert.ok(/function lineMapPathCacheTrim\(\)/.test(html) && /keys\.length <= 6/.test(html) && /lineMapPathCacheTrim\(\);/.test(html), '线路道路几何缓存最多保留 6 条');
assert.ok(/delete lineMapPathLoading\[key\]/.test(html) && !/lineMapPathLoading\[key\] = false/.test(html), '路径加载状态完成后要删除，不长期占表');
assert.ok(/Object\.keys\(dirMatrixCache\)/.test(html) && /mk\.length > 8/.test(html), '切向矩阵缓存最多保留 8 条');

/* 过渡动画车头朝右 */
assert.ok(/\.dl-bus \{[^}]*transform: scaleX\(-1\)/.test(html), '过渡动画车标要水平翻转，车头朝前进方向');
assert.ok(/@keyframes dlBusMove \{[\s\S]{0,220}translateX\(0\) scaleX\(-1\)[\s\S]{0,220}translateX\(162px\) scaleX\(-1\)/.test(html), '移动关键帧保持翻转');
console.log('PASS 内存优化：位图/路径/矩阵缓存受限释放，低内存回调转发；过渡动画车头朝右');
