import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 首页站点卡状态：
   末班车驶过本站 → 「不在运营时段」（带首末班时间）
   首班车发车前半小时 → 「预计 HH:MM 首班发车」 */

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');

assert.ok(/function beforeFirstWindow\(firstTime\)/.test(html), '缺首班前半小时判定');
const win = (html.match(/function beforeFirstWindow\(firstTime\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/diff >= -30 && diff < 0/.test(win), '首班前窗口不是 30 分钟');
assert.ok(/diff -= 1440/.test(win), '跨夜首班没有处理');

assert.ok(/function firstDepartureText\(firstTime\)/.test(html), '缺首班发车文案');
assert.ok(/预计 " \+ t \+ " 首班发车/.test(html), '首班发车文案不对');
assert.ok(/function noServiceText\(firstTime, lastTime\)/.test(html), '缺不在运营时段文案');
assert.ok(/return endedText\(firstTime, lastTime\);/.test(html), '不在运营时段没复用 endedText');

const cell = (html.match(/function appendGridCell\(box, group, opts\) \{[\s\S]{0,4000}/) || [''])[0];
assert.ok(/beforeFirstWindow\(opts\.firstTime\) \? firstDepartureText\(opts\.firstTime\)/.test(cell), '首班前半小时没显示发车时间');
assert.ok(/else if \(opts\.ended\)/.test(cell) && /noServiceText\(opts\.firstTime, opts\.lastTime\)/.test(cell), '已收班没显示不在运营时段');
assert.ok(/noServiceText\(ft, lt\)/.test(html), 'stationStatus 补拉后没更新不在运营时段');

const arrival = (html.match(/function appendArrivalCell\(box, group, a\) \{[\s\S]{0,1200}/) || [''])[0];
assert.ok(/noBus && pastLastTime\(a\.firstTime, a\.lastTime\) && !beforeFirstWindow\(a\.firstTime\)/.test(arrival),
  'appendArrivalCell 收班判定不对');

assert.ok(/out\.put\("firstTime"/.test(java) && /out\.put\("lastTime"/.test(java),
  'stationStatus 没带出首末班时间');

console.log('PASS 首页运营状态：末班驶过显示不在运营时段，首班前半小时显示首班发车时间');
