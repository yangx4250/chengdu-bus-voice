import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 全局按钮震动反馈 + 详情页进入/切换方向的即时回显。 */

const bridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
const manifest = fs.readFileSync(new URL('../app/AndroidManifest.xml', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

assert.ok(/android\.permission\.VIBRATE/.test(manifest), 'Manifest 缺 VIBRATE 震动权限');
assert.ok(/@JavascriptInterface\s+public void vibrate\(int ms\)/.test(bridge), 'BusBridge 缺 vibrate 接口');
assert.ok(/VibrationEffect\.createOneShot/.test(bridge), 'vibrate 没有走 Android 震动 API');

assert.ok(/var hapticLastAt = 0;/.test(html) && /function hapticTick\(\)/.test(html),
  '前端缺全局震动函数');
assert.ok(/document\.addEventListener\("pointerdown", function \(ev\) \{[\s\S]*?hapticTick\(\);/.test(html),
  '页面缺 document 委托的按钮震动监听（新按钮需自动生效）');
assert.ok(/bridge\.vibrate\(10\)/.test(html), '震动没有调原生 vibrate 桥');

assert.ok(/function optimisticDirectionSwitch\(lineId, routeDirId\)/.test(html),
  '缺切换方向即时回显');
assert.ok(/async function switchDetailDirection\(lineId, routeDirId\) \{[\s\S]{0,120}?optimisticDirectionSwitch\(lineId, routeDirId\);/.test(html),
  'switchDetailDirection 没有先回显再等网络');
assert.ok(/view\.buses = \[\];\s*\n\s*view\.departure = "";/.test(html),
  'openDetail 进入新线路时没有清掉旧线路的车辆/发车预测');
assert.ok(/preview: \{[\s\S]*?statusText: pvStatus\.text/.test(html),
  '老人首页点线路进详情没有带首帧预览');
assert.ok(/pv\.toward \|\| "方向信息加载中"/.test(html) &&
  /pv\.statusText && !view\.data/.test(html),
  '老人详情首帧没有用预览方向和状态');

console.log('✓ 全局按钮震动与详情页即时回显通过');
