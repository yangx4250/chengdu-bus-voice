import fs from 'node:fs';
import assert from 'node:assert/strict';
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java',import.meta.url),'utf8');
const js=fs.readFileSync(new URL('../lib/mygolbs.mjs',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const map=fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java',import.meta.url),'utf8');

assert.ok(/public JSONArray roads\(String lineId\)/.test(java),'Java 掌上公交缺少 roads()');
assert.ok(/speedlist/.test(java) && /dislist/.test(java) && /"red".equalsIgnoreCase\(co\)/.test(java),
  'Java 掌上公交路况没有解析 CMD104 speedlist/dislist');
assert.ok(/out\.put\("roads", roadsOut\)/.test(java),'Java 掌上公交 matrix 没有输出 roads');
assert.ok(/async roads\(lineId\)/.test(js) && /speedlist/.test(js) && /roads,/.test(js),
  'Node 掌上公交没有解析并输出 roads');
assert.ok(/roads: lv\.roads \|\| \[\]/.test(html) && /st\.trafficSpans = detailMapBigOpen/.test(html)
  && /trafficSpans: lineMapTrafficSpans/.test(html),'大地图 payload 没有带路况');
assert.ok(/trafficSpans/.test(html) && /trafficColor/.test(html),'页面内大地图没有按路况着色');
assert.ok(/JSONArray trafficSpans = o\.optJSONArray\("trafficSpans"\)/.test(map) && /0xFF2EA46E/.test(map)
  && /0xFFF0A020/.test(map) && /0xFFE04B3A/.test(map),'原生高德大地图没有按路况着色');
assert.ok(/dir = parseInt\(name\.slice\(bar \+ 1\), 10\) \|\| 0;\s*\n\s*name = name\.slice\(0, bar\);/.test(js),
  'Node 路况方向解析不能先截断 name 再取方向');
assert.ok(/try \{ dir = Integer\.parseInt\(lineId\.substring\(bar \+ 1\)\); \} catch \(Exception ignored\) \{\}\s*\n\s*name = lineId\.substring\(0, bar\);/.test(java),
  'Java 路况方向解析不能先截断 name 再取方向');
console.log('PASS 掌上公交路况：CMD104 speedlist/dislist → roads，大地图与站名条同源着色');
