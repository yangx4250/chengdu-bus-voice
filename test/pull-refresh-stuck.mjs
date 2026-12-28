import fs from 'node:fs';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const pull=(html.match(/function initPullRefresh\(\)[\s\S]*?\n  \}\)\(\);/ )||[''])[0];
assert.ok(pull,'missing initPullRefresh');
/* 手动下拉不再等待慢定位：先用现有坐标刷新，定位放后台 */
assert.ok(/refreshHome\(\{ announce: false, budget: 18, locate: false,/.test(pull),'手动下拉应直接用当前坐标刷新');
assert.ok(/nearbyTimeout:\s*7000[\s\S]{0,100}nearbyAttempts:\s*1/.test(pull),'手动刷新要有单次网络超时');
assert.ok(/relocate\(3500\)/.test(pull),'定位应在后台限时刷新，不能卡住转圈');
/* 收尾幂等：不管 refreshing 状态如何都清理 holding/pulling */
const stop=(pull.match(/function stopRefreshAnim\(\) \{[\s\S]*?\n    \}/)||[''])[0];
assert.ok(stop && !/if \(!refreshing\) return;/.test(stop),'收尾不能因 refreshing=false 提前返回');
assert.ok(/classList\.remove\("holding", "pulling"\)/.test(stop),'收尾要清掉卡住的 holding/pulling');
assert.ok(/homePullRefreshing = false/.test(stop),'收尾要释放下拉刷新占用标记');
assert.ok(/homePullRefreshing = true/.test(pull),'开始刷新时要占用标记');
/* 自动刷新不叠层 */
assert.ok(/if \(homeRefreshBusy \|\| homePullRefreshing\) return false;/.test(html),'自动刷新不能和进行中的刷新叠加');
assert.ok(/homeRefreshBusy = true;[\s\S]{0,2000}finally \{\s*\n\s*homeRefreshBusy = false;/.test(html),'refreshHome 必须用 finally 释放 busy');
/* 定位/城市请求有 JS 超时 */
assert.ok(/rpcWithTimeout\("location", \{ timeout: ms \}, ms \+ 1500\)/.test(html),'定位 rpc 要有 JS 超时兜底');
assert.ok(/rpcWithTimeout\("city", \{ lat: lat, lng: lng \}, 6000\)/.test(html),'城市识别要有 JS 超时兜底');
/* 手势意外中断也要复位 */
assert.ok(/addEventListener\("pointercancel"/.test(pull),'pointercancel 要结束下拉手势');
assert.ok(/document\.hidden\) return;\s*\n\s*\/\* 退后台时把未完成的跟手状态清掉/.test(pull),'退后台要清掉半拉状态');
console.log('PASS 下拉刷新防卡死：限时刷新、定位后台化、自动不叠层、收尾可重复清理');
