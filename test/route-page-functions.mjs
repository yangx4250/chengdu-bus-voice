import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 功能入口与后端联动静态检查 */
for (const id of ['routeHomeBtn', 'routeCompanyBtn', 'routeCommonAll', 'routeLandingHome', 'routeLandingCompany',
  'routePlacesPage', 'routePlacesBody', 'routePlacePicker', 'routePlacePickerInput',
  'routePlacePickerSearch', 'routePlacePickerResults', 'routePlanResults', 'routePlanDetailPage']) {
  assert.ok(new RegExp('id="' + id + '"').test(html), '缺少去哪儿功能元素：' + id);
}
assert.ok(/var ROUTE_PLACES_KEY = "cdbus\.routePlaces\.v1"/.test(html), '常用地点应本地持久化');
assert.ok(/function routeSelectDestination\(/.test(html) && /rpcWithTimeout\("transit"/.test(html), '选目的地后应调用换乘规划');
assert.ok(/function routePlanPathPoints\(/.test(html) && /routeMapState\.path = pts/.test(html) && /routeMapSyncNative\(true\)/.test(html),
  '选中方案应把路线画到原生地图');
assert.ok(/function renderRoutePlanDetailInto\(/.test(html) && /routeOpenPlanDetailPage/.test(html), '新方案详情页应使用当前时间轴渲染');
assert.ok(/function renderRoutePlacesPage\(/.test(html) && /设为目的地/.test(html) && /已删除/.test(html) && /添加常用地点/.test(html) && /routePlacesAdd/.test(html), '常用地点页应支持设为目的地/修改/删除/添加');
assert.ok(!/id="routeHomeAction"/.test(html) && !/id="routeCompanyAction"/.test(html), '搜索页家/公司按钮不再显示三个点和更改');
assert.ok(/searchPoisFuzzy\(q\)/.test(html) && /routePlacePickResult/.test(html), '地点搜索选择页应可搜索并回填常用地点/目的地');
assert.ok(/if \(routePlacesState\.detailOpen\)/.test(html) && /if \(routePlacesState\.pickerOpen\)/.test(html) && /if \(routePlacesState\.placesOpen\)/.test(html),
  '返回键应逐级关闭方案详情/地点选择/常用地点');

const vc = new VirtualConsole();
const errors = [];
vc.on('jsdomError', (e) => { if (!/scrollTo/.test(e.message)) errors.push(e.message); });
const dom = new JSDOM(html, {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://local/', virtualConsole: vc,
  beforeParse(w) {
    w.localStorage.setItem('cdbus.routePlaces.v1', JSON.stringify({
      home: { name: '家的小区', address: '天府一街', lat: 30.56, lng: 104.06 },
      company: { name: '公司写字楼', address: '天府三街', lat: 30.57, lng: 104.07 }
    }));
    w.AndroidBus = {
      start() { return 't0'; }, poll() { return '{"state":"error","error":"offline"}'; },
      status() { return '{}'; }, backend() { return 'none'; },
      setView() {}, note() {}, speak() {}, navApps() { return '{"apps":[]}'; },
      mapCall() {},
    };
  },
});
try {
  await new Promise((r) => setTimeout(r, 300));
  const w = dom.window, d = w.document;
  d.getElementById('tabRoute').click();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(d.getElementById('route').classList.contains('hidden'), false, '进入去哪儿页');

  /* 首页家按钮：已设置地址时点击设为目的地，搜索框回填 */
  d.getElementById('routeLandingHome').click();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(d.getElementById('routeSearchInput').value, '家的小区', '点家应把家设为目的地并回填搜索框');
  const rs = w.cdBusRouteState();
  assert.ok(rs.dest && rs.dest.name === '家的小区', '目的地状态应更新为家');
  d.getElementById('routePlacePickerBack').click();
  await new Promise((r) => setTimeout(r, 60));

  /* 搜索目的地页：常用地点全部按钮可打开常用地点页，返回仍回搜索目的地页 */
  d.getElementById('routeSearchBox').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '搜索框应打开搜索目的地页');
  assert.ok(d.querySelector('#routePickerLanding #routeCommonCard'), '搜索目的地页应显示常用地点卡片');
  const commonTxt = d.getElementById('routeCommonCard').textContent;
  assert.ok(!/···/.test(commonTxt) && !/更改/.test(commonTxt) && !/去添加/.test(commonTxt), '常用地点卡片不应再有三个点和更改按钮');
  d.getElementById('routeCommonAll').click();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(d.getElementById('routePlacesPage').classList.contains('hidden'), false, '点全部应进入常用地点页');
  assert.ok(d.querySelectorAll('#routePlacesBody .rpl-card').length >= 2, '常用地点页应列出家和公司');
  assert.ok(d.querySelectorAll('#routePlacesBody .rpl-btn.danger').length >= 2, '已设置地点应能删除');
  assert.ok(d.getElementById('routePlacesAdd'), '常用地点页应有添加常用地点按钮');

  /* 添加常用地点按钮直接跳到二级搜索页；取消返回常用地点页 */
  d.getElementById('routePlacesAdd').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routeSearchPickPage').classList.contains('hidden'), false, '添加按钮应直接进入搜索地点页');
  assert.equal(d.getElementById('routeSearchPickInput').placeholder, '输入终点', '添加常用地点的搜索页输入框正确');
  d.getElementById('routeSearchPickBack').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routeSearchPickPage').classList.contains('hidden'), true, '搜索页返回');
  assert.equal(d.getElementById('routePlacesPage').classList.contains('hidden'), false, '从添加搜索页返回应回到常用地点页');

  /* 从搜索历史选择地点即可添加为常用地点 */
  w.localStorage.setItem('cdbus.routeSearchHistory.v1', JSON.stringify([
    { name: '测试地点', address: '测试地址', lat: 30.61, lng: 104.02, coordType: 'gcj02' }
  ]));
  d.getElementById('routePlacesAdd').click();
  await new Promise((r) => setTimeout(r, 60));
  const addRow = d.querySelector('#routeSearchPickBody .rsp-row');
  assert.ok(addRow, '添加常用地点搜索页应显示搜索历史');
  addRow.click();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(d.getElementById('routePlacesPage').classList.contains('hidden'), false, '选完地点后应回到常用地点页');
  const storedExtra = JSON.parse(w.localStorage.getItem('cdbus.routePlaces.v1') || '{}');
  assert.ok(Array.isArray(storedExtra.extras) && storedExtra.extras.some((x) => x.name === '测试地点'), '应保存自定义常用地点');
  assert.match(d.getElementById('routePlacesBody').textContent, /测试地点/, '常用地点页应显示新添加的地点');

  /* 删除家地址 */
  d.querySelector('#routePlacesBody .rpl-btn.danger').click();
  await new Promise((r) => setTimeout(r, 50));
  const stored = JSON.parse(w.localStorage.getItem('cdbus.routePlaces.v1') || '{}');
  assert.equal(stored.home, null, '删除家后本地存储应清空');

  /* 常用地点页返回图一 */
  d.getElementById('routePlacesBack').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routePlacesPage').classList.contains('hidden'), true, '常用地点页返回');
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '返回应回到搜索目的地页');
  assert.equal(d.getElementById('routePlacePickerTitle').textContent, '搜索目的地', '返回后标题应为搜索目的地');
  assert.match(d.getElementById('routeCommonCard').textContent, /测试地点/, '添加的自定义常用地点应同步显示在搜索目的地页');

  /* 家已为空：点击家进入添加地址；公司有地址：点击公司直接作为目的地 */
  d.getElementById('routeHomeBtn').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routePlacePickerTitle').textContent, '设置家地址', '空白家按钮点击应进入添加地址');
  d.getElementById('routePlacePickerBack').click();
  await new Promise((r) => setTimeout(r, 60));

  d.getElementById('routeCompanyBtn').click();
  await new Promise((r) => setTimeout(r, 80));
  const rs2 = w.cdBusRouteState();
  assert.ok(rs2.dest && rs2.dest.name === '公司写字楼', '已有信息的公司按钮点击应直接作为目的地');

  /* 搜索图标打开目的地搜索页 */
  d.getElementById('routePlacePickerBack').click();
  d.getElementById('routeSearchIcon').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(d.getElementById('routePlacePickerTitle').textContent, '搜索目的地', '搜索图标应打开目的地搜索页');
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '目的地搜索页应显示');

  assert.equal(errors.length, 0, '去哪儿功能不应抛错：' + errors.join('; '));
  console.log('PASS 去哪儿页功能：家/公司/全部按钮、常用地点管理、地点搜索与定位规划入口');
} finally {
  dom.window.close();
}
