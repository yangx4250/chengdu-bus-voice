import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const javaAmap = fs.readFileSync(new URL('../app/src/com/chengdu/bus/AmapBridge.java', import.meta.url), 'utf8');
const javaBridge = fs.readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');
assert.ok(/id="navPage"/.test(html), '缺少应用内导航页');
assert.ok(/id="navMap"/.test(html) && /id="navSteps"/.test(html), '应用内导航页缺少地图或步骤区');
assert.ok(/id="navStart"/.test(html) && /id="navGuideArrow"/.test(html) && /id="navGuideMain"/.test(html), '缺少开始导航与实时转向提示界面');
assert.ok(/id="navGuideRemain"/.test(html) && /id="navGuideStop"/.test(html), '缺少剩余距离与结束导航按钮');
assert.ok(/function navStartGuide\(/.test(html) && /function navPaintGuide\(/.test(html), '缺少实时导航引导逻辑');
assert.ok(/function navGuideTick\(/.test(html) && /navGuideTick\(false\)/.test(html), '实时导航缺少定位跟随轮询');
assert.ok(/body\.nav-guiding #navGuide \{ display: none;/.test(html) && /body\.nav-guiding #navGuideBottom \{ display: none; \}/.test(html),
  '导航中应取消顶部/底部黑色卡片，只保留地图');
assert.ok(/body\.nav-guiding #navSheet \{ display: block; \}/.test(html) && /body\.nav-guiding #navStart \{ background: var\(--hot\); \}/.test(html),
  '导航中保留底部浅色信息栏并显示红色结束导航按钮');
assert.ok(/textContent = st\.guiding \? "结束导航" : "开始导航"/.test(html) && /if \(navState && navState\.guiding\) navStopGuide\(\);/.test(html),
  '导航开始后按钮应变为可点击的结束导航');
assert.ok(/planTimeEl\.textContent = prog\.arrived \? "已到达"/.test(html) && /navFmtDur\(remSec\) \+ "  " \+ navFmtDist\(prog\.remaining\)/.test(html),
  '导航中底部左侧时间与米数应实时更新');
assert.ok(/#navGuideCard \{/.test(html), '导航底部卡片 DOM/CSS 保留但导航中隐藏');
assert.ok(/id="navPlanTime"/.test(html) && /id="navPlanSteps"/.test(html) && /#navGuideBar/.test(html), '缺少高德式规划卡与导航转向条');
assert.ok(!/navm-route-arrow/.test(html) && /navm-cone/.test(html), '路线白色方向箭头已按用户要求移除，朝向扇形保留');
assert.ok(/#navPlanSteps \{ display: none;/.test(html) && /#navHint \{ display: none;/.test(html), '规划态应隐藏文字步骤清单，只保留地图与底部开始导航卡');
const dmJava = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');
assert.ok(/navMapShow/.test(html) && /navMapUpdate/.test(html) && /applyNavData\(/.test(dmJava), '步行导航应使用原生高德 3D 矢量地图');
/* 定位图标朝向 = 手机顶部指向：旋转矢量直接 getOrientation，不要 remap 成左侧方向；
   方位角用 hasAz 标记可用性（az<0 会丢掉西/北半圈） */
assert.ok(/boolean hasAz/.test(dmJava) && /if \(!hasAz\) return;/.test(dmJava), '方位角可用性要用 hasAz 标记');
assert.ok(!/remapCoordinateSystem\(rotVecMatrix/.test(dmJava) && !/remapCoordinateSystem\(r, SensorManager\.AXIS_Y/.test(dmJava),
  '定位图标朝向不应 remap 成手机左侧方向（应与手机顶部一致）');
assert.ok(/openNavActivity/.test(html) && /public boolean openNavActivity/.test(javaBridge) && fs.existsSync(new URL('../app/src/com/chengdu/bus/NavActivity.java', import.meta.url)), '导航入口应打开独立原生 3D 导航 Activity');
assert.ok(/speak\(msg, true\)/.test(html), '导航引导应语音播报当前步骤');
assert.ok(/function openInAppNavigation\(/.test(html) && /function closeInAppNavigation\(/.test(html), '缺少应用内导航开关');
assert.ok(/#navDestInput \{[^}]*display:\s*block/.test(html), '导航页目的地输入框必须常显，不能因搜索模式被隐藏');
assert.ok(!/#navPage\.searchMode #navDestInput \{[^}]*display:\s*none/.test(html), '搜索模式不能隐藏目的地输入框');
assert.ok(html.includes('navResolveDestination(navState, input.value)'), '缺坐标目标进入导航页后应自动搜索目的地');
assert.ok(html.includes('window.cdBusOpenInAppNavigation') && html.includes('window.cdBusCloseInAppNavigation'), '缺少应用内导航外部入口');
assert.ok(/rpcWithTimeout\("walkRoute"/.test(html), '应用内导航应调用原生步行路线桥');
assert.ok(!/bridge\.navigateTarget\(/.test(html.slice(html.indexOf('function navToStation('), html.indexOf('/* 线路页的导航按钮条'))), '导航入口不应再调第三方地图桥');
assert.ok(/data-nav", "in-app"/.test(html), '导航按钮应标记为应用内导航');
assert.ok(/case "walkRoute"/.test(javaBridge), 'BusBridge 未接入 walkRoute');
assert.ok(/calculateWalkRoute\(query\)/.test(javaAmap) && /WalkRouteResult/.test(javaAmap), 'AmapBridge 未调用高德步行规划');
assert.ok(/RouteSearch\.WalkRouteQuery/.test(javaAmap), '缺少 WalkRouteQuery');
assert.ok(/walkRoute/.test(javaBridge) && /Routing|walk/i.test(javaBridge) === true);
/* 导航页 UI：深色玻璃 token 在浅色根也要定义，转向条不能白底白字 */
assert.ok(/--glass-dark:\s*linear-gradient/.test(html.slice(html.indexOf('液态玻璃统一架构'), html.indexOf('.g-plain {', html.indexOf('液态玻璃统一架构')))),
  '--glass-dark 必须定义在统一架构 token 块（浅色模式导航转向条/深色胶囊要用）');
assert.ok(/#navGuideBar \{[^}]*background: var\(--glass-dark\)/.test(html), '导航转向条应使用深色玻璃 token');
/* 规划全貌：最高 17 级，并扣掉顶部返回栏/底部路线卡 */
assert.ok(/for \(var zz = 17; zz >= 9; zz--\)/.test(html), '规划全貌最高应 17 级（原来 18 放太大）');
assert.ok(/var availH = Math\.max\(180, h - topInset - bottomInset\)/.test(html), '规划全貌要避开顶部栏与底部卡');
/* 回到当前位置：必须回当前点而不是目的地，并通知原生地图聚焦 */
assert.ok(/navState\.center = \{ lat: o\.lat, lng: o\.lng \};/.test(html) && !/navState\.center = navState\.destPoint; navState\.zoom = 16;/.test(html),
  '回到当前位置按钮应始终以当前位置为中心');
assert.ok(/MapService\.focusPoint\(\{ lat: o\.lat, lng: o\.lng, zoom: navState\.zoom \}\)/.test(html),
  '原生地图下回到当前位置要经 MapService 调用地图聚焦桥');
/* 原生导航：规划全貌用 JS 算好的 center/zoom；开始导航放大朝上；增量刷新不重画、图标静默更新 */
assert.ok(/center: st\.center \|\| null/.test(html), 'navNativeSync 应把 center 传给原生');
assert.ok(/lastLineKey = navKey;/.test(dmJava), 'applyNavData 必须无条件更新 lastLineKey（否则导航中每 tick 整幅重画导致蓝点闪烁）');
assert.ok(/private void updateNavMeIcon\(float deg\)/.test(dmJava) &&
  /if \(bucket == lastMeIconBucket\) return;/.test(dmJava),
  '定位箭头应按档位静默更新，不重复 setIcon');
assert.ok(/private void applyFollowCamera\(JSONObject o, LatLng mp, float targetDeg\)/.test(dmJava), '导航跟随镜头应锁当前位置并按路线方位旋转');
assert.ok(/CameraPosition cp = new CameraPosition\(new LatLng\(lat, lng\), z, 0f, bearing\);/.test(dmJava),
  '开始导航第二阶段应放大并转到路线前方方位（路线朝上）');

/* 导航中米数/时间/转向方向实时刷新：每秒 tick 先画界面再轻量定位，进度按线段投影 */
assert.ok(/navLastFixAt >= 1000/.test(html) && /navGuideTick\(false\); \}, 1000\)/.test(html),
  '导航中应每秒刷新定位与 HUD');
assert.ok(/var o2 = navOriginPoint\(\);[\s\S]{0,160}navRenderMap\(st\);[\s\S]{0,80}navPaintGuide\(st\);[\s\S]{0,80}if \(navGuideBusy\) return;/.test(html),
  'navGuideTick 应先用当前坐标实时重画 HUD/地图，不能被定位请求阻塞');
assert.ok(/var progressDist = acc\[bestSeg\] \+ segLen \* bestT;/.test(html) && /remaining: remaining, step: stepIdx/.test(html),
  '导航进度应按当前所在线段投影计算，米数/时间/转向不按顶点跳变');

console.log('PASS 应用内步行导航：导航页、路线规划桥、前端调用与原生高德 SDK 已接入');
