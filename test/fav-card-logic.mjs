import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');

/* 站名行吸顶：和收藏标题一样，气泡上方到屏幕顶整段不透明遮罩 */
assert.ok(/\.bus\.stop-tappable:not\(\.collapsed\) \.head\.stuck::before \{[^}]*bottom: 100%[^}]*height: calc\(var\(--homeTopH, 64px\) \+ 34px\)[^}]*background: var\(--bg\)/.test(html),
  '站名行吸顶（.stuck）时上方必须整段遮住，未吸顶时不遮上方内容');

/* 首页站点卡：站名不可点击跳转，整卡（含站名）只能展开/收起 */
const renderStopsFn = (html.match(/function renderStops\(stops, budget\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(renderStopsFn.length > 0, '缺少 renderStops');
assert.ok(!/classList\.contains\("stopname"\)/.test(renderStopsFn), '首页站名不应再触发跳转站点页');
assert.ok(/card\.onclick = function \(ev\) \{\s*if \(ev && ev\.stopPropagation\) ev\.stopPropagation\(\);\s*toggleExpand\(\);\s*\};/.test(renderStopsFn),
  '首页站点卡点击应只控制展开/收起');

/* 收藏卡：除候车站一行外，线路行全部复用首页 appendGridCell/appendArrivalCell/appendLineCell */
const cardFn = (html.match(/function renderFavLineCard\(fav\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(cardFn.length > 0, '缺少 renderFavLineCard');
const favCellFn = (html.match(/function renderFavLineCell\(fav, card, box, stopLine\) \{[\s\S]*?\n  \}/) || [''])[0];
const favResolveFn = (html.match(/async function resolveFavLineCell\(fav, card, box, stopLine\) \{[\s\S]*?\n  \}/) || [''])[0];
const favBaseFn = (html.match(/function favAppendBaselineCell\(fav, card, box, stopLine\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(favCellFn.length > 0 && favResolveFn.length > 0 && favBaseFn.length > 0, '收藏卡缺少统一线路行渲染');
assert.ok(/appendArrivalCell\(box, local\.group, local\.arrival\)/.test(favCellFn) &&
  /appendLineCell\(temp, group, fav\.lineName\)/.test(favResolveFn) &&
  /appendGridCell\(box, g, \{/.test(favBaseFn),
  '收藏线路行必须复用首页 appendArrivalCell/appendLineCell/appendGridCell');
assert.ok(!/refreshFavLineEta|paintFavStatusFromHit|favEffectiveLine|favStationGroup/.test(html),
  '收藏卡不应再保留重复的到站/状态/方向解析逻辑');
assert.ok(/fav\.endSn/.test(cardFn + favBaseFn), '收藏卡要保留方向显示');
assert.ok(/homeDirDirty\) \{[\s\S]{0,300}renderFavs\(\)/.test(html), '详情换向返回首页要立刻重画收藏卡');
assert.ok(/\.favcard \.fav-cellbox \.gcell \{[^}]*background: transparent/.test(html), '收藏卡内线路行复用首页 .gcell 并去掉内层重复材质');
assert.ok(/favSortByNearest\(loadFavs\(\)\.slice\(\)\)/.test(html), '老人模式收藏卡也要按最近候车站距离排序');
assert.ok(/候车站 " \+ stationName/.test(html) && /fillElderRowDirection\(/.test(html),
  '老人模式收藏卡要显示最近候车站并按当前位置补方向');

/* 收藏卡按离我最近的候车站距离排序 */
assert.ok(/favSortByNearest\(ordered\.filter/.test(html), 'renderFavs 必须按最近候车站排序');
assert.ok(/if \(a\.d !== b\.d\) return a\.d < b\.d \? -1 : 1;/.test(html) && /return a\.i - b\.i;/.test(html),
  '距离相同的收藏卡要保持加入顺序');

/* 回归：最近站点 arrivals 为空但 lineNameList 有线路时，不能被更远站点抢走候车站；排序按最近距离 */
{
  const fnStart = html.indexOf('  function favGroupHasLine(g, wantKey) {');
  const fnEnd = html.indexOf('  function favStopLineText(group) {', fnStart);
  assert.ok(fnStart > 0 && fnEnd > fnStart, '缺少 favNearbyArrival/favSortByNearest');
  const fns = html.slice(fnStart, fnEnd);
  const lineNameKey = (name) => String(name || '').trim().replace(/路$/, '');
  const api = new Function('state', 'lineNameKey', fns + '\nreturn { favNearbyArrival, favSortByNearest };') ({
    groups: [
      { name: '花园永泉', distance: 35, lineNameList: ['P02路', 'P10路'], arrivals: [] },
      { name: '龙溪村委会', distance: 293, lineNameList: ['716路', 'P36路'], arrivals: [] },
      { name: '招呼站', distance: 581, lineNameList: ['716路', 'P36路'], arrivals: [
        { lineName: '716路', lineId: '028-716-0', toward: '花园公交站', etaSeconds: 600 }
      ] },
      { name: '大林西', distance: 743, lineNameList: ['P36路'], arrivals: [] }
    ]
  }, lineNameKey);
  const hit = api.favNearbyArrival({ lineName: '716', lineId: '028-716-0' }, '028-716-0', '花园公交站');
  assert.equal(hit && hit.group && hit.group.name, '龙溪村委会', '最近站点含线路但 arrivals 为空时也必须选最近站，不能被更远招呼站抢走');
  const sorted = api.favSortByNearest([
    { lineName: 'P36', lineId: '028-366-0' },
    { lineName: 'P10', lineId: '028-710-0' }
  ]);
  assert.deepEqual(sorted.map((f) => f.lineName), ['P10', 'P36'], '收藏卡按最近候车站距离由近到远排列');
}

/* 导航镜头方位：取当前所在路段方向，不再用最近点+2 前瞻吃进转角后路段 */
assert.ok(/function navBearingDeg\(a, b\)/.test(html) && /function navBearingAt\(path, p\)/.test(html), '缺少当前路段方位角计算');
assert.ok(/var deg = st\.guiding \? navBearingAt\(path, st\.me \|\| st\.origin\) : 0;/.test(html),
  '导航镜头方位应使用 navBearingAt（当前路段），不能用 +2 点前瞻');
assert.ok(!/\(prog\.nearest \|\| 0\) \+ 2\]/.test(html), '仍在用最近点+2 前瞻，会提前转到转角后的路段');
assert.ok(/me\.has\("deg"\)/.test(java) && /aheadBearing = \(float\) \(\(\(me\.optDouble\("deg"/.test(java),
  '原生开始导航过渡应直接采用 JS 算好的当前路段方位角');

console.log('PASS 站名吸顶遮罩/收藏卡复用首页线路卡/最近站排序/导航方位取当前路段');
