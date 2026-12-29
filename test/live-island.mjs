import fs from 'node:fs';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const manifest = read('app/AndroidManifest.xml');
const live = read('app/src/com/chengdu/bus/LiveIsland.java');
const watch = read('app/src/com/chengdu/bus/WatchService.java');
const alight = read('app/src/com/chengdu/bus/AlightService.java');
const bridge = read('app/src/com/chengdu/bus/BusBridge.java');
const main = read('app/src/com/chengdu/bus/MainActivity.java');
const html = read('app/assets/index.html');

assert.ok(/POST_PROMOTED_NOTIFICATIONS/.test(manifest), '清单缺少实时活动权限');
assert.ok(/android\.requestPromotedOngoing/.test(live), '缺少 Android 16 Live Updates 请求 extra');
assert.ok(/setShortCriticalText/.test(live), '缺少实时活动短状态文本');
assert.ok(/ProgressStyle/.test(live), '缺少 Android 16 ProgressStyle 支持');
assert.ok(/miui\.focus\.param/.test(live) && /miui\.focus\.pics/.test(live) && /miui\.focus\.pic_icon/.test(live), '缺少小米焦点通知模板');
assert.ok(/notification_focus_protocol/.test(live) && /canShowFocus/.test(live), '缺少小米焦点通知权限检查');
assert.ok(/canPostPromotedNotifications/.test(live), '缺少实时活动权限自检');
assert.ok(/LiveIsland\.apply\(this, builder, "cdbus_watch", islandChip\(\), islandClock\(\)/.test(watch), '上车提醒通知未接入左站数/右时间布局');
assert.ok(/lastEta/.test(watch) && /SimpleDateFormat\("HH:mm"/.test(watch), '上车提醒通知未计算预计到站时刻');
assert.ok(/bigIsland\.put\("textInfo", rightArea\)/.test(live), '小米摘要态缺少右侧时间文本');
assert.ok(/setTextSmallIcon\(builder, iconLabel\(left\)\)/.test(live), '标准实时活动缺少左侧文字图标兜底');
assert.ok(/LiveIsland\.apply\(this, builder, "cdbus_alight"/.test(alight), '下车提醒通知未接入实时活动');
assert.ok(/LiveIsland\.prepare\(this\)/.test(watch) && /LiveIsland\.prepare\(this\)/.test(alight), '服务未预热实时活动检查');
assert.ok(/liveIslandStatus\(\)/.test(bridge) && /openLiveIslandSettings\(\)/.test(bridge), '缺少 JS 桥接状态/设置方法');
assert.ok(/openIslandSettings\(\)/.test(main) && /APP_NOTIFICATION_PROMOTION_SETTINGS/.test(main), '缺少实时活动系统设置入口');
assert.ok(/id="lockNotifyIsland"/.test(html) && /lockNotifyIslandInfo/.test(html), '设置页缺少实时活动/灵动岛入口');

assert.ok(/put\("islandFirstFloat", false\)/.test(live), '小米摘要态应禁止首次自动展开大岛');
assert.ok(/if \(lastAway >= 0 \|\| FINISHED_ARRIVED\)/.test(watch), '无数据时不应请求实时活动展示');

console.log('PASS 实时活动/灵动岛：Android 16 标准 + 小米焦点通知，上车提醒/下车通知与设置入口已接入');
