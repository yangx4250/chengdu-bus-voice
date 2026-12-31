import fs from 'node:fs';
import assert from 'node:assert/strict';
const nav = fs.readFileSync(new URL('../app/src/com/chengdu/bus/NavActivity.java', import.meta.url), 'utf8');

/* 主流地图导航态通行做法 */
assert.ok(/offRouteCount >= 3/.test(nav) && /您已偏离路线，正在重新规划/.test(nav), '缺少偏航检测自动重算');
assert.ok(/distanceToRoute\(/.test(nav), '缺少离线偏航距离计算');
assert.ok(/geoMeters\(la, ln, destLat, destLng\) < 15/.test(nav) && /已到达目的地/.test(nav), '缺少到达检测与播报');
assert.ok(/前方" \+ d \+ "米" \+ nTurn/.test(nav), '缺少转向前 30 米提前播报');
assert.ok(/即将到达 "/.test(nav) || /"即将到达 " \+ destLabel/.test(nav), '缺少终点前「即将到达」提示');
assert.ok(/walkedMeters \/ 1000.0 \* 55.0/.test(nav), '缺少卡路里估算');
assert.ok(/routeAheadBearing\(\)/.test(nav) && /changeTilt\(35f\)/.test(nav) && /navFollowCamera\(/.test(nav), '缺少导航跟随视角（过渡转向+倾斜+锚定镜头）');
assert.ok(/NAV_ZOOM = 19f/.test(nav), '缺少 19 级跟随缩放');
assert.ok(/zoomSnapBack/.test(nav), '缺少捏合后缩放回弹');
assert.ok(/lastSpokenStep = -1;/.test(nav), '重算后未复位播报标记');

console.log('PASS 导航态行为：偏航重算、提前播报、到达检测、跟随视角、统计条齐全');
