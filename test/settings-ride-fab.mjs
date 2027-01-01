import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* UI：设置里新增「乘车码按钮」开关，紧跟外观模式，且与外观模式同卡片 */
assert.ok(/id="setRideFab"/.test(html), '设置页缺少乘车码按钮开关项');
assert.ok(/id="rideFabToggle"/.test(html), '缺少开关 checkbox');
assert.ok(/class="set-switch"/.test(html), '开关缺少统一样式');
const modeAt = html.indexOf('id="setMode"');
const rideAt = html.indexOf('id="setRideFab"');
const diagAt = html.indexOf('id="setDiag"');
assert.ok(modeAt < rideAt && rideAt < diagAt, '乘车码开关应紧挨在外观模式之后');
/* 与外观模式共用右对齐控件布局（都在 setinfo 之后放控件） */
assert.ok(/\.set-switch \{ flex: 0 0 auto; position: relative; width: 52px; height: 32px; \}/.test(html), '开关应右对齐、固定尺寸');
/* 液态玻璃：磨砂渐变轨道 + backdrop-filter + 高光描边 + 磨砂噪点层 */
assert.ok(/\.set-switch \.sw-track \{[^}]*backdrop-filter: var\(--g-blur\)/.test(html) && /--g-blur: blur\(18px\) saturate\(145%\)/.test(html), '开关轨道应有磨砂 backdrop-filter（统一 token --g-blur）');
assert.ok(/\.set-switch \.sw-track \{[^}]*box-shadow: var\(--shadow-set-switch-sw-track\)/.test(html) &&
  /--shadow-set-switch-sw-track: [^;]*inset 0 1px 0 rgba\(255,255,255,\.98\)/.test(html),
  '开关轨道应有高光内描边（统一阴影 token）');
assert.ok(/\.set-switch \.sw-track::after/.test(html), '开关轨道应有磨砂噪点层');
assert.ok(/\.set-switch input:checked ~ \.sw-track \{[^}]*background: var\(--g-switch-on\)/.test(html) && /--g-switch-on: linear-gradient\(160deg, rgba\(93,163,240,\.95\), rgba\(47,125,225,\.92\)/.test(html), '开启态应用强调色渐变玻璃（统一 token --g-switch-on）');
assert.ok(/html\[data-mode="dark"\] \.set-switch \.sw-track/.test(html), '深色模式应有对应玻璃样式');

/* 逻辑：默认开启；关闭后所有页面都不显示；打开后在首页/详情/地铁显示 */
assert.ok(/var RIDE_FAB_KEY = "cdbus\.rideFab"/.test(html), '缺少乘车码开关存储键');
assert.ok(/localStorage\.getItem\(RIDE_FAB_KEY\) !== "0"/.test(html), '默认应为开启（只有显式 0 才关闭）');
assert.ok(/!rideFabEnabled\(\) \|\| \(name !== "home" && name !== "detail" && name !== "metro"\)/.test(html), 'showView 显隐应受开关控制');
assert.ok(/rideFabEnabled\(\) && \(view\.name === "home" \|\| view\.name === "detail" \|\| view\.name === "metro"\)/.test(html), '首屏初始化也应受开关控制');
assert.ok(/\$\("rideFabToggle"\)\.onchange/.test(html), '开关缺少 change 绑定');
assert.ok(/applyRideFab\(\);/.test(html), '启动时应应用一次开关状态');

/* 与外观模式并列：两者都在设置主页同一列表、样式同类 */
assert.ok(/id="setModeSub"/.test(html) && /id="setRideFabSub"/.test(html), '两项都应有副标题说明');
console.log('PASS 设置页乘车码开关：与外观模式同卡片右对齐，默认开启、可关闭，显隐逻辑已接入');
