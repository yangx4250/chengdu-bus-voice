import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 天津/武汉：整张线路图，双指缩放、单指拖动；成都走列表与实时，不受影响。 */
assert.ok(/#mpMap \{/.test(html), '缺少 #mpMap 容器样式');
assert.ok(/touch-action: none/.test(html), '线路图必须禁止默认滚动以支持双指缩放');
assert.ok(/function showMetroNetworkMap\(/.test(html), '缺少整张线路图渲染函数');
assert.ok(/function hideMetroNetworkMap\(/.test(html), '缺少线路图隐藏函数');
assert.ok(/function bindMetroNetworkMapGestures\(/.test(html), '缺少双指缩放手势绑定');
assert.ok(/addEventListener\("pointerdown", down\)/.test(html), '缺少 pointer 手势');
/* 只保留 pointer 事件：pointer + touch 双绑定会让手指移动被计算两次（乱跳）。 */
assert.ok(/function applyMetroNetworkMapTransform\(/.test(html), '缺少 transform 应用函数');
assert.ok(/function clampMetroNetworkMap\(/.test(html), '缺少缩放范围限制');
/* 缩放范围必须跟着「整图适配比例」动态计算，不能硬编码 0.6~6：
   官方整图适配后初始 scale 只有 0.1~0.2，硬编码下限会让第一次触摸跳变。 */
assert.ok(/function metroScaleLimits\(/.test(html), '缺少动态缩放范围函数');
assert.ok(/fit \* 20/.test(html), '缩放上限应随适配比例缩放');
assert.ok(/metroMapSize\.fit = fitAll/.test(html), '适配时应记录整图 fit 比例');
/* 初始视图不能直接缩到整图（整图 fit 只有 0.13，站名 1.7px 看不清），
   要按「站名可读」定比例，并把视野落在站点密度中心。 */
assert.ok(/var readable = 7 \/ 12/.test(html), '初始比例应按站名可读计算');
assert.ok(/metroMapSize\.cx/.test(html) && /metroMapSize\.cy/.test(html), '初始视野应对准站点密度中心');
/* 缩放公式必须是「赋值」而不是「+=」累加，否则每次缩放都会累积偏移（漂移）。 */
assert.ok(!/metroMapTransform\.x \+= .*metroMapTransform\.scale \/ old/.test(html), '按钮/双指缩放不得用 += 累加位移');
assert.ok(/metroMapPinch\.x0/.test(html), '双指缩放应记录起始位移，避免逐帧累加漂移');

/* 成都不得走线路图 */
assert.ok(/function metroMapDefaultWanted\(\)/.test(html), '缺少地铁图默认开关（津武默认图）');
assert.ok(/metroCity === "hf"\) return window.HEFEI_METRO_OFFICIAL \|\| null/.test(html) &&
  /metroCity === "cd"\) return window.CHENGDU_METRO_OFFICIAL \|\| null/.test(html),
  '成都/合肥应接入官方图数据');
assert.ok(/<script src="metro-chengdu-official\.js"><\/script>/.test(html) &&
  /<script src="metro-hefei-official\.js"><\/script>/.test(html), '缺少成都/合肥官方图脚本');
assert.ok(/id="mpMapToggle"/.test(html) && /function updateMetroMapToggle/.test(html) &&
  /var metroMapWanted/.test(html), '缺少右上角「地铁图/线路列表」切换按钮');
assert.ok(/metroNameLoose/.test(html), '站点详情缺少宽松站名匹配');
assert.ok(/showMetroNetworkMap\(\);\s*return;/.test(html), '线路图分支应提前返回');
assert.ok(/hideMetroNetworkMap\(\);\s*box\.classList\.remove\("hidden"\)/.test(html), '切回成都应恢复线路列表');

/* 图例（和高德一样：地图右上角「图例」按钮，点开列出各线颜色） */
assert.ok(/#mpMapWrap \{ position: relative; \}/.test(html), '图例锚点容器 #mpMapWrap 缺少 position:relative');
assert.ok(/<div id="mpMapWrap">[\s\S]*?<div id="mpMap" class="hidden"><\/div>[\s\S]*?<button id="mpLegendBtn"/.test(html),
  '图例按钮必须和 #mpMap 同在 #mpMapWrap 内（否则会被 sticky 顶栏盖住）');
assert.ok(/function renderMetroMapLegend\(/.test(html), '缺少图例渲染函数');
assert.ok(/renderMetroMapLegend\(off\);/.test(html), '线路图构建时没有渲染图例');
assert.ok(/box\.classList\.toggle\("hidden"\)/.test(html), '图例按钮没有切换面板');
assert.ok(/mpLegendClose/.test(html) && /\$\("mpLegendClose"\)/.test(html), '图例面板缺少关闭按钮');
assert.ok(/mplegend-swatch/.test(html), '图例行缺少颜色条样式');

/* 数据与缩放按钮 */
assert.ok(/<div id="mpMap" class="hidden"><\/div>/.test(html), '缺少线路图容器');
assert.ok(/<div id="mpMapInfo"/.test(html), '缺少站名提示');
assert.ok(!/双指缩放 · 单指拖动 · 点站点看线路/.test(html), '不应再有常驻操作提示');
/* ± 按钮已按用户要求移除，改纯手势操作 */
assert.ok(!/mpMapZoomIn/.test(html) && !/mpMapZoomOut/.test(html), '± 缩放按钮应已移除');
/* 缩放下限 = 整图刚好放下，不能缩得更小 */
assert.ok(/return \{ min: fit, max: fit \* 20 \}/.test(html), '缩放下限应为整图适配比例');

/* 站点样式：普通站白点、换乘站白底圆 + 双箭头换乘图标（和高德一致） */
assert.ok(/'<circle class="mpst" data-name="' \+ esc\(n\)/.test(html), '普通站圆点应带 mpst 类和站名（可点）');
assert.ok(/#mpMap \.mpst \{ fill: var\(--c-fff\);/.test(html) && /--c-fff: #fff/.test(html), '普通站圆点应为白底（此前无类名默认黑，统一颜色 token）');
assert.ok(/class="mpxfer-arc"/.test(html) && /class="mpxfer-a"/.test(html), '换乘站缺少双箭头换乘图标');
assert.ok(/<g data-name="' \+ esc\(n\) \+ '" transform="translate\('/.test(html), '换乘站图标组应带站名且平移到站位');
assert.ok(/#mpMap \.mpxfer-arc \{ fill: none; stroke: var\(--c-3c4650\);/.test(html) && /--c-3c4650: #3c4650/.test(html), '换乘图标弧线样式缺失（统一颜色 token）');
assert.ok(!/fill="#333"/.test(html), '换乘站不应再用黑色内圆');
assert.ok(/#mpMap \.mptransfer \{ fill: var\(--c-fff\); stroke: var\(--c-8a97a5\);/.test(html) && /--c-8a97a5: #8a97a5/.test(html), '换乘站白底圆环样式缺失（统一颜色 token）');

/* 站名摆放：按轨道法线放，不再压在轨道上（旧算法按整图中心 8 方位） */
assert.ok(/function rectHitsTrack\(/.test(html), '缺少站名压线检测');
assert.ok(/function trackDirAt\(/.test(html), '缺少站点轨道走向计算');
assert.ok(/function rot2\(/.test(html), '缺少法线旋转候选');
assert.ok(/placedRects\.push\(pick\)/.test(html), '站名之间应互相避让');
assert.ok(!/Math\.round\(ang \/ \(Math\.PI \/ 4\)\)/.test(html), '旧的「按整图中心 8 方位」摆放应已移除');

console.log('PASS 天津/武汉地铁：整张 SVG 线路图、双指缩放与单指拖动已接入');
