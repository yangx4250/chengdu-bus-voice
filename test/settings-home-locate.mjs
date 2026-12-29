import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 设置里新增「首页自动刷新定位」开关：默认开启，关掉后首页自动刷新不再重新定位 */
assert.ok(/id="setHomeLocate"/.test(html), '设置页缺少首页自动刷新定位开关项');
assert.ok(/id="homeAutoLocateToggle"/.test(html), '缺少开关 checkbox');
assert.ok(/id="setHomeLocateSub"/.test(html), '缺少副标题说明');
assert.ok(/class="set-switch"/.test(html), '开关缺少统一样式');
const rideAt = html.indexOf('id="setRideFab"');
const locAt = html.indexOf('id="setHomeLocate"');
const watchAt = html.indexOf('id="setWatchVoice"');
assert.ok(rideAt < locAt && locAt < watchAt, '开关应放在乘车码按钮之后、上车提醒播报之前');
assert.ok(/var HOME_AUTO_LOCATE_KEY = "cdbus\.homeAutoLocate"/.test(html), '缺少开关存储键');
assert.ok(/return localStorage\.getItem\(HOME_AUTO_LOCATE_KEY\) !== "0"/.test(html),
  '默认应为开启（只有显式 0 才关闭）');
assert.ok(/function applyHomeAutoLocate\(\)/.test(html), '缺少应用开关状态的函数');
assert.ok(/function setHomeAutoLocate\(on\)/.test(html), '缺少设置开关的函数');
assert.ok(/refreshHome\(\{ budget: 8, locate: homeAutoLocateEnabled\(\) \}\)/.test(html),
  '首页自动刷新没有按开关决定是否定位');
assert.ok(/if \(!homeAutoLocateEnabled\(\)\) return;/.test(html),
  '60 秒静默重定位没有受开关控制');
assert.ok(/\$\("homeAutoLocateToggle"\)\.onchange/.test(html), '开关缺少 change 绑定');
assert.ok(/applyHomeAutoLocate\(\);/.test(html), '启动时应应用一次开关状态');
console.log('PASS 设置页「首页自动刷新定位」开关：默认开启、可关闭，首页自动刷新/静默重定位按开关决定是否定位');
