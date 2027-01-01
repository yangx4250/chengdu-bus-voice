import fs from 'node:fs';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
assert.ok(/--liquid-btn-bg:/.test(html) && /--liquid-btn-shadow:/.test(html),'详情页要有液态玻璃材质变量');
assert.ok(/radial-gradient\(130% 100% at 16% 0%/.test(html) && /linear-gradient\(160deg/.test(html),'液态玻璃要有顶部高光和分层渐变');
const block=(html.match(/#detail #back, #detail #drefresh, #detail #dfav, #detail #dswitchDir, #detail #dtimetable,[\s\S]{0,900}?\}/)||[''])[0];
assert.ok(block.length>0,'详情页液态玻璃选择器缺失');
for(const sel of ['#detail #back','#detail #drefresh','#detail #dfav','#detail #dswitchDir','#detail #dtimetable','#detail #alightStop','#detail .navrow .navbtn','#detail .others-toggle','#detail .chip.vchip:not(.on)','#detail .chip.otherline','#detail .bus','#detail .srow','#detail .dmap-ctrl button','#dmapPage #dmapPageBack','#dmapPage #dmapPageLocate']) {
  assert.ok(block.includes(sel),'缺少液态玻璃按钮：'+sel);
}
assert.ok(/background: var\(--liquid-btn-bg\);/.test(block) && /backdrop-filter: var\(--glass-btn-blur\)/.test(block) && /--glass-btn-blur: blur\(24px\) saturate\(190%\)/.test(html),'按钮要应用液态玻璃背景与模糊（统一 token --glass-btn-blur）');
assert.ok(/border: 1px solid var\(--liquid-btn-border\);/.test(block) && /box-shadow: var\(--liquid-btn-shadow\);/.test(block),'按钮要有亮边与内缘反光阴影');
assert.ok(/html\[data-mode="dark"\] \{[^}]*--glass-btn-bg:[\s\S]{0,400}rgba\(70,105,140,\.82\)/.test(html),'深色模式要有对应液态玻璃材质（统一 token --glass-btn-bg）');
assert.ok(/html\[data-mode="dark"\] \.navrow \.navbtn\.linefav\.on \{ color: var\(--c-f4d28c\); border-color: var\(--c-b79754\); \}/.test(html) && /--c-f4d28c: #f4d28c/.test(html) && /--c-b79754: #b79754/.test(html),'深色收藏选中态要保留（统一颜色 token）');
assert.ok(/#detail \.srow\.current, #detail \.srow\.picked \{ border-color: var\(--accent\); \}/.test(html),'选中站行高亮要保留');
assert.ok(/#detail #back:active[\s\S]{0,800}box-shadow: var\(--liquid-btn-pressed\);/.test(html),'按钮按压要有液态玻璃反馈');
assert.ok(/#detail \.detail-head \.titles div:first-child \{[^}]*font-size: calc\(var\(--fs-xl\) \* 1\.02\)/.test(html),'详情页线路标题字号要放大');
assert.ok(/#detail \.detail-head #dsub \{[^}]*font-size: calc\(var\(--fs\) \* 1\.02\)/.test(html),'详情页副标题字号要放大');
assert.ok(/#detail:not\(\.station-mode\) \.detail-head #dsub \{[^}]*display: block;[^}]*width: 100%;[^}]*background: var\(--c-rgba-47-140-255-12\)[^}]*font-weight: 700/.test(html) && /html\[data-mode="dark"\] #detail:not\(\.station-mode\) \.detail-head #dsub \{[^}]*color: var\(--c-b9dcff\)/.test(html) && /--c-b9dcff: #b9dcff/.test(html),'线路方向信息要贯穿整行并更醒目，深色模式也要适配（统一颜色 token）');
console.log('PASS 详情页按钮统一液态玻璃：顶部/换向/时刻表/导航行/车辆/同站其它/站行/地图按钮全覆盖');
