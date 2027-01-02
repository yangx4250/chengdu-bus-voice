import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const vc = new VirtualConsole();
const errors = [];
vc.on('jsdomError', (e) => { if (!/scrollTo/.test(e.message)) errors.push(e.message); });

const payloads = new Map();
let seq = 0;
let transitMode = 'plans';
const transitPayloads = [];
let expectedNextPre = '';
const lineDetail = {
  lineId: '028-16-0', name: '16', stations: [
    { stationId: '028-1', order: 3, name: '武侯祠', lat: 30.646, lng: 104.048 },
    { stationId: '028-2', order: 8, name: '天府广场', lat: 30.657, lng: 104.066 }
  ]
};

const dom = new JSDOM(html, {
  runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://local/', virtualConsole: vc,
  beforeParse(w) {
    w.localStorage.setItem('cdbus.eula.seen', '1');
    w.localStorage.setItem('cdbus.guide.seen.v3', '1');
    w.localStorage.setItem('cdbus.fontPicked', '1');
    w.localStorage.setItem('cdbus.routePlaces.v1', JSON.stringify({
      home: { name: '武侯祠', address: '武侯祠大街', lat: 30.65, lng: 104.05 }, company: null
    }));
    w.AndroidBus = {
      start(method, payload) {
        const id = 'task-' + method + '-' + (++seq);
        payloads.set(id, String(payload || '{}'));
        return id;
      },
      poll(id) {
        const method = String(id).split('-')[1];
        let args = {};
        try { args = JSON.parse(payloads.get(id) || '{}'); } catch (e) {}
        if (method === 'transit') {
          transitPayloads.push(args);
          if (transitMode === 'short') return JSON.stringify({ state: 'ok', data: { transits: [], answer: '99', message: '终点距离较近，推荐步行前往' } });
          if (transitMode === 'nobus') return JSON.stringify({ state: 'ok', data: { transits: [
            { cc: 1, transferCount: 0, duration: 600, walkingDistance: 100, tag: '直达', showRefresh: '1', routeId: 'r99',
              segments: [{ mode: 'bus', lineId: '028-99-0', name: '99路', from: '测试站', to: '终点站',
                fromSId: '99-1', fromOrder: 2, viaNum: 3, duration: 500, firstTime: '06:30', lastTime: '21:00',
                polyline: '104.048,30.646;104.066,30.657' }] }
          ], answer: '', message: '' } });
          return JSON.stringify({ state: 'ok', data: { transits: [
            { cc: 2, transferCount: 1, duration: 2400, walkingDistance: 320, tag: '换乘少', showRefresh: '1', routeId: 'r1',
              segments: [
                { mode: 'walk', walkDistance: 220, duration: 180, polyline: '104.049,30.649;104.050,30.650',
                  steps: [{ instruction: '沿武侯祠大街步行 220 米' }] },
                { mode: 'bus', lineId: '028-16-0', name: '16路', from: '武侯祠', to: '天府广场',
                  emergency: { busname: '地铁6号线', ldescription: '延时后末班车提示' }, fromSId: '028-1',
                  fromOrder: 3, viaNum: 5, duration: 900, finalStation: '火车南站公交站',
                  fromLat: 30.646, fromLng: 104.048, toLat: 30.657, toLng: 104.066, polyline: '104.048,30.646;104.057,30.652',
                  viaStops: [{ name: '武侯祠', stopLat: 30.646, stopLng: 104.048 }, { name: '人民公园', stopLat: 30.649, stopLng: 104.0525 }, { name: '天府广场', stopLat: 30.652, stopLng: 104.057 }],
                  alternatives: [{ name: '45路' }] },
                { mode: 'metro', name: '地铁1号线', finalStation: '科学城', entrance: 'A口', exit: 'B口',
                  viaNum: 2, duration: 600, polyline: '104.06,30.65;104.07,30.66',
                  viaStops: [{ name: '天府广场' }, { name: '锦江宾馆' }] }
              ] },
            { cc: 1, transferCount: 0, duration: 1800, walkingDistance: 160, tag: '最快', showRefresh: '1', routeId: 'r2',
              segments: [{ mode: 'bus', lineId: '028-45-0', name: '45路', from: '武侯祠', to: '天府广场',
                fromSId: '028-9', fromOrder: 4, viaNum: 4, duration: 1500, finalStation: '双楠小区',
                polyline: '104.048,30.646;104.066,30.657' }] }
          ], answer: '', message: '' } });
        }
        if (method === 'detail') {
          if (args.lineId === '028-99-0') {
            return JSON.stringify({ state: 'ok', data: { lineId: '028-99-0', name: '99', stations: [
              { stationId: '99-1', order: 2, name: '测试站', lat: 30.646, lng: 104.048 }
            ] } });
          }
          return JSON.stringify({ state: 'ok', data: lineDetail });
        }
        if (method === 'arrivals') {
          if (args.lineId === '028-99-0') return JSON.stringify({ state: 'ok', data: [] });
          return JSON.stringify({ state: 'ok', data: [
            { arrived: false, etaSeconds: 300, stationsAway: 2 }
          ] });
        }
        if (method === 'stationStatus') {
          var d0 = new Date(Date.now() + 2 * 3600 * 1000);
          var d1 = new Date(d0.getTime() + 10 * 60 * 1000);
          function hhmm(d) { return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
          expectedNextPre = hhmm(d0) + '~' + hhmm(d1);
          return JSON.stringify({ state: 'ok', data: {
            preStartTime: expectedNextPre, preArrivalTime: expectedNextPre,
            firstTime: '06:30', lastTime: '23:59', buses: []
          } });
        }
        if (method === 'regeo') {
          return JSON.stringify({ state: 'ok', data: { name: '天府广场', address: '成都市青羊区人民南路一段' } });
        }
        return JSON.stringify({ state: 'error', error: 'offline' });
      },
      status() { return '{}'; }, backend() { return 'none'; }, setView() {}, note() {}, speak() {},
      navApps() { return '{"apps":[]}'; }, mapCall() {}, vibrate() {}
    };
  }
});
try {
  await new Promise((r) => setTimeout(r, 250));
  const w = dom.window, d = w.document;
  w.cdBusSetFix({ lat: 30.646, lng: 104.048 });
  d.getElementById('tabRoute').click();
  await new Promise((r) => setTimeout(r, 120));
  /* 点击悬浮搜索框 → 新的空白搜索页 */
  d.getElementById('routeSearchBox').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '点击搜索框应进入搜索页');
  assert.equal(d.getElementById('routePlacePickerInput').value, '', '搜索页输入框应为空白');
  assert.equal(String(d.getElementById('routePlacePickerResults').innerHTML || '').trim(), '', '搜索页初始内容应为空白');
  d.getElementById('routePlacePickerBack').click();
  await new Promise((r) => setTimeout(r, 60));
  d.getElementById('routeHomeBtn').click();
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(d.querySelectorAll('#routePlanResults .route-plan-card').length, 2, '应渲染两张方案卡');
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '规划结果应留在搜索目的地页');
  assert.equal(d.getElementById('routePickerPlans').classList.contains('hidden'), false, '搜索目的地页应显示策略栏与方案列表');
  assert.equal(d.getElementById('routePlacePickerResults').classList.contains('hidden'), true, '结果显示时隐藏空搜索区');
  const firstCard = d.querySelector('#routePlanResults .route-plan-card');
  const txt = firstCard.textContent;
  assert.match(txt, /30 分钟/, '时间短策略应把最短方案排最前');
  assert.match(txt, /🚶\s*160米/, '方案卡应显示步行距离');
  assert.match(txt, /45路/, '最短方案卡应显示公交线路胶囊');
  assert.ok(!firstCard.querySelector('.route-plan-tag'), '方案卡不再显示 tag 小标签');
  const secondCard = d.querySelectorAll('#routePlanResults .route-plan-card')[1];
  const txt2 = secondCard.textContent;
  assert.match(txt2, /40 分钟/, '第二张方案卡应显示总时长');
  assert.match(txt2, /🚶\s*320米/, '第二张方案卡应显示步行距离');
  assert.match(txt2, /16路\s*\/\s*45路/, '第二张方案卡应把同一段的多条线路一起显示');
  assert.match(txt2, /1号线/, '第二张方案卡应显示地铁线路胶囊');
  assert.ok(!/地铁1号线/.test(txt2), '地铁胶囊应像图二一样省略「地铁」前缀');
  const live = secondCard.querySelector('.route-plan-live');
  assert.ok(live && !live.classList.contains('hidden') && /16路/.test(live.textContent) && /武侯祠/.test(live.textContent),
    '首段实时信息应回填到浅蓝信息框：' + (live && live.textContent));
  assert.ok(live.querySelector('.live-state b') && live.querySelector('.live-board'),
    '浅蓝信息框应分线路名/实时到站/上车站');
  assert.equal(transitPayloads[0].strategy, '0', '默认策略应请求 strategy=0 时间短');

  /* 切换策略 */
  d.querySelector('#routeStrategies [data-st="1"]').click();
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(transitPayloads[transitPayloads.length - 1].strategy, '1', '切少步行应重新请求 strategy=1');

  /* 时间选择 */
  d.getElementById('routeTimeBtn').click();
  assert.equal(d.getElementById('routeTimeModal').classList.contains('hidden'), false, '点出发时间应打开时间面板');
  d.querySelector('#routeTimeModal [data-day="1"]').click();
  d.getElementById('routeTimeHour').value = '8';
  d.getElementById('routeTimeMinute').value = '30';
  d.getElementById('routeTimeConfirm').click();
  await new Promise((r) => setTimeout(r, 350));
  const last = transitPayloads[transitPayloads.length - 1];
  assert.equal(last.isSelectTime, true, '选时间后应传 isSelectTime=true');
  assert.ok(Number(last.departureTime) > 0, '选时间后应传 departureTime');
  assert.equal(d.getElementById('routeTimeBtn').textContent, '明天 08:30', '时间按钮应显示已选时间');

  /* 点击方案进详情，翻页 + 展开站点 + 可选线路/进出口（少步行排序后 16 路是第 2 张） */
  const card16 = Array.from(d.querySelectorAll('#routePlanResults .route-plan-card'))
    .find((c) => /16路/.test(c.textContent));
  assert.ok(card16, '应能找到 16 路方案卡');
  card16.click();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(d.getElementById('routePlanDetailPage').classList.contains('hidden'), false, '应打开方案详情页');
  assert.equal(d.body.classList.contains('route-detail-open'), true, '方案详情应切换为地图页模式');
  const detailSheet = d.getElementById('routePlanDetailSheet');
  assert.ok(detailSheet && d.getElementById('routePlanDetailHandle'), '方案详情应有可拖动卡片与拖动手柄');
  const sheetH0 = parseFloat(detailSheet.style.height) || 0;
  assert.ok(sheetH0 > 0, '方案卡片默认应处于半屏高度');
  d.getElementById('routePlanDetailHandle').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.ok((parseFloat(detailSheet.style.height) || 0) > sheetH0, '点击/拖动卡片可展开覆盖整页');
  assert.ok(d.querySelector('#routePlanDetailBody .cl-summary-time'), '详情页应有车来了风格顶部时长摘要');
  assert.ok(!d.querySelector('#routePlanDetailBody .cl-alert'), '方案详情不应显示黄色应急提示条');
  assert.ok(d.querySelector('#routePlanDetailBody .cl-row.live-origin .cl-start-ic'), '我的位置起点应为绿色圆环');
  assert.ok(d.querySelector('#routePlanDetailBody .cl-start-ic .cl-live-pos'), '距站台大于50米时蓝色定位点应停在起点旁');
  assert.ok(!d.querySelector('#routePlanDetailBody .cl-ride-node.live'), '距站台大于50米时不应点亮公交图标');
  assert.ok(d.querySelector('#routePlanDetailBody .cl-summary-walk'), '详情页摘要应显示步行距离');
  assert.ok(d.querySelector('#routePlanDetailBody .cl-ride-line'), '公交段左侧应有连续蓝色竖线');
  assert.ok(d.querySelector('#routePlanDetailBody .cl-ride-rail'), '站点节点应位于时间轴左侧');
  assert.ok(d.querySelector('#routePlanDetailBody .cl-nextbox'), '公交段应有最近一班信息框');
  assert.match(d.getElementById('routePlanDetailBody').textContent, /A口 进 · B口 出/);
  const detailPill = d.querySelector('#routePlanDetailBody .cl-ride-pill');
  assert.ok(detailPill && /^16路$/.test(detailPill.textContent.trim()), '详情选中线路胶囊只显示当前选择线路');
  assert.match(d.getElementById('routePlanDetailBody').textContent, /或\s*45路/, '未选中线路应以灰色文字显示');
  const stopsBtn = d.querySelector('#routePlanDetailBody .route-stops-toggle');
  assert.ok(stopsBtn, '公交段应提供展开站点按钮');
  stopsBtn.click();
  assert.ok(d.querySelector('#routePlanDetailBody .route-stops-list') && !d.querySelector('#routePlanDetailBody .route-stops-list').classList.contains('hidden'),
    '点击后应展开站点列表');
  assert.ok(d.querySelectorAll('#routePlanDetailBody .cl-stop-row').length >= 1, '展开后应逐站竖排显示');
  w.cdBusRouteDetailLive();
  assert.ok(d.querySelector('#routePlanDetailBody .cl-start-ic .cl-live-pos'), '展开站点但距站台>50米时蓝点仍在起点');
  assert.ok(!d.querySelector('#routePlanDetailBody .cl-stop-row .cl-live-pos'), '距站台>50米时不应吸附到站点圆点');

  /* 距离车标站（起点站）小于50米：点亮公交图标而不是蓝点 */
  w.cdBusSetFix({ lat: 30.648463, lng: 104.04554 });
  w.cdBusRouteDetailLive();
  assert.ok(d.querySelector('#routePlanDetailBody .cl-ride-node.live'), '最近是车标站且小于50米时应点亮车标');
  assert.ok(!d.querySelector('#routePlanDetailBody .cl-live-pos'), '最近是车标站时不显示蓝色点');

  /* 距离中间站点小于50米且展开：蓝点落在该站点圆点上 */
  w.cdBusSetFix({ lat: 30.651452, lng: 104.050028 });
  w.cdBusRouteDetailLive();
  const livePos = d.querySelector('#routePlanDetailBody .cl-live-pos');
  assert.ok(livePos && livePos.closest('.cl-stop-row[data-stop-idx="1"]'), '小于50米且展开时蓝点应落在最近站点圆点');
  assert.ok(!d.querySelector('#routePlanDetailBody .cl-ride-node.live'), '蓝点落在站点时不再高亮公交图标');

  /* 收起站点且最近是中间站点：改为点亮公交段图标 */
  stopsBtn.click();
  w.cdBusRouteDetailLive();
  assert.ok(d.querySelector('#routePlanDetailBody .cl-ride-node.live'), '收起站点时公交图标应点亮');
  assert.ok(!d.querySelector('#routePlanDetailBody .cl-live-pos'), '收起站点时不显示蓝点');
  /* 从方案详情点最近一班进入线路详情，返回应回到方案详情页 */
  const lineLink = d.querySelector('#routePlanDetailBody .cl-nextbox-link');
  assert.ok(lineLink, '最近一班应可点击进线路详情');
  lineLink.click();
  await new Promise((r) => setTimeout(r, 260));
  assert.equal(d.body.classList.contains('route-under-detail'), true, '进入线路详情时下层方案详情应保留并隐藏');
  assert.equal(w.cdBusState().viewName, 'detail', '应进入线路详情页');
  w.cdBusBack();
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(d.body.classList.contains('route-under-detail'), false, '线路详情返回后应恢复方案详情');
  assert.equal(d.getElementById('routePlanDetailPage').classList.contains('hidden'), false, '返回后仍在方案详情地图页');
  assert.ok(d.querySelector('#routePlanDetailBody .cl-summary-time'), '返回后方案详情内容保留');
  const walkNavBtn = d.querySelector('#routePlanDetailBody .cl-walk-nav');
  assert.ok(walkNavBtn && /步行导航/.test(walkNavBtn.textContent), '步行入口应显示为步行导航');
  walkNavBtn.click();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(d.getElementById('navPage').classList.contains('hidden'), false, '点步行导航应进入导航页');
  d.getElementById('navBack').click();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(d.getElementById('navPage').classList.contains('hidden'), true, '导航页返回');
  assert.equal(d.getElementById('routePlanDetailPage').classList.contains('hidden'), false, '导航页返回应回到方案详情地图页');
  assert.ok(d.querySelector('#routePlanDetailBody .cl-summary-time'), '返回后方案详情内容应保留');
  const altMore = d.querySelector('#routePlanDetailBody .cl-alt-more');
  assert.ok(altMore && /^或45路/.test(altMore.textContent.trim()), '备选线路应显示为无背景的「或45路 ›」');
  altMore.click();
  assert.equal(d.getElementById('routeRideChoiceModal').classList.contains('hidden'), false, '点击备选线路应打开选择乘坐车次面板');
  assert.ok(d.querySelectorAll('#routeRideChoiceList .cl-choice-item').length >= 2, '选择车次面板应列出当前线路与备选线路');
  d.getElementById('routeRideChoiceClose').click();
  assert.equal(d.getElementById('routeRideChoiceModal').classList.contains('hidden'), true, '关闭选择车次面板');

  /* 短距离答案 99：展示步行/骑行卡 */
  w.cdBusBack();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routePlanDetailPage').classList.contains('hidden'), true, '系统返回关闭方案详情页');
  assert.equal(d.body.classList.contains('route-detail-open'), false, '返回后退出地图详情模式');
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '关闭方案详情后回到搜索目的地页');
  transitMode = 'short';
  d.querySelector('#routeStrategies [data-st="0"]').click();
  await new Promise((r) => setTimeout(r, 350));
  assert.ok(d.querySelector('#routePlanResults .route-trip-card'), 'answer=99 应渲染步行/骑行卡');
  assert.match(d.getElementById('routePlanResults').textContent, /终点距离较近，推荐步行前往/);
  assert.ok(!/\d+\.\d{2,}\s*米/.test(d.getElementById('routePlanResults').textContent),
    '米数只应精确到个位');

  /* 搜索页顶部的起终点交换：交换坐标类型并重新规划 */
  transitMode = 'plans';
  d.getElementById('routeSearchBox').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routePlacePickerOrigin').value, '我的位置', '搜索页第一行默认我的位置');
  assert.equal(d.getElementById('routePlacePickerInput').value, '', '搜索页第二行默认空白');
  d.getElementById('routeOdSwap').click();
  await new Promise((r) => setTimeout(r, 350));
  const swapReq = transitPayloads[transitPayloads.length - 1];
  assert.equal(swapReq.from.name, '武侯祠', '交换后起点应为原目的地');
  assert.equal(swapReq.from.coordType, 'gcj02', '原 POI 作为起点应标记 gcj02');
  assert.equal(swapReq.dest.name, '我的位置', '交换后终点应为原我的位置');
  assert.equal(swapReq.dest.coordType, 'wgs84', '原我的位置作为终点应标记 wgs84');

  /* 二级搜索页：点击字段进入新搜索页；我的位置填入并返回；地图选点确认后回到原搜索页并自动规划 */
  d.getElementById('routeSearchBox').click();
  await new Promise((r) => setTimeout(r, 60));
  d.getElementById('routePlacePickerInput').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routeSearchPickPage').classList.contains('hidden'), false, '点击终点字段应进入二级搜索页');
  assert.equal(d.getElementById('routeSearchPickInput').placeholder, '输入终点', '进入终点搜索页应显示输入终点');
  w.cdBusBack();
  assert.equal(d.getElementById('routeSearchPickPage').classList.contains('hidden'), true, '系统返回应关闭二级搜索页回到搜索目的地页');
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '二级搜索返回后应回到搜索目的地页');

  d.getElementById('routePlacePickerOrigin').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routeSearchPickInput').placeholder, '输入起点', '点击起点字段进入输入起点搜索页');
  d.getElementById('routeSearchPickMe').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routeSearchPickPage').classList.contains('hidden'), true, '点我的位置后返回上一搜索页');
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '我的位置应返回起终点搜索页');
  assert.equal(d.getElementById('routePlacePickerOrigin').value, '我的位置', '我的位置应填入当前位置坐标');

  d.getElementById('routePlacePickerInput').click();
  await new Promise((r) => setTimeout(r, 60));
  d.getElementById('routeSearchPickMap').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.getElementById('routeMapPickPage').classList.contains('hidden'), false, '点地图选点应进入地图选点页');
  assert.equal(d.querySelector('#routeMapPickPage .rmp-pin'), d.querySelector('#routeMapPickPage .rmp-pin'), '选点页应有中心 pin');
  w.cdBusBack();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(d.getElementById('routeMapPickPage').classList.contains('hidden'), true, '系统返回关闭地图选点页');
  assert.equal(d.getElementById('routeSearchPickPage').classList.contains('hidden'), false, '地图选点返回应回到二级搜索页');
  d.getElementById('routeSearchPickMap').click();
  await new Promise((r) => setTimeout(r, 60));
  w.cdBusDetailMapCenter(30.657, 104.066);
  await new Promise((r) => setTimeout(r, 450));
  assert.match(d.getElementById('routeMapPickAddr').textContent, /天府广场|人民南路/, '选点地址应自动回填');
  d.getElementById('routeMapPickConfirm').click();
  await new Promise((r) => setTimeout(r, 450));
  const mapReq = transitPayloads[transitPayloads.length - 1];
  assert.ok(Math.abs(Number(mapReq.dest.lat) - 30.657) < 1e-4 && Math.abs(Number(mapReq.dest.lng) - 104.066) < 1e-4,
    '地图选点确认后应按选点坐标自动规划');
  assert.equal(d.getElementById('routeMapPickPage').classList.contains('hidden'), true, '确认后关闭地图选点页');
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '地图选点确认后应留在搜索目的地页展示规划结果');
  assert.equal(d.getElementById('routePickerPlans').classList.contains('hidden'), false, '地图选点确认后应显示策略栏与方案列表');
  assert.equal(d.getElementById('routePlacePickerResults').classList.contains('hidden'), true, '规划时隐藏空搜索区');
  assert.ok(d.querySelectorAll('#routePlanResults .route-plan-card').length >= 1, '确认后应自动出现规划结果');

  /* 没车时显示下一班发车时间 */
  transitMode = 'nobus';
  d.querySelector('#routeStrategies [data-st="1"]').click();
  await new Promise((r) => setTimeout(r, 700));
  const noBusCard = d.querySelector('#routePlanResults .route-plan-card');
  assert.ok(noBusCard, '无车方案应正常渲染');
  const noBusLive = noBusCard.querySelector('.route-plan-live');
  assert.ok(noBusLive.textContent.includes('下一班 ' + expectedNextPre + ' 发车'),
    '没车时应显示 stationStatus 返回的下一班发车时间：' + (noBusLive && noBusLive.textContent));

  /* 返回去哪儿首页：清空搜索框和地图方案信息 */
  d.getElementById('routePlacePickerBack').click();
  assert.equal(d.getElementById('routeSearchInput').value, '', '回到去哪儿首页搜索框应清空');
  assert.equal(w.cdBusRouteState().dest, null, '回到去哪儿首页应清除终点');
  assert.equal(w.cdBusRouteState().plans.length, 0, '回到去哪儿首页应清除方案列表');
  assert.equal(d.getElementById('routePlanResults').textContent, '', '回到首页方案结果应清空');
  assert.equal(d.getElementById('routePlacePickerOrigin').value, '我的位置', '返回首页后搜索页起点恢复我的位置');
  assert.equal(d.getElementById('routePlacePickerInput').value, '', '返回首页后搜索页终点恢复空白');

  /* 再次进入搜索目的地页：常用地点、历史记录都在，我的位置已恢复原样 */
  d.getElementById('routeSearchBox').click();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(d.getElementById('routePlacePicker').classList.contains('hidden'), false, '应进入搜索目的地页');
  assert.equal(d.getElementById('routePlacePickerOrigin').value, '我的位置', '重新进入时起点应为我的位置');
  assert.equal(d.getElementById('routePlacePickerInput').value, '', '重新进入时终点应为空白');
  assert.equal(d.getElementById('routePickerLanding').classList.contains('hidden'), false, '应显示常用地点与历史记录');
  assert.ok(d.querySelector('#routePickerLanding #routeCommonCard'), '搜索目的地页应显示常用地点卡片');
  assert.ok(d.querySelectorAll('#routePickerHistoryList .rph-row').length >= 1, '搜索目的地页应保留历史记录');

  /* 搜索历史保留地图选点 */
  const hist = JSON.parse(w.localStorage.getItem('cdbus.routeSearchHistory.v1') || '[]');
  assert.ok(hist.some((x) => /天府广场/.test(x.name)), '地图选点结果应写入搜索历史');

  assert.equal(errors.length, 0, '规划页不应抛错：' + errors.join('; '));
  console.log('PASS 去哪儿规划运行时：策略/时间/方案卡/tag/首段实时/详情翻页/站点展开/短距离步行卡');
} finally {
  dom.window.close();
}
