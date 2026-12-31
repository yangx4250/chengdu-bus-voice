import fs from 'node:fs';
import assert from 'node:assert/strict';

const detail = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const nav = fs.readFileSync(new URL('../app/src/com/chengdu/bus/NavActivity.java', import.meta.url), 'utf8');

/* 所有原生高德 3D 矢量地图都允许旋转，并保留指南针回正 */
assert.ok(/ui\.setCompassEnabled\(true\)/.test(detail), '详情大地图未开启指南针');
assert.ok(/ui\.setRotateGesturesEnabled\(interactive\)/.test(detail), '详情大地图交互态未解锁旋转');
assert.ok(/ui\.setTiltGesturesEnabled\(interactive\)/.test(detail), '详情大地图交互态未解锁倾斜');
assert.ok(!/ui\.setRotateGesturesEnabled\(false\)/.test(detail), '详情大地图仍禁用旋转');

assert.ok(/uis\.setCompassEnabled\(false\)/.test(nav), '独立导航页应关闭高德自带指南针，避免两个指南针');
assert.ok(/compassView/.test(nav) && /compassBitmap\(\)/.test(nav), '独立导航页缺少自定义菱形指南针');
assert.ok(/uis\.setRotateGesturesEnabled\(true\)/.test(nav), '独立导航页未解锁旋转');
assert.ok(/uis\.setTiltGesturesEnabled\(true\)/.test(nav), '独立导航页未解锁倾斜');
assert.ok(!/uis\.setRotateGesturesEnabled\(false\)/.test(nav), '独立导航页仍禁用旋转');

/* 独立导航页不再画白色方向箭头 */
assert.ok(!/arrowBitmap/.test(nav), '独立导航页仍绘制白色箭头');
assert.ok(!/arrowBitmap/.test(nav), '独立导航页仍绘制白色路线箭头');

/* 定位图标和指南针随手机方向转动 */
assert.ok(/TYPE_ORIENTATION|TYPE_ACCELEROMETER/.test(nav), '缺少手机方向传感器');
assert.ok(/compassView\.setRotation\(headingDeg\)/.test(nav), '右上角指南针未随方向旋转');
assert.ok(/meMarker\.setRotateAngle\(-headingDeg\)/.test(nav) && /compassView\.setRotation\(headingDeg\)/.test(nav), '定位图标与指南针未共用手机方向角旋转');
assert.ok(/LinearGradient/.test(nav) && /north\.moveTo\(cx, top\)/.test(nav) && /cone\.moveTo\(0, 0\)/.test(nav), '定位图标缺少手机朝向光幕');
assert.ok(/changeBearing\(0f\)/.test(nav), '指南针点击未回正北');

console.log('PASS 3D 矢量地图：旋转/倾斜/指南针解锁、定位与指南针随手机方向旋转、无白色箭头');
