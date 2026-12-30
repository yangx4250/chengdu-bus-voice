import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');

/* 划拉地图：原生手势移动阈值通过后通知 JS，卡片收一半、按钮跟着沉 */
assert.ok(/touchSlop/.test(java) && /ACTION_MOVE/.test(java) && /notifyDrag\(true\)/.test(java), '拖动超过阈值要通知前端');
const touchFn = (java.match(/private boolean handleTouchProxy\(MotionEvent ev\) \{[\s\S]*?\n    \}/) || [''])[0];
assert.ok(/notifyDrag\(true\)/.test(touchFn) && !/notifyDrag\(false\)/.test(touchFn), '松手/取消不能自动复原卡片');
assert.ok(/notifyDrag\(false\)/.test(java) && /activity\.notifyDetailMapDragging\(dragging\)/.test(java), '关闭地图时要通知前端清掉拖动状态');
assert.ok(/void notifyDetailMapDragging\(final boolean dragging\)/.test(main) && /cdBusDetailMapDragging/.test(main), '主 Activity 要把拖动状态传给网页');
assert.ok(/window\.cdBusDetailMapDragging = function \(on\)/.test(html) && /classList\.toggle\("dmap-dragging", !!on\)/.test(html), '网页要接收拖动状态');
assert.ok(/function restoreDmapCard\(\)/.test(html) && /function bindDmapCardRestore\(\)/.test(html), '卡片需要一个单独的复原函数');
assert.ok(/card\.addEventListener\("click"[\s\S]{0,600}restoreDmapCard\(\);/.test(html), '点击收起的卡片要复原');
assert.ok(/card\.addEventListener\("touchmove"[\s\S]{0,600}startY - y > 16[\s\S]{0,300}restoreDmapCard\(\);/.test(html), '向上拖动卡片要复原');
assert.ok(/bindDmapCardRestore\(\);/.test(html), '打开大地图时要绑定卡片复原交互');
assert.ok(/body\.dmap-big-open\.dmap-dragging \.dmap-bus-card \{ transform: translateY\(50%\); \}/.test(html), '拖动时车辆卡向下收起一半');
assert.ok(/body\.dmap-big-open\.dmap-dragging \.dmap-quick \{ transform: translateY\(var\(--dmap-card-half, 0px\)\); \}/.test(html), '拖动时右侧四个按钮跟卡片一起下沉');
assert.ok(/\.dmap-bus-card \{[^}]*transition: transform \.24s/.test(html) && /\.dmap-quick \{[^}]*transition: transform \.24s/.test(html), '卡片和按钮要有下沉动画');
assert.ok(/--dmap-card-half/.test(html) && /Math\.round\(cardH \/ 2\)/.test(html), '按钮下沉距离按车辆卡半高实时计算');
assert.ok(/classList\.remove\("dmap-dragging"\)/.test(html), '打开/关闭大地图要清掉拖动状态');

/* 开放旋转和仰视 */
assert.ok(/ui\.setRotateGesturesEnabled\(true\)/.test(java) && /ui\.setTiltGesturesEnabled\(true\)/.test(java), '大地图要开放旋转和仰视手势');
assert.ok(/ui\.setRotateGesturesEnabled\(interactive\)/.test(java) && /ui\.setTiltGesturesEnabled\(interactive\)/.test(java), '小地图/弹层打开时要禁掉旋转仰视');

/* 极致加载加速 */
const focusFn = (java.match(/private void applyPendingFocusOnUi\(\) \{[\s\S]*?\n    \}/) || [''])[0];
assert.ok(/map\.moveCamera\(CameraUpdateFactory\.newLatLngZoom\(target, z\)\)/.test(focusFn), '打开大地图直接 moveCamera 落位，不等相机动画');
assert.ok(/if \(mapView != null && !paused\)[\s\S]{0,220}mapView\.onPause\(\); paused = true;/.test(java), '预热完成或隐藏时暂停渲染线程');
assert.ok(/if \(mapView != null && paused && liveRect\)/.test(java), '只有大地图真正显示时才恢复隐藏地图的渲染');
assert.ok(/force \? 120 : 500/.test(html), '首页预热调度延迟缩短');
assert.ok(/state\.fix = fix;\s*\n\s*saveLastFix\(fix\);\s*\n\s*if \(typeof scheduleMapPreload === "function"\) scheduleMapPreload\(fix\);/.test(html), '定位更新后立刻预热');
console.log('PASS 大地图：拖动卡片收起/按钮下沉动画、开放旋转仰视、预热与出图速度优化');
