import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 首页方向来源（2026-12-26，照参考 App Trackr 的做法）：
   旧 stop!homePageInfo.action（type=1）的 nearSts[].lines 是空数组，
   只有顶层 lines（有实时车的线路）才带 endSn；没实时的线路方向缺失。
   新 stop!encryptedHomePage.action（type=5, permission=0）的
   nearSts[].lines[] 每条都带完整 line 对象（endSn=方向终点）和 stnStates[]
   （travelTime 秒、value 还有几站）——首页方向直接来自这里。 */

const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const lib = fs.readFileSync(new URL('../lib/chelaile.mjs', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

assert.ok(/stop!encryptedHomePage\.action/.test(java), 'ChelaileClient.nearby 没有用 encryptedHomePage 接口');
assert.ok(/"type",\s*"5"/.test(java), 'encryptedHomePage 请求缺少 type=5');
assert.ok(/"permission",\s*"0"/.test(java), 'encryptedHomePage 请求缺少 permission=0');
assert.ok(/nearbyFromHomePage\(/.test(java), '缺少每站 lines 解析方法');
assert.ok(/nearSts/.test(java) && /entry\.optJSONObject\("line"\)/.test(java), '未解析 nearSts[].lines[].line');
assert.ok(/line\.optString\("endSn"/.test(java), '方向未取 line.endSn');
assert.ok(/stnStates/.test(java) && /optInt\("value"/.test(java) && /optInt\("travelTime"/.test(java),
  '实时未取 stnStates 的 value/travelTime');
assert.ok(/nearbyLegacy\(/.test(java) && /stop!homePageInfo\.action/.test(java),
  '缺少旧接口兜底（个别城市 encryptedHomePage 无数据时回退）');
assert.ok(/stop!encryptedHomePage\.action/.test(lib), 'lib/chelaile.mjs nearby 未同步新接口');

/* 前端：缺方向时仍保留兜底；已带 toward 时直接显示 */
assert.ok(/appendGridCell/.test(html) && /getDetail\(opts\.lineId\)/.test(html),
  '前端缺方向兜底被误删');


/* 方向必须跟当前位置站台走，不能被旧方向偏好钉死或取列表第一个同名站方向 */
const arrivalFn = (html.match(/function appendArrivalCell\(box, group, a\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(arrivalFn && !/appendPreferredArrival\(box, group, a, pref\)/.test(arrivalFn) && /toward: a\.toward/.test(arrivalFn),
  '首页线路方向应直接使用当前定位 nearby 返回的站台方向');
const findDirFn = (html.match(/async function findDirectionForStop\([\s\S]*?\n  \}/) || [''])[0];
assert.ok(findDirFn && /geoDistanceMeters\(refLat, refLng/.test(findDirFn) && /bestScore/.test(findDirFn),
  '同名站分方向时要按站点位置选最近方向，不能直接取第一个方向');
assert.ok(/同名站可能在两个方向/.test(findDirFn) &&
  /appendLineCell\(temp, group, fav\.lineName\)/.test(html) &&
  /appendArrivalCell\(box, group, a\)/.test(html),
  '收藏卡最近站点没有 arrival 时要复用首页 appendLineCell 按站台位置决定方向');

console.log('PASS 首页方向：encryptedHomePage type=5 每站 lines.endSn + stnStates(value/travelTime)，旧接口兜底');
