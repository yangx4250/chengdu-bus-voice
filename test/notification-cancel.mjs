import fs from 'node:fs';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const watch = read('app/src/com/chengdu/bus/WatchService.java');
const alight = read('app/src/com/chengdu/bus/AlightService.java');
const live = read('app/src/com/chengdu/bus/LiveIsland.java');
const html = read('app/assets/index.html');

assert.ok(/"取消", WatchService\.class, ACTION_STOP/.test(watch), '盯站通知缺少取消快捷按钮');
assert.ok(/"取消", AlightService\.class, ACTION_STOP/.test(alight), '下车提醒通知缺少取消快捷按钮');
assert.ok(/builder\.addAction\(cancelAction\)/.test(live), '标准通知没有添加取消 Action');
assert.ok(/MIUI_ACTIONS/.test(live) && /actions\.put\(action\)/.test(live), '小米焦点模板没有带上取消按钮');
assert.ok(/put\("cancelled", CANCELLED_BY_USER\)/.test(watch), '盯站状态没有暴露手动取消标记');
assert.ok(/getSharedPreferences\("cdbus_watch", MODE_PRIVATE\)\.edit\(\)\.clear\(\)/.test(watch), '通知取消后没有清掉盯站持久化目标');
assert.ok(!/（数据 /.test(watch), '盯站通知不应再显示数据更新时间');
assert.ok(/stSync\.cancelled === true/.test(html), '页面未同步通知按钮取消盯站');
assert.ok(/function watchSpeak\(text\)/.test(html) && /function alightSpeak\(text\)/.test(html), '播报开关门控丢失');
console.log('PASS 通知快捷取消：盯站/下车提醒都有取消按钮，通知正文不再带数据更新时间');
