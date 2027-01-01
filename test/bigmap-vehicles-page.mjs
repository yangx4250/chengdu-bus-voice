import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 大地图新 UI：顶部即将乘坐 + 编号徽标；底部卡片车辆信息 + 更多车辆 */
assert.ok(/id="dmapPageSub"/.test(html) && /id="dmapBusTitle"/.test(html) && /id="dmapBusMore"/.test(html),
  '大地图缺少顶部编号徽标、车辆标题或更多车辆入口');
assert.ok(/id="dmapPageTitle"[\s\S]{0,200}id="dmapPageSub"/.test(html), '顶部应为标题 + 编号两行结构');
assert.ok(/id="dmapPageDir"/.test(html) && /function dmapLineDirectionText\(lv\)/.test(html) && /pageDir\.textContent = dmapLineDirectionText\(lv\)/.test(html),
  '大地图顶部应显示线路方向说明（起点 → 终点）');
assert.ok(/id="dmapBusMore"[^>]*>更多车辆/.test(html), '底部卡片应有「更多车辆」按钮');
assert.ok(/更多车辆页/.test(html) && /id="dmapVehiclesPage"/.test(html) && /id="dmapVehiclesList"/.test(html),
  '缺少更多车辆新页面');
for (const id of ['dmapVehiclesBack', 'dmapVehiclesLine', 'dmapVehiclesDir', 'dmapVehiclesStation', 'dmapVehiclesTimetable']) {
  assert.ok(new RegExp('id="' + id + '"').test(html), '更多车辆页缺少 ' + id);
}
assert.ok(/\.dvp-card \{[^}]*border-radius: var\(--radius-18\)/.test(html) && /\.dvp-card-eta \{[^}]*color: var\(--accent\)/.test(html),
  '更多车辆卡片样式缺失');

/* 没车时线路号改成车辆信息 */
assert.ok(/if \(!bus\) \{[\s\S]{0,500}pageTitle\.textContent = "车辆信息"/.test(html),
  '无车时顶部标题应改为「车辆信息」');
assert.ok(/if \(busTitle\) busTitle\.textContent = "车辆信息"/.test(html), '无车时卡片标题应为「车辆信息」');

/* 有车时显示 编号 + 即将乘坐 + 剩余时间/站数/距离 */
assert.ok(/pageTitle\.textContent = \(lineLabel \|\| "线路"\) \+ "路线"/.test(html), '有车时顶部应为「XX路路线」');
assert.ok(/lineMapLocateVehicle\(\);[\s\S]{0,120}function lineMapFocusNearestStation/.test(html) ||
  /\/\* 进入大地图后定位到当前选中的车辆位置/.test(html), '进入大地图后应定位到选中车辆位置，不再定位最近站');
assert.ok(/pageSub\.textContent = "编号 " \+ label/.test(html) && /busTitle\.textContent = "编号 " \+ label/.test(html),
  '有车时顶部徽标和卡片标题应显示车辆编号');
assert.ok(/function dmapBusVehicleInfo\(bus\)/.test(html) && /parts\.push\(info\.stops \+ "站"\)/.test(html) && /info\.distText/.test(html),
  '车辆卡应计算剩余站数与距离');

/* 更多车辆页数据与点击返回定位 */
assert.ok(/function renderDmapVehiclesPage\(\)/.test(html) && /lineEl\.textContent = .*luName/.test(html) && /startName \+ " → " \+ endName/.test(html),
  '更多车辆页应显示线路名与起终点方向');
assert.ok(/title\.textContent = "编号 " \+ dmapBusDisplayLabel\(bus\)/.test(html) &&
  /if \(info\.etaText\) bits\.push\(info\.etaText\)/.test(html) && /if \(info\.distText\) bits\.push\(info\.distText\)/.test(html) &&
  /next\.textContent = info\.nextName \? \("下一站 " \+ info\.nextName\) : ""/.test(html) &&
  /eta\.textContent = info\.clockText \? \(info\.clockText \+ "到达"\) : ""/.test(html),
  '更多车辆卡片应显示编号/时间/站数/距离/下一站/到达时刻');
assert.ok(/head\.onclick = function \(ev\) \{[\s\S]{0,500}lineMapSelectBusById\(lineMapBusKey\(bus\)\)[\s\S]{0,300}closeDmapVehiclesPage\(\)[\s\S]{0,600}MapService\.focusPoint\(\{ lat: g\.lat, lng: g\.lng, zoom: 17 \}\)/.test(html) &&
  !/card\.onclick = function \(\) \{[\s\S]{0,260}lineMapSelectBusById/.test(html),
  '只有点击车辆编号那一行才触发选择并返回定位，整卡其他区域不响应');
assert.ok(/#dmapPage \.dmap-page-head, \.dvp-head \{[^}]*background: transparent;/.test(html),
  '大地图和更多车辆页头部取消背景，文字和返回按钮浮空');
assert.ok(/rect\.interactive = Boolean\(detailMapBigOpen\) && !overlayOpen && !dmapVehiclesOpen;/.test(html) &&
  /page\.classList\.remove\("hidden"\)[\s\S]{0,220}syncLineMapNativeRect\(\);/.test(html),
  '更多车辆页打开时必须关闭原生地图触控代理，否则点击车辆编号无反应');
assert.ok(/id="dmapBusMore"[\s\S]{0,180}openDmapVehiclesPage\(\)/.test(html) || /var more = \$\("dmapBusMore"\)[\s\S]{0,260}openDmapVehiclesPage\(\)/.test(html),
  '点更多车辆应跳转新页');

console.log('PASS 线路大地图新 UI + 更多车辆页（选中返回定位）');
