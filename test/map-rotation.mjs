import fs from 'node:fs';
import assert from 'node:assert/strict';

const detail = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const nav = fs.readFileSync(new URL('../app/src/com/chengdu/bus/NavActivity.java', import.meta.url), 'utf8');

/* 所有原生高德 3D 矢量地图都允许旋转，并保留指南针回正 */
assert.ok(/ui\.setCompassEnabled\(true\)/.test(detail), '详情大地图未开启指南针');
assert.ok(/ui\.setRotateGesturesEnabled\(interactive\)/.test(detail), '详情大地图交互态未解锁旋转');
assert.ok(/ui\.setTiltGesturesEnabled\(interactive\)/.test(detail), '详情大地图交互态未解锁倾斜');
assert.ok(!/ui\.setRotateGesturesEnabled\(false\)/.test(detail), '详情大地图仍禁用旋转');

assert.ok(/uis\.setCompassEnabled\(true\)/.test(nav), '独立导航页未开启指南针');
assert.ok(/uis\.setRotateGesturesEnabled\(true\)/.test(nav), '独立导航页未解锁旋转');
assert.ok(/uis\.setTiltGesturesEnabled\(true\)/.test(nav), '独立导航页未解锁倾斜');
assert.ok(!/uis\.setRotateGesturesEnabled\(false\)/.test(nav), '独立导航页仍禁用旋转');

/* 独立导航页不再画白色方向箭头 */
assert.ok(!/arrowBitmap/.test(nav), '独立导航页仍绘制白色箭头');
assert.ok(!/setRotateAngle/.test(nav), '独立导航页仍给箭头做旋转');

console.log('PASS 3D 矢量地图：旋转/倾斜/指南针已解锁，导航路线不再画白色箭头');
